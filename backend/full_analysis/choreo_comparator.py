import math

from full_analysis.choreo_data_model import ChoreoFrame, JointData, ScoredFrame
from video_analysis.video_frame_model import Frame

# Timing thresholds (relative to the estimated global latency offset)
TIMESTAMP_WINDOW_THRESHOLD = 0.40       # seconds search window on each side
TIMESTAMP_TOLERANCE_THRESHOLD = 0.15    # seconds full-credit grace window
TIMESTAMP_CUTOFF_THRESHOLD = 0.45       # seconds where timestamp weight reaches 0.0

# Global latency offset search grid (handles consistent human reaction / webcam delay)
GLOBAL_OFFSET_CANDIDATES_SEC = (-0.30, -0.20, -0.10, 0.0, 0.10, 0.20, 0.30, 0.40)
GLOBAL_OFFSET_REFINE_STEP_SEC = 0.05
OFFSET_SEARCH_MAX_KEYFRAMES = 40

# Pose & global position thresholds
HIP_HEIGHT_GRACE_THRESHOLD = 0.05
HIP_HEIGHT_TOLERANCE_THRESHOLD = 0.18

ANGLE_GRACE_THRESHOLD = 18.0            # degrees
ANGLE_TOLERANCE_THRESHOLD = 55.0        # degrees

# Velocity scoring thresholds (flat + relative, direction-aware; acceleration is omitted)
SLOW_VELOCITY_THRESHOLD = 30.0          # deg/s
FAST_VELOCITY_THRESHOLD = 120.0         # deg/s
VELOCITY_STATIC_GRACE_ABS = 25.0        # deg/s flat grace when reference joint is barely moving
VELOCITY_STATIC_TOLERANCE_ABS = 85.0    # deg/s flat tolerance when reference joint is barely moving
VELOCITY_BLEND_START = 15.0             # deg/s start blending from static to moving similarity
VELOCITY_BLEND_END = 40.0               # deg/s fully use moving similarity

# Angle vs velocity weights (angle remains dominant even during fast movements)
STATIC_ANGLE_WEIGHT = 0.90
SLOW_ANGLE_WEIGHT = 0.82
FAST_ANGLE_WEIGHT = 0.75

# Rigid torso-box corner angles vary little between standing still and dancing
IGNORED_JOINTS = frozenset({"r_torso", "l_torso"})

# Neutral standing pose reference angles (used to weight actively engaged joints higher)
NEUTRAL_STANDING_ANGLES = {
    "r_shoulder": 15.0,
    "l_shoulder": 15.0,
    "r_elbow": 170.0,
    "l_elbow": 170.0,
    "r_hip": 175.0,
    "l_hip": 175.0,
    "r_knee": 175.0,
    "l_knee": 175.0,
    "r_ankle": 100.0,
    "l_ankle": 100.0,
}
INACTIVE_JOINT_BASE_WEIGHT = 0.12       # active joints receive ~8x the weight of neutral idle joints

# Whole-body coupling & coherence
ARITHMETIC_MEAN_BLEND = 0.35
POWER_MEAN_BLEND = 0.65                 # p=0.5 generalized mean penalizes missing active joints
COHERENCE_BONUS_MAX = 0.08              # bonus when all active joints are "close enough"

# Per-frame stillness gate (penalizes standing neutral/still on frames where the instructor is active)
FRAME_STILLNESS_MIN_REF_ACTIVITY = 0.25
FRAME_STILLNESS_FULL_RATIO = 0.45
FRAME_STILLNESS_FLOOR = 0.15

# Global position weights (reduced when instructor is simply standing facing forward)
GLOBAL_POSITION_ACTIVE_WEIGHT = 0.12
GLOBAL_POSITION_IDLE_WEIGHT = 0.03
GLOBAL_HIP_HEIGHT_ACTIVE_THRESHOLD = 0.04
GLOBAL_ROTATION_ACTIVE_THRESHOLD_DEG = 20.0

# Overall motion-energy gate (penalizes standing still / barely moving without penalizing real dancing)
MIN_REFERENCE_TRAVEL_PER_JOINT_DEG = 30.0
USER_TRAVEL_JITTER_DEADBAND_DEG = 4.0
ENERGY_GATE_FULL_RATIO = 0.45
ENERGY_GATE_FLOOR = 0.10
ENERGY_GATE_EXPONENT = 1.7


def _angular_difference_deg(angle_a: float, angle_b: float) -> float:
    return abs((angle_a - angle_b + 180.0) % 360.0 - 180.0)


