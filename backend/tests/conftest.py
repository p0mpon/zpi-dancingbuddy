"""
pytest hooks shared by every test under tests/ (pytest loads conftest.py files automatically).
"""

import pytest
from django.conf import settings

TEST_SETTINGS = 'zpi_app.settings.test'


def pytest_sessionstart(session):
    """Refuse to run with any settings but the test ones.

    With the dev settings Celery is not eager: the tasks the tests start would be sent to the real
    Redis, and the dev workers would run them against the dev database (a test's video id 1 is
    then a real video). pytest.ini passes --ds, so this only fires if that is bypassed.
    """
    if settings.SETTINGS_MODULE != TEST_SETTINGS or not settings.CELERY_TASK_ALWAYS_EAGER:
        pytest.exit(
            f'Tests must run with {TEST_SETTINGS} (loaded: {settings.SETTINGS_MODULE}). '
            f'Run plain `pytest` (pytest.ini sets it) or pass --ds={TEST_SETTINGS}.',
            returncode=2,
        )
