"""
Settings shared by every environment (dev, prod, test).

Environment-specific modules (dev.py, prod.py, test.py) do `from .base import *`
and override only what differs. Anything secret or deployment-specific is read
from environment variables (see backend/.env.example), never hardcoded here.

https://docs.djangoproject.com/en/6.1/topics/settings/
https://docs.djangoproject.com/en/6.1/ref/settings/
"""

import os
from pathlib import Path

from django.core.exceptions import ImproperlyConfigured

# backend/ — one more .parent than the startproject default, because this file
# now lives in zpi_app/settings/ instead of zpi_app/.
BASE_DIR = Path(__file__).resolve().parent.parent.parent


def env(name, default=None):
    """Read an environment variable; fail loudly if it's required but missing."""
    value = os.environ.get(name, default)
    if value is None:
        raise ImproperlyConfigured(f"Set the {name} environment variable.")
    return value


def env_bool(name, default=False):
    return env(name, str(default)).strip().lower() in ("1", "true", "yes", "on")


def env_list(name, default=""):
    return [item.strip() for item in env(name, default).split(",") if item.strip()]


# SECRET_KEY is set per environment: dev.py has an insecure fallback,
# prod.py requires DJANGO_SECRET_KEY.

DEBUG = False

ALLOWED_HOSTS = env_list("DJANGO_ALLOWED_HOSTS")


# Application definition

INSTALLED_APPS = [
    'django.contrib.admin',
    'django.contrib.auth',
    'django.contrib.contenttypes',
    'django.contrib.sessions',
    'django.contrib.messages',
    'django.contrib.staticfiles',
    # Third-party
    'corsheaders',
    'rest_framework',
    # Local
    'accounts',
    'videos',
    'likes',
    'dance_attempts',
]

MIDDLEWARE = [
    'corsheaders.middleware.CorsMiddleware',
    'django.middleware.security.SecurityMiddleware',
    'django.contrib.sessions.middleware.SessionMiddleware',
    'django.middleware.common.CommonMiddleware',
    'django.middleware.csrf.CsrfViewMiddleware',
    'django.contrib.auth.middleware.AuthenticationMiddleware',
    'django.contrib.messages.middleware.MessageMiddleware',
    'django.middleware.clickjacking.XFrameOptionsMiddleware',
]

ROOT_URLCONF = 'zpi_app.urls'

TEMPLATES = [
    {
        'BACKEND': 'django.template.backends.django.DjangoTemplates',
        'DIRS': [],
        'APP_DIRS': True,
        'OPTIONS': {
            'context_processors': [
                'django.template.context_processors.request',
                'django.contrib.auth.context_processors.auth',
                'django.contrib.messages.context_processors.messages',
            ],
        },
    },
]

WSGI_APPLICATION = 'zpi_app.wsgi.application'


# Database
# https://docs.djangoproject.com/en/6.1/ref/settings/#databases

DATABASES = {
    'default': {
        'ENGINE': 'django.db.backends.postgresql',
        'NAME': env("POSTGRES_DB"),
        'USER': env("POSTGRES_USER"),
        'PASSWORD': env("POSTGRES_PASSWORD"),
        'HOST': env("POSTGRES_HOST", "localhost"),
        'PORT': env("POSTGRES_PORT", "5432"),
        # We serve via ASGI, where Django's persistent connections (CONN_MAX_AGE)
        # are unsafe — each async request may run on a different thread and leak
        # connections. Instead each process keeps a psycopg connection pool:
        # connections are opened once and borrowed/returned per request.
        # https://docs.djangoproject.com/en/6.1/ref/databases/#connection-pool
        'CONN_MAX_AGE': 0,
        'OPTIONS': {
            'pool': {
                'min_size': 1,
                'max_size': int(env("POSTGRES_POOL_MAX_SIZE", "10")),
                # Fail a request after 10 s if no connection frees up, rather than hang.
                'timeout': 10,
            },
        },
    }
}


# Custom user model. Must be set before the first migration: swapping it later
# means rewriting the auth tables by hand.
# https://docs.djangoproject.com/en/6.1/topics/auth/customizing/#using-a-custom-user-model-when-starting-a-project

AUTH_USER_MODEL = 'accounts.User'


# Password validation
# https://docs.djangoproject.com/en/6.1/ref/settings/#auth-password-validators

