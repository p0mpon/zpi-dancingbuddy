from video_analysis.validation import validate_frame, validate_video


def test_frame_requires_three_core_and_twelve_total_landmarks() -> None:
    visibilities = [0.0] * 33
    for index in (12, 11, 24):
        visibilities[index] = 0.5
    for index in (16, 13, 15, 14, 26, 25, 28, 27, 32):
        visibilities[index] = 0.5

    assert validate_frame(visibilities)

    visibilities[32] = 0.49
    assert not validate_frame(visibilities)


def test_frame_requires_at_least_three_core_landmarks() -> None:
    visibilities = [0.5] * 33
    visibilities[12] = 0.49
    visibilities[11] = 0.49

    assert not validate_frame(visibilities)


def test_missing_pose_is_invalid() -> None:
    assert not validate_frame(None)


def test_video_requires_at_least_seventy_five_percent_valid_frames() -> None:
    assert validate_video(3, 4)
    assert not validate_video(2, 4)


def test_video_with_no_processed_frames_is_invalid() -> None:
    assert not validate_video(0, 0)
