"""
Tests for full_analysis.choreo_encoder (turning the instructor's analysed video frames and the music's
beats/onsets into the keyframes the comparator scores against) and full_analysis.choreo_analyzer
(the function that wires video analysis, music analysis and the encoder together).

Frames are built by hand with one or two joints, so it is obvious why a frame becomes a keyframe.
"""
from unittest.mock import patch

import numpy as np
import pytest

from full_analysis import choreo_encoder as encoder
from full_analysis.choreo_analyzer import perform_full_analysis
from full_analysis.choreo_encoder import _audio_context, _select_frames, encode_to_choreo
from video_analysis.video_frame_model import Frame, Joint


def _frame(i, t, *, angle=90.0, velocity=0.0, acceleration=0.0, visibility=1.0, extra=None,
           hip_height=0.2, hip_rotation=10.0):
    joints = {'l_elbow': Joint(angle=angle, angular_velocity=velocity,
                               angular_acceleration=acceleration, visibility=visibility)}
    joints.update(extra or {})
    return Frame(frame_id=i, timestamp=t, joints=joints, hip_height=hip_height, hip_rotation=hip_rotation)


def _selected_ids(frames):
    return [frame.frame_id for frame, _ in _select_frames(frames)]


def _no_audio():
    return np.array([]), (120.0, np.array([]))


class TestSelectFrames:
    """Which video frames become keyframes."""

    def test_no_frames_no_keyframes(self):
        assert _select_frames([]) == []

    def test_first_and_last_frame_are_always_kept(self):
        frames = [_frame(i, i * 0.1) for i in range(3)]   # nothing happens, too short for a hold

        assert _selected_ids(frames) == [0, 2]

    def test_single_frame_is_kept_once(self):
        assert _selected_ids([_frame(0, 0.0)]) == [0]

    def test_holding_still_adds_a_hold_keyframe_after_half_a_second(self):
        frames = [_frame(i, round(i * 0.15, 2)) for i in range(13)]   # 1.8 s of standing still

        selected = _select_frames(frames)

        holds = [frame.frame_id for frame, is_hold in selected if is_hold]
        assert holds == [4, 8, 12]   # 0.6 s, 1.2 s, 1.8 s: the first frame more than 0.5 s after the last keyframe

    def test_controlled_move_is_kept_once_it_moved_enough(self):
        # 5° per frame at 50°/s: a keyframe every time the joint moved 15° since the last one
        frames = [_frame(i, i * 0.1, angle=90.0 + 5 * i, velocity=50.0) for i in range(7)]

        assert _selected_ids(frames) == [0, 3, 6]

    def test_fast_move_needs_a_bigger_change_or_a_sharp_acceleration(self):
        fast = 200.0   # above FAST_VELOCITY_THRESHOLD_DEG_PER_SEC
        small_change = [_frame(0, 0.0), _frame(1, 0.03, angle=110.0, velocity=fast), _frame(2, 0.06, angle=110.0)]
        sharp = [_frame(0, 0.0), _frame(1, 0.03, angle=110.0, velocity=fast, acceleration=500.0), _frame(2, 0.06, angle=110.0)]
        big_change = [_frame(0, 0.0), _frame(1, 0.03, angle=125.0, velocity=fast), _frame(2, 0.06, angle=125.0)]

        assert _selected_ids(small_change) == [0, 2]   # 20° at high speed is not enough on its own
        assert _selected_ids(sharp) == [0, 1, 2]
        assert _selected_ids(big_change) == [0, 1, 2]

    def test_ignored_joints_do_not_create_keyframes(self):
        # the ankle swings 60°, the elbow does not move: still no keyframe in between
        frames = [
            _frame(i, i * 0.1, extra={'l_ankle': Joint(angle=90.0 + 60 * (i % 2), angular_velocity=50.0, visibility=1.0)})
            for i in range(4)
        ]

        assert _selected_ids(frames) == [0, 3]

    def test_ignored_joints_count_when_there_is_nothing_else(self):
        def frame(i, angle):
            return Frame(frame_id=i, timestamp=i * 0.1,
                         joints={'l_ankle': Joint(angle=angle, angular_velocity=50.0, visibility=1.0)})

        assert [f.frame_id for f, _ in _select_frames([frame(0, 90.0), frame(1, 120.0), frame(2, 120.0)])] == [0, 1, 2]

    def test_poorly_visible_joints_do_not_create_keyframes(self):
        frames = [_frame(i, i * 0.1, angle=90.0 + 20 * i, velocity=50.0, visibility=0.3) for i in range(4)]

        assert _selected_ids(frames) == [0, 3]


class TestAudioContext:

    @pytest.mark.parametrize(('timestamp', 'is_onset', 'is_beat'), [
        (1.0, True, False),
        (1.09, True, False),     # within the tolerance
        (1.2, False, False),
        (2.05, False, True),
    ])
    def test_frame_near_an_onset_or_beat_is_flagged(self, timestamp, is_onset, is_beat):
        context = _audio_context(timestamp, np.array([1.0]), np.array([2.0]))

        assert (context.is_onset, context.is_beat) == (is_onset, is_beat)

    def test_no_music_events_means_no_flags(self):
        context = _audio_context(1.0, np.array([]), np.array([]))

        assert not context.is_onset and not context.is_beat


