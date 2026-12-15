"""Settings for the test suite. Loaded by pytest (pytest.ini: --ds); how to run the tests: tests/README.md."""

from .dev import *  # noqa: F401,F403
from .base import BASE_DIR

# Fast password hashing: the default (PBKDF2) is deliberately slow.
PASSWORD_HASHERS = ['django.contrib.auth.hashers.MD5PasswordHasher']

# Keep uploaded test files out of the real media folder.
MEDIA_ROOT = BASE_DIR / 'test_media'

# Tests always use local disk, even if .env sets USE_S3=true for the dev server.
# The S3 code paths are tested with a fake S3 (moto) in tests/core/test_files.py.
USE_S3 = False
STORAGES = {
    'default': {'BACKEND': 'django.core.files.storage.FileSystemStorage'},
    'staticfiles': {'BACKEND': 'django.contrib.staticfiles.storage.StaticFilesStorage'},
}

# No Redis in tests: an in-memory cache (holds the rate-limit counters; tests clear it in setUp).
CACHES = {'default': {'BACKEND': 'django.core.cache.backends.locmem.LocMemCache'}}

# Run tasks right away in the test process (no Redis, no worker needed).
CELERY_TASK_ALWAYS_EAGER = True
