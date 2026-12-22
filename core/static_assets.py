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
Versions and compressed copies of the files under static/ (scripts, stylesheet,
icons), and compression of the other responses.

A static file's version is a hash of its contents. The page adds it to every URL
(/static/js/app.js?v=3f2a9c...), and a URL with the current version may be cached
for a year: a browser requests a file again only when its contents, and therefore
its URL, have changed. The version and the compressed bytes are kept in memory and
recomputed when the file's modification time or size changes, so there is no build
step, and a file edited while the app runs is picked up at the next request.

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

# For URLs that contain the file's current version
IMMUTABLE_CACHE_CONTROL = 'public, max-age=31536000, immutable'

# Types worth compressing; images and audio are already compressed
COMPRESSIBLE_TYPES = frozenset({
    'text/html', 'text/css', 'text/plain', 'text/markdown', 'text/javascript',
    'application/javascript', 'application/json', 'application/manifest+json',
    'image/svg+xml', 'image/x-icon', 'image/vnd.microsoft.icon'
})

# Shorter responses are sent uncompressed: they fit in one packet either way
MIN_COMPRESS_BYTES = 1024

# Static files are compressed once per version, at the highest level
STATIC_GZIP_LEVEL = 9
# Dynamic responses (JSON, the page) are compressed quickly: on a real library,
# level 1 reduced a list of 10,000 files from 2.3 MB to 327 KB in 11 ms, level 6 to
# 290 KB in 31 ms
ANSWER_GZIP_LEVEL = 1


def gzip_bytes(data, level=ANSWER_GZIP_LEVEL, strategy=zlib.Z_DEFAULT_STRATEGY):
    """Compress data in gzip format"""
    compressor = zlib.compressobj(level, zlib.DEFLATED, 31, 8, strategy)
    return compressor.compress(data) + compressor.flush()


def gzip_answer(data, carries_picture=False):
    """
    Compress the body of a dynamic response in gzip format.

    A response with album art is mostly base64 of data that does not compress.
    Searching it for repetitions wastes time, so it is only Huffman-coded, which undoes
    the overhead of base64: the response for a FLAC file with a 350 KB cover went from
    469 KB to 353 KB in 4 ms (15 ms and the same size with the search).
    """
    if carries_picture:
        return gzip_bytes(data, 1, zlib.Z_HUFFMAN_ONLY)
    return gzip_bytes(data)


class StaticAsset:
    """A file under static/ as last read"""

    def __init__(self, path, stats, data):
        self.path = path
        self.mtime_ns = stats.st_mtime_ns
        self.size = stats.st_size
        self.version = hashlib.sha256(data).hexdigest()[:16]
        self.mimetype = mimetypes.guess_type(path)[0] or 'application/octet-stream'
        self.compressible = self.mimetype in COMPRESSIBLE_TYPES and len(data) >= MIN_COMPRESS_BYTES
        self.gzipped = None   # created on first request

    def is_current(self, stats):
        return self.mtime_ns == stats.st_mtime_ns and self.size == stats.st_size


_assets = {}   # path of the file -> StaticAsset
_assets_lock = threading.Lock()


def get_asset(filename, with_gzip=False):
    """
    Return the StaticAsset for a file name relative to static/, or None if there is no
    such file. Calls stat() once; reads the file only if it is new or has changed, or
    when its compressed copy is first requested.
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

    # Keyed by path, not by the requested name: one file can be requested under many
    # names (js/../js/app.js), and each would get its own copy
    asset = _assets.get(path)
    if asset is not None and asset.is_current(stats) and (asset.gzipped is not None or not with_gzip or not asset.compressible):
        return asset

    try:
        with open(path, 'rb') as f:
            data = f.read()
    except OSError:
        return None

    # Compute the version and the compressed bytes from the same read, so that they match
    asset = StaticAsset(path, stats, data)
    if with_gzip and asset.compressible:
        asset.gzipped = gzip_bytes(data, STATIC_GZIP_LEVEL)
    with _assets_lock:
        _assets[path] = asset
    return asset


def asset_version(filename):
    """Return the version of a static file for its URL, or None if there is no such file"""
    asset = get_asset(filename)
    return asset.version if asset else None
