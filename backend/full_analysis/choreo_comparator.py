import math

from full_analysis.choreo_data_model import ChoreoFrame, JointData, ScoredFrame
from video_analysis.video_frame_model import Frame

# @TODO: scoring is too generous on timing. Full credit within +-0.15 s of each keyframe, a +-0.30 s
#  search window around it, and a global offset search of -0.30..+0.40 s stack up: doing the move a
#  quarter of a 2 s period (0.5 s) out of sync still scores 98/100. Consider tightening
#  TIMESTAMP_TOLERANCE_THRESHOLD / TIMESTAMP_WINDOW_THRESHOLD (DAN-171, see backend/tests/COVERAGE.md).
# Timing thresholds (relative to the estimated global latency offset)
TIMESTAMP_WINDOW_THRESHOLD = 0.30       # seconds residual search window on each side
TIMESTAMP_TOLERANCE_THRESHOLD = 0.15    # seconds full-credit grace window
TIMESTAMP_CUTOFF_THRESHOLD = 0.36       # seconds where timestamp weight reaches 0.0

# Monotonic Viterbi alignment smoothness constraints
DELAY_JUMP_GRACE_SEC = 0.08             # free timing drift between adjacent keyframes
DELAY_JUMP_PENALTY_PER_SEC = 0.35       # penalty per second of sudden delay jump
DUPLICATE_FRAME_PENALTY = 0.05          # discourages collapsing distinct keyframes onto one frame

# Global latency offset search grid (handles consistent human reaction / webcam delay)
GLOBAL_OFFSET_CANDIDATES_SEC = (-0.30, -0.20, -0.10, 0.0, 0.10, 0.20, 0.30, 0.40)
GLOBAL_OFFSET_REFINE_STEP_SEC = 0.05
OFFSET_SEARCH_MAX_KEYFRAMES = 40

# Pose & global position thresholds
HIP_HEIGHT_GRACE_THRESHOLD = 0.05
HIP_HEIGHT_TOLERANCE_THRESHOLD = 0.18

# @TODO: scoring is too generous on pose. With grace 10-13 deg per joint, the coherence bonus and the
#  S-curve on top, an error of 15-20 deg on EVERY joint still scores 100/100 (25 deg -> 97, 30 -> 73,
#  40 -> 13). Consider smaller grace / sigma values or a steeper top of the score curve, so a clearly
#  imperfect attempt can't get a perfect score (DAN-171, measured in tests/full_analysis/test_comparator.py).
# Flat-top super-Gaussian angle similarity:
#   1.0 for diff <= grace, then exp(-((diff - grace) / sigma) ** p), 0.0 at >= cutoff.
# Absorbs natural webcam/body-proportion variance on good attempts while keeping a steep
# drop-off past moderate errors so unrelated poses still score near 0.
ANGLE_DECAY_POWER = 2.5
DEFAULT_ANGLE_PARAMS = (13.0, 23.0, 56.0)        # (grace_deg, sigma_deg, cutoff_deg)
BODY_ROTATION_ANGLE_PARAMS = (14.0, 24.0, 60.0)

# Per-joint (grace_deg, sigma_deg, cutoff_deg) scaled to each joint's upright range of motion
JOINT_ANGLE_PARAMS: dict[str, tuple[float, float, float]] = {
    "r_shoulder": (13.0, 23.0, 56.0),
    "l_shoulder": (13.0, 23.0, 56.0),
    "r_shoulder_horiz": (13.0, 23.0, 56.0),
    "l_shoulder_horiz": (13.0, 23.0, 56.0),
    "r_elbow": (13.0, 23.0, 56.0),
    "l_elbow": (13.0, 23.0, 56.0),
    "r_hip": (10.0, 20.0, 48.0),
    "l_hip": (10.0, 20.0, 48.0),
    "r_hip_horiz": (10.0, 20.0, 48.0),
    "l_hip_horiz": (10.0, 20.0, 48.0),
    "r_knee": (10.0, 20.0, 48.0),
    "l_knee": (10.0, 20.0, 48.0),
}