AUTH_PASSWORD_VALIDATORS = [
    {
        'NAME': 'django.contrib.auth.password_validation.UserAttributeSimilarityValidator',
        # Django's default list has email / first_name / last_name (always empty here), not nickname.
        'OPTIONS': {'user_attributes': ('username', 'nickname')},
    },
    {
        'NAME': 'django.contrib.auth.password_validation.MinimumLengthValidator',
    },
    {
        'NAME': 'django.contrib.auth.password_validation.CommonPasswordValidator',
    },
    {
        'NAME': 'django.contrib.auth.password_validation.NumericPasswordValidator',
    },
]


# Internationalization
# https://docs.djangoproject.com/en/6.1/topics/i18n/

LANGUAGE_CODE = 'en-us'

TIME_ZONE = 'UTC'

USE_I18N = True

USE_TZ = True


# Static files (CSS, JavaScript, Images)
# https://docs.djangoproject.com/en/6.1/howto/static-files/

STATIC_URL = 'static/'
# Where `collectstatic` gathers files for the web server in production.
STATIC_ROOT = BASE_DIR / 'staticfiles'


# Media files (user uploads, e.g. dance videos)
# Local disk by default; USE_S3=true moves media and static files to S3 (see STORAGES below).

MEDIA_URL = 'media/'
MEDIA_ROOT = BASE_DIR / 'media'

# Max request body Django reads into memory (JSON etc., not file uploads).
# Django's default is 2.5 MB, too small for dance attempt JSON from the frontend.
DATA_UPLOAD_MAX_MEMORY_SIZE = 10 * 1024 * 1024  # 10 MB

# Every FileField saves, opens, deletes and builds URLs through a storage backend:
#   'default'     -> user uploads (videos, recordings, avatars, thumbnails)
#   'staticfiles' -> CSS/JS gathered by `collectstatic`
# The code only calls storage methods (save/open/delete/url), so switching the
# backend here moves the files without changing the code that uses them.
# https://docs.djangoproject.com/en/6.1/ref/settings/#storages
USE_S3 = env_bool("USE_S3", False)

if USE_S3:
    # django-storages' S3Storage keeps the files in an S3 bucket instead of on disk.
    # https://django-storages.readthedocs.io/en/latest/backends/amazon-S3.html
    #
    # Credentials: when AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY are empty, boto3 looks
    # for them itself, e.g. from the IAM role of the AWS machine Django runs on (no keys to leak).
    # Temporary keys (Learner Lab) also need AWS_SESSION_TOKEN in the environment; it is read from there.
    AWS_ACCESS_KEY_ID = env("AWS_ACCESS_KEY_ID", "") or None
    AWS_SECRET_ACCESS_KEY = env("AWS_SECRET_ACCESS_KEY", "") or None
    AWS_S3_REGION_NAME = env("AWS_S3_REGION_NAME")
    # Only for an S3-compatible server other than AWS (SeaweedFS in dev). Empty = real AWS.
    AWS_S3_ENDPOINT_URL = env("AWS_S3_ENDPOINT_URL", "") or None
    if AWS_S3_ENDPOINT_URL:
        # 'path' puts the bucket in the path (host/bucket/key) instead of the host name
        # (bucket.host/key), which a local server can't resolve.
        AWS_S3_ADDRESSING_STYLE = 'path'
    AWS_S3_SIGNATURE_VERSION = 's3v4'

    # One private bucket for everything; media and static files live in their own folders
    # ("location" = the folder every file name of that storage is put under).
    AWS_STORAGE_BUCKET_NAME = env("AWS_STORAGE_BUCKET_NAME")
    # The bucket is private, so every URL Django gives out is a presigned link: signed with
    # our credentials, valid for this many seconds. Django decides who gets one; S3 only
    # checks that the signature is valid and not expired.
    AWS_QUERYSTRING_EXPIRE = int(env("AWS_QUERYSTRING_EXPIRE", "900"))  # 15 min

    STORAGES = {
        'default': {
            'BACKEND': 'storages.backends.s3.S3Storage',
            'OPTIONS': {
                'bucket_name': AWS_STORAGE_BUCKET_NAME,
                'location': 'media',                # media/videos/..., media/avatars/...
                'querystring_auth': True,
                'querystring_expire': AWS_QUERYSTRING_EXPIRE,
                # Never replace an existing file: a second upload with the same name gets a
                # suffix, like on local disk (S3 would silently overwrite it).
                'file_overwrite': False,
                # No per-file ACL: the bucket has ACLs disabled and would reject uploads with one.
                'default_acl': None,
            },
        },
        'staticfiles': {
            'BACKEND': 'storages.backends.s3.S3Storage',
            'OPTIONS': {
                'bucket_name': AWS_STORAGE_BUCKET_NAME,
                'location': 'static',               # static/admin/css/...
                # Signed too: the bucket isn't public. Each page render signs its CSS/JS links
                # (a local calculation, no request to AWS), so they never run out while in use.
                'querystring_auth': True,
                'querystring_expire': AWS_QUERYSTRING_EXPIRE,
                # collectstatic replaces changed files under the same name.
                'file_overwrite': True,
                'default_acl': None,
            },
        },
    }
