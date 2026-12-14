from typing import Any

import numpy as np

from video_analysis.initial_analysis import (
    JOINT_CONFIG,
    LANDMARK_COUNT,
    LANDMARK_VALUES,
    extract_pose_features,
    smooth_coordinates,
)
from video_analysis.video_frame_model import Frame, RawFrame


DEFAULT_FPS = 30.0
SMOOTHING_WINDOW_SEC = 0.27
MIN_SMOOTHING_WINDOW = 5
MAX_SMOOTHING_WINDOW = 11
MIN_FRAME_DT_SEC = 1e-3


def _validate_landmarks(landmarks: list[list[float]], field_name: str) -> None:
    if len(landmarks) != LANDMARK_COUNT:
        raise ValueError(
            f"{field_name} must contain {LANDMARK_COUNT} landmarks; "
            f"received {len(landmarks)}."
        )

    if any(len(landmark) < LANDMARK_VALUES for landmark in landmarks):
        raise ValueError(
            f"Every {field_name} landmark must contain at least "
            f"{LANDMARK_VALUES} values."
        )


def _parse_raw_frames(raw_frames: list[RawFrame | dict[str, Any]]) -> list[RawFrame]:
    parsed_frames = [
        frame if isinstance(frame, RawFrame) else RawFrame.model_validate(frame)
        for frame in raw_frames
    ]

    for frame in parsed_frames:
        _validate_landmarks(frame.world_landmarks, "world_landmarks")
        _validate_landmarks(frame.vis_landmarks, "vis_landmarks")

    return parsed_frames


def _calculate_frame_dt(frames: list[RawFrame]) -> float:
    timestamps = np.asarray([frame.timestamp for frame in frames], dtype=float)
    if len(timestamps) < 2:
        return 1.0 / DEFAULT_FPS

    intervals = np.diff(timestamps)
    positive_intervals = intervals[intervals > 0.0]
    if len(positive_intervals) == 0:
        return 1.0 / DEFAULT_FPS

    return float(np.median(positive_intervals))


def _select_smoothing_params(median_dt: float) -> tuple[int, int]:
    """Scale Savitzky-Golay window to a consistent time span across variable webcam FPS."""
    fps = 1.0 / max(median_dt, MIN_FRAME_DT_SEC)
    window_length = int(round(SMOOTHING_WINDOW_SEC * fps))
    if window_length % 2 == 0:
        window_length += 1
    window_length = max(MIN_SMOOTHING_WINDOW, min(MAX_SMOOTHING_WINDOW, window_length))
    polyorder = 2 if window_length <= 5 else 3
    return window_length, polyorder


def _safe_dt(dt: float, fallback_dt: float, playback_speed: float) -> float:
    raw_dt = dt if dt >= MIN_FRAME_DT_SEC else fallback_dt
    return max(raw_dt, MIN_FRAME_DT_SEC) * playback_speed


