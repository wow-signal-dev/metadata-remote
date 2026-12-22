# Metadata Remote - Intelligent audio metadata editor
# Copyright (C) 2025 Dr. William Nelson Leonard
#
# This program is free software: you can redistribute it and/or modify
# it under the terms of the GNU Affero General Public License as published by
# the Free Software Foundation, either version 3 of the License, or
# (at your option) any later version.
#
# This program is distributed in the hope that it will be useful,
# but WITHOUT ANY WARRANTY; without even the implied warranty of
# MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
# GNU Affero General Public License for more details.
#
# You should have received a copy of the GNU Affero General Public License
# along with this program.  If not, see <https://www.gnu.org/licenses/>.

"""
The files under static/ (scripts, stylesheet, icons): their versions and their
compressed form, and the compression of the other answers.

A static file's version is a hash of its contents. The page names every file with
it (/static/js/app.js?v=3f2a9c...), and an address with the right version is
answered with a year of cache life: a browser asks for a file once and again only
when its contents, and with them its address, have changed. The version and the
compressed bytes are kept in memory per file and made anew when the file's
modification time or size changes, so nothing is built beforehand and a file
changed while the app runs is noticed at the next request.

Only the standard library's gzip is used.
"""
import hashlib
import mimetypes
import os
import stat
import threading
import zlib

from werkzeug.security import safe_join

STATIC_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'static')

# Cache life of an address that carries the version of the file it names
IMMUTABLE_CACHE_CONTROL = 'public, max-age=31536000, immutable'

# Types worth compressing; images and audio are compressed already
COMPRESSIBLE_TYPES = frozenset({
    'text/html', 'text/css', 'text/plain', 'text/markdown', 'text/javascript',
    'application/javascript', 'application/json', 'application/manifest+json',
    'image/svg+xml', 'image/x-icon', 'image/vnd.microsoft.icon'
})

# An answer shorter than this is sent as it is: it fits in one packet either way
MIN_COMPRESS_BYTES = 1024

# Static files are compressed once per version, as well as gzip can
STATIC_GZIP_LEVEL = 9
# Answers made per request (JSON, the page) are compressed fast: on a real library
# level 1 brought a list of 10,000 files from 2.3 MB to 327 KB in 11 ms, level 6 to
# 290 KB in 31 ms
ANSWER_GZIP_LEVEL = 1


def gzip_bytes(data, level=ANSWER_GZIP_LEVEL, strategy=zlib.Z_DEFAULT_STRATEGY):
    """data in gzip format"""
    compressor = zlib.compressobj(level, zlib.DEFLATED, 31, 8, strategy)
    return compressor.compress(data) + compressor.flush()


def gzip_answer(data, carries_picture=False):
    """
    The body of an answer made for one request, in gzip format.

    An answer that carries a picture (album art) is mostly base64 of bytes that do
    not compress. Searching it for repetitions is wasted time, so it is only
    Huffman-coded, which gives back what base64 added: the answer for a FLAC file
    with a 350 KB cover went from 469 KB to 353 KB in 4 ms (15 ms and the same size
    with the search).
    """
    if carries_picture:
        return gzip_bytes(data, 1, zlib.Z_HUFFMAN_ONLY)
    return gzip_bytes(data)


class StaticAsset:
    """One file under static/ as it was when last looked at"""

    def __init__(self, path, stats, data):
        self.path = path
        self.mtime_ns = stats.st_mtime_ns
        self.size = stats.st_size
        self.version = hashlib.sha256(data).hexdigest()[:16]
        self.mimetype = mimetypes.guess_type(path)[0] or 'application/octet-stream'
        self.compressible = self.mimetype in COMPRESSIBLE_TYPES and len(data) >= MIN_COMPRESS_BYTES
        self.gzipped = None   # made when first asked for

    def is_current(self, stats):
        return self.mtime_ns == stats.st_mtime_ns and self.size == stats.st_size


_assets = {}   # path of the file -> StaticAsset
_assets_lock = threading.Lock()


def get_asset(filename, with_gzip=False):
    """
    The StaticAsset of a file name relative to static/, or None if there is no such
    file. One stat() per call; the file is read only when it is new or has changed,
    and when its compressed form is asked for the first time.
    """
    path = safe_join(STATIC_DIR, filename)
    if path is None:
        return None
    try:
        stats = os.stat(path)
    except OSError:
        return None
    if not stat.S_ISREG(stats.st_mode):
        return None

    # Kept by the file's path, not by the name asked for: one file has many names
    # (js/../js/app.js), and each would keep its own copy
    asset = _assets.get(path)
    if asset is not None and asset.is_current(stats) and (asset.gzipped is not None or not with_gzip or not asset.compressible):
        return asset

    try:
        with open(path, 'rb') as f:
            data = f.read()
    except OSError:
        return None

    # Version and compressed bytes are made from the same read, so they belong together
    asset = StaticAsset(path, stats, data)
    if with_gzip and asset.compressible:
        asset.gzipped = gzip_bytes(data, STATIC_GZIP_LEVEL)
    with _assets_lock:
        _assets[path] = asset
    return asset


def asset_version(filename):
    """The version of a static file for its address, or None if there is no such file"""
    asset = get_asset(filename)
    return asset.version if asset else None
