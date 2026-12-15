"""
Tests for full_analysis.choreo_comparator (the DAN-223 scoring algorithm).

The comparator has dozens of tuning constants that change whenever scoring is re-tuned, so these
tests avoid pinning exact scores. They check the things that must stay true however it is tuned:
- the small math helpers keep their shape (full credit inside grace, zero past the cutoff,
  symmetric, monotonic);
- a frame compared with itself scores 1.0, and timing never leaks into the pose score;
- on whole choreographies: copying the instructor gives 100, a constant late start is detected
  and forgiven, and worse dancing always scores lower (perfect > small error > wrong dance / no dance).

The whole-choreography tests use a synthetic dance (sine-shaped joint angles), so they run in
milliseconds and need no video, MediaPipe or files.
"""
import math

import pytest

from full_analysis import choreo_comparator as comparator
from full_analysis.choreo_comparator import (
    _angular_difference_deg,
    _apply_score_curve,
    _compare_frames,
    _get_angle_similarity,
    _get_fixed_similarity,
    _get_timestamp_weight,
    _get_velocity_similarity,
    compare_choreos,
    compare_choreos_with_offset,
)
from full_analysis.choreo_data_model import (
    AudioContext,
    ChoreoFrame,
    DynamicWeights,
    GlobalPosition,
    JointData,
)
from video_analysis.video_frame_model import Frame, Joint

# --- synthetic dance ---------------------------------------------------------------------------
# Every scored joint starts at its neutral standing angle; the "moving" ones swing away from it and
# back once per PERIOD_SEC. Angles and velocities are computed exactly, so the reference (ChoreoFrame)
# and the user (Frame) can be built from the same formula.

PERIOD_SEC = 2.0
DURATION_SEC = 4.0
KEYFRAME_STEP_SEC = 0.25   # the reference is stored as sparse keyframes
USER_STEP_SEC = 0.05       # the user recording is dense (20 fps); every keyframe time lands on a frame

# joint name -> how many degrees it swings away from neutral (0 = held still)
SWING_DEG = {
    'r_shoulder': 70.0,
    'l_shoulder': 70.0,
    'r_elbow': 80.0,
    'l_elbow': 80.0,
    'r_knee': 40.0,
    'l_knee': 40.0,
    'r_shoulder_horiz': 0.0,
    'l_shoulder_horiz': 0.0,
    'r_hip': 0.0,
    'l_hip': 0.0,
    'r_hip_horiz': 0.0,
    'l_hip_horiz': 0.0,
}


def _angle(name, t, phase=0.0):
    """Neutral angle, minus a swing that goes 0 -> full -> 0 over one period."""
    wave = 0.5 - 0.5 * math.cos(2 * math.pi * t / PERIOD_SEC + phase)
    return comparator.NEUTRAL_STANDING_ANGLES[name] - SWING_DEG[name] * wave


def _velocity(name, t, phase=0.0):
    """Exact time derivative of _angle (deg/s)."""
    return -SWING_DEG[name] * 0.5 * (2 * math.pi / PERIOD_SEC) * math.sin(2 * math.pi * t / PERIOD_SEC + phase)


def _times(step):
    count = int(round(DURATION_SEC / step))
    return [round(i * step, 4) for i in range(count + 1)]


def _reference_frame(t, frame_id=0, joints=None, global_position=None):
    if joints is None:
        joints = {
            name: JointData(
                angle=_angle(name, t),
                velocity_deg_per_sec=_velocity(name, t),
                acceleration_deg_per_sec2=0.0,
                visibility=1.0,
                dynamic_weights=DynamicWeights(angle_weight=1.0, kinematic_weight=0.0),
            )
            for name in SWING_DEG
        }
    return ChoreoFrame(
        frame_id=frame_id,
        timestamp_sec=t,
        frame_weight=1.0,
        audio_context=AudioContext(is_beat=False, is_onset=False),
        global_position=global_position or GlobalPosition(hip_y=0.0, body_rotation_deg=0.0),
        joints=joints,
    )


