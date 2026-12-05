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
Batch file processing operations for Metadata Remote
Handles bulk operations on all files in a folder
"""
import os
import logging

from config import MUSIC_DIR, AUDIO_EXTENSIONS, logger
from core.file_utils import validate_path, is_within_music_dir, describe_error

def process_folder_files(folder_path, process_func, process_name):
    """
    Generic function to process all audio files in a folder
    
    Args:
        folder_path: Path to the folder containing audio files
        process_func: Function to call for each file (takes file_path as argument).
                      Raising marks the file as failed. Returning False marks it as
                      skipped (nothing to do for this file); any other return value
                      counts the file as updated.
        process_name: Human-readable name of the process for status messages
        
    Returns:
        tuple: (payload, status_code, succeeded)
            payload: dict for the JSON response ('status' is 'success', 'partial' or 'error')
            status_code: HTTP status code
            succeeded: list of absolute paths of the files that were updated
    """
    try:
        abs_folder_path = validate_path(os.path.join(MUSIC_DIR, folder_path) if folder_path else MUSIC_DIR)
        
        if not os.path.isdir(abs_folder_path):
            return {'status': 'error', 'error': 'Folder not found'}, 404, []
        
        # Get all audio files in the folder (not subfolders)
        audio_files = []
        for filename in sorted(os.listdir(abs_folder_path)):
            file_path = os.path.join(abs_folder_path, filename)
            if os.path.isfile(file_path) and filename.lower().endswith(AUDIO_EXTENSIONS):
                # Leave out links that lead out of the library
                if is_within_music_dir(file_path):
                    audio_files.append(file_path)
        
        if not audio_files:
            return {'status': 'error', 'error': 'No audio files found in folder'}, 404, []
        
        succeeded = []
        files_skipped = 0
        errors = []
        
        # Process each file
        for file_path in audio_files:
            filename = os.path.basename(file_path)
            try:
                if process_func(file_path) is False:
                    files_skipped += 1
                else:
                    succeeded.append(file_path)
            except Exception as e:
                logger.error(f"Error processing {filename}: {e}")
                errors.append(f"{filename}: {describe_error(e)}")
        
        # Return results
        if errors and not succeeded:
            return {
                'status': 'error',
                'error': f'No files were {process_name}',
                'filesUpdated': 0,
                'filesSkipped': files_skipped,
                'errors': errors
            }, 500, []
        
        payload = {
            'status': 'partial' if errors else 'success',
            'filesUpdated': len(succeeded),
            'filesSkipped': files_skipped
        }
        if errors:
            payload['errors'] = errors
        return payload, 200, succeeded
            
    except ValueError:
        return {'status': 'error', 'error': 'Invalid path'}, 403, []
    except Exception as e:
        logger.error(f"Error {process_name} folder: {str(e)}")
        return {'status': 'error', 'error': describe_error(e)}, 500, []
