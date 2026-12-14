# Backend coverage

Measured on 2026-12-14 with `pytest` (line + branch, config in `.coveragerc`).
Run `pytest` for current numbers; how to run: [`../README.md`](../README.md#tests).

## Now

**486 passed, 1 xfail · 90.6 % line · 79.9 % branch · 88.6 % total** (2 247 / 2 479 lines, 468 / 586 branches)

Before DAN-171: 301 tests, 64.3 % line, 32.4 % branch, 58.2 % total.

| Part | Line | Branch |
|---|---:|---:|
| Web app: `accounts`, `videos`, `likes`, `dance_attempts`, `core` | ~94 % | ~83 % |
| Analysis: `video_analysis`, `full_analysis`, `audio_analysis` | ~85 % | ~78 % |

## Remaining gaps

| What | Where | Total now |
|---|---|---:|
| Audio analysis: only `beat_detection` and `onset_detection` are used in production, the rest is dev tooling. Move the tooling out, then test the two methods on a generated click track | `audio_analysis/` | 11–31 % |
| Scoring glue: `_run_score_analysis_with_offset` is patched out in every test (empty data, offset clamp, fixed vs estimated offset) | `dance_attempts/tasks.py` 51–71 | 70 % |
| Publish rules (`VideoNotPublishable`, `published_at`) and DAN-227 "no human detected" (`mark_video_invalid_and_delete_media`) | `videos/services.py` 84–104, 217–235; `videos/tasks.py` 142–146 | 73 % |
| Comparator edge cases: non-monotonic timestamps, more than 40 keyframes, some gate early-returns | `full_analysis/choreo_comparator.py` 650–660, 758 | 90 % |
| Small error branches: Pillow failures, ffmpeg missing / odd fps, `?video_id=abc` → 400 | `core/images.py`, `core/ffmpeg.py`, `core/validators.py` | 81–89 % |

## Known issues found by the tests

Each is marked `@TODO` in the code.
- **Bug:** `raw_frame_processor` smooths with Savitzky-Golay as if frames were evenly spaced, so with
  dropped webcam frames the per-frame speed swings ±30 % (the average is right). Pinned by an
  `xfail(strict=True)` test: remove the mark once it's fixed.
- **Scoring is generous:** 15–20° error or a quarter-period phase shift still scores 100.
- **`delay_sec` is imprecise:** ties inside ±0.15 s and the global offset make the
  "Too late / Too early / On time" labels on the score page unreliable.
- **Reanalyze has no limits** since DAN-223. Needs a product decision.
- **Dead code:** `run_score_analysis`, `AttemptNotFailedError`, `AnalysisRunLimitReached`, and a commented-out publish block in `videos/services.py`.