# Velocity scoring thresholds (flat + relative, direction-aware; acceleration is omitted)
SLOW_VELOCITY_THRESHOLD = 30.0          # deg/s
FAST_VELOCITY_THRESHOLD = 120.0         # deg/s
VELOCITY_STATIC_GRACE_ABS = 25.0        # deg/s flat grace when reference joint is barely moving
VELOCITY_STATIC_TOLERANCE_ABS = 75.0    # deg/s flat tolerance when reference joint is barely moving
VELOCITY_BLEND_START = 15.0             # deg/s start blending from static to moving similarity
VELOCITY_BLEND_END = 40.0               # deg/s fully use moving similarity
VELOCITY_MIN_FULL_RATIO = 0.55          # lower ratio bound for full credit on moving joints
VELOCITY_MAX_FULL_RATIO = 1.65          # upper ratio bound for full credit on moving joints
VELOCITY_MAX_RATIO = 2.5                # upper ratio cutoff for moving velocity similarity

# Angle vs velocity weights (angle remains primary while moving velocity carries meaningful weight)
STATIC_ANGLE_WEIGHT = 0.90
SLOW_ANGLE_WEIGHT = 0.80
FAST_ANGLE_WEIGHT = 0.72

# Rigid torso-box corners and low-SNR/low-ROM webcam ankles are excluded from scoring
IGNORED_JOINTS = frozenset({"r_torso", "l_torso", "r_ankle", "l_ankle"})

# Neutral standing pose reference angles (used to weight actively engaged joints higher)
NEUTRAL_STANDING_ANGLES = {
    "r_shoulder": 15.0,
    "l_shoulder": 15.0,
    "r_shoulder_horiz": 95.0,
    "l_shoulder_horiz": 95.0,
    "r_elbow": 170.0,
    "l_elbow": 170.0,
    "r_hip": 175.0,
    "l_hip": 175.0,
    "r_hip_horiz": 95.0,
    "l_hip_horiz": 95.0,
    "r_knee": 175.0,
    "l_knee": 175.0,
}
INACTIVE_JOINT_BASE_WEIGHT = 0.12       # active joints receive ~8x the weight of neutral idle joints
USER_ACTIVITY_SALIENCE_WEIGHT = 0.85    # penalizes moving limbs that the instructor holds neutral

# Whole-body coupling & coherence
ARITHMETIC_MEAN_BLEND = 0.35
POWER_MEAN_BLEND = 0.65                 # p=0.5 generalized mean penalizes missing active joints
COHERENCE_BONUS_MAX = 0.10              # bonus when all active joints are well-aligned

# Per-frame stillness gate (penalizes standing neutral/still on frames where the instructor is active)
FRAME_STILLNESS_MIN_REF_ACTIVITY = 0.25
FRAME_STILLNESS_FULL_RATIO = 0.45
FRAME_STILLNESS_FLOOR = 0.15

# Global position weights (reduced when instructor is simply standing facing forward)
GLOBAL_POSITION_ACTIVE_WEIGHT = 0.12
GLOBAL_POSITION_IDLE_WEIGHT = 0.03
GLOBAL_HIP_HEIGHT_ACTIVE_THRESHOLD = 0.04
GLOBAL_ROTATION_ACTIVE_THRESHOLD_DEG = 20.0

# Overall motion-energy & waveform-coherence gate (evaluated on macro time-strided samples
# so dense 30fps keyframe bursts do not get distorted by 1-frame derivative noise or deadbands)
MACRO_STEP_MIN_SEC = 0.25
MIN_REFERENCE_TRAVEL_PER_JOINT_DEG = 30.0
USER_TRAVEL_JITTER_DEADBAND_DEG = 4.0
ENERGY_GATE_FULL_RATIO = 0.45
ENERGY_GATE_FLOOR = 0.10
ENERGY_GATE_EXPONENT = 1.7

MIN_COHERENCE_MACRO_SAMPLES = 6
COHERENCE_GATE_FULL_COSINE = 0.45
COHERENCE_GATE_FLOOR = 0.20
COHERENCE_GATE_EXPONENT = 1.5

