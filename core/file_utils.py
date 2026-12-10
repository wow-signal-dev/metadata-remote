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
File system utilities for Metadata Remote
Handles path validation, file ownership, and format detection
"""
import os
import logging
from pathlib import Path

from config import MUSIC_DIR, OWNER_UID, OWNER_GID, FORMAT_METADATA_CONFIG, SHOW_HIDDEN_FILES, logger

# Folders a NAS keeps for its own use inside every media folder (Synology's
# index and thumbnail folder). Hidden like dot-names; matched by exact name.
SYSTEM_FOLDER_NAMES = ('@eaDir',)

def is_hidden_name(name):
    """Whether a file or folder name is hidden from listings (dot-names and NAS system folders, unless SHOW_HIDDEN_FILES is set)"""
    return not SHOW_HIDDEN_FILES and (name.startswith('.') or name in SYSTEM_FOLDER_NAMES)

def is_within_music_dir(filepath):
    """
    Whether a path lies inside MUSIC_DIR once symbolic links are resolved.
    MUSIC_DIR itself counts as inside; a sibling such as /music2 does not.
    """
    real_root = os.path.realpath(MUSIC_DIR)
    real_path = os.path.realpath(filepath)
    try:
        return os.path.commonpath([real_root, real_path]) == real_root
    except ValueError:
        # Raised for paths that cannot be compared (e.g. different drives)
        return False

def validate_path(filepath):
    """
    Validate that a path is within MUSIC_DIR.
    The check follows symbolic links, so a link inside the library that points
    outside it is rejected. The returned path is absolute but not resolved, so
    paths stay expressed relative to MUSIC_DIR as the client knows them.
    """
    abs_path = os.path.abspath(filepath)
    if not is_within_music_dir(abs_path):
        raise ValueError("Invalid path")
    return abs_path

def describe_error(error):
    """
    Text of an exception for showing to the user.
    File system errors are reduced to their reason ("Permission denied"),
    leaving out the server-side path that str() would include.
    """
    cause = error
    # Mutagen wraps the OSError of a failed save in a MutagenError
    if not isinstance(cause, OSError) and error.args and isinstance(error.args[0], OSError):
        cause = error.args[0]
    if isinstance(cause, OSError) and cause.strerror:
        return cause.strerror
    return str(error)

def fix_file_ownership(filepath):
    """Fix file ownership to match Jellyfin's expected user"""
    try:
        os.chown(filepath, OWNER_UID, OWNER_GID)
        logger.info(f"Fixed ownership of {filepath} to {OWNER_UID}:{OWNER_GID}")
    except Exception as e:
        logger.warning(f"Could not fix ownership of {filepath}: {e}")

def get_file_format(filepath):
    """Get file format and metadata tag case preference"""
    ext = os.path.splitext(filepath.lower())[1]
    base_format = ext[1:]  # Remove the dot
    
    # Determine the container format for output
    if ext == '.m4a':
        output_format = 'mp4'
    elif ext == '.m4b':
        output_format = 'mp4'
    elif ext == '.wav':
        output_format = 'wav'
    elif ext == '.wma':
        output_format = 'asf'  # WMA uses ASF container
    elif ext == '.wv':
        output_format = 'wv'
    elif ext in ['.ogg', '.opus']:
        output_format = 'ogg'
    else:
        output_format = base_format
    
    # Determine tag case preference
    use_uppercase = base_format in FORMAT_METADATA_CONFIG.get('uppercase', [])
    
    return output_format, use_uppercase, base_format

# Largest part of a file that /stream/ sends in answer to one range request (1.4.0).
# The app has one worker, and a response holds it until the browser has taken all of
# it. A browser reads about a minute ahead of what it plays and then stops reading,
# so the rest of a large file kept the worker for most of its playing time: every
# other request waited, and after 120 s Gunicorn restarted the worker. A part of this
# size is taken at once; the browser asks for the next one when it needs it.
STREAM_PART_BYTES = 2 * 1024 * 1024

def limit_stream_range(environ, part_bytes=STREAM_PART_BYTES):
    """
    Cut the Range header of a request to at most part_bytes, in the WSGI environ.

    "bytes=N-" and "bytes=N-M" with more than part_bytes become "bytes=N-(N+part_bytes-1)";
    the answer is then a 206 for that part, which HTTP allows for a longer range, and
    the client asks for what follows. Left as they are: a request without a Range
    header (it is answered with the whole file), a range that is short enough, a suffix
    range ("bytes=-N"), several ranges and anything malformed (send_file answers those
    as before, the last two with 416).
    """
    header = environ.get('HTTP_RANGE')
    if not header:
        return
    unit, _, spec = header.partition('=')
    if unit.strip().lower() != 'bytes' or ',' in spec:
        return
    first, dash, last = spec.strip().partition('-')
    if not dash or not first.isdigit() or (last and not last.isdigit()):
        return
    start = int(first)
    if not last or int(last) - start + 1 > part_bytes:
        environ['HTTP_RANGE'] = f'bytes={start}-{start + part_bytes - 1}'
