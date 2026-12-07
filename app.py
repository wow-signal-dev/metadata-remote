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

from flask import Flask, jsonify, request, render_template, send_file, Response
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
    SHOW_HIDDEN_FILES,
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
    validate_path, is_within_music_dir, fix_file_ownership, get_file_format, describe_error
)
from core.metadata.reader import read_metadata, get_format_limitations
from core.metadata.writer import apply_metadata_to_file
from core.metadata.mutagen_handler import mutagen_handler
from core.album_art.extractor import extract_album_art
from core.album_art.processor import detect_corrupted_album_art, fix_corrupted_album_art
from core.album_art.manager import (
    save_album_art_to_file, process_album_art_change, 
    prepare_batch_album_art_change, record_batch_album_art_history
)
from core.album_art.fetcher import fetch_image_as_data_url, ImageFetchError
from core.batch.processor import process_folder_files

app = Flask(__name__)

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
    
    # Cache-control headers for JSON responses
    if response.mimetype == 'application/json':
        response.headers['Cache-Control'] = 'no-store, no-cache, must-revalidate, private'
        response.headers['Pragma'] = 'no-cache'
        response.headers['Expires'] = '0'
    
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
    return render_template('index.html', version=VERSION)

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
        
        # send_file answers Range requests itself (conditional=True): it returns 206
        # for a satisfiable range, clamps the end to the file size, supports suffix
        # ranges, and returns 416 for an unsatisfiable or malformed range.
        # download_name sets an inline Content-Disposition.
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

# Folders a NAS keeps for its own use inside every media folder (Synology's
# index and thumbnail folder). Hidden like dot-names; matched by exact name.
SYSTEM_FOLDER_NAMES = ('@eaDir',)

def is_hidden_name(name):
    """Whether a file or folder name is hidden from listings (dot-names and NAS system folders, unless SHOW_HIDDEN_FILES is set)"""
    return not SHOW_HIDDEN_FILES and (name.startswith('.') or name in SYSTEM_FOLDER_NAMES)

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

@app.route('/files/')
@app.route('/files/<path:folder_path>')
def get_files(folder_path=''):
    """Get audio files in the specified folder only ('' is the library root)"""
    try:
        current_path = validate_path(os.path.join(MUSIC_DIR, folder_path))
        
        if not os.path.exists(current_path):
            return jsonify({'error': 'Path not found'}), 404
        
        files = []
        
        # List files in the directory (not subdirectories)
        for filename in sorted(os.listdir(current_path)):
            # Skip hidden files unless configured to show them
            if is_hidden_name(filename):
                continue
                
            file_path = os.path.join(current_path, filename)
            if os.path.isfile(file_path) and filename.lower().endswith(AUDIO_EXTENSIONS):
                # Skip links that lead out of the library: opening them would be refused
                if not is_within_music_dir(file_path):
                    continue
                
                rel_path = os.path.relpath(file_path, MUSIC_DIR)
                
                # Get file stats for date and size
                try:
                    file_stats = os.stat(file_path)
                    file_date = int(file_stats.st_mtime)  # Modification time as Unix timestamp
                    file_size = file_stats.st_size         # Size in bytes
                except OSError:
                    # If we can't get stats, use defaults
                    file_date = 0
                    file_size = 0
                
                files.append({
                    'name': filename,
                    'path': rel_path,
                    'folder': '.',  # All files are in the current folder
                    'date': file_date,
                    'size': file_size
                })
        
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
        standard_fields['hasArt'] = bool(art)
        standard_fields['art'] = art
        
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
            'album_art_data': art,
            'formatLimitations': format_limitations
        }
        
        # For backward compatibility, also include standard fields at root level
        response_data.update(standard_fields)
        
        return jsonify(response_data)
        
    except FileNotFoundError:
        return jsonify({'error': 'File not found'}), 404
    except ValueError:
        return jsonify({'error': 'Invalid path'}), 403
    except Exception as e:
        logger.error(f"Error reading metadata for {filename}: {e}")
        return jsonify({'error': describe_error(e)}), 500