def _user_frame(t, frame_id=0, *, phase=0.0, angle_error=0.0, still=False, joints=None):
    """
    A user frame for the same dance at time t.
    phase      shifts the dance in time (pi = doing the opposite move);
    angle_error adds a constant error to every joint;
    still      = the user just stands in the neutral pose.
    """
    if joints is None:
        joints = {}
        for name in SWING_DEG:
            if still:
                angle, velocity = comparator.NEUTRAL_STANDING_ANGLES[name], 0.0
            else:
                angle, velocity = _angle(name, t, phase) + angle_error, _velocity(name, t, phase)
            joints[name] = Joint(angle=angle, angular_velocity=velocity, visibility=1.0)
    return Frame(frame_id=frame_id, timestamp=t, hip_height=0.0, hip_rotation=0.0, joints=joints)


def _reference_choreo():
    return [_reference_frame(t, i) for i, t in enumerate(_times(KEYFRAME_STEP_SEC))]


def _user_recording(delay=0.0, **kwargs):
    """The user's frames; with delay the user starts late and every frame is shifted by it."""
    return [
        _user_frame(round(t + delay, 4), i, **kwargs)
        for i, t in enumerate(_times(USER_STEP_SEC))
    ]


def _score(user_frames):
    _, score = compare_choreos(_reference_choreo(), user_frames)
    return score


# --- small math helpers ------------------------------------------------------------------------

class TestFixedSimilarity:
    """Linear fall-off: 1.0 up to grace, 0.0 from tolerance, straight line in between."""

    @pytest.mark.parametrize(('diff', 'expected'), [
        (0.0, 1.0),
        (10.0, 1.0),     # exactly at grace
        (20.0, 0.5),     # half way between grace and tolerance
        (30.0, 0.0),     # exactly at tolerance
        (99.0, 0.0),
        (-20.0, 0.5),    # the sign of the difference does not matter
    ])
    def test_shape(self, diff, expected):
        assert _get_fixed_similarity(diff, grace=10.0, tolerance=30.0) == pytest.approx(expected)

    def test_tolerance_not_above_grace_gives_zero_past_grace(self):
        # guards the division by (tolerance - grace)
        assert _get_fixed_similarity(15.0, grace=10.0, tolerance=10.0) == 0.0


class TestAngleSimilarity:
    """Flat-top bell curve: 1.0 up to grace, decays, hard 0.0 from cutoff."""

    def test_full_credit_inside_grace(self):
        assert _get_angle_similarity(13.0, grace=13.0, sigma=23.0, cutoff=56.0) == 1.0

    def test_zero_from_cutoff(self):
        assert _get_angle_similarity(56.0, grace=13.0, sigma=23.0, cutoff=56.0) == 0.0

    def test_symmetric(self):
        assert _get_angle_similarity(-30.0, 13.0, 23.0, 56.0) == _get_angle_similarity(30.0, 13.0, 23.0, 56.0)

    def test_decreases_as_error_grows(self):
        values = [_get_angle_similarity(diff, 13.0, 23.0, 56.0) for diff in range(13, 57)]
        assert all(a >= b for a, b in zip(values, values[1:]))
        assert 0.0 < values[10] < 1.0

    def test_every_scored_joint_has_its_own_params_and_ignored_ones_do_not(self):
        # a joint missing here would silently fall back to DEFAULT_ANGLE_PARAMS
        assert set(comparator.JOINT_ANGLE_PARAMS) == set(comparator.NEUTRAL_STANDING_ANGLES)
        assert not set(comparator.JOINT_ANGLE_PARAMS) & comparator.IGNORED_JOINTS


@pytest.mark.parametrize(('a', 'b', 'expected'), [
    (10.0, 30.0, 20.0),
    (350.0, 10.0, 20.0),     # wraps around 360
    (-170.0, 170.0, 20.0),
    (0.0, 180.0, 180.0),
])
def test_angular_difference_takes_the_short_way_round(a, b, expected):
    assert _angular_difference_deg(a, b) == pytest.approx(expected)


class TestTimestampWeight:
    """How much a match counts depending on how far it is from the expected time."""

    def test_full_weight_inside_tolerance(self):
        assert _get_timestamp_weight(comparator.TIMESTAMP_TOLERANCE_THRESHOLD) == 1.0

    def test_zero_weight_from_cutoff(self):
        assert _get_timestamp_weight(comparator.TIMESTAMP_CUTOFF_THRESHOLD) == 0.0

    def test_half_way_and_symmetric(self):
        middle = (comparator.TIMESTAMP_TOLERANCE_THRESHOLD + comparator.TIMESTAMP_CUTOFF_THRESHOLD) / 2
        assert _get_timestamp_weight(middle) == pytest.approx(0.5)
        assert _get_timestamp_weight(-middle) == pytest.approx(0.5)


