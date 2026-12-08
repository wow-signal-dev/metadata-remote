# <img src="screenshots/mdrm-icon-for-light-bg.svg" alt="Alt Text" width="25" height="21"> Metadata Remote (mdrm) v1.3.1

Web-based audio metadata editor for headless servers.

Edit audio file metadata through a browser interface, designed for servers without desktop environments.

![Screenshot](screenshots/main-interface.png)

## Why?

Need to edit audio metadata on a headless server? Until now you had to either use complex CLI tools over SSH, download files to edit locally, or navigate heavyweight library managers like Beets that require database backends, import pipelines, and complex configuration. Metadata Remote _"just does one thing well"_ — spin up a Docker container, open a browser on any device, and edit your metadata. That's it.

## Quick Start

```bash
# Download docker-compose.yml
wget https://raw.githubusercontent.com/wow-signal-dev/metadata-remote/main/docker-compose.yml

# Edit your music directory path
nano docker-compose.yml  # Change /path/to/your/music:/music

# Start the service
docker compose up -d    # For Docker Compose V2 (newer installations)
# OR
docker-compose up -d    # For Docker Compose V1 (legacy installations)

# Access the web interface
open http://localhost:8338
```

Multi-architecture Docker images available for x86_64, ARM64, and ARMv7.

## Key Features

### Complete Metadata Control
- **Full field access** - View and edit ALL text metadata fields, organized into Standard and Extended categories
- **Field management** - Create new custom fields or delete existing ones, with full undo/redo support
- **Bulk operations** - Apply any changes to individual files or entire folders with one click
- **Several values per tag** - Two artists or three genres are stored as separate values, in the way each format defines; type them separated by `;`
- **Long-form editor** - Automatically-appearing dedicated editor for lyrics and metadata content over 100 characters

### Intelligent Metadata Suggestions
- **Smart inference** - Analyzes filenames, folder patterns, and sibling files to suggest metadata
- **MusicBrainz integration** - Combines local context with online database queries
- **Confidence scoring** - Presents suggestions ranked by confidence percentage
- **Edge case handling** - Specialized strategies for classical music, compilations, and live recordings

### Powerful File Management
- **In-browser playback** - Stream files directly in the UI
- **Direct editing** - Rename files and folders without leaving the interface
- **Library-wide folder search** - Type in the Folders filter to find any folder at any depth, without opening its parents first
- **Format support** - MP3, FLAC, OGG, OPUS, M4A, M4B, WMA, WAV, and WavPack
- **Album art control** - Upload, preview, delete, and bulk apply artwork with automatic corruption repair
- **Editing history** - Full undo/redo for up to 1000 operations, including bulk changes

### Keyboard-First Design
- **Complete keyboard control** - Every feature accessible without a mouse
- **Efficient navigation** - Arrow keys, Tab switching, Enter to play/edit, Escape to save
- **Smart shortcuts** - Double-tap Enter to rename folders, single Enter to edit fields

### Phone and Tablet Friendly
- **Single-pane phone layout** - Folders, Files and Metadata one at a time, with a bottom tab bar and Back-button navigation
- **Touch gestures** - Tap to open and edit, long-press a folder to rename it
- **Finger-sized controls** - Larger buttons and rows on touch screens, with delete buttons always visible

### Modern, Lightweight Architecture
- **Compact** - About 83 MB container size using optimized Mutagen library
- **Production-ready** - Gunicorn server with reverse proxy support
- **Theme switching** - Toggle between light and dark modes
- **Multi-platform** - Native support for x86_64, ARM64, and ARMv7

### Additional Capabilities
Real-time search filtering • Resizable workspace panels • History tracking through renames • Extended metadata viewer • Automatic image repair • No external dependencies • Clean visual feedback • Responsive design

## Comparison with Other Tools

| | Metadata Remote | Mp3tag | MusicBrainz Picard | Beets |
|---------|----------------|--------|-------------------|-------|
| **Works on headless servers** | ✅ Yes | ❌ No | ❌ No | ✅ Yes |
| **Setup time** | ✅ < 1 minute | — | — | ❌ 30+ minutes |
| **Edit without importing** | ✅ Direct file editing | — | — | ❌ Must import to library |
| **Visual interface** | ✅ Full web UI | — | — | ⚠️ Terminal or basic web |
| **Bulk operations** | ✅ Click and edit | — | — | ⚠️ Command-line only |
| **Undo/safety** | ✅ Full history | — | — | ❌ No undo |
| **Learning curve** | ✅ None | — | — | ❌ Steep |
| **Smart suggestions** | ✅ Multi-source inference | — | — | ⚠️ MusicBrainz only |