@app.route('/metadata/<path:filename>', methods=['POST'])
def set_metadata(filename):
    """Set metadata for a file"""
    try:
        filepath = validate_path(os.path.join(MUSIC_DIR, filename))
        
        if not os.path.exists(filepath):
            return jsonify({'error': 'File not found'}), 404
        
        data = request.json
        
        # Get current metadata before changes using the correct method for OGG/OPUS
        current_metadata = read_metadata(filepath)
        
        # Separate metadata from special operations
        metadata_tags = {k: v for k, v in data.items() if k not in ['art', 'removeArt']}
        
        # Process album art changes
        has_art_change, art_data, remove_art = process_album_art_change(filepath, data, current_metadata)
        
        # The values the client was shown for the extended fields (same source as get_metadata)
        shown_fields = mutagen_handler.discover_all_metadata(filepath)
        
        # Collect individual metadata field changes (recorded once the write has succeeded).
        # Only fields whose value differs from the one shown are written: a field may hold
        # more than is shown (several genres or artists, a track total), and rewriting it
        # with the shown value would delete the rest.
        pending_actions = []
        changed_tags = {}
        for field, new_value in metadata_tags.items():
            if field in current_metadata:
                old_value = current_metadata.get(field, '')
            else:
                old_value = (shown_fields.get(field) or {}).get('value', '')
            # Normalize for comparison (space = empty)
            normalized_old = '' if old_value == ' ' else old_value
            normalized_new = '' if new_value == ' ' else new_value
            
            # A multi-value APEv2 (WavPack) field is one string with NUL separators. A browser
            # cannot hold NUL in a form field and sends U+FFFD in its place, so such a value
            # comes back altered although the user did not touch it.
            if isinstance(normalized_old, str) and '\x00' in normalized_old and isinstance(normalized_new, str):
                if normalized_old.replace('\x00', '\ufffd') == normalized_new.replace('\x00', '\ufffd'):
                    normalized_new = normalized_old
            
            if normalized_old != normalized_new:
                changed_tags[field] = new_value
                # Determine action type
                action_type = 'clear_field' if not normalized_new and normalized_old else 'metadata_change'
                pending_actions.append(create_metadata_action(filepath, field, old_value, new_value, action_type))
        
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
        
        return jsonify({'status': 'success'})
        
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
        
        
        # Store previous value for history
        if field_id in all_fields:
            previous_value = all_fields[field_id].get('value', '')
        else:
            # For standard fields, get the value from current_metadata
            previous_value = current_metadata.get(field_id, '')
        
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
    
    
    # Validate inputs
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
        all_discovered = mutagen_handler.discover_all_metadata(full_path)
        
        field_exists = (field_name in existing_metadata or 
                      field_name.upper() in existing_metadata or
                      field_name in all_discovered or
                      field_name.upper() in all_discovered)
        
        
        # Handle empty values appropriately
        value_to_write = field_value
        if not value_to_write:
            from core.file_utils import get_file_format
            _, _, base_format = get_file_format(full_path)
            if base_format not in ['flac', 'ogg', 'opus']:
                value_to_write = ' '
        
        # Write the field
        success = mutagen_handler.write_custom_field(full_path, field_name, value_to_write)
        
        if success:
            if field_exists:
                # Track as update
                old_value = (existing_metadata.get(field_name) or 
                           existing_metadata.get(field_name.upper()) or
                           all_discovered.get(field_name, {}).get('value') or
                           all_discovered.get(field_name.upper(), {}).get('value') or '')
                
                # Determine the correct field identifier for history
                history_field_name = field_name
                from core.file_utils import get_file_format
                _, _, base_format = get_file_format(full_path)
                if base_format in ['mp3', 'wav']:
                    frame_id = mutagen_handler.normalize_field_name(field_name)
                    if frame_id:
                        history_field_name = frame_id
                
                action = create_metadata_action(full_path, history_field_name, old_value, value_to_write, 'metadata_change')
                history.add_action(action)
                
                return jsonify({
                    'status': 'success',
                    'message': f"Field '{field_name}' updated successfully"
                })
            else:
                # Track as creation
                # Determine the correct field identifier for history
                history_field_name = field_name
                from core.file_utils import get_file_format
                _, _, base_format = get_file_format(full_path)
                if base_format in ['mp3', 'wav']:
                    frame_id = mutagen_handler.normalize_field_name(field_name)
                    if frame_id:
                        history_field_name = frame_id
                
                action = create_field_creation_action(full_path, history_field_name, value_to_write)
                history.add_action(action)
                
                return jsonify({
                    'status': 'success',
                    'message': f"Field '{field_name}' created successfully"
                })
        else:
            return jsonify({
                'status': 'error',
                'message': 'Failed to create field'
            }), 500
            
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
        return jsonify({'status': 'success', 'image_data': image_data})
    except ImageFetchError as e:
        return jsonify({'status': 'error', 'error': str(e)}), 400
    except Exception as e:
        logger.error(f"Error fetching image from address: {e}")
        return jsonify({'status': 'error', 'error': 'The image could not be fetched'}), 500

