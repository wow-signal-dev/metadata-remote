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
One field across files of different formats.

A custom field is stored under a different name in each tag family: TXXX:MOOD (MP3, WAV),
MOOD (FLAC, OGG, Opus, WavPack), WM/MOOD (WMA), ----:com.apple.iTunes:MOOD (M4A, M4B).
An operation over several files is given one name; the functions here find the name
that field has, or would get, in each file.
"""
from core.metadata.mutagen_handler import mutagen_handler, FieldNameMapper

STANDARD_FIELDS = ('title', 'artist', 'album', 'albumartist', 'date', 'genre', 'composer', 'track', 'disc')

# Tag family of each format type detect_format() reports
TAG_FAMILIES = {
    'mp3': 'id3', 'wav': 'id3',
    'flac': 'vorbis', 'ogg': 'vorbis',
    'mp4': 'mp4',
    'asf': 'asf',
    'wavpack': 'apev2',
}

_CUSTOM_PREFIXES = ('TXXX:', 'WM/', '----:com.apple.iTunes:')


def plain_name(field):
    """A field name as given in a request, without the prefix a tag family puts before a custom field's name."""
    for prefix in _CUSTOM_PREFIXES:
        if field.startswith(prefix):
            return field[len(prefix):]
    return field


def custom_name(key, family):
    """
    The plain name of a custom field, from the name it is stored under in a file of the
    given tag family. None if the stored name is not a custom field in that family but
    one of its own (an ID3 frame such as TPUB, an MP4 atom, an ASF attribute without WM/):
    such a field has no counterpart in the other families.
    """
    if family == 'id3':
        return key[5:] if key.startswith('TXXX:') else None
    if family == 'mp4':
        prefix = '----:com.apple.iTunes:'
        return key[len(prefix):] if key.startswith(prefix) else None
    if family == 'asf':
        return key[3:] if key.startswith('WM/') else None
    return key


def resolve_field(field, file_info):
    """
    Where a field given by one name lives in one file.

    Args:
        field: the field's name as requested: a standard field ('artist'), a plain
            custom name ('MOOD'), or the name it has in some tag family ('TXXX:MOOD')
        file_info: what mutagen_handler.read_all() returned for the file

    Returns:
        tuple: (key, exists, values)
            key: the name to hand to the tag writer, or to delete_field(), for this file
            exists: whether the file contains the field
            values: the list of values it holds (empty if it does not exist)
    """
    family = TAG_FAMILIES.get(file_info['format'], '')
    standard = file_info['standard']
    discovered = file_info['fields']

    def found(key):
        return key, True, _values_of(discovered[key])

    if field.lower() in STANDARD_FIELDS:
        name = field.lower()
        return name, name in standard, list(standard.get(name, []))

    # The name as the file has it, then in another letter case
    if field in discovered:
        return found(field)
    for key in discovered:
        if key.lower() == field.lower():
            return found(key)

    # The same custom field under the name this file's tag family gives it
    plain = plain_name(field)
    for key in discovered:
        name = custom_name(key, family)
        if name is not None and name.lower() == plain.lower():
            return found(key)

    # Not in the file: the name it would be created under
    if family == 'id3':
        if not field.startswith('TXXX:'):
            # A name the tag writer stores in a frame of its own ('publisher' is TPUB)
            frame_id = mutagen_handler.normalize_field_name(plain)
            if frame_id:
                for name, tag in mutagen_handler.tag_mappings['mp3'].items():
                    if tag == frame_id and name in STANDARD_FIELDS:
                        return name, name in standard, list(standard.get(name, []))
                if frame_id in discovered:
                    return found(frame_id)
                return frame_id, False, []
            if plain.startswith('T') and len(plain) == 4 and plain[1:].isupper():
                # Looks like a frame ID: the tag writer treats it as one
                return plain, False, []
        return f'TXXX:{plain}', False, []

    return FieldNameMapper.semantic_to_format(plain, file_info['format']), False, []


def _values_of(field_info):
    """A discovered field's values as a list; the one-space placeholder of an empty field is no value."""
    values = list(field_info.get('values') or [])
    return [] if values in ([' '], ['']) else values