## Usage Guide

### Navigation

**Essential Controls**
- **↑↓** Navigate files/folders
- **PgUp/PgDn** Jump by pages
- **Tab** Switch between panes
- **Enter** Expand folders / Play files / Edit fields
- **Esc** Cancel edits / Close dialogs
- **Double Enter** Rename folders
- **Shift+Delete** Delete metadata fields
- **Alt+T** Toggle theme
- **?** Show help

**Editing Workflow**
1. Navigate to any metadata field and press Enter to edit
2. Make your changes, then Enter to save or Esc to cancel
3. Navigate to "File" or "Folder" buttons to save changes to one file or all files in the folder

All functionality is keyboard accessible - mouse optional. See the in-app help guide (?) for complete keyboard shortcuts.

### Phones and Touch Screens

On screens up to 768px wide the three panes are shown one at a time:

- **Tab bar** at the bottom switches between Folders, Files and Metadata (the Files tab shows the file count)
- **Tap a folder** to select and expand it; a folder that contains files and no subfolders opens the Files pane
- **Tap a file** to open its metadata
- **Back button / swipe back** steps up one pane (Metadata → Files → Folders)
- **Tap a field** to edit it; the Apply to File / Folder buttons appear below the field
- **Long-press a folder** to rename it; tap the filename in the Metadata pane to rename a file

Tablets and other wide touch screens keep the three-pane layout, with larger controls and dividers that can be dragged by touch.

### Finding Folders and Files
- **Folders filter**: Click the filter icon in the Folders pane and type part of a name. Every folder in the library whose name contains the text is shown under its parent folders, however deep it is; parents shown only as the way to a match are dimmed. Clear the text to get the tree back as it was.
- **Files filter**: Click the filter icon in the Files pane to narrow the files of the open folder by name.
- **Sorting**: Folders can be sorted by name, date modified or size; files also by type.
- **Top-level files**: Audio files placed directly in the mounted music directory, outside any folder, are listed under **Top-level files** at the top of the Folders pane.

### Smart Metadata Inference
Suggestions appear in the metadata pane when one of these fields is empty: Title, Artist, Album, Album Artist, Year, Genre, Track #, Disc # or Composer.

1. Open a file and click one of these fields while it is empty (or press Enter on it). To get suggestions for a field that already has a value, click it and delete the text.
2. Metadata Remote analyzes the filename, the folder names and the other files in the folder.
3. If that gives nothing or only a weak guess, it also asks MusicBrainz (never for track or disc numbers).
4. A dropdown under the field lists the suggestions with confidence percentages. Click one to put it in the field, then save.

Good to know:
- The "Add new metadata field" form does not offer suggestions, and neither do custom (extended) fields.
- A standard field is shown only if the file has that tag. If the one you want is missing, add it with "Add new metadata field" using any value, then delete the text in the new field to see the suggestions.
- When nothing can be worked out, the dropdown says "No suggestions available".

### Tags With Several Values
A tag can hold several values: two artists, three genres. They are shown in one field, joined with `; `, and a small note beside the field's name says how many there are ("2 values"; hover over it to see them one by one).

- **Entering them**: Type the values separated by `;`, for example `Miles Davis; John Coltrane`. Each is stored as a separate value in the way the file's format defines, in all eight formats.
- **Which fields are split**: Fields that hold names or short labels: artist, album artist, composer, genre, performer, conductor, lyricist, writer, arranger, producer, remixer, engineer, mixer, label, publisher, mood, style, language, ISRC and catalog number, including custom fields with these names.
- **Which are not**: Title, album, year, track and disc numbers are always one value. So is free text such as a comment or lyrics, where a `;` is punctuation.
- **Other fields that already hold several values** (written by another program): the values stay separate when you edit them, and you can change, join or remove them, but a `;` you type does not add a value.
- **A name that contains `;`**: A single value such as `Rock; Pop` written by another program is left alone until you edit that field; after an edit it is stored as two values.
- **Other programs**: Players and taggers that read only the first value of a tag (ffmpeg does, for MP3, M4A, WMA, WAV and WavPack) show the first value only.

