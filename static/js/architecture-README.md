# Metadata Remote - JavaScript Architecture Documentation

## Overview

Metadata Remote's JavaScript code has a modular architecture. It consists of 28 specialized modules coordinated by a central application controller (`app.js`), providing clean separation of concerns and maintainability. There is no build step and no framework: each module is a plain script loaded by `templates/index.html`. The server names every script, the stylesheet and the icons with a hash of the file's contents (`url_for('static', ...)` gives `/static/js/app.js?v=...`), so a browser keeps a file until it changes and fetches a changed one at the next page load: nothing has to be renamed or rebuilt after an edit (`core/static_assets.py`).

## Architecture Diagram

```
┌─────────────────────────────────────────────────────────────┐
│                        index.html                           │
│                    (Entry Point & UI)                       │
└─────────────────────────┬───────────────────────────────────┘
                          │
                          ▼
┌─────────────────────────────────────────────────────────────┐
│                        app.js                               │
│                  (Main Coordinator)                         │
│  • Initializes all modules with callbacks                   │
│  • Provides global functions for HTML handlers              │
│  • Manages cross-module communication                       │
└─────────────────────────┬───────────────────────────────────┘
                          │
        ┌─────────────────┴─────────────────┐
        │                                   │
        ▼                                   ▼
┌──────────────────┐              ┌──────────────────┐
│   Core Modules   │              │   UI Modules     │
├──────────────────┤              ├──────────────────┤
│ • state.js       │              │ • button-status  │
│ • api.js         │              │ • utilities      │
└──────────────────┘              │ • pane-resize    │
                                  │ • theme-toggle   │
                                  │ • mobile         │
                                  │ • whats-new      │
                                  └──────────────────┘
                                           │
    ┌──────────────┬───────────────┬───────┴────────┬──────────────────┐
    ▼              ▼               ▼                ▼                  ▼
┌─────────┐  ┌──────────────┐  ┌──────────┐  ┌────────────────────┐  ┌─────────┐
│ Audio   │  │ Navigation   │  │  Files   │  │  Metadata          │  │ History │
├─────────┤  ├──────────────┤  ├──────────┤  ├────────────────────┤  ├─────────┤
│ player, │  │ • tree       │  │ manager  │  │ • editor           │  │ manager │
│ playing-│  │ • keyboard   │  └──────────┘  │ • album-art        │  └─────────┘
│ bar     │  │ • router     │                │ • inference        │
└─────────┘  │ • state-     │                │ • transition-      │
             │   machine    │                │   controller       │
             │ • focus-     │                │ • field-edit-modal │
             │   manager    │                └────────────────────┘
             │ • keyboard-  │
             │   utils      │
             │ • contexts/* │
             │ • refresh    │
             └──────────────┘
```

## Module Structure

### Core Infrastructure (2 modules)
1. **state.js** - Centralized state management for the entire application
2. **api.js** - HTTP communication layer for all backend interactions

### UI Components (6 modules)
3. **ui/button-status.js** - Button state transitions and visual feedback
4. **ui/utilities.js** - General UI helpers and formatting utilities
5. **ui/pane-resize.js** - Resizable panels and history panel (pointer events: mouse, touch and pen)
6. **ui/theme-toggle.js** - Dark/light theme switching, remembered in `localStorage`
7. **ui/mobile.js** - Single-pane phone layout (tab bar, drill-down, Back navigation) and touch support

