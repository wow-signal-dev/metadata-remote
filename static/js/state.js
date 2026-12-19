/*
 * Metadata Remote - Intelligent audio metadata editor
 * Copyright (C) 2025 Dr. William Nelson Leonard
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU Affero General Public License for more details.
 *
 * You should have received a copy of the GNU Affero General Public License
 * along with this program.  If not, see <https://www.gnu.org/licenses/>.
 */

/**
 * Centralized State Management for Metadata Remote
 * Manages all application state in a single location
 */

// Create namespace if it doesn't exist
window.MetadataRemote = window.MetadataRemote || {};

// State manager
window.MetadataRemote.State = {
    // Current file and metadata
    currentFile: null,
    currentPath: '',
    selectedListItem: null,
    selectedTreeItem: null,
    originalFilename: '',
    currentAlbumArt: null,
    pendingAlbumArt: null,
    originalMetadata: {},
    currentFiles: [],
    
    // Selection of files in the files pane. currentFile stays the focused file: the one
    // whose row has the focus and whose metadata was loaded last.
    selectedFiles: [],       // Paths of the selected files, in the order the list shows them
    selectionAnchor: null,   // Path a range (Shift-click, Shift+Arrow) is measured from
    selectMode: false,       // Select mode: rows show a checkbox, and a click or tap adds or removes the row
    includeSubfolders: false, // The files pane lists the files of every folder beneath the selected one too
    folderChosen: false,     // The user has chosen a folder (the root listed at startup does not count)
    filesListedOnce: false,  // A file list was asked for at least once
    filesTruncated: false,   // The list with subfolders was cut off at the server's limit
    loadFilesRequestId: 0,   // Counts file list requests, so that a late answer is dropped
    selectionShown: false,   // The metadata pane shows (or is loading) the selection of several files, not one file
    maxSelectedFiles: parseInt(document.body.dataset.maxSelectedFiles, 10) || 1000, // The most files the server takes in one selection (MAX_SELECTED_FILES in config.py)
    maxArtBytes: parseInt(document.body.dataset.maxArtBytes, 10) || 2147483648, // The most bytes of files the server takes in one album art request (MAX_ART_BYTES in config.py)
    multiSummary: null,      // While the metadata pane shows several files: the server's summary of them, with 'paths' (the files it describes). null while the pane shows one file
    
    // Theme state
    currentTheme: 'dark',
    
    // Tree and folder state
    treeData: {},
    rootHasAudio: false,     // Whether the library root itself holds audio files (shown as their own row)
    expandedFolders: new Set(),
    
    // Separate sort state for folders and files
    foldersSort: {
        method: 'date',      // 'name', 'date', 'size'
        direction: 'desc'    // 'asc', 'desc'
    },
    filesSort: {
        method: 'name',      // 'name', 'date', 'type', 'size'
        direction: 'asc'     // 'asc', 'desc'
    },
    
    // Filter state for both panes
    foldersFilter: '',       // Filter text for folders
    folderSearch: null,      // Result of the folder search while the folders filter has text: { query, tree, matchCount, truncated }
    filesFilter: '',         // Filter text for files
    
    // UI state for active dropdowns/filters
    activeFilterPane: null,      // 'folders', 'files', or null
    activeSortDropdown: null,    // 'folders', 'files', or null
    
    // UI state
    focusedPane: 'folders',
    savedPaneSizes: { folders: 25, files: 35 },
    isResizing: false,
    currentDivider: null,
    startX: 0,
    startWidths: {},
    helpBoxOpen: false,
    
    // Audio playback
    currentlyPlayingFile: null,
    
    // Timers and debouncing
    loadFileDebounceTimer: null,
    loadFileRequestId: 0,
    
    // Keyboard navigation
    keyRepeatTimer: null,
    keyRepeatDelayTimer: null,
    keyHeldDown: null,
    keyRepeatDelay: 200,
    keyRepeatInterval: 40,
    isKeyRepeating: false,
    
    // Folder editing state
    editingFolder: null,         // Currently editing folder element
    editingFolderData: null,     // Data about the editing operation
    isRenamingFolder: false,     // Prevent concurrent rename operations
    lastFolderEnterPress: 0,     // Track last Enter press for double-Enter detection
    
    // Header navigation state
    headerFocus: null,           // { pane: 'folders'|'files'|'metadata', iconType: 'help' or an entry of Keyboard.headerIcons }
    filterInputActive: null,     // 'folders'|'files'|null - tracks which filter input is active
    previousFocusBeforeHelp: null, // Stores focus state before navigating to help icon
    
    // Inference state
    inferenceActive: {},
    inferenceAbortControllers: {},
    
    // History state
    historyActions: [],
    selectedHistoryAction: null,
    historyPanelExpanded: false,
    historyPanelHeight: 400,
    historyListWidth: 50,
    isResizingHistoryPane: false,
    startHistoryListWidth: 50,
    processingUndoActionId: null,
    processingRedoActionId: null,  
    
    // The sort of both panes is remembered in the browser, as the theme is
    SORT_STORAGE_KEY: 'metadataRemote.sort',
    SORT_METHODS: {
        folders: ['name', 'date', 'size'],
        files: ['name', 'date', 'type', 'size']
    },
    SORT_DEFAULTS: {
        folders: { method: 'date', direction: 'desc' },
        files: { method: 'name', direction: 'asc' }
    },
    
    /**
     * Read the sort of both panes as it was chosen the last time in this browser.
     * A pane with nothing stored, or with something this version does not know, gets its default.
     * @returns {{folders: {method: string, direction: string}, files: {method: string, direction: string}}}
     */
    loadSort() {
        let stored = null;
        try {
            stored = JSON.parse(localStorage.getItem(this.SORT_STORAGE_KEY));
        } catch (err) { /* storage not available, or not what saveSort() wrote */ }
        
        const sort = {};
        for (const pane of ['folders', 'files']) {
            const entry = stored && stored[pane];
            const known = entry
                && this.SORT_METHODS[pane].includes(entry.method)
                && (entry.direction === 'asc' || entry.direction === 'desc');
            sort[pane] = known
                ? { method: entry.method, direction: entry.direction }
                : { ...this.SORT_DEFAULTS[pane] };
        }
        return sort;
    },
    
    /**
     * Remember the sort of both panes. Call it after changing foldersSort or filesSort.
     */
    saveSort() {
        try {
            localStorage.setItem(this.SORT_STORAGE_KEY, JSON.stringify({
                folders: this.foldersSort,
                files: this.filesSort
            }));
        } catch (err) { /* storage not available: the sort lasts until the page is closed */ }
    },
    
    // State management methods
    reset() {
        // Reset to initial state
        this.currentFile = null;
        this.currentPath = '';
        this.selectedListItem = null;
        this.selectedTreeItem = null;
        this.originalFilename = '';
        this.currentAlbumArt = null;
        this.pendingAlbumArt = null;
        this.originalMetadata = {};
        this.selectedFiles = [];
        this.selectionAnchor = null;
        this.selectMode = false;
        this.includeSubfolders = false;
        this.folderChosen = false;
        this.filesTruncated = false;
        this.selectionShown = false;
        this.multiSummary = null;
        this.currentlyPlayingFile = null;
        
        // Reset filter state; the sort of each pane is the one chosen the last time
        const sort = this.loadSort();
        this.foldersSort = sort.folders;
        this.filesSort = sort.files;
        this.foldersFilter = '';
        this.folderSearch = null;
        this.filesFilter = '';
        this.activeFilterPane = null;
        this.activeSortDropdown = null;
        
        // Clear timers
        if (this.loadFileDebounceTimer) {
            clearTimeout(this.loadFileDebounceTimer);
            this.loadFileDebounceTimer = null;
        }
        if (this.keyRepeatTimer) {
            clearInterval(this.keyRepeatTimer);
            this.keyRepeatTimer = null;
        }
        if (this.keyRepeatDelayTimer) {
            clearTimeout(this.keyRepeatDelayTimer);
            this.keyRepeatDelayTimer = null;
        }
    },
    
    // Get a copy of the state
    getSnapshot() {
        return {
            currentFile: this.currentFile,
            currentPath: this.currentPath,
            originalFilename: this.originalFilename,
            focusedPane: this.focusedPane,
            historyPanelExpanded: this.historyPanelExpanded,
            expandedFolders: Array.from(this.expandedFolders),
            foldersSort: { ...this.foldersSort },
            filesSort: { ...this.filesSort },
            foldersFilter: this.foldersFilter,
            filesFilter: this.filesFilter,
            activeFilterPane: this.activeFilterPane,
            activeSortDropdown: this.activeSortDropdown
        };
    }
};
