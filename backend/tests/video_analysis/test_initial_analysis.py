"""
Tests for video_analysis.initial_analysis: the maths helpers, and analyze_dance_video, which turns
an instructor's video into Frames.

analyze_dance_video is tested on tiny videos written by OpenCV into a temp folder, with MediaPipe's
PoseLandmarker replaced by a fake that returns poses from tests/video_analysis/pose_builder.py.
So the real frame loop runs (reading, frame skipping, mirroring, resizing, lost tracking,
validation) without the model file and in milliseconds.
"""
from types import SimpleNamespace
from unittest.mock import patch

import cv2
import numpy as np
import pytest

from video_analysis.initial_analysis import (
    analyze_dance_video,
    calculate_3d_angle,
    calculate_kinematics_and_height,
    default_progress_reporter,
    extract_pose_features,
    JOINT_CONFIG,
    smooth_coordinates,
)
from video_analysis.validation import VideoValidationError
from video_analysis.video_frame_model import Frame, Joint

from tests.video_analysis.pose_builder import pose


# --- maths helpers -----------------------------------------------------------------------------

@pytest.mark.parametrize(('c', 'expected'), [
    ((0, 1, 0), 90.0),
    ((-1, 0, 0), 180.0),
    ((1, 0, 0), 0.0),
    ((1, 1, 0), 45.0),
    ((0, 0, 5), 90.0),   # works in 3D and the arm length does not matter
])
def test_3d_angle_at_the_middle_point(c, expected):
    a, b = np.array([1.0, 0.0, 0.0]), np.array([0.0, 0.0, 0.0])

    assert calculate_3d_angle(a, b, np.array(c, dtype=float)) == pytest.approx(expected)


def test_3d_angle_with_a_zero_length_limb_is_zero():
    point = np.array([1.0, 2.0, 3.0])

    assert calculate_3d_angle(point, point, np.array([0.0, 0.0, 0.0])) == 0.0


class TestExtractPoseFeatures:

    def test_angles_visibility_hip_height_and_rotation(self):
        world, vis = pose(l_elbow_deg=90.0, rotation_deg=30.0, l_wrist_visibility=0.4)

        joints, hip_y_norm, rotation = extract_pose_features(np.array(world), np.array(vis), JOINT_CONFIG)

        assert joints['l_elbow'].angle == pytest.approx(90.0)
        assert joints['l_elbow'].visibility == pytest.approx(0.4)   # lowest of shoulder, elbow, wrist
        assert hip_y_norm == pytest.approx(0.5 / 0.8)                # hips at 0.5, body from 0.1 to 0.9
        assert rotation == pytest.approx(30.0)

    def test_hip_height_is_zero_when_the_body_is_too_small_to_measure(self):
        world, vis = pose()
        vis = np.array(vis)
        vis[0, 1] = 0.85   # nose almost at the ankles: body height 0.05 in the picture

        _, hip_y_norm, _ = extract_pose_features(np.array(world), vis, JOINT_CONFIG)

        assert hip_y_norm == 0.0


class TestSmoothCoordinates:

    def test_removes_a_one_frame_spike_and_keeps_visibility(self):
        coords = np.zeros((15, 33, 4))
        coords[:, :, 3] = 0.8
        coords[7, 5, 0] = 1.0   # one landmark jumps for one frame

        smoothed = smooth_coordinates(coords)

        assert abs(smoothed[7, 5, 0]) < 0.6
        assert np.all(smoothed[:, :, 3] == 0.8)   # visibility is not smoothed
        assert coords[7, 5, 0] == 1.0             # the input is not changed

    def test_short_input_uses_a_shorter_window(self):
        coords = np.zeros((6, 33, 4))
        coords[3, 0, 0] = 1.0

        smoothed = smooth_coordinates(coords, window_length=11, polyorder=3)   # window becomes 5

        assert smoothed[3, 0, 0] < 1.0

    @pytest.mark.parametrize('frames', [0, 3])
    def test_too_short_to_smooth_is_returned_as_is(self, frames):
        coords = np.random.default_rng(0).random((frames, 33, 4))

        assert np.array_equal(smooth_coordinates(coords, window_length=11, polyorder=3), coords)


def test_kinematics_with_a_fixed_frame_rate():
    # used for the instructor video, which always has an even frame rate
    frames = [
        Frame(frame_id=i, timestamp=i * 0.1, joints={'knee': Joint(angle=angle, visibility=1.0)})
        for i, angle in enumerate([100.0, 110.0, 130.0, 160.0])
    ]

    calculate_kinematics_and_height(frames, [0.5, 0.6, 0.0, 0.6], dt=0.1, playback_speed=1.0)

    assert [f.joints['knee'].angular_velocity for f in frames] == [0.0, 100.0, 200.0, 300.0]
    assert [f.joints['knee'].angular_acceleration for f in frames] == [0.0, 0.0, 1000.0, 1000.0]
    # hip height is measured from the lowest hip position; 0.0 means "not measured" and is skipped
    assert [f.hip_height for f in frames] == [pytest.approx(0.1), 0.0, None, 0.0]


def test_default_progress_reporter_prints_progress(capsys):
    default_progress_reporter(10, 40, 25.0)

    assert '10/40 (25.0%)' in capsys.readouterr().out


# --- analyze_dance_video -----------------------------------------------------------------------

