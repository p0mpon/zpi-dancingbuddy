from typing import Optional, Sequence


CORE_LANDMARK_INDICES = (12, 11, 24, 23)
OTHER_LANDMARK_INDICES = (16, 13, 15, 14, 26, 25, 28, 27, 32, 31)
ANALYZED_LANDMARK_INDICES = CORE_LANDMARK_INDICES + OTHER_LANDMARK_INDICES
LANDMARK_COUNT = 33
LANDMARK_VISIBILITY_THRESHOLD = 0.5
MIN_CORE_LANDMARKS = 3
MIN_ANALYZED_LANDMARKS = 12
MIN_VALID_FRAME_RATIO = 0.75


class VideoValidationError(ValueError):
    """Raised when too few sampled video frames contain a detected person."""


def validate_frame(landmark_visibilities: Optional[Sequence[float]]) -> bool:
    if landmark_visibilities is None:
        return False
    if len(landmark_visibilities) != LANDMARK_COUNT:
        raise ValueError(
            f"Expected visibility values for {LANDMARK_COUNT} landmarks; "
            f"received {len(landmark_visibilities)}."
        )

    core_detected = sum(
        landmark_visibilities[index] >= LANDMARK_VISIBILITY_THRESHOLD
        for index in CORE_LANDMARK_INDICES
    )
    analyzed_detected = sum(
        landmark_visibilities[index] >= LANDMARK_VISIBILITY_THRESHOLD
        for index in ANALYZED_LANDMARK_INDICES
    )
    return (
        core_detected >= MIN_CORE_LANDMARKS
        and analyzed_detected >= MIN_ANALYZED_LANDMARKS
    )


def validate_video(valid_frame_count: int, total_frame_count: int) -> bool:
    return (
        total_frame_count > 0
        and valid_frame_count / total_frame_count >= MIN_VALID_FRAME_RATIO
    )