@app.route('/apply-art-to-folder', methods=['POST'])
def apply_art_to_folder():
    """Apply album art to all audio files in a folder"""
    data = request.json
    folder_path = data.get('folderPath', '')
    art_data = data.get('art')

    if not art_data:
        return jsonify({'error': 'No album art provided'}), 400

    try:
        abs_folder_path = validate_path(os.path.join(MUSIC_DIR, folder_path) if folder_path else MUSIC_DIR)
    
        # Collect the current album art of each file for history
        audio_files = []
        if os.path.isdir(abs_folder_path):
            for filename in os.listdir(abs_folder_path):
                file_path = os.path.join(abs_folder_path, filename)
                if os.path.isfile(file_path) and filename.lower().endswith(AUDIO_EXTENSIONS):
                    audio_files.append(file_path)
    
        file_changes = prepare_batch_album_art_change(folder_path, art_data, audio_files)
    
        def apply_art(file_path):
            apply_metadata_to_file(file_path, {}, art_data)
    
        # A missing or empty folder is reported by process_folder_files
        payload, status_code, succeeded = process_folder_files(folder_path, apply_art, "updated with album art")
    
        # Record history for the files that were actually written
        succeeded = set(succeeded)
        file_changes = [change for change in file_changes if change[0] in succeeded]
        if file_changes:
            record_batch_album_art_history(folder_path, art_data, file_changes)
    
        return jsonify(payload), status_code
    
    except ValueError:
        return jsonify({'error': 'Invalid path'}), 403
    except Exception as e:
        logger.error(f"Error applying album art to folder: {e}")
        return jsonify({'error': describe_error(e)}), 500

