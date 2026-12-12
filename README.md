# <img src="screenshots/mdrm-icon-for-light-bg.svg" alt="Alt Text" width="25" height="21"> Metadata Remote (mdrm) v1.4.0

Web-based audio metadata editor for headless servers.

Edit audio file metadata through a browser interface, designed for servers without desktop environments.

[Screenshots](#screenshots) • [Quick Start](#quick-start) • [Features](#key-features) • [Usage](#usage-guide) • [Installation](#installation) • [Configuration](#configuration) • [Troubleshooting](#troubleshooting) • [Contributing](#contributing)

## Screenshots

<p align="center">
  <picture><source media="(prefers-color-scheme: dark)" srcset="screenshots/readme/desktop-dark.on-dark.webp"><img src="screenshots/readme/desktop-dark.on-light.webp" alt="Metadata Remote on desktop, dark mode" width="520"></picture>
  <picture><source media="(prefers-color-scheme: dark)" srcset="screenshots/readme/mobile-dark.on-dark.webp"><img src="screenshots/readme/mobile-dark.on-light.webp" alt="Metadata Remote on mobile, dark mode" width="256"></picture>
</p>

<details>
<summary>Light mode</summary>
<br>

<p align="center">
  <picture><source media="(prefers-color-scheme: dark)" srcset="screenshots/readme/desktop-light.on-dark.webp"><img src="screenshots/readme/desktop-light.on-light.webp" alt="Metadata Remote on desktop, light mode" width="520"></picture>
  <picture><source media="(prefers-color-scheme: dark)" srcset="screenshots/readme/mobile-light.on-dark.webp"><img src="screenshots/readme/mobile-light.on-light.webp" alt="Metadata Remote on mobile, light mode" width="256"></picture>
</p>

</details>

## Why?

Need to edit audio metadata on a headless server? Until now you had to either use complex CLI tools over SSH, download files to edit locally, or navigate heavyweight library managers like Beets that require database backends, import pipelines, and complex configuration. Metadata Remote _"just does one thing well"_ — spin up a Docker container, open a browser on any device, and edit your metadata.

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
- **Bulk operations** - Apply any changes to individual files, a selection of files or entire folders with one click
- **Multi-selection** - Select several files with Ctrl/Cmd-click, Shift-click, the keyboard or checkboxes, see what they have in common, and edit them together
- **Several values per tag** - Two artists or three genres are stored as separate values, in the way each format defines; type them separated by `;`
- **Long-form editor** - Automatically-appearing dedicated editor for lyrics and metadata content over 100 characters

### Intelligent Metadata Suggestions
- **Smart inference** - Analyzes filenames, folder patterns, and sibling files to suggest metadata
- **MusicBrainz integration** - Combines local context with online database queries
- **Confidence scoring** - Presents suggestions ranked by confidence percentage
- **Edge case handling** - Specialized strategies for classical music, compilations, and live recordings

### Powerful File Management
- **In-browser playback** - Stream files directly in the UI; a playing bar lets you pause, move within the file and set the volume while you go on editing, and playback continues when you open another file or folder
- **Direct editing** - Rename files and folders without leaving the interface
- **Library-wide folder search** - Type in the Folders filter to find any folder at any depth, without opening its parents first
- **Subfolder listing** - Switch on "Include subfolders" to list a folder's files together with those of every folder beneath it
- **Follows the library** - Folders and files added, renamed or removed by another program show up when you come back to the tab, or at once with the refresh button; no reload, and nothing you typed is lost
- **Format support** - MP3, FLAC, OGG, OPUS, M4A, M4B, WMA, WAV, and WavPack
- **Album art control** - Upload or fetch from a web address, preview, delete, and bulk apply artwork with automatic corruption repair
- **Editing history** - Full undo/redo for up to 1000 operations, including bulk changes

### Keyboard-First Design
- **Complete keyboard control** - Every feature accessible without a mouse
- **Efficient navigation** - Arrow keys, Tab switching, Enter to play/edit, Space to pause, Escape to save
- **Keyboard selection** - Shift+Arrow to select a range of files, Ctrl/Cmd+A to select all
- **Smart shortcuts** - Double-tap Enter to rename folders, single Enter to edit fields

### Phone and Tablet Friendly
- **Single-pane phone layout** - Folders, Files and Metadata one at a time, with a bottom tab bar and Back-button navigation
- **Touch gestures** - Tap to open and edit, long-press a folder to rename it
- **Select mode** - Tick files with a tap to edit several at once
- **Playing bar above the tab bar** - Pause and move within the playing file from any pane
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
- **Space** Pause or resume the playing file
- **←→** Move 5 seconds back or forward in the playing file (with Shift: 30 seconds)
- **Esc** Cancel edits / Close dialogs
- **Double Enter** Rename folders
- **Shift+Delete** Delete metadata fields
- **Shift+↑↓** Select a range of files
- **Ctrl+A / Cmd+A** Select all files shown
- **Alt+T** Toggle theme
- **?** Show help

**Editing Workflow**
1. Navigate to any metadata field and press Enter to edit
2. Make your changes, then Enter to save or Esc to cancel
3. Navigate to "File" or "Folder" buttons to save changes to one file or all files in the folder (with several files selected: "Apply to N files")

All functionality is keyboard accessible - mouse optional. See the in-app help guide (?) for complete keyboard shortcuts.

### What's New

After an update that brings new features, a short "What's new" dialog opens the first time you load the page, once per browser. Close it with "Got it", Esc or Enter. To read it again, open the help (?) and press "What's new". The text comes with the app; nothing is fetched from the internet.

### Phones and Touch Screens

On screens up to 768px wide the three panes are shown one at a time:

- **Tab bar** at the bottom switches between Folders, Files and Metadata (the Files tab shows the file count)
- **Tap a folder** to select and expand it; a folder that contains files and no subfolders opens the Files pane
- **Tap a file** to open its metadata
- **Back button / swipe back** steps up one pane (Metadata → Files → Folders)
- **Tap a field** to edit it; the Apply to File / Folder buttons appear below the field
- **Long-press a folder** to rename it; tap the filename in the Metadata pane to rename a file
- **Select several files**: tap ☑️ in the Files header, then tap the files to tick them; **All** (shown next to it) ticks every file in the list. The list stays on screen while you tick; the Metadata tab shows the number of selected files and leads to them
- **Include subfolders** (🗂️) is in the header of both the Folders and the Files pane; with it on, a tap on a folder goes to the Files pane whenever there is a file to list
- **Refresh** (🔄) is in the header of the Folders pane and reads the folders and the file list again; coming back to the browser from another app does the same by itself
- **Playing bar**: while a file is playing or paused, a bar above the tab bar shows it in every pane, with play/pause, the times and ✕ to stop. Tap or drag the thin line along its top edge to move within the file. Use the phone's volume keys for the volume. The bar hides while the on-screen keyboard is open

Tablets and other wide touch screens keep the three-pane layout, with larger controls and dividers that can be dragged by touch.

### Playing Files

Select a file and click the round button on its row, or press Enter, to play it. While a file is playing or paused, a **playing bar** is shown at the bottom of the Files pane (on a phone: above the tab bar):

- **Play / pause**, the file name, the elapsed time and the length, and **✕** to stop and close the bar.
- **Scrubber**: Click or drag it to move within the file.
- **Volume** and **mute** (desktop and tablets). The volume is remembered in your browser.
- **Playback continues** when you open another file, choose another folder, filter, sort, select files or edit and save tags, also the tags of the file that is playing. It stops when you press ✕, at the end of the file, when you start another file, or when the playing file is no longer in the library.
- **Keyboard**, while the bar is shown and you are not typing in a field: **Space** pauses and resumes, **←** and **→** move 5 seconds (with **Shift** 30 seconds). **↓** on the last file of the list moves into the bar; there **+**, **-** and **M** set the volume and mute, **↑** goes back to the list and **Esc** stops. The media keys of your keyboard work where the browser supports them.
- **One file at a time**: there is no playlist, and the next file does not start by itself.
- **WavPack** is converted while it plays, so the position in a WavPack file cannot be changed. **WMA** cannot be played in browsers.

### Finding Folders and Files
- **Folders filter**: Click the filter icon in the Folders pane and type part of a name. Every folder in the library whose name contains the text is shown under its parent folders, however deep it is; parents shown only as the way to a match are dimmed. Clear the text to get the tree back as it was.
- **Files filter**: Click the filter icon in the Files pane to narrow the files of the open folder by name.
- **Sorting**: Folders can be sorted by name, date modified or size; files also by type.
- **Include subfolders**: Click 🗂️ in the header of the Folders or Files pane to list every audio file beneath the selected folder, with each file's subfolder shown on its row. The switch is off whenever the page is loaded, so a large library is never read through unasked. At most 10,000 files are listed; choose a folder further down to see the rest. A folder that holds only subfolders offers a "Show files in subfolders" button in its empty list.
- **Top-level files**: Audio files placed directly in the mounted music directory, outside any folder, are listed under **Top-level files** at the top of the Folders pane.
- **Changes made outside Metadata Remote**: When another program adds, renames, moves or deletes folders or files (a file manager, a downloader, a copy over the network), the page follows without a reload:
  - **Coming back** to the tab or the window reads the folders that are open in the tree and the file list on screen again, at most once every five seconds.
  - **Expanding a folder** always reads its subfolders again.
  - **🔄 in the header of the Folders pane** does the same at once, also with a keyboard (arrow keys to the icon, then Enter).
  - **What stays**: the expanded folders, the scroll position, the selected folder and files, filters and sort order, text you typed and have not saved, and a file that is playing. The tags shown for the open file are not read again.
  - **A folder or file that is gone**: a deleted or renamed folder leaves the tree, and if it was the selected one the folder above it is selected. A file that is gone leaves the list and the selection. If it was the open file, the Metadata pane keeps what it shows, with a line saying that the file is no longer in the library, so nothing you typed disappears; open another file to go on.
  - **While the Folders filter has text**, coming back leaves the search result as it is; press 🔄 to search again.
  - **Large views**: Coming back reads at most 25 open folders besides the top level, and with "Include subfolders" on it reads the list again only when it holds up to 1,000 files. 🔄 always reads everything shown.

### Selecting Several Files
Select several files in the Files pane to see what they have in common and to change them together. A selection lives in the list that is shown (with "Include subfolders" on, that can span many folders); choosing another folder starts again without a selection.

| To | Mouse or touch | Keyboard |
|----|----------------|----------|
| Add a file to the selection, or take it away | Ctrl-click (Cmd-click on a Mac) | |
| Select a range | Shift-click | Shift+↑ / Shift+↓ |
| Select every file shown | **All** (phone layout, in select mode) | Ctrl+A / Cmd+A |
| Go back to one file | Click a file (with select mode off) | Esc |
| Tick files one by one | ☑️ in the Files header (select mode): every row gets a checkbox, and a click or tap ticks it | |

With two or more files selected, the Metadata pane shows the selection instead of one file:

- **Shared values**: A field that holds the same value in every selected file shows that value. A field that differs between the files, or that only some of them have, is empty and reads **(multiple values)**.
- **Editing**: Type into a field and press "Apply to N files": the value replaces that field in every selected file. "Save changes to N files" writes all the fields you edited. A field left at "(multiple values)" is not changed.
- **Fields and album art**: "Add new metadata field", deleting a field and the album art buttons (Upload, From URL, Delete) act on all selected files too. To empty a field in every file, delete the field.
- **Mixed formats**: Standard fields and custom fields can be edited across formats. A field that exists in one tag format only (for example an ID3 frame such as Publisher) can be edited when every selected file uses that format; otherwise it is shown read-only with a note.
- **Not for a selection**: Renaming and metadata suggestions work on one file at a time.
- **Filter and sort**: Sorting keeps the selection. A filter takes the files it hides out of the selection, so nothing you cannot see is ever changed.
- **Undo**: Every change to a selection is one entry in the editing history (one per field for "Save changes") and can be undone there.
- **Files that cannot be written**: The other files are still changed; the button shows a warning that names a failed file and the reason.

**Limits**

| Limit | Why |
|-------|-----|
| 1,000 files in one selection | The server reads every selected file before it shows the selection, and one request must finish within two minutes. On hard disks a first read of 1,000 files with album art can take the better part of a minute. You can select more files, but the Metadata pane then asks you to select fewer. |
| 10,000 files in a list with subfolders | Keeps the list quick to load and to draw. The list says when it was cut off. |
| 2 GB of files for one album art change (selection or folder) | Changing album art rewrites nearly the whole of every file, which is slow on hard disks. Above the limit the album art buttons are switched off for the selection and say why; the fields can still be edited. For a larger album, change the art in two or more parts. |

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
- **Names joined with `/`**: Some older MP3 tags (ID3v2.3) hold several artists as one text, `Miles Davis/John Coltrane`. This is shown as one value and is not split, because a `/` can be part of a name (AC/DC). Retype it with `;` to store separate values.
- **Other programs**: Players and taggers that read only the first value of a tag (ffmpeg does, for MP3, M4A, WMA, WAV and WavPack) show the first value only.
- **Several files**: With several files selected, a field counts as the same only when the files hold exactly the same values in the same order.

### Editing History
- **Bottom panel**: Click to expand the editing history view
- **Timeline view**: See all changes in chronological order
- **Undo/Redo**: Revert or reapply any change in any order (up to 1000 changes)
- **Filename tracking**: Undo/redo works even after renaming files - filename changes don't break metadata edit history
- **Batch tracking**: Even bulk operations can be undone, whether they were applied to a folder or to a selection of files
- **Clear history**: Remove all history when needed

### Bulk Operations
- **Apply to File**: Save a single field to the current file
- **Save all fields to file**: Save all metadata fields to a single file at once
- **Apply to Folder**: Apply any field value to all files in the folder of the open file
- **Apply to N files**: With several files selected, apply a field value to exactly those files (see [Selecting Several Files](#selecting-several-files))
- **Album Art**: Upload once, apply to entire album folders or to a selection
- **Smart workflow**: Navigate → Edit → Apply to folder, or Select → Edit → Apply to N files

### Album Art Management
- **Upload**: Click "Upload" to choose new art
- **From URL**: Click "From URL", paste the web address of an image and press Enter or "Fetch". The server fetches the image and shows it; nothing is written until you apply it. JPEG, PNG, GIF and WebP images up to 10 MB are accepted, over `http` or `https`. Addresses on the local network (the server itself, `192.168.x.x`, `10.x.x.x` and the like) are refused, so the feature cannot be used to reach other devices on your network; download such an image and use "Upload" instead.
- **Apply to file**: Save only the album art without other metadata
- **Apply to folder**: Apply the same art to all files in the folder
- **Several files**: With several files selected the pane shows their art if they all share one image, or "Multiple images"; "Apply to N files" and "Delete" then act on every selected file
- **Delete**: Remove embedded album art
- **Size limit**: One album art change to a folder or a selection takes at most 2 GB of files (see [Selecting Several Files](#selecting-several-files))
- **Formats**: WAV and WavPack files cannot hold album art and are skipped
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

### Unraid

Metadata Remote is not in Community Apps yet, but the repository has a template, [`unraid/my-metadata-remote.xml`](unraid/my-metadata-remote.xml), that you can install by hand:

1. Open a terminal on the Unraid server and download the template into the folder for user templates:

   ```bash
   wget -O /boot/config/plugins/dockerMan/templates-user/my-metadata-remote.xml \
     https://raw.githubusercontent.com/wow-signal-dev/metadata-remote/main/unraid/my-metadata-remote.xml
   ```

2. In the Unraid web interface go to **Docker** → **Add Container** and choose **metadata-remote** from the **Template** list.
3. Set **Library** to your music folder (for example `/mnt/user/music`) and press **Apply**.

The template sets `PUID=99` and `PGID=100` (`nobody:users`), the owner Unraid uses for files on its shares.

## Use Cases

### Headless Media Servers
- **Jellyfin/Plex preparation**: Organize metadata before library imports
- **NAS systems**: TrueNAS, Unraid, Synology - edit without desktop apps (Unraid: [template](#unraid); Synology notes: [Synology NAS Installation](Synology%20NAS%20Installation.md))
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
- **Playback**: Files are streamed directly, in parts of at most 2 MB, so that a playing file does not keep the server from other requests; WavPack is converted to WAV on the fly with `wvunpack`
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

### "Addresses on the local network are not allowed"
Album art "From URL" is fetched by the server, not by your browser, and only from public addresses. An image on your own network (a NAS share, another container, `localhost`) is refused by design, and there is no setting to allow it. Download the image and use "Upload". The container also needs internet access for this feature.

### "At most 1,000 files can be changed at once" / Album Art Limit of 2 GB
These limits keep one request within the server's two-minute time limit; see the table under [Selecting Several Files](#selecting-several-files). Select fewer files, or work through a large folder in parts.

### Inference Not Working
- Suggestions appear only when you click an empty Title, Artist, Album, Album Artist, Year, Genre, Track #, Disc # or Composer field in the metadata pane, not in the "Add new metadata field" form (see [Smart Metadata Inference](#smart-metadata-inference))
- "No suggestions available" means that neither the file's name and folder nor MusicBrainz gave a result. Genre suggestions come from MusicBrainz only, from the tags of the file's artist or album artist, so there are none for an artist that MusicBrainz has no tags for
- "MusicBrainz is busy. Try again in a moment." means that MusicBrainz did not answer, even after three attempts. This happens when its servers are overloaded; click the empty field again a little later to repeat the request. If the filename and folders gave suggestions, those are shown instead of this message
- Ensure the container has internet connectivity for MusicBrainz queries (without it you get the same "MusicBrainz is busy" message)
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

## Author

Created and maintained by Dr. William Nelson Leonard ([@wow-signal-dev](https://github.com/wow-signal-dev)).

## Contributors

- [@gauravjot](https://github.com/gauravjot) - File filtering feature
- [@JanJoh](https://github.com/JanJoh) - "Performer" as its own field, separate from Artist
- [@tknoeny](https://github.com/tknoeny) - Album art from a URL
- [@sigizito](https://github.com/sigizito) - Unraid template
- [@you](https://github.com/you) - Your contribution here!

## License

AGPL-3.0 License - see [LICENSE](LICENSE) file for details.

## Acknowledgments

- [Mutagen](https://github.com/quodlibet/mutagen) - Python multimedia tagging library (LGPL-2.1+)
- [MusicBrainz](https://musicbrainz.org) for their amazing open music database
- All our users and contributors

---

**Built with ❤️ for the self-hosted media server community**
