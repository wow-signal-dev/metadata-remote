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
 * Tree Navigation Management for Metadata Remote
 * Handles folder tree loading, building, sorting, filtering, and interaction
 */

(function() {
    // Create namespace if it doesn't exist
    window.MetadataRemote = window.MetadataRemote || {};
    window.MetadataRemote.Navigation = window.MetadataRemote.Navigation || {};
    
    // Create shortcuts
    const State = window.MetadataRemote.State;
    const API = window.MetadataRemote.API;
    const UIUtils = window.MetadataRemote.UI.Utilities;
    
    // Store callbacks that will be set during initialization
    let selectTreeItemCallback = null;
    let loadFilesCallback = null;
    
    // Folder search (folders filter): pending timer, number of the latest request,
    // and the folders that were open before the search replaced them
    let folderSearchTimer = null;
    let folderSearchRequest = 0;
    let expandedBeforeSearch = null;
    
    window.MetadataRemote.Navigation.Tree = {
        /**
         * Initialize the tree module with required callbacks
         * @param {Function} selectTreeItem - Callback for selecting tree items
         * @param {Function} loadFiles - Callback for loading files
         */
        init(selectTreeItem, loadFiles) {
            selectTreeItemCallback = selectTreeItem;
            loadFilesCallback = loadFiles;
            
            // Set up the new folder controls
            this.setupFolderControls();
        },
        
        /**
         * Set up filter and sort controls for folders pane
         */
        setupFolderControls() {
            // Filter button toggle
            const filterBtn = document.getElementById('folders-filter-btn');
            const filterContainer = document.getElementById('folders-filter');
            const filterInput = document.getElementById('folders-filter-input');
            
            if (filterBtn && filterContainer && filterInput) {
                filterBtn.addEventListener('click', () => {
                    const isActive = filterContainer.classList.contains('active');
                    
                    // Close any open sort dropdown
                    document.getElementById('folders-sort-dropdown').classList.remove('active');
                    State.activeSortDropdown = null;
                    
                    filterContainer.classList.toggle('active');
                    filterBtn.classList.toggle('active');
                    State.activeFilterPane = isActive ? null : 'folders';
                    
                    if (!isActive) {
                        filterInput.focus();
                        State.focusedPane = 'folders';
                    }
                });
                
                // Filter input handler
                filterInput.addEventListener('input', (e) => {
                    State.foldersFilter = e.target.value;
                    this.applyFoldersFilter();
                });
            }
            
            // Sort field button
            const sortBtn = document.getElementById('folders-sort-btn');
            const sortDropdown = document.getElementById('folders-sort-dropdown');
            const sortDirection = document.getElementById('folders-sort-direction');
            const sortIndicator = document.getElementById('folders-sort-indicator');
            
            if (sortBtn && sortDropdown) {
                sortBtn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    
                    // Close filter if open
                    filterContainer.classList.remove('active');
                    filterBtn.classList.remove('active');
                    State.activeFilterPane = null;
                    
                    const isActive = sortDropdown.classList.contains('active');
                    sortDropdown.classList.toggle('active');
                    State.activeSortDropdown = isActive ? null : 'folders';
                    State.focusedPane = 'folders';
                });
                
                // Sort direction toggle
                sortDirection.addEventListener('click', (e) => {
                    e.stopPropagation();
                    State.foldersSort.direction = State.foldersSort.direction === 'asc' ? 'desc' : 'asc';
                    State.saveSort();
                    this.updateSortUI();
                    this.rebuildTree();
                });
                
                // Sort options
                sortDropdown.querySelectorAll('.sort-option').forEach(option => {
                    option.addEventListener('click', (e) => {
                        e.stopPropagation();
                        const sortBy = option.dataset.sort;
                        
                        // When selecting a new field, always start with ascending
                        State.foldersSort.method = sortBy;
                        State.foldersSort.direction = 'asc';
                        State.saveSort();
                        
                        this.updateSortUI();
                        this.rebuildTree();
                        sortDropdown.classList.remove('active');
                        State.activeSortDropdown = null;
                    });
                });
            }
            
            // Close dropdowns on outside click
            document.addEventListener('click', (e) => {
                if (!e.target.closest('#folders-sort-dropdown') && !e.target.closest('#folders-sort-btn')) {
                    sortDropdown.classList.remove('active');
                    if (State.activeSortDropdown === 'folders') {
                        State.activeSortDropdown = null;
                    }
                }
            });
        },
        
        /**
         * The subfolders to show under a folder ('' for the root).
         * While a folder search is shown, a folder that matches or leads to a match
         * lists only its matching branches; any other folder lists all its subfolders.
         * @param {string} path - Folder path
         * @returns {Array} Tree items
         */
        itemsFor(path) {
            const search = State.folderSearch;
            if (search) {
                if (search.tree[path]) return search.tree[path];
                return path === '' ? [] : (State.treeData[path] || []);
            }
            return State.treeData[path] || [];
        },
        
        /**
         * React to a change of the folders filter text: search the whole library
         * (after a short pause in typing), or go back to the normal tree when the text is empty.
         */
        applyFoldersFilter() {
            clearTimeout(folderSearchTimer);
            
            if (!State.foldersFilter.trim()) {
                folderSearchRequest++;  // drop the answer of a search still under way
                if (State.folderSearch) {
                    State.folderSearch = null;
                    State.expandedFolders = expandedBeforeSearch || new Set();
                    expandedBeforeSearch = null;
                    this.rebuildTree();
                }
                return;
            }
            
            folderSearchTimer = setTimeout(() => this.runFolderSearch(), 250);
        },
        
        /**
         * Search the library for the current filter text and show the result
         */
        async runFolderSearch() {
            const query = State.foldersFilter.trim();
            if (!query) return;
            
            const request = ++folderSearchRequest;
            try {
                const data = await API.searchFolders(query);
                if (request !== folderSearchRequest) return;  // a newer search has started
                
                if (!State.folderSearch) {
                    expandedBeforeSearch = new Set(State.expandedFolders);
                }
                State.folderSearch = {
                    query,
                    tree: data.tree || {},
                    matchCount: data.matchCount || 0,
                    truncated: !!data.truncated
                };
                // Open every folder that leads to a match
                State.expandedFolders = new Set(Object.keys(State.folderSearch.tree).filter(path => path !== ''));
                this.rebuildTree();
            } catch (err) {
                if (request !== folderSearchRequest) return;
                console.error('Error searching folders:', err);
                UIUtils.showStatus(err.message || 'Error searching folders', 'error');
            }
        },
        
        /**
         * Load the initial tree structure
         */
        async loadTree() {
            try {
                // Set loading state
                document.getElementById('folder-count').textContent = '(loading...)';
                
                const data = await API.loadTree();
                State.treeData[''] = data.items;
                State.rootHasAudio = data.rootHasAudio === true;
                this.buildTreeFromData();
                this.updateSortUI(); // Initialize sort UI
            } catch (err) {
                console.error('Error loading tree:', err);
                UIUtils.showStatus('Error loading folders', 'error');
                // Set error state
                document.getElementById('folder-count').textContent = '(error)';
            }
        },

        /**
         * Build the tree from loaded data
         */
        buildTreeFromData() {
            const tree = document.getElementById('folder-tree');
            tree.innerHTML = '';
            
            const sortedItems = this.sortItems(this.itemsFor(''));
            
            // Audio files in the library root itself get a row of their own (not while searching)
            if (State.rootHasAudio && !State.folderSearch) {
                tree.appendChild(this.createRootItem());
            }
            
            let folderCount = 0;
            sortedItems.forEach(item => {
                if (item.type === 'folder') {
                    tree.appendChild(this.createTreeItem(item, 0));
                    folderCount++;
                }
            });
            
            // Update folder count in the header: top-level folders, or matches while searching
            const search = State.folderSearch;
            if (search) {
                document.getElementById('folder-count').textContent = `(${search.matchCount}${search.truncated ? '+' : ''})`;
                if (search.matchCount === 0) {
                    const empty = document.createElement('div');
                    empty.className = 'tree-empty';
                    empty.textContent = 'No matching folders';
                    tree.appendChild(empty);
                }
            } else {
                document.getElementById('folder-count').textContent = `(${folderCount})`;
            }
            
            // Auto-select the first folder on initial load
            const firstTreeItem = tree.querySelector('.tree-item');
            if (firstTreeItem && !State.selectedTreeItem) {
                // Use the callback to select with keyboard focus
                selectTreeItemCallback(firstTreeItem, true);
                // Also set the focused pane to folders
                State.focusedPane = 'folders';
            }
        },

        /**
         * Rebuild the entire tree maintaining expanded state
         */
        rebuildTree() {
            this.buildTreeFromData();
            
            State.expandedFolders.forEach(path => {
                const element = document.querySelector(`[data-path="${path}"]`);
                if (element) {
                    const children = element.querySelector('.tree-children');
                    if (children && this.itemsFor(path).length > 0) {
                        this.rebuildChildren(path, children, this.getLevel(path) + 1);
                        children.classList.add('expanded');
                        // Update folder icon
                        const icon = element.querySelector('.tree-icon');
                        if (icon) {
                            icon.innerHTML = '📂';
                        }
                    }
                }
            });
            
            if (State.selectedTreeItem) {
                const path = State.selectedTreeItem.dataset.path;
                const newSelected = document.querySelector(`[data-path="${path}"]`);
                if (newSelected) {
                    newSelected.classList.add('selected');
                    State.selectedTreeItem = newSelected;
                }
            }
        },

        /**
         * Get the depth level of a path
         * @param {string} path - Folder path
         * @returns {number} Depth level
         */
        getLevel(path) {
            return path ? path.split('/').length - 1 : 0;
        },

        /**
         * Rebuild children for a specific folder
         * @param {string} path - Folder path
         * @param {HTMLElement} container - Container element
         * @param {number} level - Depth level
         */
        rebuildChildren(path, container, level) {
            container.innerHTML = '';
            
            const sortedItems = this.sortItems(this.itemsFor(path));
            
            sortedItems.forEach(item => {
                if (item.type === 'folder') {
                    container.appendChild(this.createTreeItem(item, level));
                }
            });
        },

        /**
         * Create the row for the audio files in the library root itself.
         * It behaves as a folder with the path '' that cannot be expanded or renamed.
         * @returns {HTMLElement} Tree item element
         */
        createRootItem() {
            const div = document.createElement('div');
            div.className = 'tree-item tree-root-item';
            div.dataset.path = '';
            
            const content = document.createElement('div');
            content.className = 'tree-item-content';
            content.style.paddingLeft = '1.25rem';
            
            const icon = document.createElement('span');
            icon.className = 'tree-icon';
            icon.innerHTML = '🎵';
            
            const name = document.createElement('span');
            name.textContent = 'Top-level files';
            
            content.appendChild(icon);
            content.appendChild(name);
            
            // Empty: keyboard navigation expects every row to have this container
            const children = document.createElement('div');
            children.className = 'tree-children';
            
            div.appendChild(content);
            div.appendChild(children);
            
            content.onclick = (e) => {
                e.stopPropagation();
                selectTreeItemCallback(div);
            };
            
            return div;
        },

        /**
         * Create a tree item element
         * @param {Object} item - Item data
         * @param {number} level - Depth level
         * @returns {HTMLElement} Tree item element
         */
        createTreeItem(item, level) {
            const div = document.createElement('div');
            div.className = 'tree-item';
            div.dataset.path = item.path;
            
            const content = document.createElement('div');
            content.className = 'tree-item-content';
            // In a folder search, a folder shown only because it leads to a match is toned down
            if (State.folderSearch && item.match === false) {
                content.classList.add('filter-path');
            }
            content.style.paddingLeft = `${level * 1.5 + 1.25}rem`;
            
            const icon = document.createElement('span');
            icon.className = 'tree-icon';
            icon.innerHTML = State.expandedFolders.has(item.path) ? '📂' : '📁';
            
            const name = document.createElement('span');
            name.textContent = item.name;
            
            content.appendChild(icon);
            content.appendChild(name);
            
            const children = document.createElement('div');
            children.className = 'tree-children';
            
            div.appendChild(content);
            div.appendChild(children);
            
            content.onclick = (e) => {
                e.stopPropagation();
                selectTreeItemCallback(div);
                
                // Check if this folder has subfolders
                const hasSubfolders = State.treeData[item.path] && 
                                     State.treeData[item.path].some(child => child.type === 'folder');
                
                const isExpanded = children.classList.contains('expanded');
                
                // Read the subfolders whenever the folder is opened (another program may have
                // changed them), and when a folder search drew it before its own data was read
                if (!isExpanded || !State.treeData[item.path]) {
                    this.loadTreeChildren(item.path, children, level + 1);
                }
                
                if (!isExpanded) {
                    children.classList.add('expanded');
                    State.expandedFolders.add(item.path);
                    icon.innerHTML = '📂';
                } else {
                    children.classList.remove('expanded');
                    State.expandedFolders.delete(item.path);
                    icon.innerHTML = '📁';
                }
            };
            
            // Add double-click handler for rename
            content.ondblclick = (e) => {
                e.stopPropagation();
                e.preventDefault();
                this.startFolderRename(div, item);
            };
            
            if (State.expandedFolders.has(item.path) && this.itemsFor(item.path).length > 0) {
                const sortedItems = this.sortItems(this.itemsFor(item.path));
                sortedItems.forEach(child => {
                    if (child.type === 'folder') {
                        children.appendChild(this.createTreeItem(child, level + 1));
                    }
                });
                children.classList.add('expanded');
                icon.innerHTML = '📂';
            }
            
            return div;
        },

        /**
         * Read the subfolders of a folder from the server and merge them into what is
         * kept and shown (see applyLevel). Called whenever a folder is opened.
         * @param {string} path - Folder path
         * @returns {Promise<boolean>} Whether the rows on screen changed
         */
        loadTreeChildren(path) {
            // Kept while it is under way, for whoever needs the answer (pendingChildren)
            const load = (async () => {
                try {
                    const data = await API.loadTreeChildren(path);
                    
                    // Rows of folders that are still there stay as they are
                    return this.applyLevel(path, data.items || []);
                } catch (err) {
                    console.error('Error loading tree children:', err);
                    return false;
                } finally {
                    if (childrenLoads.get(path) === load) childrenLoads.delete(path);
                }
            })();
            childrenLoads.set(path, load);
            return load;
        },

        /**
         * Sort items based on current sort settings
         * @param {Array} items - Items to sort
         * @returns {Array} Sorted items
         */
        sortItems(items) {
            return items.sort((a, b) => {
                let comparison = 0;
                
                if (State.foldersSort.method === 'name') {
                    comparison = a.name.toLowerCase().localeCompare(b.name.toLowerCase());
                } else if (State.foldersSort.method === 'date') {
                    // Use created timestamp from the folder data
                    comparison = (a.created || 0) - (b.created || 0);
                } else if (State.foldersSort.method === 'size') {
                    // Size sorting will need backend support
                    // For now, use 0 as default size
                    comparison = (a.size || 0) - (b.size || 0);
                }
                
                return State.foldersSort.direction === 'asc' ? comparison : -comparison;
            });
        },

        /**
         * Set the sort method and rebuild tree
         * @param {string} method - Sort method ('name', 'date', or 'size')
         */
        setSortMethod(method) {
            if (State.foldersSort.method === method) {
                State.foldersSort.direction = State.foldersSort.direction === 'asc' ? 'desc' : 'asc';
            } else {
                State.foldersSort.method = method;
                State.foldersSort.direction = 'asc';
            }
            State.saveSort();
            
            this.updateSortUI();
            this.rebuildTree();
        },

        /**
         * Update the sort UI to reflect current state
         */
        updateSortUI() {
            const sortBtn = document.getElementById('folders-sort-btn');
            const sortIndicator = document.getElementById('folders-sort-indicator');
            const sortDropdown = document.getElementById('folders-sort-dropdown');
            
            if (!sortBtn || !sortIndicator || !sortDropdown) return;
            
            // Update button title
            const fieldNames = {
                name: 'Name',
                date: 'Date Modified',
                size: 'Size'
            };
            sortBtn.title = `Sort by: ${fieldNames[State.foldersSort.method] || 'Name'}`;
            
            // Update direction indicator
            sortIndicator.textContent = State.foldersSort.direction === 'asc' ? '▲' : '▼';
            
            // Update active option in dropdown
            sortDropdown.querySelectorAll('.sort-option').forEach(option => {
                option.classList.toggle('active', option.dataset.sort === State.foldersSort.method);
            });
        },
        
        /**
         * Start folder rename editing
         * @param {HTMLElement} folderElement - The folder tree item element
         * @param {Object} item - The folder data object
         */
        startFolderRename(folderElement, item) {
            // Prevent concurrent editing
            if (State.editingFolder && State.editingFolder !== folderElement) {
                return;
            }
            
            // Prevent rapid double-clicks from triggering multiple operations
            if (State.isRenamingFolder) {
                return;
            }
            State.isRenamingFolder = true;
            
            // Transition to inline edit state
            if (window.MetadataRemote.Navigation.StateMachine) {
                window.MetadataRemote.Navigation.StateMachine.transition(
                    window.MetadataRemote.Navigation.StateMachine.States.INLINE_EDIT,
                    { element: folderElement, type: 'folder' }
                );
            }
            
            const content = folderElement.querySelector('.tree-item-content');
            const nameSpan = content.querySelector('span:last-child');
            
            // Hide the name span
            nameSpan.style.display = 'none';
            
            // Create edit container
            const editContainer = document.createElement('div');
            editContainer.className = 'tree-rename-edit';
            editContainer.style.display = 'inline-flex';
            editContainer.style.alignItems = 'center';
            editContainer.style.gap = '0.25rem';
            editContainer.style.flex = '1';
            
            // Create input
            const input = document.createElement('input');
            input.type = 'text';
            input.className = 'tree-rename-input';
            input.value = item.name;
            input.style.flex = '1';
            input.style.minWidth = '100px';
            input.maxLength = 255; // Add length limit
            
            // Create save button with proper structure for button status
            const saveBtn = document.createElement('button');
            saveBtn.className = 'tree-rename-save tree-rename-btn btn-status';
            saveBtn.innerHTML = '<span class="btn-status-content">✓</span><span class="btn-status-message"></span>';
            saveBtn.title = 'Save folder name';
            
            // Create cancel button
            const cancelBtn = document.createElement('button');
            cancelBtn.className = 'tree-rename-cancel tree-rename-btn';
            cancelBtn.innerHTML = '✕'; // Use consistent symbol
            cancelBtn.title = 'Cancel rename';
            
            editContainer.appendChild(input);
            editContainer.appendChild(saveBtn);
            editContainer.appendChild(cancelBtn);
            
            // Clicks on the rename controls must not reach the folder row,
            // which would select it and toggle its expansion
            editContainer.onclick = (e) => e.stopPropagation();
            editContainer.ondblclick = (e) => e.stopPropagation();
            
            // Insert after the icon
            const icon = content.querySelector('.tree-icon');
            icon.insertAdjacentElement('afterend', editContainer);
            
            // Store editing state
            State.editingFolder = folderElement;
            State.editingFolderData = {
                originalName: item.name,
                path: item.path,
                element: folderElement,
                nameSpan: nameSpan,
                editContainer: editContainer,
                input: input
            };
            
            // Set up event handlers
            const saveFolderName = async () => {
                const newName = input.value.trim();
                if (!newName || newName === item.name) {
                    this.cancelFolderRename();
                    return;
                }
                
                // Comprehensive validation
                const invalidChars = /[<>:"|?*\x00-\x1f]/; // Windows/Unix invalid characters
                if (newName.includes('/') || newName.includes('\\') || invalidChars.test(newName)) {
                    const ButtonStatus = window.MetadataRemote.UI.ButtonStatus;
                    if (ButtonStatus) {
                        ButtonStatus.showButtonStatus(saveBtn, 'Invalid name', 'error', 3000);
                    }
                    return;
                }
                
                // Check reserved names (Windows)
                const reservedNames = ['CON', 'PRN', 'AUX', 'NUL', 'COM1', 'COM2', 'COM3', 'COM4', 
                                      'COM5', 'COM6', 'COM7', 'COM8', 'COM9', 'LPT1', 'LPT2', 
                                      'LPT3', 'LPT4', 'LPT5', 'LPT6', 'LPT7', 'LPT8', 'LPT9'];
                if (reservedNames.includes(newName.toUpperCase())) {
                    const ButtonStatus = window.MetadataRemote.UI.ButtonStatus;
                    if (ButtonStatus) {
                        ButtonStatus.showButtonStatus(saveBtn, 'Reserved name', 'error', 3000);
                    }
                    return;
                }
                
                // Disable input during save
                input.disabled = true;
                saveBtn.disabled = true;
                cancelBtn.disabled = true;
                
                // Call API to rename folder
                try {
                    const ButtonStatus = window.MetadataRemote.UI.ButtonStatus;
                    if (ButtonStatus) {
                        ButtonStatus.showButtonStatus(saveBtn, '', 'processing');
                    }
                    
                    const result = await API.renameFolder(item.path, newName);
                    
                    if (result.error) {
                        if (ButtonStatus) {
                            ButtonStatus.showButtonStatus(saveBtn, result.error, 'error', 3000);
                        }
                        // Re-enable controls
                        input.disabled = false;
                        saveBtn.disabled = false;
                        cancelBtn.disabled = false;
                        return;
                    }
                    
                    // Update successful - update UI
                    if (ButtonStatus) {
                        ButtonStatus.showButtonStatus(saveBtn, '✓', 'success', 1000);
                    }
                    
                    // Update the item data
                    const oldPath = item.path;
                    item.name = newName;
                    item.path = result.newPath;
                    
                    // Update all UI elements
                    this.updateFolderReferences(oldPath, result.newPath);
                    
                    // Clean up edit UI after brief delay
                    setTimeout(() => {
                        nameSpan.textContent = newName;
                        nameSpan.style.display = '';
                        editContainer.remove();
                        
                        // Clear editing state
                        State.editingFolder = null;
                        State.editingFolderData = null;
                        State.isRenamingFolder = false;
                        
                        // Return to normal state
                        if (window.MetadataRemote.Navigation.StateMachine) {
                            window.MetadataRemote.Navigation.StateMachine.transition(
                                window.MetadataRemote.Navigation.StateMachine.States.NORMAL
                            );
                        }
                    }, 1000);
                    
                } catch (error) {
                    console.error('Error renaming folder:', error);
                    const ButtonStatus = window.MetadataRemote.UI.ButtonStatus;
                    if (ButtonStatus) {
                        // error.message is the server's reason ("Folder already exists", ...)
                        // or "Network error" when no response arrived
                        ButtonStatus.showButtonStatus(saveBtn, error.message || 'Error', 'error', 3000);
                    }
                    // Re-enable controls
                    input.disabled = false;
                    saveBtn.disabled = false;
                    cancelBtn.disabled = false;
                    State.isRenamingFolder = false;
                }
            };
            
            const cancelRename = () => {
                this.cancelFolderRename();
            };
            
            // Handle focus loss
            const handleBlur = (e) => {
                // Check if focus moved to save/cancel buttons
                if (e.relatedTarget === saveBtn || e.relatedTarget === cancelBtn) {
                    return;
                }
                // Otherwise cancel the rename
                setTimeout(() => {
                    if (State.editingFolder === folderElement) {
                        this.cancelFolderRename();
                    }
                }, 200);
            };
            
            // Attach handlers
            saveBtn.onclick = saveFolderName;
            cancelBtn.onclick = cancelRename;
            input.onblur = handleBlur;
            
            input.onkeydown = (e) => {
                if (e.key === 'Enter') {
                    e.preventDefault();
                    saveFolderName();
                } else if (e.key === 'Escape') {
                    e.preventDefault();
                    cancelRename();
                }
            };
            
            // Focus and select input
            input.focus();
            input.select();
        },
        
        /**
         * Cancel folder rename editing
         */
        cancelFolderRename() {
            if (!State.editingFolderData) return;
            
            const { nameSpan, editContainer } = State.editingFolderData;
            
            // Restore original display
            nameSpan.style.display = '';
            editContainer.remove();
            
            // Clear editing state
            State.editingFolder = null;
            State.editingFolderData = null;
            State.isRenamingFolder = false;
            
            // Return to normal state
            if (window.MetadataRemote.Navigation.StateMachine) {
                window.MetadataRemote.Navigation.StateMachine.transition(
                    window.MetadataRemote.Navigation.StateMachine.States.NORMAL
                );
            }
        },
        
        /**
         * Update all folder references after rename
         * @param {string} oldPath - Original folder path
         * @param {string} newPath - New folder path
         */
        updateFolderReferences(oldPath, newPath) {
            // Update tree data keys
            if (State.treeData[oldPath]) {
                State.treeData[newPath] = State.treeData[oldPath];
                delete State.treeData[oldPath];
            }
            
            // Update expanded folders set
            if (State.expandedFolders.has(oldPath)) {
                State.expandedFolders.delete(oldPath);
                State.expandedFolders.add(newPath);
            }
            
            // Update current path if it's affected
            if (State.currentPath === oldPath) {
                State.currentPath = newPath;
            } else if (State.currentPath && State.currentPath.startsWith(oldPath + '/')) {
                State.currentPath = newPath + State.currentPath.substring(oldPath.length);
            }
            
            // Update current file path if affected
            if (State.currentFile && State.currentFile.startsWith(oldPath + '/')) {
                State.currentFile = newPath + State.currentFile.substring(oldPath.length);
            }
            window.MetadataRemote.Audio.Player.pathChanged(oldPath, newPath, true);  // a playing file follows its folder
            // Update all child folder paths in tree data
            Object.keys(State.treeData).forEach(key => {
                if (key.startsWith(oldPath + '/')) {
                    const newKey = newPath + key.substring(oldPath.length);
                    State.treeData[newKey] = State.treeData[key];
                    delete State.treeData[key];
                    
                    // Also update in expanded folders
                    if (State.expandedFolders.has(key)) {
                        State.expandedFolders.delete(key);
                        State.expandedFolders.add(newKey);
                    }
                }
            });
            this.renameKeptItems(oldPath, newPath);  // the entries themselves, not only the keys
            // Update DOM elements
            this.updateDOMPaths(oldPath, newPath);
            
            // A folder search on screen still holds the old name and paths
            if (State.folderSearch) {
                this.runFolderSearch();
            }
            
            // Reload files if current folder was affected
            if (State.currentPath === newPath || 
                (State.currentPath && State.currentPath.startsWith(newPath + '/'))) {
                if (loadFilesCallback) {
                    loadFilesCallback(State.currentPath);
                }
            }
        },
        
        /**
         * Update DOM element paths after folder rename
         * @param {string} oldPath - Original folder path
         * @param {string} newPath - New folder path
         */
        updateDOMPaths(oldPath, newPath) {
            // Update the renamed folder's data-path
            const renamedElement = document.querySelector(`[data-path="${oldPath}"]`);
            if (renamedElement) {
                renamedElement.dataset.path = newPath;
            }
            
            // Update all child elements
            document.querySelectorAll(`[data-path^="${oldPath}/"]`).forEach(element => {
                const currentPath = element.dataset.path;
                element.dataset.path = newPath + currentPath.substring(oldPath.length);
            });
        },
        
        // =============================
        // Following changes made to the library outside the app
        // =============================
        
        /**
         * The row of a folder ('' is the "Top-level files" row)
         * @param {string} path - Folder path
         * @returns {HTMLElement|null}
         */
        rowFor(path) {
            return document.querySelector(`#folder-tree .tree-item[data-path="${CSS.escape(path)}"]`);
        },
        
        /**
         * The folders whose subfolders are on screen, parents before their children:
         * expanded, and inside expanded folders all the way up.
         * @returns {Array<string>} Paths
         */
        shownLevels() {
            const paths = [];
            document.querySelectorAll('#folder-tree .tree-children.expanded').forEach(children => {
                const row = children.parentElement;
                let hidden = false;
                for (let up = row.parentElement; up && up.id !== 'folder-tree'; up = up.parentElement) {
                    if (up.classList.contains('tree-children') && !up.classList.contains('expanded')) hidden = true;
                }
                if (!hidden && row.dataset.path && State.expandedFolders.has(row.dataset.path)) {
                    paths.push(row.dataset.path);
                }
            });
            return paths;
        },
        
        /**
         * Take a list of subfolders that was just read for a folder ('' for the top
         * level). The kept copy is brought up to date and the rows on screen are merged
         * with it: the row of a folder that is still there is not touched, so what is
         * expanded, selected, focused or being renamed stays as it is, and when nothing
         * differs the page is not touched at all.
         * @param {string} path - Folder path
         * @param {Array} items - The folder's subfolders as the server lists them now
         * @param {boolean} [rootHasAudio] - For the top level: whether the library root holds audio files
         * @returns {boolean} Whether the rows on screen changed
         */
        applyLevel(path, items, rootHasAudio) {
            const row = path === '' ? null : this.rowFor(path);
            if (path !== '' && !row) {
                return false;  // renamed or removed since the list was asked for
            }
            
            const kept = State.treeData[path] || [];
            const keptByPath = new Map(kept.map(item => [item.path, item]));
            const listed = new Set(items.map(item => item.path));
            const hadSubfolders = State.treeData[path] ? kept.some(item => item.type === 'folder') : null;
            
            // The rows hold the objects of their folders: those are kept and brought up to date
            State.treeData[path] = items.map(item => {
                const known = keptByPath.get(item.path);
                return known ? Object.assign(known, item) : item;
            });
            kept.filter(item => !listed.has(item.path)).forEach(item => this.forgetFolder(item.path));
            if (path === '' && rootHasAudio !== undefined) {
                State.rootHasAudio = rootHasAudio === true;
            }
            
            // A search result at the top level is a tree of its own
            let changed = false;
            if (!(path === '' && State.folderSearch)) {
                const container = path === '' ? document.getElementById('folder-tree') : row.querySelector(':scope > .tree-children');
                changed = this.mergeRows(path, container);
            }
            if (path === '' && !State.folderSearch) {
                const count = document.getElementById('folder-count');
                const text = `(${State.treeData[''].filter(item => item.type === 'folder').length})`;
                if (count.textContent !== text) count.textContent = text;
            }
            
            // An empty file list offers "Show files in subfolders" only for a folder that has some
            const hasSubfolders = State.treeData[path].some(item => item.type === 'folder');
            const Files = window.MetadataRemote.Files && window.MetadataRemote.Files.Manager;
            if (Files && hadSubfolders !== hasSubfolders && path === State.currentPath
                && Files.listedFolder() && State.currentFiles.length === 0) {
                Files.renderFileList();
            }
            return changed;
        },
        
        /**
         * Drop what is kept about a folder that no longer exists, and about every folder beneath it
         * @param {string} path - Folder path
         */
        forgetFolder(path) {
            const inside = key => key === path || key.startsWith(path + '/');
            Object.keys(State.treeData).filter(inside).forEach(key => delete State.treeData[key]);
            [State.expandedFolders, expandedBeforeSearch].forEach(set => {
                if (set) Array.from(set).filter(inside).forEach(key => set.delete(key));
            });
        },
        
        /**
         * Bring the rows under a folder in line with its subfolders as they are kept:
         * rows of folders that are gone are removed, new folders get a row at their
         * place in the sort order, and the other rows stay the elements they were.
         * @param {string} path - Folder path ('' for the top level)
         * @param {HTMLElement} container - The element that holds the rows
         * @returns {boolean} Whether anything had to be changed
         */
        mergeRows(path, container) {
            const level = path === '' ? 0 : this.getLevel(path) + 1;
            const present = Array.from(container.children).filter(element => element.classList.contains('tree-item'));
            const rows = new Map(present.map(element => [element.dataset.path, element]));
            
            const wanted = [];
            if (path === '' && State.rootHasAudio) {
                wanted.push(rows.get('') || this.createRootItem());
            }
            this.sortItems(this.itemsFor(path)).forEach(item => {
                if (item.type === 'folder') {
                    wanted.push(rows.get(item.path) || this.createTreeItem(item, level));
                }
            });
            
            if (wanted.length === present.length && wanted.every((element, i) => element === present[i])) {
                return false;
            }
            
            const staying = new Set(wanted);
            const focused = document.activeElement;
            let lostSelection = null;
            
            UIUtils.keepScrollPosition(
                document.querySelector('.folders-scroll-area'),
                '.tree-item-content',
                content => content.parentElement.dataset.path,
                () => {
                    present.filter(element => !staying.has(element)).forEach(element => {
                        const selected = State.selectedTreeItem;
                        if (selected && element.contains(selected)) {
                            lostSelection = {
                                keyboardFocus: selected.classList.contains('keyboard-focus'),
                                focus: element.contains(focused)
                            };
                        }
                        if (State.editingFolder && element.contains(State.editingFolder)) {
                            this.cancelFolderRename();
                        }
                        element.remove();
                    });
                    // A row that stays is moved only when the order itself has changed
                    wanted.forEach((element, i) => {
                        if (container.children[i] !== element) {
                            container.insertBefore(element, container.children[i] || null);
                        }
                    });
                }
            );
            
            // Moving a row takes the keyboard focus out of it
            if (!lostSelection && focused && focused !== document.activeElement && container.contains(focused)) {
                focused.focus({ preventScroll: true });
            }
            if (lostSelection) {
                this.selectionRemoved(path, lostSelection);
            }
            return true;
        },
        
        /**
         * The selected folder is no longer in the library. The nearest folder above it
         * that still exists becomes the selected one; at the top level the "Top-level
         * files" row, or else the first folder. Its files are listed.
         * @param {string} path - The folder whose rows were merged ('' for the top level)
         * @param {Object} had - What the removed row had: keyboardFocus (the outline), focus (the browser's focus)
         */
        selectionRemoved(path, had) {
            const row = path === '' ? document.querySelector('#folder-tree .tree-item') : this.rowFor(path);
            State.selectedTreeItem = row || null;
            if (row) {
                row.classList.add('selected');
                if (had.keyboardFocus) row.classList.add('keyboard-focus');
                if (had.focus) {
                    const content = row.querySelector('.tree-item-content');
                    content.setAttribute('tabindex', '0');
                    content.focus({ preventScroll: true });
                }
            }
            const Files = window.MetadataRemote.Files && window.MetadataRemote.Files.Manager;
            if (Files) Files.listedFolderGone(row ? row.dataset.path : '');
        },
        
        /**
         * Draw the whole tree anew without the rows on screen moving, and with the
         * outline of the selected folder kept. For a search result that changed.
         */
        rebuildTreeInPlace() {
            const selected = State.selectedTreeItem;
            const keyboardFocus = !!selected && selected.classList.contains('keyboard-focus');
            const focus = !!selected && selected.contains(document.activeElement);
            
            UIUtils.keepScrollPosition(
                document.querySelector('.folders-scroll-area'),
                '.tree-item-content',
                content => content.parentElement.dataset.path,
                () => this.rebuildTree()
            );
            
            const now = State.selectedTreeItem;
            if (now && now !== selected && now.isConnected) {
                if (keyboardFocus) now.classList.add('keyboard-focus');
                if (focus) {
                    const content = now.querySelector('.tree-item-content');
                    content.setAttribute('tabindex', '0');
                    content.focus({ preventScroll: true });
                }
            }
        },
        
        /**
         * Read the top level and the folders whose subfolders are on screen from the
         * server again, one request after the other, and merge what changed.
         * Not while a folder search is shown (its result is a tree of its own) and
         * not while a folder is being renamed.
         * @param {Object} options - limit: the most folders to read besides the top level
         *                           (the path to the selected folder comes first);
         *                           isCurrent: () => false once the refresh is to stop
         * @returns {Promise<Object>} {requests, changed, skipped: folders left out by the limit,
         *                            deferred: true when the tree was not read at all}
         */
        async refreshLevels(options = {}) {
            const result = { requests: 0, changed: false, skipped: 0, deferred: false };
            const stopped = () => (options.isCurrent && !options.isCurrent())
                || !!State.folderSearch || !!State.foldersFilter.trim() || !!State.editingFolder;
            if (stopped()) {
                result.deferred = true;
                return result;
            }
            
            result.requests++;
            const top = await API.loadTree();
            if (stopped()) {
                result.deferred = true;
                return result;
            }
            if (this.applyLevel('', top.items || [], top.rootHasAudio === true)) result.changed = true;
            
            // The path to the selected folder first, then from the top of the tree down
            let levels = this.shownLevels();
            const selected = State.selectedTreeItem ? State.selectedTreeItem.dataset.path : '';
            const leadsToSelected = path => !!selected && (selected === path || selected.startsWith(path + '/'));
            levels = levels.filter(leadsToSelected).concat(levels.filter(path => !leadsToSelected(path)));
            if (options.limit !== undefined && levels.length > options.limit) {
                result.skipped = levels.length - options.limit;
                levels = levels.slice(0, options.limit);
            }
            
            for (const path of levels) {
                // A level read earlier in this refresh may have taken the folder away
                const row = this.rowFor(path);
                if (!row || !State.expandedFolders.has(path)) continue;
                
                result.requests++;
                let data;
                try {
                    data = await API.loadTreeChildren(path);
                } catch (err) {
                    if (err.status === 404) continue;  // removed this moment: the next refresh takes its row away
                    throw err;
                }
                if (stopped()) {
                    result.deferred = true;
                    return result;
                }
                if (this.applyLevel(path, data.items || [])) result.changed = true;
            }
            return result;
        },
        
        /**
         * The request for a folder's subfolders that is under way, if any
         * @param {string} path - Folder path
         * @returns {Promise|null}
         */
        pendingChildren(path) {
            return childrenLoads.get(path) || null;
        },
        
        /**
         * Enter on a folder that had no subfolders when it was last read: read it
         * again, and open it if another program has given it some since.
         * @param {string} path - Folder path
         * @returns {Promise<boolean>} Whether the folder was opened
         */
        async expandIfSubfolders(path) {
            await this.loadTreeChildren(path);
            const row = this.rowFor(path);
            const items = State.treeData[path] || [];
            if (!row || !items.some(item => item.type === 'folder')) {
                return false;
            }
            row.querySelector(':scope > .tree-children').classList.add('expanded');
            row.querySelector(':scope > .tree-item-content .tree-icon').innerHTML = '📂';
            State.expandedFolders.add(path);
            return true;
        },
        
        /**
         * Run the folder search that is shown once more, for a refresh. A result
         * that lists the same folders is dropped; a new one is drawn without the rows
         * on screen moving. (runFolderSearch() is for a new filter text: it always draws.)
         * @returns {Promise<boolean>} Whether the tree was drawn anew
         */
        async refreshFolderSearch() {
            const query = State.foldersFilter.trim();
            if (!query) return false;
            
            const request = ++folderSearchRequest;
            const data = await API.searchFolders(query);
            if (request !== folderSearchRequest) return false;  // a newer search has started
            
            const tree = data.tree || {};
            if (State.folderSearch && State.folderSearch.query === query && sameSearchTree(State.folderSearch.tree, tree)) {
                return false;
            }
            if (!State.folderSearch) {
                expandedBeforeSearch = new Set(State.expandedFolders);
            }
            State.folderSearch = { query, tree, matchCount: data.matchCount || 0, truncated: !!data.truncated };
            State.expandedFolders = new Set(Object.keys(tree).filter(path => path !== ''));
            this.rebuildTreeInPlace();
            return true;
        },
        
        /**
         * After a folder was renamed in the page: give its new name and path to its
         * entry in the kept list of its parent, and the new paths to the entries of
         * everything beneath it. The keys of State.treeData are moved by the caller;
         * without this the entries kept the old paths, and a tree drawn from them
         * (after a sort, or when a folder search ends) asked for folders that are gone.
         * The folders that were expanded before a folder search are renamed as well.
         * @param {string} oldPath - Original folder path
         * @param {string} newPath - New folder path
         */
        renameKeptItems(oldPath, newPath) {
            const moved = path => path === oldPath ? newPath
                : path.startsWith(oldPath + '/') ? newPath + path.substring(oldPath.length) : null;
            Object.values(State.treeData).forEach(items => items.forEach(item => {
                const path = typeof item.path === 'string' ? moved(item.path) : null;
                if (path === null) return;
                if (item.path === oldPath) item.name = newPath.substring(newPath.lastIndexOf('/') + 1);
                item.path = path;
            }));
            if (expandedBeforeSearch) {
                expandedBeforeSearch = new Set([...expandedBeforeSearch].map(path => moved(path) || path));
            }
        }
    };
    
    // Requests for a folder's subfolders that are under way, by folder path
    const childrenLoads = new Map();
    
    /**
     * Whether two results of a folder search list the same folders
     */
    function sameSearchTree(a, b) {
        const flat = tree => JSON.stringify(Object.keys(tree).sort().map(key => [
            key,
            tree[key].map(item => [item.path, item.name, item.match !== false, item.created || 0, item.size || 0]).sort()
        ]));
        return flat(a) === flat(b);
    }
})();