### Editing History
- **Bottom panel**: Click to expand the editing history view
- **Timeline view**: See all changes in chronological order
- **Undo/Redo**: Revert or reapply any change in any order (up to 1000 changes)
- **Filename tracking**: Undo/redo works even after renaming files - filename changes don't break metadata edit history
- **Batch tracking**: Even bulk operations can be undone
- **Clear history**: Remove all history when needed

### Bulk Operations
- **Apply to File**: Save a single field to the current file
- **Save all fields to file**: Save all metadata fields to a single file at once
- **Apply to Folder**: Apply any field value to all files in the folder
- **Album Art**: Upload once, apply to entire album folders
- **Smart workflow**: Navigate → Edit → Apply to folder

### Album Art Management
- **Upload**: Click "Upload" to choose new art
- **Apply to file**: Save only the album art without other metadata
- **Apply to folder**: Apply the same art to all files in the folder
- **Delete**: Remove embedded album art
- **Auto-repair**: Corrupted art is automatically detected and fixed

## Installation

### Docker Compose (Recommended)

```yaml
version: '3.8'
services:
  metadata-remote:
    image: ghcr.io/wow-signal-dev/metadata-remote:latest
    container_name: metadata-remote
    ports:
      - "8338:8338"
    volumes:
      - /your/music/directory:/music
      # To add multiple music folders, mount them as well like this:
      # - /path/to/music1:/music/Library1
      # - /path/to/music2:/music/Library2
      # ... etc.
    environment:
      - PUID=1000
      - PGID=1000
      # Uncomment the line below to show hidden files and folders (names starting with . and Synology's @eaDir)
      # - SHOW_HIDDEN_FILES=true
    restart: unless-stopped
    healthcheck:
      test: ["CMD", "wget", "--no-verbose", "--tries=1", "--spider", "http://127.0.0.1:8338/health"]
      interval: 30s
      timeout: 10s
      retries: 3
      start_period: 40s
```

### Running the Container

```bash
# For newer Docker installations (Compose V2):
docker compose up -d

# For older installations (Compose V1):
docker-compose up -d
```

### Docker Run

```bash
docker run -d \
  --name metadata-remote \
  -p 8338:8338 \
  -v /your/music:/music \
  -e PUID=1000 \
  -e PGID=1000 \
  ghcr.io/wow-signal-dev/metadata-remote:latest
```

## Use Cases

### Headless Media Servers
- **Jellyfin/Plex preparation**: Organize metadata before library imports
- **NAS systems**: TrueNAS, Unraid, Synology - edit without desktop apps (Synology notes: [Synology NAS Installation](Synology%20NAS%20Installation.md))
- **VPS music libraries**: Cloud servers with no GUI access  
- **Raspberry Pi setups**: Lightweight enough for minimal hardware

### Large-Scale Operations
- **Bulk metadata cleanup**: Process thousands of files efficiently
- **Archive digitization**: Organize newly ripped collections
- **Mixed format libraries**: Handle different formats intelligently
- **Library maintenance**: Ongoing organization without workflow disruption

## Configuration

### Environment Variables

| Variable | Default | Description |
|----------|---------|-------------|
| `PUID` | 1000 | User ID for file permissions |
| `PGID` | 1000 | Group ID for file permissions |
| `MUSIC_DIR` | /music | Internal container music path |
| `SHOW_HIDDEN_FILES` | false | Set to `true` to list audio files and folders whose names start with `.`, and Synology's `@eaDir` folders |

### Port Configuration

- `8338` - Web interface (configurable in docker-compose.yml)

### Volume Mounts

- `/music` - Mount your music directory here (read/write access required)

Audio files directly in the mounted directory are shown under **Top-level files** in the Folders pane; sub-folders appear below it.

Only what is mounted under `/music` is accessible. A symbolic link inside the library that points to a location outside the mounted directories is not listed or opened; mount that location as an additional volume under `/music` instead (see the Docker Compose example above).

## Architecture

