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
Configuration and constants for Metadata Remote
"""
import os

# Application version (shown in the UI, reported by /health, sent to MusicBrainz)
VERSION = '1.3.1'

# Directory configuration
MUSIC_DIR = os.environ.get('MUSIC_DIR', '/music')

# User/Group IDs for file ownership
OWNER_UID = int(os.environ.get('PUID', '1000'))
OWNER_GID = int(os.environ.get('PGID', '1000'))

# Server configuration
PORT = int(os.environ.get('PORT', '8338'))
HOST = '0.0.0.0'

# Supported audio formats
AUDIO_EXTENSIONS = (
    '.mp3', '.flac', '.wav', '.m4a', '.m4b', '.wma', '.wv', '.ogg', '.opus'  # MODIFIED: Added M4B to array
)

# File display configuration
SHOW_HIDDEN_FILES = os.environ.get('SHOW_HIDDEN_FILES', 'false').lower() in ['true', '1', 'yes']

# MIME type mapping for streaming
MIME_TYPES = {
    '.mp3': 'audio/mpeg',
    '.flac': 'audio/flac',
    '.wav': 'audio/wav',
    '.m4a': 'audio/mp4',
    '.m4b': 'audio/mp4',
    '.wma': 'audio/x-ms-wma',
    '.wv': 'audio/x-wavpack',
    '.ogg': 'audio/ogg',
    '.opus': 'audio/opus'
}

# Format-specific metadata handling
FORMAT_METADATA_CONFIG = {
    # Formats that typically use uppercase tags
    'uppercase': ['mp3'],
    # Formats that typically use lowercase tags
    'lowercase': ['flac'],
    # Formats that use specific tag systems
    'itunes': ['m4a', 'm4b'],
    # Formats with limited metadata support
    'limited': ['wav'],
    # Formats that don't support embedded album art
    'no_embedded_art': ['wav', 'wv']  # WAV and WavPack don't support embedded art
}

# Limits for operations over many files. The single worker serves nothing else
# while one of them runs, and Gunicorn stops a request after 120 s.
# MAX_SELECTED_FILES: files in one selection (summary or write request). Reading the
# tags and album art of files for the first time took about 33 ms a file on a real
# library on a hard disk (2,000 files: 65 s), so 1,000 leaves room for slower disks.
MAX_SELECTED_FILES = 1000
MAX_RECURSIVE_FILES = 10000   # files listed for a folder together with its subfolders
# MAX_ART_BYTES: total size of the files in one album art request (a selection or a
# folder). Writing or removing album art reads and writes nearly the whole of every
# file. On a pair of hard disks that took about 26 s per GB of files (1,000 files of
# 6.4 MB were stopped at 120 s, with 600 of them rewritten and nothing to undo), so
# 2 GB leaves a margin of about two.
MAX_ART_BYTES = 2 * 1024 ** 3

# History configuration
MAX_HISTORY_ITEMS = 1000

# Inference engine configuration
INFERENCE_CACHE_DURATION = 3600  # 1 hour
MUSICBRAINZ_RATE_LIMIT = 1.0  # 1 request per second
MUSICBRAINZ_USER_AGENT = f'Metadata-Remote/{VERSION} (https://github.com/wow-signal-dev/metadata-remote)'

# Field confidence thresholds for inference
FIELD_THRESHOLDS = {
    'artist': 70,
    'album': 65,
    'title': 75,
    'track': 80,
    'date': 60,
    'genre': 55,
    'albumartist': 65,
    'disc': 75,
    'composer': 70
}

# Logging configuration
import logging
logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

# Log startup configuration
logger.info(f"Starting with PUID={OWNER_UID}, PGID={OWNER_GID}")
logger.info(f"Supporting {len(AUDIO_EXTENSIONS)} audio formats: {', '.join(AUDIO_EXTENSIONS)}")
logger.info(f"Show hidden files: {SHOW_HIDDEN_FILES}")
