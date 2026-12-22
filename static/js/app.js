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
 * Main Application Logic for Metadata Remote
 * 
 * This file serves as the central coordinator for all modules:
 * - Initializes all modules with proper callbacks
 * - Provides global functions for HTML event handlers
 * - Manages cross-module communication through delegation
 */

// Ensure namespace exists
window.MetadataRemote = window.MetadataRemote || {};

// =============================
// Module References (Shortcuts)
// =============================
const State = window.MetadataRemote.State;
const API = window.MetadataRemote.API;
const ButtonStatus = window.MetadataRemote.UI.ButtonStatus;
const UIUtils = window.MetadataRemote.UI.Utilities;
const AudioPlayer = window.MetadataRemote.Audio.Player;
const PaneResize = window.MetadataRemote.UI.PaneResize;
const TreeNav = window.MetadataRemote.Navigation.Tree;
const KeyboardNav = window.MetadataRemote.Navigation.Keyboard;
const FilesManager = window.MetadataRemote.Files.Manager;
const MetadataEditor = window.MetadataRemote.Metadata.Editor;
const AlbumArt = window.MetadataRemote.Metadata.AlbumArt;
const InferenceUI = window.MetadataRemote.Metadata.Inference;
const HistoryManager = window.MetadataRemote.History.Manager;