def _get_fixed_similarity(diff: float, grace: float, tolerance: float) -> float:
    difference = abs(diff)
    if difference <= grace:
        return 1.0
    if difference >= tolerance or tolerance <= grace:
        return 0.0
    return (tolerance - difference) / (tolerance - grace)


def _get_velocity_similarity(base_vel: float, compare_vel: float) -> float:
    """
    Direction- and noise-aware velocity similarity combining an absolute floor for
    slow/stationary joints with a generous ratio band for moving joints.
    """
    abs_base = abs(base_vel)
    static_sim = _get_fixed_similarity(
        base_vel - compare_vel,
        VELOCITY_STATIC_GRACE_ABS,
        VELOCITY_STATIC_TOLERANCE_ABS,
    )

    if abs_base <= VELOCITY_BLEND_START:
        return static_sim

    signed_ratio = compare_vel / base_vel
    if signed_ratio <= 0.0:
        moving_sim = 0.0
    elif signed_ratio < 0.6:
        moving_sim = signed_ratio / 0.6
    elif signed_ratio <= 1.5:
        moving_sim = 1.0
    elif signed_ratio < 3.0:
        moving_sim = (3.0 - signed_ratio) / 1.5
    else:
        moving_sim = 0.0

    # Also grant credit if absolute difference is small near the blend region
    if abs(base_vel - compare_vel) <= VELOCITY_STATIC_GRACE_ABS:
        moving_sim = max(moving_sim, 0.85)

    if abs_base >= VELOCITY_BLEND_END:
        return moving_sim

    blend = (abs_base - VELOCITY_BLEND_START) / (VELOCITY_BLEND_END - VELOCITY_BLEND_START)
    return (1.0 - blend) * static_sim + blend * moving_sim


def _get_angle_velocity_weights(base_joint: JointData) -> tuple[float, float]:
    speed = abs(base_joint.velocity_deg_per_sec)
    if speed < SLOW_VELOCITY_THRESHOLD:
        angle_weight = STATIC_ANGLE_WEIGHT
    elif speed < FAST_VELOCITY_THRESHOLD:
        angle_weight = SLOW_ANGLE_WEIGHT
    else:
        angle_weight = FAST_ANGLE_WEIGHT
    return angle_weight, 1.0 - angle_weight


def _get_joint_activity(name: str, angle: float | None, velocity: float | None) -> float:
    neutral_angle = NEUTRAL_STANDING_ANGLES.get(name)
    if angle is None:
        pose_activity = 0.0
    elif neutral_angle is None:
        pose_activity = 0.5
    else:
        pose_deviation = abs(angle - neutral_angle)
        pose_activity = min(1.0, max(0.0, pose_deviation - 10.0) / 45.0)

    motion_activity = min(1.0, max(0.0, abs(velocity or 0.0) - 15.0) / 80.0)
    return max(pose_activity, motion_activity)


def _get_timestamp_weight(aligned_delay: float) -> float:
    difference = abs(aligned_delay)
    if difference <= TIMESTAMP_TOLERANCE_THRESHOLD:
        return 1.0
    if difference >= TIMESTAMP_CUTOFF_THRESHOLD:
        return 0.0

    remaining_range = TIMESTAMP_CUTOFF_THRESHOLD - TIMESTAMP_TOLERANCE_THRESHOLD
    return (TIMESTAMP_CUTOFF_THRESHOLD - difference) / remaining_range