### Backend
- **Framework**: Python Flask
- **Audio Processing**: [Mutagen](https://mutagen.readthedocs.io/) library for reading and writing metadata in all supported formats
- **Playback**: Files are streamed directly; WavPack is converted to WAV on the fly with `wvunpack`
- **Inference Engine**: Custom pattern recognition algorithm + MusicBrainz API
- **History System**: In-memory with temporary file storage for album art

### Frontend
- **Framework**: Vanilla JavaScript (no dependencies)
- **UI Components**: Custom-built with modern CSS
- **State Management**: Centralized state object pattern
- **Performance**: Debounced operations, request cancellation
- **Mobile**: Responsive single-pane layout and touch support in plain CSS media queries and one small module

### Container
- **Base**: Alpine Linux (ultra-lightweight)
- **Size**: About 83 MB
- **Architecture**: Multi-arch support (x86_64, ARM64, ARMv7)
- **Dependencies**: Self-contained, no external requirements

## Troubleshooting

### Permission Issues
Ensure PUID/PGID match your user:
```bash
id -u  # Your user ID
id -g  # Your group ID
```

### Can't Access the Interface
```bash
docker ps               # Check if container is running
docker compose logs     # View logs for errors
docker-compose logs     # View logs for errors (for older Docker installations)
```

### Folders Missing After Updating to 1.3.0
Two defaults changed in 1.3.0:
- Folders whose names start with `.` are hidden unless `SHOW_HIDDEN_FILES=true` is set (previously the setting applied to files only).
- Symbolic links that lead outside the mounted music directory are no longer followed. Mount the target location as an additional volume under `/music`.

### Files at the Top Level of the Library Not Shown
Versions before 1.3.1 could not list audio files placed directly in the mounted music directory, only files inside folders. Update to 1.3.1 or later; the files then appear under **Top-level files** at the top of the Folders pane.

### Synology `@eaDir` Folders
Synology DSM creates an `@eaDir` folder inside each indexed folder. From 1.3.1 these are hidden; set `SHOW_HIDDEN_FILES=true` to list them. No special volume layout is needed any more, see [Synology NAS Installation](Synology%20NAS%20Installation.md).

### Container Shows "unhealthy"
The health check requests `http://127.0.0.1:8338/health` from inside the container. Compose files from before December 2026 used `localhost`, which resolves to IPv6 inside the container while the server listens on IPv4 only, so a working container was reported as unhealthy. Update the `healthcheck` URL in your `docker-compose.yml` to `127.0.0.1` and recreate the container.

### Inference Not Working
- Suggestions appear only when you click an empty Title, Artist, Album, Album Artist, Year, Genre, Track #, Disc # or Composer field in the metadata pane, not in the "Add new metadata field" form (see [Smart Metadata Inference](#smart-metadata-inference))
- "No suggestions available" means that neither the file's name and folder nor MusicBrainz gave a result
- Ensure the container has internet connectivity for MusicBrainz queries
- Check browser console for errors, and try refreshing the page

### History Not Saving
- History is stored in memory and clears on container restart
- This is by design for privacy and performance
- Future versions may add persistent storage options

### Container Not Starting
```bash
# Check container logs
docker compose logs metadata-remote    # (or docker-compose logs for older installations)

# Verify volume mounts
docker inspect metadata-remote
```

### Network Access Issues
```bash
# Verify container is running
docker ps

# Check port binding
netstat -tulpn | grep 8338
```

## Security

**⚠️ Important**: This application is designed for internal network use. Do not expose directly to the internet without proper authentication and encryption (reverse proxy with SSL recommended).

## Contributing

Contributions welcome! Please read [CONTRIBUTING.md](CONTRIBUTING.md) for guidelines.

### Development Setup
```bash
git clone https://github.com/wow-signal-dev/metadata-remote.git
cd metadata-remote
# See CONTRIBUTING.md for local development setup
```

## Contributors

- [@gauravjot](https://github.com/gauravjot) - File filtering feature
- [@JanJoh](https://github.com/JanJoh) - "Performer" as its own field, separate from Artist
- [@you](https://github.com/you) - Your contribution here!

## License

AGPL-3.0 License - see [LICENSE](LICENSE) file for details.

## Acknowledgments

- [Mutagen](https://github.com/quodlibet/mutagen) - Python multimedia tagging library (LGPL-2.1+)
- [MusicBrainz](https://musicbrainz.org) for their amazing open music database
- All our users and contributors

---

**Built with ❤️ for the self-hosted media server community**