// =============================
// Main Application Coordinator
// =============================
const AudioMetadataEditor = {
    // Whether a key is down, and how many rows were chosen for loading since it went
    // down (see loadNowOrAfterKeyRepeat)
    keyIsDown: false,
    rowsChosenByKeyPress: 0,

    /**
     * Initialize the entire application
     * Sets up all modules with proper callbacks and initializes UI
     */
    init() {
        // Reset state to ensure clean start
        State.reset();
        
        // A key that is held down sends keydown again and again: only the first one counts
        document.addEventListener('keydown', () => {
            if (!this.keyIsDown) {
                this.keyIsDown = true;
                this.rowsChosenByKeyPress = 0;
            }
        }, true);
        const keyReleased = () => { this.keyIsDown = false; };
        document.addEventListener('keyup', keyReleased, true);
        window.addEventListener('blur', keyReleased);
        
        // Initialize all modules with their required callbacks
        this.initializeModules();
        
        // Load initial data
        TreeNav.loadTree();
        TreeNav.updateSortUI();
        HistoryManager.loadHistory();
        
        // Set up UI state
        this.setupInitialUIState();
        
        // Initialize theme toggle
        if (window.MetadataRemote.UI.ThemeToggle) {
            // ThemeToggle does not initialize itself; it is started here
            window.MetadataRemote.UI.ThemeToggle.init();
        }
        this.setupHelpBox();

        // What's New dialog: shows itself when this browser has not seen the release yet
        if (window.MetadataRemote.UI.WhatsNew) {
            window.MetadataRemote.UI.WhatsNew.init();
        }
    },
    
    /**
     * Initialize all modules with their required callbacks
     */
    initializeModules() {
        // Navigation modules
        TreeNav.init(
            this.selectTreeItem.bind(this), 
            this.loadFiles.bind(this)
        );
        
        KeyboardNav.init({
            selectTreeItem: this.selectTreeItem.bind(this),
            selectFileItem: this.selectFileItem.bind(this),
            loadFile: this.loadFile.bind(this),
            loadFiles: this.loadFiles.bind(this)
        });
        
        // File management
        FilesManager.init({
            selectFileItem: this.selectFileItem.bind(this)
        });
        
        // Audio player
        AudioPlayer.init(document.getElementById('audio-player'));
        
        // Metadata modules
        MetadataEditor.init({
            loadHistory: () => HistoryManager.loadHistory(),
            hideInferenceSuggestions: (field) => InferenceUI.hideInferenceSuggestions(field)
        });
        
        AlbumArt.init({
            showStatus: UIUtils.showStatus,
            loadHistory: () => HistoryManager.loadHistory(),
            setFormEnabled: UIUtils.setFormEnabled
        });
        
        InferenceUI.setupInferenceHandlers();
        MetadataEditor.setupMetadataFieldListeners();
        
        // History management
        HistoryManager.init({
            showStatus: UIUtils.showStatus,
            loadFiles: this.loadFiles.bind(this),
            loadFile: this.loadFile.bind(this)
        });
        
        // Initialize field edit modal
        if (window.MetadataRemote.Metadata.FieldEditModal) {
            window.MetadataRemote.Metadata.FieldEditModal.init();
        }
        
        // Initialize transition controller
        if (window.MetadataRemote.Metadata.TransitionController) {
            window.MetadataRemote.Metadata.TransitionController.init();
        }
        
        // UI components
        PaneResize.initializePaneResize();
        PaneResize.initializeHistoryPanelResize(() => HistoryManager.toggleHistoryPanel());
    },
    
    /**
     * Set up initial UI state
     */
    setupInitialUIState() {
        const historyPanel = document.getElementById('history-panel');
        const metadataContent = document.querySelector('.metadata-content');
        
        if (historyPanel.classList.contains('expanded')) {
            metadataContent.style.paddingBottom = `${State.historyPanelHeight + 20}px`;
        }
        
        // Set up filename edit click handler
        const filenameDisplay = document.getElementById('current-filename');
        if (filenameDisplay) {
            filenameDisplay.onclick = this.handleFilenameEditClick.bind(this);
        }
    },

    /**
     * Set up help box functionality
     */
    setupHelpBox() {
        const helpButton = document.getElementById('help-button');
        const helpOverlay = document.getElementById('help-overlay');
        const helpBox = document.getElementById('help-box');
        const helpClose = document.getElementById('help-close');
        
        // Show help box
        const showHelp = () => {
            // Track when help was opened to prevent immediate closure
            State.helpBoxOpenTime = Date.now();
            State.helpBoxOpen = true;
            
            // Use CSS classes for proper display (the correct approach)
            helpOverlay.classList.add('active');
            helpBox.classList.add('active');
        };
        
        // Make showHelp globally accessible for keyboard navigation
        window.MetadataRemote.showHelp = showHelp;
        
        // Hide help box
        const hideHelp = () => {
            // Use CSS classes for proper hiding (the correct approach)
            helpOverlay.classList.remove('active');
            helpBox.classList.remove('active');
            State.helpBoxOpen = false;
            
            // If help was opened via keyboard navigation, restore focus to help button
            if (State.headerFocus && State.headerFocus.iconType === 'help') {
                const helpButton = document.getElementById('help-button');
                if (helpButton) {
                    helpButton.focus();
                    helpButton.classList.add('keyboard-focus');
                }
            }
        };
        
        // The "What's new" button in the help box closes the help first
        window.MetadataRemote.hideHelp = hideHelp;
        
        // Help button click
        helpButton.addEventListener('click', (e) => {
            e.stopPropagation();
            showHelp();
        });
        
        // Close button click
        helpClose.addEventListener('click', (e) => {
            e.stopPropagation();
            hideHelp();
        });
        
        // Overlay click (outside help box)
        helpOverlay.addEventListener('click', hideHelp);
        
        // Prevent clicks inside help box from closing it
        helpBox.addEventListener('click', (e) => {
            e.stopPropagation();
        });
        
        // Close on any key press (except the ones that open help)
        document.addEventListener('keydown', (e) => {
            if (State.helpBoxOpen) {
                // Don't close immediately on Enter key (which might have opened help)
                // Add a small delay to avoid closing help that was just opened
                if (e.key === 'Enter') {
                    // Check if this Enter key opened the help by seeing if it was just opened
                    const timeSinceOpen = Date.now() - (State.helpBoxOpenTime || 0);
                    if (timeSinceOpen < 100) {
                        return; // Don't close help that was just opened
                    }
                }
                
                e.preventDefault();
                hideHelp();
            }
        });
        
        // Also add help shortcut (?) when not in an input
        document.addEventListener('keydown', (e) => {
            if (e.key === '?' && !State.helpBoxOpen && 
                e.target.tagName !== 'INPUT' && e.target.tagName !== 'TEXTAREA') {
                e.preventDefault();
                showHelp();
            }
        });
    },
    
    // =============================
    // Core Navigation Methods
    // =============================
    
    selectTreeItem(item, isKeyboard = false) {
        if (State.selectedTreeItem) {
            State.selectedTreeItem.classList.remove('selected', 'keyboard-focus');
        }
        
        item.classList.add('selected', 'keyboard-focus');
        State.selectedTreeItem = item;
        State.focusedPane = 'folders';
        
        // Remove keyboard focus from files pane
        document.querySelectorAll('.files .keyboard-focus').forEach(el => {
            el.classList.remove('keyboard-focus');
        });
        
        // When called from keyboard navigation, ensure the item has DOM focus
        if (isKeyboard) {
            // Focus the tree item content div for proper keyboard navigation
            const treeItemContent = item.querySelector('.tree-item-content');
            if (treeItemContent) {
                treeItemContent.setAttribute('tabindex', '0');
                treeItemContent.focus();
            }
        }
        
        // Load files for the selected folder
        if (State.loadFileDebounceTimer) {
            clearTimeout(State.loadFileDebounceTimer);
        }
        
        const folderPath = item.dataset.path;
        if (folderPath !== undefined) {
            this.loadNowOrAfterKeyRepeat(() => this.loadFiles(folderPath));
        }
    },

    /**
     * Start a load for the row that was just chosen. A click or a single key press
     * loads at once (a load that is under way for another row is given up, see
     * Files.Manager). While a key is held down the rows go by many times a second:
     * then the load waits until the key has rested on a row for a moment.
     * "Held down": a key is down and has chosen a row before without being released.
     * (The key repeat handler cannot tell: a keyboard sends a new keydown for every
     * repeat, which the handler takes for a new press.) The server reads every file
     * it is asked for, also one the page has given up.
     * @param {Function} load - Starts the load
     * @param {number} [wait] - Milliseconds to wait in any case (0: load at once)
     */
    loadNowOrAfterKeyRepeat(load, wait = 0) {
        State.loadFileDebounceTimer = null;
        const repeating = this.keyIsDown && this.rowsChosenByKeyPress++ > 0;
        if (wait > 0 || repeating) {
            State.loadFileDebounceTimer = setTimeout(() => {
                State.loadFileDebounceTimer = null;
                load();
            }, Math.max(wait, 150));
        } else {
            load();
        }
    },

    /**
     * Give a file row the focus. Which rows are selected is kept in State.selectedFiles
     * (see Files.Manager): a row outside the selection becomes the selection, a row
     * inside a selection of several leaves it as it is.
     */
    selectFileItem(item, isKeyboard = false) {
        if (State.selectedListItem) {
            State.selectedListItem.classList.remove('keyboard-focus');
        }
        
        FilesManager.selectionFollowsFocus(item.dataset.filepath);
        item.classList.add('keyboard-focus');
        State.selectedListItem = item;
        State.focusedPane = 'files';
        
        // Remove keyboard focus from folders pane
        document.querySelectorAll('.folders .keyboard-focus').forEach(el => {
            el.classList.remove('keyboard-focus');
        });
        
        // Load file if keyboard navigation
        if (isKeyboard) {
            // Focus the list item for proper keyboard navigation
            item.setAttribute('tabindex', '0');
            item.focus();
            
            if (State.loadFileDebounceTimer) {
                clearTimeout(State.loadFileDebounceTimer);
            }
            // The load started below shows the selection too, if several files are selected
            FilesManager.cancelPendingSelectionLoad();
            
            const filepath = item.dataset.filepath;
            if (filepath) {
                // A selection of several files is read as a whole, which takes longer and
                // cannot be given up on the server: it waits until the selection rests
                const several = State.selectedFiles.length > 1;
                this.loadNowOrAfterKeyRepeat(() => this.loadFile(filepath, item), several ? 300 : 0);
            }
        }
    },

    // =============================
    // File Operations
    // =============================
    
    async loadFiles(folderPath) {
        await FilesManager.loadFiles(folderPath);
    },

    async loadFile(filepath, listItem) {
        await FilesManager.loadFile(filepath, listItem);
    },
    
    // =============================
    // UI Event Handlers
    // =============================
    
    handleFilenameEditClick() {
        if (!State.currentFile) return;
        // Several files are shown: there is no one name to change
        if (MetadataEditor.isSelection()) return;
        
        document.getElementById('current-filename').style.display = 'none';
        document.querySelector('.filename-edit').style.display = 'flex';
        const input = document.getElementById('filename-input');
        input.value = State.originalFilename;
        input.focus();
    },
    
    async saveFilename() {
        await FilesManager.saveFilename(
            ButtonStatus.showButtonStatus,
            this.loadFiles.bind(this),
            () => HistoryManager.loadHistory()
        );
    }
};