def _write_video(path, *, frames=12, fps=30, width=320, height=240, left_black_right_white=False):
    writer = cv2.VideoWriter(str(path), cv2.VideoWriter_fourcc(*'MJPG'), fps, (width, height))
    for _ in range(frames):
        image = np.full((height, width, 3), 128, np.uint8)
        if left_black_right_white:
            image[:, : width // 2] = 0
            image[:, width // 2:] = 255
        writer.write(image)
    writer.release()
    return str(path)


def _landmarks(rows):
    return [SimpleNamespace(x=x, y=y, z=z, visibility=v) for x, y, z, v in rows]


class FakeLandmarker:
    """Stands in for MediaPipe's PoseLandmarker: returns the next pose from a list (None = nobody found)."""

    def __init__(self, poses):
        self.poses = list(poses)
        self.images = []

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False

    def detect_for_video(self, image, timestamp_ms):
        self.images.append(image.numpy_view().copy())
        landmarks = self.poses.pop(0) if self.poses else pose()
        if landmarks is None:
            return SimpleNamespace(pose_landmarks=[], pose_world_landmarks=[])
        world, vis = landmarks
        return SimpleNamespace(pose_landmarks=[_landmarks(vis)], pose_world_landmarks=[_landmarks(world)])


@pytest.fixture
def model_file(tmp_path):
    path = tmp_path / 'model.task'
    path.write_bytes(b'not a real model; the landmarker is faked')
    return str(path)


def _analyse(video, model_file, poses=(), **kwargs):
    landmarker = FakeLandmarker(poses)
    target = 'video_analysis.initial_analysis.vision.PoseLandmarker.create_from_options'
    with patch(target, return_value=landmarker):
        frames = analyze_dance_video(video, model_path=model_file, progress_callback=kwargs.pop('progress', lambda *a: None), **kwargs)
    return frames, landmarker


class TestAnalyzeDanceVideo:

    def test_file_that_is_not_a_video_is_rejected(self, tmp_path, model_file):
        bad = tmp_path / 'notes.txt'
        bad.write_text('hello')

        with pytest.raises(ValueError, match='Failed to open video'):
            analyze_dance_video(str(bad), model_path=model_file)

    def test_missing_model_file_is_reported(self, tmp_path):
        video = _write_video(tmp_path / 'clip.avi')

        with pytest.raises(FileNotFoundError, match='Pose landmarker model'):
            analyze_dance_video(video, model_path=str(tmp_path / 'missing.task'))

    def test_one_frame_per_video_frame_with_the_measured_pose(self, tmp_path, model_file):
        video = _write_video(tmp_path / 'clip.avi', frames=12, fps=30)

        frames, landmarker = _analyse(video, model_file, [pose(l_elbow_deg=90.0)] * 12)

        assert len(frames) == 12 == len(landmarker.images)
        assert [f.timestamp for f in frames[:3]] == [0.0, round(1 / 30, 4), round(2 / 30, 4)]
        assert all(f.joints['l_elbow'].angle == pytest.approx(90.0, abs=0.1) for f in frames)

    def test_higher_frame_rate_video_is_sampled_down_to_30_fps(self, tmp_path, model_file):
        video = _write_video(tmp_path / 'clip.avi', frames=12, fps=60)

        frames, landmarker = _analyse(video, model_file)

        assert len(frames) == 6 == len(landmarker.images)   # every second frame

    def test_wide_video_is_scaled_down_before_detection(self, tmp_path, model_file):
        video = _write_video(tmp_path / 'clip.avi', frames=3, width=1280, height=720)

        _, landmarker = _analyse(video, model_file)

        assert landmarker.images[0].shape[:2] == (480, 854)

    @pytest.mark.parametrize(('mirror', 'left_pixel'), [(False, 0), (True, 255)])
    def test_mirror_flips_the_picture(self, tmp_path, model_file, mirror, left_pixel):
        video = _write_video(tmp_path / 'clip.avi', frames=3, left_black_right_white=True)

        _, landmarker = _analyse(video, model_file, mirror_video=mirror)

        assert landmarker.images[0][120, 5, 0] == pytest.approx(left_pixel, abs=10)

    def test_frame_where_tracking_is_lost_repeats_the_previous_pose(self, tmp_path, model_file):
        video = _write_video(tmp_path / 'clip.avi', frames=12)
        poses = [pose(l_elbow_deg=90.0)] * 5 + [None] + [pose(l_elbow_deg=90.0)] * 6

        frames, _ = _analyse(video, model_file, poses)

        # no jump to a zero pose in the gap (that would spike the smoothing)
        assert frames[5].joints['l_elbow'].angle == pytest.approx(90.0, abs=0.1)

    def test_video_with_too_few_frames_showing_a_person_is_rejected(self, tmp_path, model_file):
        video = _write_video(tmp_path / 'clip.avi', frames=12)
        poses = [None] * 4 + [pose()] * 8   # 8/12 valid, below the required share

        with pytest.raises(VideoValidationError, match='8/12'):
            _analyse(video, model_file, poses)

    def test_progress_is_reported_every_ten_frames(self, tmp_path, model_file):
        video = _write_video(tmp_path / 'clip.avi', frames=25)
        calls = []

        _analyse(video, model_file, progress=lambda *args: calls.append(args))

        assert [(current, total) for current, total, _ in calls] == [(10, 25), (20, 25)]
        assert 0 < calls[0][2] < calls[1][2] <= 100
