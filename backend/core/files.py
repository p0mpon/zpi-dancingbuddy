"""
Giving tools that need a real file on disk (ffmpeg, ffprobe, MediaPipe) a path to it,
whatever storage the file lives in.

On local disk (FileSystemStorage) a stored file already has a path. On S3 it doesn't:
the file is in a bucket, and `field_file.path` raises NotImplementedError. local_copy()
hides the difference: it gives back the existing path when there is one, and otherwise
downloads the file into a temporary folder that is removed afterwards.

    with local_copy(video.path_to_resource) as path:
        info = probe_video(path)
"""

import shutil
import tempfile
from contextlib import contextmanager
from pathlib import Path

from django.db.models.fields.files import FieldFile


def is_local_storage(storage):
    """True when the storage keeps files on this machine's disk (it can give a path)."""
    try:
        storage.path('')
    except NotImplementedError:  # remote storages (S3) have no paths
        return False
    return True


def _existing_local_path(file):
    """The path of `file` on local disk, or None when it has to be copied first."""
    # An upload bigger than FILE_UPLOAD_MAX_MEMORY_SIZE (2.5 MB) is already a temp file on disk.
    if hasattr(file, 'temporary_file_path'):
        return file.temporary_file_path()
    # A FileField's file on local disk.
    if isinstance(file, FieldFile) and is_local_storage(file.storage):
        return file.path
    return None


@contextmanager
def local_copy(file):
    """Yield a path on local disk to the contents of `file`; clean up the copy, if any, afterwards.

    `file` is a FieldFile (e.g. video.path_to_resource) or an uploaded file (request.FILES).
    The file is only read. An uploaded file is rewound afterwards, so it can still be saved.
    The copy keeps the file's extension, which helps ffmpeg recognise the format.
    """
    local_path = _existing_local_path(file)
    if local_path is not None:
        yield local_path
        return

    suffix = Path(file.name).suffix
    with tempfile.TemporaryDirectory() as temp_dir:     # removed even if something raises
        path = Path(temp_dir) / f'file{suffix}'
        if isinstance(file, FieldFile):
            # Opens the stored file through its storage (on S3: downloads it while reading).
            with file.storage.open(file.name, 'rb') as source, open(path, 'wb') as target:
                shutil.copyfileobj(source, target)
        else:
            # An upload held in memory: write it out, then rewind it for whoever reads it next.
            with open(path, 'wb') as target:
                for chunk in file.chunks():
                    target.write(chunk)
            file.seek(0)
        yield str(path)