def _compare_frames(
    base_frame: ChoreoFrame,
    compare_frame: Frame,
) -> tuple[float, float, dict[str, float]]:
    timestamp_difference = compare_frame.timestamp - base_frame.timestamp_sec

    global_pos = base_frame.global_position
    global_position_scores: list[float] = []
    global_position_active = False

    if global_pos is not None:
        if global_pos.hip_y is not None and compare_frame.hip_height is not None:
            if global_pos.hip_y > GLOBAL_HIP_HEIGHT_ACTIVE_THRESHOLD:
                global_position_active = True
            global_position_scores.append(
                _get_fixed_similarity(
                    global_pos.hip_y - compare_frame.hip_height,
                    HIP_HEIGHT_GRACE_THRESHOLD,
                    HIP_HEIGHT_TOLERANCE_THRESHOLD,
                )
            )
        if global_pos.body_rotation_deg is not None and compare_frame.hip_rotation is not None:
            if abs(global_pos.body_rotation_deg) > GLOBAL_ROTATION_ACTIVE_THRESHOLD_DEG:
                global_position_active = True
            global_position_scores.append(
                _get_fixed_similarity(
                    _angular_difference_deg(global_pos.body_rotation_deg, compare_frame.hip_rotation),
                    ANGLE_GRACE_THRESHOLD,
                    ANGLE_TOLERANCE_THRESHOLD,
                )
            )

    global_position_score = (
        sum(global_position_scores) / len(global_position_scores)
        if global_position_scores
        else 0.0
    )

    candidate_joints = {
        name: joint
        for name, joint in base_frame.joints.items()
        if name not in IGNORED_JOINTS
    }
    if not candidate_joints:
        candidate_joints = base_frame.joints

    joint_scores: dict[str, float] = {}
    total_weight = 0.0
    weighted_sum = 0.0
    weighted_sqrt_sum = 0.0
    active_joint_scores: list[float] = []

    ref_engagement_sum = 0.0
    user_engagement_sum = 0.0
    engagement_weight_sum = 0.0

    for name, base_joint in candidate_joints.items():
        if base_joint.visibility == 0:
            continue

        compare_joint = compare_frame.joints.get(name)
        if compare_joint is None or compare_joint.visibility == 0:
            score = 0.0
            user_activity = 0.0
        else:
            angle_weight, velocity_weight = _get_angle_velocity_weights(base_joint)

            score = 0.0
            component_weight = 0.0
            if compare_joint.angle is not None:
                score += (
                    _get_fixed_similarity(
                        base_joint.angle - compare_joint.angle,
                        ANGLE_GRACE_THRESHOLD,
                        ANGLE_TOLERANCE_THRESHOLD,
                    )
                    * angle_weight
                )
                component_weight += angle_weight
            if compare_joint.angular_velocity is not None:
                score += (
                    _get_velocity_similarity(
                        base_joint.velocity_deg_per_sec,
                        compare_joint.angular_velocity,
                    )
                    * velocity_weight
                )
                component_weight += velocity_weight

            if component_weight > 0.0:
                score /= component_weight

            user_activity = _get_joint_activity(
                name, compare_joint.angle, compare_joint.angular_velocity
            )

        joint_scores[name] = score

        activity = _get_joint_activity(name, base_joint.angle, base_joint.velocity_deg_per_sec)
        salience = INACTIVE_JOINT_BASE_WEIGHT + (1.0 - INACTIVE_JOINT_BASE_WEIGHT) * activity
        weight = salience * base_joint.visibility

        weighted_sum += score * weight
        weighted_sqrt_sum += math.sqrt(max(0.0, score)) * weight
        total_weight += weight

        if activity >= 0.35:
            active_joint_scores.append(score)

        if activity >= FRAME_STILLNESS_MIN_REF_ACTIVITY:
            eng_weight = activity * base_joint.visibility
            ref_engagement_sum += activity * eng_weight
            user_engagement_sum += user_activity * eng_weight
            engagement_weight_sum += eng_weight

    if total_weight > 0.0:
        arithmetic_mean = weighted_sum / total_weight
        power_mean = (weighted_sqrt_sum / total_weight) ** 2
        coupled_score = ARITHMETIC_MEAN_BLEND * arithmetic_mean + POWER_MEAN_BLEND * power_mean

        reference_scores = active_joint_scores if active_joint_scores else list(joint_scores.values())
        min_ref_score = min(reference_scores) if reference_scores else 0.0
        coherence_factor = min(1.0, max(0.0, (min_ref_score - 0.5) / 0.3))
        score_factor = min(1.0, max(0.0, (coupled_score - 0.65) / 0.25))
        joints_score = min(1.0, coupled_score + COHERENCE_BONUS_MAX * coherence_factor * score_factor)
    else:
        joints_score = 0.0

    if global_position_scores:
        global_weight = (
            GLOBAL_POSITION_ACTIVE_WEIGHT
            if global_position_active
            else GLOBAL_POSITION_IDLE_WEIGHT
        )
        frame_score = (
            global_position_score * global_weight
            + joints_score * (1.0 - global_weight)
        )
    else:
        frame_score = joints_score

    if engagement_weight_sum > 0.0:
        ref_engagement = ref_engagement_sum / engagement_weight_sum
        user_engagement = user_engagement_sum / engagement_weight_sum
        if ref_engagement >= FRAME_STILLNESS_MIN_REF_ACTIVITY:
            engagement_ratio = user_engagement / ref_engagement
            if engagement_ratio < FRAME_STILLNESS_FULL_RATIO:
                normalized = max(0.0, engagement_ratio / FRAME_STILLNESS_FULL_RATIO)
                stillness_factor = (
                    FRAME_STILLNESS_FLOOR
                    + (1.0 - FRAME_STILLNESS_FLOOR) * (normalized ** 1.5)
                )
                frame_score *= stillness_factor

    return timestamp_difference, frame_score, joint_scores


