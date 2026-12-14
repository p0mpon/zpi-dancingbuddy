"""
Celery tasks for dance attempts (run by the celery-grading-worker).
  analyse_attempt              compares the attempt's MediaPipe JSON with the reference video's JSON,
                               estimates the global latency offset, then queues recording normalization
  normalize_attempt_recording  re-encodes the recording as the standard MP4 (core/ffmpeg.py), trimming
                               any positive global latency offset so replay aligns with the reference
If normalization fails, the attempt keeps its score and the original recording (is_normalized stays False).
"""

import logging
import tempfile
from pathlib import Path

from celery import shared_task

from core.files import local_copy
from core.ffmpeg import (
    ATTEMPT_KEYFRAME_INTERVAL_FRAMES,
    ATTEMPT_X264_CRF,
    ATTEMPT_X264_PRESET,
    FFmpegError,
    FFmpegTimeout,
    normalize_video,
    probe_video,
)
from videos.models import NORMALIZE_RETRY_DELAYS_SECONDS, AnalysisError, AnalysisStatus
from .models import DanceAttempt
from dance_attempts import services
from video_analysis.raw_frame_processor import process_raw_frames
from full_analysis.choreo_comparator import compare_choreos_with_offset
from full_analysis.choreo_data_model import ChoreoFrame

logger = logging.getLogger(__name__)

MAX_RECORDING_TRIM_OFFSET_SECONDS = 0.5


def _shift_scored_frame_timestamps(scored_frames: list, offset_seconds: float) -> None:
    if offset_seconds <= 0.0:
        return
    for sf in scored_frames:
        sf.timestamp_sec = round(max(0.0, sf.timestamp_sec - offset_seconds), 4)


def _run_score_analysis_with_offset(
    reference_video_data: list[dict],
    mediapipe_data: list[dict],
    *,
    fixed_trim_offset: float | None = None,
) -> tuple[list[dict], int, float]:
    if not reference_video_data or not mediapipe_data:
        logger.error("Reference video data or mediapipe data is empty.")
        raise ValueError("Reference video data or mediapipe data is empty.")

    reference_frames = [
        frame if isinstance(frame, ChoreoFrame)
        else ChoreoFrame.model_validate(frame)
        for frame in reference_video_data
    ]
    processed_frames = process_raw_frames(mediapipe_data)
    scored_frames, score, global_offset = compare_choreos_with_offset(
        reference_frames, processed_frames
    )

    if fixed_trim_offset is not None:
        applied_offset = max(0.0, float(fixed_trim_offset))
    else:
        applied_offset = max(0.0, min(global_offset, MAX_RECORDING_TRIM_OFFSET_SECONDS))

    _shift_scored_frame_timestamps(scored_frames, applied_offset)
    return [frame.model_dump() for frame in scored_frames], score, applied_offset


# @TODO: dead code: nothing calls this since DAN-223 (_run_score_analysis_with_offset replaced it). Remove (DAN-171).
def run_score_analysis(
    reference_video_data: list[dict],
    mediapipe_data: list[dict],
) -> tuple[list[dict], int]:
    """
    Processes the raw frames from mediapipe, then compares them to the reference video
    using the scoring algorithm. Returns a tuple of (score_details, score).
    Args:
        reference_video_data (list[dict]): List of choreo frames with joint data and weights from the reference video.
        mediapipe_data (list[RawFrame]): List of frames with joint data from the MediaPipe model.
    Returns:
        tuple[list[dict], int]: Serialized score details and the overall score.
    """
    score_details, score, _ = _run_score_analysis_with_offset(
        reference_video_data, mediapipe_data, fixed_trim_offset=0.0
    )
    return score_details, score


