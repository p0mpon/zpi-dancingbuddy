# Backend tests

Every backend test lives here, one folder per app: `tests/<app>/test_<topic>.py`.
This page lists **all** of them with one line on the case each test covers. The docstrings and
comments in the test files have the details.

## Running them

From the repository root, with the containers up:

```sh
docker compose exec -T dancing-buddy-backend pytest                          # everything + coverage table
docker compose exec -T dancing-buddy-backend pytest --cov-report=html        # + htmlcov/index.html
docker compose exec -T dancing-buddy-backend pytest --no-cov tests/videos -k stream   # a subset, no coverage
```

Inside the container (or from an IDE's test runner) it is just `pytest` with the usual options:
`tests/<app>` or a file to pick tests, `-k word` to filter by name, `-x` to stop at the first
failure, `--lf` to rerun only what failed, `-v` to list every test. Coverage comes from pytest-cov,
with the flags in `pytest.ini`; on a partial run the table only reflects the tests that ran.

- **Runner: pytest + pytest-django.** It runs both kinds of tests found here: Django `TestCase`
  classes and plain pytest functions (`tests/video_analysis`, `tests/full_analysis`).
  `python manage.py test [paths]` runs the same pytest suite (`zpi_app/test_runner.py`).
- **Settings: always `zpi_app.settings.test`** (forced by `--ds` in `pytest.ini`;
  `tests/conftest.py` stops the run otherwise). It matters: the test settings run Celery tasks
  inline (`CELERY_TASK_ALWAYS_EAGER`). With the dev settings the tasks of the tests would go to
  the real workers and change the dev database.
- **Coverage:** line + branch, configured in `.coveragerc` (what is measured and what isn't).
  Where it stands and what to test next: [COVERAGE.md](COVERAGE.md).
- Test files must be named `test_*.py`, and every folder needs an `__init__.py`.
- Shared helpers: `core/testing.py` (`make_clip`: tiny real video clips made with ffmpeg).
  ame.
- `test_missing_values_become_zero`: missing angle, speeds and hip values are stored as 0.
- `test_audio_can_be_plain_lists`: beats/onsets given as lists work too.

**test_full_analysis_feeds_video_frames_and_music_into_the_encoder**: `perform_full_analysis` passes the
video frames, the beats (`multifeature`) and the onsets (`superflux`) of the same file to the encoder.

---