class TestEncodeToChoreo:

    def test_keyframes_keep_ids_times_pose_and_hip_position(self):
        frames = [_frame(0, 0.0, angle=80.0, velocity=10.0, acceleration=5.0), _frame(1, 0.1)]

        choreo = encode_to_choreo(_no_audio(), frames)

        first = choreo[0]
        assert [c.frame_id for c in choreo] == [0, 1]
        assert first.timestamp_sec == 0.0
        assert first.joints['l_elbow'].angle == 80.0
        assert first.joints['l_elbow'].velocity_deg_per_sec == 10.0
        assert first.joints['l_elbow'].acceleration_deg_per_sec2 == 5.0
        assert (first.global_position.hip_y, first.global_position.body_rotation_deg) == (0.2, 10.0)

    def test_frame_weight_grows_on_the_music_and_on_holds(self):
        # standing still, a frame every 0.15 s: keyframes 0 (on a beat), 4 (a hold at 0.6 s, also on
        # an onset), 8 (a hold at 1.2 s) and 9 (the last frame)
        frames = [_frame(i, round(i * 0.15, 2)) for i in range(10)]
        onsets, beats = np.array([0.6]), np.array([0.0])

        weights = {c.frame_id: c.frame_weight for c in encode_to_choreo((onsets, (120.0, beats)), frames)}

        assert weights == pytest.approx({
            0: encoder.AUDIO_WEIGHT_MULTIPLIER,
            4: encoder.AUDIO_WEIGHT_MULTIPLIER * encoder.HOLD_WEIGHT_MULTIPLIER,
            8: encoder.HOLD_WEIGHT_MULTIPLIER,
            9: 1.0,
        })

    @pytest.mark.parametrize(('velocity', 'angle_weight', 'kinematic_weight'), [
        (0.0, encoder.STATIC_ANGLE_WEIGHT_MULTIPLIER, encoder.STATIC_KINEMATIC_WEIGHT_MULTIPLIER),
        (-60.0, encoder.SLOW_ANGLE_WEIGHT_MULTIPLIER, encoder.SLOW_KINEMATIC_WEIGHT_MULTIPLIER),
        (200.0, encoder.FAST_ANGLE_WEIGHT_MULTIPLIER, encoder.FAST_KINEMATIC_WEIGHT_MULTIPLIER),
    ], ids=['still', 'slow', 'fast'])
    def test_the_faster_the_joint_the_more_its_motion_counts(self, velocity, angle_weight, kinematic_weight):
        choreo = encode_to_choreo(_no_audio(), [_frame(0, 0.0, velocity=velocity)])

        weights = choreo[0].joints['l_elbow'].dynamic_weights
        assert (weights.angle_weight, weights.kinematic_weight) == (angle_weight, kinematic_weight)

    def test_poorly_visible_joints_are_left_out(self):
        frame = _frame(0, 0.0, extra={'r_elbow': Joint(angle=90.0, visibility=0.2)})

        choreo = encode_to_choreo(_no_audio(), [frame])

        assert set(choreo[0].joints) == {'l_elbow'}

    def test_missing_values_become_zero(self):
        frame = Frame(frame_id=0, timestamp=0.0, joints={'l_elbow': Joint(visibility=1.0)})

        choreo_frame = encode_to_choreo(_no_audio(), [frame])[0]
        joint = choreo_frame.joints['l_elbow']

        assert (joint.angle, joint.velocity_deg_per_sec, joint.acceleration_deg_per_sec2) == (0.0, 0.0, 0.0)
        assert (choreo_frame.global_position.hip_y, choreo_frame.global_position.body_rotation_deg) == (0.0, 0.0)

    def test_audio_can_be_plain_lists(self):
        choreo = encode_to_choreo(([0.0], (120.0, [])), [_frame(0, 0.0)])

        assert choreo[0].audio_context.is_onset


def test_full_analysis_feeds_video_frames_and_music_into_the_encoder():
    frames = [_frame(0, 0.0), _frame(1, 0.1)]
    beats, onsets = np.array([0.0]), np.array([0.1])

    with patch('full_analysis.choreo_analyzer.analyze_dance_video', return_value=frames) as analyse, \
            patch('full_analysis.choreo_analyzer.MusicLoader') as loader, \
            patch('full_analysis.choreo_analyzer.MusicProcessor') as processor:
        processor.return_value.beat_detection.return_value = (120.0, beats)
        processor.return_value.onset_detection.return_value = onsets

        choreo = perform_full_analysis('/videos/clip.mp4')

    analyse.assert_called_once_with('/videos/clip.mp4')
    loader.return_value.load_track.assert_called_once_with('/videos/clip.mp4')
    audio = loader.return_value.load_track.return_value
    processor.return_value.beat_detection.assert_called_once_with(audio, 'multifeature')
    processor.return_value.onset_detection.assert_called_once_with(audio, 'superflux')
    assert [c.frame_id for c in choreo] == [0, 1]
    assert choreo[0].audio_context.is_beat and choreo[1].audio_context.is_onset