def _calculate_variable_dt_kinematics_and_height(
    frames: list[Frame],
    smoothed_hip_y: list[float],
    fallback_dt: float,
    playback_speed: float,
) -> None:
    """
    Compute hip_height and per-frame kinematics using actual timestamp deltas
    with central differences so variable webcam FPS doesn't distort velocities.
    """
    valid_hip_y = [y for y in smoothed_hip_y if y > 0.0]
    floor_baseline_y = float(np.percentile(valid_hip_y, 90)) if valid_hip_y else 0.0

    frame_count = len(frames)
    for i, frame in enumerate(frames):
        y_value = smoothed_hip_y[i]
        if y_value > 0.0:
            proportional_height = max(0.0, floor_baseline_y - y_value)
            frame.hip_height = round(proportional_height, 4)

        for joint_name, joint_obj in frame.joints.items():
            if frame_count < 2 or joint_obj.angle is None:
                joint_obj.angular_velocity = 0.0
                continue

            if 0 < i < frame_count - 1:
                prev_angle = frames[i - 1].joints[joint_name].angle
                next_angle = frames[i + 1].joints[joint_name].angle
                if prev_angle is not None and next_angle is not None:
                    span_dt = _safe_dt(
                        frames[i + 1].timestamp - frames[i - 1].timestamp,
                        2.0 * fallback_dt,
                        playback_speed,
                    )
                    vel = (next_angle - prev_angle) / span_dt
                else:
                    vel = 0.0
            elif i == 0:
                next_angle = frames[1].joints[joint_name].angle
                if next_angle is not None:
                    step_dt = _safe_dt(
                        frames[1].timestamp - frame.timestamp,
                        fallback_dt,
                        playback_speed,
                    )
                    vel = (next_angle - joint_obj.angle) / step_dt
                else:
                    vel = 0.0
            else:
                prev_angle = frames[i - 1].joints[joint_name].angle
                if prev_angle is not None:
                    step_dt = _safe_dt(
                        frame.timestamp - frames[i - 1].timestamp,
                        fallback_dt,
                        playback_speed,
                    )
                    vel = (joint_obj.angle - prev_angle) / step_dt
                else:
                    vel = 0.0

            joint_obj.angular_velocity = round(vel, 2)

    for i, frame in enumerate(frames):
        for joint_name, joint_obj in frame.joints.items():
            if frame_count < 3 or joint_obj.angular_velocity is None:
                joint_obj.angular_acceleration = 0.0
                continue

            if 0 < i < frame_count - 1:
                prev_vel = frames[i - 1].joints[joint_name].angular_velocity
                next_vel = frames[i + 1].joints[joint_name].angular_velocity
                if prev_vel is not None and next_vel is not None:
                    span_dt = _safe_dt(
                        frames[i + 1].timestamp - frames[i - 1].timestamp,
                        2.0 * fallback_dt,
                        playback_speed,
                    )
                    acc = (next_vel - prev_vel) / span_dt
                else:
                    acc = 0.0
            elif i == 0:
                next_vel = frames[1].joints[joint_name].angular_velocity
                if next_vel is not None:
                    step_dt = _safe_dt(
                        frames[1].timestamp - frame.timestamp,
                        fallback_dt,
                        playback_speed,
                    )
                    acc = (next_vel - joint_obj.angular_velocity) / step_dt
                else:
                    acc = 0.0
            else:
                prev_vel = frames[i - 1].joints[joint_name].angular_velocity
                if prev_vel is not None:
                    step_dt = _safe_dt(
                        frame.timestamp - frames[i - 1].timestamp,
                        fallback_dt,
                        playback_speed,
                    )
                    acc = (joint_obj.angular_velocity - prev_vel) / step_dt
                else:
                    acc = 0.0

            joint_obj.angular_acceleration = round(acc, 2)


def process_raw_frames(
    raw_frames: list[RawFrame | dict[str, Any]],
    *,
    playback_speed: float = 1.0,
    joints_config: dict[str, tuple[int, int, int]] | None = None,
) -> list[Frame]:
    """
    Convert MediaPipe landmark frames into smoothed, analysed frames.
    """
    if playback_speed <= 0.0:
        raise ValueError("playback_speed must be greater than zero.")

    parsed_frames = _parse_raw_frames(raw_frames)
    if not parsed_frames:
        raise ValueError("raw_frames must contain at least one frame.")

    if joints_config is None:
        joints_config = JOINT_CONFIG

    median_dt = _calculate_frame_dt(parsed_frames)
    window_length, polyorder = _select_smoothing_params(median_dt)

    timestamps = np.asarray(
        [frame.timestamp for frame in parsed_frames], dtype=float
    )
    world_coords = np.asarray(
        [frame.world_landmarks for frame in parsed_frames], dtype=float
    )
    vis_coords = np.asarray(
        [frame.vis_landmarks for frame in parsed_frames], dtype=float
    )

    # @TODO: known bug: Savitzky-Golay assumes evenly spaced samples, but webcam timestamps are not.
    #  When frames are dropped, the per-frame joint speed swings about +-30 % around the real one
    #  (-54 / -79 deg/s for a steady -60 deg/s; the average is right), which contradicts the
    #  "variable FPS doesn't distort velocities" goal below. Resample to an even time grid before
    #  smoothing, or smooth against the timestamps. Pinned by an xfail test in
    #  tests/video_analysis/test_raw_frame_processor.py: remove the mark once fixed (DAN-171).
    smoothed_world_coords = smooth_coordinates(
        world_coords,
        window_length=window_length,
        polyorder=polyorder,
        timestamps=timestamps,
    )
    smoothed_vis_coords = smooth_coordinates(
        vis_coords,
        window_length=window_length,
        polyorder=polyorder,
        timestamps=timestamps,
    )

    frames: list[Frame] = []
    smoothed_hip_y: list[float] = []

    for frame_id, raw_frame in enumerate(parsed_frames):
        joints, hip_y_norm, hip_rotation = extract_pose_features(
            smoothed_world_coords[frame_id],
            smoothed_vis_coords[frame_id],
            joints_config,
        )
        smoothed_hip_y.append(hip_y_norm)
        frames.append(
            Frame(
                frame_id=frame_id,
                timestamp=raw_frame.timestamp,
                hip_height=0.0,
                hip_rotation=round(hip_rotation, 2),
                joints=joints,
            )
        )

    _calculate_variable_dt_kinematics_and_height(
        frames,
        smoothed_hip_y,
        median_dt,
        playback_speed,
    )
    return frames