// =============================
// Global Function Bindings
// =============================
// These functions are required for HTML onclick handlers

// Navigation
function setSortMethod(method) {
    TreeNav.setSortMethod(method);
}

// File operations
function saveFilename() {
    AudioMetadataEditor.saveFilename();
}

function resetFilename() {
    FilesManager.resetFilename();
}

function cancelFilenameEdit() {
    FilesManager.cancelFilenameEdit();
}

// Album art operations
function handleArtUpload(event) {
    AlbumArt.handleArtUpload(event);
}

function deleteAlbumArt() {
    AlbumArt.deleteAlbumArt();
}

function saveAlbumArt() {
    AlbumArt.saveAlbumArt();
}

function applyArtToFolder() {
    AlbumArt.applyArtToFolder();
}

// Metadata operations
function applyFieldToFolder(field) {
    MetadataEditor.applyFieldToFolder(field, 
        ButtonStatus.showButtonStatus,
        UIUtils.setFormEnabled
    );
}

function saveFieldToFile(field) {
    MetadataEditor.saveFieldToFile(field, ButtonStatus.showButtonStatus);
}

function save() {
    MetadataEditor.save(ButtonStatus.showButtonStatus);
}

function resetForm() {
    MetadataEditor.resetForm(ButtonStatus.showButtonStatus);
}

// History operations
function toggleHistoryPanel() {
    HistoryManager.toggleHistoryPanel();
}

function undoAction() {
    HistoryManager.undoAction();
}

function redoAction() {
    HistoryManager.redoAction();
}

function clearHistory() {
    HistoryManager.clearHistory();
}

// =============================
// Application Initialization
// =============================
// Make AudioMetadataEditor globally accessible for keyboard navigation
window.AudioMetadataEditor = AudioMetadataEditor;

document.addEventListener('DOMContentLoaded', () => {
    AudioMetadataEditor.init();
});