@app.route('/apply-field-to-folder', methods=['POST'])
def apply_field_to_folder():
    """Apply a specific metadata field to all audio files in a folder"""
    data = request.json
    folder_path = data.get('folderPath', '')
    field = data.get('field')
    value = data.get('value', '').strip()
    
    if not field:
        return jsonify({'error': 'No field specified'}), 400
    
    try:
        # Collect current values and categorize files
        file_changes = []
        files_to_create = []
        create_values = {}
        abs_folder_path = validate_path(os.path.join(MUSIC_DIR, folder_path) if folder_path else MUSIC_DIR)
        
        # A missing folder is reported by process_folder_files below
        filenames = os.listdir(abs_folder_path) if os.path.isdir(abs_folder_path) else []
        
        for filename in filenames:
            file_path = os.path.join(abs_folder_path, filename)
            if os.path.isfile(file_path) and filename.lower().endswith(AUDIO_EXTENSIONS):
                try:
                    # Check if field exists using both methods
                    existing_metadata = mutagen_handler.read_existing_metadata(file_path)
                    all_discovered = mutagen_handler.discover_all_metadata(file_path)
                    
                    # Check all case variations
                    field_lower = field.lower()
                    field_upper = field.upper()
                    
                    # For standard fields, check exact match
                    field_exists = (field in existing_metadata or 
                                  field_lower in existing_metadata or
                                  field_upper in existing_metadata or
                                  field in all_discovered or
                                  field_lower in all_discovered or
                                  field_upper in all_discovered)
                    
                    # For custom fields, also check format-specific representations with case variations
                    if not field_exists and field.lower() not in ['title', 'artist', 'album', 'albumartist', 'date', 'genre', 'track', 'disc', 'composer']:
                        # Check if any discovered field matches case-insensitively
                        for discovered_field in all_discovered.keys():
                            # For format-specific fields, extract the actual field name
                            actual_field_name = discovered_field
                            if discovered_field.startswith('TXXX:'):
                                actual_field_name = discovered_field[5:]
                            elif discovered_field.startswith('WM/'):
                                actual_field_name = discovered_field[3:]
                            elif discovered_field.startswith('----:com.apple.iTunes:'):
                                actual_field_name = discovered_field[22:]
                            
                            # Case-insensitive comparison
                            if actual_field_name.lower() == field.lower():
                                field_exists = True
                                break
                    
                    if field_exists:
                        # Get existing value for update tracking
                        old_value = (existing_metadata.get(field) or 
                                   existing_metadata.get(field.upper()) or
                                   all_discovered.get(field, {}).get('value') or
                                   all_discovered.get(field.upper(), {}).get('value') or '')
                        file_changes.append((file_path, old_value, value))
                    else:
                        # Track for creation
                        files_to_create.append(file_path)
                        create_values[file_path] = value
                except Exception as e:
                    logger.warning(f"Error pre-scanning {filename}: {str(e)}")
        
        def apply_field(file_path):
            apply_metadata_to_file(file_path, {field: value})
        
        payload, status_code, succeeded = process_folder_files(folder_path, apply_field, f"updated with {field}")
        
        # Record history for the files that were actually written
        succeeded = set(succeeded)
        file_changes = [change for change in file_changes if change[0] in succeeded]
        files_to_create = [file_path for file_path in files_to_create if file_path in succeeded]
        
        if file_changes:
            # Add batch metadata action for updates
            action = create_batch_metadata_action(folder_path, field, value, file_changes)
            history.add_action(action)
        
        if files_to_create:
            # Add batch field creation action for new fields
            create_values = {file_path: create_values[file_path] for file_path in files_to_create}
            batch_action = create_batch_field_creation_action(files_to_create, field, create_values)
            history.add_action(batch_action)
        
        return jsonify(payload), status_code
        
    except ValueError:
        return jsonify({'error': 'Invalid path'}), 403
    except Exception as e:
        logger.error(f"Error applying field to folder: {e}")
        return jsonify({'error': describe_error(e)}), 500

