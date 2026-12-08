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
Centralized Mutagen operations for Metadata Remote
Handles all metadata reading and writing using Mutagen library

This module uses Mutagen (https://github.com/quodlibet/mutagen)
Licensed under LGPL-2.1+ for audio metadata operations.
"""

import os
import base64
import logging
from typing import Dict, Any, List, Optional, Union, Tuple
import unicodedata

from mutagen import File
from mutagen.mp3 import MP3
from mutagen.id3 import ID3, APIC, TPE1, TPE2, TIT2, TALB, TDRC, TCON, TRCK, TPOS, TCOM, TXXX, ID3NoHeaderError, Frames, TextFrame
from mutagen.oggvorbis import OggVorbis
from mutagen.oggopus import OggOpus
from mutagen.flac import FLAC, Picture
from mutagen.mp4 import MP4, MP4Cover
from mutagen.asf import ASF, ASFUnicodeAttribute
from mutagen.wavpack import WavPack
from mutagen.wave import WAVE
from mutagen.apev2 import APETextValue
from mutagen.id3 import PictureType

from config import logger, FORMAT_METADATA_CONFIG
from core.metadata.multivalue import join_values


class FieldNameMapper:
    """Maps between semantic field names and format-specific representations"""
    
    @staticmethod
    def semantic_to_format(field_name: str, format_type: str) -> str:
        """Convert semantic name to format-specific representation"""
        if format_type in ['mp3', 'wav']:
            # Check if already in TXXX format
            if not field_name.startswith('TXXX:'):
                return f'TXXX:{field_name}'
        elif format_type == 'asf':
            # Check if already has WM/ prefix
            if not field_name.startswith('WM/'):
                return f'WM/{field_name}'
        elif format_type == 'mp4':
            # Check if already in freeform format
            if not field_name.startswith('----:'):
                return f'----:com.apple.iTunes:{field_name}'
        # FLAC/OGG/WavPack use semantic name directly
        return field_name
    
    @staticmethod
    def format_to_semantic(field_id: str, format_type: str) -> str:
        """Extract semantic name from format-specific representation"""
        if format_type in ['mp3', 'wav'] and field_id.startswith('TXXX:'):
            return field_id[5:]  # Remove 'TXXX:' prefix
        elif format_type == 'asf' and field_id.startswith('WM/'):
            return field_id[3:]  # Remove 'WM/' prefix
        elif format_type == 'mp4' and field_id.startswith('----:com.apple.iTunes:'):
            return field_id[22:]  # Remove '----:com.apple.iTunes:' prefix
        return field_id


class MutagenHandler:
    """Centralized handler for all Mutagen operations"""
    
    def __init__(self):
        # Tag mapping for different formats
        self.tag_mappings = {
            'mp3': {
                'title': 'TIT2',
                'artist': 'TPE1',
                'album': 'TALB',
                'albumartist': 'TPE2',
                'date': 'TDRC',
                'year': 'TDRC',
                'genre': 'TCON',
                'track': 'TRCK',
                'disc': 'TPOS',
                'composer': 'TCOM'
            },
            'ogg': {  # Vorbis comments (used by OGG Vorbis and Opus)
                'title': 'TITLE',
                'artist': 'ARTIST',
                'album': 'ALBUM',
                'albumartist': 'ALBUMARTIST',
                'date': 'DATE',
                'year': 'DATE',
                'genre': 'GENRE',
                'track': 'TRACKNUMBER',
                'disc': 'DISCNUMBER',
                'composer': 'COMPOSER'
            },
            'flac': {  # FLAC uses Vorbis comments
                'title': 'title',
                'artist': 'artist',
                'album': 'album',
                'albumartist': 'albumartist',
                'date': 'date',
                'year': 'date',
                'genre': 'genre',
                'track': 'tracknumber',
                'disc': 'discnumber',
                'composer': 'composer'
            },
            'mp4': {  # MP4/M4A atoms
                'title': '\xa9nam',
                'artist': '\xa9ART',
                'album': '\xa9alb',
                'albumartist': 'aART',
                'date': '\xa9day',
                'year': '\xa9day',
                'genre': '\xa9gen',
                'track': 'trkn',
                'disc': 'disk',
                'composer': '\xa9wrt'
            },
            'asf': {  # WMA
                'title': 'Title',
                'artist': 'Author',
                'album': 'WM/AlbumTitle',
                'albumartist': 'WM/AlbumArtist',
                'date': 'WM/Year',
                'year': 'WM/Year',
                'genre': 'WM/Genre',
                'track': 'WM/TrackNumber',
                'disc': 'WM/PartOfSet',
                'composer': 'WM/Composer'
            },
            'wav': {  # WAV uses ID3v2 tags in Mutagen
                'title': 'TIT2',
                'artist': 'TPE1',
                'album': 'TALB',
                'albumartist': 'TPE2',
                'date': 'TDRC',
                'year': 'TDRC',
                'genre': 'TCON',
                'track': 'TRCK',
                'disc': 'TPOS',
                'composer': 'TCOM'
            },
            'wavpack': {  # WavPack uses APEv2 tags
                'title': 'Title',
                'artist': 'Artist',
                'album': 'Album',
                'albumartist': 'AlbumArtist',
                'date': 'Date',
                'year': 'Year',
                'genre': 'Genre',
                'track': 'Track',
                'disc': 'Disc',
                'composer': 'Composer'
            }
        }
        
        # Comprehensive ID3v2 TEXT frame mappings
        self.id3_text_frames = {
            # Essential/Core Fields
            "TIT2": {
                "primary_name": "title",
                "display_name": "Title",
                "variations": ["title", "song", "track", "name", "song name", "track title", "track name"],
                "versions": ["2.3", "2.4"],
                "category": "essential"
            },
            "TPE1": {
                "primary_name": "artist",
                "display_name": "Artist",
                # Note: TPE1 is officially "Lead performer(s)/Soloist(s)" per the ID3v2 spec, but
                # "performer" is deliberately NOT listed as a variation here. Many taggers (and the
                # Vorbis Comment spec used by FLAC/OGG) treat PERFORMER as a distinct field from
                # ARTIST - crediting individual musicians/roles rather than the overall artist. A
                # custom field named "Performer" should create its own TXXX:PERFORMER frame, not
                # collapse into TPE1/Artist.
                "variations": ["artist", "artists", "lead artist", "main artist"],
                "versions": ["2.3", "2.4"],
                "category": "essential"
            },
            "TALB": {
                "primary_name": "album",
                "display_name": "Album",
                "variations": ["album", "album title", "release", "release title"],
                "versions": ["2.3", "2.4"],
                "category": "essential"
            },
            "TPE2": {
                "primary_name": "albumartist",
                "display_name": "Album Artist",
                "variations": ["albumartist", "album artist", "album_artist", "band", "orchestra", "accompaniment", "ensemble"],
                "versions": ["2.3", "2.4"],
                "category": "essential"
            },
            "TCON": {
                "primary_name": "genre",
                "display_name": "Genre",
                "variations": ["genre", "genres", "content type", "style"],
                "versions": ["2.3", "2.4"],
                "category": "essential"
            },
            "TRCK": {
                "primary_name": "tracknumber",
                "display_name": "Track Number",
                "variations": ["tracknumber", "track", "track number", "track_number", "tracknum", "track#", "track #"],
                "versions": ["2.3", "2.4"],
                "category": "essential"
            },
            "TPOS": {
                "primary_name": "discnumber",
                "display_name": "Disc Number",
                "variations": ["discnumber", "disc", "disc number", "disc_number", "disknum", "part of set", "disc#"],
                "versions": ["2.3", "2.4"],
                "category": "essential"
            },
            "TCOM": {
                "primary_name": "composer",
                "display_name": "Composer",
                "variations": ["composer", "composers", "written by", "writtenby", "music by"],
                "versions": ["2.3", "2.4"],
                "category": "essential"
            },
            # Date/Time Fields
            "TYER": {
                "primary_name": "year",
                "display_name": "Year",
                "variations": ["year", "release year", "date"],
                "versions": ["2.3"],
                "category": "date"
            },
            "TDRC": {
                "primary_name": "date",
                "display_name": "Recording Date",
                "variations": ["date", "recording date", "year", "recording time"],
                "versions": ["2.4"],
                "category": "date"
            },
            # Extended Common Fields
            "TPUB": {
                "primary_name": "publisher",
                "display_name": "Publisher",
                "variations": ["publisher", "label", "record label", "record_label", "organization", "music publisher"],
                "versions": ["2.3", "2.4"],
                "category": "extended"
            },
            "TENC": {
                "primary_name": "encodedby",
                "display_name": "Encoded By",
                "variations": ["encodedby", "encoded by", "encoded_by", "encoder", "ripped by"],
                "versions": ["2.3", "2.4"],
                "category": "extended"
            },
            "TEXT": {
                "primary_name": "lyricist",
                "display_name": "Lyricist",
                "variations": ["lyricist", "lyricists", "text writer", "lyrics by", "words by"],
                "versions": ["2.3", "2.4"],
                "category": "extended"
            },
            "TPE3": {
                "primary_name": "conductor",
                "display_name": "Conductor",
                "variations": ["conductor", "conductors", "performed by"],
                "versions": ["2.3", "2.4"],
                "category": "extended"
            },
            "TPE4": {
                "primary_name": "remixer",
                "display_name": "Remixer",
                "variations": ["remixer", "remixed by", "mixed by", "mixartist", "modified by"],
                "versions": ["2.3", "2.4"],
                "category": "extended"
            },
            "TIT1": {
                "primary_name": "contentgroup",
                "display_name": "Content Group",
                "variations": ["contentgroup", "content group", "grouping", "work", "movement"],
                "versions": ["2.3", "2.4"],
                "category": "extended"
            },
            "TIT3": {
                "primary_name": "subtitle",
                "display_name": "Subtitle",
                "variations": ["subtitle", "sub title", "description", "version"],
                "versions": ["2.3", "2.4"],
                "category": "extended"
            },
            # Technical/Production Fields
            "TBPM": {
                "primary_name": "bpm",
                "display_name": "BPM",
                "variations": ["bpm", "beats per minute", "beatsperminute", "tempo", "beats_per_minute"],
                "versions": ["2.3", "2.4"],
                "category": "technical"
            },
            "TKEY": {
                "primary_name": "initialkey",
                "display_name": "Initial Key",
                "variations": ["initialkey", "initial key", "key", "musical key", "musickey"],
                "versions": ["2.3", "2.4"],
                "category": "technical"
            },
            "TLEN": {
                "primary_name": "length",
                "display_name": "Length",
                "variations": ["length", "duration", "time", "track length"],
                "versions": ["2.3", "2.4"],
                "category": "technical"
            },
            "TSSE": {
                "primary_name": "encodersettings",
                "display_name": "Encoder Settings",
                "variations": ["encodersettings", "encoder settings", "software", "encoding software"],
                "versions": ["2.3", "2.4"],
                "category": "technical"
            },
            # Rights/Legal Fields
            "TCOP": {
                "primary_name": "copyright",
                "display_name": "Copyright",
                "variations": ["copyright", "copyright message", "(c)", "©"],
                "versions": ["2.3", "2.4"],
                "category": "rights"
            },
            "TOWN": {
                "primary_name": "fileowner",
                "display_name": "File Owner",
                "variations": ["fileowner", "file owner", "owner", "licensee"],
                "versions": ["2.3", "2.4"],
                "category": "rights"
            },
            # Sorting Fields (ID3v2.4 only)
            "TSOA": {
                "primary_name": "albumsort",
                "display_name": "Album Sort Order",
                "variations": ["albumsort", "album sort", "albumsortorder", "album sort order"],
                "versions": ["2.4"],
                "category": "sorting"
            },
            "TSOP": {
                "primary_name": "artistsort",
                "display_name": "Artist Sort Order",
                "variations": ["artistsort", "artist sort", "performersort", "performer sort order"],
                "versions": ["2.4"],
                "category": "sorting"
            },
            "TSOT": {
                "primary_name": "titlesort",
                "display_name": "Title Sort Order",
                "variations": ["titlesort", "title sort", "titlesortorder", "title sort order"],
                "versions": ["2.4"],
                "category": "sorting"
            },
            # Other Important Fields
            "TSRC": {
                "primary_name": "isrc",
                "display_name": "ISRC",
                "variations": ["isrc", "international standard recording code"],
                "versions": ["2.3", "2.4"],
                "category": "technical"
            },
            "TLAN": {
                "primary_name": "language",
                "display_name": "Language",
                "variations": ["language", "languages", "lang"],
                "versions": ["2.3", "2.4"],
                "category": "extended"
            },
            "TMED": {
                "primary_name": "media",
                "display_name": "Media Type",
                "variations": ["media", "mediatype", "media type", "source"],
                "versions": ["2.3", "2.4"],
                "category": "technical"
            }
        }
        
        # Build reverse mappings
        self._build_id3_mappings()
    
    def _is_valid_field(self, field_id: str, field_value: Any) -> bool:
        """Check if field should be sent to frontend"""
        
        # Field ID validation
        if len(field_id) > 100:
            logger.warning(f"Skipping field with excessive ID length ({len(field_id)}): {field_id[:50]}...")
            return False
        
        if '\x00' in str(field_id):
            logger.warning(f"Skipping field with null byte in ID: {field_id[:50]}...")
            return False
        
        # Field value validation - only block actual binary data
        try:
            # Attempt to work with the value as text
            if isinstance(field_value, bytes):
                # Try to decode as UTF-8
                field_value.decode('utf-8')
            else:
                # Ensure it can be converted to string
                str(field_value)
            
            return True
            
        except Exception as e:
            return False
    
    def normalize_composer_text(self, composer_text: str) -> str:
        """
        Normalize composer text for cross-platform compatibility
        Handles Unicode normalization and full-width character replacement
        """
        if not composer_text:
            return composer_text

        # Normalize to NFC form using unicodedata
        normalized = unicodedata.normalize('NFC', composer_text)
        
        # Replace full-width Unicode characters
        replacements = {
            '：': ':', '？': '?', '｜': '|', 
            '＊': '*', '＂': '"', '／': '/',
            '＼': '\\', '＜': '<', '＞': '>',
            '．': '.', '，': ',', '；': ';'
        }
        
        for bad, good in replacements.items():
            normalized = normalized.replace(bad, good)
        
        return normalized.strip()
    
    def _build_id3_mappings(self):
        """Build reverse mappings for ID3 frame lookups"""
        # Simple field name to frame ID mapping
        self.field_to_frame = {}
        # Frame ID to field name mapping
        self.frame_to_field = {}
        # All variations to frame ID mapping
        self.field_variations = {}
        
        for frame_id, info in self.id3_text_frames.items():
            # Add primary name
            primary = info["primary_name"]
            self.field_to_frame[primary] = frame_id
            self.frame_to_field[frame_id] = primary
            
            # Add all variations
            variations_list = []
            for variation in info["variations"]:
                normalized = variation.lower()
                variations_list.append(normalized)
                # Also add without spaces/underscores
                no_sep = normalized.replace(" ", "").replace("_", "")
                if no_sep != normalized:
                    variations_list.append(no_sep)
            
            self.field_variations[primary] = variations_list
    
    def normalize_field_name(self, user_input: str) -> Optional[str]:
        """Normalize user input to find matching ID3v2 frame"""
        if not user_input:
            return None
            
        # Basic normalization
        normalized = user_input.strip().lower()
        
        # Remove TXXX: prefix if present
        if normalized.startswith("txxx:"):
            normalized = normalized[5:]
        
        # Check if it's already a frame ID
        if user_input.upper() in self.id3_text_frames:
            return user_input.upper()
        
        # Check primary names
        if normalized in self.field_to_frame:
            return self.field_to_frame[normalized]
        
        # Check all variations
        for primary, variations in self.field_variations.items():
            if normalized in variations:
                return self.field_to_frame[primary]
            
            # Try without spaces/underscores
            no_sep = normalized.replace(" ", "").replace("_", "")
            if no_sep in variations:
                return self.field_to_frame[primary]
        
        # Try removing trailing 's' for plurals
        if normalized.endswith('s') and len(normalized) > 2:
            singular = normalized[:-1]
            if singular in self.field_to_frame:
                return self.field_to_frame[singular]
            
            # Check variations again with singular form
            for primary, variations in self.field_variations.items():
                if singular in variations:
                    return self.field_to_frame[primary]
        
        # No match found - would create TXXX frame
        return None
    
    def get_frame_info(self, frame_id: str) -> Optional[Dict[str, Any]]:
        """Get complete information about a frame"""
        return self.id3_text_frames.get(frame_id, None)
    
    def is_frame_supported(self, frame_id: str, version: str) -> bool:
        """Check if frame is supported in specific ID3v2 version"""
        frame_info = self.get_frame_info(frame_id)
        if frame_info:
            return version in frame_info["versions"]
        return False
    
    def detect_format(self, filepath: str) -> Tuple[Optional[File], str]:
        """
        Detect file format and return Mutagen file object
        
        Returns:
            Tuple of (Mutagen File object, format string)
        """
        try:
            audio_file = File(filepath)
            if audio_file is None:
                raise Exception("Unsupported file format")
            
            # Determine format type
            format_map = {
                MP3: 'mp3',
                OggVorbis: 'ogg',
                OggOpus: 'ogg',  # We use 'ogg' for both Vorbis and Opus
                FLAC: 'flac',
                MP4: 'mp4',
                ASF: 'asf',
                WavPack: 'wavpack',
                WAVE: 'wav'
            }
            
            format_type = 'unknown'
            for file_type, format_name in format_map.items():
                if isinstance(audio_file, file_type):
                    format_type = format_name
                    break
            
            return audio_file, format_type
            
        except Exception as e:
            logger.error(f"Error detecting format for {filepath}: {e}")
            return None, 'unknown'
    
    def read_metadata(self, filepath: str) -> Dict[str, Any]:
        """
        Read metadata from audio file using Mutagen
        
        Returns:
            Dictionary with normalized metadata: one text per standard field (several
            values joined with "; "), plus 'values': {field: list of the stored values}
        """
        audio_file, format_type = self.detect_format(filepath)
        if audio_file is None:
            raise Exception("Could not read file with Mutagen")
        
        metadata = {
            'title': '',
            'artist': '',
            'album': '',
            'albumartist': '',
            'date': '',
            'genre': '',
            'track': '',
            'disc': '',
            'composer': '',
            'format': format_type  # Include format information
        }
        values = {field: [] for field in metadata if field != 'format'}
        
        for field, field_values in self._read_standard_values(audio_file, format_type).items():
            # Normalize single spaces to empty strings for UI display
            metadata[field] = self._normalize_display_value(join_values(field_values))
            values[field] = field_values if metadata[field] else []
        
        metadata['values'] = values
        return metadata
    
    def read_existing_metadata(self, filepath: str) -> Dict[str, Any]:
        """
        Read only existing metadata fields from audio file using Mutagen
        
        Returns:
            Dictionary with only existing metadata fields (no empty defaults): one text
            per field, plus 'values': {field: list of the stored values}
        """
        audio_file, format_type = self.detect_format(filepath)
        if audio_file is None:
            raise Exception("Could not read file with Mutagen")
        
        metadata = {
            'format': format_type  # Include format information
        }
        values = {}
        
        for field, field_values in self._read_standard_values(audio_file, format_type).items():
            text = join_values(field_values)
            if text:  # Only include non-empty values
                # Normalize single spaces to empty strings for UI display
                metadata[field] = self._normalize_display_value(text)
                values[field] = field_values if metadata[field] else []
        
        metadata['values'] = values
        return metadata
    
    def _read_standard_values(self, audio_file, format_type: str) -> Dict[str, List[str]]:
        """
        The stored values of the standard fields the file contains, as lists.
        Track and disc are single: the first value (for MP4, its number part).
        """
        found = {}
        tag_map = self.tag_mappings.get(format_type, {})
        
        for field, tag_name in tag_map.items():
            if isinstance(audio_file, (MP3, WAVE)):
                # ID3 tags (WAV uses ID3 tags in Mutagen)
                tags = audio_file.tags
                if tags is None or tag_name not in tags:
                    continue
                field_values = self._id3_values(tags[tag_name])
            
            elif isinstance(audio_file, (OggVorbis, OggOpus, FLAC)):
                # Vorbis comments; FLAC uses lowercase
                if format_type == 'flac':
                    tag_name = tag_name.lower()
                if tag_name not in audio_file:
                    continue
                field_values = self._vorbis_values(audio_file[tag_name])
            
            elif isinstance(audio_file, MP4):
                if tag_name not in audio_file:
                    continue
                value = audio_file[tag_name]
                if field in ('track', 'disc'):
                    # (number, total) tuples: the number is shown
                    first = value[0] if isinstance(value, list) and value else value
                    if isinstance(first, tuple):
                        first = str(first[0]) if first and first[0] else ''
                    field_values = [str(first)] if first != [] else []
                else:
                    field_values = self._mp4_values(value)
            
            elif isinstance(audio_file, ASF):
                if tag_name not in audio_file:
                    continue
                field_values = self._asf_values(audio_file[tag_name])
            
            elif isinstance(audio_file, WavPack):
                if tag_name not in audio_file:
                    continue
                field_values = self._apev2_values(audio_file[tag_name])
            
            else:
                continue
            
            if field in ('track', 'disc'):
                field_values = field_values[:1]
            found[field] = field_values
        
        return found
    
    # One helper per tag family: every value a tag holds, as a list of strings
    
    def _id3_values(self, frame) -> List[str]:
        """Values of an ID3 frame. A text frame holds a list of strings."""
        text = getattr(frame, 'text', None)
        if text is None:
            return [str(frame)]
        if isinstance(text, str):
            # Frames with one text, not a list (unsynchronised lyrics)
            return [text]
        return [str(item) for item in text]
    
    def _vorbis_values(self, value) -> List[str]:
        """Values of a Vorbis comment (FLAC, OGG, Opus): the comment may be repeated."""
        if isinstance(value, list):
            return [str(item) for item in value]
        return [str(value)]
    
    def _mp4_values(self, value) -> List[str]:
        """Values of an MP4 atom. Raises UnicodeDecodeError for a freeform atom that is not text."""
        items = value if isinstance(value, list) else [value]
        return [item.decode('utf-8') if isinstance(item, bytes) else str(item) for item in items]
    
    def _asf_values(self, value) -> List[str]:
        """Values of an ASF (WMA) attribute: the attribute may be repeated."""
        items = value if isinstance(value, list) else [value]
        return [str(item.value) if hasattr(item, 'value') else str(item) for item in items]
    
    def _apev2_values(self, value) -> List[str]:
        """Values of an APEv2 (WavPack) item: a text item is one string with NUL between its values."""
        if isinstance(value, APETextValue):
            return list(value)
        if isinstance(value, list):
            return [str(item) for item in value]
        return [str(value)]
    
    def _is_vorbis_format(self, audio_file) -> bool:
        """Check if audio file uses Vorbis Comments"""
        from mutagen.flac import FLAC
        from mutagen.oggvorbis import OggVorbis
        from mutagen.oggopus import OggOpus
        return isinstance(audio_file, (OggVorbis, OggOpus, FLAC))
    
    def _normalize_display_value(self, value: str) -> str:
        """Convert single space to empty string for UI display"""
        return '' if value == ' ' else value
    
    def _as_value_list(self, value) -> List[str]:
        """A value to write, given as one text or as a list of texts, as a list of strings."""
        if value is None or value == '':
            return []
        if isinstance(value, (list, tuple)):
            return ['' if item is None else str(item) for item in value]
        return [str(value)]
    
    def _values_for_write(self, field: str, value) -> List[str]:
        """
        The list write_metadata() stores for a field: composer text normalized per
        value, and the one-space placeholder when there is nothing to store.
        """
        values = self._as_value_list(value)
        if field == 'composer':
            values = [self.normalize_composer_text(item) for item in values]
        if not any(values):
            return [' ']
        return values
    
    def _is_own_tag(self, audio_file, field: str) -> bool:
        """
        Whether a field name is that of a tag the file holds which is neither one of the
        standard fields nor a custom field: an ID3 frame that is not a plain text frame
        (a comment COMM::eng, lyrics USLT::eng), an MP4 atom other than a
        freeform one (the comment atom), an ASF attribute without WM/ (Copyright).
        Such a tag is written where it is; treated as a custom field its value would
        go to a new tag of that name (TXXX:COMM::eng) and the tag itself stay as it was.
        """
        tags = getattr(audio_file, 'tags', None)
        if tags is None or field not in tags:
            return False
        if isinstance(audio_file, (MP3, WAVE)):
            # Plain text frames (TPUB, TXXX:...) are written by frame ID below
            return not (field.startswith('T') and isinstance(tags[field], TextFrame))
        if isinstance(audio_file, MP4):
            return not field.startswith('----:')
        if isinstance(audio_file, ASF):
            return not field.startswith('WM/')
        return False
    
    def _write_own_tag(self, audio_file, key: str, values: List[str]) -> None:
        """
        Give a tag the file holds (see _is_own_tag) new values, in place.
        
        Raises:
            RuntimeError: If the tag does not hold text (or, in an MP4 atom, numbers):
                such a tag cannot be edited
        """
        tags = audio_file.tags
        if isinstance(audio_file, (MP3, WAVE)):
            frame = tags[key]
            text = getattr(frame, 'text', None)
            if isinstance(text, str):
                # One text, not a list (lyrics)
                frame.text = join_values(values)
            elif isinstance(text, list) and all(isinstance(item, str) for item in text):
                frame.text = list(values)
            else:
                # Also a URL frame: its address is part of the name the frame goes by
                # (WOAR:http://...), so history and the page would lose track of it
                raise RuntimeError(f"The field {key} cannot be edited")
            if hasattr(frame, 'encoding'):
                frame.encoding = 3  # UTF-8, as for every frame the app writes
        elif isinstance(audio_file, MP4):
            current = tags[key]
            if isinstance(current, list) and all(isinstance(item, str) for item in current):
                tags[key] = list(values)
            elif isinstance(current, list) and current and all(isinstance(item, int) and not isinstance(item, bool) for item in current):
                try:
                    tags[key] = [int(item.strip()) for item in values]
                except ValueError:
                    raise RuntimeError(f"The field {key} must be a number in this format")
            else:
                raise RuntimeError(f"The field {key} cannot be edited")
        elif isinstance(audio_file, ASF):
            if not all(isinstance(item, ASFUnicodeAttribute) for item in tags[key]):
                raise RuntimeError(f"The field {key} cannot be edited")
            tags[key] = list(values)
    
    def write_metadata(self, filepath: str, metadata: Dict[str, Union[str, List[str]]], 
                      preserve_other_tags: bool = True) -> bool:
        """
        Write metadata to audio file using Mutagen
        
        Args:
            filepath: Path to audio file
            metadata: Dictionary of metadata to write. A value is one text or a list
                of texts; a list is stored as several values, the native way of each
                format. The values replace all the values the field held.
            preserve_other_tags: Whether to preserve existing tags not in metadata dict
            
        Returns:
            bool: True once the file has been saved
            
        Raises:
            Exception: If the file cannot be opened or the tags cannot be written
        """
        try:
            
            audio_file, format_type = self.detect_format(filepath)
            if audio_file is None:
                raise Exception("Could not open file with Mutagen")
            
            
            # Get the appropriate tag mapping
            tag_map = self.tag_mappings.get(format_type, {})
            
            # Separate standard fields from custom fields
            standard_fields = {}
            custom_fields = {}
            own_tags = {}   # tags of the file's own format that are written in place (see _is_own_tag)
        
            for field, value in metadata.items():
                if field in tag_map:
                    # Existing standard field
                    standard_fields[field] = value
                elif self._is_own_tag(audio_file, field):
                    own_tags[field] = value
                elif isinstance(audio_file, (MP3, WAVE)):
                    # For ID3-based formats, check additional mappings
                    frame_id = self.normalize_field_name(field)
                    if frame_id:
                        # Field name maps to standard frame
                        standard_fields[frame_id] = value
                    elif field.upper() in self.id3_text_frames:
                        # Direct frame ID
                        standard_fields[field.upper()] = value
                    elif field.startswith('T') and len(field) == 4 and field[1:].isupper():
                        # Looks like an ID3 frame ID
                        standard_fields[field] = value
                    elif field.startswith('TXXX:'):
                        # This is a direct TXXX frame reference (e.g., from history)
                        # Extract the actual field name and treat as custom field
                        actual_field_name = field[5:]  # Remove 'TXXX:' prefix
                        custom_fields[actual_field_name] = value
                    else:
                        # True custom field
                        custom_fields[field] = value
                else:
                    # Non-ID3 format custom field
                    custom_fields[field] = value
            
            
            # From here on every value is a list of strings: composer text normalized,
            # and the one-space placeholder for a field that is to be empty (an empty
            # tag would be dropped on save)
            standard_fields = {field: self._values_for_write(field, value) for field, value in standard_fields.items()}
            custom_fields = {field: self._values_for_write(field, value) for field, value in custom_fields.items()}
            
            for field, value in own_tags.items():
                self._write_own_tag(audio_file, field, self._values_for_write(field, value))
            
            # Special handling for different formats
            if isinstance(audio_file, MP3):
                # Initialize ID3 tags if needed
                if audio_file.tags is None:
                    audio_file.add_tags()
                
                # Update standard tags
                for field, value in standard_fields.items():
                    if field in ['art', 'removeArt']:
                        continue
                    
                    tag_name = tag_map.get(field)
                    if not tag_name:
                        continue
                    
                    
                    # Create appropriate ID3 frames
                    if tag_name == 'TPE1':
                        audio_file.tags[tag_name] = TPE1(encoding=3, text=value)
                    elif tag_name == 'TPE2':
                        audio_file.tags[tag_name] = TPE2(encoding=3, text=value)
                    elif tag_name == 'TIT2':
                        audio_file.tags[tag_name] = TIT2(encoding=3, text=value)
                    elif tag_name == 'TALB':
                        audio_file.tags[tag_name] = TALB(encoding=3, text=value)
                    elif tag_name == 'TDRC':
                        audio_file.tags[tag_name] = TDRC(encoding=3, text=value)
                    elif tag_name == 'TCON':
                        audio_file.tags[tag_name] = TCON(encoding=3, text=value)
                    elif tag_name == 'TRCK':
                        audio_file.tags[tag_name] = TRCK(encoding=3, text=value)
                    elif tag_name == 'TPOS':
                        audio_file.tags[tag_name] = TPOS(encoding=3, text=value)
                    elif tag_name == 'TCOM':
                        audio_file.tags[tag_name] = TCOM(encoding=3, text=value)
                
                # Handle all other standard ID3 frames dynamically
                for frame_id, value in standard_fields.items():
                    # Skip the fields the loop above has written; they are keyed by
                    # field name ('title'), everything left here by frame ID ('TIT2', 'TBPM')
                    if frame_id in tag_map:
                        continue
                    
                    # Skip special fields
                    if frame_id in ['art', 'removeArt']:
                        continue
                    
                    # Use Frames registry to create the appropriate frame
                    frame_class = Frames.get(frame_id)
                    if frame_class:
                        # Check if it's a text frame by checking if it starts with 'T' (except TXXX)
                        if frame_id.startswith('T') and frame_id != 'TXXX':
                            # This is likely a text frame
                            try:
                                audio_file.tags[frame_id] = frame_class(encoding=3, text=value)
                            except Exception as e:
                                logger.warning(f"Failed to create frame {frame_id}: {e}")
                        else:
                            logger.warning(f"Frame {frame_id} is not a text frame, skipping")
                    else:
                        logger.warning(f"Unknown frame ID: {frame_id}")
                
                # Handle custom fields using TXXX frames
                for field, value in custom_fields.items():
                    if field in ['art', 'removeArt']:
                        continue
                        
                    # Create TXXX frame key
                    txxx_key = f'TXXX:{field}'
                    
                    # Add or update TXXX frame
                    audio_file.tags[txxx_key] = TXXX(
                        encoding=3,  # UTF-8
                        desc=field,
                        text=value
                    )
            
            elif isinstance(audio_file, (OggVorbis, OggOpus, FLAC)):
                # Vorbis comments - handle standard fields
                for field, value in standard_fields.items():
                    if field in ['art', 'removeArt']:
                        continue
                    
                    tag_name = tag_map.get(field)
                    if not tag_name:
                        continue
                    
                    # FLAC uses lowercase
                    if isinstance(audio_file, FLAC):
                        tag_name = tag_name.lower()
                    
                    # A repeated comment per value. (An empty comment would be removed by
                    # Mutagen on save: the list holds the space placeholder instead.)
                    audio_file[tag_name] = value
                
                # Handle custom fields - Vorbis comments are flexible
                for field, value in custom_fields.items():
                    if field in ['art', 'removeArt']:
                        continue
                    
                    # Use uppercase for consistency
                    field_key = field.upper()
                    
                    audio_file[field_key] = value
            
            elif isinstance(audio_file, MP4):
                # MP4 atoms - handle standard fields
                for field, value in standard_fields.items():
                    if field in ['art', 'removeArt']:
                        continue
                    
                    atom = tag_map.get(field)
                    if not atom:
                        continue
                    
                    # Track and disc are number pairs in MP4, not text: an empty value
                    # removes the atom (there is no placeholder for it), anything else
                    # must be a number or number/total
                    if field in ('track', 'disc'):
                        text = value[0].strip()
                        if not text:
                            if audio_file.tags is not None and atom in audio_file.tags:
                                del audio_file.tags[atom]
                            continue
                        try:
                            parts = text.split('/')
                            number = int(parts[0])
                            total = int(parts[1]) if len(parts) > 1 and parts[1].strip() else 0
                            if len(parts) > 2 or number < 0 or total < 0:
                                raise ValueError(text)
                        except ValueError:
                            label = 'Track number' if field == 'track' else 'Disc number'
                            # Not a ValueError: the routes report that as an invalid path
                            raise RuntimeError(f"{label} must be a number such as 3 or 3/12 in this format")
                        audio_file[atom] = [(number, total)]
                        continue
                    
                    audio_file[atom] = value
                
                # Handle custom fields using freeform atoms
                for field, value in custom_fields.items():
                    if field in ['art', 'removeArt']:
                        continue
                    
                    # Use freeform atoms for custom fields
                    if field.startswith('----:'):
                        key = field  # Already has the prefix
                    else:
                        key = f"----:com.apple.iTunes:{field}"
                    
                    # MP4 freeform atoms store bytes
                    audio_file[key] = [item.encode('utf-8') for item in value]
            
            elif isinstance(audio_file, ASF):
                # WMA/ASF - handle standard fields
                for field, value in standard_fields.items():
                    if field in ['art', 'removeArt']:
                        continue
                    
                    tag_name = tag_map.get(field)
                    if not tag_name:
                        continue
                    
                    audio_file[tag_name] = value
                
                # Handle custom fields - ASF uses WM/ prefix for extended attributes
                for field, value in custom_fields.items():
                    if field in ['art', 'removeArt']:
                        continue
                    
                    # ASF uses WM/ prefix for extended attributes
                    field_key = f"WM/{field}" if not field.startswith('WM/') else field
                    
                    audio_file[field_key] = value
            
            elif isinstance(audio_file, WAVE):
                # WAV uses ID3 tags in Mutagen
                if audio_file.tags is None:
                    audio_file.add_tags()
                
                # WAV files use ID3 tags, so handle them like MP3 - standard fields
                for field, value in standard_fields.items():
                    if field in ['art', 'removeArt']:
                        continue
                    
                    tag_name = tag_map.get(field)
                    if not tag_name:
                        continue
                    
                    # Create appropriate ID3 frames (same as MP3)
                    if tag_name == 'TPE1':
                        audio_file.tags[tag_name] = TPE1(encoding=3, text=value)
                    elif tag_name == 'TPE2':
                        audio_file.tags[tag_name] = TPE2(encoding=3, text=value)
                    elif tag_name == 'TIT2':
                        audio_file.tags[tag_name] = TIT2(encoding=3, text=value)
                    elif tag_name == 'TALB':
                        audio_file.tags[tag_name] = TALB(encoding=3, text=value)
                    elif tag_name == 'TDRC':
                        audio_file.tags[tag_name] = TDRC(encoding=3, text=value)
                    elif tag_name == 'TCON':
                        audio_file.tags[tag_name] = TCON(encoding=3, text=value)
                    elif tag_name == 'TRCK':
                        audio_file.tags[tag_name] = TRCK(encoding=3, text=value)
                    elif tag_name == 'TPOS':
                        audio_file.tags[tag_name] = TPOS(encoding=3, text=value)
                    elif tag_name == 'TCOM':
                        audio_file.tags[tag_name] = TCOM(encoding=3, text=value)
                
                # Handle all other standard ID3 frames dynamically (same as MP3)
                for frame_id, value in standard_fields.items():
                    # Skip the fields the loop above has written; they are keyed by
                    # field name ('title'), everything left here by frame ID ('TIT2', 'TBPM')
                    if frame_id in tag_map:
                        continue
                    
                    # Skip special fields
                    if frame_id in ['art', 'removeArt']:
                        continue
                    
                    # Use Frames registry to create the appropriate frame
                    frame_class = Frames.get(frame_id)
                    if frame_class:
                        # Check if it's a text frame by checking if it starts with 'T' (except TXXX)
                        if frame_id.startswith('T') and frame_id != 'TXXX':
                            # This is likely a text frame
                            try:
                                audio_file.tags[frame_id] = frame_class(encoding=3, text=value)
                            except Exception as e:
                                logger.warning(f"Failed to create frame {frame_id}: {e}")
                        else:
                            logger.warning(f"Frame {frame_id} is not a text frame, skipping")
                    else:
                        logger.warning(f"Unknown frame ID: {frame_id}")
                
                # Handle custom fields using TXXX frames (same as MP3)
                for field, value in custom_fields.items():
                    if field in ['art', 'removeArt']:
                        continue
                        
                    # Create TXXX frame key
                    txxx_key = f'TXXX:{field}'
                    
                    # Add or update TXXX frame
                    audio_file.tags[txxx_key] = TXXX(
                        encoding=3,  # UTF-8
                        desc=field,
                        text=value
                    )
            
            elif isinstance(audio_file, WavPack):
                # WavPack uses APEv2 tags - handle standard fields
                for field, value in standard_fields.items():
                    if field in ['art', 'removeArt']:
                        continue
                    
                    tag_name = tag_map.get(field)
                    if not tag_name:
                        continue
                    
                    audio_file[tag_name] = value
                
                # Handle custom fields - APEv2 tags are straightforward
                for field, value in custom_fields.items():
                    if field in ['art', 'removeArt']:
                        continue
                    
                    audio_file[field] = value
            
            # M4B Audiobook Format Handling
            # M4B files require special treatment:
            # - stik=2 identifies the file as an audiobook (required for iTunes/Apple Books)
            # - pgap=True enables gapless playback (important for continuous narration)
            # - aART field is conventionally used for narrator (not album artist)
            # - TV show atoms (tvsh, tves, tvnn) are repurposed for book series metadata
            if isinstance(audio_file, MP4) and filepath.lower().endswith('.m4b'):
                try:
                    changes_made = []
                    current_stik = audio_file.get('stik', [0])[0]
                    if current_stik != 2:
                        audio_file['stik'] = [2]  # Media type: Audiobook
                        changes_made.append(f'set stik=2 (was {current_stik})')
                    if not audio_file.get('pgap'):
                        audio_file['pgap'] = True  # Enable gapless playback
                        changes_made.append('enabled gapless playback')
                    if changes_made:
                        logger.info(f"M4B audiobook adjustments for {filepath}: {', '.join(changes_made)}")
                except Exception as e:
                    logger.warning(f"Failed to set audiobook properties: {e}")
                    # Continue with save anyway
            
            # Save the file
            audio_file.save()
            return True
        except Exception as e:
            logger.error(f"Error writing metadata to {filepath}: {e}")
            raise
    
    def get_album_art(self, filepath: str) -> Optional[str]:
        """
        Extract album art from audio file
        
        Returns:
            Base64-encoded image data or None
        """
        audio_file, format_type = self.detect_format(filepath)
        if audio_file is None:
            return None
        
        return self._album_art_of(audio_file)
    
    def _album_art_of(self, audio_file) -> Optional[str]:
        """Album art of a file that is already open: base64-encoded image data or None"""
        try:
            if isinstance(audio_file, MP3):
                # Look for APIC frames
                for key in audio_file.tags.keys():
                    if key.startswith('APIC'):
                        apic = audio_file.tags[key]
                        return base64.b64encode(apic.data).decode('utf-8')
            
            elif isinstance(audio_file, (OggVorbis, OggOpus)):
                # Check for METADATA_BLOCK_PICTURE
                if 'METADATA_BLOCK_PICTURE' in audio_file:
                    # It's already base64 encoded in the file
                    picture_data = audio_file['METADATA_BLOCK_PICTURE'][0]
                    # Decode the base64 METADATA_BLOCK_PICTURE
                    try:
                        picture_block = base64.b64decode(picture_data)
                        # Parse the picture block to get the actual image data
                        pic_type, mime_type, image_data = self._parse_flac_picture_block(picture_block)
                        return base64.b64encode(image_data).decode('utf-8')
                    except:
                        logger.warning("Failed to parse METADATA_BLOCK_PICTURE")
                        return None
            
            elif isinstance(audio_file, FLAC):
                # FLAC stores pictures differently
                if audio_file.pictures:
                    return base64.b64encode(audio_file.pictures[0].data).decode('utf-8')
            
            elif isinstance(audio_file, MP4):
                # MP4 cover art
                if 'covr' in audio_file:
                    covers = audio_file['covr']
                    if covers:
                        return base64.b64encode(bytes(covers[0])).decode('utf-8')
            
            elif isinstance(audio_file, ASF):
                # WMA album art
                for key in audio_file.keys():
                    if 'WM/Picture' in key:
                        picture_data = audio_file[key][0]
                        if hasattr(picture_data, 'value'):
                            # Parse ASF picture structure
                            # Format: Type(1) + Mime Length(4) + Mime + Desc Length(4) + Desc + Data
                            data = picture_data.value
                            offset = 1  # Skip picture type
                            mime_len = int.from_bytes(data[offset:offset+4], 'little')
                            offset += 4 + mime_len
                            desc_len = int.from_bytes(data[offset:offset+4], 'little')
                            offset += 4 + desc_len
                            image_data = data[offset:]
                            return base64.b64encode(image_data).decode('utf-8')
            
            elif isinstance(audio_file, (WAVE, WavPack)):
                # WAV and WavPack don't support embedded album art
                return None
            
        except Exception as e:
            logger.error(f"Error extracting album art: {e}")
        
        return None
    
    def write_album_art(self, filepath: str, art_data: str, mime_type: str = None) -> None:
        """
        Write album art to audio file
        
        Args:
            filepath: Path to audio file
            art_data: Base64-encoded image data (may include data URI prefix)
            mime_type: MIME type of the image (will be detected if not provided)
        """
        audio_file, format_type = self.detect_format(filepath)
        if audio_file is None:
            raise Exception("Could not open file with Mutagen")
        
        # Check if format supports album art
        base_format = os.path.splitext(filepath)[1].lstrip('.')
        if base_format in FORMAT_METADATA_CONFIG.get('no_embedded_art', []):
            logger.warning(f"Format {base_format} does not support embedded album art")
            return
        
        # Decode the image data
        if ',' in art_data:
            # Remove data URI prefix
            image_data = base64.b64decode(art_data.split(',')[1])
        else:
            image_data = base64.b64decode(art_data)
        
        # Detect MIME type if not provided
        if not mime_type:
            mime_type = self._detect_mime_type(image_data)
        
        if isinstance(audio_file, MP3):
            # Remove existing APIC frames
            audio_file.tags.delall('APIC')
            # Add new APIC frame
            audio_file.tags.add(
                APIC(
                    encoding=3,  # UTF-8
                    mime=mime_type,
                    type=PictureType.COVER_FRONT,
                    desc='Cover',
                    data=image_data
                )
            )
        
        elif isinstance(audio_file, (OggVorbis, OggOpus)):
            # Create METADATA_BLOCK_PICTURE
            picture_block = self._create_flac_picture_block(
                image_data, mime_type, pic_type=3, description=""
            )
            # Encode to base64 and set
            audio_file['METADATA_BLOCK_PICTURE'] = [base64.b64encode(picture_block).decode('ascii')]
        
        elif isinstance(audio_file, FLAC):
            # Clear existing pictures
            audio_file.clear_pictures()
            # Create and add picture
            picture = Picture()
            picture.type = PictureType.COVER_FRONT
            picture.mime = mime_type
            picture.desc = 'Cover'
            picture.data = image_data
            audio_file.add_picture(picture)
        
        elif isinstance(audio_file, MP4):
            # Determine format based on MIME type
            if mime_type == 'image/jpeg':
                cover_format = MP4Cover.FORMAT_JPEG
            elif mime_type == 'image/png':
                cover_format = MP4Cover.FORMAT_PNG
            else:
                cover_format = MP4Cover.FORMAT_JPEG  # Default
            
            audio_file['covr'] = [MP4Cover(image_data, imageformat=cover_format)]
        
        elif isinstance(audio_file, ASF):
            # Build WM/Picture structure
            import struct
            picture_data = bytearray()
            picture_data.append(3)  # Picture type (front cover)
            
            mime_bytes = mime_type.encode('utf-16-le')
            picture_data.extend(struct.pack('<I', len(mime_bytes)))
            picture_data.extend(mime_bytes)
            
            desc_bytes = 'Cover'.encode('utf-16-le')
            picture_data.extend(struct.pack('<I', len(desc_bytes)))
            picture_data.extend(desc_bytes)
            
            picture_data.extend(image_data)
            
            # Remove existing pictures
            keys_to_remove = [k for k in audio_file.keys() if 'WM/Picture' in k]
            for key in keys_to_remove:
                del audio_file[key]
            
            # Add new picture
            from mutagen.asf import ASFByteArrayAttribute
            audio_file['WM/Picture'] = ASFByteArrayAttribute(bytes(picture_data))
        
        elif isinstance(audio_file, (WAVE, WavPack)):
            # WAV and WavPack don't support embedded album art
            logger.warning(f"{type(audio_file).__name__} format does not support embedded album art")
            return
        
        # Save the file
        audio_file.save()
    
    def remove_album_art(self, filepath: str) -> None:
        """Remove all album art from audio file"""
        audio_file, format_type = self.detect_format(filepath)
        if audio_file is None:
            raise Exception("Could not open file with Mutagen")
        
        if isinstance(audio_file, MP3):
            # Remove all APIC frames
            audio_file.tags.delall('APIC')
        
        elif isinstance(audio_file, (OggVorbis, OggOpus)):
            # Remove METADATA_BLOCK_PICTURE
            if 'METADATA_BLOCK_PICTURE' in audio_file:
                del audio_file['METADATA_BLOCK_PICTURE']
        
        elif isinstance(audio_file, FLAC):
            # Clear all pictures
            audio_file.clear_pictures()
        
        elif isinstance(audio_file, MP4):
            # Remove cover atom
            if 'covr' in audio_file:
                del audio_file['covr']
        
        elif isinstance(audio_file, ASF):
            # Remove WM/Picture tags
            keys_to_remove = [k for k in audio_file.keys() if 'WM/Picture' in k]
            for key in keys_to_remove:
                del audio_file[key]
        
        elif isinstance(audio_file, (WAVE, WavPack)):
            # WAV and WavPack don't support embedded album art
            pass
        
        # Save the file
        audio_file.save()
    
    def _detect_mime_type(self, image_data: bytes) -> str:
        """Detect MIME type from image data"""
        if image_data[:2] == b'\xff\xd8':
            return 'image/jpeg'
        elif image_data[:8] == b'\x89PNG\r\n\x1a\n':
            return 'image/png'
        elif image_data[:4] == b'GIF8':
            return 'image/gif'
        elif image_data[:4] == b'RIFF' and image_data[8:12] == b'WEBP':
            return 'image/webp'
        else:
            return 'image/jpeg'  # Default
    
    def _create_flac_picture_block(self, image_data: bytes, mime_type: str,
                                  pic_type: int = 3, description: str = "") -> bytes:
        """
        Create FLAC METADATA_BLOCK_PICTURE structure
        Used for OGG Vorbis/Opus and FLAC
        """
        import struct
        
        # Encode strings
        mime_bytes = mime_type.encode('utf-8')
        desc_bytes = description.encode('utf-8')
        
        # Build the picture block
        data = bytearray()
        
        # Picture type (32-bit big-endian)
        data.extend(struct.pack('>I', pic_type))
        
        # MIME type length and string
        data.extend(struct.pack('>I', len(mime_bytes)))
        data.extend(mime_bytes)
        
        # Description length and string
        data.extend(struct.pack('>I', len(desc_bytes)))
        data.extend(desc_bytes)
        
        # Width, Height, Color depth, Colors used (all 0)
        data.extend(struct.pack('>IIII', 0, 0, 0, 0))
        
        # Picture data length and data
        data.extend(struct.pack('>I', len(image_data)))
        data.extend(image_data)
        
        return bytes(data)
    
    def _parse_flac_picture_block(self, data: bytes) -> Tuple[int, str, bytes]:
        """Parse FLAC METADATA_BLOCK_PICTURE structure"""
        import struct
        
        if len(data) < 32:
            raise ValueError("Invalid picture block: too short")
        
        offset = 0
        
        # Picture type
        pic_type = struct.unpack('>I', data[offset:offset+4])[0]
        offset += 4
        
        # MIME type length and string
        mime_len = struct.unpack('>I', data[offset:offset+4])[0]
        offset += 4
        mime_type = data[offset:offset+mime_len].decode('utf-8', errors='replace')
        offset += mime_len
        
        # Description length and string
        desc_len = struct.unpack('>I', data[offset:offset+4])[0]
        offset += 4
        offset += desc_len  # Skip description
        
        # Skip dimensions (4 x 4 bytes)
        offset += 16
        
        # Picture data length and data
        pic_len = struct.unpack('>I', data[offset:offset+4])[0]
        offset += 4
        pic_data = data[offset:offset+pic_len]
        
        return pic_type, mime_type, pic_data
    
    def discover_all_metadata(self, filepath: str) -> Dict[str, Dict[str, Any]]:
        """
        Discover ALL metadata fields from an audio file.
        
        Returns a dictionary with field information including:
        - field_name: The metadata field identifier
        - display_name: Human-readable field name
        - value: The field value (or indicator for unmanageable content);
          several values are joined with "; "
        - values: The list of stored values
        - is_editable: Whether the field can be edited
        - field_type: 'text', 'binary', 'oversized'
        """
        try:
            audio_file, format_type = self.detect_format(filepath)
            if audio_file is None:
                logger.error(f"Could not read file: {filepath}")
                return {}
            
            return self._discover_fields(audio_file)
            
        except Exception as e:
            logger.error(f"Error discovering metadata for {filepath}: {e}")
            return {}
    
    def _discover_fields(self, audio_file) -> Dict[str, Dict[str, Any]]:
        """The fields discover_all_metadata() reports, from a file that is already open"""
        discovered_fields = {}
        
        # Handle different format types
        if isinstance(audio_file, MP3):
            if hasattr(audio_file, 'tags') and audio_file.tags:
                discovered_fields = self._discover_id3_fields(audio_file.tags)
        elif isinstance(audio_file, (FLAC, OggVorbis, OggOpus)):
            discovered_fields = self._discover_vorbis_fields(audio_file)
        elif isinstance(audio_file, MP4):
            discovered_fields = self._discover_mp4_fields(audio_file)
        elif isinstance(audio_file, ASF):
            discovered_fields = self._discover_asf_fields(audio_file)
        elif isinstance(audio_file, WavPack):
            discovered_fields = self._discover_apev2_fields(audio_file)
        elif isinstance(audio_file, WAVE):
            if hasattr(audio_file, 'tags') and audio_file.tags:
                discovered_fields = self._discover_id3_fields(audio_file.tags)
        
        return discovered_fields
    
    def read_all(self, filepath: str, with_art: bool = False) -> Dict[str, Any]:
        """
        Everything the app reads from a file's tags, with the file opened once. For
        operations over many files, where three or four opens per file add up.
        
        Returns:
            {
              'format': format type ('mp3', 'flac', 'ogg', 'mp4', 'asf', 'wavpack', 'wav'),
              'standard': {field: list of values} for the standard fields the file
                  contains, as read_existing_metadata() reports them (an empty field
                  kept with the one-space placeholder has the list []),
              'fields': the other fields, as discover_all_metadata() reports them,
              'art': base64 image data or None (only with with_art; read as it is,
                  damaged album art is not repaired here)
            }
        
        Raises:
            Exception: If the file cannot be read
        """
        audio_file, format_type = self.detect_format(filepath)
        if audio_file is None:
            raise Exception("Could not read file with Mutagen")
        
        standard = {}
        for field, field_values in self._read_standard_values(audio_file, format_type).items():
            text = join_values(field_values)
            if text:
                standard[field] = field_values if self._normalize_display_value(text) else []
        
        result = {
            'format': format_type,
            'standard': standard,
            'fields': self._discover_fields(audio_file)
        }
        if with_art:
            result['art'] = self._album_art_of(audio_file)
        return result
    
    def _discover_id3_fields(self, tags) -> Dict[str, Dict[str, Any]]:
        """Discover all ID3 frames"""
        fields = {}
        
        # Only exclude the basic fields that are shown in the main UI
        # We want to show extended standard frames like TPUB in the extended fields section
        standard_frame_ids = set(self.tag_mappings.get('mp3', {}).values())
        # Also exclude version-specific date/time frames that are handled specially
        standard_frame_ids.update(['TYER', 'TDAT', 'TIME'])  # ID3v2.3 date/time frames
        
        for frame_id, frame in tags.items():
            # Skip standard fields to avoid duplicates
            if frame_id in standard_frame_ids:
                continue
            
            # Skip APIC frames (album art) since they're handled separately
            if frame_id.startswith('APIC'):
                continue
                
            field_info = {
                'field_name': frame_id,
                'display_name': self._get_id3_display_name(frame_id),
                'is_editable': True,
                'field_type': 'text'
            }
            
            # Handle different frame types
            if hasattr(frame, 'text'):
                # Text frames (TXXX included) can hold several values
                field_info['values'] = self._id3_values(frame)
                field_info['value'] = join_values(field_info['values'])
            elif frame_id.startswith('APIC') or hasattr(frame, 'data'):
                field_info['value'] = 'Unsupported Content type'
                field_info['values'] = []
                field_info['is_editable'] = False
                field_info['field_type'] = 'binary'
            else:
                field_info['value'] = str(frame)
                field_info['values'] = [field_info['value']]
            
            # Validate before adding
            if not self._is_valid_field(frame_id, field_info.get('value', '')):
                continue
                
            fields[frame_id] = field_info
        
        return fields
    
    def _discover_vorbis_fields(self, audio_file) -> Dict[str, Dict[str, Any]]:
        """Discover all Vorbis comment fields"""
        fields = {}
        
        # Define standard Vorbis field names that should be excluded (case-insensitive)
        standard_field_names = {
            'title', 'artist', 'album', 'albumartist', 'date', 'genre', 
            'tracknumber', 'discnumber', 'composer',
            # Also check uppercase versions
            'TITLE', 'ARTIST', 'ALBUM', 'ALBUMARTIST', 'DATE', 'GENRE',
            'TRACKNUMBER', 'DISCNUMBER', 'COMPOSER'
        }
        
        for field_name, value in audio_file.items():
            # Skip standard fields to avoid duplicates
            if field_name in standard_field_names:
                continue
            
            # Skip album art field
            if field_name == 'METADATA_BLOCK_PICTURE':
                continue
            
            # Additional check for case variations
            if field_name.upper() == 'METADATA_BLOCK_PICTURE':
                continue
                
            field_info = {
                'field_name': field_name,
                'display_name': field_name.title().replace('_', ' '),
                'is_editable': True,
                'field_type': 'text'
            }
            
            # A Vorbis comment can be repeated: several values
            field_info['values'] = self._vorbis_values(value)
            field_info['value'] = join_values(field_info['values'])
            
            # Validate before adding
            if not self._is_valid_field(field_name, field_info.get('value', '')):
                continue
            
            fields[field_name] = field_info
        
        return fields
    
    def _discover_mp4_fields(self, audio_file) -> Dict[str, Dict[str, Any]]:
        """Discover all MP4 atom fields"""
        fields = {}
        
        # Define standard MP4 atoms that should be excluded
        standard_atoms = {'\xa9nam', '\xa9ART', '\xa9alb', 'aART', '\xa9day', '\xa9gen', 'trkn', 'disk', '\xa9wrt'}
        
        for atom, value in audio_file.items():
            # Skip standard fields to avoid duplicates
            if atom in standard_atoms:
                continue
            
            # Skip album art atom
            if atom == 'covr':
                continue
                
            field_info = {
                'field_name': atom,
                'display_name': self._get_mp4_display_name(atom),
                'is_editable': True,
                'field_type': 'text'
            }
            
            # Handle different value types
            if isinstance(value, list) and value:
                if isinstance(value[0], tuple):
                    # Track/disc numbers
                    field_info['value'] = str(value[0][0]) if value[0][0] else ''
                    field_info['values'] = [field_info['value']]
                else:
                    # Text, or freeform atoms (bytes) that hold text; an atom can hold several values
                    try:
                        field_info['values'] = self._mp4_values(value)
                        field_info['value'] = join_values(field_info['values'])
                    except UnicodeDecodeError:
                        field_info['value'] = 'Unsupported Content type'
                        field_info['values'] = []
                        field_info['is_editable'] = False
                        field_info['field_type'] = 'binary'
            else:
                field_info['value'] = str(value)
                field_info['values'] = [] if isinstance(value, list) else [field_info['value']]
            
            # Validate before adding
            if not self._is_valid_field(atom, field_info.get('value', '')):
                continue
            
            fields[atom] = field_info
        
        return fields
    
    def _discover_asf_fields(self, audio_file) -> Dict[str, Dict[str, Any]]:
        """Discover all ASF/WMA fields"""
        fields = {}
        
        # Define standard ASF field names that should be excluded
        standard_field_names = {
            'Title', 'Author', 'WM/AlbumTitle', 'WM/AlbumArtist', 
            'WM/Year', 'WM/Genre', 'WM/TrackNumber', 'WM/PartOfSet', 'WM/Composer'
        }
        
        for field_name, value in audio_file.items():
            # Skip standard fields to avoid duplicates
            if field_name in standard_field_names:
                continue
            
            # Skip album art fields
            if 'Picture' in field_name:
                continue
                
            field_info = {
                'field_name': field_name,
                'display_name': field_name.replace('WM/', '').replace('_', ' ').title(),
                'is_editable': True,
                'field_type': 'text'
            }
            
            # Handle ASF value types
            # An ASF attribute can be repeated: several values
            if isinstance(value, list) and not value:
                field_info['values'] = []
                field_info['value'] = str(value)
            else:
                field_info['values'] = self._asf_values(value)
                field_info['value'] = join_values(field_info['values'])
            
            # Validate before adding
            if not self._is_valid_field(field_name, field_info.get('value', '')):
                continue
            
            fields[field_name] = field_info
        
        return fields
    
    def _discover_apev2_fields(self, audio_file) -> Dict[str, Dict[str, Any]]:
        """Discover all APEv2 fields"""
        fields = {}
        
        # Define standard APEv2 field names that should be excluded
        standard_field_names = {
            'Title', 'Artist', 'Album', 'AlbumArtist', 'Date', 
            'Year', 'Genre', 'Track', 'Disc', 'Composer'
        }
        
        for field_name, value in audio_file.items():
            # Skip standard fields to avoid duplicates
            if field_name in standard_field_names:
                continue
                
            field_info = {
                'field_name': field_name,
                'display_name': field_name.title().replace('_', ' '),
                'is_editable': True,
                'field_type': 'text'
            }
            
            # An APEv2 text item holds its values in one string, NUL between them
            field_info['values'] = self._apev2_values(value)
            field_info['value'] = join_values(field_info['values'])
            
            # Validate before adding
            if not self._is_valid_field(field_name, field_info.get('value', '')):
                continue
            
            fields[field_name] = field_info
        
        return fields
    
    def _get_id3_display_name(self, frame_id: str) -> str:
        """Convert ID3 frame IDs to human-readable names"""
        # First check our comprehensive mappings
        frame_info = self.get_frame_info(frame_id)
        if frame_info:
            return frame_info['display_name']
        
        # Fall back to existing display names
        id3_display_names = {
            'TIT2': 'Title',
            'TPE1': 'Artist',
            'TALB': 'Album',
            'TPE2': 'Album Artist',
            'TCOM': 'Composer',
            'TCON': 'Genre',
            'TDRC': 'Year',
            'TRCK': 'Track #',
            'TPOS': 'Disc #',
            'TBPM': 'BPM',
            'TKEY': 'Key',
            'TMOO': 'Mood',
            'TMED': 'Media Type',
            'TCOP': 'Copyright',
            'TPUB': 'Publisher',
            'TENC': 'Encoded By',
            'TEXT': 'Lyricist',
            'TOLY': 'Original Lyricist',
            'TOPE': 'Original Artist',
            'TOAL': 'Original Album',
            'TSRC': 'ISRC',
            'TIT1': 'Content Group',
            'TIT3': 'Subtitle',
            'TLAN': 'Language',
            'TCMP': 'Compilation',
            'TSOA': 'Album Sort Order',
            'TSOP': 'Performer Sort Order',
            'TSOT': 'Title Sort Order',
            'TSST': 'Set Subtitle',
            'TSSE': 'Encoding Software',
            'APIC': 'Album Art',
            'COMM': 'Comment',
            'USLT': 'Lyrics',
            'POPM': 'Popularimeter',
            'PCNT': 'Play Count',
            'WOAR': 'Artist URL',
            'WOAS': 'Source URL',
            'WORS': 'Internet Radio URL',
            'WPAY': 'Payment URL',
            'WPUB': 'Publisher URL'
        }
        
        # For TXXX frames, extract description
        if frame_id.startswith('TXXX:'):
            return frame_id[5:]  # Remove 'TXXX:' prefix
        
        return id3_display_names.get(frame_id, frame_id)
    
    def _get_mp4_display_name(self, atom: str) -> str:
        """Convert MP4 atoms to human-readable names"""
        mp4_display_names = {
            '\xa9nam': 'Title',
            '\xa9ART': 'Artist',
            '\xa9alb': 'Album',
            'aART': 'Album Artist',
            '\xa9wrt': 'Composer',
            '\xa9gen': 'Genre',
            '\xa9day': 'Year',
            'trkn': 'Track #',
            'disk': 'Disc #',
            '\xa9cmt': 'Comment',
            '\xa9too': 'Encoding Tool',
            'cprt': 'Copyright',
            '\xa9grp': 'Grouping',
            'tmpo': 'BPM',
            '\xa9lyr': 'Lyrics',
            'covr': 'Album Art',
            'cpil': 'Compilation',
            'pgap': 'Gapless Playback',
            'pcst': 'Podcast',
            'desc': 'Description',
            'ldes': 'Long Description',
            'tvsh': 'TV Show',
            'tven': 'TV Episode ID',
            'tves': 'TV Episode',
            'tvsn': 'TV Season',
            'purd': 'Purchase Date',
            'rtng': 'Rating'
        }
        
        # Handle freeform atoms
        if atom.startswith('----:'):
            parts = atom.split(':')
            if len(parts) >= 3:
                return parts[2]  # Return the actual field name
        
        return mp4_display_names.get(atom, atom)
    
    def write_custom_field(self, filepath: str, field_name: str, field_value: Union[str, List[str]]) -> bool:
        """
        Write a custom field to an audio file using appropriate format-specific method.
        
        Args:
            filepath: Path to the audio file
            field_name: Name of the custom field
            field_value: Value to write: one text, or a list of texts for several
                values. Nothing to write (empty text, empty list) removes the field.
            
        Returns:
            True once the file has been saved
            
        Raises:
            Exception: If the file cannot be opened or the field cannot be written
        """
        try:
            audio_file, format_type = self.detect_format(filepath)
            if audio_file is None:
                # Not a ValueError: the routes report that as an invalid path
                raise RuntimeError("Unsupported file format")
            
            # Determine format and use appropriate method
            if isinstance(audio_file, MP3):
                # Check if this should be a standard frame
                frame_id = self.normalize_field_name(field_name)
                if frame_id:
                    # This is a standard field, use write_metadata instead
                    return self.write_metadata(filepath, {field_name: field_value})
                return self._write_custom_id3_field(filepath, field_name, field_value)
            elif isinstance(audio_file, (FLAC, OggVorbis, OggOpus)):
                # 'track' and 'disc' are the app's names for TRACKNUMBER / DISCNUMBER.
                # Written as they are, they would become stray comments no reader looks at.
                if field_name.lower() in ('track', 'disc'):
                    return self.write_metadata(filepath, {field_name.lower(): field_value})
                return self._write_custom_vorbis_field(audio_file, field_name, field_value)
            elif isinstance(audio_file, MP4):
                # Check if this should be a standard field
                frame_id = self.normalize_field_name(field_name)
                if frame_id and frame_id in self.frame_to_field:
                    # Get the standard field name from the frame ID
                    standard_field = self.frame_to_field[frame_id]
                    # Handle special mappings for track/disc
                    if standard_field == 'tracknumber':
                        standard_field = 'track'
                    elif standard_field == 'discnumber':
                        standard_field = 'disc'
                    # Check if this standard field exists in MP4 tag mappings
                    if standard_field in self.tag_mappings['mp4']:
                        # This is a standard field, use write_metadata instead
                        return self.write_metadata(filepath, {field_name: field_value})
                return self._write_custom_mp4_field(audio_file, field_name, field_value)
            elif isinstance(audio_file, ASF):
                # Check if this should be a standard field
                frame_id = self.normalize_field_name(field_name)
                if frame_id and frame_id in self.frame_to_field:
                    # Get the standard field name from the frame ID
                    standard_field = self.frame_to_field[frame_id]
                    # Handle special mappings for track/disc
                    if standard_field == 'tracknumber':
                        standard_field = 'track'
                    elif standard_field == 'discnumber':
                        standard_field = 'disc'
                    # Check if this standard field exists in ASF tag mappings
                    if standard_field in self.tag_mappings['asf']:
                        # This is a standard field, use write_metadata instead
                        return self.write_metadata(filepath, {field_name: field_value})
                return self._write_custom_asf_field(audio_file, field_name, field_value)
            elif isinstance(audio_file, WavPack):
                # Same as above: let the standard writer use its own keys ('Track', 'Disc')
                if field_name.lower() in ('track', 'disc'):
                    return self.write_metadata(filepath, {field_name.lower(): field_value})
                return self._write_custom_apev2_field(audio_file, field_name, field_value)
            elif isinstance(audio_file, WAVE):
                # Check if this should be a standard frame
                frame_id = self.normalize_field_name(field_name)
                if frame_id:
                    # This is a standard field, use write_metadata instead
                    return self.write_metadata(filepath, {field_name: field_value})
                
                # Handle WAVE files like write_metadata does - use the file object's save method
                if audio_file.tags is None:
                    audio_file.add_tags()
                
                txxx_key = f'TXXX:{field_name}'
                values = self._as_value_list(field_value)
                if any(values):
                    audio_file.tags[txxx_key] = TXXX(
                        encoding=3,
                        desc=field_name,
                        text=values
                    )
                else:
                    if txxx_key in audio_file.tags:
                        del audio_file.tags[txxx_key]
                
                audio_file.save()
                return True
            else:
                raise RuntimeError("Unsupported file format")
                
        except Exception as e:
            logger.error(f"Error writing custom field to {filepath}: {e}")
            raise
    
    def _write_custom_id3_field(self, filepath: str, field_name: str, field_value: Union[str, List[str]]) -> bool:
        """Write custom TXXX frame to MP3/WAV"""
        try:
            # Try to load existing tags
            try:
                tags = ID3(filepath)
            except ID3NoHeaderError:
                # Create new ID3 tags if none exist
                tags = ID3()
            
            # Create TXXX frame key
            txxx_key = f'TXXX:{field_name}'
            
            values = self._as_value_list(field_value)
            if any(values):
                # Add or update TXXX frame for custom fields
                tags[txxx_key] = TXXX(
                    encoding=3,  # UTF-8
                    desc=field_name,
                    text=values
                )
            else:
                # Remove field if empty value
                if txxx_key in tags:
                    del tags[txxx_key]
            
            tags.save(filepath)
            return True
            
        except Exception as e:
            logger.error(f"Error writing custom ID3 field: {e}")
            raise
    
    def _write_custom_vorbis_field(self, audio_file, field_name: str, field_value: Union[str, List[str]]) -> bool:
        """Write custom field to FLAC/OGG"""
        try:
            # Vorbis comments are flexible - just add the field
            # Use uppercase for consistency
            field_key = field_name.upper()
            
            values = self._as_value_list(field_value)
            if any(values):
                audio_file[field_key] = values
            else:
                # Remove field if empty value
                if field_key in audio_file:
                    del audio_file[field_key]
            
            audio_file.save()
            return True
            
        except Exception as e:
            logger.error(f"Error writing custom Vorbis field: {e}")
            raise
    
    def _write_custom_mp4_field(self, audio_file, field_name: str, field_value: Union[str, List[str]]) -> bool:
        """Write custom freeform atom to MP4"""
        try:
            # Use freeform atoms for custom fields
            # Format: ----:mean:name where mean is usually com.apple.iTunes
            key = f"----:com.apple.iTunes:{field_name}"
            
            values = self._as_value_list(field_value)
            if any(values):
                # MP4 freeform atoms store bytes
                audio_file[key] = [item.encode('utf-8') for item in values]
            else:
                # Remove field if empty value
                if key in audio_file:
                    del audio_file[key]
            
            audio_file.save()
            return True
            
        except Exception as e:
            logger.error(f"Error writing custom MP4 field: {e}")
            raise
    
    def _write_custom_asf_field(self, audio_file, field_name: str, field_value: Union[str, List[str]]) -> bool:
        """Write custom field to ASF/WMA"""
        try:
            # ASF uses WM/ prefix for extended attributes
            field_key = f"WM/{field_name}" if not field_name.startswith('WM/') else field_name
            
            values = self._as_value_list(field_value)
            if any(values):
                audio_file[field_key] = values
            else:
                # Remove field if empty value
                if field_key in audio_file:
                    del audio_file[field_key]
            
            audio_file.save()
            return True
            
        except Exception as e:
            logger.error(f"Error writing custom ASF field: {e}")
            raise
    
    def _write_custom_apev2_field(self, audio_file, field_name: str, field_value: Union[str, List[str]]) -> bool:
        """Write custom field to APEv2 (WavPack)"""
        try:
            # APEv2 tags are straightforward
            # Mutagen stores a list as one text with NUL between the values
            values = self._as_value_list(field_value)
            if any(values):
                audio_file[field_name] = values
            else:
                # Remove field if empty value
                if field_name in audio_file:
                    del audio_file[field_name]
            
            audio_file.save()
            return True
            
        except Exception as e:
            logger.error(f"Error writing custom APEv2 field: {e}")
            raise
    
    def delete_field(self, filepath: str, field_id: str) -> bool:
        """
        Delete a metadata field from an audio file with format-aware field name handling
        
        Args:
            filepath: Path to audio file
            field_id: Field ID to delete (e.g., 'title', 'TXXX:RATING', etc.)
        
        Returns:
            bool: True if the field was found and deleted, False if the file
                  did not contain it (the file is then left untouched)
            
        Raises:
            Exception: If the file cannot be opened or saved
        """
        try:
            audio_file, format_type = self.detect_format(filepath)
            if audio_file is None:
                raise Exception("Could not open file with Mutagen")
            
            # Extract semantic name from field_id
            source_format = self._guess_source_format(field_id)
            semantic_name = FieldNameMapper.format_to_semantic(field_id, source_format)
            
            # Get format-specific field name for this file
            format_field_id = FieldNameMapper.semantic_to_format(semantic_name, format_type)
            
            # Try both the provided field_id and the format-specific version
            fields_to_try = [field_id, format_field_id]
            if semantic_name not in fields_to_try:
                fields_to_try.append(semantic_name)
            
            # Remove duplicates while preserving order
            fields_to_try = list(dict.fromkeys(fields_to_try))
            
            # Get the appropriate tag mapping for standard fields
            tag_map = self.tag_mappings.get(format_type, {})
            
            # For ID3-based formats, normalize field name to frame ID if needed
            if isinstance(audio_file, (MP3, WAVE)):
                normalized_frame = self.normalize_field_name(field_id)
                if normalized_frame:
                    field_id = normalized_frame
            
            # Try deletion with each possible field representation
            field_deleted = False
            
            for try_field_id in fields_to_try:
                # Check if it's a standard field
                if try_field_id in tag_map:
                    tag_name = tag_map[try_field_id]
                    
                    if isinstance(audio_file, MP3):
                        if tag_name in audio_file.tags:
                            del audio_file.tags[tag_name]
                            field_deleted = True
                            break
                    elif isinstance(audio_file, (OggVorbis, OggOpus, FLAC)):
                        # For Vorbis comments
                        if format_type == 'flac':
                            tag_name = tag_name.lower()
                        if tag_name in audio_file:
                            del audio_file[tag_name]
                            field_deleted = True
                            break
                    elif isinstance(audio_file, MP4):
                        if tag_name in audio_file:
                            del audio_file[tag_name]
                            field_deleted = True
                            break
                    elif isinstance(audio_file, ASF):
                        if tag_name in audio_file:
                            del audio_file[tag_name]
                            field_deleted = True
                            break
                    elif isinstance(audio_file, WAVE):
                        if hasattr(audio_file, 'tags') and audio_file.tags and tag_name in audio_file.tags:
                            del audio_file.tags[tag_name]
                            field_deleted = True
                            break
                    elif isinstance(audio_file, WavPack):
                        if tag_name in audio_file:
                            del audio_file[tag_name]
                            field_deleted = True
                            break
                else:
                    # Custom field - use the field_id directly
                    if isinstance(audio_file, MP3):
                        if try_field_id in audio_file.tags:
                            del audio_file.tags[try_field_id]
                            field_deleted = True
                            break
                    elif isinstance(audio_file, (OggVorbis, OggOpus, FLAC, WavPack)):
                        if try_field_id in audio_file:
                            del audio_file[try_field_id]
                            field_deleted = True
                            break
                        # Also try uppercase for Vorbis formats
                        elif try_field_id.upper() in audio_file:
                            del audio_file[try_field_id.upper()]
                            field_deleted = True
                            break
                    elif isinstance(audio_file, MP4):
                        if try_field_id in audio_file:
                            del audio_file[try_field_id]
                            field_deleted = True
                            break
                    elif isinstance(audio_file, ASF):
                        if try_field_id in audio_file:
                            del audio_file[try_field_id]
                            field_deleted = True
                            break
                        else:
                            # Check with WM/ prefix if not already present
                            wm_field_id = f"WM/{try_field_id}" if not try_field_id.startswith('WM/') else try_field_id
                            if wm_field_id in audio_file:
                                del audio_file[wm_field_id]
                                field_deleted = True
                                break
                    elif isinstance(audio_file, WAVE):
                        if hasattr(audio_file, 'tags') and audio_file.tags and try_field_id in audio_file.tags:
                            del audio_file.tags[try_field_id]
                            field_deleted = True
                            break
            
            # Nothing to save when the file did not contain the field
            if not field_deleted:
                return False
            
            audio_file.save()
            return True
            
        except Exception as e:
            logger.error(f"Error deleting field {field_id} from {filepath}: {e}")
            raise
    
    def _guess_source_format(self, field_id: str) -> str:
        """Guess the source format based on field ID pattern"""
        if field_id.startswith('TXXX:'):
            return 'mp3'
        elif field_id.startswith('WM/'):
            return 'asf'
        elif field_id.startswith('----:'):
            return 'mp4'
        else:
            return 'flac'  # Default for plain field names
    
    def get_all_fields(self, filepath: str) -> Dict[str, Dict[str, Any]]:
        """Alias for discover_all_metadata for backward compatibility"""
        return self.discover_all_metadata(filepath)


# Global instance
mutagen_handler = MutagenHandler()
