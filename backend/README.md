# Dancing Buddy — backend

Django 6.1 + Django REST Framework + PostgreSQL, run with Docker Compose.

## First run

1. Copy the env template and fill in secrets (`DJANGO_SECRET_KEY`, `POSTGRES_PASSWORD`):
   ```
   cp backend/.env.example backend/.env
   ```
   Generate a secret key with `python -c "import secrets; print(secrets.token_urlsafe(50))"`.
2. From the repo root:
   ```
   docker compose up --build
   ```
   This starts Postgres (`db`), waits until it's healthy, runs migrations and serves Django on http://localhost:8000.
3. Create an admin user:
   ```
   docker compose exec dancing-buddy-backend python manage.py createsuperuser
   ```
   Then log in at http://localhost:8000/admin/.

## Settings

`zpi_app/settings/` is a package:

| Module    | Used by                         | Notes                                   |
|-----------|---------------------------------|-----------------------------------------|
| `base.py` | everything (imported by others) | shared config, reads env vars           |
| `dev.py`  | `manage.py`, `wsgi.py` default  | `DEBUG=True`, insecure key fallback     |
| `prod.py` | `asgi.py` default               | requires all secrets, HTTPS hardening   |
| `test.py` | `pytest` (set in `pytest.ini`)  | fast hashing, separate media, tasks run inline |

Production is served over **ASGI** with uvicorn (`uvicorn zpi_app.asgi:application`).
`wsgi.py` only exists because `runserver` (dev) uses it.

`DJANGO_SETTINGS_MODULE` in `.env` overrides the defaults. Audit production settings with:
```
docker compose exec dancing-buddy-backend python manage.py check --deploy --settings=zpi_app.settings.prod
```

## Videos API

Endpoints, architecture and data-flow diagrams: [`videos/README.md`](videos/README.md).

## Background jobs (Celery)

Video analysis runs in the `celery-worker` container, with Redis (`redis`) as the queue.
`docker compose up` starts both. Uploading a video (or replacing its file via PATCH) queues
`videos.tasks.normalize_video_file` (then `analyse_video`); the worker sets `analysis_status` to `processing`, then `done` or `failed`.

```
docker compose logs -f celery-worker     # watch tasks run
docker compose restart celery-worker     # after changing task code (the worker doesn't auto-reload)
```

The analysis itself isn't connected yet: see the TODO in `videos/tasks.py` (`run_analysis`).

## Tests

All tests live in `tests/`. Run them from the repo root (the folder with `docker-compose.yml`) with the containers up:

```
docker compose exec -T dancing-buddy-backend pytest                        # all tests + coverage table
docker compose exec -T dancing-buddy-backend pytest --cov-report=html      # + HTML report in backend/htmlcov/index.html
docker compose exec -T dancing-buddy-backend pytest --no-cov tests/videos  # one folder, no coverage
```

Usual pytest options work: `-k word` (filter by name), `-x` (stop at first failure),
`--lf` (rerun only what failed), `-v` (list every test).

- The test settings are forced by `pytest.ini`, and a run with any other settings is stopped.
  Tests never touch the dev database, and they don't need Redis: Celery tasks run inline.
- What each test covers: [`tests/README.md`](tests/README.md). Coverage numbers and gaps: [`tests/COVERAGE.md`](tests/COVERAGE.md).

## Common commands

```
docker compose exec dancing-buddy-backend python manage.py makemigrations
docker compose down        # stop (DB data kept in the postgres_data volume)
docker compose down -v     # stop AND wipe the database
```

## Running without Docker

Possible (Python 3.14, `python -m venv .venv`, `pip install -r requirements.txt`), but you need a
Postgres server and the variables from `.env` exported in your shell; Django doesn't read `.env` itself.
Set `POSTGRES_HOST=localhost` and start only the DB with `docker compose up db`.

## How to run (if you're on Wi*dows)

```powershell
docker run --rm -it -p 8000:8000 `
  -v "${PWD}\zpi_app:/app/zpi_app" `
  -v "${PWD}\audio_analysis:/app/audio_analysis" `
  dancingbuddy-backend
```
This will mount the local source folders as volumes and you will be able to reload the application without having to rebuild the image.

Otherwise you can simply follow the instructions below:

### Essentia usage guide:

insert music into essentia/insert_example_music

load the track using ```MusicLoader.load_track()```

analyse the track using MusicProcessor, available methods:
* ```song_segmentation()```
* ```beat_detection()```
* ```onset_detection()```