### Feature Modules (20 modules)
8. **audio/player.js** - Audio playback controls and streaming
9. **navigation/tree.js** - Folder tree structure, sorting, filtering and folder renaming; reads a folder's subfolders again whenever it is expanded and merges them into the rows on screen
10. **navigation/keyboard-utils.js** - Reusable keyboard handling, scrolling and event utilities
11. **navigation/focus-manager.js** - Focus state, indicators, history and visibility
12. **navigation/state-machine.js** - Navigation states and transitions
13. **navigation/router.js** - Routes keyboard events to handlers by key, state, context and target
14. **navigation/contexts/pane-navigation.js** - Navigation between the folders, files and metadata panes
15. **navigation/contexts/header-navigation.js** - Placeholder for header navigation (the logic lives in `keyboard.js`)
16. **navigation/contexts/list-navigation.js** - Arrow key navigation within the folder and file lists
17. **navigation/contexts/form-navigation.js** - Keyboard navigation within the metadata form
18. **navigation/keyboard.js** - Keyboard shortcuts, route registration, click-to-edit handling and the header icons the arrow keys walk through (`headerIcons`)
19. **files/manager.js** - File listing (with subfolders on request), filtering, selection of one or several files, select mode, metadata loading and filename editing
20. **metadata/editor.js** - Core metadata editing operations, for one file, a folder or a selection of files (`targetFiles()` says what a button writes to)
21. **metadata/album-art.js** - Album art upload, fetch from a URL, and management, for one file, a folder or a selection
22. **metadata/inference.js** - Intelligent metadata suggestions
23. **metadata/transition-controller.js** - Automatic switching between inline and modal editing by character count
24. **metadata/field-edit-modal.js** - Modal editor for oversized metadata fields
25. **history/manager.js** - Undo/redo functionality
27. **audio/playing-bar.js** - The playing bar (1.4.0): shown while a file is playing or paused, with play/pause, scrubber, times, volume and its keys; follows the audio element's events and initialises itself (loaded right after `player.js`; listed last because it was added last)
28. **ui/whats-new.js** - The What's New dialog (1.4.0): opens once per browser when the release its text describes is newer than the one that browser last saw (kept in `localStorage`), and from the help box; started by `app.js` (loaded right after `mobile.js`; listed last because it was added last)
26. **navigation/refresh.js** - Library refresh: reads the tree and the file list again when the tab or window comes back and when the refresh button is pressed (loaded right after `tree.js`; listed last so that the numbers above stay)

Scripts are loaded in this order: core, UI, audio, navigation (tree, refresh, utilities, contexts, keyboard), files, metadata, history, then `app.js`.

## Design Patterns

### 1. IIFE (Immediately Invoked Function Expression)
Every module is wrapped to prevent global namespace pollution:
```javascript
(function() {
    // Module code
})();
```

### 2. Namespace Pattern
All modules are organized under `window.MetadataRemote`:
```javascript
window.MetadataRemote = window.MetadataRemote || {};
window.MetadataRemote.Category = window.MetadataRemote.Category || {};
```

### 3. Module Pattern with Public API
Each module exposes only necessary methods:
```javascript
window.MetadataRemote.Module.Name = {
    init(callbacks) { },
    publicMethod() { }
};
```

### 4. Dependency Injection via Callbacks
Modules communicate through callbacks provided during initialization:
```javascript
ModuleName.init({
    callback1: otherModule.method,
    callback2: () => anotherModule.action()
});
```

A few modules initialize themselves on `DOMContentLoaded` and need no callbacks (for example `ui/theme-toggle.js`, `ui/mobile.js` and `navigation/refresh.js`).

### 5. Centralized State Management
All application state is managed in `state.js`.

### 6. DOM Events for Loose Coupling
Where a module only needs to announce something, it dispatches a custom DOM event instead of taking a callback:

| Event | Dispatched by | Target | Detail |
|-------|---------------|--------|--------|
| `mdrm:files-loaded` | `files/manager.js` (`loadFiles()`) | `document` | `{ path, count }` |
| `mdrm:refreshed` | `navigation/refresh.js` (`run()`), after every refresh | `document` | `{ manual, requests, treeChanged, filesChanged, foldersSkipped, filesSkipped, error }` |
| `themeChanged` | `ui/theme-toggle.js` | `document` | `{ theme }` |
| `panechange` | `navigation/contexts/pane-navigation.js` | `window` | `{ pane }` |

## Module Responsibilities

### state.js
- Maintains all application state (current file, metadata, UI state)
- Provides state reset (`State.reset()`)
- Remembers the sort of both panes in `localStorage` (key `metadataRemote.sort`): `loadSort()` is read by `reset()` at start-up, and the panes call `saveSort()` after changing `foldersSort` or `filesSort`
- Manages timers and debouncing

### api.js
- Centralizes all HTTP requests
- Handles error responses consistently
- Provides promise-based interface for all backend operations