@app.route('/delete-field-from-folder', methods=['POST'])
def delete_field_from_folder():
    """Delete a metadata field from all audio files in a folder"""
    data = request.json
    folder_path = data.get('folderPath', '')
    field_id = data.get('fieldId')
    
    if not field_id:
        return jsonify({'error': 'No field specified'}), 400
    
    try:
        # Collect current values for history
        old_values = {}
        abs_folder_path = validate_path(os.path.join(MUSIC_DIR, folder_path) if folder_path else MUSIC_DIR)
        
        # A missing folder is reported by process_folder_files below
        filenames = os.listdir(abs_folder_path) if os.path.isdir(abs_folder_path) else []
        
        for filename in filenames:
            file_path = os.path.join(abs_folder_path, filename)
            if os.path.isfile(file_path) and filename.lower().endswith(AUDIO_EXTENSIONS):
                try:
                    all_fields = mutagen_handler.get_all_fields(file_path)
                    metadata = mutagen_handler.read_metadata(file_path)
                    old_values[file_path] = all_fields.get(field_id, {}).get('value', '') or metadata.get(field_id, '')
                except Exception as e:
                    logger.warning(f"Error pre-scanning {filename}: {str(e)}")
        
        # Process deletions. delete_field returns False for a file that does not
        # contain the field (counted as skipped) and raises if the file cannot be written.
        def delete_field_from_file(file_path):
            return mutagen_handler.delete_field(file_path, field_id)
        
        payload, status_code, succeeded = process_folder_files(folder_path, delete_field_from_file, f"deleted field {field_id}")
        
        # Record history for the files the field was actually deleted from
        file_changes = [(file_path, old_values.get(file_path, '')) for file_path in succeeded]
        if file_changes:
            action = create_batch_delete_field_action(folder_path, field_id, file_changes)
            history.add_action(action)
        
        return jsonify(payload), status_code
        
    except ValueError:
        return jsonify({'error': 'Invalid path'}), 403
    except Exception as e:
        logger.error(f"Error in batch field deletion: {e}")
        return jsonify({'error': describe_error(e)}), 500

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
                    apply_metadata_to_file(filepath, {action.field: old_value})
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
                    old_value = action.old_values.get(filepath, '')
                    if old_value:
                        success = mutagen_handler.write_metadata(filepath, {action.field: old_value})
                        if success:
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
                    errors.append(f"{os.path.basename(filepath)}: Failed to delete field")
            except Exception as e:
                errors.append(f"{os.path.basename(filepath)}: {describe_error(e)}")
        
        elif action.action_type == ActionType.BATCH_CREATE_FIELD:
            # Undo batch field creation
            for filepath in action.files:
                try:
                    success = mutagen_handler.delete_field(filepath, action.field)
                    if success:
                        files_updated += 1
                    else:
                        errors.append(f"{os.path.basename(filepath)}: Failed to delete field")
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
                    apply_metadata_to_file(filepath, {action.field: new_value})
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
                mutagen_handler.delete_field(filepath, field)
                files_updated += 1
            except Exception as e:
                errors.append(f"{os.path.basename(filepath)}: {describe_error(e)}")
        
        elif action.action_type == ActionType.BATCH_DELETE_FIELD:
            # Redo batch field deletion
            for filepath in action.files:
                try:
                    success = mutagen_handler.delete_field(filepath, action.field)
                    if success:
                        files_updated += 1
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
                success = mutagen_handler.write_custom_field(filepath, field, value)
                if success:
                    files_updated += 1
                else:
                    errors.append(f"{os.path.basename(filepath)}: Failed to recreate field")
            except Exception as e:
                errors.append(f"{os.path.basename(filepath)}: {describe_error(e)}")
        
        elif action.action_type == ActionType.BATCH_CREATE_FIELD:
            # Redo batch field creation
            for filepath in action.files:
                try:
                    value = action.new_values.get(filepath, '')
                    field = action.field
                    
                    # Apply same reverse mapping for MP3/WAV files
                    from core.file_utils import get_file_format
                    _, _, base_format = get_file_format(filepath)
                    
                    if base_format in ['mp3', 'wav']:
                        if field in mutagen_handler.frame_to_field:
                            field = mutagen_handler.frame_to_field[field]
                    
                    success = mutagen_handler.write_custom_field(filepath, field, value)
                    if success:
                        files_updated += 1
                    else:
                        errors.append(f"{os.path.basename(filepath)}: Failed to recreate field")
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
        
        # Get existing metadata
        existing_metadata = read_metadata(filepath)
        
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
            'suggestions': suggestions[:5]  # Limit to top 5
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