class TestVelocitySimilarity:

    def test_same_velocity_is_full_credit(self):
        assert _get_velocity_similarity(100.0, 100.0) == 1.0

    def test_moving_the_opposite_way_is_zero(self):
        assert _get_velocity_similarity(100.0, -100.0) == 0.0

    def test_small_jitter_on_a_still_joint_is_full_credit(self):
        # reference joint is (almost) not moving -> compared by absolute difference, not ratio
        assert _get_velocity_similarity(5.0, -15.0) == 1.0

    def test_speed_within_the_full_ratio_band_is_full_credit(self):
        assert _get_velocity_similarity(100.0, 150.0) == 1.0

    def test_much_faster_than_reference_is_zero(self):
        assert _get_velocity_similarity(100.0, 100.0 * comparator.VELOCITY_MAX_RATIO) == 0.0


class TestScoreCurve:
    """The final S-curve that turns the raw 0..1 score into the user-facing one."""

    def test_keeps_the_ends(self):
        assert _apply_score_curve(0.0) == 0.0
        assert _apply_score_curve(1.0) == pytest.approx(1.0)

    def test_clamps_out_of_range_input(self):
        assert _apply_score_curve(-0.5) == 0.0
        assert _apply_score_curve(1.5) == pytest.approx(1.0)

    def test_passes_through_the_pivot(self):
        assert _apply_score_curve(comparator.SCORE_CURVE_PIVOT_X) == pytest.approx(comparator.SCORE_CURVE_PIVOT_Y)

    def test_is_increasing(self):
        values = [_apply_score_curve(i / 100) for i in range(101)]
        assert all(a < b for a, b in zip(values, values[1:]))


# --- one frame against one frame ---------------------------------------------------------------

class TestCompareFrames:

    def test_identical_pose_scores_one(self):
        delay, score, joint_scores = _compare_frames(_reference_frame(0.5), _user_frame(0.5))

        assert delay == 0.0
        assert score == pytest.approx(1.0)
        assert set(joint_scores) == set(SWING_DEG)
        assert all(value == pytest.approx(1.0) for value in joint_scores.values())

    def test_time_difference_is_returned_but_does_not_change_the_score(self):
        # timing is judged later (alignment step); here only the pose counts
        delay, score, _ = _compare_frames(_reference_frame(0.5), _user_frame(0.5).model_copy(update={'timestamp': 0.8}))

        assert delay == pytest.approx(0.3)
        assert score == pytest.approx(1.0)

    def test_ignored_joints_are_not_scored(self):
        reference = _reference_frame(0.5)
        reference.joints['l_ankle'] = reference.joints['l_knee'].model_copy(update={'angle': 90.0})
        user = _user_frame(0.5)
        user.joints['l_ankle'] = Joint(angle=0.0, visibility=1.0)   # completely wrong ankle

        _, score, joint_scores = _compare_frames(reference, user)

        assert 'l_ankle' not in joint_scores
        assert score == pytest.approx(1.0)

    def test_joint_invisible_in_reference_is_skipped(self):
        reference = _reference_frame(0.5)
        reference.joints['l_elbow'] = reference.joints['l_elbow'].model_copy(update={'visibility': 0.0})
        user = _user_frame(0.5)
        user.joints['l_elbow'] = Joint(angle=0.0, visibility=1.0)

        _, score, joint_scores = _compare_frames(reference, user)

        assert 'l_elbow' not in joint_scores
        assert score == pytest.approx(1.0)

    def test_joint_missing_or_invisible_on_user_scores_zero(self):
        user = _user_frame(0.5)
        del user.joints['l_elbow']
        user.joints['r_elbow'] = user.joints['r_elbow'].model_copy(update={'visibility': 0.0})

        _, score, joint_scores = _compare_frames(_reference_frame(0.5), user)

        assert joint_scores['l_elbow'] == 0.0
        assert joint_scores['r_elbow'] == 0.0
        assert score < 1.0

    def test_wrong_pose_scores_lower_than_close_pose(self):
        reference = _reference_frame(1.0)   # mid-move: arms and knees bent away from neutral
        _, close, _ = _compare_frames(reference, _user_frame(1.0, angle_error=25.0))
        _, far, _ = _compare_frames(reference, _user_frame(1.0, angle_error=40.0))
        _, still, _ = _compare_frames(reference, _user_frame(1.0, still=True))

        assert 1.0 > close > far > still

    def test_hip_height_and_rotation_count_when_present(self):
        reference = _reference_frame(0.5, global_position=GlobalPosition(hip_y=0.3, body_rotation_deg=90.0))
        _, matching, _ = _compare_frames(reference, _user_frame(0.5).model_copy(update={'hip_height': 0.3, 'hip_rotation': 90.0}))
        _, wrong, _ = _compare_frames(reference, _user_frame(0.5).model_copy(update={'hip_height': 0.0, 'hip_rotation': -90.0}))

        assert matching == pytest.approx(1.0)
        assert wrong < matching