def _get_best_frame_in_window(
    base_frame: ChoreoFrame,
    compare_frames: list[Frame],
    *,
    global_offset: float = 0.0,
) -> tuple[ScoredFrame, Frame | None]:
    best_frame: Frame | None = None
    best_timestamp = -1.0
    best_aligned_delay = 0.0
    best_weighted_score = float("-inf")
    best_joint_scores: dict[str, float] = {}

    for compare_frame in compare_frames:
        timestamp_difference, raw_score, joint_scores = _compare_frames(
            base_frame, compare_frame
        )
        aligned_delay = timestamp_difference - global_offset
        weighted_score = raw_score * _get_timestamp_weight(aligned_delay)

        if (
            best_frame is None
            or weighted_score > best_weighted_score
            or (
                weighted_score == best_weighted_score
                and abs(aligned_delay) < abs(best_aligned_delay)
            )
        ):
            best_frame = compare_frame
            best_timestamp = compare_frame.timestamp
            best_aligned_delay = aligned_delay
            best_weighted_score = weighted_score
            best_joint_scores = joint_scores

    if best_frame is None:
        return (
            ScoredFrame(
                base_frame_id=base_frame.frame_id,
                compare_frame_id=-1,
                timestamp_sec=base_frame.timestamp_sec,
                score=0.0,
                delay_sec=0.0,
                joint_scores={},
            ),
            None,
        )

    return (
        ScoredFrame(
            base_frame_id=base_frame.frame_id,
            compare_frame_id=best_frame.frame_id,
            timestamp_sec=best_timestamp,
            score=best_weighted_score,
            delay_sec=best_aligned_delay,
            joint_scores=best_joint_scores,
        ),
        best_frame,
    )


def _compute_activity_gate(
    base_choreo: list[ChoreoFrame],
    matched_frames: list[Frame | None],
) -> float:
    """
    Compares total angular travel across matched keyframes against the reference.
    Gives 1.0 to anyone genuinely dancing (>= 45% of reference travel) while scaling
    down stationary / barely-moving attempts.
    """
    ref_travel = 0.0
    user_travel = 0.0
    tracked_joints: set[str] = set()

    for idx in range(1, len(base_choreo)):
        prev_base = base_choreo[idx - 1]
        curr_base = base_choreo[idx]
        prev_user = matched_frames[idx - 1]
        curr_user = matched_frames[idx]

        for name, curr_base_joint in curr_base.joints.items():
            if name in IGNORED_JOINTS or curr_base_joint.visibility == 0:
                continue
            prev_base_joint = prev_base.joints.get(name)
            if prev_base_joint is None or prev_base_joint.visibility == 0:
                continue

            tracked_joints.add(name)
            ref_travel += abs(curr_base_joint.angle - prev_base_joint.angle)

            if prev_user is None or curr_user is None:
                continue
            prev_user_joint = prev_user.joints.get(name)
            curr_user_joint = curr_user.joints.get(name)
            if (
                prev_user_joint is None
                or curr_user_joint is None
                or prev_user_joint.visibility == 0
                or curr_user_joint.visibility == 0
                or prev_user_joint.angle is None
                or curr_user_joint.angle is None
            ):
                continue

            step_travel = abs(curr_user_joint.angle - prev_user_joint.angle)
            user_travel += max(0.0, step_travel - USER_TRAVEL_JITTER_DEADBAND_DEG)

    if not tracked_joints or ref_travel <= 0.0:
        return 1.0

    mean_ref_travel_per_joint = ref_travel / len(tracked_joints)
    if mean_ref_travel_per_joint < MIN_REFERENCE_TRAVEL_PER_JOINT_DEG:
        return 1.0

    energy_ratio = user_travel / ref_travel
    normalized = min(1.0, max(0.0, energy_ratio / ENERGY_GATE_FULL_RATIO))
    return ENERGY_GATE_FLOOR + (1.0 - ENERGY_GATE_FLOOR) * (normalized ** ENERGY_GATE_EXPONENT)


