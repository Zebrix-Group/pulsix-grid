"""Verified, bounded-memory installation of a pinned, private Linux model runtime."""

import hashlib
import os
import shutil
import tempfile
import zipfile
from pathlib import Path

CHUNK = 4 * 1024 * 1024
FLUSH = 32 * CHUNK


def discard(file, offset, length):
    if hasattr(os, "posix_fadvise"):
        try:
            os.posix_fadvise(file.fileno(), offset, length, os.POSIX_FADV_DONTNEED)
        except OSError:
            # An unsupported cache hint must not prevent a verified install.
            pass


def transfer(source, target, checksum=None):
    # Keep the kernel from retaining both the downloaded archive and every extracted tensor.
    start = 0
    while data := source.read(CHUNK):
        if checksum is not None:
            checksum.update(data)
        target.write(data)
        if target.tell() - start >= FLUSH:
            target.flush()
            os.fsync(target.fileno())
            discard(target, start, target.tell() - start)
            start = target.tell()
    if target.tell() >= CHUNK and target.tell() > start:
        target.flush()
        os.fsync(target.fileno())
        discard(target, 0, 0)


def install(stream, directory, sha):
    root = directory / sha
    with tempfile.TemporaryDirectory(dir=directory) as tmp:
        staging = Path(tmp) / "runtime"
        staging.mkdir()
        digest = hashlib.sha256()
        with tempfile.TemporaryFile(dir=directory) as archive:
            transfer(stream, archive, digest)
            if digest.hexdigest() != sha:
                raise ValueError("Runtime digest mismatch")
            with zipfile.ZipFile(archive) as z:
                last = 0
                for entry in z.infolist():
                    path = staging / entry.filename
                    if entry.is_dir():
                        continue
                    if Path(entry.filename).is_absolute() or ".." in path.parts:
                        raise ValueError("Invalid runtime path")
                    path.parent.mkdir(parents=True, exist_ok=True)
                    with z.open(entry) as src, path.open("xb") as out:
                        if entry.file_size >= CHUNK:
                            transfer(src, out)
                        else:
                            shutil.copyfileobj(src, out)
                    if archive.tell() - last >= FLUSH:
                        discard(archive, last, archive.tell() - last)
                        last = archive.tell()
        staging.rename(root)
    return root
