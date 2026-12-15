"""
`python manage.py test` hands the run over to pytest (settings.TEST_RUNNER points here).

The tests under tests/ are partly Django TestCase classes and partly plain pytest functions, and
Django's own runner can only run the first kind. So there is one runner for everything, and both
commands run exactly the same suite:

    python manage.py test [paths]          (what people are used to)
    pytest [paths or pytest options]       (the standard way)

Both print the coverage table too (pytest-cov, flags in pytest.ini).

pytest runs in a new process: this one has already loaded the settings `manage.py` was started
with (dev by default), and pytest.ini must be free to load the test settings instead.
"""

import subprocess
import sys


class PytestTestRunner:
    def __init__(self, verbosity=1, failfast=False, keepdb=False, **kwargs):
        self.verbosity = verbosity
        self.failfast = failfast
        self.keepdb = keepdb

    @classmethod
    def add_arguments(cls, parser):
        parser.add_argument('--keepdb', action='store_true', help='Keep the test database between runs.')

    def run_tests(self, test_labels, **kwargs):
        """Labels are pytest paths (tests/videos, tests/likes/test_models.py), not dotted names."""
        argv = [sys.executable, '-m', 'pytest']
        if self.verbosity == 0:
            argv.append('--quiet')
        elif self.verbosity >= 2:
            argv.append('-' + 'v' * (self.verbosity - 1))
        if self.failfast:
            argv.append('--exitfirst')
        if self.keepdb:
            argv.append('--reuse-db')
        argv.extend(test_labels)
        # The return value is the number of failures for Django; any non-zero exit code works.
        return subprocess.call(argv)