def _evaluate_alignment(
    base_choreo: list[ChoreoFrame],
    compare_choreo: list[Frame],
    *,
    global_offset: float,
    apply_activity_gate: bool = True,
) -> tuple[list[ScoredFrame], float]:
    final_score_sum = 0.0
    total_frame_weight = 0.0
    scored_frames: list[ScoredFrame] = []
    matched_frames: list[Frame | None] = []
    next_compare_index = 0

    for base_frame in base_choreo:
        target_time = base_frame.timestamp_sec + global_offset
        window_start = target_time - TIMESTAMP_WINDOW_THRESHOLD
        window_end = target_time + TIMESTAMP_WINDOW_THRESHOLD

        while (
            next_compare_index < len(compare_choreo)
            and compare_choreo[next_compare_index].timestamp < window_start
        ):
            next_compare_index += 1

        window_start_index = next_compare_index
        window_end_index = window_start_index
        while (
            window_end_index < len(compare_choreo)
            and compare_choreo[window_end_index].timestamp <= window_end
        ):
            window_end_index += 1

        compare_frames_in_window = compare_choreo[window_start_index:window_end_index]
        scored_frame, matched_frame = _get_best_frame_in_window(
            base_frame,
            compare_frames_in_window,
            global_offset=global_offset,
        )

        scored_frames.append(scored_frame)
        matched_frames.append(matched_frame)

        frame_weight = base_frame.frame_weight if base_frame.frame_weight > 0.0 else 1.0
        final_score_sum += scored_frame.score * frame_weight
        total_frame_weight += frame_weight

    final_score = (
        final_score_sum / total_frame_weight
        if total_frame_weight > 0.0
        else 0.0
    )

    if apply_activity_gate:
        activity_gate = _compute_activity_gate(base_choreo, matched_frames)
        final_score *= activity_gate
        if activity_gate < 1.0:
            for sf in scored_frames:
                sf.score *= activity_gate

    return scored_frames, final_score


def _estimate_best_global_offset(
    base_choreo: list[ChoreoFrame],
    compare_choreo: list[Frame],
) -> float:
    if len(base_choreo) > OFFSET_SEARCH_MAX_KEYFRAMES:
        stride = max(1, len(base_choreo) // OFFSET_SEARCH_MAX_KEYFRAMES)
        sample_choreo = base_choreo[::stride]
    else:
        sample_choreo = base_choreo

    best_offset = 0.0
    best_objective = float("-inf")

    for offset in GLOBAL_OFFSET_CANDIDATES_SEC:
        _, score = _evaluate_alignment(
            sample_choreo,
            compare_choreo,
            global_offset=offset,
            apply_activity_gate=False,
        )
        # Tiny tie-breaker favoring smaller latency offsets when scores are equal
        objective = score * (1.0 - 0.03 * abs(offset))
        if objective > best_objective:
            best_objective = objective
            best_offset = offset

    # Refine around the best coarse offset
    for delta in (-GLOBAL_OFFSET_REFINE_STEP_SEC, GLOBAL_OFFSET_REFINE_STEP_SEC):
        candidate = round(best_offset + delta, 4)
        _, score = _evaluate_alignment(
            sample_choreo,
            compare_choreo,
            global_offset=candidate,
            apply_activity_gate=False,
        )
        objective = score * (1.0 - 0.03 * abs(candidate))
        if objective > best_objective:
            best_objective = objective
            best_offset = candidate

    return best_offset


def compare_choreos_with_offset(
    base_choreo: list[ChoreoFrame],
    compare_choreo: list[Frame],
) -> tuple[list[ScoredFrame], int, float]:
    if not base_choreo or not compare_choreo:
        raise ValueError("Both base_choreo and compare_choreo must be non-empty lists.")

    global_offset = _estimate_best_global_offset(base_choreo, compare_choreo)
    scored_frames, final_score = _evaluate_alignment(
        base_choreo,
        compare_choreo,
        global_offset=global_offset,
        apply_activity_gate=True,
    )

    clamped_score = int(round(max(0.0, min(1.0, final_score)) * 100))
    return scored_frames, clamped_score, global_offset


def compare_choreos(
    base_choreo: list[ChoreoFrame],
    compare_choreo: list[Frame],
) -> tuple[list[ScoredFrame], int]:
    scored_frames, clamped_score, _ = compare_choreos_with_offset(base_choreo, compare_choreo)
    return scored_frames, clamped_score
