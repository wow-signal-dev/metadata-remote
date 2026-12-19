# Usage Guide

How to use Metadata Remote. For installation see [Installation](installation.md); for problems see [Troubleshooting](troubleshooting.md).

## Navigation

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

## What's New

After an update that brings new features, a short "What's new" dialog opens the first time you load the page, once per browser. Close it with "Got it", Esc or Enter. To read it again, open the help (?) and press "What's new". The text comes with the app; nothing is fetched from the internet.

## Phones and Touch Screens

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

## Playing Files

Select a file and click the round button on its row, or press Enter, to play it. While a file is playing or paused, a **playing bar** is shown at the bottom of the Files pane (on a phone: above the tab bar):

- **Play / pause**, the file name, the elapsed time and the length, and **✕** to stop and close the bar.
- **Scrubber**: Click or drag it to move within the file.
- **Volume** and **mute** (desktop and tablets). The volume is remembered in your browser.
- **Playback continues** when you open another file, choose another folder, filter, sort, select files or edit and save tags, also the tags of the file that is playing. It stops when you press ✕, at the end of the file, when you start another file, or when the playing file is no longer in the library.
- **Keyboard**, while the bar is shown and you are not typing in a field: **Space** pauses and resumes, **←** and **→** move 5 seconds (with **Shift** 30 seconds). **↓** on the last file of the list moves into the bar; there **+**, **-** and **M** set the volume and mute, **↑** goes back to the list and **Esc** stops. The media keys of your keyboard work where the browser supports them.
- **One file at a time**: there is no playlist, and the next file does not start by itself.
- **WavPack** is converted while it plays, so the position in a WavPack file cannot be changed. **WMA** cannot be played in browsers.

## Finding Folders and Files
- **Folders filter**: Click the filter icon in the Folders pane and type part of a name. Every folder in the library whose name contains the text is shown under its parent folders, however deep it is; parents shown only as the way to a match are dimmed. Clear the text to get the tree back as it was.
- **Files filter**: Click the filter icon in the Files pane to narrow the files of the open folder by name.
- **Sorting**: Folders can be sorted by name, date modified or size; files also by type. Folders start with the most recently changed at the top, files by name. The sort you choose for each pane is remembered in the browser.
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

## Selecting Several Files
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

## Smart Metadata Inference
Suggestions appear in the metadata pane when one of these fields is empty: Title, Artist, Album, Album Artist, Year, Genre, Track #, Disc # or Composer.

1. Open a file and click one of these fields while it is empty (or press Enter on it). To get suggestions for a field that already has a value, click it and delete the text.
2. Metadata Remote analyzes the filename, the folder names and the other files in the folder.
3. If that gives nothing or only a weak guess, it also asks MusicBrainz (never for track or disc numbers).
4. A dropdown under the field lists the suggestions with confidence percentages. Click one to put it in the field, then save.

Good to know:
- The "Add new metadata field" form does not offer suggestions, and neither do custom (extended) fields.
- A standard field is shown only if the file has that tag. If the one you want is missing, add it with "Add new metadata field" using any value, then delete the text in the new field to see the suggestions.
- When nothing can be worked out, the dropdown says "No suggestions available".

## Tags With Several Values
A tag can hold several values: two artists, three genres. They are shown in one field, joined with `; `, and a small note beside the field's name says how many there are ("2 values"; hover over it to see them one by one).

- **Entering them**: Type the values separated by `;`, for example `Miles Davis; John Coltrane`. Each is stored as a separate value in the way the file's format defines, in all eight formats.
- **Which fields are split**: Fields that hold names or short labels: artist, album artist, composer, genre, performer, conductor, lyricist, writer, arranger, producer, remixer, engineer, mixer, label, publisher, mood, style, language, ISRC and catalog number, including custom fields with these names.
- **Which are not**: Title, album, year, track and disc numbers are always one value. So is free text such as a comment or lyrics, where a `;` is punctuation.
- **Other fields that already hold several values** (written by another program): the values stay separate when you edit them, and you can change, join or remove them, but a `;` you type does not add a value.
- **A name that contains `;`**: A single value such as `Rock; Pop` written by another program is left alone until you edit that field; after an edit it is stored as two values.
- **Names joined with `/`**: Some older MP3 tags (ID3v2.3) hold several artists as one text, `Miles Davis/John Coltrane`. This is shown as one value and is not split, because a `/` can be part of a name (AC/DC). Retype it with `;` to store separate values.
- **Other programs**: Players and taggers that read only the first value of a tag (ffmpeg does, for MP3, M4A, WMA, WAV and WavPack) show the first value only.
- **Several files**: With several files selected, a field counts as the same only when the files hold exactly the same values in the same order.

## Editing History
- **Bottom panel**: Click to expand the editing history view
- **Timeline view**: See all changes in chronological order
- **Undo/Redo**: Revert or reapply any change in any order (up to 1000 changes)
- **Filename tracking**: Undo/redo works even after renaming files - filename changes don't break metadata edit history
- **Batch tracking**: Even bulk operations can be undone, whether they were applied to a folder or to a selection of files
- **Clear history**: Remove all history when needed

## Bulk Operations
- **Apply to File**: Save a single field to the current file
- **Save all fields to file**: Save all metadata fields to a single file at once
- **Apply to Folder**: Apply any field value to all files in the folder of the open file
- **Apply to N files**: With several files selected, apply a field value to exactly those files (see [Selecting Several Files](#selecting-several-files))
- **Album Art**: Upload once, apply to entire album folders or to a selection
- **Smart workflow**: Navigate → Edit → Apply to folder, or Select → Edit → Apply to N files

## Album Art Management
- **Upload**: Click "Upload" to choose new art
- **From URL**: Click "From URL", paste the web address of an image and press Enter or "Fetch". The server fetches the image and shows it; nothing is written until you apply it. JPEG, PNG, GIF and WebP images up to 10 MB are accepted, over `http` or `https`. Addresses on the local network (the server itself, `192.168.x.x`, `10.x.x.x` and the like) are refused, so the feature cannot be used to reach other devices on your network; download such an image and use "Upload" instead.
- **Apply to file**: Save only the album art without other metadata
- **Apply to folder**: Apply the same art to all files in the folder
- **Several files**: With several files selected the pane shows their art if they all share one image, or "Multiple images"; "Apply to N files" and "Delete" then act on every selected file
- **Delete**: Remove embedded album art
- **Size limit**: One album art change to a folder or a selection takes at most 2 GB of files (see [Selecting Several Files](#selecting-several-files))
- **Formats**: WAV and WavPack files cannot hold album art and are skipped
- **Auto-repair**: Corrupted art is automatically detected and fixed
