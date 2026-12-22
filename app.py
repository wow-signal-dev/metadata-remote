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

from flask import Flask, jsonify, request, render_template, send_file, send_from_directory, abort, g, Response
import json
import os
import logging
import tempfile
import base64
import re
import urllib.parse
from pathlib import Path
import time
import hashlib
from collections import defaultdict, Counter
from datetime import datetime, timedelta
import difflib
import threading
from typing import Dict, List, Tuple, Optional, Any
import urllib.request
import urllib.error
import uuid
from dataclasses import dataclass, asdict
from enum import Enum
import subprocess
from werkzeug.middleware.proxy_fix import ProxyFix
from werkzeug.exceptions import HTTPException
import signal
import sys

from config import (
    VERSION, MUSIC_DIR, OWNER_UID, OWNER_GID, PORT, HOST,
    AUDIO_EXTENSIONS, MIME_TYPES, FORMAT_METADATA_CONFIG,
    SHOW_HIDDEN_FILES, MAX_SELECTED_FILES, MAX_RECURSIVE_FILES, MAX_ART_BYTES,
    MAX_HISTORY_ITEMS, INFERENCE_CACHE_DURATION, 
    MUSICBRAINZ_RATE_LIMIT, MUSICBRAINZ_USER_AGENT,
    FIELD_THRESHOLDS, logger
)

from core.history import (
    history, ActionType, HistoryAction,
    create_metadata_action, create_batch_metadata_action,
    create_album_art_action, create_delete_field_action,
    create_field_creation_action, create_batch_field_creation_action,
    create_batch_delete_field_action
)

from core.inference import inference_engine
from core.file_utils import (
    validate_path, is_within_music_dir, is_hidden_name, fix_file_ownership, get_file_format, describe_error, limit_stream_range
)
from core.metadata.reader import read_metadata, get_format_limitations
from core.metadata.writer import apply_metadata_to_file
from core.metadata.mutagen_handler import mutagen_handler
from core.metadata.multivalue import is_multi_value_field, join_values, split_values, split_at_boundaries
from core.album_art.extractor import extract_album_art
from core.album_art.processor import detect_corrupted_album_art, fix_corrupted_album_art
from core.album_art.manager import (
    save_album_art_to_file, process_album_art_change, 
    prepare_batch_album_art_change, record_batch_album_art_history
)
from core.album_art.fetcher import fetch_image_as_data_url, ImageFetchError
from core.batch.processor import process_files, find_folder_files, list_folder_audio_files
from core.metadata.field_identity import STANDARD_FIELDS, TAG_FAMILIES, custom_name, resolve_field
from core.static_assets import (
    STATIC_DIR, IMMUTABLE_CACHE_CONTROL, COMPRESSIBLE_TYPES, MIN_COMPRESS_BYTES,
    get_asset, asset_version, gzip_answer
)

# The files under static/ are served by static_file() below, not by Flask's own route
app = Flask(__name__, static_folder=None)

# Configure for reverse proxy
# This ensures Flask correctly interprets headers set by the reverse proxy
app.wsgi_app = ProxyFix(
    app.wsgi_app, 
    x_for=1,      # Trust 1 proxy for X-Forwarded-For
    x_proto=1,    # Trust 1 proxy for X-Forwarded-Proto  
    x_host=1,     # Trust 1 proxy for X-Forwarded-Host
    x_prefix=1    # Trust 1 proxy for X-Forwarded-Prefix
)

# Configure proper SIGTERM handling for graceful shutdown
def signal_handler(sig, frame):
    logger.info('Received shutdown signal, cleaning up...')
    sys.exit(0)

signal.signal(signal.SIGTERM, signal_handler)
signal.signal(signal.SIGINT, signal_handler)

@app.after_request
def add_security_headers(response):
    """Add security headers and cache-control headers"""
    # Security headers for all responses
    response.headers['X-Content-Type-Options'] = 'nosniff'
    response.headers['X-Frame-Options'] = 'DENY'
    response.headers['X-XSS-Protection'] = '1; mode=block'
    response.headers['Referrer-Policy'] = 'strict-origin-when-cross-origin'
    
    # Content Security Policy
    csp = (
        "default-src 'self'; "
        "script-src 'self' 'unsafe-inline'; "  # unsafe-inline needed for onclick handlers
        "style-src 'self' 'unsafe-inline'; "   # unsafe-inline needed for inline styles
        "img-src 'self' data: blob:; "         # data: for base64 images, blob: for album art
        "font-src 'self'; "
        "connect-src 'self'; "
        "media-src 'self'; "                    # For audio streaming
        "object-src 'none'; "
        "base-uri 'self'; "
        "form-action 'self'; "
        "frame-ancestors 'none';"
    )
    response.headers['Content-Security-Policy'] = csp
    
    # Cache-control headers for JSON responses (not for a JSON file under static/,
    # which static_file() has given its own)
    if response.mimetype == 'application/json' and request.endpoint != 'static':
        response.headers['Cache-Control'] = 'no-store, no-cache, must-revalidate, private'
        response.headers['Pragma'] = 'no-cache'
        response.headers['Expires'] = '0'
    
    return response

def accepts_gzip():
    """Whether the client of this request takes gzip"""
    return request.accept_encodings.quality('gzip') > 0

@app.after_request
def compress_answer(response):
    """
    Send JSON and the page compressed to a client that takes gzip. Left as they are:
    audio and anything else sent from a file or as a stream, parts of a file (206),
    answers without a body and short ones. Static files are compressed by static_file().
    """
    if (response.direct_passthrough or response.is_streamed
            or response.status_code in (204, 206, 304)
            or 'Content-Encoding' in response.headers
            or response.mimetype not in COMPRESSIBLE_TYPES):
        return response
    
    data = response.get_data()
    if len(data) < MIN_COMPRESS_BYTES:
        return response
    
    # The answer depends on what the client takes: a cache in between must know
    response.vary.add('Accept-Encoding')
    if accepts_gzip():
        # A route whose answer is mostly a picture says so (g.carries_picture)
        response.set_data(gzip_answer(data, g.get('carries_picture', False)))
        response.headers['Content-Encoding'] = 'gzip'
    return response

def conditional_gzip(response, tag):
    """
    make_conditional() for an answer whose ETag is `tag` with "-gzip" added. Also
    answers 304 to a request that names the tag without the addition: Caddy with
    `encode` takes "-gzip" off the If-None-Match of every request it passes on (it
    adds such endings to ETags itself), and without this the page behind it would be
    sent whole on every load. What the browser has is this version either way.
    """
    response.make_conditional(request)
    if (response.status_code == 200 and request.method in ('GET', 'HEAD')
            and request.if_none_match.contains_weak(tag)):
        response.status_code = 304
        response.set_data(b'')
    return response

@app.url_defaults
def add_static_version(endpoint, values):
    """url_for('static', filename=...) names a file together with the version of its contents (?v=...)"""
    if endpoint == 'static' and 'filename' in values and 'v' not in values:
        version = asset_version(values['filename'])
        if version:
            values['v'] = version

@app.route('/static/<path:filename>', endpoint='static')
def static_file(filename):
    """
    A file under static/. Asked for with the version of its contents (as every address
    in the page is), it may be kept for a year without asking again; its address
    changes when its contents do. Asked for without a version or with another one
    (an address typed by hand, the icons named in manifest.json, a page from before
    the file changed), it is to be checked on every use, and a 304 is the answer
    while it is unchanged. Scripts, the stylesheet and other text are sent gzipped.
    """
    gzip_wanted = accepts_gzip()
    asset = get_asset(filename, with_gzip=gzip_wanted)
    if asset is None:
        abort(404)
    
    if asset.compressible and gzip_wanted:
        response = Response(asset.gzipped, mimetype=asset.mimetype)
        response.headers['Content-Encoding'] = 'gzip'
        # Not the tag of the uncompressed file: the bytes differ
        response.set_etag(f'{asset.version}-gzip')
        conditional_gzip(response, asset.version)
    else:
        # With the version as its tag from the start, so that the conditions of the
        # request (If-None-Match, If-Range, ...) are judged once and against that tag
        response = send_from_directory(STATIC_DIR, filename, etag=asset.version)
    
    if asset.compressible:
        response.vary.add('Accept-Encoding')
    if request.args.get('v') == asset.version:
        response.headers['Cache-Control'] = IMMUTABLE_CACHE_CONTROL
    else:
        response.headers['Cache-Control'] = 'no-cache'
    return response

# =============
# HELPER FUNCTIONS
# =============

def sanitize_log_data(data):
    """Sanitize data for logging by truncating base64 image data"""
    if not isinstance(data, dict):
        return data
    
    sanitized = {}
    for key, value in data.items():
        if key == 'art' and isinstance(value, str) and value.startswith('data:image'):
            # Truncate base64 image data
            sanitized[key] = value[:50] + '...[truncated]'
        else:
            sanitized[key] = value
    return sanitized

