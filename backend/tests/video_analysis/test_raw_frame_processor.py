"""
Tests for video_analysis.raw_frame_processor: turning the MediaPipe landmarks the browser sends
for a dance attempt into Frames (joint angles, velocities, accelerations, hip height and rotation).

This runs for every dance attempt, before scoring. The poses come from tests/video_analysis/
pose_builder.py, so every expected angle is known in advance; no video or MediaPipe is involved.
"""
import math

import pytest

from video_analysis.raw_frame_processor import (
    DEFAULT_FPS,
    MAX_SMOOTHING_WINDOW,
    _calculate_frame_dt,
    _calculate_variable_dt_kinematics_and_height,
    _select_smoothing_params,
    process_raw_frames,
)
from video_analysis.video_frame_model import Frame, Joint, RawFrame

from tests.video_analysis.pose_builder import pose, raw_frame


def _frames_at(fps, count, **pose_kwargs):
    return [raw_frame(round(i / fps, 4), **pose_kwargs) for i in range(count)]


def _bending_elbow(timestamps, deg_per_sec, start_deg=170.0):
    """The left elbow bends at a constant speed; the timestamps may be uneven."""
    return [raw_frame(t, l_elbow_deg=start_deg - deg_per_sec * t) for t in timestamps]


def _middle(frames):
    """Frames away from both ends, where the smoothing and the differences are not one-sided."""
    return frames[len(frames) // 4: -len(frames) // 4]


class TestInputValidation:

    def test_playback_speed_must_be_positive(self):
        with pytest.raises(ValueError):
            process_raw_frames(_frames_at(30, 3), playback_speed=0.0)

    def test_no_frames_is_rejected(self):
        with pytest.raises(ValueError):
            process_raw_frames([])

    @pytest.mark.parametrize('field', ['world_landmarks', 'vis_landmarks'])
    def test_wrong_number_of_landmarks_is_rejected(self, field):
        frame = raw_frame(0.0)
        frame[field] = frame[field][:32]

        with pytest.raises(ValueError, match='33 landmarks'):
            process_raw_frames([frame])

    def test_landmark_with_too_few_values_is_rejected(self):
        frame = raw_frame(0.0)
        frame['world_landmarks'][5] = [0.0, 0.0, 0.0]   # visibility missing

        with pytest.raises(ValueError, match='at least 4 values'):
            process_raw_frames([frame])

    def test_accepts_dicts_and_raw_frame_objects(self):
        frames = process_raw_frames([raw_frame(0.0), RawFrame.model_validate(raw_frame(0.1))])

        assert [frame.timestamp for frame in frames] == [0.0, 0.1]


class TestPose:

    @pytest.mark.parametrize('elbow_deg', [180.0, 135.0, 90.0, 45.0])
    def test_elbow_angle_is_measured(self, elbow_deg):
        frames = process_raw_frames(_frames_at(30, 10, l_elbow_deg=elbow_deg, r_elbow_deg=90.0))

        assert all(frame.joints['l_elbow'].angle == pytest.approx(elbow_deg, abs=0.1) for frame in frames)
        assert all(frame.joints['r_elbow'].angle == pytest.approx(90.0, abs=0.1) for frame in frames)

    def test_one_frame_per_input_with_all_joints(self):
        frames = process_raw_frames(_frames_at(30, 7))

        assert [frame.frame_id for frame in frames] == list(range(7))
        assert set(frames[0].joints) == {
            'r_elbow', 'l_elbow', 'r_shoulder', 'l_shoulder', 'r_shoulder_horiz', 'l_shoulder_horiz',
            'r_hip', 'l_hip', 'r_hip_horiz', 'l_hip_horiz', 'r_knee', 'l_knee',
            'r_ankle', 'l_ankle', 'r_torso', 'l_torso',
        }

    def test_custom_joint_config_is_used(self):
        frames = process_raw_frames(_frames_at(30, 3), joints_config={'elbow': (11, 13, 15)})

        assert set(frames[0].joints) == {'elbow'}

    def test_joint_visibility_is_the_lowest_of_its_three_landmarks(self):
        frames = process_raw_frames(_frames_at(30, 3, l_wrist_visibility=0.3))

        assert frames[0].joints['l_elbow'].visibility == pytest.approx(0.3)
        assert frames[0].joints['r_elbow'].visibility == pytest.approx(1.0)

    @pytest.mark.parametrize('rotation_deg', [0.0, 45.0, 90.0, -60.0])
    def test_body_rotation_is_measured(self, rotation_deg):
        frames = process_raw_frames(_frames_at(30, 5, rotation_deg=rotation_deg))

        assert frames[0].hip_rotation == pytest.approx(rotation_deg, abs=0.1)

    def test_frame_with_no_person_does_not_crash(self):
        # MediaPipe found nobody: all landmarks are zero, so every angle is undefined
        empty = {'timestamp': 0.0, 'world_landmarks': [[0.0] * 4] * 33, 'vis_landmarks': [[0.0] * 4] * 33}

        frames = process_raw_frames([empty])

        assert all(joint.angle == 0.0 for joint in frames[0].joints.values())
        assert frames[0].hip_height == 0.0


class TestHipHeight:

    def test_standing_is_higher_than_squatting(self):
        # 15 frames standing, 15 squatting (hips lower in the picture), then standing again
        hips = [0.5] * 15 + [0.7] * 15 + [0.5] * 15
        frames = process_raw_frames([raw_frame(i / 30, image_hip_y=y) for i, y in enumerate(hips)])

        standing, squatting = frames[7].hip_height, frames[22].hip_height
        assert standing > squatting
        assert squatting == pytest.approx(0.0, abs=0.01)   # the lowest position is the baseline

    def test_same_height_all_the_time_is_zero(self):
        frames = process_raw_frames(_frames_at(30, 10))

        assert all(frame.hip_height == pytest.approx(0.0) for frame in frames)


class TestKinematics:

    def test_constant_bend_speed_is_measured(self):
        timestamps = [i / 30 for i in range(30)]
        frames = process_raw_frames(_bending_elbow(timestamps, deg_per_sec=90.0))

        for frame in _middle(frames):
            joint = frame.joints['l_elbow']
            # angle goes down -> velocity is negative
            assert joint.angular_velocity == pytest.approx(-90.0, rel=0.05)
            assert joint.angular_acceleration == pytest.approx(0.0, abs=20.0)
            assert frame.joints['r_elbow'].angular_velocity == pytest.approx(0.0, abs=0.5)

    @staticmethod
    def _dropped_frames():
        """A 30 fps webcam that drops every third frame: the gaps are 1/30 s or 2/30 s."""
        timestamps, t = [], 0.0
        for i in range(40):
            timestamps.append(round(t, 4))
            t += (1 / 30) if i % 3 else (2 / 30)
        return process_raw_frames(_bending_elbow(timestamps, deg_per_sec=60.0))

    def test_uneven_webcam_frame_rate_gives_the_right_average_speed(self):
        velocities = [frame.joints['l_elbow'].angular_velocity for frame in _middle(self._dropped_frames())]

        assert sum(velocities) / len(velocities) == pytest.approx(-60.0, rel=0.05)

    @pytest.mark.xfail(strict=True, reason=(
        'known bug (DAN-171): the Savitzky-Golay smoothing treats frames as evenly spaced, so with '
        'dropped frames the per-frame speed swings about +-30% around the real one (-54 / -79 for -60). '
        'Remove this mark once the smoothing takes the timestamps into account.'
    ))
    def test_uneven_webcam_frame_rate_gives_the_same_speed_on_every_frame(self):
        for frame in _middle(self._dropped_frames()):
            assert frame.joints['l_elbow'].angular_velocity == pytest.approx(-60.0, rel=0.1)

    def test_playback_speed_scales_the_velocity(self):
        raw = _bending_elbow([i / 30 for i in range(30)], deg_per_sec=90.0)

        normal = process_raw_frames(raw, playback_speed=1.0)
        slowed = process_raw_frames(raw, playback_speed=2.0)

        middle = len(raw) // 2
        assert slowed[middle].joints['l_elbow'].angular_velocity == pytest.approx(
            normal[middle].joints['l_elbow'].angular_velocity / 2, rel=0.01
        )

    def test_repeated_timestamps_do_not_divide_by_zero(self):
        raw = _bending_elbow([0.0, 0.0, 0.0, 0.1, 0.1, 0.2], deg_per_sec=60.0)

        frames = process_raw_frames(raw)

        for frame in frames:
            for joint in frame.joints.values():
                assert math.isfinite(joint.angular_velocity)
                assert math.isfinite(joint.angular_acceleration)

    def test_single_frame_has_no_motion(self):
        frame = process_raw_frames([raw_frame(0.0, l_elbow_deg=90.0)])[0]

        assert frame.joints['l_elbow'].angular_velocity == 0.0
        assert frame.joints['l_elbow'].angular_acceleration == 0.0

    def test_two_frames_have_velocity_but_no_acceleration(self):
        frames = process_raw_frames([raw_frame(0.0, l_elbow_deg=170.0), raw_frame(0.1, l_elbow_deg=160.0)])

        assert frames[0].joints['l_elbow'].angular_velocity == pytest.approx(-100.0, rel=0.01)
        assert frames[1].joints['l_elbow'].angular_velocity == pytest.approx(-100.0, rel=0.01)
        assert all(frame.joints['l_elbow'].angular_acceleration == 0.0 for frame in frames)

    def test_joint_without_angle_gets_zero_motion_and_does_not_break_its_neighbours(self):
        # process_raw_frames always measures an angle, but Frame allows None: the maths must cope
        def frame(i, angle):
            return Frame(frame_id=i, timestamp=i * 0.1, joints={'knee': Joint(angle=angle, visibility=1.0)})

        frames = [frame(0, 100.0), frame(1, None), frame(2, 120.0), frame(3, None)]

        _calculate_variable_dt_kinematics_and_height(frames, [0.0] * 4, fallback_dt=0.1, playback_speed=1.0)

        assert [f.joints['knee'].angular_velocity for f in frames] == [0.0, 0.0, 0.0, 0.0]
        assert all(f.joints['knee'].angular_acceleration == 0.0 for f in frames)


class TestFrameTiming:

    def test_frame_gap_is_the_median_of_the_gaps(self):
        frames = [RawFrame(**raw_frame(t)) for t in (0.0, 0.1, 0.2, 0.5, 0.6)]

        assert _calculate_frame_dt(frames) == pytest.approx(0.1)

    @pytest.mark.parametrize('timestamps', [[0.0], [1.0, 1.0, 1.0]], ids=['single_frame', 'all_same_time'])
    def test_unknown_frame_gap_falls_back_to_30_fps(self, timestamps):
        frames = [RawFrame(**raw_frame(t)) for t in timestamps]

        assert _calculate_frame_dt(frames) == pytest.approx(1 / DEFAULT_FPS)

    @pytest.mark.parametrize(('fps', 'expected'), [
        (15, (5, 2)),                      # short window -> lower polynomial order
        (30, (9, 3)),                      # ~0.27 s worth of frames, always odd
        (60, (MAX_SMOOTHING_WINDOW, 3)),   # capped
        (5, (5, 2)),                       # never below the minimum
    ])
    def test_smoothing_window_covers_the_same_time_at_any_fps(self, fps, expected):
        assert _select_smoothing_params(1 / fps) == expected
