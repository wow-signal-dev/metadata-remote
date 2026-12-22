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
 * File Management Module for Metadata Remote
 * Handles file loading, metadata loading, and filename operations
 */

(function() {
    // Create namespace if it doesn't exist
    window.MetadataRemote = window.MetadataRemote || {};
    window.MetadataRemote.Files = window.MetadataRemote.Files || {};
    
    // Create shortcuts
    const State = window.MetadataRemote.State;
    const API = window.MetadataRemote.API;
    const UIUtils = window.MetadataRemote.UI.Utilities;
    const AudioPlayer = window.MetadataRemote.Audio.Player;
    
    // Store callbacks that will be set during initialization
    let selectFileItemCallback = null;
    let showInferenceSuggestionsCallback = null;
    let hideInferenceSuggestionsCallback = null;
    
    // Timer of a metadata pane load that a change of the selection asked for
    let selectionTimer = null;
    const SELECTION_DELAY = 300;
    
    // A file's metadata usually arrives within a few milliseconds. The fields of the
    // file shown before stay on screen (switched off) for this long before the loading
    // indicator takes their place, so that the pane does not blink at every file.
    const LOADING_INDICATOR_DELAY = 150;
    let loadingIndicatorTimer = null;
    // While they stay, the fields of another file are made inert (see loadFile). A browser
    // too old for that (before Chrome 102, Firefox 112, Safari 15.5) does not keep them:
    // there the loading indicator takes their place at once, as it did before 1.4.0.
    const INERT_SUPPORTED = 'inert' in HTMLElement.prototype;
    
    // The request of the metadata pane and of the file list that is under way: given up
    // when another one is started. That spares the download of an answer nobody waits
    // for. The server cannot see it and still does the work for a row left behind (it
    // takes one request at a time), so the page must not ask for every row passed.
    let paneRequest = null;
    let listRequest = null;
    
    window.MetadataRemote.Files.Manager = {
        /**
         * Initialize the files manager with required callbacks
         * @param {Object} callbacks - Object containing callback functions
         */
        init(callbacks) {
            selectFileItemCallback = callbacks.selectFileItem;
            showInferenceSuggestionsCallback = callbacks.showInferenceSuggestions;
            hideInferenceSuggestionsCallback = callbacks.hideInferenceSuggestions;
            
            // Set up the new file controls instead of the old filter box
            this.setupFileControls();
            
            // The metadata pane follows the selection (not while a refresh holds the pane: see applyRefreshedFiles)
            document.addEventListener('mdrm:selection-changed', (e) => {
                if (holdPane) this.cancelPendingSelectionLoad(); else this.selectionChanged((e.detail && e.detail.paths) || []);
            });
        },
        
        /**
         * Set up filter and sort controls for files pane
         */
        setupFileControls() {
            // Filter button toggle
            const filterBtn = document.getElementById('files-filter-btn');
            const filterContainer = document.getElementById('files-filter');
            const filterInput = document.getElementById('files-filter-input');
            
            if (filterBtn && filterContainer && filterInput) {
                filterBtn.addEventListener('click', () => {
                    const isActive = filterContainer.classList.contains('active');
                    
                    // Close any open sort dropdown
                    document.getElementById('files-sort-dropdown').classList.remove('active');
                    State.activeSortDropdown = null;
                    
                    filterContainer.classList.toggle('active');
                    filterBtn.classList.toggle('active');
                    State.activeFilterPane = isActive ? null : 'files';
                    
                    if (!isActive) {
                        filterInput.focus();
                        State.focusedPane = 'files';
                    }
                });
                
                // Filter input handler
                filterInput.addEventListener('input', (e) => {
                    State.filesFilter = e.target.value;
                    // Re-render the file list with the new filter
                    this.renderFileList();
                });
            }
            
            // Sort field button
            const sortBtn = document.getElementById('files-sort-btn');
            const sortDropdown = document.getElementById('files-sort-dropdown');
            const sortDirection = document.getElementById('files-sort-direction');
            const sortIndicator = document.getElementById('files-sort-indicator');
            
            if (sortBtn && sortDropdown) {
                sortBtn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    
                    // Close filter if open
                    filterContainer.classList.remove('active');
                    filterBtn.classList.remove('active');
                    State.activeFilterPane = null;
                    
                    const isActive = sortDropdown.classList.contains('active');
                    sortDropdown.classList.toggle('active');
                    State.activeSortDropdown = isActive ? null : 'files';
                    State.focusedPane = 'files';
                });
                
                // Sort direction toggle
                sortDirection.addEventListener('click', (e) => {
                    e.stopPropagation();
                    State.filesSort.direction = State.filesSort.direction === 'asc' ? 'desc' : 'asc';
                    State.saveSort();
                    this.updateSortUI();
                    this.renderFileList();
                });
                
                // Sort options
                sortDropdown.querySelectorAll('.sort-option').forEach(option => {
                    option.addEventListener('click', (e) => {
                        e.stopPropagation();
                        const sortBy = option.dataset.sort;
                        
                        // Use smart defaults for direction based on field
                        State.filesSort.method = sortBy;
                        // Date and size typically start descending (newest/largest first)
                        State.filesSort.direction = (sortBy === 'date' || sortBy === 'size') ? 'desc' : 'asc';
                        State.saveSort();
                        
                        this.updateSortUI();
                        this.renderFileList();
                        sortDropdown.classList.remove('active');
                        State.activeSortDropdown = null;
                    });
                });
            }
            
            // Select mode: rows show a checkbox, and a click or tap adds or removes the row
            const selectBtn = document.getElementById('files-select-btn');
            if (selectBtn) {
                selectBtn.addEventListener('click', () => {
                    this.setSelectMode(!State.selectMode);
                    State.focusedPane = 'files';
                });
            }
            
            // Select all: shown by the CSS in the phone layout while select mode is on
            const selectAllBtn = document.getElementById('files-select-all-btn');
            if (selectAllBtn) {
                selectAllBtn.addEventListener('click', () => {
                    this.selectAllFromButton();
                    State.focusedPane = 'files';
                });
            }
            
            // Include subfolders: list the files of every folder beneath the selected one too.
            // One switch with a button in the folders header and one in the files header:
            // it changes what choosing a folder lists, and on a phone only one pane is on screen.
            document.querySelectorAll('.subfolders-btn').forEach(button => {
                button.addEventListener('click', () => {
                    this.setIncludeSubfolders(!State.includeSubfolders);
                    State.focusedPane = button.id.startsWith('folders') ? 'folders' : 'files';
                });
            });
            
            // Close dropdowns on outside click
            document.addEventListener('click', (e) => {
                if (!e.target.closest('#files-sort-dropdown') && !e.target.closest('#files-sort-btn')) {
                    sortDropdown.classList.remove('active');
                    if (State.activeSortDropdown === 'files') {
                        State.activeSortDropdown = null;
                    }
                }
            });
        },
        
        /**
         * Update the sort UI to reflect current state
         */
        updateSortUI() {
            const sortBtn = document.getElementById('files-sort-btn');
            const sortIndicator = document.getElementById('files-sort-indicator');
            const sortDropdown = document.getElementById('files-sort-dropdown');
            
            if (!sortBtn || !sortIndicator || !sortDropdown) return;
            
            // Update button title
            const fieldNames = {
                name: 'Name',
                date: 'Date',
                type: 'Type',
                size: 'Size'
            };
            sortBtn.title = `Sort by: ${fieldNames[State.filesSort.method] || 'Name'}`;
            
            // Update direction indicator
            sortIndicator.textContent = State.filesSort.direction === 'asc' ? '▲' : '▼';
            
            // Update active option in dropdown
            sortDropdown.querySelectorAll('.sort-option').forEach(option => {
                option.classList.toggle('active', option.dataset.sort === State.filesSort.method);
            });
        },

        /**
         * Switch select mode on or off. Switching on leaves the selection as it is.
         * Switching off goes back to the focused file, as Escape does: without the
         * checkboxes a selection of several files is easy to overlook, and what is
         * selected is what the metadata pane writes to.
         * @param {boolean} on
         */
        setSelectMode(on) {
            const wasOn = State.selectMode;
            State.selectMode = !!on;
            if (wasOn && !State.selectMode && State.selectedFiles.length > 1) {
                this.collapseSelection();
            }
            const button = document.getElementById('files-select-btn');
            if (button) {
                button.classList.toggle('active', State.selectMode);
                button.setAttribute('aria-pressed', String(State.selectMode));
                button.title = State.selectMode ? 'Stop selecting several files' : 'Select several files';
            }
            const pane = document.getElementById('files-pane');
            if (pane) pane.classList.toggle('select-mode', State.selectMode);
        },
        
        /**
         * Switch "Include subfolders" on or off and list the current folder again.
         * Off whenever the page is loaded: a large library is never walked unasked.
         * @param {boolean} on
         */
        setIncludeSubfolders(on) {
            State.includeSubfolders = !!on;
            document.querySelectorAll('.subfolders-btn').forEach(button => {
                button.classList.toggle('active', State.includeSubfolders);
                button.setAttribute('aria-pressed', String(State.includeSubfolders));
                button.title = State.includeSubfolders ? 'Subfolders are included: show each folder alone' : 'Include subfolders';
            });
            // Before the user has chosen a folder there is no list to change
            if (!State.folderChosen) {
                return Promise.resolve();
            }
            // The same folder: files that stay in the list stay selected
            return this.loadFiles(State.currentPath);
        },
        
        /**
         * Format file size in human-readable format
         * @param {number} bytes - Size in bytes
         * @returns {string} Formatted size
         */
        formatFileSize(bytes) {
            if (bytes === 0) return '0 B';
            const k = 1024;
            const sizes = ['B', 'KB', 'MB', 'GB'];
            const i = Math.floor(Math.log(bytes) / Math.log(k));
            return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
        },
        
        /**
         * Format Unix timestamp to readable date
         * @param {number} timestamp - Unix timestamp
         * @returns {string} Formatted date
         */
        formatDate(timestamp) {
            if (!timestamp) return 'Unknown';
            const date = new Date(timestamp * 1000);
            return date.toLocaleDateString();
        },
        
        /**
         * Load and display files in a folder
         * @param {string} folderPath - Path to the folder
         */
        async loadFiles(folderPath) {
            // A selection belongs to one folder's list: another folder starts without one.
            // A reload of the same folder (after a rename, a write, an undo) keeps it by path.
            if (folderPath !== State.currentPath) {
                const hadSelection = State.selectedFiles.length > 0;
                State.selectedFiles = [];
                State.selectionAnchor = null;
                if (hadSelection) {
                    document.dispatchEvent(new CustomEvent('mdrm:selection-changed', { detail: { paths: [] } }));
                }
            }
            State.currentPath = folderPath;
            // The page lists the library root by itself when it starts: that is not a
            // choice, and switching "Include subfolders" on must not walk the whole
            // library because of it
            if (folderPath !== '' || State.filesListedOnce) {
                State.folderChosen = true;
            }
            State.filesListedOnce = true;
            document.getElementById('file-count').textContent = '(loading...)';
            
            // Playback goes on when another folder is chosen (1.4.0, the playing bar)
            
            // A list with subfolders can take a while: an answer that arrives after
            // another list was asked for is dropped
            const requestId = ++State.loadFilesRequestId;
            listed = null;  // no list to refresh until this one has arrived
            if (listRequest) listRequest.abort();
            const request = listRequest = new AbortController();
            try {
                const data = await API.loadFiles(folderPath, State.includeSubfolders, request.signal);
                if (requestId !== State.loadFilesRequestId) {
                    return;
                }
                
                // Store the raw file data
                State.currentFiles = data.files;
                State.filesTruncated = !!data.truncated;
                listed = { path: folderPath, recursive: !!data.recursive };
                // Update count before filtering
                document.getElementById('file-count').textContent = `(${data.files.length})`;
                
                // Render the file list (which will apply filtering and sorting)
                this.renderFileList();
                
                // Update sort UI to reflect current state
                this.updateSortUI();
                
                // Let other modules (e.g. the mobile layout) know the list is ready
                document.dispatchEvent(new CustomEvent('mdrm:files-loaded', {
                    detail: { path: folderPath, count: data.files.length }
                }));
                
            } catch (err) {
                if (requestId !== State.loadFilesRequestId) {
                    return;
                }
                console.error('Error loading files:', err);
                UIUtils.showStatus('Error loading files', 'error');
                document.getElementById('file-count').textContent = '(error)';
            }
        },
        
        /**
         * Sort files based on current sort settings
         * @param {Array} files - Files to sort
         * @returns {Array} Sorted files
         */
        sortFiles(files) {
            return [...files].sort((a, b) => {
                let aVal, bVal;
                
                switch (State.filesSort.method) {
                    case 'name':
                        aVal = a.name.toLowerCase();
                        bVal = b.name.toLowerCase();
                        break;
                    case 'date':
                        // Need to get file dates from backend
                        // For now, use 0 as placeholder
                        aVal = a.date || 0;
                        bVal = b.date || 0;
                        break;
                    case 'type':
                        const aExt = a.name.split('.').pop().toLowerCase();
                        const bExt = b.name.split('.').pop().toLowerCase();
                        aVal = aExt;
                        bVal = bExt;
                        break;
                    case 'size':
                        // Need to get file sizes from backend
                        // For now, use 0 as placeholder
                        aVal = a.size || 0;
                        bVal = b.size || 0;
                        break;
                    default:
                        aVal = a.name.toLowerCase();
                        bVal = b.name.toLowerCase();
                }
                
                if (State.filesSort.direction === 'asc') {
                    return aVal > bVal ? 1 : -1;
                } else {
                    return aVal < bVal ? 1 : -1;
                }
            });
        },
        
        /**
         * Sort and render files (called from UI controls)
         */
        sortAndRenderFiles() {
            this.renderFileList();
        },
        
        /**
         * Render the file list with current filter and sort settings
         */
        renderFileList() {
            const list = document.getElementById('file-list');
            list.innerHTML = '';
            
            if (!State.currentFiles || State.currentFiles.length === 0) {
                const li = document.createElement('li');
                li.textContent = State.includeSubfolders ? 'No audio files found in this folder or its subfolders' : 'No audio files found';
                li.style.color = '#999';
                li.style.cursor = 'default';
                list.appendChild(li);
                
                // A folder that only holds other folders: offer their files. Shown too
                // while it is not yet known whether the folder has subfolders.
                const children = State.treeData[State.currentPath];
                const mayHaveSubfolders = !children || children.some(child => child.type === 'folder');
                if (!State.includeSubfolders && State.folderChosen && mayHaveSubfolders) {
                    const offer = document.createElement('li');
                    offer.className = 'file-list-notice';
                    const button = document.createElement('button');
                    button.type = 'button';
                    button.className = 'file-list-action';
                    button.id = 'show-subfolder-files';
                    button.textContent = 'Show files in subfolders';
                    button.addEventListener('click', () => this.setIncludeSubfolders(true));
                    offer.appendChild(button);
                    list.appendChild(offer);
                    
                    // The folder's children arrive on their own: take the offer away
                    // again if it turns out to have no subfolders
                    if (!children) {
                        const path = State.currentPath;
                        let tries = 0;
                        const timer = setInterval(() => {
                            const known = State.treeData[path];
                            if (++tries > 30 || !offer.isConnected) {
                                clearInterval(timer);
                            } else if (known) {
                                clearInterval(timer);
                                if (!known.some(child => child.type === 'folder')) offer.remove();
                            }
                        }, 100);
                    }
                }
                this.setSelection([]);
                return;
            }
            
            // Apply filter
            const filterValue = State.filesFilter.toLowerCase().trim();
            let filteredFiles = State.currentFiles;
            
            if (filterValue.length > 0) {
                filteredFiles = State.currentFiles.filter(file => 
                    file.name.toLowerCase().includes(filterValue)
                );
            }
            
            // Apply sorting
            const sortedFiles = this.sortFiles(filteredFiles);
            
            // The selection lives in the list as shown: a file the filter has taken out of
            // the list leaves the selection, so nothing that is not shown is ever written.
            // Sorting changes the order only. With nothing selected, the open file is,
            // if it is in the list.
            const shown = new Set(sortedFiles.map(file => file.path));
            let selection = State.selectedFiles.filter(path => shown.has(path));
            if (selection.length === 0 && shown.has(State.currentFile)) {
                selection = [State.currentFile];
            }
            const selected = new Set(selection);
            
            // The server stops a list with subfolders at a limit: say that it is not complete
            if (State.filesTruncated) {
                const notice = document.createElement('li');
                notice.className = 'file-list-notice';
                notice.textContent = `Only the first ${State.currentFiles.length.toLocaleString('en-US')} files are listed. Choose a folder further down to see the rest.`;
                list.appendChild(notice);
            }
            
            // Render each file
            sortedFiles.forEach(file => {
                const li = document.createElement('li');
                li.dataset.filepath = file.path;
                
                // Shown in select mode only (CSS); ticked when the row is selected
                const checkbox = document.createElement('span');
                checkbox.className = 'file-check';
                checkbox.setAttribute('aria-hidden', 'true');
                li.appendChild(checkbox);
                
                // The rows are new: keep the selection, and the open file as the focused row
                if (selected.has(file.path)) {
                    li.classList.add('selected');
                }
                if (file.path === State.currentFile) {
                    State.selectedListItem = li;
                }
                
                const fileInfo = document.createElement('div');
                fileInfo.className = 'file-info';
                
                const nameDiv = document.createElement('div');
                const formatEmoji = UIUtils.getFormatEmoji(file.name);
                const musicIcon = document.createTextNode(formatEmoji + ' ');
                nameDiv.appendChild(musicIcon);
                nameDiv.appendChild(document.createTextNode(file.name));
                
                // Add format badge
                const badgeHtml = UIUtils.getFormatBadge(file.name);
                nameDiv.insertAdjacentHTML('beforeend', badgeHtml);
                
                fileInfo.appendChild(nameDiv);

                // Show date or size when sorted by those fields
                if (State.filesSort.method === 'date' || State.filesSort.method === 'size') {
                    const metaDiv = document.createElement('div');
                    metaDiv.className = 'file-meta';
                    metaDiv.style.cssText = 'font-size: 0.75rem; color: #999; margin-top: 0.1rem;';
                    
                    if (State.filesSort.method === 'date' && file.date) {
                        metaDiv.textContent = this.formatDate(file.date);
                    } else if (State.filesSort.method === 'size' && file.size) {
                        metaDiv.textContent = this.formatFileSize(file.size);
                    }
                    
                    fileInfo.appendChild(metaDiv);
                }
                
                if (file.folder !== '.') {
                    const folderDiv = document.createElement('div');
                    folderDiv.className = 'file-folder';
                    folderDiv.textContent = file.folder;
                    fileInfo.appendChild(folderDiv);
                }
                
                li.appendChild(fileInfo);
                
                const playButton = document.createElement('div');
                playButton.className = 'play-button';
                playButton.innerHTML = '<span class="play-icon">▶</span><span class="pause-icon">❚❚</span><span class="play-spinner"></span>';
                
                const isWMA = file.name.toLowerCase().endsWith('.wma');
                
                if (isWMA) {
                    playButton.classList.add('disabled');
                    playButton.disabled = true;
                    playButton.title = 'WMA playback not supported in browsers';
                } else {
                    playButton.onclick = (e) => {
                        e.stopPropagation();
                        AudioPlayer.togglePlayback(file.path, playButton);
                    };
                }
                li.appendChild(playButton);
                
                li.onclick = (e) => {
                    if (!e.target.closest('.play-button')) {
                        this.handleRowClick(e, file.path, li);
                    }
                };
                // Shift-click and Ctrl-click select rows, not the text between them
                li.onmousedown = (e) => {
                    if (e.shiftKey || e.ctrlKey || e.metaKey) {
                        e.preventDefault();
                    }
                };
                list.appendChild(li);
            });
            
            // Stored in the order shown; also updates the count in the header
            this.setSelection(sortedFiles.map(file => file.path).filter(path => selected.has(path)));
            
            // The rows are new: restore the playing state of the track that is playing
            AudioPlayer.syncPlayButtons();
        },

        // =============================
        // Selection of several files
        // =============================
        
        /**
         * The rows of the file list, in the order shown
         * @returns {Array<HTMLElement>}
         */
        fileRows() {
            return Array.from(document.querySelectorAll('#file-list li[data-filepath]'));
        },
        
        /**
         * Make the given files the selection. Files that are not in the list as shown are
         * left out; the selection is kept in the order shown. Marks the rows, updates the
         * count in the header and announces the change ('mdrm:selection-changed').
         * @param {Array<string>} paths - Paths of the files to select
         */
        setSelection(paths) {
            const wanted = new Set(paths);
            const rows = this.fileRows();
            const selection = [];
            rows.forEach(row => {
                const isSelected = wanted.has(row.dataset.filepath);
                row.classList.toggle('selected', isSelected);
                if (isSelected) selection.push(row.dataset.filepath);
            });
            
            const changed = selection.length !== State.selectedFiles.length
                || selection.some((path, i) => path !== State.selectedFiles[i]);
            State.selectedFiles = selection;
            if (State.selectionAnchor && !selection.includes(State.selectionAnchor)) {
                State.selectionAnchor = null;
            }
            
            const count = document.getElementById('file-count');
            if (count) {
                // The header of the phone layout has no room for the long form
                const Mobile = window.MetadataRemote.UI && window.MetadataRemote.UI.Mobile;
                const short = !!Mobile && Mobile.isMobileLayout();
                if (selection.length < 2) {
                    count.textContent = `(${rows.length})`;
                } else if (short) {
                    count.textContent = `(${selection.length} of ${rows.length})`;
                } else {
                    count.textContent = `(${rows.length}, ${selection.length} selected)`;
                }
            }
            
            if (changed) {
                document.dispatchEvent(new CustomEvent('mdrm:selection-changed', {
                    detail: { paths: selection.slice() }
                }));
            }
        },
        
        /**
         * Select one file only. A range started later is measured from it.
         * @param {string} path - Path of the file
         */
        selectOnly(path) {
            this.setSelection([path]);
            State.selectionAnchor = path;
        },
        
        /**
         * Called when a row gets the focus. A row outside the selection becomes the
         * selection; a row inside it leaves the selection as it is.
         * @param {string} path - Path of the row's file
         */
        selectionFollowsFocus(path) {
            if (path && !State.selectedFiles.includes(path)) {
                this.selectOnly(path);
            }
        },
        
        /**
         * Select every row from the anchor to the given file, in the order shown, in
         * place of the present selection. Without an anchor in the list, the range
         * starts at the focused file.
         * @param {string} path - Path of the file the range ends at
         */
        selectRangeTo(path) {
            const paths = this.fileRows().map(row => row.dataset.filepath);
            let anchor = State.selectionAnchor;
            if (!anchor || !paths.includes(anchor)) {
                anchor = paths.includes(State.currentFile) ? State.currentFile : path;
            }
            const from = paths.indexOf(anchor);
            const to = paths.indexOf(path);
            if (to === -1) return;
            this.setSelection(paths.slice(Math.min(from, to), Math.max(from, to) + 1));
            State.selectionAnchor = anchor;
        },
        
        /**
         * Select every file in the list as shown. The focused file stays the focused one.
         */
        selectAll() {
            const anchor = State.selectionAnchor;
            this.setSelection(this.fileRows().map(row => row.dataset.filepath));
            if (anchor && State.selectedFiles.includes(anchor)) {
                State.selectionAnchor = anchor;
            }
        },
        
        /**
         * The "Select all" button of the files header (phone layout, select mode):
         * what Ctrl+A does with a keyboard.
         */
        selectAllFromButton() {
            this.selectAll();
            // A list of one file that was not open yet: nobody else would show it
            if (State.selectedFiles.length === 1 && !State.selectionShown && State.currentFile !== State.selectedFiles[0]) {
                this.showFocusedFile();
            }
        },
        
        /**
         * Reduce a selection of several files to the focused file.
         * @returns {boolean} Whether there was anything to reduce
         */
        collapseSelection() {
            if (State.selectedFiles.length < 2) return false;
            const keep = State.selectedFiles.includes(State.currentFile) ? State.currentFile : State.selectedFiles[0];
            this.selectOnly(keep);
            return true;
        },
        
        /**
         * A click on a file row. Plain: that file alone, as always. Ctrl or Cmd, or any
         * click in select mode: the row joins or leaves the selection. Shift: the range
         * from the anchor to the row.
         * The clicked row becomes the focused file and its metadata is loaded.
         * @param {MouseEvent} e - The click
         * @param {string} path - Path of the row's file
         * @param {HTMLElement} li - The row
         */
        handleRowClick(e, path, li) {
            if (e.shiftKey) {
                this.selectRangeTo(path);
            } else if (e.ctrlKey || e.metaKey || State.selectMode) {
                if (!State.selectedFiles.includes(path)) {
                    this.setSelection(State.selectedFiles.concat(path));
                    State.selectionAnchor = path;
                } else if (State.selectedFiles.length > 1) {
                    this.setSelection(State.selectedFiles.filter(selectedPath => selectedPath !== path));
                    State.selectionAnchor = null;
                    if (path !== State.currentFile) {
                        // The focused file is still selected: nothing else changes
                        return;
                    }
                    // The focused file left the selection: the focus goes to the nearest
                    // selected row above it, or else the first one below
                    const paths = this.fileRows().map(row => row.dataset.filepath);
                    const position = paths.indexOf(path);
                    const above = State.selectedFiles.filter(selectedPath => paths.indexOf(selectedPath) < position);
                    const next = above.length ? above[above.length - 1] : State.selectedFiles[0];
                    const row = this.fileRows().find(candidate => candidate.dataset.filepath === next);
                    if (row) this.loadFile(next, row);
                    return;
                } else {
                    // The only selected file stays selected
                    return;
                }
            } else {
                this.selectOnly(path);
            }
            this.loadFile(path, li);
        },
        
        /**
         * Load metadata for a specific file
         * @param {string} filepath - Path to the file
         * @param {HTMLElement} listItem - The list item element
         * @param {Object} [options] - keepPendingLoad: leave a debounced folder or file load pending
         */
        async loadFile(filepath, listItem, options) {
            // Increment request ID to track this as the latest request
            const requestId = ++State.loadFileRequestId;
            const request = this.newPaneRequest();
            
            // Whether the pane shows one file, completely: its fields can stay until the
            // new ones are there. Anything else (nothing, a selection, a load under way)
            // gives way to the loading indicator at once.
            const wrapper = document.getElementById('metadata-content-wrapper');
            const fileShown = !State.selectionShown && !!(State.metadata && State.metadata.file_path)
                && wrapper.style.display !== 'none' && !wrapper.classList.contains('selection-refused');
            
            // Playback goes on when another file is opened (1.4.0): it is stopped from the
            // playing bar, by starting another file, and when the playing file ends or is gone
            
            // Hide all inference suggestions
            const fields = ['title', 'artist', 'album', 'albumartist', 'date', 'genre', 'composer', 'track', 'disc'];
            fields.forEach(field => {
                if (window.MetadataRemote.Metadata.Inference) {
                    window.MetadataRemote.Metadata.Inference.hideInferenceSuggestions(field);
                }
            });
            
            // Clean up TransitionController monitoring for all fields
            if (window.MetadataRemote.Metadata.TransitionController) {
                window.MetadataRemote.Metadata.TransitionController.stopAllMonitoring();
            }
            
            if (State.loadFileDebounceTimer && !(options && options.keepPendingLoad)) {
                clearTimeout(State.loadFileDebounceTimer);
                State.loadFileDebounceTimer = null;
            }
            
            // Without a row: the file is not in the list as shown (another folder, a filter)
            if (listItem) {
                selectFileItemCallback(listItem);
            }
            this.cancelPendingSelectionLoad();
            
            State.currentFile = filepath;
            State.originalFilename = filepath.split('/').pop();
            
            // Several files are selected: this one is the focused file, and the pane
            // shows what the selected files have in common
            if (State.selectedFiles.length > 1) {
                return this.loadSelection();
            }
            
            State.selectionShown = false;
            State.multiSummary = null;
            if (window.MetadataRemote.Metadata && window.MetadataRemote.Metadata.Editor) {
                window.MetadataRemote.Metadata.Editor.applyTargetLabels();
            }
            document.getElementById('current-filename').textContent = State.originalFilename;
            document.getElementById('no-file-message').style.display = 'none';
            document.getElementById('metadata-section').style.display = 'block';
            
            // Show loading indicator: at once, or if the answer takes a while (see fileShown)
            this.setLoadingText('Loading metadata...');
            wrapper.classList.remove('selection-refused');
            const keyboardLoad = !!(listItem && listItem.classList.contains('keyboard-focus'));
            const showLoading = () => {
                document.getElementById('metadata-loading-indicator').style.display = 'flex';
                wrapper.style.display = 'none';
                if (keyboardLoad) {
                    UIUtils.showStatus('Loading metadata...', 'success');
                }
            };
            this.cancelLoadingIndicator();

            // Clear all button statuses when loading a new file
            window.MetadataRemote.UI.ButtonStatus.clearAllButtonStatuses();
            
            this.cancelFilenameEdit();
            UIUtils.hideStatus();
            
            document.querySelectorAll('.apply-field-controls').forEach(controls => {
                controls.classList.remove('visible');
            });
            
            // The fields on screen belong to another file than the one writes now go to
            // (State.currentFile): until the answer is there they take no click, key or
            // focus, whatever switches the buttons of the page on meanwhile. Where the
            // browser cannot do that, they do not stay.
            const fieldsOfAnotherFile = fileShown && State.metadata.file_path !== filepath;
            if (fileShown && (INERT_SUPPORTED || !fieldsOfAnotherFile)) {
                if (fieldsOfAnotherFile) {
                    wrapper.inert = true;
                }
                loadingIndicatorTimer = setTimeout(() => {
                    loadingIndicatorTimer = null;
                    if (requestId === State.loadFileRequestId) showLoading();
                }, LOADING_INDICATOR_DELAY);
            } else {
                showLoading();
            }
            
            State.currentAlbumArt = null;
            State.pendingAlbumArt = null;
            
            UIUtils.setFormEnabled(false, true);
            
            try {
                const data = await API.getMetadata(filepath, request.signal);
                
                if (requestId !== State.loadFileRequestId) {
                    // A newer request has been made, discard this response
                    return;
                }
                this.cancelLoadingIndicator();
                    State.originalMetadata = {
                        title: data.title || '',
                        artist: data.artist || '',
                        album: data.album || '',
                        albumartist: data.albumartist || '',
                        date: data.date || '',
                        genre: data.genre || '',
                        composer: data.composer || '',
                        track: data.track || '',
                        disc: data.disc || ''
                    };
                    
                    
                    // Store all fields data if available, but don't overwrite standard fields
                    if (data.all_fields) {
                        const standardFields = ['title', 'artist', 'album', 'albumartist', 'date', 'genre', 'composer', 'track', 'disc'];
                        Object.entries(data.all_fields).forEach(([fieldId, fieldInfo]) => {
                            if (fieldInfo.value !== undefined && fieldInfo.value !== null) {
                                // Only store non-standard fields to avoid overwriting standard field values
                                if (!standardFields.includes(fieldId)) {
                                    State.originalMetadata[fieldId] = fieldInfo.value;
                                }
                            }
                        });
                    }
                    
                    // Standard field values will be set when fields are rendered
                    // Just ensure metadata is properly stored in State
                    State.metadata = data;
                
                // Render dynamic fields
                if (window.MetadataRemote.Metadata && window.MetadataRemote.Metadata.Editor) {
                    window.MetadataRemote.Metadata.Editor.renderMetadataFields(data);
                }
                
                // Hide loading indicator and show content
                document.getElementById('metadata-loading-indicator').style.display = 'none';
                wrapper.inert = false;
                wrapper.style.display = '';
                
                // Handle format limitations
                const formatLimitations = data.formatLimitations || {};
                const format = data.format || '';
                
                // Show format-specific warnings
                if (formatLimitations.hasLimitedMetadata) {
                    UIUtils.showStatus(`Note: ${format.toUpperCase()} files have limited metadata support`, 'warning');
                }
                
                // Handle album art
                const artDisplay = document.getElementById('art-display');
                const deleteBtn = document.querySelector('.delete-art-btn');
                const saveImageBtn = document.querySelector('.save-image-btn');
                const applyFolderBtn = document.querySelector('.apply-folder-btn');
                const uploadBtn = document.querySelector('.upload-btn');
                const urlArtBtn = document.querySelector('.url-art-btn');
                // One file is never refused for its size (a selection can be: AlbumArt.showSelectionArt)
                [uploadBtn, urlArtBtn].forEach(button => { if (button) delete button.dataset.artRefused; });
                
                // An image address being entered belonged to the file shown before
                if (window.MetadataRemote.Metadata.AlbumArt && window.MetadataRemote.Metadata.AlbumArt.hideArtUrlInput) {
                    window.MetadataRemote.Metadata.AlbumArt.hideArtUrlInput(false);
                }
                
                // Only handle album art if elements exist
                if (!artDisplay) {
                    console.error('Album art display element not found!');
                } else {
                
                // Check if format supports album art
                if (!formatLimitations.supportsAlbumArt) {
                    artDisplay.innerHTML = `<div class="album-art-placeholder" style="opacity: 0.5;">Album art not supported for ${format.toUpperCase()}</div>`;
                    if (deleteBtn) deleteBtn.style.display = 'none';
                    if (saveImageBtn) saveImageBtn.style.display = 'none';
                    if (applyFolderBtn) applyFolderBtn.style.display = 'none';
                    if (uploadBtn) {
                        uploadBtn.disabled = true;
                        uploadBtn.style.opacity = '0.5';
                        uploadBtn.title = `${format.toUpperCase()} format does not support embedded album art`;
                    }
                    if (urlArtBtn) {
                        urlArtBtn.disabled = true;
                        urlArtBtn.style.opacity = '0.5';
                        urlArtBtn.title = `${format.toUpperCase()} format does not support embedded album art`;
                    }
                } else {
                    if (uploadBtn) {
                        uploadBtn.disabled = false;
                        uploadBtn.style.opacity = '1';
                        uploadBtn.title = '';
                    }
                    if (urlArtBtn) {
                        urlArtBtn.disabled = false;
                        urlArtBtn.style.opacity = '1';
                        urlArtBtn.title = '';
                    }
                    
                    if (data.hasArt && data.art) {
                        State.currentAlbumArt = data.art;
                        const albumArtSrc = `data:image/jpeg;base64,${data.art}`;
                        // Calculate and display metadata
                        const AlbumArt = window.MetadataRemote.Metadata.AlbumArt;
                        if (AlbumArt && AlbumArt.displayAlbumArtWithMetadata) {
                            AlbumArt.displayAlbumArtWithMetadata(albumArtSrc, artDisplay);
                        } else {
                            // Fallback if module not loaded
                            artDisplay.innerHTML = `<img src="${albumArtSrc}" class="album-art">`;
                        }
                        if (deleteBtn) deleteBtn.style.display = 'block';
                        if (saveImageBtn) saveImageBtn.style.display = 'none';
                        if (applyFolderBtn) applyFolderBtn.style.display = 'none';
                    } else {
                        artDisplay.innerHTML = '<div class="album-art-placeholder">No album art</div>';
                        if (deleteBtn) deleteBtn.style.display = 'none';
                        if (saveImageBtn) saveImageBtn.style.display = 'none';
                        if (applyFolderBtn) applyFolderBtn.style.display = 'none';
                    }
                }
                } // Close the else block for artDisplay check
                
                UIUtils.setFormEnabled(true, true);
                
                if (listItem && listItem.classList.contains('keyboard-focus')) {
                    UIUtils.hideStatus();
                }
            } catch (err) {
                // Check if this is still the most recent request before showing error
                if (requestId === State.loadFileRequestId) {
                    console.error('Error loading metadata:', err);
                    this.cancelLoadingIndicator();
                    // The pane still holds the fields of the file shown before. No file is
                    // open now: the pane goes back to "Select a file", so that nothing of
                    // that file can be written to this one. The row stays selected; a click
                    // on it tries again.
                    State.currentFile = null;
                    State.originalFilename = '';
                    State.metadata = null;
                    State.originalMetadata = {};
                    document.getElementById('metadata-loading-indicator').style.display = 'none';
                    wrapper.inert = false;
                    wrapper.style.display = '';
                    document.getElementById('metadata-section').style.display = 'none';
                    document.getElementById('no-file-message').style.display = '';
                    UIUtils.setFormEnabled(true, true);
                    UIUtils.showStatus('Error loading metadata', 'error');
                }
            }
        },
        
        // =============================
        // Several files in the metadata pane
        // =============================
        
        /**
         * The selection changed. With several files selected the metadata pane shows
         * what they have in common, a moment after the last change (a held Shift+Arrow
         * changes it many times a second). When a selection of several is reduced to
         * one file or to none, the pane goes back to one file.
         * @param {Array<string>} paths - The selected files
         */
        selectionChanged(paths) {
            if (paths.length > 1) {
                this.cancelPendingSelectionLoad();
                selectionTimer = setTimeout(() => {
                    selectionTimer = null;
                    this.loadSelection();
                }, SELECTION_DELAY);
            } else if (State.selectionShown) {
                this.cancelPendingSelectionLoad();
                selectionTimer = setTimeout(() => {
                    selectionTimer = null;
                    this.showFocusedFile();
                }, SELECTION_DELAY);
            } else {
                // One file, and the pane shows one file: whoever selected it loads it
                this.cancelPendingSelectionLoad();
            }
        },
        
        /**
         * Drop a pane load that a change of the selection asked for and that has not
         * started. For callers that load the pane themselves.
         */
        cancelPendingSelectionLoad() {
            if (selectionTimer) {
                clearTimeout(selectionTimer);
                selectionTimer = null;
            }
        },
        
        /**
         * Show one file in the metadata pane again: the selected one, else the focused one.
         */
        showFocusedFile() {
            if (State.selectedFiles.length > 1) {
                return this.loadSelection();
            }
            const path = State.selectedFiles[0] || State.currentFile;
            if (!path) return Promise.resolve();
            const row = this.fileRows().find(candidate => candidate.dataset.filepath === path) || null;
            // A folder or file that is about to be loaded (app.js debounces both with one
            // timer) is not to be dropped for this
            return this.loadFile(path, row, { keepPendingLoad: true });
        },
        
        /**
         * Show the selected files in the metadata pane: the fields with the value all
         * of them share, or marked as holding several values; their album art.
         * An answer that arrives after another load was started is dropped.
         */
        async loadSelection() {
            const paths = State.selectedFiles.slice();
            if (paths.length < 2) {
                return this.showFocusedFile();
            }
            
            this.cancelPendingSelectionLoad();
            const requestId = ++State.loadFileRequestId;
            const request = this.newPaneRequest();
            this.cancelLoadingIndicator();
            const Editor = window.MetadataRemote.Metadata.Editor;
            const AlbumArt = window.MetadataRemote.Metadata.AlbumArt;
            
            // From here on the pane belongs to the selection; until the answer is there,
            // nothing can be written (see Editor.targetFiles)
            State.selectionShown = true;
            State.multiSummary = null;
            
            ['title', 'artist', 'album', 'albumartist', 'date', 'genre', 'composer', 'track', 'disc'].forEach(field => {
                if (window.MetadataRemote.Metadata.Inference) {
                    window.MetadataRemote.Metadata.Inference.hideInferenceSuggestions(field);
                }
            });
            if (window.MetadataRemote.Metadata.TransitionController) {
                window.MetadataRemote.Metadata.TransitionController.stopAllMonitoring();
            }
            
            const wrapper = document.getElementById('metadata-content-wrapper');
            const count = paths.length.toLocaleString('en-US');
            document.getElementById('current-filename').textContent = `${count} files`;
            document.getElementById('no-file-message').style.display = 'none';
            document.getElementById('metadata-section').style.display = 'block';
            // Reading many files for the first time takes a while: say what is going on
            this.setLoadingText(`Reading ${count} files…`);
            document.getElementById('metadata-loading-indicator').style.display = 'flex';
            wrapper.style.display = 'none';
            wrapper.inert = false;
            wrapper.classList.remove('selection-refused');
            
            window.MetadataRemote.UI.ButtonStatus.clearAllButtonStatuses();
            this.cancelFilenameEdit();
            UIUtils.hideStatus();
            Editor.applyTargetLabels();
            
            State.currentAlbumArt = null;
            State.pendingAlbumArt = null;
            
            UIUtils.setFormEnabled(false, true);
            
            // More files than the server takes in one selection: the page refuses, without
            // asking. The pane shows the reason and nothing else, and no summary is kept,
            // so nothing can be written (see Editor.targetFiles).
            if (paths.length > State.maxSelectedFiles) {
                const empty = { standard_fields: {}, existing_standard_fields: {}, all_fields: {} };
                State.originalMetadata = {};
                State.metadata = empty;
                Editor.renderMetadataFields(empty);
                Editor.showSelectionNotice(null, `${count} files are selected. At most ${State.maxSelectedFiles.toLocaleString('en-US')} files can be changed at once: select fewer files.`);
                if (AlbumArt) {
                    AlbumArt.hideArtUrlInput(false);
                    AlbumArt.showSelectionArt(null);
                }
                wrapper.classList.add('selection-refused');
                document.getElementById('metadata-loading-indicator').style.display = 'none';
                wrapper.style.display = '';
                UIUtils.setFormEnabled(true, true);
                return;
            }
            
            let failure = null;
            try {
                const summary = await API.getMetadataSummary(paths, request.signal);
                if (requestId !== State.loadFileRequestId) {
                    return;
                }
                
                summary.paths = paths;
                State.multiSummary = summary;
                
                const data = Editor.selectionMetadata(summary);
                State.originalMetadata = Editor.originalValues(data);
                State.metadata = data;
                Editor.renderMetadataFields(data);
                Editor.showSelectionNotice(summary);
                
                if (AlbumArt) {
                    AlbumArt.hideArtUrlInput(false);
                    AlbumArt.showSelectionArt(summary);
                }
            } catch (err) {
                if (requestId !== State.loadFileRequestId) {
                    return;
                }
                console.error('Error loading the metadata of the selected files:', err);
                failure = err;
                
                // Nothing of the file shown before may stay on screen under "N files"
                const empty = { standard_fields: {}, existing_standard_fields: {}, all_fields: {} };
                State.originalMetadata = {};
                State.metadata = empty;
                Editor.renderMetadataFields(empty);
                Editor.showSelectionNotice(null, err.message || 'The selected files could not be read');
                if (AlbumArt) {
                    AlbumArt.hideArtUrlInput(false);
                    AlbumArt.showSelectionArt(null);
                }
            }
            
            document.getElementById('metadata-loading-indicator').style.display = 'none';
            document.getElementById('metadata-content-wrapper').style.display = '';
            UIUtils.setFormEnabled(true, true);
            
            if (failure) {
                UIUtils.showStatus(failure.message || 'Error loading metadata', 'error');
            }
        },
        
        /**
         * Give up the request the metadata pane is waiting for, if any, and start the
         * next one. For the two loads of the pane (one file, a selection).
         * @returns {AbortController} Its signal goes to the new request
         */
        newPaneRequest() {
            if (paneRequest) paneRequest.abort();
            paneRequest = new AbortController();
            return paneRequest;
        },
        
        /**
         * Drop a loading indicator that is waiting to be shown (LOADING_INDICATOR_DELAY)
         */
        cancelLoadingIndicator() {
            if (loadingIndicatorTimer) {
                clearTimeout(loadingIndicatorTimer);
                loadingIndicatorTimer = null;
            }
        },
        
        /**
         * The text beside the spinner while the metadata pane is being read
         * @param {string} text
         */
        setLoadingText(text) {
            const label = document.querySelector('#metadata-loading-indicator .loading-text');
            if (label) label.textContent = text;
        },
        
        /**
         * Cancel filename editing and restore display
         */
        cancelFilenameEdit() {
            document.getElementById('current-filename').style.display = 'inline';
            document.querySelector('.filename-edit').style.display = 'none';
        },
        
        /**
         * Reset filename input to original value
         */
        resetFilename() {
            document.getElementById('filename-input').value = State.originalFilename;
        },
        
        /**
         * Save the new filename
         * @param {Function} showButtonStatus - Callback to show button status
         * @param {Function} loadFilesCallback - Callback to reload files
         * @param {Function} loadHistoryCallback - Callback to reload history
         */
        async saveFilename(showButtonStatus, loadFilesCallback, loadHistoryCallback) {
            const button = document.querySelector('.filename-save');
            const newName = document.getElementById('filename-input').value.trim();
            if (!newName || newName === State.originalFilename) {
                this.cancelFilenameEdit();
                return;
            }
            
            UIUtils.setFormEnabled(false);
            showButtonStatus(button, 'Renaming...', 'processing');
            
            // Another file may be opened before the answer is there
            const oldPath = State.currentFile;
            try {
                const result = await API.renameFile(oldPath, newName);
                
                if (result.status === 'success') {
                    // The server may have changed the name (it appends the extension
                    // when it was left out), so take the final name from its answer
                    const finalName = result.newPath.split('/').pop();
                    // The selection is kept by path: it follows the new name
                    State.selectedFiles = State.selectedFiles.map(path => path === oldPath ? result.newPath : path);
                    if (State.selectionAnchor === oldPath) State.selectionAnchor = result.newPath;
                    // The pane follows too, unless it has gone on to another file
                    if (State.currentFile === oldPath) {
                        State.currentFile = result.newPath;
                        State.originalFilename = finalName;
                        if (State.metadata && State.metadata.file_path === oldPath) {
                            State.metadata.file_path = result.newPath;
                        }
                        document.getElementById('current-filename').textContent = finalName;
                        document.getElementById('filename-input').value = finalName;
                    }
                    showButtonStatus(button, 'Renamed!', 'success', 800);
                    loadFilesCallback(State.currentPath);
                    loadHistoryCallback();
                    AudioPlayer.pathChanged(oldPath, result.newPath, false);  // a playing file follows its new name
                    // Leave the edit row visible long enough for the status to be seen
                    setTimeout(() => {
                        // Another file may have been opened in the meantime
                        if (State.currentFile !== result.newPath) return;
                        this.cancelFilenameEdit();
                        // Restore focus to filename display after successful save
                        document.getElementById('current-filename').focus();
                    }, 800);
                } else {
                    showButtonStatus(button, result.error || 'Error', 'error');
                }
            } catch (err) {
                console.error('Error renaming file:', err);
                // err.message is the server's reason ("File already exists", ...)
                showButtonStatus(button, err.message || 'Error', 'error');
            }
            
            UIUtils.setFormEnabled(true);
        },
        
        // =============================
        // Following changes made to the library outside the app
        // =============================
        
        /**
         * The files the metadata pane shows: the open file, or the files of the selection shown
         * @returns {Array<string>} Paths
         */
        paneFiles() {
            if (State.selectionShown) {
                return (State.multiSummary ? State.multiSummary.paths : State.selectedFiles).slice();
            }
            return State.currentFile ? [State.currentFile] : [];
        },
        
        /**
         * Read the file list that is shown from the server again and merge what changed.
         * Nothing is cleared, nothing says "loading", playback goes on and the metadata
         * pane is not read again. An answer that arrives after another list was asked
         * for is dropped.
         * @param {Object} [options] - manual: the user asked for it (the refresh button)
         * @returns {Promise<Object>} {requests, changed, skipped: true when a long list
         *                            with subfolders was left alone}
         */
        async refreshFiles(options = {}) {
            const result = { requests: 0, changed: false, skipped: false };
            const shown = listed;
            
            // No list yet, or another one is on its way
            if (!shown || shown.path !== State.currentPath || shown.recursive !== State.includeSubfolders) {
                return result;
            }
            // A long list with subfolders walks a large part of the library
            if (shown.recursive && !options.manual
                && (State.filesTruncated || State.currentFiles.length > AUTO_REFRESH_RECURSIVE_FILES)) {
                result.skipped = true;
                return result;
            }
            
            const requestId = State.loadFilesRequestId;
            let files;
            let truncated = false;
            result.requests++;
            try {
                const data = await API.loadFiles(shown.path, shown.recursive);
                files = data.files || [];
                truncated = !!data.truncated;
            } catch (err) {
                if (err.status !== 404) throw err;
                files = [];  // the folder itself is gone
            }
            if (requestId !== State.loadFilesRequestId || listed !== shown) {
                return result;
            }
            result.changed = this.applyRefreshedFiles(files, truncated);
            return result;
        },
        
        /**
         * Take a file list that was just read for the folder shown. When it holds the
         * same files, the page is not touched. Otherwise the list is drawn anew in
         * place: scroll position, selection (by path), outline, keyboard focus and
         * playback stay. Files that are gone leave the selection; the metadata pane is
         * not loaded anew where that would lose what it shows (see below).
         * @param {Array} files - The files as the server lists them now
         * @param {boolean} truncated - Whether the list was cut off at the server's limit
         * @returns {boolean} Whether the list on screen changed
         */
        applyRefreshedFiles(files, truncated) {
            const before = new Map(State.currentFiles.map(file => [file.path, file]));
            const after = new Set(files.map(file => file.path));
            
            if (files.length === before.size && files.every(file => before.has(file.path))
                && truncated === State.filesTruncated) {
                // The same files. A date or size that changed (a tag was saved) only
                // shows when the list is sorted by it
                let touched = false;
                files.forEach(file => {
                    const known = before.get(file.path);
                    if (known.date !== file.date || known.size !== file.size) {
                        known.date = file.date;
                        known.size = file.size;
                        touched = true;
                    }
                });
                if (!touched || (State.filesSort.method !== 'date' && State.filesSort.method !== 'size')) {
                    return false;
                }
                files = State.currentFiles;
            }
            
            const Editor = window.MetadataRemote.Metadata.Editor;
            const gone = path => before.has(path) && !after.has(path);
            
            // Files of the metadata pane that are gone. The pane is never loaded anew
            // for one file that is gone or when every file it shows is gone (there is
            // nothing to load), nor when it holds unsaved input: it stays as it is,
            // with a line that says so. Otherwise it follows the smaller selection.
            const shown = this.paneFiles();
            const goneShown = shown.filter(gone);
            const remaining = State.selectedFiles.filter(path => !gone(path));
            const hold = goneShown.length > 0 && (!State.selectionShown || goneShown.length === shown.length
                || remaining.length === 0 || Editor.hasUnsavedInput());
            if (State.selectionShown && !hold && gone(State.currentFile)) {
                // The focused file of the selection is gone: the first one that is left takes its place
                State.currentFile = remaining[0];
                State.originalFilename = remaining[0].split('/').pop();
            }
            const reappeared = !State.selectionShown && !!State.currentFile
                && !before.has(State.currentFile) && after.has(State.currentFile);
            
            if (State.currentlyPlayingFile && gone(State.currentlyPlayingFile)) {
                AudioPlayer.stopPlayback();
            }
            
            // What the rows carry and a list drawn anew would lose
            const list = document.getElementById('file-list');
            const rowPath = element => {
                const row = element && element.closest ? element.closest('#file-list li[data-filepath]') : null;
                return row ? row.dataset.filepath : null;
            };
            const outlined = rowPath(list.querySelector('li.keyboard-focus'));
            const focusInList = list.contains(document.activeElement);
            const focused = focusInList ? rowPath(document.activeElement) : null;
            const starting = rowPath(list.querySelector('.play-button.loading'));
            
            State.currentFiles = files;
            State.filesTruncated = truncated;
            holdPane = hold;
            try {
                UIUtils.keepScrollPosition(
                    document.querySelector('.files-scroll-area'),
                    'li[data-filepath]',
                    row => row.dataset.filepath,
                    () => this.renderFileList()
                );
            } finally {
                holdPane = false;
            }
            
            const rowOf = path => (path === null ? null : this.fileRows().find(row => row.dataset.filepath === path) || null);
            const outlinedRow = rowOf(outlined);
            if (outlinedRow) outlinedRow.classList.add('keyboard-focus');
            const startingRow = rowOf(starting);
            if (startingRow) startingRow.querySelector('.play-button').classList.add('loading');
            if (focusInList) {
                const focusedRow = rowOf(focused);
                if (focusedRow) {
                    focusedRow.setAttribute('tabindex', '0');
                    focusedRow.focus({ preventScroll: true });
                } else {
                    document.getElementById('files-pane').focus({ preventScroll: true });
                }
            }
            
            if (hold) {
                Editor.showGoneNotice(goneShown.length, shown.length);
            } else if (reappeared) {
                Editor.clearGoneNotice();
            }
            return true;
        },
        
        /**
         * The folder whose files are listed is no longer in the library (found by a
         * refresh of the folder tree): list another folder in its place. Files of the
         * metadata pane that were in the list are gone with it; the pane stays as it
         * is, with a line that says so.
         * @param {string} newPath - The folder to list instead
         * @returns {Promise}
         */
        listedFolderGone(newPath) {
            const inList = new Set((listed ? State.currentFiles : []).map(file => file.path));
            const shown = this.paneFiles();
            const goneShown = shown.filter(path => inList.has(path));
            if (goneShown.length) {
                window.MetadataRemote.Metadata.Editor.showGoneNotice(goneShown.length, shown.length);
            }
            // loadFiles announces the cleared selection before it first waits
            holdPane = goneShown.length > 0;
            try {
                return this.loadFiles(newPath);
            } finally {
                holdPane = false;
            }
        },
        
        /**
         * The folder whose files State.currentFiles holds
         * @returns {{path: string, recursive: boolean}|null} null while there is no list
         *          to refresh: none yet, one being read, or one that could not be read
         */
        listedFolder() {
            return listed;
        }
    };
    
    // What State.currentFiles holds: { path, recursive }. null while there is no list,
    // while one is being read and after one could not be read.
    let listed = null;
    
    // Set while a refresh takes files away that the metadata pane shows and the pane
    // is to stay as it is: the change of the selection then does not load it anew
    let holdPane = false;
    
    // With subfolders included, a refresh that nobody asked for (the tab came back)
    // reads the list again only when it is no longer than this
    const AUTO_REFRESH_RECURSIVE_FILES = 1000;
})();