# =============
# APP FUNCTIONS
# =============

@app.route('/')
def index():
    html = render_template('index.html', version=VERSION, max_selected_files=MAX_SELECTED_FILES,
                           max_recursive_files=MAX_RECURSIVE_FILES, max_art_bytes=MAX_ART_BYTES)
    # The page is checked on every load and is the same until the app or one of its
    # static files changes (it names them by version): a reload is answered with 304
    response = Response(html, mimetype='text/html')
    response.headers['Cache-Control'] = 'no-cache'
    tag = hashlib.sha256(html.encode('utf-8')).hexdigest()[:16]
    response.vary.add('Accept-Encoding')
    if accepts_gzip():
        response.set_etag(f'{tag}-gzip')
        return conditional_gzip(response, tag)
    response.set_etag(tag)
    return response.make_conditional(request)

@app.route('/health')
def health_check():
    """Health check endpoint for monitoring and load balancer checks"""
    return jsonify({
        'status': 'healthy',
        'service': 'metadata-remote',
        'version': VERSION,
        'timestamp': datetime.now().isoformat()
    }), 200

@app.route('/stream/<path:filepath>')
def stream_audio(filepath):
    """Stream audio file with range request support"""
    try:
        file_path = validate_path(os.path.join(MUSIC_DIR, filepath))
        
        if not os.path.exists(file_path):
            return jsonify({'error': 'File not found'}), 404
        
        # Get MIME type
        ext = os.path.splitext(file_path.lower())[1]
        mimetype = MIME_TYPES.get(ext, 'audio/mpeg')
        
        # A long or open-ended range is cut to one part of 2 MB, so that a playing file
        # does not hold the only worker (limit_stream_range). send_file then answers the
        # range itself (conditional=True): 206, or 416 if it is malformed or unsatisfiable.
        limit_stream_range(request.environ)
        return send_file(
            file_path,
            mimetype=mimetype,
            as_attachment=False,
            download_name=os.path.basename(file_path),
            conditional=True
        )
            
    except ValueError:
        return jsonify({'error': 'Invalid path'}), 403
    except HTTPException:
        # Responses raised by send_file itself, e.g. 416 Range Not Satisfiable
        raise
    except Exception as e:
        logger.error(f"Error streaming file {filepath}: {e}")
        return jsonify({'error': describe_error(e)}), 500

@app.route('/stream/wav/<path:filepath>')
def stream_wav_transcoded(filepath):
    """Stream WavPack files as WAV for browser playback"""
    try:
        file_path = validate_path(os.path.join(MUSIC_DIR, filepath))
        
        if not os.path.exists(file_path):
            return jsonify({'error': 'File not found'}), 404
            
        # Only transcode .wv files
        if not file_path.lower().endswith('.wv'):
            return jsonify({'error': 'Not a WavPack file'}), 400
            
        # Use wvunpack to convert to WAV and stream.
        # stderr is discarded: an unread pipe would stall wvunpack once it fills.
        process = subprocess.Popen(
            ['wvunpack', '-q', file_path, '-o', '-'],
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL
        )
        
        def generate():
            try:
                while True:
                    chunk = process.stdout.read(65536)
                    if not chunk:
                        break
                    yield chunk
            finally:
                # Runs when the stream ends and when the client disconnects:
                # stop wvunpack if it is still running and reap it
                process.stdout.close()
                if process.poll() is None:
                    process.kill()
                process.wait()
        
        # Stream the WAV output
        return Response(
            generate(),
            mimetype='audio/wav',
            headers={
                'Accept-Ranges': 'none',
                'Cache-Control': 'no-cache'
            }
        )
        
    except ValueError:
        return jsonify({'error': 'Invalid path'}), 403
    except Exception as e:
        logger.error(f"Error transcoding WavPack file {filepath}: {e}")
        return jsonify({'error': describe_error(e)}), 500

def list_audio_files(folder):
    """Full paths of the audio files the files pane would list for a folder"""
    try:
        return [
            os.path.join(folder, f)
            for f in os.listdir(folder)
            if f.lower().endswith(AUDIO_EXTENSIONS)
            and not is_hidden_name(f)
            and os.path.isfile(os.path.join(folder, f))
        ]
    except OSError:
        # Unreadable folder: no audio information
        return []

# Most folders a folder search reports; a query matching more is cut off
MAX_FOLDER_SEARCH_RESULTS = 500

def make_folder_item(name, item_path, item_rel_path):
    """Build the tree item of one folder"""
    # An unreadable folder is still listed, without audio information
    audio_files = list_audio_files(item_path)
    
    # Folder size - only immediate audio files, not recursive
    folder_size = 0
    for audio_file in audio_files:
        try:
            folder_size += os.path.getsize(audio_file)
        except OSError:
            pass
    
    try:
        created = os.path.getctime(item_path)
    except OSError:
        created = 0
    
    return {
        'name': name,
        'path': item_rel_path,
        'type': 'folder',
        'hasAudio': bool(audio_files),
        'created': created,
        'size': folder_size
    }

def build_tree_items(path, rel_path=''):
    """Build tree items for a directory"""
    items = []
    try:
        for item in sorted(os.listdir(path)):
            # Skip hidden folders unless configured to show them
            if is_hidden_name(item):
                continue
            
            item_path = os.path.join(path, item)
            item_rel_path = os.path.join(rel_path, item) if rel_path else item
            
            if os.path.isdir(item_path):
                # Skip links that lead out of the library: opening them would be refused
                if not is_within_music_dir(item_path):
                    continue
                
                items.append(make_folder_item(item, item_path, item_rel_path))
    except PermissionError:
        pass
    
    return items

def search_tree(query):
    """Find every folder in the library whose name contains the query.
    
    Returns (tree, match_count, truncated). tree maps a folder path ('' for the
    library root) to the tree items of those of its subfolders that match or
    that lead to a match; each item carries 'match'. The same folders are
    left out as in the folder tree: hidden ones (unless shown) and links that
    lead out of the library.
    """
    needle = query.lower()
    tree = {}
    state = {'matches': 0, 'truncated': False}
    visited = set()
    
    def walk(abs_dir, rel_dir):
        # A link back to a folder already seen would otherwise loop
        real_dir = os.path.realpath(abs_dir)
        if real_dir in visited:
            return False
        visited.add(real_dir)
        
        try:
            with os.scandir(abs_dir) as entries:
                subfolders = sorted(
                    (entry.name, entry.is_symlink())
                    for entry in entries
                    if not is_hidden_name(entry.name) and entry.is_dir()
                )
        except OSError:
            return False
        
        kept = []
        for name, is_link in subfolders:
            item_path = os.path.join(abs_dir, name)
            if is_link and not is_within_music_dir(item_path):
                continue
            item_rel_path = os.path.join(rel_dir, name) if rel_dir else name
            
            is_match = needle in name.lower()
            if is_match and state['matches'] >= MAX_FOLDER_SEARCH_RESULTS:
                state['truncated'] = True
                is_match = False
            if is_match:
                state['matches'] += 1
            
            leads_to_match = walk(item_path, item_rel_path)
            if is_match or leads_to_match:
                folder_item = make_folder_item(name, item_path, item_rel_path)
                folder_item['match'] = is_match
                kept.append(folder_item)
        
        if kept:
            tree[rel_dir] = kept
        return bool(kept)
    
    walk(MUSIC_DIR, '')
    return tree, state['matches'], state['truncated']

@app.route('/tree/')
@app.route('/tree/<path:subpath>')
def get_tree(subpath=''):
    """Get folder tree structure"""
    try:
        current_path = validate_path(os.path.join(MUSIC_DIR, subpath))
        
        if not os.path.exists(current_path):
            return jsonify({'error': 'Path not found'}), 404
        
        items = build_tree_items(current_path, subpath)
        result = {'items': items}
        if not subpath:
            # Audio files directly in the library root get their own entry in the folders pane
            result['rootHasAudio'] = bool(list_audio_files(current_path))
        return jsonify(result)
        
    except ValueError:
        return jsonify({'error': 'Invalid path'}), 403
    except Exception as e:
        logger.error(f"Error building tree: {e}")
        return jsonify({'error': describe_error(e)}), 500

@app.route('/tree-search')
def search_folders():
    """Search the whole library for folders whose name contains the query"""
    query = request.args.get('q', '').strip()
    if not query:
        return jsonify({'tree': {}, 'matchCount': 0, 'truncated': False})
    
    try:
        tree, match_count, truncated = search_tree(query)
        return jsonify({'tree': tree, 'matchCount': match_count, 'truncated': truncated})
    except Exception as e:
        logger.error(f"Error searching folders: {e}")
        return jsonify({'error': describe_error(e)}), 500

