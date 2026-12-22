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
 * Album Art Management Module for Metadata Remote
 * Handles album art upload, deletion, and batch operations
 */

(function() {
    // Create namespace if it doesn't exist
    window.MetadataRemote = window.MetadataRemote || {};
    window.MetadataRemote.Metadata = window.MetadataRemote.Metadata || {};
    
    // Create shortcuts
    const State = window.MetadataRemote.State;
    const API = window.MetadataRemote.API;
    const UIUtils = window.MetadataRemote.UI.Utilities;
    const ButtonStatus = window.MetadataRemote.UI.ButtonStatus;
    
    // Store callbacks that will be set during initialization
    let showStatusCallback = null;
    let loadHistoryCallback = null;
    let setFormEnabledCallback = null;
    
    window.MetadataRemote.Metadata.AlbumArt = {
        /**
         * Initialize the album art module with required callbacks
         * @param {Object} callbacks - Object containing callback functions
         */
        init(callbacks) {
            showStatusCallback = callbacks.showStatus;
            loadHistoryCallback = callbacks.loadHistory;
            setFormEnabledCallback = callbacks.setFormEnabled;
            this.setupArtUrlInput();
        },
        
        /**
         * Format file size in human-readable format
         * @param {number} bytes - Size in bytes
         * @returns {string} - Formatted size string
         */
        formatFileSize(bytes) {
            if (bytes === 0) return '0B';
            const k = 1024;
            const sizes = ['B', 'KB', 'MB'];
            const i = Math.floor(Math.log(bytes) / Math.log(k));
            return Math.round(bytes / Math.pow(k, i)) + sizes[i];
        },
        
        /**
         * Display album art with metadata overlay
         * @param {string} imageSrc - The image source
         * @param {HTMLElement} artDisplay - The art display container
         */
        displayAlbumArtWithMetadata(imageSrc, artDisplay) {
            if (!artDisplay) return;
            
            // The image is put in place at once and decoded once; its size is written
            // under it when it has loaded. (Decoding it first to measure it, and drawing
            // it afterwards, let the art of a file left behind land on the next file.)
            artDisplay.innerHTML = `
                <img class="album-art" aria-describedby="art-metadata">
                <div class="album-art-metadata" id="art-metadata" style="visibility: hidden;">
                    <span></span>
                </div>
            `;
            const img = artDisplay.querySelector('img');
            const overlay = artDisplay.querySelector('.album-art-metadata');
            img.onload = () => {
                if (!img.naturalWidth || !img.naturalHeight) return;
                let size = 0;
                let format = 'Unknown';
                const comma = imageSrc.indexOf(',');
                const header = /^data:image\/(\w+);base64$/.exec(imageSrc.slice(0, Math.max(comma, 0)));
                if (header) {
                    format = header[1].toUpperCase();
                    // Size of the image from the length of its base64 text, less the padding
                    const padding = imageSrc.endsWith('==') ? 2 : imageSrc.endsWith('=') ? 1 : 0;
                    size = Math.floor(((imageSrc.length - comma - 1) * 3) / 4) - padding;
                }
                overlay.querySelector('span').textContent =
                    `${img.naturalWidth}x${img.naturalHeight}, ${this.formatFileSize(size)}, ${format}`;
                overlay.style.visibility = '';
            };
            img.src = imageSrc;
        },
        
        /**
         * Whether the metadata pane shows a selection of several files
         * @returns {boolean}
         */
        isSelection() {
            const Editor = window.MetadataRemote.Metadata.Editor;
            return !!(Editor && Editor.isSelection());
        },
        
        /**
         * The files album art is written to (see Editor.targetFiles)
         * @returns {Array<string>}
         */
        targetFiles() {
            const Editor = window.MetadataRemote.Metadata.Editor;
            return Editor ? Editor.targetFiles() : (State.currentFile ? [State.currentFile] : []);
        },
        
        /**
         * Show the buttons for an image that is waiting to be saved. A selection has
         * one apply button ("Apply to N files"); one file has "file" and "folder".
         */
        showPendingArtButtons() {
            document.querySelector('.delete-art-btn').style.display = 'block';
            document.querySelector('.save-image-btn').style.display = 'block';
            document.querySelector('.apply-folder-btn').style.display = this.isSelection() ? 'none' : 'block';
        },
        
        /**
         * Give the keyboard to "Upload" after an album art write has hidden the button
         * that was pressed, so that it does not fall to the page. Only if the keyboard
         * is nowhere, or on an album art button that is hidden or switched off by now:
         * someone who has clicked into a box meanwhile goes on typing there. (Until
         * 2026-12-21 the keyboard was taken from wherever it was, and a space typed
         * next pressed "Upload".)
         */
        focusUploadIfKeyboardIsAdrift() {
            const active = document.activeElement;
            const adrift = !active || active === document.body
                || (active.matches('.save-image-btn, .apply-folder-btn, .delete-art-btn')
                    && (active.disabled || active.getClientRects().length === 0));
            const uploadBtn = document.querySelector('.upload-btn');
            if (adrift && uploadBtn && !uploadBtn.disabled) uploadBtn.focus();
        },
        
        /**
         * Show the album art of a selection of several files: the image if every file
         * has the same one, "Multiple images" if they differ or only some files have
         * one, "No album art" if none has any.
         * @param {Object|null} summary - Summary of the selection; null clears the display
         */
        /**
         * Why the album art of the selection shown cannot be changed in one go, or null.
         * Writing album art rewrites nearly every file whole, so the server takes only so
         * many bytes of files in one such request (State.maxArtBytes).
         * @param {Object|null} [summary] - Summary of a selection; the one shown if left out
         * @returns {string|null}
         */
        artRefusal(summary = State.multiSummary) {
            const size = (summary && summary.art && summary.art.bytes) || 0;
            if (size <= State.maxArtBytes) return null;
            const text = bytes => bytes >= 1073741824
                ? `${parseFloat((bytes / 1073741824).toFixed(1))} GB`
                : `${Math.round(bytes / 1048576)} MB`;
            return `Album art can be changed for at most ${text(State.maxArtBytes)} of files at once; these files are ${text(size)}. Select fewer files to change their album art.`;
        },
        
        showSelectionArt(summary) {
            const artDisplay = document.getElementById('art-display');
            const deleteBtn = document.querySelector('.delete-art-btn');
            const saveImageBtn = document.querySelector('.save-image-btn');
            const applyFolderBtn = document.querySelector('.apply-folder-btn');
            if (!artDisplay) return;
            
            const art = (summary && summary.art) || { state: 'none', count: 0, supported: 0 };
            const total = summary ? summary.filesRead : 0;
            const noneCanHoldArt = !!summary && art.supported === 0;
            // Too many bytes for one album art request: the art is shown, the buttons that change it are not offered
            const refusal = noneCanHoldArt ? null : this.artRefusal(summary);
            
            State.pendingAlbumArt = null;
            State.currentAlbumArt = null;
            saveImageBtn.style.display = 'none';
            applyFolderBtn.style.display = 'none';
            deleteBtn.style.display = art.count > 0 && !refusal ? 'block' : 'none';
            
            ['.upload-btn', '.url-art-btn'].forEach(selector => {
                const button = document.querySelector(selector);
                if (!button) return;
                button.disabled = noneCanHoldArt || !!refusal;
                button.style.opacity = button.disabled ? '0.5' : '1';
                // The wording keeps the button disabled when the form is switched back on (UI.Utilities.setFormEnabled)
                button.title = noneCanHoldArt ? 'The format of these files does not support embedded album art' : (refusal || '');
                // ... and so does this mark
                if (refusal) button.dataset.artRefused = 'true';
                else delete button.dataset.artRefused;
            });
            
            const placeholder = (text, faded) => {
                artDisplay.innerHTML = '';
                const box = document.createElement('div');
                box.className = 'album-art-placeholder';
                if (faded) box.style.opacity = '0.5';
                box.textContent = text;
                artDisplay.appendChild(box);
            };
            
            if (noneCanHoldArt) {
                placeholder('Album art not supported for these files', true);
            } else if (art.state === 'same' && art.image) {
                State.currentAlbumArt = art.image;
                this.displayAlbumArtWithMetadata(`data:image/jpeg;base64,${art.image}`, artDisplay);
            } else if (art.state === 'mixed' || art.state === 'same') {
                placeholder(art.count < total
                    ? `Multiple images (${art.count} of ${total} files have one)`
                    : 'Multiple images');
            } else {
                placeholder('No album art');
            }
        },
        
        /**
         * Handle album art file upload
         * @param {Event} event - File input change event
         */
        handleArtUpload(event) {
            const file = event.target.files[0];
            if (!file) return;
            
            // The image is for the pane as it is now. Reading a large one takes a moment:
            // if another file is opened (or this one read again) before it is there, it is
            // dropped. (Until 2026-12-21 it waited in the other file's pane.)
            const paneMovedOn = window.MetadataRemote.Metadata.Editor.paneWatch();
            
            const reader = new FileReader();
            reader.onload = (e) => {
                if (paneMovedOn()) return;
                State.pendingAlbumArt = e.target.result;
                
                const artDisplay = document.getElementById('art-display');
                this.displayAlbumArtWithMetadata(State.pendingAlbumArt, artDisplay);
                this.showPendingArtButtons();
                
                showStatusCallback('Image loaded. Click "Save Image" to save only the image, or "Save" to save all changes.', 'success');
            };
            reader.readAsDataURL(file);
            
            event.target.value = '';
        },
        
        /**
         * Write album art to every file of the selection shown, or remove it from them
         * @param {HTMLElement} button - The button that was pressed
         * @param {string|null} art - Image as a data URL; null removes the album art
         * @param {string} busyText - Shown on the button while the request runs
         */
        async writeArtToSelection(button, art, busyText) {
            const targets = this.targetFiles();
            if (!targets.length || this.artRefusal()) return;
            const Editor = window.MetadataRemote.Metadata.Editor;
            
            button.disabled = true;
            setFormEnabledCallback(false);
            ButtonStatus.showButtonStatus(button, busyText, 'processing');
            
            // The answer is for the pane as it is now (Editor.paneWatch). If the pane is
            // loaded anew before it comes (another file, a selection), the album art
            // shown, the image that waits to be saved and the album art buttons are that
            // load's: nothing of the answer is put into them. Until 2026-12-21 it was,
            // and an image chosen for the other file was dropped or shown as saved.
            const kind = art ? 'artSave' : 'artDelete';
            const label = Editor.selectionLabel();
            const paneMovedOn = Editor.paneWatch();
            // The image that waits when the request is sent, if any (see saveAlbumArt)
            const waiting = State.pendingAlbumArt;
            
            try {
                const result = await API.applyArtToFiles(targets, art);
                const outcome = UIUtils.describeFolderResult(result, art ? 'Applied to' : 'Deleted from');
                
                if (paneMovedOn()) {
                    Editor.writeAnsweredLate(outcome.ok ? Editor.partialFailure(art ? 'Applied to' : 'Deleted from', result) : Editor.lateFailure(kind, label, result.error), outcome.ok);
                } else if (outcome.ok) {
                    ButtonStatus.showButtonStatus(button, outcome.message, outcome.type, 3000);
                    if (outcome.partial) {
                        button.title = (result.errors || []).join('\n');
                    }
                    // An image fetched by its address meanwhile goes on waiting, with its buttons
                    if (State.pendingAlbumArt === waiting) State.pendingAlbumArt = null;
                    loadHistoryCallback();
                    
                    // The album art as the files now hold it, once the status has been seen
                    // (not that of a pane loaded in that second, nor the keyboard into it)
                    await new Promise(resolve => setTimeout(resolve, 1000));
                    if (!paneMovedOn()) await Editor.refreshSelection([], undefined, true);
                    
                    if (!paneMovedOn()) this.focusUploadIfKeyboardIsAdrift();
                } else {
                    ButtonStatus.showButtonStatus(button, result.error || 'Error', 'error');
                }
            } catch (err) {
                console.error('Error writing album art to the selected files:', err);
                if (paneMovedOn()) {
                    Editor.writeAnsweredLate(Editor.lateFailure(kind, label, Editor.describeFilesError(err, '')));
                } else {
                    ButtonStatus.showButtonStatus(button, Editor.describeFilesError(err, 'Error'), 'error');
                }
            }
            
            button.disabled = false;
            setFormEnabledCallback(true);
        },

        /**
         * Delete album art from file immediately
         */
        async deleteAlbumArt() {
            if (this.isSelection()) {
                // No file has album art: there is only the image that was waiting to be saved
                if (State.multiSummary && State.multiSummary.art && State.multiSummary.art.count === 0) {
                    this.showSelectionArt(State.multiSummary);
                    return;
                }
                return this.writeArtToSelection(document.querySelector('.delete-art-btn'), null, 'Deleting...');
            }
            if (!State.currentFile) return;
            
            const button = document.querySelector('.delete-art-btn');
            button.disabled = true;
            ButtonStatus.showButtonStatus(button, 'Deleting...', 'processing');
            
            // An answer for a pane loaded anew since changes nothing in it (see writeArtToSelection)
            const Editor = window.MetadataRemote.Metadata.Editor;
            const file = State.currentFile;
            const paneMovedOn = Editor.paneWatch();
            // The image that waits when the request is sent, if any (see saveAlbumArt)
            const waiting = State.pendingAlbumArt;
            
            try {
                const result = await API.setMetadata(file, { removeArt: true });
                
                if (paneMovedOn()) {
                    Editor.writeAnsweredLate(result.status === 'success' ? null : Editor.lateFailure('artDelete', file, result.error));
                } else if (result.status === 'success') {
                    State.currentAlbumArt = null;
                    
                    // An image chosen while the request ran goes on waiting, shown with its buttons
                    if (State.pendingAlbumArt === waiting) {
                        State.pendingAlbumArt = null;
                        
                        const artDisplay = document.getElementById('art-display');
                        artDisplay.innerHTML = '<div class="album-art-placeholder">No album art</div>';
                        document.querySelector('.delete-art-btn').style.display = 'none';
                        document.querySelector('.save-image-btn').style.display = 'none';
                        document.querySelector('.apply-folder-btn').style.display = 'none';
                    }
                    
                    ButtonStatus.showButtonStatus(button, 'Deleted!', 'success', 2000);
                    loadHistoryCallback();
                    
                    // Return focus to upload button
                    this.focusUploadIfKeyboardIsAdrift();
                } else {
                    ButtonStatus.showButtonStatus(button, 'Error', 'error');
                }
            } catch (err) {
                console.error('Error deleting album art:', err);
                if (paneMovedOn()) {
                    Editor.writeAnsweredLate(Editor.lateFailure('artDelete', file, err.message));
                } else {
                    ButtonStatus.showButtonStatus(button, 'Error', 'error');
                }
            }
            
            button.disabled = false;
        },

        /**
         * Save album art to current file
         */
        async saveAlbumArt() {
            if (this.isSelection()) {
                if (!State.pendingAlbumArt) return;
                return this.writeArtToSelection(document.querySelector('.save-image-btn'), State.pendingAlbumArt, 'Applying...');
            }
            if (!State.currentFile || !State.pendingAlbumArt) return;
            
            const button = document.querySelector('.save-image-btn');
            button.disabled = true;
            ButtonStatus.showButtonStatus(button, 'Saving...', 'processing');
            
            // An answer for a pane loaded anew since changes nothing in it (see writeArtToSelection)
            const Editor = window.MetadataRemote.Metadata.Editor;
            const file = State.currentFile;
            const paneMovedOn = Editor.paneWatch();
            // The image that is sent. "Upload" and "From URL" work while the request
            // runs: an image chosen meanwhile, or in the second after the answer, is
            // not the one that was saved. It goes on waiting, with its buttons. (Until
            // 2026-12-21 it was taken for the saved one: shown without its buttons,
            // and "Save all fields" did not send it.)
            const sent = State.pendingAlbumArt;
            
            try {
                const result = await API.setMetadata(file, { art: sent });
              
                if (paneMovedOn()) {
                    Editor.writeAnsweredLate(result.status === 'success' ? null : Editor.lateFailure('artSave', file, result.error));
                } else if (result.status === 'success') {
                    ButtonStatus.showButtonStatus(button, 'Saved!', 'success');
                    State.currentAlbumArt = sent;
                    if (State.pendingAlbumArt === sent) State.pendingAlbumArt = null;
                    
                    setTimeout(() => {
                        // Not the buttons of a pane loaded in that second, nor the keyboard into it;
                        // and not the buttons of an image chosen since
                        if (paneMovedOn() || State.pendingAlbumArt) return;
                        document.querySelector('.save-image-btn').style.display = 'none';
                        document.querySelector('.apply-folder-btn').style.display = 'none';
                        
                        // Return focus to upload button after buttons are hidden
                        this.focusUploadIfKeyboardIsAdrift();
                    }, 1000);
                    
                    loadHistoryCallback();
                } else {
                    ButtonStatus.showButtonStatus(button, 'Error', 'error');
                }
            } catch (err) {
                console.error('Error saving album art:', err);
                if (paneMovedOn()) {
                    Editor.writeAnsweredLate(Editor.lateFailure('artSave', file, err.message));
                } else {
                    ButtonStatus.showButtonStatus(button, 'Error', 'error');
                }
            }
            
            button.disabled = false;
        },

        /**
         * Apply album art to all files in folder
         */
        async applyArtToFolder() {
            // A selection has no "Apply to folder": its one button writes to the selected files
            if (this.isSelection()) return;
            if (!State.currentFile || (!State.pendingAlbumArt && !State.currentAlbumArt)) return;
            
            const button = document.querySelector('.apply-folder-btn');
            // The art of the open file is bare base64 after a load, and a data URL after a save
            const currentArt = State.currentAlbumArt
                ? (State.currentAlbumArt.startsWith('data:') ? State.currentAlbumArt : `data:image/jpeg;base64,${State.currentAlbumArt}`)
                : null;
            const artToApply = State.pendingAlbumArt || currentArt;
            if (!artToApply) {
                ButtonStatus.showButtonStatus(button, 'No art', 'error', 2000);
                return;
            }
            
            const Editor = window.MetadataRemote.Metadata.Editor;
            const folderPath = Editor.openFileFolder();
            
            button.disabled = true;
            setFormEnabledCallback(false);
            ButtonStatus.showButtonStatus(button, 'Applying...', 'processing');
            
            // An answer for a pane loaded anew since changes nothing in it (see writeArtToSelection)
            const openFile = State.currentFile;
            const paneMovedOn = Editor.paneWatch();
            // The image that waits when the request is sent, if any (see saveAlbumArt). One
            // asked for by its address before can still come while the folder is written.
            const waiting = State.pendingAlbumArt;
            
            try {
                const result = await API.applyArtToFolder(folderPath, artToApply);
                const outcome = UIUtils.describeFolderResult(result);

                if (paneMovedOn()) {
                    Editor.writeAnsweredLate(outcome.ok ? Editor.partialFailure('Applied to', result) : Editor.lateFailure('artFolder', openFile, result.error), outcome.ok);
                } else if (outcome.ok) {
                    ButtonStatus.showButtonStatus(button, outcome.message, outcome.type, 3000);
                    
                    if (waiting) {
                        State.currentAlbumArt = waiting;
                        if (State.pendingAlbumArt === waiting) State.pendingAlbumArt = null;
                        setTimeout(() => {
                            // Not the buttons of a pane loaded in that second, nor the keyboard into it;
                            // and not the buttons of an image chosen since (see saveAlbumArt)
                            if (paneMovedOn() || State.pendingAlbumArt) return;
                            document.querySelector('.save-image-btn').style.display = 'none';
                            document.querySelector('.apply-folder-btn').style.display = 'none';
                            
                            // Return focus to upload button after buttons are hidden
                            this.focusUploadIfKeyboardIsAdrift();
                        }, 1000);
                    }
                    
                    loadHistoryCallback();
                    
                    // Some files failed, possibly this one: show what the file now contains
                    if (outcome.partial && window.MetadataRemote.Metadata.Editor) {
                        const file = State.currentFile;
                        setTimeout(() => window.MetadataRemote.Metadata.Editor.reloadCurrentFile(file), 3000);
                    }
                } else {
                    ButtonStatus.showButtonStatus(button, result.error || 'Error', 'error');
                }
            } catch (err) {
                console.error('Error applying album art to folder:', err);
                if (paneMovedOn()) {
                    Editor.writeAnsweredLate(Editor.lateFailure('artFolder', openFile, err.message));
                } else {
                    ButtonStatus.showButtonStatus(button, err.message || 'Error', 'error');
                }
            }
            
            button.disabled = false;
            setFormEnabledCallback(true);
        },

        /**
         * Keys of the image address field: Enter fetches, Escape cancels
         */
        setupArtUrlInput() {
            const input = document.getElementById('art-url-input');
            if (!input) return;
            
            input.addEventListener('keydown', (e) => {
                if (e.key === 'Enter') {
                    e.preventDefault();
                    e.stopPropagation();
                    this.submitArtUrl();
                } else if (e.key === 'Escape') {
                    e.preventDefault();
                    e.stopPropagation();
                    this.hideArtUrlInput();
                } else if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    e.stopPropagation();
                    const fetchBtn = document.querySelector('.art-url-fetch-btn');
                    if (fetchBtn) fetchBtn.focus();
                }
            });
        },

        /**
         * Show the image address field in place of the album art buttons
         */
        showArtUrlInput() {
            const box = document.getElementById('art-url-box');
            const controls = document.querySelector('.album-art-controls');
            if (!box || !controls || !this.targetFiles().length) return;
            
            controls.style.display = 'none';
            box.style.display = 'flex';
            this.setArtUrlMessage('');
            
            const input = document.getElementById('art-url-input');
            input.value = '';
            State.focusedPane = 'metadata';
            input.focus();
        },

        /**
         * Put the album art buttons back
         * @param {boolean} restoreFocus - Whether to move focus to the "From URL" button (default true)
         */
        hideArtUrlInput(restoreFocus = true) {
            const box = document.getElementById('art-url-box');
            const controls = document.querySelector('.album-art-controls');
            if (!box || !controls || box.style.display === 'none') return;
            
            box.style.display = 'none';
            controls.style.display = '';
            const input = document.getElementById('art-url-input');
            input.value = '';
            input.disabled = false;
            this.setArtUrlMessage('');
            
            const fetchBtn = document.querySelector('.art-url-fetch-btn');
            if (fetchBtn) {
                ButtonStatus.clearButtonStatus(fetchBtn);
                fetchBtn.disabled = false;
            }
            
            if (restoreFocus) {
                const urlBtn = document.querySelector('.url-art-btn');
                if (urlBtn && !urlBtn.disabled) urlBtn.focus();
            }
        },

        /**
         * Show a message under the image address field (empty text clears it)
         * @param {string} text - Message text
         */
        setArtUrlMessage(text) {
            const message = document.getElementById('art-url-message');
            if (message) message.textContent = text || '';
        },

        /**
         * Fetch the image at the entered address; it becomes pending album art, like an uploaded image
         */
        async submitArtUrl() {
            const input = document.getElementById('art-url-input');
            const button = document.querySelector('.art-url-fetch-btn');
            if (!input || !button || button.disabled || !this.targetFiles().length) return;
            
            const imageUrl = input.value.trim();
            if (!imageUrl) {
                this.setArtUrlMessage('Enter the address of an image');
                input.focus();
                return;
            }
            
            const Editor = window.MetadataRemote.Metadata.Editor;
            const paneMovedOn = Editor.paneWatch();
            this.setArtUrlMessage('');
            button.disabled = true;
            input.disabled = true;
            ButtonStatus.showButtonStatus(button, 'Fetching...', 'processing');
            
            let result = null;
            let failure = '';
            try {
                result = await API.getImageFromUrl(imageUrl);
                if (!result || result.status !== 'success' || !result.image_data) {
                    failure = (result && result.error) || 'The image could not be fetched';
                }
            } catch (err) {
                console.error('Error fetching album art from address:', err);
                failure = err.message || 'The image could not be fetched';
            }
            
            // The pane was loaded anew while the image was on its way (another file, a
            // selection, the same file again): the image is dropped. (Until 2026-12-21 one
            // that came while the same file was being read was kept: the file's own album
            // art was drawn over it, and the next "Save all fields" wrote it unseen.) The
            // address field is closed by the load.
            if (paneMovedOn()) return;
            
            ButtonStatus.clearButtonStatus(button);
            button.disabled = false;
            input.disabled = false;
            
            if (failure) {
                this.setArtUrlMessage(failure);
                input.focus();
                return;
            }
            
            State.pendingAlbumArt = result.image_data;
            const artDisplay = document.getElementById('art-display');
            this.displayAlbumArtWithMetadata(State.pendingAlbumArt, artDisplay);
            
            this.hideArtUrlInput(false);
            this.showPendingArtButtons();
            
            showStatusCallback('Image loaded. Click "Apply to file" to save only the image, or "Save all fields to file" to save all changes.', 'success');
            
            const saveBtn = document.querySelector('.save-image-btn');
            if (saveBtn) saveBtn.focus();
        }
    };
})();