# C1-smooth asymmetric S-curve output calibration:
# Compresses low/unrelated scores (<= 0.60) strongly while preserving clear separation
# at the top end (e.g. 0.54 -> 0.32, 0.70 -> 0.64, 0.80 -> 0.81, 0.90 -> 0.93, 1.00 -> 1.00).
SCORE_CURVE_PIVOT_X = 0.58
SCORE_CURVE_PIVOT_Y = 0.40
SCORE_CURVE_LOW_POWER = 3.2
SCORE_CURVE_HIGH_POWER = (
    SCORE_CURVE_LOW_POWER
    * (SCORE_CURVE_PIVOT_Y / SCORE_CURVE_PIVOT_X)
    * ((1.0 - SCORE_CURVE_PIVOT_X) / (1.0 - SCORE_CURVE_PIVOT_Y))
)


def _apply_score_curve(score: float) -> float:
    clamped = max(0.0, min(1.0, score))
    if clamped <= SCORE_CURVE_PIVOT_X:
        return SCORE_CURVE_PIVOT_Y * ((clamped / SCORE_CURVE_PIVOT_X) ** SCORE_CURVE_LOW_POWER)
    remaining = (1.0 - clamped) / (1.0 - SCORE_CURVE_PIVOT_X)
    return 1.0 - (1.0 - SCORE_CURVE_PIVOT_Y) * (remaining ** SCORE_CURVE_HIGH_POWER)


def _angular_difference_deg(angle_a: float, angle_b: float) -> float:
    return abs((angle_a - angle_b + 180.0) % 360.0 - 180.0)


def _get_fixed_similarity(diff: float, grace: float, tolerance: float) -> float:
    difference = abs(diff)
    if difference <= grace:
        return 1.0
    if difference >= tolerance or tolerance <= grace:
        return 0.0
    return (tolerance - difference) / (tolerance - grace)


def _get_angle_similarity(diff: float, grace: float, sigma: float, cutoff: float) -> float:
    """
    Flat-top super-Gaussian angle similarity: grants full credit within grace,
    stays generous for small errors, and falls off steeply for large mismatches.
    """
    difference = abs(diff)
    if difference <= grace:
        return 1.0
    if difference >= cutoff or sigma <= 0.0:
        return 0.0
    return math.exp(-(((difference - grace) / sigma) ** ANGLE_DECAY_POWER))


def _get_joint_angle_similarity(joint_name: str, angle_diff: float) -> float:
    grace, sigma, cutoff = JOINT_ANGLE_PARAMS.get(joint_name, DEFAULT_ANGLE_PARAMS)
    return _get_angle_similarity(angle_diff, grace, sigma, cutoff)