def audio_file_entry(file_path, folder='.'):
    """One row of a file list. folder is the file's folder relative to the listed one ('.' for the listed folder itself)."""
    # Get file stats for date and size
    try:
        file_stats = os.stat(file_path)
        file_date = int(file_stats.st_mtime)  # Modification time as Unix timestamp
        file_size = file_stats.st_size         # Size in bytes
    except OSError:
        # If we can't get stats, use defaults
        file_date = 0
        file_size = 0
    
    return {
        'name': os.path.basename(file_path),
        'path': os.path.relpath(file_path, MUSIC_DIR),
        'folder': folder,
        'date': file_date,
        'size': file_size
    }

def walk_audio_files(abs_folder, limit):
    """
    The audio files of a folder and of every folder beneath it, as (file path, folder
    relative to abs_folder) pairs: a folder's own files first, then its subfolders in
    name order. The same names are left out as in the folder tree and the file list:
    hidden ones (unless shown) and links that lead out of the library.
    
    Returns (pairs, truncated). At most `limit` files are returned; truncated says
    whether there were more.
    """
    found = []
    visited = set()
    
    def walk(abs_dir, rel_dir):
        """Returns False once the limit is passed"""
        # A link back to a folder already seen would otherwise loop
        real_dir = os.path.realpath(abs_dir)
        if real_dir in visited:
            return True
        visited.add(real_dir)
        
        try:
            for file_path in list_folder_audio_files(abs_dir):
                if len(found) >= limit:
                    return False
                found.append((file_path, rel_dir or '.'))
            
            with os.scandir(abs_dir) as entries:
                subfolders = sorted(
                    entry.name for entry in entries
                    if not is_hidden_name(entry.name) and entry.is_dir()
                )
        except OSError:
            # An unreadable folder is left out
            return True
        
        for name in subfolders:
            item_path = os.path.join(abs_dir, name)
            if not is_within_music_dir(item_path):
                continue
            if not walk(item_path, os.path.join(rel_dir, name) if rel_dir else name):
                return False
        return True
    
    complete = walk(abs_folder, '')
    return found, not complete

@app.route('/files/')
@app.route('/files/<path:folder_path>')
def get_files(folder_path=''):
    """
    Get audio files in the specified folder only ('' is the library root).
    With ?recursive=1 the files of every folder beneath it are listed too; each file's
    'folder' is then its folder relative to the specified one. A recursive list stops
    at MAX_RECURSIVE_FILES files and says so with 'truncated'.
    """
    try:
        current_path = validate_path(os.path.join(MUSIC_DIR, folder_path))
        
        if not os.path.exists(current_path):
            return jsonify({'error': 'Path not found'}), 404
        
        if request.args.get('recursive', '').lower() in ('1', 'true', 'yes'):
            found, truncated = walk_audio_files(current_path, MAX_RECURSIVE_FILES)
            return jsonify({
                'files': [audio_file_entry(file_path, folder) for file_path, folder in found],
                'recursive': True,
                'truncated': truncated
            })
        
        # Files in the directory itself (not subdirectories), without hidden names
        # and links that lead out of the library: opening those would be refused
        files = [audio_file_entry(file_path) for file_path in list_folder_audio_files(current_path)]
        
        return jsonify({'files': files})
        
    except ValueError:
        return jsonify({'error': 'Invalid path'}), 403
    except Exception as e:
        logger.error(f"Error getting files: {e}")
        return jsonify({'error': describe_error(e)}), 500

@app.route('/rename', methods=['POST'])
def rename_file():
    """Rename a file"""
    try:
        data = request.json
        old_path = validate_path(os.path.join(MUSIC_DIR, data['oldPath']))
        new_name = data['newName']
        
        if not os.path.exists(old_path):
            return jsonify({'error': 'File not found'}), 404
        
        # Validate new name
        if not new_name or '/' in new_name or '\\' in new_name:
            return jsonify({'error': 'Invalid filename'}), 400
        
        # Ensure proper extension
        old_ext = os.path.splitext(old_path)[1].lower()
        if not os.path.splitext(new_name)[1].lower():
            new_name += old_ext
        
        # Build new path
        new_path = os.path.join(os.path.dirname(old_path), new_name)
        
        # Check if target exists
        if os.path.exists(new_path) and new_path != old_path:
            return jsonify({'error': 'File already exists'}), 400
        
        # Rename file
        os.rename(old_path, new_path)
        fix_file_ownership(new_path)
        
        # Update all history references to use the new filename
        history.update_file_references(old_path, new_path)
        
        # Return new relative path
        new_rel_path = os.path.relpath(new_path, MUSIC_DIR)
        return jsonify({'status': 'success', 'newPath': new_rel_path})
        
    except ValueError:
        return jsonify({'error': 'Invalid path'}), 403
    except Exception as e:
        logger.error(f"Error renaming file: {e}")
        return jsonify({'error': describe_error(e)}), 500

@app.route('/rename-folder', methods=['POST'])
def rename_folder():
    """Rename a folder and update all associated paths"""
    try:
        data = request.json
        old_path = validate_path(os.path.join(MUSIC_DIR, data['oldPath']))
        new_name = data['newName']
        
        if not os.path.exists(old_path):
            return jsonify({'error': 'Folder not found'}), 404
        
        if not os.path.isdir(old_path):
            return jsonify({'error': 'Path is not a folder'}), 400

        if os.path.samefile(old_path, MUSIC_DIR):
            return jsonify({'error': 'The library root cannot be renamed'}), 400

        # Validate new name
        if not new_name or '/' in new_name or '\\' in new_name:
            return jsonify({'error': 'Invalid folder name'}), 400
        
        # Additional validation for special characters
        invalid_chars = '<>:"|?*'
        if any(char in new_name for char in invalid_chars):
            return jsonify({'error': 'Folder name contains invalid characters'}), 400
        
        # Check length
        if len(new_name) > 255:
            return jsonify({'error': 'Folder name too long'}), 400
        
        # Check reserved names (Windows compatibility)
        reserved_names = ['CON', 'PRN', 'AUX', 'NUL'] + \
                        [f'COM{i}' for i in range(1, 10)] + \
                        [f'LPT{i}' for i in range(1, 10)]
        if new_name.upper() in reserved_names:
            return jsonify({'error': 'Reserved folder name'}), 400
        
        # Build new path
        parent_dir = os.path.dirname(old_path)
        new_path = os.path.join(parent_dir, new_name)
        
        # Check if target exists
        if os.path.exists(new_path) and new_path != old_path:
            return jsonify({'error': 'Folder already exists'}), 400
        
        # Get all files in the folder recursively before rename
        old_files = []
        for root, dirs, files in os.walk(old_path):
            for file in files:
                if file.lower().endswith(AUDIO_EXTENSIONS):
                    old_files.append(os.path.join(root, file))
        
        # Rename folder
        os.rename(old_path, new_path)
        fix_file_ownership(new_path)
        
        # Update history references for all files in the renamed folder
        for old_file_path in old_files:
            # Calculate new file path
            rel_path = os.path.relpath(old_file_path, old_path)
            new_file_path = os.path.join(new_path, rel_path)
            history.update_file_references(old_file_path, new_file_path)
        
        # Return new relative path with consistent response format
        new_rel_path = os.path.relpath(new_path, MUSIC_DIR)
        return jsonify({'status': 'success', 'newPath': new_rel_path})
        
    except ValueError:
        return jsonify({'error': 'Invalid path'}), 403
    except OSError as e:
        if e.errno == 13:  # Permission denied
            return jsonify({'error': 'Permission denied'}), 403
        elif e.errno == 28:  # No space left
            return jsonify({'error': 'Insufficient space'}), 507
        else:
            return jsonify({'error': f'System error: {describe_error(e)}'}), 500
    except Exception as e:
        logger.error(f"Error renaming folder: {e}")
        return jsonify({'error': 'Internal server error'}), 500