# --- whole choreography ------------------------------------------------------------------------

class TestCompareChoreos:

    @pytest.mark.parametrize(('reference', 'user'), [
        ([], [_user_frame(0.0)]),
        ([_reference_frame(0.0)], []),
    ])
    def test_empty_input_is_rejected(self, reference, user):
        with pytest.raises(ValueError):
            compare_choreos_with_offset(reference, user)

    def test_copying_the_instructor_exactly_scores_100(self):
        scored_frames, score, offset = compare_choreos_with_offset(_reference_choreo(), _user_recording())

        assert score == 100
        assert offset == 0.0
        assert len(scored_frames) == len(_reference_choreo())   # one result per keyframe
        # every keyframe found a user frame within the full-credit time window
        # (not necessarily delay 0: frames a little earlier/later can score the same, see COVERAGE.md)
        assert all(frame.compare_frame_id != -1 for frame in scored_frames)
        assert all(abs(frame.delay_sec) <= comparator.TIMESTAMP_TOLERANCE_THRESHOLD + 1e-9 for frame in scored_frames)

    def test_being_a_few_degrees_off_still_scores_100(self):
        assert _score(_user_recording(angle_error=5.0)) == 100

    @pytest.mark.parametrize(('delay', 'direction'), [(0.4, 1), (-0.3, -1)], ids=['late', 'early'])
    def test_constant_time_shift_is_detected_and_forgiven(self, delay, direction):
        # reaction / webcam latency: the user does everything right, just shifted in time.
        # 0.4 s is past the per-keyframe search window, so only the global offset can catch it.
        _, score, offset = compare_choreos_with_offset(_reference_choreo(), _user_recording(delay=delay))

        assert offset * direction > 0
        assert score == 100

    def test_matched_user_frames_never_go_back_in_time(self):
        scored_frames, _, _ = compare_choreos_with_offset(_reference_choreo(), _user_recording(angle_error=20.0))

        matched = [frame.compare_frame_id for frame in scored_frames if frame.compare_frame_id != -1]
        assert matched == sorted(matched)

    def test_keyframe_with_no_user_frame_nearby_scores_zero(self):
        # the user recording stops half way through the reference
        user = [frame for frame in _user_recording() if frame.timestamp <= 1.5]

        scored_frames, score, _ = compare_choreos_with_offset(_reference_choreo(), user)

        late = [frame for frame in scored_frames if frame.timestamp_sec > 2.5]
        assert late and all(frame.compare_frame_id == -1 and frame.score == 0.0 for frame in late)
        assert score < 100

    def test_worse_dancing_always_scores_lower(self):
        scores = [
            _score(_user_recording()),
            _score(_user_recording(angle_error=25.0)),
            _score(_user_recording(angle_error=30.0)),
            _score(_user_recording(angle_error=40.0)),
        ]

        assert scores == sorted(scores, reverse=True)
        assert len(set(scores)) == len(scores)   # strictly lower each time

    @pytest.mark.parametrize('kwargs', [
        {'phase': math.pi},
        {'still': True},
        {'angle_error': 60.0},
    ], ids=['opposite_move', 'standing_still', 'every_joint_60_deg_off'])
    def test_not_doing_the_dance_scores_low(self, kwargs):
        assert _score(_user_recording(**kwargs)) < 30

    def test_compare_choreos_is_the_same_without_the_offset(self):
        reference, user = _reference_choreo(), _user_recording(angle_error=10.0)

        frames, score = compare_choreos(reference, user)
        frames_with_offset, score_with_offset, _ = compare_choreos_with_offset(reference, user)

        assert score == score_with_offset
        assert frames == frames_with_offset