def _get_velocity_similarity(base_vel: float, compare_vel: float) -> float:
    """
    Direction- and noise-aware velocity similarity combining an absolute floor for
    slow/stationary joints with a ratio band for moving joints.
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
    elif signed_ratio < VELOCITY_MIN_FULL_RATIO:
        moving_sim = signed_ratio / VELOCITY_MIN_FULL_RATIO
    elif signed_ratio <= VELOCITY_MAX_FULL_RATIO:
        moving_sim = 1.0
    elif signed_ratio < VELOCITY_MAX_RATIO:
        moving_sim = (VELOCITY_MAX_RATIO - signed_ratio) / (
            VELOCITY_MAX_RATIO - VELOCITY_MAX_FULL_RATIO
        )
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
            rot_grace, rot_sigma, rot_cutoff = BODY_ROTATION_ANGLE_PARAMS
            global_position_scores.append(
                _get_angle_similarity(
                    _angular_difference_deg(global_pos.body_rotation_deg, compare_frame.hip_rotation),
                    rot_grace,
                    rot_sigma,
                    rot_cutoff,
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
                    _get_joint_angle_similarity(
                        name,
                        base_joint.angle - compare_joint.angle,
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

        ref_activity = _get_joint_activity(
            name, base_joint.angle, base_joint.velocity_deg_per_sec
        )
        # Symmetric salience ensures moving a limb that should stay neutral still carries weight
        combined_activity = max(ref_activity, USER_ACTIVITY_SALIENCE_WEIGHT * user_activity)
        salience = INACTIVE_JOINT_BASE_WEIGHT + (1.0 - INACTIVE_JOINT_BASE_WEIGHT) * combined_activity
        weight = salience * base_joint.visibility

        weighted_sum += score * weight
        weighted_sqrt_sum += math.sqrt(max(0.0, score)) * weight
        total_weight += weight

        if ref_activity >= 0.35:
            active_joint_scores.append(score)

        if ref_activity >= FRAME_STILLNESS_MIN_REF_ACTIVITY:
            eng_weight = ref_activity * base_joint.visibility
            ref_engagement_sum += ref_activity * eng_weight
            user_engagement_sum += user_activity * eng_weight
            engagement_weight_sum += eng_weight

    if total_weight > 0.0:
        arithmetic_mean = weighted_sum / total_weight
        power_mean = (weighted_sqrt_sum / total_weight) ** 2
        coupled_score = ARITHMETIC_MEAN_BLEND * arithmetic_mean + POWER_MEAN_BLEND * power_mean

        reference_scores = active_joint_scores if active_joint_scores else list(joint_scores.values())
        min_ref_score = min(reference_scores) if reference_scores else 0.0
        coherence_factor = min(1.0, max(0.0, (min_ref_score - 0.45) / 0.3))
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


def _select_macro_indices(base_choreo: list[ChoreoFrame]) -> list[int]:
    """
    Subsamples keyframes to roughly even macro intervals (>= MACRO_STEP_MIN_SEC)
    so dense 30fps bursts don't distort motion energy or waveform correlation.
    """
    if not base_choreo:
        return []

    macro_indices = [0]
    last_time = base_choreo[0].timestamp_sec
    for idx in range(1, len(base_choreo)):
        curr_time = base_choreo[idx].timestamp_sec
        if curr_time - last_time >= MACRO_STEP_MIN_SEC:
            macro_indices.append(idx)
            last_time = curr_time

    last_idx = len(base_choreo) - 1
    if macro_indices[-1] != last_idx and (
        base_choreo[last_idx].timestamp_sec - base_choreo[macro_indices[-1]].timestamp_sec >= 0.10
    ):
        macro_indices.append(last_idx)

    return macro_indices


def _compute_activity_gate(
    base_choreo: list[ChoreoFrame],
    matched_frames: list[Frame | None],
) -> float:
    """
    Combines two trajectory-level gates evaluated over macro (~0.25s) samples:
    1. Energy gate: checks that macro angular travel reaches >= 45% of reference
       (catches standing still / barely moving without clipping slow moves on dense keyframes).
    2. Waveform coherence gate: computes pooled cosine similarity of per-joint
       mean-centered angle trajectories (catches energetic unrelated dancing while
       staying invariant to keyframe density and forgiving to real dance attempts).
    """
    macro_indices = _select_macro_indices(base_choreo)
    if len(macro_indices) < 2:
        return 1.0

    ref_travel = 0.0
    user_travel = 0.0
    tracked_joints: set[str] = set()

    for m in range(1, len(macro_indices)):
        prev_idx = macro_indices[m - 1]
        curr_idx = macro_indices[m]
        prev_base = base_choreo[prev_idx]
        curr_base = base_choreo[curr_idx]
        prev_user = matched_frames[prev_idx]
        curr_user = matched_frames[curr_idx]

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
    normalized_energy = min(1.0, max(0.0, energy_ratio / ENERGY_GATE_FULL_RATIO))
    energy_gate = ENERGY_GATE_FLOOR + (1.0 - ENERGY_GATE_FLOOR) * (
        normalized_energy ** ENERGY_GATE_EXPONENT
    )

    if len(macro_indices) < MIN_COHERENCE_MACRO_SAMPLES:
        return energy_gate

    # Pooled mean-centered pose waveform cosine similarity across tracked joints
    dot_sum = 0.0
    ref_sq_sum = 0.0
    user_sq_sum = 0.0

    for name in tracked_joints:
        ref_samples: list[float] = []
        user_samples: list[float | None] = []

        for idx in macro_indices:
            base_joint = base_choreo[idx].joints.get(name)
            if base_joint is None or base_joint.visibility == 0:
                continue

            ref_samples.append(base_joint.angle)
            user_frame = matched_frames[idx]
            user_joint = user_frame.joints.get(name) if user_frame is not None else None
            if (
                user_joint is not None
                and user_joint.visibility > 0
                and user_joint.angle is not None
            ):
                user_samples.append(user_joint.angle)
            else:
                user_samples.append(None)

        if len(ref_samples) < 2:
            continue

        ref_mean = sum(ref_samples) / len(ref_samples)
        valid_user = [u for u in user_samples if u is not None]
        user_mean = sum(valid_user) / len(valid_user) if valid_user else 0.0

        for r_val, u_val in zip(ref_samples, user_samples):
            r_dev = r_val - ref_mean
            ref_sq_sum += r_dev * r_dev
            if u_val is not None:
                u_dev = u_val - user_mean
                dot_sum += r_dev * u_dev
                user_sq_sum += u_dev * u_dev

    if ref_sq_sum <= 0.0:
        return energy_gate

    cosine = dot_sum / math.sqrt(ref_sq_sum * user_sq_sum) if user_sq_sum > 0.0 else 0.0
    normalized_coherence = min(1.0, max(0.0, cosine / COHERENCE_GATE_FULL_COSINE))
    coherence_gate = COHERENCE_GATE_FLOOR + (1.0 - COHERENCE_GATE_FLOOR) * (
        normalized_coherence ** COHERENCE_GATE_EXPONENT
    )

    return min(energy_gate, coherence_gate)


def _evaluate_alignment(
    base_choreo: list[ChoreoFrame],
    compare_choreo: list[Frame],
    *,
    global_offset: float,
    apply_activity_gate: bool = True,
) -> tuple[list[ScoredFrame], float]:
    # Build per-keyframe candidate lists within the residual sliding window
    keyframe_candidates: list[list[tuple[int, Frame, float, float, dict[str, float]]]] = []
    frame_weights: list[float] = []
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

        candidates: list[tuple[int, Frame, float, float, dict[str, float]]] = []
        for idx in range(window_start_index, window_end_index):
            compare_frame = compare_choreo[idx]
            timestamp_difference, raw_score, joint_scores = _compare_frames(
                base_frame, compare_frame
            )
            aligned_delay = timestamp_difference - global_offset
            weighted_score = raw_score * _get_timestamp_weight(aligned_delay)
            candidates.append((idx, compare_frame, weighted_score, aligned_delay, joint_scores))

        keyframe_candidates.append(candidates)
        frame_weights.append(base_frame.frame_weight if base_frame.frame_weight > 0.0 else 1.0)

    # Monotonic Viterbi DP: prevents backwards time-jumping and dampens sudden delay jitter
    dp_tables: list[list[tuple[float, int, float]] | None] = [None] * len(base_choreo)
    backpointers: list[list[int] | None] = [None] * len(base_choreo)
    prev_non_empty_k: int | None = None

    for k, candidates in enumerate(keyframe_candidates):
        if not candidates:
            continue

        fw = frame_weights[k]
        curr_dp: list[tuple[float, int, float]] = []
        curr_bp: list[int] = []

        if prev_non_empty_k is None:
            for curr_idx, _, weighted_score, aligned_delay, _ in candidates:
                curr_dp.append((weighted_score * fw, curr_idx, aligned_delay))
                curr_bp.append(-1)
        else:
            prev_dp = dp_tables[prev_non_empty_k]
            assert prev_dp is not None

            for curr_idx, _, weighted_score, curr_delay, _ in candidates:
                step_gain = weighted_score * fw
                best_total = float("-inf")
                best_prev_pos = -1

                for prev_pos, (prev_total, prev_idx, prev_delay) in enumerate(prev_dp):
                    if prev_idx > curr_idx:
                        continue
                    jump = abs(curr_delay - prev_delay)
                    jump_penalty = (
                        DELAY_JUMP_PENALTY_PER_SEC
                        * max(0.0, jump - DELAY_JUMP_GRACE_SEC)
                        * fw
                    )
                    dup_penalty = DUPLICATE_FRAME_PENALTY * fw if curr_idx == prev_idx else 0.0
                    total = prev_total + step_gain - jump_penalty - dup_penalty
                    if total > best_total:
                        best_total = total
                        best_prev_pos = prev_pos

                # Fallback if timestamps were non-monotonic in input data
                if best_prev_pos == -1:
                    for prev_pos, (prev_total, _, prev_delay) in enumerate(prev_dp):
                        jump = abs(curr_delay - prev_delay)
                        jump_penalty = (
                            DELAY_JUMP_PENALTY_PER_SEC
                            * max(0.0, jump - DELAY_JUMP_GRACE_SEC)
                            * fw
                        )
                        total = prev_total + step_gain - jump_penalty - 0.25 * fw
                        if total > best_total:
                            best_total = total
                            best_prev_pos = prev_pos

                curr_dp.append((best_total, curr_idx, curr_delay))
                curr_bp.append(best_prev_pos)

        dp_tables[k] = curr_dp
        backpointers[k] = curr_bp
        prev_non_empty_k = k

    # Backtrack optimal monotonic alignment
    # @TODO: known issue: the per-keyframe delay_sec is not precise. Every user frame within the
    #  timestamp tolerance scores the same, ties are broken towards the earliest frame, so even a
    #  perfect copy reports delays drifting from 0 to -0.15 s, and the global offset is coarse
    #  (0.4 s late is found as +0.25 s). The score page (frontend Score.jsx) shows "Too late / Too early /
    #  On time" from delay_sec with the same 0.15 s threshold, so those labels are not reliable. Also,
    #  delay_sec is measured AFTER removing the global offset: a user who is always 0.4 s late sees
    #  "On time!" everywhere. Prefer the frame closest to the expected time on ties, and decide whether
    #  the global offset should be shown to the user as well (DAN-171).
    chosen_positions: list[int | None] = [None] * len(base_choreo)
    if prev_non_empty_k is not None:
        last_dp = dp_tables[prev_non_empty_k]
        assert last_dp is not None
        best_pos = max(
            range(len(last_dp)),
            key=lambda p: (last_dp[p][0], -abs(last_dp[p][2])),
        )
        curr_k = prev_non_empty_k
        while curr_k is not None and best_pos != -1:
            chosen_positions[curr_k] = best_pos
            bp_row = backpointers[curr_k]
            next_pos = bp_row[best_pos] if bp_row is not None else -1
            prev_k = None
            for search_k in range(curr_k - 1, -1, -1):
                if dp_tables[search_k] is not None:
                    prev_k = search_k
                    break
            curr_k = prev_k
            best_pos = next_pos

    final_score_sum = 0.0
    total_frame_weight = 0.0
    scored_frames: list[ScoredFrame] = []
    matched_frames: list[Frame | None] = []

    for k, base_frame in enumerate(base_choreo):
        pos = chosen_positions[k]
        if pos is None:
            scored_frame = ScoredFrame(
                base_frame_id=base_frame.frame_id,
                compare_frame_id=-1,
                timestamp_sec=base_frame.timestamp_sec,
                score=0.0,
                delay_sec=0.0,
                joint_scores={},
            )
            matched_frame = None
        else:
            _, best_frame, best_weighted_score, best_aligned_delay, best_joint_scores = (
                keyframe_candidates[k][pos]
            )
            scored_frame = ScoredFrame(
                base_frame_id=base_frame.frame_id,
                compare_frame_id=best_frame.frame_id,
                timestamp_sec=best_frame.timestamp,
                score=best_weighted_score,
                delay_sec=best_aligned_delay,
                joint_scores=best_joint_scores,
            )
            matched_frame = best_frame

        scored_frames.append(scored_frame)
        matched_frames.append(matched_frame)

        fw = frame_weights[k]
        final_score_sum += scored_frame.score * fw
        total_frame_weight += fw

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

    curved_final_score = _apply_score_curve(final_score)
    for sf in scored_frames:
        sf.score = _apply_score_curve(sf.score)

    clamped_score = int(round(max(0.0, min(1.0, curved_final_score)) * 100))
    return scored_frames, clamped_score, global_offset


def compare_choreos(
    base_choreo: list[ChoreoFrame],
    compare_choreo: list[Frame],
) -> tuple[list[ScoredFrame], int]:
    scored_frames, clamped_score, _ = compare_choreos_with_offset(base_choreo, compare_choreo)
    return scored_frames, clamped_score