@app.route('/metadata/<path:filename>')
def get_metadata(filename):
    """Get metadata for a file"""
    try:
        filepath = validate_path(os.path.join(MUSIC_DIR, filename))
        
        # Get standard fields (for compatibility)
        standard_fields = read_metadata(filepath)
        
        # Get only existing standard fields
        existing_standard_fields = mutagen_handler.read_existing_metadata(filepath)
        
        # Discover all fields
        all_fields = mutagen_handler.discover_all_metadata(filepath)
        
        # Get album art
        art = extract_album_art(filepath)
        
        # Get format limitations
        base_format = standard_fields.get('base_format', '')
        format_limitations = get_format_limitations(base_format)
        
        # Merge standard fields with discovered fields
        # Standard fields take precedence for display
        response_data = {
            'status': 'success',
            'filename': os.path.basename(filepath),
            'file_path': filename,
            'standard_fields': standard_fields,  # Existing 9 fields (with empty values for compatibility)
            'existing_standard_fields': existing_standard_fields,  # Only fields that actually exist
            'all_fields': all_fields,            # All discovered fields
            'formatLimitations': format_limitations
        }
        
        # For backward compatibility, also include standard fields at root level
        response_data.update(standard_fields)
        
        # The album art is sent once: base64 of an image is large, and the page reads it here
        response_data['hasArt'] = bool(art)
        response_data['art'] = art
        g.carries_picture = bool(art)
        
        return jsonify(response_data)
        
    except FileNotFoundError:
        return jsonify({'error': 'File not found'}), 404
    except ValueError:
        return jsonify({'error': 'Invalid path'}), 403
    except Exception as e:
        logger.error(f"Error reading metadata for {filename}: {e}")
        return jsonify({'error': describe_error(e)}), 500

# A field's value is a list of strings on the server (a tag can hold several values).
# The page shows and sends one text per field, the values joined with "; ".

def stored_values(values):
    """A field's stored values as a list; the one-space placeholder of an empty field is no value."""
    values = list(values or [])
    return [] if values in ([' '], ['']) else values

def typed_values(field, text, old_values=None):
    """
    The list of values to store for text typed into a field. The text is split on ";"
    for the name-like fields. A field of another name that already holds several values
    is divided only where those values were divided (a ";" typed into it is punctuation).
    For every other field the text is one value.
    """
    if text == ' ':
        text = ''
    if is_multi_value_field(field):
        return split_values(text)
    if is_multi_value_field(field, old_values):
        return split_at_boundaries(text, old_values)
    return [text] if text else []

def fields_as_stored(filepath, fields):
    """
    What the file now holds for the given fields, in the form the page is given when it
    opens the file: {field: {'value': joined text, 'values': list}}. Sent back after a
    save, because what is stored can differ from what was typed ('a;b ;' is 'a; b').
    """
    if not fields:
        return {}
    standard = read_metadata(filepath)
    standard_lists = standard.get('values') or {}
    discovered = mutagen_handler.discover_all_metadata(filepath)
    stored = {}
    for field in fields:
        if field in standard_lists:
            values = stored_values(standard_lists[field])
            text = standard.get(field, '')
        else:
            info = discovered.get(field) or {}
            values = stored_values(info.get('values'))
            text = info.get('value', '')
        stored[field] = {'value': '' if text == ' ' else text, 'values': values}
    return stored

def first_values(metadata):
    """Standard fields for the suggestion engine: of a field with several values, the first."""
    lists = metadata.pop('values', None) or {}
    for field, values in lists.items():
        if len(values) > 1:
            metadata[field] = values[0]
    return metadata

class InvalidValue(Exception):
    """A request carries a value that is neither text nor a list of texts."""

def requested_value(field, value):
    """A value from a request body as text, or as a list of texts; anything else is refused."""
    if value is None:
        return ''
    if isinstance(value, str):
        return value
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        return str(value)
    if isinstance(value, list) and all(isinstance(item, str) for item in value):
        return value
    raise InvalidValue(f"The value of {field} must be text")

@app.route('/metadata/<path:filename>', methods=['POST'])
def set_metadata(filename):
    """Set metadata for a file"""
    try:
        filepath = validate_path(os.path.join(MUSIC_DIR, filename))
        
        if not os.path.exists(filepath):
            return jsonify({'error': 'File not found'}), 404
        
        data = request.json
        if not isinstance(data, dict):
            return jsonify({'error': 'Invalid request'}), 400
        
        # Get current metadata before changes using the correct method for OGG/OPUS
        current_metadata = read_metadata(filepath)
        # The stored values of the standard fields, as lists
        standard_values = current_metadata.pop('values', None) or {}
        
        # Separate metadata from special operations
        metadata_tags = {k: v for k, v in data.items() if k not in ['art', 'removeArt']}
        
        # Process album art changes
        has_art_change, art_data, remove_art = process_album_art_change(filepath, data, current_metadata)
        
        # The values the client was shown for the extended fields (same source as get_metadata)
        shown_fields = mutagen_handler.discover_all_metadata(filepath)
        
        # Collect individual metadata field changes (recorded once the write has succeeded).
        # Only fields whose text differs from the one shown are written: the page sends every
        # field, and a field may hold more than is shown (a track total), or the same values
        # in a form that typed text cannot give back (one value with a semicolon in it).
        pending_actions = []
        changed_tags = {}
        for field, new_value in metadata_tags.items():
            new_value = requested_value(field, new_value)
            if field in standard_values:
                old_values = standard_values[field]
                old_text = current_metadata.get(field, '')
            else:
                shown = shown_fields.get(field) or {}
                old_values = stored_values(shown.get('values'))
                old_text = shown.get('value', '')
            
            if isinstance(new_value, list):
                # Values given as a list are taken as they are
                new_values = stored_values(new_value)
            else:
                # Normalize for comparison (space = empty)
                normalized_old = '' if old_text == ' ' else old_text
                normalized_new = '' if new_value == ' ' else new_value
                if normalized_old == normalized_new:
                    continue
                new_values = typed_values(field, normalized_new, old_values)
            
            if new_values == old_values:
                continue
            
            changed_tags[field] = new_values
            # Determine action type
            action_type = 'clear_field' if not new_values and old_values else 'metadata_change'
            pending_actions.append(create_metadata_action(filepath, field, old_values, new_values, action_type))
        
        # Apply the changes
        if has_art_change:
            # This will apply both metadata and album art, and track art history
            save_album_art_to_file(filepath, art_data, remove_art, changed_tags, track_history=True)
        elif changed_tags:
            # Just apply metadata changes without album art
            apply_metadata_to_file(filepath, changed_tags)
        
        # The write succeeded: record the field changes
        for action in pending_actions:
            history.add_action(action)
        
        # What the changed fields now hold, for the page to show
        try:
            fields = fields_as_stored(filepath, changed_tags)
        except Exception as e:
            logger.warning(f"Could not read back {filepath} after saving: {e}")
            fields = {}
        
        return jsonify({'status': 'success', 'fields': fields})
        
    except InvalidValue as e:
        return jsonify({'error': str(e)}), 400
    except ValueError:
        return jsonify({'error': 'Invalid path'}), 403
    except Exception as e:
        logger.error(f"Error setting metadata: {str(e)}")
        return jsonify({'error': describe_error(e)}), 500


@app.route('/metadata/<path:filename>/<field_id>', methods=['DELETE'])
def delete_metadata_field(filename, field_id):
    """Delete a metadata field from a file"""
    try:
        
        # Restore forward slashes that were replaced in the frontend
        field_id = field_id.replace('__', '/')
        
        file_path = validate_path(os.path.join(MUSIC_DIR, filename))
        
        if not os.path.exists(file_path):
            return jsonify({'error': 'File not found'}), 404
        
        
        # Get current metadata for history
        current_metadata = mutagen_handler.read_metadata(file_path)
        
        all_fields = mutagen_handler.get_all_fields(file_path)
        
        # Define standard fields that are always valid for deletion
        standard_fields = ['title', 'artist', 'album', 'albumartist', 'date', 'genre', 'composer', 'track', 'disc']
        is_standard = field_id.lower() in standard_fields
        
        # Check if field exists (skip check for standard fields as they're excluded from all_fields)
        if field_id.lower() not in standard_fields and field_id not in all_fields:
            return jsonify({'error': 'Field not found'}), 404
        
        
        # Store the previous values (a list) for history
        if field_id in all_fields:
            previous_value = stored_values(all_fields[field_id].get('values'))
        else:
            # For standard fields, get the values from current_metadata
            previous_value = (current_metadata.get('values') or {}).get(field_id.lower(), [])
        
        # Delete the field (raises if the file cannot be written)
        deleted = mutagen_handler.delete_field(file_path, field_id)
        
        if not deleted:
            # The file does not contain this field: nothing was changed
            return jsonify({
                'status': 'error',
                'error': 'Field not found'
            }), 404
        
        # Record in history
        action = create_delete_field_action(file_path, field_id, previous_value)
        history.add_action(action)
        
        return jsonify({
            'status': 'success',
            'message': 'Field deleted successfully'
        })
            
    except ValueError:
        return jsonify({'error': 'Invalid path'}), 403
    except Exception as e:
        logger.error(f"Error deleting metadata field: {e}")
        return jsonify({'error': describe_error(e)}), 500

