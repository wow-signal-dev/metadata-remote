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
Multi-value tags for Metadata Remote

A tag can hold several values (two artists, three genres). On the server a field's
value is a list of strings. The page shows and sends one text per field, with the
values joined by "; ". This module holds the rules for going from one to the other.
"""
from typing import Iterable, List, Optional

# What the user types between values, and what is shown between them
SEPARATOR = ';'
DISPLAY_SEPARATOR = '; '

# Fields whose typed text is split on the separator: fields that hold names or
# short labels. Free text (comment, lyrics, description) is not on the list,
# because it contains semicolons of its own.
# Names are compared after _normalize_field_id(), so 'Album Artist', 'ALBUMARTIST',
# 'TXXX:album_artist' and 'WM/AlbumArtist' are all 'albumartist'.
MULTI_VALUE_FIELDS = frozenset({
    'artist', 'albumartist', 'composer', 'genre',
    'artists', 'performer', 'conductor', 'lyricist', 'writer', 'arranger',
    'producer', 'remixer', 'engineer', 'mixer', 'djmixer',
    'label', 'publisher', 'mood', 'style', 'language', 'isrc', 'catalognumber',
    # ID3 frames that the page lists by their frame ID
    'tpe3',   # conductor
    'tpe4',   # remixer
    'text',   # lyricist
    'tpub',   # publisher
    'tmoo',   # mood
    'tlan',   # language
})

# Fields that are always written as one value, whatever they hold
SINGLE_VALUE_FIELDS = frozenset({'title', 'album', 'date', 'track', 'disc'})

# Prefixes that the tag families put in front of a custom field's name
_FIELD_PREFIXES = ('txxx:', 'wm/', '----:com.apple.itunes:')


def _normalize_field_id(field_id: str) -> str:
    """Lower case, without the tag family's prefix, spaces and underscores."""
    name = str(field_id).strip().lower()
    for prefix in _FIELD_PREFIXES:
        if name.startswith(prefix):
            name = name[len(prefix):]
            break
    return name.replace(' ', '').replace('_', '')


def is_multi_value_field(field_id: str, current_values: Optional[Iterable[str]] = None) -> bool:
    """
    Whether text typed for this field is split into several values.

    True for the fields in MULTI_VALUE_FIELDS, and for any other field that
    already holds more than one value in the file (current_values). Never true
    for the fields in SINGLE_VALUE_FIELDS.

    Without current_values the answer is for the field's name alone: text typed
    for such a field is split on every ";". A field that is multi-valued only
    because of what it holds is divided by split_at_boundaries() instead.
    """
    name = _normalize_field_id(field_id)
    if name in SINGLE_VALUE_FIELDS:
        return False
    if name in MULTI_VALUE_FIELDS:
        return True
    return current_values is not None and len(list(current_values)) > 1


def join_values(values: Optional[Iterable[str]]) -> str:
    """The one text shown for a list of values: 'Miles Davis; John Coltrane'."""
    if not values:
        return ''
    return DISPLAY_SEPARATOR.join(str(value) for value in values)


def split_values(text: Optional[str]) -> List[str]:
    """Typed text to a list of values: split on ';', trimmed, empty items dropped."""
    if not text:
        return []
    return [item.strip() for item in str(text).split(SEPARATOR) if item.strip()]


def split_at_boundaries(text: Optional[str], current_values: Iterable[str]) -> List[str]:
    """
    Typed text to a list of values, for a field that holds several values but is
    not one of the name-like fields (a comment with two values, say).

    The text is divided only where the stored values were divided, never at a ";"
    of its own: free text has semicolons that are punctuation. The typed text is
    compared with the text that was shown (the stored values joined). A boundary
    between two stored values is kept if it lies in the part at the start or the
    part at the end that the user left as it was; a boundary inside the changed
    part is dropped, and the values around it become one.

    Stored 'Great take; keep' and 'Remastered 2019':
      'Great take; keep; Remastered 2020'       -> 'Great take; keep', 'Remastered 2020'
      'Great take; keep Remastered 2019'        -> one value
      'Great take; keep; Remastered 2019; Live' -> 'Great take; keep', 'Remastered 2019; Live'
    """
    if not text:
        return []
    text = str(text)
    current_values = [str(value) for value in current_values]
    shown = join_values(current_values)

    # The unchanged start and the unchanged end, not overlapping in either text
    shortest = min(len(shown), len(text))
    start = 0
    while start < shortest and shown[start] == text[start]:
        start += 1
    end = 0
    while end < shortest - start and shown[len(shown) - 1 - end] == text[len(text) - 1 - end]:
        end += 1
    shift = len(text) - len(shown)

    # Where each boundary of the shown text is in the typed text, if it survived
    cuts = []
    position = 0
    for value in current_values[:-1]:
        position += len(value)
        after = position + len(DISPLAY_SEPARATOR)
        if after <= start:
            cuts.append((position, after))
        elif position >= len(shown) - end:
            cuts.append((position + shift, after + shift))
        position = after

    values = []
    previous = 0
    for cut_from, cut_to in cuts:
        values.append(text[previous:cut_from])
        previous = cut_to
    values.append(text[previous:])
    return [value.strip() for value in values if value.strip()]