else:
    STORAGES = {
        'default': {
            'BACKEND': 'django.core.files.storage.FileSystemStorage',
        },
        'staticfiles': {
            'BACKEND': 'django.contrib.staticfiles.storage.StaticFilesStorage',
        },
    }


# Django REST Framework
# https://www.django-rest-framework.org/api-guide/settings/

REST_FRAMEWORK = {
    # Session auth = the browser's login cookie + CSRF token. Works with <video src>.
    'DEFAULT_AUTHENTICATION_CLASSES': [
        'accounts.authentication.SessionAuthentication',
    ],
    # Secure by default: every endpoint requires login unless it opts out.
    'DEFAULT_PERMISSION_CLASSES': [
        'rest_framework.permissions.IsAuthenticated',
    ],
    'DEFAULT_PAGINATION_CLASS': 'rest_framework.pagination.LimitOffsetPagination',
    'PAGE_SIZE': 20,
    # Per-IP limits for the endpoints that guess passwords / codes (D1.2), used by views with
    # ScopedRateThrottle + throttle_scope. Counters live in the cache (CACHES below).
    'DEFAULT_THROTTLE_RATES': {
        'login': '5/min',
        'register': '3/min',
        'password_reset': '5/min',
    },
    # How many reverse proxies stand in front of Django. With a proxy, every request comes from the
    # proxy's IP, so all users would share one limit; set this so the IP is read from X-Forwarded-For.
    # Unset (None) = use REMOTE_ADDR (no proxy, e.g. the dev server).
    'NUM_PROXIES': int(env("DRF_NUM_PROXIES", "")) if env("DRF_NUM_PROXIES", "") else None,
}


# Cache: shared by all server processes, so the rate limits above count across workers.
# Redis DB 1 (Celery uses DB 0). test.py swaps in an in-memory cache.
# https://docs.djangoproject.com/en/6.1/topics/cache/#redis

CACHES = {
    'default': {
        'BACKEND': 'django.core.cache.backends.redis.RedisCache',
        'LOCATION': env("CACHE_URL", "redis://redis:6379/1"),
    },
}


# Email
# https://docs.djangoproject.com/en/6.1/topics/email/#topic-email-configuration

# Real SMTP by default; dev.py swaps in the console backend.

MAILERS = {
    'default': {
        'BACKEND': 'django.core.mail.backends.smtp.EmailBackend',
        'OPTIONS': {
            'host': env("EMAIL_HOST", "localhost"),
            'port': int(env("EMAIL_PORT", "587")),
            'username': env("EMAIL_HOST_USER", ""),
            'password': env("EMAIL_HOST_PASSWORD", ""),
            'use_tls': env_bool("EMAIL_USE_TLS", True),
        },
    },
}


# Celery (background jobs: video analysis & attempt grading)
# https://docs.celeryq.dev/en/stable/userguide/configuration.html

# Redis is the queue between Django and the worker. "redis" is the compose service name.
CELERY_BROKER_URL = env("CELERY_BROKER_URL", "redis://redis:6379/0")
# Tasks write their results to the database (Video.json_analysis), so Celery
# doesn't need to store return values anywhere.
CELERY_TASK_IGNORE_RESULT = True
# An analysis takes long: a worker process takes one task at a time instead of
# reserving several, so waiting tasks can go to another free worker.
CELERY_WORKER_PREFETCH_MULTIPLIER = 1
# Queue for dance-attempt tasks (scoring + ultrafast recording re-encode).
# Defaults to the standard `celery` queue so single-worker deployments keep working;
# set CELERY_GRADING_QUEUE=grading when running a dedicated `-Q grading` worker.
CELERY_GRADING_QUEUE = env("CELERY_GRADING_QUEUE", "celery").strip() or "celery"
CELERY_TASK_ROUTES = {
    'dance_attempts.tasks.analyse_attempt': {'queue': CELERY_GRADING_QUEUE},
    'dance_attempts.tasks.normalize_attempt_recording': {'queue': CELERY_GRADING_QUEUE},
}

# `manage.py test` runs pytest (all of tests/, with the test settings): see zpi_app/test_runner.py.
TEST_RUNNER = "zpi_app.test_runner.PytestTestRunner"