@app.route('/metadata/create-field', methods=['POST'])
def create_custom_field():
    """
    Create a custom metadata field in one file, with history tracking.
    Folder-wide creation goes through /apply-field-to-folder.
    """
    data = request.json
    
    filepath = data.get('filepath')
    field_name = data.get('field_name')
    field_value = data.get('field_value', '')
    if field_value is None:
        field_value = ''
    
    # Validate inputs
    if not isinstance(field_value, str) or not isinstance(field_name, (str, type(None))) or not isinstance(filepath, (str, type(None))):
        return jsonify({'status': 'error', 'message': 'Field name and value must be text'}), 400
    
    if not field_name or not filepath:
        logger.error(f"[create_custom_field] Missing required fields - field_name: {field_name}, filepath: {filepath}")
        return jsonify({'status': 'error', 'message': 'Missing required fields'}), 400
    
    # Validate field name length
    if len(field_name) > 50:
        return jsonify({'status': 'error', 'message': 'Field name must be 50 characters or less'}), 400
    
    # Check for null bytes
    if '\x00' in field_name:
        return jsonify({'status': 'error', 'message': 'Field name contains invalid characters'}), 400
    
    # Sanitize field name (alphanumeric, underscore, and spaces)
    if not re.match(r'^[A-Za-z0-9_ ]+$', field_name):
        return jsonify({'status': 'error', 'message': 'Invalid field name. Only alphanumeric characters, underscores, and spaces are allowed.'}), 400
    
    try:
        # Single file processing
        full_path = validate_path(os.path.join(MUSIC_DIR, filepath))
        
        # Check if field already exists
        existing_metadata = mutagen_handler.read_existing_metadata(full_path)
        # The stored values of the standard fields, as lists (not a field: taken out of the look-ups by name)
        existing_values = existing_metadata.pop('values', None) or {}
        all_discovered = mutagen_handler.discover_all_metadata(full_path)
        
        field_exists = (field_name in existing_metadata or 
                      field_name.upper() in existing_metadata or
                      field_name in all_discovered or
                      field_name.upper() in all_discovered)
        
        # The values the field holds now (empty list if it does not exist)
        old_values = []
        for name in (field_name, field_name.upper()):
            if name in existing_values:
                old_values = existing_values[name]
                break
            if name in all_discovered:
                old_values = stored_values(all_discovered[name].get('values'))
                break
        
        # Typed text to values: "a; b" is two values for a name-like field
        new_values = typed_values(field_name, field_value, old_values)
        
        # An empty field is kept with the one-space placeholder, in every format
        value_to_write = new_values or [' ']
        
        # Write the field (raises with the reason if the file cannot be written)
        mutagen_handler.write_custom_field(full_path, field_name, value_to_write)
        
        # Determine the correct field identifier for history
        history_field_name = field_name
        from core.file_utils import get_file_format
        _, _, base_format = get_file_format(full_path)
        if base_format in ['mp3', 'wav']:
            frame_id = mutagen_handler.normalize_field_name(field_name)
            if frame_id:
                history_field_name = frame_id
        
        if field_exists:
            # Track as update
            action = create_metadata_action(full_path, history_field_name, old_values, value_to_write, 'metadata_change')
            history.add_action(action)
            
            return jsonify({
                'status': 'success',
                'message': f"Field '{field_name}' updated successfully"
            })
        else:
            # Track as creation
            action = create_field_creation_action(full_path, history_field_name, value_to_write)
            history.add_action(action)
            
            return jsonify({
                'status': 'success',
                'message': f"Field '{field_name}' created successfully"
            })
            
    except ValueError:
        return jsonify({'error': 'Invalid path'}), 403
    except Exception as e:
        logger.error(f"Error creating custom field: {e}")
        return jsonify({'error': describe_error(e)}), 500

@app.route('/image-from-url', methods=['POST'])
def image_from_url():
    """
    Fetch an image from a web address and return it as a data URL.
    Nothing is written: the page keeps the image as pending album art until it is applied.
    """
    data = request.get_json(silent=True)
    url = data.get('url') if isinstance(data, dict) else None
    
    if not isinstance(url, str) or not url.strip():
        return jsonify({'status': 'error', 'error': 'No image address given'}), 400
    
    try:
        image_data = fetch_image_as_data_url(url)
        g.carries_picture = True
        return jsonify({'status': 'success', 'image_data': image_data})
    except ImageFetchError as e:
        return jsonify({'status': 'error', 'error': str(e)}), 400
    except Exception as e:
        logger.error(f"Error fetching image from address: {e}")
        return jsonify({'status': 'error', 'error': 'The image could not be fetched'}), 500

# ------------------------------------------------------------------
# Operations over several files: all files of a folder, or a selection.
# A folder route and its selection route share one function each; they
# differ only in where the list of files comes from.
# ------------------------------------------------------------------

class RequestRefused(Exception):
    """A request that cannot be carried out as a whole; answered with the message and the status."""
    def __init__(self, message, status=400):
        super().__init__(message)
        self.status = status

def selected_files(data):
    """
    The files named by the 'paths' of a request body.
    
    Returns (files, errors): the absolute paths of the files, in the order given and
    without repeats, and a "name: reason" line for each path whose file is no longer
    there. Those files are left out and count as failures of the operation.
    
    Raises RequestRefused for a body without paths, for more than MAX_SELECTED_FILES
    paths, and for a path that is not an audio file; ValueError for a path outside the
    library. Nothing is read or written in those cases.
    """
    paths = data.get('paths') if isinstance(data, dict) else None
    if not isinstance(paths, list) or not paths:
        raise RequestRefused('No files selected')
    if len(paths) > MAX_SELECTED_FILES:
        raise RequestRefused(f'At most {MAX_SELECTED_FILES:,} files can be selected at once ({len(paths):,} were sent)')
    if not all(isinstance(path, str) and path for path in paths):
        raise RequestRefused('A file path must be text')
    
    files = []
    errors = []
    seen = set()
    for path in paths:
        file_path = validate_path(os.path.join(MUSIC_DIR, path))
        if file_path in seen:
            continue
        seen.add(file_path)
        
        filename = os.path.basename(file_path)
        if not filename.lower().endswith(AUDIO_EXTENSIONS) or os.path.isdir(file_path):
            raise RequestRefused(f'Not an audio file: {filename}')
        if not os.path.isfile(file_path):
            errors.append(f"{filename}: File not found")
        else:
            files.append(file_path)
    
    if not files:
        raise RequestRefused('None of the selected files was found', 404)
    return files, errors

def apply_field_to_files(files, field, value, folder_path=None, errors=None):
    """
    Write one field to every file of a list, with history.
    
    Args:
        files: absolute paths, already validated
        field: the field's name as requested; its name in each file is found per file
            (a custom field is TXXX:MOOD in one tag family and MOOD in another)
        value: the text typed for the field. The values to store are decided per
            file: an unlisted field is split on ";" only in the files where it
            already holds several values
        folder_path: the folder the files were listed from, for the history entry;
            None for a selection of files
        errors: per-file reasons found before this call (see selected_files)
    
    Returns:
        tuple: (payload, status_code) for the JSON response
    """
    # Collect current values and categorize files
    plans = {}   # file path -> (name of the field in the file, exists, old values, new values)
    for file_path in files:
        try:
            key, exists, old_values = resolve_field(field, mutagen_handler.read_all(file_path))
            plans[file_path] = (key, exists, old_values, typed_values(field, value, old_values))
        except Exception as e:
            logger.warning(f"Error pre-scanning {os.path.basename(file_path)}: {str(e)}")
    
    def apply_field(file_path):
        if file_path in plans:
            key, _, _, new_values = plans[file_path]
        else:
            # A file the pre-scan could not read gets the values the field's name alone gives
            key, new_values = field, typed_values(field, value)
        apply_metadata_to_file(file_path, {key: new_values})
    
    payload, status_code, succeeded = process_files(files, apply_field, f"updated with {field}", errors)
    
    # Record history for the files that were actually written
    written = [file_path for file_path in succeeded if file_path in plans]
    file_changes = [(file_path, plans[file_path][2], plans[file_path][3]) for file_path in written if plans[file_path][1]]
    files_to_create = [file_path for file_path in written if not plans[file_path][1]]
    file_fields = {file_path: plans[file_path][0] for file_path in written}
    
    if file_changes:
        # Add batch metadata action for updates
        action = create_batch_metadata_action(
            folder_path, field, value, file_changes,
            file_fields={file_path: file_fields[file_path] for file_path, _, _ in file_changes})
        history.add_action(action)
    
    if files_to_create:
        # Add batch field creation action for new fields
        create_values = {file_path: plans[file_path][3] for file_path in files_to_create}
        batch_action = create_batch_field_creation_action(
            files_to_create, field, create_values,
            file_fields={file_path: file_fields[file_path] for file_path in files_to_create},
            selection=folder_path is None)
        history.add_action(batch_action)
    
    return payload, status_code

