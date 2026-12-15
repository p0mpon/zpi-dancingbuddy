"""
Tests for core/files.py (local_copy) and the S3 branch of core/streaming.py (stored_file_response).

The S3 tests use moto: it replaces boto3's calls to AWS with an S3 kept in memory, so the
real django-storages code runs without network or AWS account. The test settings keep local
disk as the default; the S3 tests switch STORAGES only for themselves (override_settings).
"""

import os
import shutil
import tempfile
from pathlib import Path
from urllib.parse import parse_qs, urlparse

import boto3
from django.contrib.auth import get_user_model
from django.core.files.base import ContentFile
from django.core.files.storage import FileSystemStorage, default_storage
from django.core.files.uploadedfile import SimpleUploadedFile, TemporaryUploadedFile
from django.db.models.fields.files import FieldFile
from django.test import SimpleTestCase, TestCase, override_settings
from django.utils import timezone
from moto import mock_aws
from storages.backends.s3 import S3Storage

from core.files import is_local_storage, local_copy
from videos.models import Video, Visibility

BUCKET = 'test-media'
CONTENT = b'not really a video, but bytes are bytes'

# Same shape as the USE_S3 branch of settings/base.py, pointed at moto's fake AWS.
S3_SETTINGS = {
    'STORAGES': {
        'default': {
            'BACKEND': 'storages.backends.s3.S3Storage',
            'OPTIONS': {
                'bucket_name': BUCKET,
                'location': 'media',
                'querystring_auth': True,
                'querystring_expire': 900,
                'file_overwrite': False,
                'default_acl': None,
            },
        },
        'staticfiles': {'BACKEND': 'django.contrib.staticfiles.storage.StaticFilesStorage'},
    },
    'AWS_ACCESS_KEY_ID': 'testing',
    'AWS_SECRET_ACCESS_KEY': 'testing',
    'AWS_S3_REGION_NAME': 'us-east-1',
    'AWS_S3_SIGNATURE_VERSION': 's3v4',
}


def video_field_file(name):
    """A FieldFile of Video.path_to_resource named `name`, without a Video row (default storage)."""
    return FieldFile(instance=None, field=Video._meta.get_field('path_to_resource'), name=name)


class S3TestMixin:
    """Starts moto's fake AWS around each test and creates the media bucket in it."""

    def setUp(self):
        super().setUp()
        aws = mock_aws()
        aws.start()
        self.addCleanup(aws.stop)
        boto3.client('s3', region_name='us-east-1').create_bucket(Bucket=BUCKET)


class IsLocalStorageTests(SimpleTestCase):
    def test_file_system_storage_is_local(self):
        self.assertTrue(is_local_storage(FileSystemStorage(location=tempfile.gettempdir())))

    def test_s3_storage_is_not_local(self):
        self.assertFalse(is_local_storage(S3Storage(bucket_name=BUCKET)))


class LocalCopyOnLocalDiskTests(TestCase):
    def setUp(self):
        self.media_root = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, self.media_root, True)

    def test_stored_file_uses_its_own_path(self):
        with override_settings(MEDIA_ROOT=self.media_root):
            name = default_storage.save('videos/clip.mp4', ContentFile(CONTENT))
            field_file = video_field_file(name)
            with local_copy(field_file) as path:
                # No copy on local disk: the tool reads the stored file itself.
                self.assertEqual(path, field_file.path)

    def test_upload_in_memory_is_copied_and_rewound(self):
        upload = SimpleUploadedFile('clip.webm', CONTENT)
        with local_copy(upload) as path:
            self.assertTrue(path.endswith('.webm'))     # extension kept for ffmpeg
            self.assertEqual(Path(path).read_bytes(), CONTENT)
        self.assertFalse(os.path.exists(path))          # the copy is removed afterwards
        self.assertEqual(upload.read(), CONTENT)        # still readable from the start (for saving)

    def test_upload_on_disk_uses_its_temp_file(self):
        upload = TemporaryUploadedFile('clip.mp4', 'video/mp4', len(CONTENT), None)
        self.addCleanup(upload.close)
        upload.write(CONTENT)
        upload.seek(0)
        with local_copy(upload) as path:
            self.assertEqual(path, upload.temporary_file_path())


@override_settings(**S3_SETTINGS)
class LocalCopyOnS3Tests(S3TestMixin, SimpleTestCase):
    def test_stored_file_is_downloaded_and_removed(self):
        name = default_storage.save('videos/clip.mp4', ContentFile(CONTENT))
        with local_copy(video_field_file(name)) as path:
            self.assertTrue(path.endswith('.mp4'))
            self.assertEqual(Path(path).read_bytes(), CONTENT)
        self.assertFalse(os.path.exists(path))


@override_settings(**S3_SETTINGS)
class StreamOnS3Tests(S3TestMixin, TestCase):
    """GET /api/videos/{id}/stream/ checks permissions, then redirects to a presigned S3 link."""

    def setUp(self):
        super().setUp()
        User = get_user_model()
        self.owner = User.objects.create_user(username='owner', nickname='owner', password='pass')
        self.other = User.objects.create_user(username='other', nickname='other', password='pass')
        name = default_storage.save('videos/user_1/clip.mp4', ContentFile(CONTENT))
        self.video = Video.objects.create(
            owner=self.owner, title='Salsa', path_to_resource=name, file_size=float(len(CONTENT)),
        )

    def stream(self, query=''):
        return self.client.get(f'/api/videos/{self.video.pk}/stream/{query}')

    def link(self, response):
        """The redirect target split into (path, query parameters)."""
        url = urlparse(response['Location'])
        return url.path, parse_qs(url.query)

    def test_owner_is_redirected_to_a_presigned_link(self):
        self.client.force_login(self.owner)
        response = self.stream()
        self.assertEqual(response.status_code, 302)
        path, query = self.link(response)
        # The file sits in the media/ folder of the bucket (the bucket itself is in the host name,
        # test-media.s3.amazonaws.com); the database keeps the name without the folder.
        self.assertEqual(path, f'/media/{self.video.path_to_resource.name}')
        self.assertIn('X-Amz-Signature', query)                 # signed: works without our login
        self.assertEqual(query['X-Amz-Expires'], ['900'])       # ...but only for 15 minutes
        self.assertEqual(query['response-content-type'], ['video/mp4'])
        self.assertNotIn('response-content-disposition', query)  # played in the page, not saved

    def test_download_link_saves_under_the_title(self):
        self.client.force_login(self.owner)
        _, query = self.link(self.stream('?download=1'))
        self.assertEqual(query['response-content-disposition'], ['attachment; filename="Salsa.mp4"'])

    def test_private_video_of_someone_else_gets_no_link(self):
        # The permission check runs before any link is made: no redirect, no signature.
        self.client.force_login(self.other)
        response = self.stream()
        self.assertEqual(response.status_code, 404)
        self.assertFalse(response.has_header('Location'))

    def test_public_video_redirects_a_visitor(self):
        Video.objects.filter(pk=self.video.pk).update(visibility=Visibility.PUBLIC, published_at=timezone.now())
        response = self.stream()
        self.assertEqual(response.status_code, 302)