### UI Modules
- **button-status.js**: Animated button state feedback (processing, success, error)
- **utilities.js**: Format detection, status messages, form management
- **pane-resize.js**: Draggable dividers for resizing panels and the history panel
- **theme-toggle.js**: Theme switch, `data-theme` attribute, logo swap (the two logo addresses come from the page, `data-logo-dark` and `data-logo-light` on `#app-logo`, so that they carry the files' versions), Alt+T shortcut
- **whats-new.js**: The What's New dialog. Its text is in `templates/index.html` (`#whats-new-box`) and the release it describes is that element's `data-release` ("major.minor"). On load the dialog opens when `localStorage` key `metadataRemote.whatsNewSeen` is missing or older than `data-release`; closing it stores `data-release`. A patch release leaves `data-release` alone, so nothing is shown. While it is open, a `keydown` listener on `window` (capture phase) keeps every key from the app's handlers. For a release with changes worth telling, replace the title, the list and the link in the template and set `data-release`
- **mobile.js**: Owns `body[data-mobile-pane]` (the pane shown on screens up to 768px wide), the bottom tab bar, drill-down taps, browser Back navigation, long-press folder rename, first-tap field editing and on-screen keyboard awareness. The layout itself is CSS (`static/css/main.css`, block "Mobile & touch optimization")

### Navigation Modules
- **tree.js**: Folder tree loading, sorting, filtering, expansion state and inline folder rename. `applyLevel()` merges a freshly read list of subfolders into the kept data and the rows on screen without touching rows that stay; `refreshLevels()` does that for the top level and every folder whose subfolders are on screen
- **refresh.js**: Decides when the lists are read again (tab visible, window focus, page restored from the back-forward cache, the 🔄 button), not more often than every five seconds unless asked, one request after the other; calls `Tree.refreshLevels()` and `Files.Manager.refreshFiles()`
- **keyboard.js**: Registers keyboard routes, global key handling, click-to-edit for metadata fields
- **router.js**, **state-machine.js**, **focus-manager.js**, **keyboard-utils.js**: Infrastructure for keyboard navigation
- **contexts/**: Per-area keyboard behaviour (panes, header, lists, form)

### File Management
- **files/manager.js**: File listing, metadata loading, filename editing, filtering. `refreshFiles()` reads the list shown again without clearing anything and `applyRefreshedFiles()` merges it (scroll position, selection, focus and playback stay). `loadFile()` and `loadSelection()` load a file or a selection into the metadata pane; see "Loading Into the Metadata Pane" below

### Metadata Modules
- **editor.js**: Field rendering and editing, field creation and deletion, batch operations, save/reset. Holds the test for answers that come late (`paneWatch()`, `writeAnsweredLate()`, `lateFailure()`; see "Answers That Come Late" below)
- **album-art.js**: Image upload, deletion, batch application. After a write has hidden the button that was pressed, `focusUploadIfKeyboardIsAdrift()` gives the keyboard to "Upload", but only if the keyboard is nowhere or on an album art button that is hidden or switched off by then
- **inference.js**: Smart suggestions based on filename/folder analysis
- **transition-controller.js**: Moves a field between inline input and modal editor as its length crosses the threshold
- **field-edit-modal.js**: The modal editor for long field content. 200 ms after it closes, `close()` gives the keyboard back to the field's button, but only from where the editor left it (inside its own box, or nowhere): if the user has clicked into another box by then, the keyboard stays there. After an apply was stored (`applied`), closing the editor by hand puts nothing back: the pane already holds the saved text. The editor closes itself a moment after an apply through `closeIfStill()`, which leaves an editor opened since alone (`openCount`)

### History Management
- **history/manager.js**: Action tracking, undo/redo operations, history panel UI. `undoAction()` and `redoAction()` take the selected action's id before their first request, so a row clicked meanwhile does not get the undo or redo. What was opened while the undo or redo ran stays: `reloadShown()` reads the pane again only if it was not loaded anew since the request, and another folder chosen meanwhile stays listed. An open file that is not in the list shown is read again if the action changed it

## Communication Flow

1. **User Interaction**: HTML elements trigger global functions via onclick handlers, or modules attach their own listeners
2. **Global Functions**: Defined in app.js, delegate to appropriate modules
3. **Module Methods**: Execute business logic using injected callbacks for cross-module communication
4. **State Updates**: Modules read/write to centralized state
5. **API Calls**: Modules use the API module for all backend communication
6. **UI Updates**: Modules update their UI components and trigger callbacks

## Adding New Features

To add a new feature to the application:

1. **Create a new module file** in the appropriate directory:
   ```javascript
   (function() {
       window.MetadataRemote = window.MetadataRemote || {};
       window.MetadataRemote.Category = window.MetadataRemote.Category || {};
       
       window.MetadataRemote.Category.ModuleName = {
           init(callbacks) {
               // Store callbacks for later use
           },
           
           // Public methods
       };
   })();
   ```

2. **Add initialization** in app.js:
   ```javascript
   ModuleName.init({
       requiredCallback: this.someMethod.bind(this)
   });
   ```

3. **Create global functions** for HTML event handlers if needed:
   ```javascript
   function myNewFeature() {
       ModuleName.myMethod();
   }
   ```

4. **Add script tag** to index.html in the appropriate order

5. **Update state.js** if new state properties are needed

6. **Make it work by touch**: do not rely on hover or double-click alone, give controls finger-sized targets under `@media (pointer: coarse)`, and check the layout in the single-pane view (`@media (max-width: 768px)`)

## File Organization

```
static/
├── js/
│   ├── app.js              # Main coordinator
│   ├── state.js            # State management
│   ├── api.js              # API communication
│   ├── audio/
│   │   ├── player.js       # Audio playback
│   │   └── playing-bar.js  # The playing bar (1.4.0)
│   ├── ui/
│   │   ├── button-status.js    # Button feedback
│   │   ├── utilities.js        # UI helpers
│   │   ├── pane-resize.js      # Panel resizing
│   │   ├── theme-toggle.js     # Dark/light theme
│   │   ├── mobile.js           # Phone layout and touch support
│   │   └── whats-new.js        # What's New dialog
│   ├── navigation/
│   │   ├── tree.js             # Tree navigation
│   │   ├── refresh.js          # Library refresh
│   │   ├── keyboard.js         # Keyboard handling
│   │   ├── keyboard-utils.js   # Keyboard utilities
│   │   ├── focus-manager.js    # Focus management
│   │   ├── state-machine.js    # Navigation states
│   │   ├── router.js           # Keyboard event routing
│   │   └── contexts/
│   │       ├── pane-navigation.js    # Between panes
│   │       ├── header-navigation.js  # Header controls
│   │       ├── list-navigation.js    # Folder and file lists
│   │       └── form-navigation.js    # Metadata form
│   ├── files/
│   │   └── manager.js      # File operations
│   ├── metadata/
│   │   ├── editor.js                 # Metadata editing
│   │   ├── album-art.js              # Album art handling
│   │   ├── inference.js              # Smart suggestions
│   │   ├── transition-controller.js  # Inline/modal switching
│   │   └── field-edit-modal.js       # Long-text editor
│   └── history/
│       └── manager.js      # History management
```

## Key Concepts for Contributors

### State Management
- All persistent state lives in `state.js`
- Modules should not maintain their own state beyond temporary UI state
- Use `State.reset()` for cleanup operations

### Error Handling
- API errors are handled in `api.js` and bubble up as exceptions
- UI modules should show appropriate error feedback using button-status or utilities

### Callbacks vs Direct References
- Modules receive callbacks during initialization rather than directly importing other modules
- This maintains loose coupling and makes testing easier

### Global Functions
- Required for HTML onclick handlers
- Should be minimal wrappers that delegate to module methods
- Defined at the bottom of app.js

### Loading Into the Metadata Pane
- **When a load starts** (`loadNowOrAfterKeyRepeat()` in `app.js`): a click or a single key press loads the folder or file at once. While a key is held down, the first row it chooses loads at once and further rows wait until the key has rested on one for 150 ms. "Held down" is judged by `keydown` and `keyup` listeners in `app.js`, not by the key repeat handler: a keyboard sends a new `keydown` for every repeat. A click that adds files to a selection reads it at once; every other change of a selection (Shift+Arrow, Ctrl+A, "Select all", a file taken out) waits until it has rested for 300 ms.
- **Only the last load counts**: every load into the pane, also one that fails, raises `State.loadFileRequestId`, and an answer with an older number is dropped. The request left behind is aborted. That spares the download only: the server handles one request at a time and still does the work, so the page must not ask for every row passed.
- **The fields shown before stay for up to 150 ms**, so that the pane does not blink; then the loading indicator takes their place. `State.currentFile` is already the new file in that time, so the fields of another file are made `inert` (`#metadata-content-wrapper`): they take no click, key or focus, and nothing of the old file can be written to the new one. A browser without `inert` (`INERT_SUPPORTED` in `files/manager.js`; before Chrome 102, Firefox 112, Safari 15.5) shows the loading indicator at once instead.
- **A load that fails** leaves no file open: the pane shows "Select a file to edit its metadata" and the row stays selected; a click on it tries again.

### Answers That Come Late
The user can open another file while a request is under way, so code after an `await` must not assume that the pane still shows what it showed before.
- **Take what you need before the request**: the path, the action's id, the image that is sent. Do not read `State.currentFile` or `State.selectedHistoryAction` again afterwards.
- **A write to the open file, its folder or its album art** takes `const paneMovedOn = Editor.paneWatch()` before its request. If `paneMovedOn()` is true when the answer comes, the pane has been loaded anew, and nothing of the pane or of the stored values in `State` is touched: call `Editor.writeAnsweredLate()`, which reads the history again, or `Editor.writeAnsweredLate(Editor.lateFailure(kind, target, reason))`, which shows an error that names the file. Ask again in timers that touch the pane after the answer, and after every further `await`. Undo and redo use the same test (`history/manager.js`). The long-field editor does the same in `storedAfterPaneMovedOn()` and `failedAfterPaneMovedOn()`. `createNewField()` does not use it: it ends by reading whatever the pane shows again.
- **A write to several files** can fail for some of them, and the button that would say so may be another file's by the time the answer comes. Pass what `Editor.partialFailure(verb, result)` returns to `writeAnsweredLate(failure, true)`: it reads the history again and shows the error box. Take `selectionLabel()` before the request; afterwards it counts another selection.
- **A new name for the file is not a new load**: the pane still holds what was written, so the answer to a write is taken.
- **A read** is stricter. "Reset" (`resetForm()`) drops its answer also when the file got another name meanwhile, and `refreshStoredField()` also when the field was saved again.
- **An image that comes while a write waits** ("Upload" and "From URL" can deliver one) was not sent. `save()`, `saveSelection()` and `saveAlbumArt()` compare `State.pendingAlbumArt` with the image they sent, `deleteAlbumArt()`, `applyArtToFolder()` and `writeArtToSelection()` with the one that was waiting when they were pressed; another image goes on waiting, shown with its buttons. (The last two switch "Upload" and "From URL" off while they run, but an image asked for before can still arrive: "Cancel" closes the address field and leaves the fetch running.)
- **An image that comes after the pane was loaded anew** is dropped: `handleArtUpload()` and `submitArtUrl()` take `paneWatch()` when they start to read or fetch it. A load does not look for an image that arrived while it was under way, so one that was kept would wait unseen and be written by the next "Save all fields".

### Performance Considerations
- When a file or folder is loaded: see "Loading Into the Metadata Pane"
- Keyboard repeat has custom implementation for smooth scrolling
- Inference requests are cancellable to prevent race conditions

### Mobile and Touch
- Which layout applies is decided by CSS media queries; JavaScript only tracks which pane to show
- Pane switching, drill-down and browser history handling in `mobile.js` are skipped unless `(max-width: 768px)` matches, so desktop behaviour is unaffected
- Touch gestures feed the existing handlers (a long-press dispatches the `dblclick` the tree already handles)

## Testing Approach

Each module can be tested independently by:
1. Mocking the required callbacks
2. Initializing the module with mock callbacks
3. Testing public methods
4. Verifying callback invocations

## Browser Compatibility

The application uses vanilla JavaScript with no framework dependencies, requiring:
- ES6 support (const, let, arrow functions, template literals) and async/await
- Fetch API for HTTP requests
- Flexbox and CSS Grid for layout, CSS custom properties for theming
- Pointer Events for divider dragging
- Optional, used when available: `inert` (see "Loading Into the Metadata Pane"), `visualViewport` (on-screen keyboard detection), `dvh` units, `env(safe-area-inset-*)`, `navigator.vibrate`
- No polyfills are currently included