def delete_field_from_files(files, field_id, folder_path=None, errors=None):
    """
    Delete one field from every file of a list that contains it, with history.
    Arguments and return value as for apply_field_to_files().
    """
    # Collect the field's name and current values in each file, for the deletion and for history
    found = {}   # file path -> (name of the field in the file, old values)
    for file_path in files:
        try:
            key, exists, old_values = resolve_field(field_id, mutagen_handler.read_all(file_path))
            if exists:
                found[file_path] = (key, old_values)
        except Exception as e:
            logger.warning(f"Error pre-scanning {os.path.basename(file_path)}: {str(e)}")
    
    # Process deletions. delete_field returns False for a file that does not
    # contain the field (counted as skipped) and raises if the file cannot be written.
    def delete_field_from_file(file_path):
        key = found[file_path][0] if file_path in found else field_id
        return mutagen_handler.delete_field(file_path, key)
    
    payload, status_code, succeeded = process_files(files, delete_field_from_file, f"deleted field {field_id}", errors)
    
    # Record history for the files the field was actually deleted from
    file_changes = [(file_path, found[file_path][1] if file_path in found else []) for file_path in succeeded]
    if file_changes:
        action = create_batch_delete_field_action(
            folder_path, field_id, file_changes,
            file_fields={file_path: found[file_path][0] for file_path in succeeded if file_path in found})
        history.add_action(action)
    
    return payload, status_code

def size_text(size):
    """A number of bytes for a message: '850 MB', '6.4 GB'."""
    for unit, factor in (('GB', 1024 ** 3), ('MB', 1024 ** 2), ('KB', 1024)):
        if size >= factor:
            return f"{round(size / factor, 1):g} {unit}"
    return f"{size} B"

def art_bytes(files):
    """Total size of the files of a list whose format can hold album art: what an album art write has to read and write."""
    total = 0
    for file_path in files:
        _, _, base_format = get_file_format(file_path)
        if base_format in FORMAT_METADATA_CONFIG.get('no_embedded_art', []):
            continue
        try:
            total += os.path.getsize(file_path)
        except OSError:
            pass
    return total

def apply_art_to_files(files, art_data, folder_path=None, errors=None):
    """
    Write album art to every file of a list, or remove it (art_data None), with history.
    A file whose format cannot hold album art (WAV, WavPack) is skipped, and so is a
    file without album art when it is to be removed. Other arguments and the return
    value as for apply_field_to_files(). Raises RequestRefused when the files that
    can hold album art are more than MAX_ART_BYTES in all.
    """
    # Album art rewrites nearly the whole of every file: refused as a whole, before
    # anything is read or written, when the files are more than one request can do
    total = art_bytes(files)
    if total > MAX_ART_BYTES:
        raise RequestRefused(
            f'Album art can be changed for at most {size_text(MAX_ART_BYTES)} of files at once; '
            f'these files are {size_text(total)}. Choose fewer files.')
    
    # Collect the current album art of each file for history
    file_changes = prepare_batch_album_art_change(folder_path, art_data, files)
    current_art = dict(file_changes)
    
    def apply_art(file_path):
        _, _, base_format = get_file_format(file_path)
        if base_format in FORMAT_METADATA_CONFIG.get('no_embedded_art', []):
            return False
        if art_data:
            apply_metadata_to_file(file_path, {}, art_data)
        else:
            if not current_art.get(file_path):
                return False
            apply_metadata_to_file(file_path, {}, remove_art=True)
    
    process_name = "updated with album art" if art_data else "cleared of album art"
    payload, status_code, succeeded = process_files(files, apply_art, process_name, errors)
    
    # Record history for the files that were actually written
    succeeded = set(succeeded)
    file_changes = [change for change in file_changes if change[0] in succeeded]
    if file_changes:
        record_batch_album_art_history(folder_path, art_data, file_changes)
    
    return payload, status_code

def answer_for_files(operation, what):
    """
    Run an operation over several files and answer with its result. The refusals the
    folder and selection routes share are answered here.
    """
    try:
        payload, status_code = operation()
        return jsonify(payload), status_code
    except RequestRefused as e:
        return jsonify({'status': 'error', 'error': str(e)}), e.status
    except ValueError:
        return jsonify({'error': 'Invalid path'}), 403
    except Exception as e:
        logger.error(f"Error {what}: {e}")
        return jsonify({'error': describe_error(e)}), 500

def requested_field_and_text(data):
    """The field name and the typed text of an apply request. Raises RequestRefused if either is missing or not text."""
    field = data.get('field')
    value = data.get('value', '')
    if value is None:
        value = ''
    if not field or not isinstance(field, str):
        raise RequestRefused('No field specified')
    if not isinstance(value, str):
        raise RequestRefused(f'The value of {field} must be text')
    return field, value.strip()

def requested_art(data, allow_removal):
    """The album art of an apply request; None when its removal is asked for. Raises RequestRefused otherwise."""
    art_data = data.get('art')
    if art_data:
        if not isinstance(art_data, str):
            raise RequestRefused('Album art must be given as text')
        return art_data
    if allow_removal and data.get('removeArt') is True:
        return None
    raise RequestRefused('No album art provided')

def request_body():
    """The JSON object of a request; an empty one if the body is something else."""
    data = request.get_json(silent=True)
    return data if isinstance(data, dict) else {}

@app.route('/apply-art-to-folder', methods=['POST'])
def apply_art_to_folder():
    """Apply album art to all audio files in a folder"""
    data = request_body()
    folder_path = data.get('folderPath', '')
    
    def operation():
        art_data = requested_art(data, allow_removal=False)
        files, refusal = find_folder_files(folder_path)
        return refusal or apply_art_to_files(files, art_data, folder_path)
    
    return answer_for_files(operation, "applying album art to folder")

@app.route('/apply-art-to-files', methods=['POST'])
def apply_art_to_selection():
    """Apply album art to a selection of files ({paths, art}), or remove it from them ({paths, removeArt: true})"""
    data = request_body()
    
    def operation():
        art_data = requested_art(data, allow_removal=True)
        files, errors = selected_files(data)
        return apply_art_to_files(files, art_data, errors=errors)
    
    return answer_for_files(operation, "applying album art to files")

@app.route('/apply-field-to-folder', methods=['POST'])
def apply_field_to_folder():
    """Apply a specific metadata field to all audio files in a folder"""
    data = request_body()
    folder_path = data.get('folderPath', '')
    
    def operation():
        field, value = requested_field_and_text(data)
        files, refusal = find_folder_files(folder_path)
        return refusal or apply_field_to_files(files, field, value, folder_path)
    
    return answer_for_files(operation, "applying field to folder")

@app.route('/apply-field-to-files', methods=['POST'])
def apply_field_to_selection():
    """Apply a specific metadata field to a selection of files ({paths, field, value})"""
    data = request_body()
    
    def operation():
        field, value = requested_field_and_text(data)
        files, errors = selected_files(data)
        return apply_field_to_files(files, field, value, errors=errors)
    
    return answer_for_files(operation, "applying field to files")

@app.route('/delete-field-from-folder', methods=['POST'])
def delete_field_from_folder():
    """Delete a metadata field from all audio files in a folder"""
    data = request_body()
    folder_path = data.get('folderPath', '')
    field_id = data.get('fieldId')
    
    def operation():
        if not field_id or not isinstance(field_id, str):
            raise RequestRefused('No field specified')
        files, refusal = find_folder_files(folder_path)
        return refusal or delete_field_from_files(files, field_id, folder_path)
    
    return answer_for_files(operation, "in batch field deletion")

@app.route('/delete-field-from-files', methods=['POST'])
def delete_field_from_selection():
    """Delete a metadata field from a selection of files ({paths, fieldId})"""
    data = request_body()
    field_id = data.get('fieldId')
    
    def operation():
        if not field_id or not isinstance(field_id, str):
            raise RequestRefused('No field specified')
        files, errors = selected_files(data)
        return delete_field_from_files(files, field_id, errors=errors)
    
    return answer_for_files(operation, "in field deletion from files")