@shared_task
def analyse_attempt(attempt_id: int):
    """Score one dance attempt and queue offset-aligned recording normalization if needed."""
    attempt = DanceAttempt.objects.select_related('reference_video').filter(pk=attempt_id).first()
    if attempt is None:
        return

    if not services.mark_attempt_processing(attempt_id=attempt_id):
        logger.info('Analysis of attempt %s skipped: deleted', attempt_id)
        return

    needs_normalization = bool(attempt.recording) and not attempt.is_normalized
    # When the recording is already normalized (e.g. reanalyze) or absent, reuse the exact
    # trim offset already baked into the stored file (0.0 for untrimmed/legacy recordings)
    # so keyframe timestamps stay synced with the existing video.
    fixed_trim_offset = None if needs_normalization else attempt.recording_trim_offset

    video = attempt.reference_video
    try:
        if video is None:
            raise ValueError('The reference video was deleted.')
        score_details, score, trim_offset = _run_score_analysis_with_offset(
            video.json_analysis,
            attempt.json_analysis,
            fixed_trim_offset=fixed_trim_offset,
        )
    except Exception:
        logger.exception('Analysis of attempt %s failed', attempt_id)
        services.set_attempt_result(
            attempt_id=attempt_id, status=AnalysisStatus.FAILED, error_code=AnalysisError.ANALYSIS_FAILED,
        )
        return

    services.set_attempt_result(
        attempt_id=attempt_id, status=AnalysisStatus.DONE, score=score, score_details=score_details,
    )
    if needs_normalization:
        normalize_attempt_recording.delay(attempt_id, start_offset_seconds=trim_offset)


@shared_task(bind=True, max_retries=len(NORMALIZE_RETRY_DELAYS_SECONDS))
def normalize_attempt_recording(self, attempt_id: int, start_offset_seconds: float = 0.0):
    """Normalize the recording into a temp file, then let the service move it to dance_attempt/normalized/.
    Timeouts and unexpected errors are retried."""
    attempt = (
        DanceAttempt.objects
        .select_related('reference_video')
        .defer('json_analysis', 'score_details', 'reference_video__json_analysis')
        .filter(pk=attempt_id)
        .first()
    )
    if attempt is None or not attempt.recording or attempt.is_normalized:
        return

    max_duration = attempt.reference_video.duration_seconds if attempt.reference_video else None

    delay = NORMALIZE_RETRY_DELAYS_SECONDS[min(self.request.retries, len(NORMALIZE_RETRY_DELAYS_SECONDS) - 1)]
    try:
        # Asked through the storage, so it works on local disk and on S3 alike.
        if not attempt.recording.storage.exists(attempt.recording.name):
            logger.error('Recording of attempt %s is missing', attempt_id)
            return

        # ffmpeg needs a file on disk: on S3 this downloads a temporary copy.
        with local_copy(attempt.recording) as raw_path:
            info = probe_video(raw_path)
            if info is None:
                logger.error('Recording of attempt %s is not readable', attempt_id)
                return

            effective_offset = max(0.0, min(float(start_offset_seconds or 0.0), MAX_RECORDING_TRIM_OFFSET_SECONDS))
            if info.duration_seconds is not None and info.duration_seconds <= effective_offset + 0.5:
                effective_offset = 0.0

            with tempfile.TemporaryDirectory() as temp_dir:     # removed even if something raises
                output = Path(temp_dir) / 'normalized.mp4'
                normalize_video(
                    raw_path,
                    output,
                    has_audio=info.has_audio,
                    include_audio=False,
                    preset=ATTEMPT_X264_PRESET,
                    crf=ATTEMPT_X264_CRF,
                    keyframe_interval=ATTEMPT_KEYFRAME_INTERVAL_FRAMES,
                    start_offset_seconds=effective_offset if effective_offset > 0.0 else None,
                    max_duration_seconds=max_duration,
                )     # the raw file is only read
                services.update_attempt_recording(
                    attempt_id=attempt_id,
                    new_path=output,
                    trim_offset_seconds=effective_offset,
                )
    except FFmpegTimeout as error:      # a busy server can make a good file time out
        raise self.retry(exc=error, countdown=delay)
    except FFmpegError:                 # ffmpeg refused the file: the same file would fail again
        logger.exception('Recording of attempt %s could not be normalized', attempt_id)
    except Exception as error:
        logger.exception('Normalization of attempt %s failed unexpectedly', attempt_id)
        raise self.retry(exc=error, countdown=delay)
