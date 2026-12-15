from django.http import Http404


class VideoNotReadyError(Exception):
    """Raised when a video is not ready for analysis."""

# @TODO: dead code: AttemptNotFailedError and AnalysisRunLimitReached are unused since DAN-223 removed
#  the reanalyze limits. Remove both, or use them again if the limits come back (DAN-171).
class AttemptNotFailedError(Exception):
    """Raised when trying to reanalyze an attempt that hasn't failed."""

class VideoNotFoundError(Http404):
    """Raised when a video is not found or is not accessible."""

class AnalysisRunLimitReached(Exception):
    """Raised when trying to reanalyze an attempt that has already used all its analysis runs."""