@app.route('/metadata/summary', methods=['POST'])
def metadata_summary():
    """
    What a selection of files ({paths}) has in common, for showing several files in
    the metadata pane. Each file is opened once; nothing is written.
    
    Per field: how many of the files contain it ('count'), whether they all contain it
    with the same values ('same'), and those values ('value' joined, 'values' as a list)
    when they are the same. "The same" means identical lists of values; a file without
    the field differs from a file with it.
    
    Fields other than the nine standard ones are matched across tag families by their
    plain name (TXXX:MOOD, MOOD and WM/MOOD are one field, 'field_id' MOOD). A field
    that belongs to one tag family alone (an ID3 frame such as TPUB) is 'native' and
    is 'editable' only if every file of the selection is of that family.
    """
    def operation():
        files, errors = selected_files(request_body())
        
        files_read = 0
        formats = set()
        families = set()
        standard = {field: {'count': 0, 'values': None, 'same': True} for field in STANDARD_FIELDS}
        groups = {}   # identity of a field -> its summary so far (first seen first)
        art_count = 0
        art_supported = 0
        art_hashes = set()
        art_image = None
        art_size = 0
        
        for file_path in files:
            try:
                info = mutagen_handler.read_all(file_path, with_art=True)
            except Exception as e:
                errors.append(f"{os.path.basename(file_path)}: {describe_error(e)}")
                continue
            files_read += 1
            _, _, base_format = get_file_format(file_path)
            formats.add(base_format)
            family = TAG_FAMILIES.get(info['format'], info['format'])
            families.add(family)
            
            for field in STANDARD_FIELDS:
                if field in info['standard']:
                    entry = standard[field]
                    values = list(info['standard'][field])
                    entry['count'] += 1
                    if entry['values'] is None:
                        entry['values'] = values
                    elif entry['values'] != values:
                        entry['same'] = False
            
            for key, field_info in info['fields'].items():
                name = custom_name(key, family)
                identity = ('custom', name.lower()) if name is not None else ('native', family, key)
                values = stored_values(field_info.get('values'))
                shown = (field_info.get('value', ''), values)
                entry = groups.get(identity)
                if entry is None:
                    groups[identity] = {
                        'field_id': name if name is not None else key,
                        'display_name': field_info.get('display_name', key),
                        'count': 1,
                        'shown': shown,
                        'same': True,
                        'editable': bool(field_info.get('is_editable', True)),
                        'field_type': field_info.get('field_type', 'text'),
                        'native': name is None,
                        'family': family if name is None else None
                    }
                else:
                    entry['count'] += 1
                    if entry['shown'] != shown:
                        entry['same'] = False
                    if not field_info.get('is_editable', True):
                        entry['editable'] = False
            
            if base_format not in FORMAT_METADATA_CONFIG.get('no_embedded_art', []):
                art_supported += 1
                art_size += art_bytes([file_path])
            if info.get('art'):
                art_count += 1
                art_hashes.add(hashlib.sha1(info['art'].encode()).hexdigest())
                if art_image is None:
                    art_image = info['art']
        
        if not files_read:
            return {'status': 'error', 'error': 'None of the selected files could be read', 'errors': errors}, 500
        
        standard_fields = {}
        for field, entry in standard.items():
            same = entry['count'] == files_read and entry['same']
            values = stored_values(entry['values']) if same else []
            standard_fields[field] = {
                'count': entry['count'],
                'same': same,
                'value': join_values(values),
                'values': values
            }
        
        fields = []
        for entry in groups.values():
            same = entry['count'] == files_read and entry['same']
            text, values = entry.pop('shown')
            entry['same'] = same
            entry['value'] = ('' if text == ' ' else text) if same else ''
            entry['values'] = values if same else []
            # A field of one tag family alone cannot be written to files of another
            if entry['native'] and len(families) > 1:
                entry['editable'] = False
            fields.append(entry)
        
        if art_count == 0:
            art_state = 'none'
        elif art_count == files_read and len(art_hashes) == 1:
            art_state = 'same'
        else:
            art_state = 'mixed'
        
        payload = {
            'status': 'partial' if errors else 'success',
            'fileCount': files_read + len(errors),
            'filesRead': files_read,
            'formats': sorted(formats),
            'families': sorted(families),
            'standard_fields': standard_fields,
            'fields': fields,
            'art': {
                'state': art_state,
                'image': art_image if art_state == 'same' else None,
                'count': art_count,
                'supported': art_supported,
                'bytes': art_size
            }
        }
        if errors:
            payload['errors'] = errors
        g.carries_picture = bool(payload['art']['image'])
        return payload, 200
    
    return answer_for_files(operation, "summarising files")

# =================
# HISTORY ENDPOINTS
# =================

@app.route('/history')
def get_history():
    """Get all editing history"""
    return jsonify({'actions': history.get_all_actions()})

@app.route('/history/<action_id>')
def get_history_action(action_id):
    """Get details for a specific action"""
    action = history.get_action(action_id)
    if not action:
        return jsonify({'error': 'Action not found'}), 404
    
    return jsonify(action.get_details())

@app.route('/history/<action_id>/undo', methods=['POST'])
def undo_action(action_id):
    """Undo a specific action"""
    action = history.get_action(action_id)
    if not action:
        return jsonify({'error': 'Action not found'}), 404
    
    if action.is_undone:
        return jsonify({'error': 'Action is already undone'}), 400
    
    try:
        errors = []
        files_updated = 0
        
        if action.action_type in [ActionType.METADATA_CHANGE, ActionType.CLEAR_FIELD]:
            # Undo single metadata change or field clear
            filepath = action.files[0]
            field = action.field
            old_value = action.old_values[filepath]
            
            try:
                apply_metadata_to_file(filepath, {field: old_value})
                files_updated += 1
            except Exception as e:
                errors.append(f"{os.path.basename(filepath)}: {describe_error(e)}")
        
        elif action.action_type == ActionType.BATCH_METADATA:
            # Undo batch metadata changes
            for filepath in action.files:
                try:
                    old_value = action.old_values.get(filepath, '')
                    apply_metadata_to_file(filepath, {action.field_for(filepath): old_value})
                    files_updated += 1
                except Exception as e:
                    errors.append(f"{os.path.basename(filepath)}: {describe_error(e)}")

        elif action.action_type in [ActionType.ALBUM_ART_CHANGE, ActionType.ALBUM_ART_DELETE]:
            # Undo album art change
            filepath = action.files[0]
            old_art_path = action.old_values[filepath]
            
            try:
                if old_art_path:
                    old_art = history.load_album_art(old_art_path)
                    if old_art:
                        apply_metadata_to_file(filepath, {}, old_art)
                    else:
                        apply_metadata_to_file(filepath, {}, remove_art=True)
                else:
                    apply_metadata_to_file(filepath, {}, remove_art=True)
                files_updated += 1
            except Exception as e:
                errors.append(f"{os.path.basename(filepath)}: {describe_error(e)}")
        
        elif action.action_type == ActionType.BATCH_ALBUM_ART:
            # Undo batch album art changes
            for filepath in action.files:
                try:
                    old_art_path = action.old_values.get(filepath, '')
                    if old_art_path:
                        old_art = history.load_album_art(old_art_path)
                        if old_art:
                            apply_metadata_to_file(filepath, {}, old_art)
                        else:
                            apply_metadata_to_file(filepath, {}, remove_art=True)
                    else:
                        apply_metadata_to_file(filepath, {}, remove_art=True)
                    files_updated += 1
                except Exception as e:
                    errors.append(f"{os.path.basename(filepath)}: {describe_error(e)}")
        
        elif action.action_type == ActionType.DELETE_FIELD:
            # Undo field deletion by restoring the field
            filepath = action.files[0]
            field = action.field
            old_value = action.old_values[filepath]
            
            try:
                apply_metadata_to_file(filepath, {field: old_value})
                files_updated += 1
            except Exception as e:
                errors.append(f"{os.path.basename(filepath)}: {describe_error(e)}")
        
        elif action.action_type == ActionType.BATCH_DELETE_FIELD:
            # Undo batch field deletion by restoring fields
            for filepath in action.files:
                try:
                    # A field that was empty comes back empty, like the undo of a single deletion
                    old_value = action.old_values.get(filepath, '')
                    apply_metadata_to_file(filepath, {action.field_for(filepath): old_value})
                    files_updated += 1
                except Exception as e:
                    errors.append(f"{os.path.basename(filepath)}: {describe_error(e)}")
        
        elif action.action_type == ActionType.CREATE_FIELD:
            # Undo field creation by deleting the field
            filepath = action.files[0]
            field = action.field
            
            try:
                success = mutagen_handler.delete_field(filepath, field)
                if success:
                    files_updated += 1
                else:
                    errors.append(f"{os.path.basename(filepath)}: Field not found")
            except Exception as e:
                errors.append(f"{os.path.basename(filepath)}: {describe_error(e)}")
        
        elif action.action_type == ActionType.BATCH_CREATE_FIELD:
            # Undo batch field creation
            for filepath in action.files:
                try:
                    success = mutagen_handler.delete_field(filepath, action.field_for(filepath))
                    if success:
                        files_updated += 1
                    else:
                        errors.append(f"{os.path.basename(filepath)}: Field not found")
                except Exception as e:
                    errors.append(f"{os.path.basename(filepath)}: {describe_error(e)}")

        # Mark as undone only if something was actually undone
        if files_updated > 0:
            history.set_undone(action_id, True)
        
        # Return result
        response_data = {
            'filesUpdated': files_updated,
            'action': action.to_dict()
        }
        
        if files_updated == 0:
            response_data['status'] = 'error'
            response_data['error'] = 'No files were undone'
            response_data['errors'] = errors
            return jsonify(response_data), 500
        elif errors:
            response_data['status'] = 'partial'
            response_data['errors'] = errors
            return jsonify(response_data)
        else:
            response_data['status'] = 'success'
            return jsonify(response_data)
    
    except Exception as e:
        logger.error(f"Error undoing action {action_id}: {e}")
        return jsonify({'error': describe_error(e)}), 500

