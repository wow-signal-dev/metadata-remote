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
 * Metadata Editor Module for Metadata Remote
 * Handles core metadata editing operations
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
    let loadHistoryCallback = null;
    let hideInferenceSuggestionsCallback = null;
    
    // Import TransitionController (will be defined later)
    let TransitionController = null;
    
    // Counts the presses of "Reset" (see resetForm)
    let resetRequestId = 0;
    
    // Dynamic fields tracking
    let dynamicFields = new Map();
    const standardFields = ['title', 'artist', 'album', 'albumartist', 'date', 'genre', 'composer', 'track', 'disc'];
    
    // Standard fields info for other modules to access
    const standardFieldsInfo = {
        'title': { display: 'Title', placeholder: 'Enter title' },
        'artist': { display: 'Artist', placeholder: 'Enter artist' },
        'album': { display: 'Album', placeholder: 'Enter album' },
        'albumartist': { display: 'Album Artist', placeholder: 'Enter album artist' },
        'composer': { display: 'Composer', placeholder: 'Enter composer' },
        'genre': { display: 'Genre', placeholder: 'Enter genre' },
        'track': { display: 'Track #', placeholder: 'Enter track number', group: 'numbers' },
        'disc': { display: 'Disc #', placeholder: 'Enter CD number', group: 'numbers' },
        'date': { display: 'Year', placeholder: 'Enter year', group: 'numbers' }
    };
    
    // Tag families as the summary of a selection names them, for the note under a
    // field that belongs to one family alone
    const tagFamilyNames = {
        id3: 'ID3 (MP3, WAV)',
        vorbis: 'Vorbis (FLAC, OGG, Opus)',
        mp4: 'MP4 (M4A, M4B)',
        asf: 'WMA',
        apev2: 'WavPack'
    };
    
    // HTML escape function to prevent XSS and display issues
    function escapeHtml(unsafe) {
        if (unsafe === null || unsafe === undefined) return '';
        return String(unsafe)
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#039;");
    }
    
    // Field name normalization map - maps various input forms to standard field IDs
    const fieldNameNormalizations = {
        // Title variations
        'title': 'title',
        'song': 'title',
        'song title': 'title',
        'track title': 'title',
        
        // Artist variations
        // Note: "performer" is deliberately NOT mapped to artist here. Many taggers (and the
        // Vorbis Comment spec used by FLAC/OGG) treat PERFORMER as a distinct field from ARTIST -
        // crediting individual musicians/roles rather than the overall artist. Typing "Performer"
        // as a field name should create/edit that custom field rather than silently redirecting
        // into the Artist field.
        'artist': 'artist',
        'track artist': 'artist',
        
        // Album variations
        'album': 'album',
        'album title': 'album',
        
        // Album Artist variations
        'albumartist': 'albumartist',
        'album artist': 'albumartist',
        'band': 'albumartist',
        'album-artist': 'albumartist',
        
        // Date/Year variations
        'date': 'date',
        'year': 'date',
        'release date': 'date',
        'release year': 'date',
        
        // Genre variations
        'genre': 'genre',
        'style': 'genre',
        
        // Composer variations
        'composer': 'composer',
        'writer': 'composer',
        'written by': 'composer',
        
        // Track number variations
        'track': 'track',
        'track number': 'track',
        'tracknumber': 'track',
        'track no': 'track',
        'trackno': 'track',
        '#': 'track',
        
        // Disc number variations
        'disc': 'disc',
        'disk': 'disc',
        'disc number': 'disc',
        'discnumber': 'disc',
        'disk number': 'disc',
        'disknumber': 'disc',
        'disc no': 'disc',
        'discno': 'disc'
    };
    
    window.MetadataRemote.Metadata.Editor = {
        // Expose dynamic fields map
        dynamicFields: dynamicFields,
        
        // Expose standard fields info
        standardFieldsInfo: standardFieldsInfo,
        
        // Check if a field is standard
        isStandardField(fieldId) {
            return standardFields.includes(fieldId);
        },
        
        /**
         * Initialize the metadata editor with required callbacks
         * @param {Object} callbacks - Object containing callback functions
         */
        init(callbacks) {
            loadHistoryCallback = callbacks.loadHistory;
            hideInferenceSuggestionsCallback = callbacks.hideInferenceSuggestions;
            
            // Add keyboard event listener for extended fields toggle
            const toggleButton = document.querySelector('.extended-fields-toggle');
            if (toggleButton) {
                toggleButton.addEventListener('keydown', (e) => {
                    if (e.key === 'Enter') {
                        e.preventDefault();
                        this.toggleExtendedFields();
                    }
                });
            }
            
            // Add keyboard event listener for new field creator toggle
            const newFieldHeader = document.querySelector('.new-field-header');
            if (newFieldHeader) {
                newFieldHeader.addEventListener('keydown', (e) => {
                    if (e.key === 'Enter') {
                        e.preventDefault();
                        this.toggleNewFieldForm();
                    }
                });
            }
            
            // Add real-time validation for new field name input
            const newFieldNameInput = document.getElementById('new-field-name');
            if (newFieldNameInput) {
                newFieldNameInput.addEventListener('input', (e) => {
                    if (e.target.value.length > 50) {
                        e.target.setCustomValidity('Field name must be 50 characters or less');
                        e.target.classList.add('invalid');
                    } else {
                        e.target.setCustomValidity('');
                        e.target.classList.remove('invalid');
                    }
                });
            }
        },
        
        // Clean up transition monitoring when fields are removed
        cleanupFieldMonitoring(fieldId) {
            if (TransitionController) {
                TransitionController.stopMonitoring(fieldId);
            }
        },
        
        // =============================
        // What the pane shows and writes to: one file, or a selection of several
        // =============================
        
        /**
         * Whether the metadata pane shows (or is loading) a selection of several files
         * @returns {boolean}
         */
        isSelection() {
            return !!State.selectionShown;
        },
        
        /**
         * The files a write from the metadata pane goes to: the file shown, or the
         * selected files when the pane shows a selection. Every write path asks here.
         * Empty while the pane does not show what is selected: no file open, a
         * selection that is still being read, or one that has changed since.
         * @returns {Array<string>} Paths
         */
        targetFiles() {
            if (!this.isSelection()) {
                return State.currentFile ? [State.currentFile] : [];
            }
            const shown = State.multiSummary;
            if (!shown || shown.paths.length !== State.selectedFiles.length) return [];
            if (shown.paths.some((path, i) => path !== State.selectedFiles[i])) return [];
            return shown.paths.slice();
        },
        
        /**
         * "8 files", for the texts of a pane that shows a selection
         * @returns {string}
         */
        selectionLabel() {
            const count = State.multiSummary ? State.multiSummary.paths.length : State.selectedFiles.length;
            return `${count.toLocaleString('en-US')} files`;
        },
        
        /**
         * The folder that "Folder" buttons write to: the one the open file is in.
         * (With subfolders included, or after another folder was chosen, that is
         * not the folder the files pane lists.)
         * @returns {string}
         */
        openFileFolder() {
            const file = State.currentFile || '';
            return file.includes('/') ? file.substring(0, file.lastIndexOf('/')) : '';
        },
        
        /**
         * The reason a write to several files failed, from the server's answer
         * @param {Error} err - Error thrown by API.call
         * @param {string} fallback - Text to use when the server gave none
         * @returns {string}
         */
        describeFilesError(err, fallback) {
            const reasons = (err && err.data && err.data.errors) || [];
            if (reasons.length === 1) return reasons[0];
            if (reasons.length > 1) return `${reasons[0]} (and ${reasons.length - 1} more)`;
            return (err && err.message) || fallback;
        },
        
        /**
         * A summary of several files (POST /metadata/summary) in the shape of one
         * file's metadata, so that the pane is drawn by the code that draws one file.
         * A field whose values are not the same in every file has no value here.
         * @param {Object} summary
         * @returns {Object}
         */
        selectionMetadata(summary) {
            const standard = { values: {} };
            const existing = {};
            standardFields.forEach(field => {
                const entry = (summary.standard_fields || {})[field] || {};
                standard[field] = entry.same ? (entry.value || '') : '';
                standard.values[field] = entry.same ? (entry.values || []) : [];
                if (entry.count > 0) existing[field] = standard[field];
            });
            
            const allFields = {};
            (summary.fields || []).forEach(entry => {
                allFields[entry.field_id] = {
                    display_name: entry.display_name,
                    value: entry.same ? (entry.value || '') : '',
                    values: entry.same ? (entry.values || []) : [],
                    is_editable: !!entry.editable,
                    field_type: entry.field_type,
                    native: !!entry.native,
                    family: entry.family
                };
            });
            
            const formats = summary.formats || [];
            return Object.assign({
                status: 'success',
                format: formats.length === 1 ? formats[0] : 'mixed',
                standard_fields: standard,
                existing_standard_fields: existing,
                all_fields: allFields
            }, standard);
        },
        
        /**
         * The values the pane starts from, by field: an input that differs from its
         * entry has been edited.
         * @param {Object} data - Metadata of one file, or selectionMetadata()
         * @returns {Object}
         */
        originalValues(data) {
            const original = {};
            standardFields.forEach(field => { original[field] = data[field] || ''; });
            Object.entries(data.all_fields || {}).forEach(([fieldId, fieldInfo]) => {
                if (fieldInfo.value !== undefined && fieldInfo.value !== null && !standardFields.includes(fieldId)) {
                    original[fieldId] = fieldInfo.value;
                }
            });
            return original;
        },
        
        /**
         * A field's entry in the summary of the selection shown
         * @param {string} field - Field ID
         * @param {Object} [summary] - Defaults to the summary shown
         * @returns {Object|null} {count, same, value, values, ...}
         */
        summaryEntry(field, summary = State.multiSummary) {
            if (!summary) return null;
            if (this.isStandardField(field)) {
                return (summary.standard_fields || {})[field.toLowerCase()] || null;
            }
            return (summary.fields || []).find(entry => entry.field_id === field) || null;
        },
        
        /**
         * Mark the fields of a selection that do not hold the same in every file:
         * they are shown empty, with "(multiple values)" where the text would be.
         * Fields of one file, and fields that are the same, get their usual hint back.
         */
        markMixedFields() {
            const total = State.multiSummary ? State.multiSummary.filesRead : 0;
            document.querySelectorAll('#standard-fields-container input[data-field], #dynamic-fields-container input[data-field]').forEach(input => {
                const field = input.dataset.field;
                const entry = this.isSelection() ? this.summaryEntry(field) : null;
                const mixed = !!entry && !entry.same && entry.count > 0;
                
                let hint = '';
                if (standardFieldsInfo[field]) {
                    hint = standardFieldsInfo[field].placeholder;
                } else if (dynamicFields.has(field) && dynamicFields.get(field).is_editable) {
                    hint = `Enter ${dynamicFields.get(field).display_name}`;
                }
                
                input.placeholder = mixed ? '(multiple values)' : hint;
                input.classList.toggle('mixed-values', mixed);
                if (mixed) {
                    input.title = entry.count < total
                        ? `${entry.count} of ${total} files have this field`
                        : 'The files hold different values';
                    input.dataset.mixedTitle = 'true';
                } else if (input.dataset.mixedTitle) {
                    input.title = '';
                    delete input.dataset.mixedTitle;
                }
            });
        },
        
        /**
         * Set the texts and buttons that name what is written to: one file, or the
         * files of the selection shown. Called whenever the pane is drawn.
         */
        applyTargetLabels() {
            const selection = this.isSelection();
            const files = selection ? this.selectionLabel() : '';
            const setText = (selector, text) => {
                const element = document.querySelector(selector);
                if (element) element.textContent = text;
            };
            const setShown = (selector, shown) => {
                const element = document.querySelector(selector);
                if (element) element.hidden = !shown;
            };
            
            // The name of a file can be changed; "8 files" cannot
            const filename = document.getElementById('current-filename');
            if (filename) {
                filename.classList.toggle('no-rename', selection);
                filename.title = '';
            }
            
            // Per field: one button in place of "File" and "Folder"
            if (selection) {
                document.querySelectorAll('.apply-field-controls').forEach(controls => {
                    controls.querySelectorAll('.apply-field-label, .apply-folder-btn-new, .folder-confirmation').forEach(element => element.remove());
                    const content = controls.querySelector('.apply-file-btn .btn-status-content');
                    if (content) content.textContent = `Apply to ${files}`;
                });
            }
            
            setText('.save-btn .btn-status-content', selection ? `Save changes to ${files}` : 'Save all fields to file');
            setText('.save-image-btn .btn-status-content', selection ? `Apply to ${files}` : 'Apply to file');
            setText('#new-field-save-file', selection ? `Save to ${files}` : 'Save to File');
            setShown('#new-field-save-folder', !selection);
            if (selection) {
                const applyArtToFolder = document.querySelector('.apply-folder-btn');
                if (applyArtToFolder) applyArtToFolder.style.display = 'none';
            }
            
            if (!selection) {
                this.showSelectionNotice(null);
            }
        },
        
        /**
         * The line above the fields of a selection: what a write will do, the files
         * that could not be read, and the outcome of the last write if it was not clean.
         * @param {Object|null} summary - null hides the line (one file is shown)
         * @param {string} [failure] - Shown instead, when the selection could not be read
         */
        showSelectionNotice(summary, failure) {
            const notice = document.getElementById('selection-notice');
            if (!notice) return;
            notice.textContent = '';
            notice.classList.remove('has-problem');
            if (!this.isSelection() || (!summary && !failure)) {
                notice.style.display = 'none';
                return;
            }
            
            const addLine = (text, problem, title) => {
                const line = document.createElement('div');
                line.textContent = text;
                if (problem) line.className = 'selection-notice-problem';
                if (title) line.title = title;
                notice.appendChild(line);
                if (problem) notice.classList.add('has-problem');
            };
            
            if (failure) {
                addLine(failure, true);
            } else {
                addLine(`Changes are written to all ${this.selectionLabel()}. A field left at "(multiple values)" is not changed.`);
                const errors = summary.errors || [];
                if (errors.length) {
                    addLine(`${errors.length} of them could not be read: ${errors[0]}${errors.length > 1 ? ` (and ${errors.length - 1} more)` : ''}`, true, errors.join('\n'));
                }
                const AlbumArt = window.MetadataRemote.Metadata.AlbumArt;
                const artRefusal = AlbumArt && AlbumArt.artRefusal ? AlbumArt.artRefusal(summary) : null;
                if (artRefusal) addLine(artRefusal, true);
            }
            if (this.selectionOutcome) {
                addLine(this.selectionOutcome.text, true, this.selectionOutcome.details);
                this.selectionOutcome = null;
            }
            notice.style.display = '';
        },
        
        /**
         * The words for a write to several files that did not reach every file
         * @param {string} verb - e.g. 'Applied to'
         * @param {Object} result - The server's answer
         * @returns {string|null} null if it reached every file
         */
        partialFailure(verb, result) {
            const errors = (result && result.errors) || [];
            if (!errors.length) return null;
            return `${verb} ${result.filesUpdated || 0} files; ${errors.length} failed: ${errors[0]}${errors.length > 1 ? ` (and ${errors.length - 1} more)` : ''}`;
        },
        
        /**
         * Keep the outcome of a write to the selection that did not reach every file,
         * to be shown above the fields when the pane is drawn next.
         * @param {string} verb - e.g. 'Deleted from'
         * @param {Object} result - The server's answer
         */
        noteSelectionOutcome(verb, result) {
            const text = this.partialFailure(verb, result);
            if (text) this.selectionOutcome = { text, details: result.errors.join('\n') };
        },
        
        /**
         * Read the selection shown once more and show what the given fields hold now.
         * The other fields are left as they are, with whatever has been typed in them.
         * @param {Array<string>} fields - Field IDs that were written
         * @param {Object} [sent] - {fieldId: text that was sent}
         * @param {boolean} [withArt] - Also show the album art as it is now, unless an image waits to be saved
         */
        async refreshSelection(fields, sent, withArt) {
            const shown = State.multiSummary;
            if (!this.isSelection() || !shown) return;
            const generation = State.loadFileRequestId;
            try {
                const summary = await API.getMetadataSummary(shown.paths);
                // Another file or selection has been loaded in the meantime
                if (generation !== State.loadFileRequestId || !this.isSelection()) return;
                summary.paths = shown.paths;
                State.multiSummary = summary;
                
                (fields || []).forEach(field => {
                    const entry = this.summaryEntry(field, summary);
                    if (!entry) return;
                    this.showStoredFields({
                        [field]: { value: entry.same ? (entry.value || '') : '', values: entry.same ? (entry.values || []) : [] }
                    }, sent);
                });
                this.markMixedFields();
                this.showSelectionNotice(summary);
                
                if (withArt && !State.pendingAlbumArt && window.MetadataRemote.Metadata.AlbumArt) {
                    window.MetadataRemote.Metadata.AlbumArt.showSelectionArt(summary);
                }
            } catch (err) {
                console.error('Error reading the selected files after saving:', err);
            }
        },
        
        /**
         * Hide apply controls for a specific field
         * @param {string} field - Field name
         */
        hideFieldControls(field) {
            const groupedFields = ['track', 'disc', 'date'];
            
            if (groupedFields.includes(field)) {
                // Hide the specific grouped field item
                const fieldItem = document.querySelector(`.grouped-apply-item[data-field="${field}"]`);
                if (fieldItem) {
                    fieldItem.classList.remove('visible');
                    fieldItem.style.display = 'none';
                }
                
                // Check if any other grouped fields are still changed
                const anyGroupedFieldChanged = groupedFields.some(f => {
                    const inp = document.getElementById(f);
                    return inp && inp.value !== (State.originalMetadata[f] || '');
                });
                
                // Hide entire grouped controls if no fields are changed
                if (!anyGroupedFieldChanged) {
                    const groupedControls = document.getElementById('grouped-apply-controls');
                    if (groupedControls) {
                        groupedControls.classList.remove('visible');
                        groupedControls.style.display = 'none';
                    }
                }
            } else {
                // Hide individual field controls (works for both standard and dynamic fields)
                const controls = document.querySelector(`.apply-field-controls[data-field="${field}"]`);
                if (controls) {
                    controls.classList.remove('visible');
                }
            }
        },

        /**
         * Hide all apply field controls (both individual and grouped)
         */
        hideAllApplyControls() {
            // Hide individual field controls
            document.querySelectorAll('.apply-field-controls').forEach(controls => {
                controls.classList.remove('visible');
            });
            
            // Hide grouped controls
            const groupedControls = document.getElementById('grouped-apply-controls');
            if (groupedControls) {
                groupedControls.classList.remove('visible');
                document.querySelectorAll('.grouped-apply-item').forEach(item => {
                    item.classList.remove('visible');
                    item.style.display = 'none';
                });
            }
        },

        setupMetadataFieldListeners() {
            // Empty function for compatibility
        },
        
        /**
         * Save all metadata fields to file
         * @param {Function} showButtonStatus - Callback to show button status
         */
        async save(showButtonStatus) {
            if (this.isSelection()) {
                return this.saveSelection(showButtonStatus);
            }
            if (!State.currentFile) return;
            
            // Store the currently focused element
            const previouslyFocused = document.activeElement;
            
            const button = document.querySelector('.save-btn');
            const data = {};
            
            // Collect standard fields (only those that exist)
            standardFields.forEach(field => {
                const input = document.getElementById(field);
                // An oversized field is shown as a button and can only change through the
                // modal editor, which saves on its own. It has no pending edit to collect,
                // so it is left out and the file keeps its value.
                if (input && input.tagName === 'INPUT') {
                    // Treat single space as empty to ensure consistency
                    data[field] = input.value === ' ' ? '' : input.value;
                }
            });
            
            // Collect dynamic fields
            dynamicFields.forEach((fieldInfo, fieldId) => {
                if (fieldInfo.is_editable) {
                    // Find the field's element by comparing its data-field value. The id cannot
                    // go into a selector: ids such as 'TXXX:MOOD', 'WM/Mood' or
                    // '----:com.apple.iTunes:MOOD' are not valid selector text, and
                    // querySelector would throw and abort the whole save.
                    const element = Array.from(document.querySelectorAll('[data-field]'))
                        .find(el => el.dataset.field === fieldId);
                    
                    if (element) {
                        if (element.tagName === 'INPUT' && !element.disabled) {
                            // It's an input field - get the current value
                            data[fieldId] = element.value === ' ' ? '' : element.value;
                        } else if (element.tagName === 'BUTTON') {
                            // It's an oversized field button - get the value from fieldInfo
                            data[fieldId] = fieldInfo.value === ' ' ? '' : fieldInfo.value;
                        }
                    } else {
                        // Element not found, but we have the value in fieldInfo
                        data[fieldId] = fieldInfo.value === ' ' ? '' : fieldInfo.value;
                    }
                }
            });
            
            // The image that waits now is sent. One that comes while the request runs
            // (asked for by its address before "Save all fields" was pressed) is not:
            // it goes on waiting, with its buttons. (Until 2026-12-21 it was taken for
            // the saved one.)
            const artSent = State.pendingAlbumArt || null;
            if (artSent) {
                data.art = artSent;
            }
            
            UIUtils.setFormEnabled(false);
            showButtonStatus(button, 'Saving...', 'processing');
            
            const file = State.currentFile;
            const paneMovedOn = this.paneWatch();
            
            try {
                const result = await API.setMetadata(file, data);
                
                if (paneMovedOn()) {
                    this.writeAnsweredLate(result.status === 'success' ? null : this.lateFailure('save', file));
                } else if (result.status === 'success') {
                    showButtonStatus(button, 'Saved!', 'success', 3000);
                    
                    Object.keys(data).forEach(key => {
                        if (key !== 'art' && key !== 'removeArt') {
                            State.originalMetadata[key] = data[key];
                        }
                    });
                    
                    // The fields that changed, as the file now holds them
                    this.showStoredFields(result.fields, data);
                    
                    this.hideAllApplyControls();
                    
                    // Hide controls for dynamic fields too
                    dynamicFields.forEach((fieldInfo, fieldId) => {
                        const controls = document.querySelector(`.apply-field-controls[data-field="${fieldId}"]`);
                        if (controls) {
                            controls.classList.remove('visible');
                        }
                    });
                    
                    if (artSent) State.currentAlbumArt = artSent;
                    if ((State.pendingAlbumArt || null) === artSent) {
                        if (artSent) {
                            document.querySelector('.save-image-btn').style.display = 'none';
                            document.querySelector('.apply-folder-btn').style.display = 'none';
                        }
                        State.pendingAlbumArt = null;
                    }
                    
                    loadHistoryCallback();
                } else {
                    showButtonStatus(button, 'Error', 'error');
                }
            } catch (err) {
                console.error('Error saving metadata:', err);
                // Check for specific format-related errors
                const errorMessage = err.message || '';
                if (paneMovedOn()) {
                    this.writeAnsweredLate(this.lateFailure('save', file, errorMessage));
                } else if (errorMessage.includes('Album art is not supported')) {
                    showButtonStatus(button, 'Album art not supported for this format', 'error', 5000);
                } else {
                    // err.message is the server's reason ("Permission denied", ...)
                    showButtonStatus(button, errorMessage || 'Error', 'error', 5000);
                }
            }
            
            UIUtils.setFormEnabled(true);
            
            // Restore focus to the previously focused element (not into a pane loaded since)
            if (!paneMovedOn() && previouslyFocused && previouslyFocused.id && document.getElementById(previouslyFocused.id)) {
                const element = document.getElementById(previouslyFocused.id);
                element.focus();
                if (element.tagName === 'INPUT') {
                    element.dataset.editing = 'false';
                    element.readOnly = true;
                }
            }
        },
        
        /**
         * "Save changes to N files": write the fields that were edited, and album art
         * that is waiting, to every file of the selection. One request, and so one
         * history entry, per field. A field that was not edited is not written, so a
         * field showing "(multiple values)" keeps what each file holds.
         * @param {Function} showButtonStatus - Callback to show button status
         */
        async saveSelection(showButtonStatus) {
            const targets = this.targetFiles();
            if (!targets.length) return;
            
            const previouslyFocused = document.activeElement;
            const button = document.querySelector('.save-btn');
            
            const edits = [];
            document.querySelectorAll('#standard-fields-container input[data-field], #dynamic-fields-container input[data-field]').forEach(input => {
                const field = input.dataset.field;
                if (input.disabled) return;
                if (!this.isStandardField(field) && !(dynamicFields.get(field) || {}).is_editable) return;
                if (input.value === (State.originalMetadata[field] || '')) return;
                const value = input.value.trim();
                edits.push({ field, value: value === ' ' ? '' : value });
            });
            const art = State.pendingAlbumArt;
            
            if (!edits.length && !art) {
                showButtonStatus(button, 'No changes to save', 'warning', 2000);
                return;
            }
            
            const label = this.selectionLabel();
            UIUtils.setFormEnabled(false);
            showButtonStatus(button, `Saving to ${label}...`, 'processing');
            
            const written = [];
            const sent = {};
            const problems = [];
            const reasons = [];      // of the problems, without the name of the field
            let partial = null;      // the answer with the most files that failed, if some did
            const notePartial = (outcome, result) => {
                if (outcome.partial && (!partial || (result.errors || []).length > (partial.errors || []).length)) partial = result;
            };
            // The answers are for the pane as it is now. If it is loaded anew before the
            // last one is there, nothing below touches it. (Until 2026-12-21 the file
            // opened meanwhile said "Saved to N files!", and what was typed into it lost
            // its buttons and the keyboard.)
            const paneMovedOn = this.paneWatch();
            
            for (const { field, value } of edits) {
                try {
                    const result = await API.applyFieldToFiles(targets, field, value);
                    const outcome = UIUtils.describeFolderResult(result);
                    if (outcome.ok) {
                        written.push(field);
                        sent[field] = value;
                        notePartial(outcome, result);
                    } else {
                        problems.push(`${field}: not saved`);
                        reasons.push(result.error || '');
                    }
                } catch (err) {
                    console.error(`Error saving ${field} to the selected files:`, err);
                    problems.push(`${field}: ${this.describeFilesError(err, 'not saved')}`);
                    reasons.push(this.describeFilesError(err, ''));
                }
            }
            
            let artWritten = false;
            if (art) {
                try {
                    const result = await API.applyArtToFiles(targets, art);
                    const outcome = UIUtils.describeFolderResult(result);
                    artWritten = outcome.ok;
                    notePartial(outcome, result);
                    if (!outcome.ok) {
                        problems.push('Album art: not saved');
                        reasons.push(result.error || '');
                    }
                } catch (err) {
                    console.error('Error saving album art to the selected files:', err);
                    problems.push(`Album art: ${this.describeFilesError(err, 'not saved')}`);
                    reasons.push(this.describeFilesError(err, ''));
                }
                // The image that was written is no longer waiting. In a pane loaded anew
                // since, the image that waits and the album art shown are that pane's;
                // and an image that came while the request ran (asked for by its
                // address beforehand) was not written: it goes on waiting, and is shown.
                if (artWritten && !paneMovedOn() && State.pendingAlbumArt === art) State.pendingAlbumArt = null;
            }
            
            if (!paneMovedOn()) await this.refreshSelection(written, sent, artWritten);
            
            const total = edits.length + (art ? 1 : 0);
            if (paneMovedOn()) {
                let failure = null;
                if (problems.length === total) {
                    failure = this.lateFailure(edits.length ? 'save' : 'artSave', label, reasons[0]);
                } else if (problems.length) {
                    failure = `${problems.length} of ${total} changes to ${label} not saved: ${problems[0]}${problems.length > 1 ? ` (and ${problems.length - 1} more)` : ''}`;
                } else {
                    failure = this.partialFailure('Applied to', partial);
                }
                this.writeAnsweredLate(failure, written.length > 0 || artWritten);
                UIUtils.setFormEnabled(true);
                return;
            }
            
            written.forEach(field => this.hideFieldControls(field));
            if (problems.length) {
                console.warn('Saving to the selected files finished with errors:', problems);
                showButtonStatus(button, problems.length === total && total === 1
                    ? problems[0]
                    : `${problems.length} of ${total} changes not saved`, problems.length === total ? 'error' : 'warning', 5000);
                button.title = problems.join('\n');
            } else if (partial) {
                showButtonStatus(button, 'Saved, but some files failed', 'warning', 5000);
            } else {
                showButtonStatus(button, `Saved to ${label}!`, 'success', 3000);
            }
            
            if (written.length || artWritten) {
                loadHistoryCallback();
            }
            UIUtils.setFormEnabled(true);
            
            if (previouslyFocused && previouslyFocused.id && document.getElementById(previouslyFocused.id)) {
                const element = document.getElementById(previouslyFocused.id);
                element.focus();
                if (element.tagName === 'INPUT') {
                    element.dataset.editing = 'false';
                    element.readOnly = true;
                }
            }
        },
        
        /**
         * Reset form to original values
         * @param {Function} showButtonStatus - Callback to show button status
         */
        async resetForm(showButtonStatus) {
            if (this.isSelection()) {
                // Read the selection again: every field and the album art as the files hold them
                const button = document.querySelector('.clear-btn');
                await window.MetadataRemote.Files.Manager.loadSelection();
                showButtonStatus(button, '', 'success', 2000);
                return;
            }
            if (!State.currentFile) return;
            
            // Store the currently focused element
            const previouslyFocused = document.activeElement;
            
            const button = document.querySelector('.clear-btn');
            showButtonStatus(button, '', 'processing');
            
            // The answer belongs to the pane as it is now. If another file, a selection
            // or this file again is loaded into the pane before the answer is there, or
            // the file gets another name, the answer is dropped: it would draw this
            // file's fields and album art over what the pane shows by then, and a save
            // would write them to the file that is open then.
            const file = State.currentFile;
            const loadId = State.loadFileRequestId;
            const resetId = ++resetRequestId;
            const paneMovedOn = () => {
                if (State.currentFile === file && State.loadFileRequestId === loadId) return false;
                // A load into the pane has cleared the button already. Without one (a
                // rename) it still turns, unless "Reset" was pressed again since.
                if (resetId === resetRequestId && State.loadFileRequestId === loadId) {
                    ButtonStatus.clearButtonStatus(button);
                }
                return true;
            };
            
            try {
                const data = await API.getMetadata(file);
                if (paneMovedOn()) return;
                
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
                
                // Restore dynamic fields to originalMetadata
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
                
                // Render fields with updated metadata
                State.metadata = data;
                this.renderMetadataFields(data);
                
                this.hideAllApplyControls();
                
                State.pendingAlbumArt = null;
                
                const artDisplay = document.getElementById('art-display');
                const deleteBtn = document.querySelector('.delete-art-btn');
                const saveImageBtn = document.querySelector('.save-image-btn');
                const applyFolderBtn = document.querySelector('.apply-folder-btn');
                
                if (data.hasArt && data.art) {
                    State.currentAlbumArt = data.art;
                    const albumArtSrc = `data:image/jpeg;base64,${data.art}`;
                    const AlbumArt = window.MetadataRemote.Metadata.AlbumArt;
                    if (AlbumArt && AlbumArt.displayAlbumArtWithMetadata) {
                        AlbumArt.displayAlbumArtWithMetadata(albumArtSrc, artDisplay);
                    } else {
                        artDisplay.innerHTML = `<img src="${albumArtSrc}" class="album-art">`;
                    }
                    deleteBtn.style.display = 'block';
                    saveImageBtn.style.display = 'none';
                    applyFolderBtn.style.display = 'none';
                } else {
                    State.currentAlbumArt = null;
                    artDisplay.innerHTML = '<div class="album-art-placeholder">No album art</div>';
                    deleteBtn.style.display = 'none';
                    saveImageBtn.style.display = 'none';
                    applyFolderBtn.style.display = 'none';
                }
                
                showButtonStatus(button, '', 'success', 2000);
                
                // Restore focus to the previously focused element
                if (previouslyFocused && previouslyFocused.id && document.getElementById(previouslyFocused.id)) {
                    const element = document.getElementById(previouslyFocused.id);
                    element.focus();
                    if (element.tagName === 'INPUT') {
                        element.dataset.editing = 'false';
                        element.readOnly = true;
                    }
                }
            } catch (err) {
                if (paneMovedOn()) return;
                console.error('Error resetting form:', err);
                showButtonStatus(button, '', 'error');
            }
        },
        
        /**
         * Save individual field to file
         * @param {string} field - Field name to save
         * @param {Function} showButtonStatus - Callback to show button status
         */
        async saveFieldToFile(field, showButtonStatus) {
            if (this.isSelection()) {
                return this.applyFieldToSelection(field, showButtonStatus);
            }
            if (!State.currentFile) {
                return;
            }
            
            const button = document.querySelector(`.apply-file-btn[data-field="${field}"]`);
            
            // Find input by data-field attribute (works for both standard and dynamic fields)
            const input = document.querySelector(`input[data-field="${field}"]`);
            
            if (!input) {
                return;
            }
            
            const value = input.value.trim();
            
            if (!value && value !== '') {
                return; // Allow empty string to clear field
            }
            
            button.disabled = true;
            showButtonStatus(button, 'Saving to file...', 'processing');
            
            // Create metadata object with only this field
            const data = {};
            // Treat single space as empty to ensure consistency
            data[field] = value === ' ' ? '' : value;
            
            const file = State.currentFile;
            const paneMovedOn = this.paneWatch();
            
            try {
                const result = await API.setMetadata(file, data);
                
                if (paneMovedOn()) {
                    this.writeAnsweredLate(result.status === 'success' ? null : this.lateFailure('save', file));
                } else if (result.status === 'success') {
                    showButtonStatus(button, 'Saved to file!', 'success', 2000);
                    State.originalMetadata[field] = value;
                    
                    // Update dynamic fields map
                    if (dynamicFields.has(field)) {
                        const fieldInfo = dynamicFields.get(field);
                        fieldInfo.value = value;
                        dynamicFields.set(field, fieldInfo);
                    }
                    
                    // The field as the file now holds it
                    this.showStoredFields(result.fields, data);
                    
                    // Hide controls after successful save
                    setTimeout(() => {
                        this.hideFieldControls(field);
                    }, 1000);
                    
                    // Refresh history
                    loadHistoryCallback();
                    
                    // Maintain focus on the field
                    if (input) {
                        input.focus();
                        // Check if it's a dynamic field by looking for data-dynamic attribute
                        const isDynamic = input.dataset.dynamic === 'true';
                        if (!isDynamic) {
                            input.dataset.editing = 'false';
                            input.readOnly = true;
                        }
                    }
                } else {
                    showButtonStatus(button, 'Failed to save', 'error');
                }
            } catch (err) {
                console.error(`Error saving ${field} to file:`, err);
                if (paneMovedOn()) {
                    this.writeAnsweredLate(this.lateFailure('save', file, err.message));
                } else {
                    showButtonStatus(button, err.message || 'Error saving field', 'error');
                }
            }
            
            button.disabled = false;
        },
        
        /**
         * "Apply to N files": write one field to every file of the selection
         * @param {string} field - Field ID
         * @param {Function} showButtonStatus - Callback to show button status
         */
        async applyFieldToSelection(field, showButtonStatus) {
            const targets = this.targetFiles();
            if (!targets.length) return;
            
            const button = Array.from(document.querySelectorAll('.apply-file-btn')).find(candidate => candidate.dataset.field === field);
            const input = Array.from(document.querySelectorAll('.metadata input[data-field]')).find(candidate => candidate.dataset.field === field);
            if (!button || !input) return;
            
            const typed = input.value.trim();
            const value = typed === ' ' ? '' : typed;
            
            const label = this.selectionLabel();
            button.disabled = true;
            showButtonStatus(button, `Applying to ${label}...`, 'processing');
            
            const paneMovedOn = this.paneWatch();
            
            try {
                const result = await API.applyFieldToFiles(targets, field, value);
                const outcome = UIUtils.describeFolderResult(result);
                
                if (paneMovedOn()) {
                    this.writeAnsweredLate(outcome.ok ? this.partialFailure('Applied to', result) : this.lateFailure('save', label, result.error), outcome.ok);
                } else if (outcome.ok) {
                    showButtonStatus(button, outcome.partial ? `${outcome.message}: ${result.errors[0]}` : outcome.message, outcome.type, 3000);
                    
                    // The field as the files now hold it; other fields keep what was typed in them
                    await this.refreshSelection([field], { [field]: value });
                    setTimeout(() => {
                        // Not the controls of a pane loaded in that second
                        if (!paneMovedOn() && input.value === (State.originalMetadata[field] || '')) {
                            this.hideFieldControls(field);
                        }
                    }, 1000);
                    
                    loadHistoryCallback();
                    
                    if (!paneMovedOn()) {
                        input.focus();
                        if (input.dataset.dynamic !== 'true') {
                            input.dataset.editing = 'false';
                            input.readOnly = true;
                        }
                    }
                } else {
                    showButtonStatus(button, result.error || 'Failed to apply', 'error');
                }
            } catch (err) {
                console.error(`Error applying ${field} to the selected files:`, err);
                if (paneMovedOn()) {
                    this.writeAnsweredLate(this.lateFailure('save', label, this.describeFilesError(err, '')));
                } else {
                    showButtonStatus(button, this.describeFilesError(err, 'Error applying to the files'), 'error');
                }
            }
            
            button.disabled = false;
        },
        
        /**
         * Apply field value to all files in folder
         * @param {string} field - Field name to apply
         * @param {Function} showButtonStatus - Callback to show button status
         * @param {Function} setFormEnabled - Callback to enable/disable form
         */
        async applyFieldToFolder(field, showButtonStatus, setFormEnabled) {
            // A selection has no "Folder" button: its one button writes to the selected files
            if (this.isSelection()) return;
            if (!State.currentFile) return;
            
            const button = document.querySelector(`.apply-folder-btn-new[data-field="${field}"]`);
            
            // Find input by data-field attribute (works for both standard and dynamic fields)
            const input = document.querySelector(`input[data-field="${field}"]`);
            
            if (!input) return;
            
            const value = input.value.trim();
            if (!value && value !== '') return; // Allow empty string to clear field
            
            const folderPath = this.openFileFolder();
            const labelElement = document.querySelector(`label[for="${input.id}"]`);
            const fieldLabel = labelElement ? labelElement.textContent : field;
            
            button.disabled = true;
            setFormEnabled(false);
            showButtonStatus(button, 'Applying to folder...', 'processing');
            
            const openFile = State.currentFile;
            const paneMovedOn = this.paneWatch();
            
            try {
                // Send normalized value (single space becomes empty)
                const normalizedValue = value === ' ' ? '' : value;
                const result = await API.applyFieldToFolder(folderPath, field, normalizedValue);
                
                const outcome = UIUtils.describeFolderResult(result);
                
                if (paneMovedOn()) {
                    this.writeAnsweredLate(outcome.ok ? this.partialFailure('Applied to', result) : this.lateFailure('folder', openFile, result.error), outcome.ok);
                } else if (outcome.ok) {
                    showButtonStatus(button, outcome.message, outcome.type, 3000);
                    State.originalMetadata[field] = value;
                    setTimeout(() => {
                        this.hideFieldControls(field);
                    }, 1000);
                    
                    // The field as this file now holds it
                    this.refreshStoredField(field, normalizedValue);
                    
                    loadHistoryCallback();
                    
                    // Maintain focus on the field
                    if (input) {
                        input.focus();
                        // Check if it's a dynamic field by looking for data-dynamic attribute
                        const isDynamic = input.dataset.dynamic === 'true';
                        if (!isDynamic) {
                            input.dataset.editing = 'false';
                            input.readOnly = true;
                        }
                    }
                    
                    // Some files failed, possibly this one: show what the file now
                    // contains, once the status on the button has been seen
                    if (outcome.partial) {
                        const file = State.currentFile;
                        setTimeout(() => this.reloadCurrentFile(file), 3000);
                    }
                } else {
                    showButtonStatus(button, result.error || 'Failed to apply to folder', 'error');
                }
            } catch (err) {
                console.error(`Error applying ${fieldLabel} to folder:`, err);
                if (paneMovedOn()) {
                    this.writeAnsweredLate(this.lateFailure('folder', openFile, err.message));
                } else {
                    showButtonStatus(button, err.message || 'Error applying to folder', 'error');
                }
            }
            
            button.disabled = false;
            setFormEnabled(true);
        },
        
        /**
         * Reload the metadata of the current file from the server
         * @param {string} [onlyIfFile] - Skip the reload if another file has been opened since
         */
        reloadCurrentFile(onlyIfFile) {
            if (onlyIfFile && State.currentFile !== onlyIfFile) return;
            return this.reloadPane();
        },
        
        /**
         * Read what the pane shows from the server again: the file, or the selection
         * @returns {Promise}
         */
        reloadPane() {
            const Files = window.MetadataRemote.Files && window.MetadataRemote.Files.Manager;
            if (!Files) return Promise.resolve();
            if (this.isSelection()) {
                return Files.loadSelection();
            }
            if (State.currentFile) {
                return Files.loadFile(State.currentFile, State.selectedListItem);
            }
            return Promise.resolve();
        },
        
        /**
         * For a request that writes what the pane shows, taken before it is sent: a
         * test of whether the pane has been loaded anew by the time the answer is
         * there (another file, a selection, the same file again, a load that failed).
         * The answer is then not for what the pane holds. The stored values the page
         * keeps, the boxes and the buttons are that later load's, and acting on the
         * answer put one file's text into the pane of another, from where the next
         * save wrote it into that file. A new name for the file is no new load: the
         * pane still holds what was written.
         * @returns {function(): boolean}
         */
        paneWatch() {
            const loadId = State.loadFileRequestId;
            return () => State.loadFileRequestId !== loadId;
        },
        
        /**
         * The answer to a write came after the pane had been loaded anew (paneWatch).
         * Nothing of the pane is touched: it was read after the write. The write is
         * done all the same, so the history is read again. One that failed is said
         * with the file's name, since the button that would say it is another file's now;
         * so is one that did not reach every file.
         * @param {string|null} [failure] - What to tell the user if the write failed
         *     (lateFailure), wholly or for some of the files (partialFailure)
         * @param {boolean} [written] - Whether anything was written; by default, if there is no failure to tell
         */
        writeAnsweredLate(failure, written = !failure) {
            if (written && loadHistoryCallback) {
                loadHistoryCallback();
            }
            if (failure) {
                UIUtils.showStatus(failure, 'error');
            }
        },
        
        /**
         * The words for a write that failed and was answered late
         * @param {string} kind - 'save', 'delete' or 'folder'; for album art 'artSave', 'artDelete' or 'artFolder'
         * @param {string} target - Path of the file that was open, or the name of what was written to
         * @param {string} [reason] - The server's reason
         * @returns {string}
         */
        lateFailure(kind, target, reason) {
            const name = String(target || '').split('/').pop();
            const text = {
                save: `${name} was not saved`,
                delete: `The field was not deleted from ${name}`,
                folder: `The folder of ${name} was not changed`,
                artSave: `The album art of ${name} was not saved`,
                artDelete: `The album art of ${name} was not deleted`,
                artFolder: `The album art of the folder of ${name} was not changed`
            }[kind];
            return reason ? `${text}: ${reason}` : text;
        },
        
        /**
         * The note beside a field's label that says how many values the field holds.
         * Several values are shown in the one input, joined with "; ", so without the
         * note two values look the same as one value with a semicolon in it.
         * Hidden for a field with fewer than two values; the values are in its tooltip.
         * @param {string} field - Field ID
         * @param {string[]} values - The stored values
         * @returns {string} HTML
         */
        valueCountHtml(field, values) {
            const list = Array.isArray(values) ? values : [];
            const several = list.length > 1;
            return `<span class="value-count" data-count-for="${escapeHtml(field)}"` +
                   ` title="${several ? escapeHtml(list.join('\n')) : ''}"` +
                   ` aria-label="${several ? escapeHtml(`${list.length} values: ${list.join(', ')}`) : ''}"` +
                   `${several ? '' : ' hidden'}>${several ? `${list.length} values` : ''}</span>`;
        },
        
        /**
         * Update the note of a field that is already on the page
         * @param {string} field - Field ID
         * @param {string[]} values - The stored values
         */
        setValueCount(field, values) {
            const list = Array.isArray(values) ? values : [];
            const several = list.length > 1;
            // Compared as text: a field ID is not always valid selector text
            document.querySelectorAll('.value-count').forEach(note => {
                if (note.getAttribute('data-count-for') !== field) return;
                note.textContent = several ? `${list.length} values` : '';
                note.title = several ? list.join('\n') : '';
                note.setAttribute('aria-label', several ? `${list.length} values: ${list.join(', ')}` : '');
                note.hidden = !several;
            });
        },
        
        /**
         * Show what the file holds after a save. What is stored can differ from what
         * was typed ("a;b ;" is stored as the values "a" and "b", shown as "a; b").
         * @param {Object} fields - {fieldId: {value: joined text, values: string[]}}
         * @param {Object} [sent] - {fieldId: text that was sent}; a field the user has
         *                          typed in since is left as it is
         */
        showStoredFields(fields, sent) {
            Object.entries(fields || {}).forEach(([field, stored]) => {
                if (!stored || typeof stored.value !== 'string') return;
                const element = Array.from(document.querySelectorAll('[data-field]'))
                    .find(el => el.dataset.field === field && (el.tagName === 'INPUT' || el.classList.contains('oversized-field-button')));
                
                if (element && element.tagName === 'INPUT') {
                    const typed = element.value.trim();
                    if (sent && sent[field] !== undefined && typed !== String(sent[field]).trim()) {
                        return;
                    }
                    element.value = stored.value;
                } else if (element) {
                    element.setAttribute('data-value', stored.value);
                }
                
                State.originalMetadata[field] = stored.value;
                if (dynamicFields.has(field)) {
                    const fieldInfo = dynamicFields.get(field);
                    fieldInfo.value = stored.value;
                    fieldInfo.values = stored.values;
                }
                this.setValueCount(field, stored.values);
            });
        },
        
        /**
         * Read one field of the current file from the server and show what it holds.
         * For saves that do not answer with the stored values (apply to folder).
         * @param {string} field - Field ID
         * @param {string} [sent] - The text that was sent
         */
        async refreshStoredField(field, sent) {
            if (this.isSelection()) {
                return this.refreshSelection([field], sent === undefined ? undefined : { [field]: sent });
            }
            const file = State.currentFile;
            if (!file) return;
            // The answer is older than what the pane holds, and is dropped, if the pane
            // was loaded anew meanwhile or the field was saved again: every save puts
            // what it wrote into State.originalMetadata when it is answered
            const paneMovedOn = this.paneWatch();
            const known = State.originalMetadata[field];
            try {
                const data = await API.getMetadata(file);
                if (State.currentFile !== file || paneMovedOn() || State.originalMetadata[field] !== known) return;
                let stored = null;
                if (this.isStandardField(field)) {
                    const key = field.toLowerCase();
                    stored = { value: data[key] || '', values: (data.values && data.values[key]) || [] };
                } else if (data.all_fields && data.all_fields[field]) {
                    stored = { value: data.all_fields[field].value || '', values: data.all_fields[field].values || [] };
                }
                if (stored) {
                    this.showStoredFields({ [field]: stored }, sent === undefined ? undefined : { [field]: sent });
                }
            } catch (err) {
                console.error(`Error reading ${field} after saving:`, err);
            }
        },
        
        /**
         * Check if a field is one of the 9 standard fields
         * @param {string} fieldId - Field ID to check
         * @returns {boolean} True if standard field
         */
        isStandardField(fieldId) {
            return standardFields.includes(fieldId.toLowerCase());
        },
        
        /**
         * Render all metadata fields (standard and dynamic)
         * @param {Object} metadata - Metadata object with all_fields property
         */
        renderStandardFields(metadata) {
            // Check if this is an M4B file for narrator label
            const shownFiles = this.isSelection()
                ? ((State.multiSummary && State.multiSummary.paths) || [])
                : (State.currentFile ? [State.currentFile] : []);
            const isM4B = shownFiles.length > 0 && shownFiles.every(path => path.toLowerCase().endsWith('.m4b'));
            
            const container = document.getElementById('standard-fields-container');
            if (!container) {
                return;
            }
            
            // Clear existing standard fields
            container.innerHTML = '';
            
            // Get existing standard fields from the metadata
            const existingFields = metadata.existing_standard_fields || {};
            
            // Check standard_fields property
            const standardFields = metadata.standard_fields || {};
            
            // The stored values of each standard field, as lists
            const storedValues = standardFields.values || {};
            
            // Group fields for special rendering
            const numberFields = [];
            const regularFields = [];
            
            // Render fields in the defined order, but only if they exist
            Object.entries(standardFieldsInfo).forEach(([field, info]) => {
                // Override display names for M4B files
                if (isM4B) {
                    if (field === 'albumartist') {
                        info = { ...info, display: 'Author (Album Artist)' };
                    } else if (field === 'artist') {
                        info = { ...info, display: 'Author (Artist)' };
                    } else if (field === 'composer') {
                        info = { ...info, display: 'Narrator (Composer)' };
                    } else if (field === 'album') {
                        info = { ...info, display: 'Book Title (Album)' };
                    }
                }
                
                // Check if field exists (either has a value or is in existing_standard_fields)
                const hasValue = existingFields.hasOwnProperty(field) || 
                               (standardFields[field] !== undefined && standardFields[field] !== '');
                
                if (hasValue || this.shouldAlwaysShowField(field)) {
                    const fieldValue = standardFields[field] || existingFields[field] || '';
                    
                    const values = storedValues[field] || [];
                    
                    if (info.group === 'numbers') {
                        numberFields.push({ field, info, value: fieldValue, values });
                    } else {
                        regularFields.push({ field, info, value: fieldValue, values });
                    }
                }
            });
            
            // Render regular fields
            regularFields.forEach(({ field, info, value, values }) => {
                this.renderStandardField(container, field, info, value, values);
            });
            
            // Render grouped number fields if any exist
            if (numberFields.length > 0) {
                this.renderGroupedFields(container, numberFields);
            }
        },
        
        shouldAlwaysShowField(field) {
            // Optionally always show certain fields even if empty
            // Only show fields that actually exist
            return false;
        },
        
        renderStandardField(container, field, info, value, values) {
            const isOversized = value && value.length >= 100;
            
            // Create the field element (input or button based on size)
            let fieldElement;
            if (isOversized) {
                fieldElement = `<button type="button" id="${field}" class="oversized-field-button" 
                                       data-field="${field}" data-value="${escapeHtml(value || '')}">Click to view/edit</button>`;
            } else {
                fieldElement = `<input type="text" id="${field}" placeholder="${info.placeholder}" 
                                      data-field="${field}" value="${escapeHtml(value || '')}" readonly data-editing="false">`;
            }
            
            const fieldHtml = `
                <div class="form-group-with-button standard-field">
                    <div class="form-group-wrapper">
                        <div class="label-with-delete">
                            <label for="${field}">${info.display}</label>
                            ${this.valueCountHtml(field, values)}
                            <button type="button" class="delete-field-btn" 
                                    onclick="window.MetadataRemote.Metadata.Editor.deleteField('${field.replace(/'/g, "\\'").replace(/"/g, "&quot;")}')" 
                                    title="Delete ${escapeHtml(field)} metadata">
                                <span>⊖</span>
                            </button>
                        </div>
                        <div class="input-wrapper">
                            ${fieldElement}
                            <div class="inference-loading" id="${field}-loading">
                                <div class="inference-spinner"></div>
                            </div>
                            <div class="inference-suggestions" id="${field}-suggestions"></div>
                        </div>
                    </div>
                    <div class="apply-field-controls" data-field="${field}">
                        <span class="apply-field-label">Apply to</span>
                        <button type="button" class="apply-field-btn apply-file-btn btn-status" 
                                data-field="${field}" onclick="saveFieldToFile('${field.replace(/'/g, "\\'")}')">
                            <span class="btn-status-content">File</span>
                            <span class="btn-status-message"></span>
                        </button>
                        <button type="button" class="apply-field-btn apply-folder-btn-new btn-status" 
                                data-field="${field}" onclick="window.MetadataRemote.Metadata.Editor.showFolderConfirmation('${field.replace(/'/g, "\\'")}');">
                            <span class="btn-status-content">Folder</span>
                            <span class="btn-status-message"></span>
                        </button>
                        <div class="folder-confirmation" data-field="${field}" style="display: none;">
                            <span class="confirm-text">Apply to folder?</span>
                            <button type="button" class="confirm-yes" 
                                    onclick="window.MetadataRemote.Metadata.Editor.confirmFolderApply('${field.replace(/'/g, "\\'")}');">Yes</button>
                            <button type="button" class="confirm-no" 
                                    onclick="window.MetadataRemote.Metadata.Editor.cancelFolderApply('${field.replace(/'/g, "\\'")}');">No</button>
                        </div>
                    </div>
                </div>
            `;
            
            container.insertAdjacentHTML('beforeend', fieldHtml);
            
            // Handle based on element type
            const element = document.getElementById(field);
            if (element) {
                if (isOversized) {
                    // Button - only needs click handler
                    element.addEventListener('click', (e) => {
                        e.preventDefault();
                        if (window.MetadataRemote.Metadata.FieldEditModal) {
                            // The button's data-value is kept current by the modal;
                            // the value captured at render time goes stale after a save
                            const fieldInfo = {
                                field_name: field,
                                display_name: info.display,
                                value: element.dataset.value,
                                is_editable: true
                            };
                            window.MetadataRemote.Metadata.FieldEditModal.open(field, fieldInfo, element);
                        }
                    });
                } else {
                    // Input - needs event listeners and monitors
                    this.attachFieldEventListeners(element, field);
                    // Also attach inference handlers
                    if (window.MetadataRemote.Metadata.Inference) {
                        window.MetadataRemote.Metadata.Inference.attachInferenceHandlers(field);
                    }
                    // Monitor fields for transitions
                    if (!TransitionController && window.MetadataRemote.Metadata.TransitionController) {
                        TransitionController = window.MetadataRemote.Metadata.TransitionController;
                    }
                    if (TransitionController) {
                        TransitionController.monitorField(element);
                    }
                }
            }
        },
        
        renderGroupedFields(container, fields) {
            // Create the three-column layout for track, disc, date
            const groupHtml = `<div class="form-group-three-column">`;
            
            let groupContent = groupHtml;
            fields.forEach(({ field, info, value, values }) => {
                groupContent += `
                    <div class="form-group-wrapper">
                        <div class="label-with-delete">
                            <label for="${field}">${info.display}</label>
                            ${this.valueCountHtml(field, values)}
                            <button type="button" class="delete-field-btn" 
                                    onclick="window.MetadataRemote.Metadata.Editor.deleteField('${field}')" 
                                    title="Delete ${field} metadata">
                                <span>⊖</span>
                            </button>
                        </div>
                        <div class="input-wrapper">
                            <input type="text" id="${field}" placeholder="${info.placeholder}" 
                                   data-field="${field}" value="${escapeHtml(value || '')}" readonly data-editing="false">
                            <div class="inference-loading" id="${field}-loading">
                                <div class="inference-spinner"></div>
                            </div>
                            <div class="inference-suggestions" id="${field}-suggestions"></div>
                        </div>
                    </div>
                `;
            });
            groupContent += `</div>`;
            
            container.insertAdjacentHTML('beforeend', groupContent);
            
            // Attach event listeners for grouped fields
            fields.forEach(({ field }) => {
                const input = document.getElementById(field);
                if (input) {
                    this.attachFieldEventListeners(input, field);
                    // Also attach inference handlers
                    if (window.MetadataRemote.Metadata.Inference) {
                        window.MetadataRemote.Metadata.Inference.attachInferenceHandlers(field);
                    }
                }
            });
            
            // Update the grouped apply controls
            this.updateGroupedApplyControls(fields);
        },
        
        updateGroupedApplyControls(fields) {
            const groupedControls = document.getElementById('grouped-apply-controls');
            const itemsContainer = document.getElementById('grouped-apply-items');
            
            if (!groupedControls || !itemsContainer) return;
            
            // Clear existing items
            itemsContainer.innerHTML = '';
            
            // Add controls for each field
            fields.forEach(({ field, info }) => {
                const itemHtml = `
                    <div class="grouped-apply-item" data-field="${field}" style="display: none;">
                        <span class="field-change-indicator">${info.display}</span>
                        <div class="apply-field-controls" data-field="${field}">
                            <button type="button" class="apply-field-btn apply-file-btn btn-status" 
                                    data-field="${field}" onclick="saveFieldToFile('${field}')">
                                <span class="btn-status-content">File</span>
                                <span class="btn-status-message"></span>
                            </button>
                            <button type="button" class="apply-field-btn apply-folder-btn-new btn-status" 
                                    data-field="${field}" onclick="applyFieldToFolder('${field}')">
                                <span class="btn-status-content">Folder</span>
                                <span class="btn-status-message"></span>
                            </button>
                        </div>
                    </div>
                `;
                itemsContainer.insertAdjacentHTML('beforeend', itemHtml);
            });
        },
        
        renderMetadataFields(metadata) {
            // Clean up TransitionController monitoring before rendering new fields
            if (window.MetadataRemote.Metadata.TransitionController) {
                window.MetadataRemote.Metadata.TransitionController.stopAllMonitoring();
            }
            
            // First render standard fields that exist
            this.renderStandardFields(metadata);
            
            const dynamicFieldsContainer = document.getElementById('dynamic-fields-container');
            
            // Clear existing dynamic fields
            if (dynamicFieldsContainer) {
                dynamicFieldsContainer.innerHTML = '';
            }
            
            // Clear dynamic fields tracking
            dynamicFields.clear();
            
            // Render all discovered fields
            if (metadata.all_fields) {
                Object.entries(metadata.all_fields).forEach(([fieldId, fieldInfo]) => {
                    // Validate field ID before rendering (defensive check)
                    if (!fieldId || fieldId.length > 50) {
                        return;
                    }
                    
                    // Skip if null bytes present (indicates corruption)
                    if (fieldId.includes('\x00')) {
                        return;
                    }
                    
                    // Skip standard fields (they're already rendered)
                    if (!this.isStandardField(fieldId)) {
                        this.renderDynamicField(fieldId, fieldInfo, dynamicFieldsContainer);
                        dynamicFields.set(fieldId, fieldInfo);
                    }
                });
            }
            
            // New field creator is handled in the template
            
            // Show extended fields toggle if there are any extended fields
            const hasExtendedFields = dynamicFields.size > 0;
            const extendedToggle = document.querySelector('.extended-fields-toggle');
            if (extendedToggle) {
                extendedToggle.style.display = hasExtendedFields ? 'flex' : 'none';
            }
            
            // Update keyboard navigation
            this.updateNavigableElements();
            
            // One file or a selection: the buttons say which, and the fields of a
            // selection that differ between its files are marked
            this.applyTargetLabels();
            this.markMixedFields();
        },
        
        /**
         * Render a single dynamic field
         * @param {string} fieldId - Field ID
         * @param {Object} fieldInfo - Field information
         * @param {HTMLElement} container - Container element
         */
        renderDynamicField(fieldId, fieldInfo, container) {
            // Create a unique safe ID for use in HTML id attributes
            const safeId = 'field_' + Math.random().toString(36).substr(2, 9);
            
            // Determine if this field should be rendered as oversized
            const isOversized = fieldInfo.value && fieldInfo.value.length >= 100;
            
            // Create the field element (input or button based on size)
            let fieldElement;
            if (isOversized) {
                fieldElement = `<button type="button" id="dynamic-${safeId}" class="oversized-field-button" 
                                       data-field="${escapeHtml(fieldId)}" data-value="${escapeHtml(fieldInfo.value || '')}">Click to view/edit</button>`;
            } else {
                fieldElement = `<input type="text" 
                                     id="dynamic-${safeId}" 
                                     placeholder="${fieldInfo.is_editable ? escapeHtml(`Enter ${fieldInfo.display_name}`) : ''}"
                                     data-field="${escapeHtml(fieldId)}"
                                     data-dynamic="true"
                                     data-editing="false"
                                     value="${escapeHtml(fieldInfo.value || '')}"
                                     ${!fieldInfo.is_editable ? 'readonly' : ''}
                                     ${!fieldInfo.is_editable && this.isSelection() ? 'data-locked="true"' : ''}
                                     ${fieldInfo.field_type === 'binary' ? 'disabled' : ''}>`;
            }
            
            const fieldHtml = `
                <div class="form-group-with-button dynamic-field" data-field-id="${escapeHtml(fieldId)}" data-safe-id="${safeId}">
                    <div class="form-group-wrapper">
                        <div class="label-with-delete">
                            <label for="dynamic-${safeId}">${escapeHtml(fieldInfo.display_name)}</label>
                            ${this.valueCountHtml(fieldId, fieldInfo.values)}
                            <button type="button" class="delete-field-btn" 
                                    data-field-id="${escapeHtml(fieldId)}"
                                    onclick="window.MetadataRemote.Metadata.Editor.deleteField(this.getAttribute('data-field-id'))" 
                                    title="Delete this metadata field">
                                <span>⊖</span>
                            </button>
                        </div>
                        <div class="input-wrapper">
                            ${fieldElement}
                            <div class="inference-loading" id="dynamic-${safeId}-loading">
                                <div class="inference-spinner"></div>
                            </div>
                            <div class="inference-suggestions" id="dynamic-${safeId}-suggestions"></div>
                        </div>
                        ${this.isSelection() && fieldInfo.native && !fieldInfo.is_editable ? `
                            <div class="field-note">Cannot be edited here: this field exists only in ${escapeHtml(tagFamilyNames[fieldInfo.family] || 'one kind of')} tags, and the selection holds other formats too.</div>
                        ` : ''}
                    </div>
                    ${fieldInfo.is_editable ? `
                        <div class="apply-field-controls" data-field="${escapeHtml(fieldId)}">
                            <span class="apply-field-label">Apply to</span>
                            <button type="button" class="apply-field-btn apply-file-btn btn-status" 
                                    data-field="${escapeHtml(fieldId)}" 
                                    onclick="saveFieldToFile(this.getAttribute('data-field'))">
                                <span class="btn-status-content">File</span>
                                <span class="btn-status-message"></span>
                            </button>
                            <button type="button" class="apply-field-btn apply-folder-btn-new btn-status" 
                                    data-field="${escapeHtml(fieldId)}" 
                                    onclick="window.MetadataRemote.Metadata.Editor.showFolderConfirmation(this.getAttribute('data-field'));">
                                <span class="btn-status-content">Folder</span>
                                <span class="btn-status-message"></span>
                            </button>
                            <div class="folder-confirmation" data-field="${escapeHtml(fieldId)}" style="display: none;">
                                <span class="confirm-text">Apply to folder?</span>
                                <button type="button" class="confirm-yes" 
                                        onclick="window.MetadataRemote.Metadata.Editor.confirmFolderApply(this.parentElement.getAttribute('data-field'));">Yes</button>
                                <button type="button" class="confirm-no" 
                                        onclick="window.MetadataRemote.Metadata.Editor.cancelFolderApply(this.parentElement.getAttribute('data-field'));">No</button>
                            </div>
                        </div>
                    ` : ''}
                </div>
            `;
            
            container.insertAdjacentHTML('beforeend', fieldHtml);
            
            // Handle based on element type
            const element = document.getElementById(`dynamic-${safeId}`);
            if (element) {
                if (isOversized) {
                    // Button - only needs click handler
                    element.addEventListener('click', (e) => {
                        e.preventDefault();
                        if (window.MetadataRemote.Metadata.FieldEditModal) {
                            window.MetadataRemote.Metadata.FieldEditModal.open(fieldId, fieldInfo, element);
                        }
                    });
                } else {
                    // Input - handle based on field type
                    if (fieldInfo.field_type === 'binary') {
                        element.value = 'Unsupported Content type';
                        element.style.color = '#999';
                        element.style.fontStyle = 'italic';
                    } else if (fieldInfo.is_editable) {
                        // Attach event listeners for editable fields
                        this.attachFieldEventListeners(element, fieldId);
                        // Monitor for transitions
                        if (!TransitionController && window.MetadataRemote.Metadata.TransitionController) {
                            TransitionController = window.MetadataRemote.Metadata.TransitionController;
                        }
                        if (TransitionController) {
                            TransitionController.monitorField(element);
                        }
                    }
                }
            }
        },
        
        // renderNewFieldCreator handled in template
        
        /**
         * Attach event listeners to a dynamic field
         * @param {HTMLElement} input - Input element
         * @param {string} fieldId - Field ID
         */
        attachFieldEventListeners(input, fieldId) {
            const groupedFields = ['track', 'disc', 'date'];
            
            const updateControlsVisibility = () => {
                const originalValue = State.originalMetadata[fieldId] || '';
                const hasChanged = input.value !== originalValue;
                
                if (groupedFields.includes(fieldId)) {
                    // Handle grouped fields (track, disc, date)
                    const groupedControls = document.getElementById('grouped-apply-controls');
                    const fieldItem = document.querySelector(`.grouped-apply-item[data-field="${fieldId}"]`);
                    
                    if (fieldItem) {
                        if (hasChanged) {
                            fieldItem.classList.add('visible');
                            fieldItem.style.display = 'flex';
                        } else {
                            fieldItem.classList.remove('visible');
                            fieldItem.style.display = 'none';
                        }
                    }
                    
                    // Show/hide the entire grouped controls container
                    if (groupedControls) {
                        const anyGroupedFieldChanged = groupedFields.some(f => {
                            const inp = document.getElementById(f);
                            return inp && inp.value !== (State.originalMetadata[f] || '');
                        });
                        
                        if (anyGroupedFieldChanged) {
                            groupedControls.style.display = 'block';
                            groupedControls.classList.add('visible');
                        } else {
                            groupedControls.style.display = 'none';
                            groupedControls.classList.remove('visible');
                        }
                    }
                } else {
                    // Handle regular fields
                    const controls = document.querySelector(`.apply-field-controls[data-field="${fieldId}"]`);
                    if (controls) {
                        if (hasChanged) {
                            controls.classList.add('visible');
                        } else {
                            controls.classList.remove('visible');
                        }
                    }
                }
            };
            
            input.addEventListener('input', updateControlsVisibility);
            input.addEventListener('focus', updateControlsVisibility);
            
            // Add transition monitoring for all editable text fields
            if (!input.disabled && input.type === 'text') {
                if (!TransitionController && window.MetadataRemote.Metadata.TransitionController) {
                    TransitionController = window.MetadataRemote.Metadata.TransitionController;
                }
                if (TransitionController) {
                    TransitionController.monitorField(input);
                }
            }
        },
        
        /**
         * Update navigable elements for keyboard navigation
         */
        updateNavigableElements() {
            // Update the keyboard navigation system with new dynamic fields
            const dynamicFieldIds = Array.from(dynamicFields.keys()).map(id => `dynamic-${id}`);
            if (window.MetadataRemote.Navigation && window.MetadataRemote.Navigation.Keyboard) {
                window.MetadataRemote.Navigation.Keyboard.updateDynamicFields(dynamicFieldIds);
            }
        },
        
        /**
         * Toggle the new field form
         */
        toggleNewFieldForm() {
            const form = document.getElementById('new-field-form');
            const header = document.querySelector('.new-field-header');
            const icon = document.querySelector('.new-field-header .expand-icon');
            
            if (form.style.display === 'none') {
                form.style.display = 'block';
                icon.textContent = '▼';
                header.setAttribute('aria-expanded', 'true');
                header.classList.add('expanded');
                document.getElementById('new-field-name').focus();
            } else {
                form.style.display = 'none';
                icon.textContent = '▶';
                header.setAttribute('aria-expanded', 'false');
                header.classList.remove('expanded');
                header.focus();
            }
        },
        
        /**
         * Toggle extended fields visibility
         */
        toggleExtendedFields() {
            const wrapper = document.getElementById('extended-fields-wrapper');
            const toggle = document.querySelector('.extended-fields-toggle');
            const icon = toggle.querySelector('.expand-icon');
            
            if (wrapper.style.display === 'none') {
                wrapper.style.display = 'block';
                toggle.classList.add('expanded');
                toggle.setAttribute('aria-expanded', 'true');
                icon.textContent = '▼';
            } else {
                wrapper.style.display = 'none';
                toggle.classList.remove('expanded');
                toggle.setAttribute('aria-expanded', 'false');
                icon.textContent = '▶';
            }
        },
        
        /**
         * Validate custom field name with format awareness
         * @param {string} fieldName - The field name to validate
         * @returns {Object} Validation result with valid, error, warning, and suggestion
         */
        validateCustomFieldName(fieldName) {
            // Get current file format from State
            const currentFormat = State.metadata?.format || 'unknown';
            
            // Basic validation
            if (!fieldName) {
                return { valid: false, error: 'Field name is required' };
            }
            
            // Check for forbidden characters based on format
            if (fieldName.includes('=') || fieldName.includes('~')) {
                return { valid: false, error: 'Field names cannot contain = or ~ characters' };
            }
            
            // Check if field name has spaces
            const hasSpaces = fieldName.includes(' ');
            
            if (hasSpaces) {
                // Formats that handle spaces well (based on the report)
                const spaceFriendlyFormats = ['flac', 'ogg'];  // 'ogg' covers both Vorbis and Opus
                const isSpaceFriendly = spaceFriendlyFormats.includes(currentFormat);
                
                // Create underscore version as suggestion
                const suggestion = fieldName.replace(/\s+/g, '_');
                
                if (isSpaceFriendly) {
                    // FLAC/OGG handle spaces well, but still warn about compatibility
                    return {
                        valid: true,
                        warning: `Field names with spaces may have limited compatibility with some players. Consider using "${suggestion}" for better compatibility.`,
                        suggestion: suggestion
                    };
                } else {
                    // Other formats have more issues with spaces
                    return {
                        valid: true,
                        warning: currentFormat === 'mixed'
                            ? `Field names with spaces have compatibility issues in some formats. Strongly recommend using "${suggestion}" instead.`
                            : `Field names with spaces have compatibility issues in ${currentFormat.toUpperCase()} format. Strongly recommend using "${suggestion}" instead.`,
                        suggestion: suggestion
                    };
                }
            }
            
            // Validate alphanumeric + underscore + spaces
            if (!/^[A-Za-z0-9_ ]+$/.test(fieldName)) {
                return { 
                    valid: false, 
                    error: 'Field names must contain only letters, numbers, underscores, or spaces' 
                };
            }
            
            // All good
            return { valid: true };
        },
        
        /**
         * Create a new metadata field
         * @param {boolean} applyToFolder - Whether to apply to entire folder
         */
        async createNewField(applyToFolder) {
            const fieldNameInput = document.getElementById('new-field-name').value.trim();
            const fieldValue = document.getElementById('new-field-value').value.trim();
            
            if (!fieldNameInput) {
                UIUtils.showStatus('Field name is required', 'error');
                return;
            }
            
            // Validate field name length
            if (fieldNameInput.length > 50) {
                UIUtils.showStatus('Field name must be 50 characters or less', 'error');
                return;
            }
            
            // Check for null bytes
            if (fieldNameInput.includes('\x00')) {
                UIUtils.showStatus('Field name contains invalid characters', 'error');
                return;
            }
            
            // Check if this is a standard field by normalizing the input
            const normalizedInput = fieldNameInput.toLowerCase();
            const standardFieldId = fieldNameNormalizations[normalizedInput];
            
            let fieldName;
            if (standardFieldId) {
                // This is a standard field - use the normalized ID
                fieldName = standardFieldId;
            } else {
                // This is a custom field - validate the name with format awareness
                const validation = this.validateCustomFieldName(fieldNameInput);
                
                if (!validation.valid) {
                    UIUtils.showStatus(validation.error, 'error');
                    return;
                }
                
                // Show warning if field has spaces but allow creation
                if (validation.warning) {
                    // Show warning but don't block
                    UIUtils.showStatus(validation.warning, 'warning');
                    
                    // If user wants the compatible version, suggest it
                    if (validation.suggestion && validation.suggestion !== fieldNameInput) {
                    }
                }
                
                fieldName = fieldNameInput;
            }
            
            // Check if field already exists
            if (standardFieldId) {
                // For standard fields, check if they're actually present in the current file
                const fieldElement = document.getElementById(fieldName);
                if (fieldElement && fieldElement.closest('.form-group-with-button')?.style.display !== 'none') {
                    UIUtils.showStatus('Field already exists', 'error');
                    return;
                }
            } else {
                // Extended fields are listed under the name the file stores: any letter case,
                // 'TXXX:NAME' in ID3 formats, '----:com.apple.iTunes:NAME' in MP4, 'WM/NAME' in WMA
                const exists = Array.from(dynamicFields.keys()).some(key => this.isListedAs(key, fieldName));
                if (exists) {
                    UIUtils.showStatus('Field already exists', 'error');
                    return;
                }
            }
            
            // With a selection shown, the one button writes to the selected files
            const selection = this.isSelection();
            const targets = this.targetFiles();
            if (!targets.length) return;
            
            try {
                const data = {};
                data[fieldName] = fieldValue;
                
                if (applyToFolder || selection) {
                    const result = selection
                        ? await API.applyFieldToFiles(targets, fieldName, fieldValue)
                        : await API.applyFieldToFolder(this.openFileFolder(), fieldName, fieldValue);
                    const outcome = UIUtils.describeFolderResult(result, 'Created field in');
                    
                    if (outcome.ok) {
                        UIUtils.showStatus(outcome.message, outcome.type);
                        if (selection) this.noteSelectionOutcome('Created the field in', result);
                        
                        // For folder creation, we still need to reload to show the field in current file
                        // This is acceptable as it's less frequent than deletion
                        this.cancelNewField();
                        
                        // Refresh history to show new field creation
                        if (loadHistoryCallback) {
                            loadHistoryCallback();
                        }
                        
                        // Read the file or the selection again to show the new field
                        this.reloadPane();
                    } else {
                        UIUtils.showStatus(result.error || 'Failed to create field', 'error');
                    }
                } else {
                    const result = await API.createField(State.currentFile, fieldName, fieldValue);
                    
                    if (result.status === 'success') {
                        UIUtils.showStatus('Field created successfully', 'success');
                        
                        // Add the field to current metadata
                        State.originalMetadata[fieldName] = fieldValue;
                        
                        // For standard fields that were hidden, show them
                        if (standardFieldId) {
                            const fieldElement = document.getElementById(standardFieldId);
                            if (fieldElement) {
                                const fieldContainer = fieldElement.closest('.form-group-with-button');
                                if (fieldContainer && fieldContainer.style.display === 'none') {
                                    fieldContainer.style.display = '';
                                    fieldElement.disabled = false;
                                    fieldElement.value = fieldValue;
                                }
                            } else {
                                // Standard field doesn't exist in DOM yet, need to refresh metadata
                                // Clear and close the creation form first
                                this.cancelNewField();
                                
                                if (window.MetadataRemote.Files && window.MetadataRemote.Files.Manager) {
                                    await window.MetadataRemote.Files.Manager.loadFile(State.currentFile, State.selectedListItem);
                                }
                                
                                // Refresh history
                                if (loadHistoryCallback) {
                                    loadHistoryCallback();
                                }
                                
                                return;
                            }
                        } else {
                            // Not a name this page maps to a standard field. The server may still
                            // have stored it as one (e.g. 'tracknum' as the track number), or under
                            // another spelling, so show what the file now holds instead of guessing.
                            this.cancelNewField();
                            
                            if (window.MetadataRemote.Files && window.MetadataRemote.Files.Manager) {
                                await window.MetadataRemote.Files.Manager.loadFile(State.currentFile, State.selectedListItem);
                            }
                            UIUtils.showStatus('Field created successfully', 'success');
                            
                            // Refresh history
                            if (loadHistoryCallback) {
                                loadHistoryCallback();
                            }
                            
                            // Focus the new field where it is shown under the name it was given
                            const created = Array.from(document.querySelectorAll('#dynamic-fields-container [data-field]'))
                                .find(el => el.tagName === 'INPUT' && this.isListedAs(el.dataset.field, fieldName));
                            if (created) {
                                // Open the extended fields section if it is closed, so the field can be seen
                                const wrapper = document.getElementById('extended-fields-wrapper');
                                if (wrapper && wrapper.style.display === 'none') {
                                    this.toggleExtendedFields();
                                }
                                created.focus();
                                created.dataset.editing = 'true';
                                created.readOnly = false;
                            }
                            
                            return;
                        }
                        
                        // Update navigable elements
                        this.updateNavigableElements();
                        
                        // Clear and close the creation form
                        this.cancelNewField();
                        
                        // Focus the new field
                        let newFieldElement = null;
                        if (standardFieldId) {
                            newFieldElement = document.getElementById(standardFieldId);
                        } else {
                            newFieldElement = document.querySelector(`[data-field="${fieldName}"]`);
                        }
                        
                        if (newFieldElement) {
                            newFieldElement.focus();
                            if (newFieldElement.tagName === 'INPUT') {
                                newFieldElement.dataset.editing = 'true';
                                newFieldElement.readOnly = false;
                            }
                        }
                        
                        // Refresh history
                        if (loadHistoryCallback) {
                            loadHistoryCallback();
                        }
                    } else {
                        UIUtils.showStatus(result.error || 'Failed to create field', 'error');
                    }
                }
            } catch (err) {
                console.error('Error creating field:', err);
                // Extract the actual error message if available
                const errorMessage = selection ? this.describeFilesError(err, 'Error creating field') : (err.message || 'Error creating field');
                UIUtils.showStatus(errorMessage, 'error');
            }
        },
        
        /**
         * Whether an extended field listed under `listedKey` is the custom field `name`.
         * Files list a custom field under the name they store: any letter case, and with
         * a format prefix ('TXXX:NAME', '----:com.apple.iTunes:NAME', 'WM/NAME').
         * @param {string} listedKey - Key of a listed extended field
         * @param {string} name - Field name as typed
         * @returns {boolean}
         */
        isListedAs(listedKey, name) {
            const shown = String(listedKey || '').toLowerCase();
            const wanted = String(name || '').toLowerCase();
            if (!wanted) return false;
            return shown === wanted || shown.endsWith(':' + wanted) || shown.endsWith('/' + wanted);
        },
        
        /**
         * Cancel new field creation
         */
        cancelNewField() {
            document.getElementById('new-field-name').value = '';
            document.getElementById('new-field-value').value = '';
            this.toggleNewFieldForm();
        },
        
        /**
         * Delete a metadata field
         * @param {string} fieldId - Field ID to delete
         */
        async deleteField(fieldId) {
            // Try to find the field element - check for dynamic fields first
            let fieldElement = document.querySelector(`.dynamic-field[data-field-id="${fieldId}"]`);
            
            // If not found, look for standard fields by checking for the delete button with the field ID
            if (!fieldElement) {
                // Find the delete button that calls deleteField with this fieldId
                const deleteBtn = document.querySelector(`button[onclick*="deleteField('${fieldId}')"]`);
                if (deleteBtn) {
                    // Navigate up to find the parent field container
                    fieldElement = deleteBtn.closest('.form-group-with-button, .form-group-wrapper');
                }
            }
            
            if (!fieldElement) {
                return;
            }
            
            const deleteBtn = fieldElement.querySelector('.delete-field-btn');
            if (!deleteBtn) {
                return;
            }
            
            // Show inline confirmation with file/folder options directly
            this.confirmDelete(fieldId);
            
            setTimeout(() => {
                const confirmUI = document.querySelector('.delete-confirmation');
                if (confirmUI) {
                    this.setupConfirmationNavigation(confirmUI, fieldId);
                }
            }, 0);
            
        },
        
        /**
         * Trigger field deletion from keyboard shortcut
         * @param {string} fieldId - Field ID to delete
         */
        triggerFieldDeletion(fieldId) {
            // Exit edit mode if active
            // Try to find input by id first, then by data-field attribute
            let input = document.getElementById(fieldId);
            if (!input) {
                input = document.querySelector(`input[data-field="${fieldId}"]`);
            }
            
            if (input && input.dataset.editing === 'true') {
                input.dataset.editing = 'false';
                input.readOnly = true;
                // Also transition state machine back to normal if needed
                if (window.MetadataRemote.Navigation.StateMachine) {
                    window.MetadataRemote.Navigation.StateMachine.transition('normal');
                }
            }
            
            // Hide any active inference suggestions for this field
            if (hideInferenceSuggestionsCallback && input) {
                hideInferenceSuggestionsCallback(input.id);
            }
            
            // Show confirmation with focus management
            this.confirmDelete(fieldId);
            
            // Set up confirmation navigation after a brief delay to ensure DOM is ready
            setTimeout(() => {
                const confirmUI = document.querySelector('.delete-confirmation');
                if (confirmUI) {
                    this.setupConfirmationNavigation(confirmUI, fieldId);
                }
            }, 0);
        },
        
        /**
         * Set up keyboard navigation for delete confirmation UI
         * @param {Element} confirmUI - Confirmation UI element
         * @param {string} fieldId - Field being deleted
         */
        setupConfirmationNavigation(confirmUI, fieldId) {
            const handleNav = (e) => {
                const target = e.target;
                const isFileBtn = target.classList.contains('inline-choice-file');
                const isFolderBtn = target.classList.contains('inline-choice-folder');
                
                if (!isFileBtn && !isFolderBtn) return;
                
                switch(e.key) {
                    case 'ArrowLeft':
                        if (isFolderBtn) {
                            e.preventDefault();
                            const fileBtn = confirmUI.querySelector('.inline-choice-file');
                            if (fileBtn) fileBtn.focus();
                        }
                        break;
                        
                    case 'ArrowRight':
                        if (isFileBtn) {
                            e.preventDefault();
                            const folderBtn = confirmUI.querySelector('.inline-choice-folder');
                            if (folderBtn) folderBtn.focus();
                        }
                        break;
                        
                    case 'ArrowDown':
                    case 'Escape':
                        e.preventDefault();
                        this.cancelDelete(fieldId);
                        // Try to find field by id first, then by data-field attribute
                        let field = document.getElementById(fieldId);
                        if (!field) {
                            field = document.querySelector(`input[data-field="${fieldId}"]`);
                        }
                        if (field) field.focus();
                        break;
                        
                    case 'ArrowUp':
                        e.preventDefault();
                        // Navigate to previous field and cancel deletion
                        const prevField = this.findPreviousField(fieldId);
                        this.cancelDelete(fieldId);
                        if (prevField) {
                            prevField.focus();
                            // If it's an input field, ensure it's in non-edit mode
                            if (prevField.tagName === 'INPUT' && prevField.dataset.editing) {
                                prevField.dataset.editing = 'false';
                                prevField.readOnly = true;
                            }
                        }
                        break;
                }
            };
            
            confirmUI.addEventListener('keydown', handleNav);
            confirmUI.dataset.navHandler = 'true';
        },
        
        /**
         * Find the next navigable field after the given field
         * @param {string} fieldId - Current field ID
         * @returns {Element|null} Next field element
         */
        findNextField(fieldId) {
            const metadataSection = document.getElementById('metadata-section');
            if (!metadataSection) return null;
            
            // Get all visible, enabled text inputs
            const allFields = Array.from(metadataSection.querySelectorAll('input[type="text"]:not([disabled])')).filter(
                field => field.offsetParent !== null  // Check if visible
            );
            
            // Find current field by matching either id or data-field attribute
            const currentIndex = allFields.findIndex(f => 
                f.id === fieldId || f.dataset.field === fieldId
            );
            
            if (currentIndex >= 0 && currentIndex < allFields.length - 1) {
                return allFields[currentIndex + 1];
            }
            
            // If no next field, try to find new field creator header
            const newFieldHeader = document.querySelector('.new-field-header');
            if (newFieldHeader && newFieldHeader.offsetParent !== null) {
                return newFieldHeader;
            }
            
            return null;
        },
        
        /**
         * Find the previous navigable field before the given field
         * @param {string} fieldId - Current field ID
         * @returns {Element|null} Previous field element
         */
        findPreviousField(fieldId) {
            const metadataSection = document.getElementById('metadata-section');
            if (!metadataSection) return null;
            
            // Get all visible, enabled text inputs
            const allFields = Array.from(metadataSection.querySelectorAll('input[type="text"]:not([disabled])')).filter(
                field => field.offsetParent !== null  // Check if visible
            );
            
            // Find current field by matching either id or data-field attribute
            const currentIndex = allFields.findIndex(f => 
                f.id === fieldId || f.dataset.field === fieldId
            );
            
            if (currentIndex > 0) {
                return allFields[currentIndex - 1];
            }
            
            // If no previous metadata field, try filename field
            const filenameField = document.getElementById('current-filename');
            if (filenameField && filenameField.offsetParent !== null) {
                return filenameField;
            }
            
            return null;
        },
        
        /**
         * Confirm field deletion
         * @param {string} fieldId - Field ID to delete
         */
        async confirmDelete(fieldId) {
            // Cancel any existing delete confirmations
            const existingConfirm = document.querySelector('.delete-confirmation');
            if (existingConfirm) {
                // Find the field ID of the existing confirmation
                const existingBtn = document.querySelector('.delete-field-btn[style*="visibility: hidden"]');
                if (existingBtn) {
                    const existingFieldElement = existingBtn.closest('.dynamic-field[data-field-id]') || 
                                                existingBtn.closest('.form-group-with-button');
                    if (existingFieldElement) {
                        const existingFieldId = existingFieldElement.dataset.fieldId || 
                                              existingFieldElement.querySelector('input[data-field]')?.dataset.field;
                        if (existingFieldId) {
                            this.cancelDelete(existingFieldId);
                        }
                    }
                }
            }
            
            // Find the field element and delete button
            let fieldElement = document.querySelector(`.dynamic-field[data-field-id="${fieldId}"]`);
            
            if (!fieldElement) {
                const deleteBtn = document.querySelector(`button[onclick*="deleteField('${fieldId}')"]`);
                if (deleteBtn) {
                    fieldElement = deleteBtn.closest('.form-group-with-button, .form-group-wrapper');
                }
            }
            
            if (!fieldElement) return;
            
            const deleteBtn = fieldElement.querySelector('.delete-field-btn');
            if (!deleteBtn) return;
            
            // Make delete button invisible but keep its space
            deleteBtn.style.visibility = 'hidden';
            
            // Create confirmation UI
            const confirmUI = document.createElement('div');
            confirmUI.className = 'delete-confirmation';
            
            // Determine if this is a grouped field
            const isGroupedField = ['track', 'disc', 'date'].includes(fieldId);
            
            if (isGroupedField) {
                // GROUPED FIELDS: Insert after label-with-delete div (between label and input)
                const labelDiv = fieldElement.querySelector('.label-with-delete');
                if (labelDiv) {
                    labelDiv.insertAdjacentElement('afterend', confirmUI);
                    // Add class to parent container to push down all input fields
                    const threeColumnContainer = fieldElement.closest('.form-group-three-column');
                    if (threeColumnContainer) {
                        threeColumnContainer.classList.add('has-confirmation-ui');
                    }
                } else {
                    // Append to delete button's parent if structure is unexpected
                    deleteBtn.parentElement.appendChild(confirmUI);
                }
            } else {
                // REGULAR FIELDS: Keep existing behavior (append to delete button's parent)
                deleteBtn.parentElement.appendChild(confirmUI);
            }
            
            // Add keyboard event handler for Escape key
            const handleEscape = (e) => {
                if (e.key === 'Escape') {
                    e.preventDefault();
                    this.cancelDelete(fieldId);
                    document.removeEventListener('keydown', handleEscape);
                }
            };
            document.addEventListener('keydown', handleEscape);
            
            // Add click handler to cancel when clicking outside
            const handleOutsideClick = (e) => {
                // Check if click is outside the confirmation UI and its buttons
                if (!confirmUI.contains(e.target) && !deleteBtn.contains(e.target)) {
                    e.preventDefault();
                    e.stopPropagation();
                    this.cancelDelete(fieldId);
                    document.removeEventListener('click', handleOutsideClick);
                    document.removeEventListener('keydown', handleEscape);
                }
            };
            // Use bubble phase to avoid intercepting clicks on other elements
            setTimeout(() => {
                document.addEventListener('click', handleOutsideClick);
            }, 0);
            
            // Store the handler reference for cleanup
            confirmUI.dataset.escapeHandler = 'true';
            confirmUI.dataset.clickHandler = 'true';
            
            // Get field display name
            let fieldName = fieldId;
            const fieldInfo = dynamicFields.get(fieldId);
            if (fieldInfo) {
                fieldName = fieldInfo.display_name;
            } else if (standardFields.includes(fieldId)) {
                // Use proper display name for standard fields
                const fieldNames = {
                    'title': 'Title',
                    'artist': 'Artist',
                    'album': 'Album',
                    'albumartist': 'Album Artist',
                    'date': 'Year',
                    'genre': 'Genre',
                    'composer': 'Composer',
                    'track': 'Track #',
                    'disc': 'Disc #'
                };
                fieldName = fieldNames[fieldId] || fieldId;
            }
            
            // Determine confirmation text based on field type
            const confirmText = isGroupedField ? 'Delete from:' : 'Delete field from:';
            
            // Update confirmation UI to show file/folder options; with a selection
            // shown, the one choice is its files
            if (this.isSelection()) {
                confirmUI.innerHTML = `
                    <span class="confirm-text">${confirmText}</span>
                    <button type="button" class="inline-choice-btn inline-choice-file inline-choice-selection" onclick="window.MetadataRemote.Metadata.Editor.confirmBatchDelete('${fieldId.replace(/'/g, "\\'").replace(/"/g, "&quot;")}')">${escapeHtml(this.selectionLabel())}</button>
                `;
            } else {
            confirmUI.innerHTML = `
                <span class="confirm-text">${confirmText}</span>
                <button type="button" class="inline-choice-btn inline-choice-file" onclick="window.MetadataRemote.Metadata.Editor.deleteFromFile('${fieldId.replace(/'/g, "\\'").replace(/"/g, "&quot;")}')">file</button>
                <button type="button" class="inline-choice-btn inline-choice-folder" onclick="window.MetadataRemote.Metadata.Editor.confirmBatchDelete('${fieldId.replace(/'/g, "\\'").replace(/"/g, "&quot;")}')">folder</button>
            `;
            }
            
            // Focus on safer option
            confirmUI.querySelector('.inline-choice-file').focus();
        },
        
        /**
         * Cancel field deletion
         * @param {string} fieldId - Field ID
         */
        cancelDelete(fieldId) {
            // Try to find the field element - check for dynamic fields first
            let fieldElement = document.querySelector(`.dynamic-field[data-field-id="${fieldId}"]`);
            
            // If not found, look for standard fields by checking for the delete button with the field ID
            if (!fieldElement) {
                // Find the delete button that calls deleteField with this fieldId
                const deleteBtn = document.querySelector(`button[onclick*="deleteField('${fieldId}')"]`);
                if (deleteBtn) {
                    // Navigate up to find the parent field container
                    fieldElement = deleteBtn.closest('.form-group-with-button, .form-group-wrapper');
                }
            }
            
            if (!fieldElement) {
                return;
            }
            
            const confirmUI = fieldElement.querySelector('.delete-confirmation');
            const deleteBtn = fieldElement.querySelector('.delete-field-btn');
            
            if (confirmUI) {
                confirmUI.remove();
            }
            
            if (deleteBtn) {
                deleteBtn.style.visibility = '';
            }
            
            // Remove class from parent container for grouped fields
            const isGroupedField = ['track', 'disc', 'date'].includes(fieldId);
            if (isGroupedField) {
                const threeColumnContainer = fieldElement.closest('.form-group-three-column');
                if (threeColumnContainer) {
                    threeColumnContainer.classList.remove('has-confirmation-ui');
                }
            }
        },

        /**
         * Delete field from current file only
         * @param {string} fieldId - Field ID to delete
         */
        async deleteFromFile(fieldId) {
            // A selection is deleted from as a whole
            if (this.isSelection()) {
                return this.confirmBatchDelete(fieldId);
            }
            
            const confirmUI = document.querySelector('.delete-confirmation');
            const deleteBtn = document.querySelector(`button[onclick*="deleteField('${fieldId}')"]`) || 
                              document.querySelector(`.dynamic-field[data-field-id="${fieldId}"] .delete-field-btn`);
            
            if (confirmUI) {
                confirmUI.remove();
            }
            
            if (deleteBtn) {
                deleteBtn.style.visibility = '';
            }
            
            // Remove class from parent container for grouped fields
            const isGroupedField = ['track', 'disc', 'date'].includes(fieldId);
            if (isGroupedField) {
                const threeColumnContainer = document.querySelector('.form-group-three-column');
                if (threeColumnContainer) {
                    threeColumnContainer.classList.remove('has-confirmation-ui');
                }
            }
            
            const file = State.currentFile;
            const paneMovedOn = this.paneWatch();
            
            try {
                // Determine the next field to focus BEFORE deletion
                const nextFieldElement = this.findNextField(fieldId);
                const prevFieldElement = !nextFieldElement ? this.findPreviousField(fieldId) : null;
                
                let focusTargetId = null;
                let focusTargetIsNewFieldHeader = false;
                
                if (nextFieldElement) {
                    focusTargetId = nextFieldElement.id || nextFieldElement.dataset?.field;
                } else if (prevFieldElement && prevFieldElement.id !== 'current-filename') {
                    // Only use previous field if it's not the filename
                    focusTargetId = prevFieldElement.id || prevFieldElement.dataset?.field;
                } else {
                    // No suitable field found, will focus on new field header
                    focusTargetIsNewFieldHeader = true;
                }
                
                const result = await API.deleteMetadataField(file, fieldId);
                
                if (paneMovedOn()) {
                    // The field that was deleted is not one of the pane as it is now
                    this.writeAnsweredLate(result.status === 'success' ? null : this.lateFailure('delete', file, result.error));
                } else if (result.status === 'success') {
                    // Get field display name for success message
                    let fieldName = fieldId;
                    const fieldInfo = dynamicFields.get(fieldId);
                    if (fieldInfo) {
                        fieldName = fieldInfo.display_name;
                    }
                    
                    UIUtils.showStatus(`${fieldName} deleted`, 'success');
                    
                    // Remove from UI
                    const isStandardField = standardFields.includes(fieldId);
                    let fieldElement = null;
                    
                    if (isStandardField) {
                        // For standard fields, find the form-group-with-button container
                        const input = document.getElementById(fieldId);
                        if (input) {
                            fieldElement = input.closest('.form-group-with-button');
                            // Hide standard fields
                            if (fieldElement) {
                                fieldElement.style.display = 'none';
                                // Disable the input to prevent it from being collected during save
                                input.disabled = true;
                                input.value = '';
                            }
                        }
                    } else {
                        // For dynamic fields, remove the entire element
                        fieldElement = document.querySelector(`.dynamic-field[data-field-id="${fieldId}"]`);
                        // Clean up monitoring for this field
                        this.cleanupFieldMonitoring(fieldId);
                        if (fieldElement) {
                            fieldElement.remove();
                        }
                    }
                    
                    // Update internal state
                    if (isStandardField) {
                        // For standard fields, clear the value
                        State.originalMetadata[fieldId] = '';
                    } else {
                        // For dynamic fields, remove from tracking
                        dynamicFields.delete(fieldId);
                        delete State.originalMetadata[fieldId];
                    }
                    
                    // Update extended fields toggle visibility
                    const hasExtendedFields = dynamicFields.size > 0;
                    const extendedToggle = document.querySelector('.extended-fields-toggle');
                    if (extendedToggle) {
                        extendedToggle.style.display = hasExtendedFields ? 'flex' : 'none';
                    }
                    
                    // Update navigable elements for keyboard navigation
                    this.updateNavigableElements();
                    
                    // Focus on the predetermined next element
                    let elementToFocus = null;
                    
                    if (focusTargetIsNewFieldHeader) {
                        elementToFocus = document.querySelector('.new-field-header');
                    } else if (focusTargetId) {
                        // Try to find by ID first
                        elementToFocus = document.getElementById(focusTargetId);
                        // If not found by ID, try by data-field attribute
                        if (!elementToFocus) {
                            elementToFocus = document.querySelector(`[data-field="${focusTargetId}"]`);
                        }
                    }
                    
                    if (elementToFocus) {
                        elementToFocus.focus();
                        // Ensure input fields are in non-edit mode
                        if (elementToFocus.tagName === 'INPUT') {
                            elementToFocus.dataset.editing = 'false';
                            elementToFocus.readOnly = true;
                        }
                    }
                    
                    // Refresh history
                    if (loadHistoryCallback) {
                        loadHistoryCallback();
                    }
                } else {
                    UIUtils.showStatus(result.error || 'Failed to delete field', 'error');
                }
            } catch (error) {
                console.error('Error deleting field:', error);
                // error.message is the server's reason ("Permission denied", "Field not found", ...)
                UIUtils.showStatus(paneMovedOn()
                    ? this.lateFailure('delete', file, error.message)
                    : (error.message || 'Failed to delete field'), 'error');
            }
        },


        /**
         * Delete a field from every file of the open file's folder or, with a
         * selection shown, from every selected file
         * @param {string} fieldId - Field ID to delete
         */
        async confirmBatchDelete(fieldId) {
            const selection = this.isSelection();
            const targets = this.targetFiles();
            if (!targets.length) {
                this.cancelDelete(fieldId);
                return;
            }
            
            // Check if another batch operation is in progress
            if (window.MetadataRemote.batchOperationInProgress) {
                UIUtils.showStatus('Another batch operation is in progress', 'warning');
                this.cancelDelete(fieldId);
                return;
            }
            
            // Determine the next field to focus BEFORE deletion
            const nextFieldElement = this.findNextField(fieldId);
            const prevFieldElement = !nextFieldElement ? this.findPreviousField(fieldId) : null;
            
            let focusTargetId = null;
            let focusTargetIsNewFieldHeader = false;
            
            if (nextFieldElement) {
                focusTargetId = nextFieldElement.id || nextFieldElement.dataset?.field;
            } else if (prevFieldElement && prevFieldElement.id !== 'current-filename') {
                // Only use previous field if it's not the filename
                focusTargetId = prevFieldElement.id || prevFieldElement.dataset?.field;
            } else {
                // No suitable field found, will focus on new field header
                focusTargetIsNewFieldHeader = true;
            }
            
            // Set lock
            window.MetadataRemote.batchOperationInProgress = true;
            
            const deleteBtn = document.querySelector(`button[onclick*="deleteField('${fieldId}')"]`) || 
                              document.querySelector(`.dynamic-field[data-field-id="${fieldId}"] .delete-field-btn`);
            
            // Show spinner in place of delete button
            if (deleteBtn) {
                deleteBtn.innerHTML = '<span class="spinner"></span>';
                deleteBtn.style.visibility = '';
                deleteBtn.disabled = true;
            }
            
            // Hide confirmation UI
            const confirmUI = document.querySelector('.delete-confirmation');
            if (confirmUI) confirmUI.remove();
            
            // Remove class from parent container for grouped fields
            const isGroupedField = ['track', 'disc', 'date'].includes(fieldId);
            if (isGroupedField) {
                const threeColumnContainer = document.querySelector('.form-group-three-column');
                if (threeColumnContainer) {
                    threeColumnContainer.classList.remove('has-confirmation-ui');
                }
            }
            
            const paneMovedOn = this.paneWatch();
            
            try {
                const result = selection
                    ? await API.deleteFieldFromFiles(targets, fieldId)
                    : await API.deleteFieldFromFolder(this.openFileFolder(), fieldId);
                
                if ((result.status === 'success' || result.status === 'partial') && !result.filesUpdated) {
                    // Nothing was deleted: not a success to report
                    throw new Error(selection
                        ? 'None of the selected files has this field'
                        : 'No file in the folder has this field');
                }
                
                if (result.status === 'success' || result.status === 'partial') {
                    // Show success checkmark briefly
                    if (deleteBtn) {
                        deleteBtn.innerHTML = '<span class="status-icon success">✓</span>';
                        deleteBtn.classList.add('success');
                    }
                    
                    // Build detailed message
                    let message = `Field deleted from ${result.filesUpdated} file(s)`;
                    if (result.filesSkipped > 0) {
                        message += ` (${result.filesSkipped} files didn't have this field)`;
                    }
                    if (result.errors && result.errors.length > 0) {
                        message += ` - ${result.errors.length} errors`;
                        console.error('Batch delete errors:', result.errors);
                    }
                    
                    UIUtils.showStatus(message, result.status === 'partial' ? 'warning' : 'success');
                    
                    const showOutcome = () => {
                        // The pane was loaded anew meanwhile: it is not read again, which would
                        // drop what has been typed into another file since. That some files
                        // failed is said here; a note above the fields would be another selection's.
                        if (paneMovedOn()) {
                            this.writeAnsweredLate(this.partialFailure('Deleted the field from', result), true);
                            return;
                        }
                        if (selection) this.noteSelectionOutcome('Deleted the field from', result);
                        
                        // Save the current focused pane before reloading
                        const currentFocusedPane = State.focusedPane;
                        
                        // Reload to show updated state
                        this.reloadPane();
                        if (loadHistoryCallback) {
                            loadHistoryCallback();
                        }
                        const reloadedPaneMovedOn = this.paneWatch();
                        
                        // Restore focus after reload completes
                        setTimeout(() => {
                            // Not into a pane loaded since
                            if (reloadedPaneMovedOn()) return;
                            
                            // Restore the focused pane state
                            State.focusedPane = currentFocusedPane;
                            
                            let elementToFocus = null;
                            
                            if (focusTargetIsNewFieldHeader) {
                                elementToFocus = document.querySelector('.new-field-header');
                            } else if (focusTargetId) {
                                // Try to find by ID first
                                elementToFocus = document.getElementById(focusTargetId);
                                // If not found by ID, try by data-field attribute
                                if (!elementToFocus) {
                                    elementToFocus = document.querySelector(`[data-field="${focusTargetId}"]`);
                                }
                            }
                            
                            if (elementToFocus) {
                                elementToFocus.focus();
                                // Ensure input fields are in non-edit mode
                                if (elementToFocus.tagName === 'INPUT' && elementToFocus.dataset.editing) {
                                    elementToFocus.dataset.editing = 'false';
                                    elementToFocus.readOnly = true;
                                }
                            }
                        }, 100);
                    };
                    // At once if the pane has moved on already, else when the checkmark has been seen
                    if (paneMovedOn()) showOutcome();
                    else setTimeout(showOutcome, 1000);
                    
                } else {
                    throw new Error(result.error || 'Failed to delete field from folder');
                }
                
            } catch (err) {
                console.error('Error in batch field deletion:', err);
                UIUtils.showStatus(this.describeFilesError(err, 'Error deleting field from folder'), 'error');
                
                // Restore delete button
                if (deleteBtn) {
                    deleteBtn.innerHTML = '<span>⊖</span>';
                    deleteBtn.disabled = false;
                    deleteBtn.classList.remove('success');
                }
            } finally {
                // Release lock
                window.MetadataRemote.batchOperationInProgress = false;
            }
        },

        /**
         * Show folder confirmation UI
         * @param {string} field - Field ID
         */
        showFolderConfirmation(field) {
            const controls = document.querySelector(`.apply-field-controls[data-field="${field}"]`);
            if (!controls) return;
            
            // Hide the apply label and buttons
            const applyLabel = controls.querySelector('.apply-field-label');
            const fileBtn = controls.querySelector('.apply-file-btn');
            const folderBtn = controls.querySelector('.apply-folder-btn-new');
            const confirmDiv = controls.querySelector('.folder-confirmation');
            
            if (applyLabel) applyLabel.style.display = 'none';
            if (fileBtn) fileBtn.style.display = 'none';
            if (folderBtn) folderBtn.style.display = 'none';
            if (confirmDiv) confirmDiv.style.display = 'flex';
            
            // Focus on No button
            const noBtn = confirmDiv?.querySelector('.confirm-no');
            if (noBtn) noBtn.focus();
        },

        /**
         * Cancel folder confirmation
         * @param {string} field - Field ID
         */
        cancelFolderApply(field) {
            const controls = document.querySelector(`.apply-field-controls[data-field="${field}"]`);
            if (!controls) return;
            
            // Show the apply label and buttons
            const applyLabel = controls.querySelector('.apply-field-label');
            const fileBtn = controls.querySelector('.apply-file-btn');
            const folderBtn = controls.querySelector('.apply-folder-btn-new');
            const confirmDiv = controls.querySelector('.folder-confirmation');
            
            if (applyLabel) applyLabel.style.display = '';
            if (fileBtn) fileBtn.style.display = '';
            if (folderBtn) folderBtn.style.display = '';
            if (confirmDiv) confirmDiv.style.display = 'none';
        },

        /**
         * Confirm folder apply
         * @param {string} field - Field ID
         */
        confirmFolderApply(field) {
            // First hide the confirmation UI
            this.cancelFolderApply(field);
            
            // Then call the original applyFieldToFolder function
            this.applyFieldToFolder(field, ButtonStatus.showButtonStatus, UIUtils.setFormEnabled);
        },
        
        // Expose dynamicFields for modal access
        get dynamicFields() {
            return dynamicFields;
        },
        
        // =============================
        // Files that disappeared from the library (found by a refresh of the lists)
        // =============================
        
        /**
         * Whether the pane holds something that loading it anew would lose: text typed
         * into a field and not saved, an image waiting to be applied, an open
         * add-field form or image address box with text, an open delete confirmation,
         * the long-field editor.
         * @returns {boolean}
         */
        hasUnsavedInput() {
            const edited = Array.from(document.querySelectorAll(
                '#standard-fields-container input[data-field], #dynamic-fields-container input[data-field]'
            )).some(input => input.value !== String(State.originalMetadata[input.dataset.field] || ''));
            if (edited || State.pendingAlbumArt) return true;
            
            const open = id => {
                const element = document.getElementById(id);
                return !!element && element.style.display !== 'none';
            };
            const hasText = id => {
                const element = document.getElementById(id);
                return !!element && element.value.trim() !== '';
            };
            if (open('new-field-form') && (hasText('new-field-name') || hasText('new-field-value'))) return true;
            if (open('art-url-box') && hasText('art-url-input')) return true;
            if (document.querySelector('.delete-confirmation')) return true;
            
            const Modal = window.MetadataRemote.Metadata.FieldEditModal;
            return !!Modal && Modal.isOpen();
        },
        
        /**
         * Say above the fields that files the pane shows are no longer in the library.
         * The pane itself is left as it is; the line goes when the pane is drawn next.
         * @param {number} gone - How many of the files shown are gone
         * @param {number} total - How many files the pane shows
         */
        showGoneNotice(gone, total) {
            const notice = document.getElementById('selection-notice');
            if (!notice) return;
            this.clearGoneNotice();
            
            let text;
            if (total === 1) {
                text = 'This file is no longer in the library: another program renamed, moved or deleted it. Nothing can be saved to it.';
            } else if (gone === total) {
                text = 'These files are no longer in the library: another program renamed, moved or deleted them. Nothing can be saved to them.';
            } else {
                text = `${gone.toLocaleString('en-US')} of these ${total.toLocaleString('en-US')} files are no longer in the library. `
                     + 'The pane is left as it is because it holds unsaved input, and nothing can be saved from it. Click a file to go on with the files that are left.';
            }
            const line = document.createElement('div');
            line.className = 'selection-notice-problem';
            line.dataset.gone = 'true';
            line.textContent = text;
            notice.appendChild(line);
            notice.classList.add('has-problem');
            notice.style.display = '';
        },
        
        /**
         * Take the line of showGoneNotice() away again
         */
        clearGoneNotice() {
            const notice = document.getElementById('selection-notice');
            if (!notice) return;
            notice.querySelectorAll('[data-gone]').forEach(line => line.remove());
            if (!notice.children.length) {
                notice.classList.remove('has-problem');
                notice.style.display = 'none';
            }
        }
    };
})();