@app.route('/history/<action_id>/redo', methods=['POST'])
def redo_action(action_id):
    """Redo a previously undone action"""
    action = history.get_action(action_id)
    if not action:
        return jsonify({'error': 'Action not found'}), 404
    
    if not action.is_undone:
        return jsonify({'error': 'Action is not undone'}), 400
    
    try:
        errors = []
        files_updated = 0
        
        if action.action_type in [ActionType.METADATA_CHANGE, ActionType.CLEAR_FIELD]:
            # Redo single metadata change or field clear
            filepath = action.files[0]
            field = action.field
            new_value = action.new_values[filepath]
            
            try:
                apply_metadata_to_file(filepath, {field: new_value})
                files_updated += 1
            except Exception as e:
                errors.append(f"{os.path.basename(filepath)}: {describe_error(e)}")
        
        elif action.action_type == ActionType.BATCH_METADATA:
            # Redo batch metadata changes
            for filepath in action.files:
                try:
                    new_value = action.new_values.get(filepath, '')
                    apply_metadata_to_file(filepath, {action.field_for(filepath): new_value})
                    files_updated += 1
                except Exception as e:
                    errors.append(f"{os.path.basename(filepath)}: {describe_error(e)}")

        elif action.action_type in [ActionType.ALBUM_ART_CHANGE, ActionType.ALBUM_ART_DELETE]:
            # Redo album art change
            filepath = action.files[0]
            new_art_path = action.new_values[filepath]
            
            try:
                if new_art_path:
                    new_art = history.load_album_art(new_art_path)
                    if new_art:
                        apply_metadata_to_file(filepath, {}, new_art)
                    else:
                        apply_metadata_to_file(filepath, {}, remove_art=True)
                else:
                    apply_metadata_to_file(filepath, {}, remove_art=True)
                files_updated += 1
            except Exception as e:
                errors.append(f"{os.path.basename(filepath)}: {describe_error(e)}")
        
        elif action.action_type == ActionType.BATCH_ALBUM_ART:
            # Redo batch album art changes
            for filepath in action.files:
                try:
                    new_art_path = action.new_values.get(filepath, '')
                    if new_art_path:
                        new_art = history.load_album_art(new_art_path)
                        if new_art:
                            apply_metadata_to_file(filepath, {}, new_art)
                        else:
                            apply_metadata_to_file(filepath, {}, remove_art=True)
                    else:
                        apply_metadata_to_file(filepath, {}, remove_art=True)
                    files_updated += 1
                except Exception as e:
                    errors.append(f"{os.path.basename(filepath)}: {describe_error(e)}")
        
        elif action.action_type == ActionType.DELETE_FIELD:
            # Redo field deletion by deleting the field again
            filepath = action.files[0]
            field = action.field
            
            try:
                if mutagen_handler.delete_field(filepath, field):
                    files_updated += 1
                else:
                    errors.append(f"{os.path.basename(filepath)}: Field not found")
            except Exception as e:
                errors.append(f"{os.path.basename(filepath)}: {describe_error(e)}")
        
        elif action.action_type == ActionType.BATCH_DELETE_FIELD:
            # Redo batch field deletion
            for filepath in action.files:
                try:
                    success = mutagen_handler.delete_field(filepath, action.field_for(filepath))
                    if success:
                        files_updated += 1
                    else:
                        errors.append(f"{os.path.basename(filepath)}: Field not found")
                except Exception as e:
                    errors.append(f"{os.path.basename(filepath)}: {describe_error(e)}")
        
        elif action.action_type == ActionType.CREATE_FIELD:
            # Redo field creation
            filepath = action.files[0]
            field = action.field
            value = action.new_values[filepath]
            
            # For MP3/WAV files, reverse-map frame IDs to semantic names
            from core.file_utils import get_file_format
            _, _, base_format = get_file_format(filepath)
            
            if base_format in ['mp3', 'wav']:
                # Check if this is a frame ID that needs to be converted back
                if field in mutagen_handler.frame_to_field:
                    field = mutagen_handler.frame_to_field[field]
            
            try:
                mutagen_handler.write_custom_field(filepath, field, value)
                files_updated += 1
            except Exception as e:
                errors.append(f"{os.path.basename(filepath)}: {describe_error(e)}")
        
        elif action.action_type == ActionType.BATCH_CREATE_FIELD:
            # Redo batch field creation
            for filepath in action.files:
                try:
                    # Written the way the folder apply wrote it
                    value = action.new_values.get(filepath, '')
                    apply_metadata_to_file(filepath, {action.field_for(filepath): value})
                    files_updated += 1
                except Exception as e:
                    errors.append(f"{os.path.basename(filepath)}: {describe_error(e)}")

        # Mark as not undone only if something was actually redone
        if files_updated > 0:
            history.set_undone(action_id, False)
        
        # Return result
        response_data = {
            'filesUpdated': files_updated,
            'action': action.to_dict()
        }
        
        if files_updated == 0:
            response_data['status'] = 'error'
            response_data['error'] = 'No files were redone'
            response_data['errors'] = errors
            return jsonify(response_data), 500
        elif errors:
            response_data['status'] = 'partial'
            response_data['errors'] = errors
            return jsonify(response_data)
        else:
            response_data['status'] = 'success'
            return jsonify(response_data)
    
    except Exception as e:
        logger.error(f"Error redoing action {action_id}: {e}")
        return jsonify({'error': describe_error(e)}), 500

@app.route('/history/clear', methods=['POST'])
def clear_history():
    """Clear all editing history"""
    try:
        history.clear()
        return jsonify({
            'status': 'success',
            'message': 'History cleared successfully'
        })
    except Exception as e:
        logger.error(f"Error clearing history: {e}")
        return jsonify({'error': describe_error(e)}), 500

# ==================
# INFERENCE ENDPOINT
# ==================

@app.route('/infer/<path:filename>/<field>')
def infer_metadata_field(filename, field):
    """Infer metadata suggestions for a specific field"""
    try:
        filepath = validate_path(os.path.join(MUSIC_DIR, filename))
        
        if not os.path.exists(filepath):
            return jsonify({'error': 'File not found'}), 404
        
        # Validate field
        valid_fields = ['title', 'artist', 'album', 'albumartist', 'date', 'genre', 'track', 'disc', 'composer']
        if field not in valid_fields:
            return jsonify({'error': 'Invalid field'}), 400
        
        # Get existing metadata. The suggestion engine works with one text per field
        # (artist and album for its look-ups): of several values it gets the first.
        existing_metadata = first_values(read_metadata(filepath))
        
        # Get folder context (sibling files)
        folder_path = os.path.dirname(filepath)
        sibling_files = []
        try:
            for fn in os.listdir(folder_path):
                if fn.lower().endswith(AUDIO_EXTENSIONS):
                    sibling_files.append({'name': fn, 'path': os.path.join(folder_path, fn)})
        except:
            pass
        
        folder_context = {
            'files': sibling_files
        }
        
        # Run inference
        suggestions = inference_engine.infer_field(filepath, field, existing_metadata, folder_context)
        
        # Format response
        return jsonify({
            'field': field,
            'suggestions': suggestions[:5],  # Limit to top 5
            # MusicBrainz was busy or unreachable: an empty list is not "nothing known"
            'lookup_failed': inference_engine.last_lookup_failed()
        })
        
    except ValueError:
        return jsonify({'error': 'Invalid path'}), 403
    except Exception as e:
        logger.error(f"Error inferring metadata for {filename}/{field}: {e}")
        return jsonify({'error': describe_error(e)}), 500

# Enable template auto-reloading
app.config['TEMPLATES_AUTO_RELOAD'] = True

# Application factory pattern for Gunicorn
if __name__ == '__main__':
    # This block will only run during development
    # In production, Gunicorn will import 'app' directly
    logger.warning("Running in development mode. Use Gunicorn for production!")
    app.run(host=HOST, port=PORT, debug=False)
