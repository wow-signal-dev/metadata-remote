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

(function() {
    'use strict';
    
    // Ensure namespace exists
    window.MetadataRemote = window.MetadataRemote || {};
    window.MetadataRemote.Metadata = window.MetadataRemote.Metadata || {};
    
    // Import dependencies
    const State = window.MetadataRemote.State;
    const API = window.MetadataRemote.API;
    const ButtonStatus = window.MetadataRemote.UI.ButtonStatus;
    const UIUtils = window.MetadataRemote.UI.Utilities;
    
    /**
     * Field Edit Modal Module
     * Handles modal-based editing for oversized metadata fields
     */
    window.MetadataRemote.Metadata.FieldEditModal = {
        // Current field being edited
        currentField: null,
        currentFieldInfo: null,
        originalContent: '',
        triggerElement: null,
        updateButtonStatesTimeout: null,
        charCountTimeout: null,
        onCharacterCountChange: null, // Callback for character count changes
        
        /**
         * Initialize the module
         */
        init() {
            // Get DOM elements
            this.overlay = document.getElementById('field-edit-overlay');
            this.box = document.getElementById('field-edit-box');
            this.textarea = document.getElementById('field-edit-textarea');
            this.filenameEl = document.getElementById('field-edit-filename');
            this.fieldnameEl = document.getElementById('field-edit-fieldname');
            
            // Get buttons
            this.applyFileBtn = document.getElementById('field-edit-apply-file');
            this.applyFolderBtn = document.getElementById('field-edit-apply-folder');
            this.resetBtn = document.getElementById('field-edit-reset');
            this.cancelBtn = document.getElementById('field-edit-cancel');
            
            // Set up event listeners
            this.setupEventListeners();
        },
        
        /**
         * Set up event listeners
         */
        setupEventListeners() {
            // Overlay click to close (counts as cancel)
            this.overlay.addEventListener('click', () => this.close(true));
            
            // Prevent box clicks from closing
            this.box.addEventListener('click', (e) => e.stopPropagation());
            
            // Textarea changes - debounced to improve performance
            this.textarea.addEventListener('input', () => {
                clearTimeout(this.updateButtonStatesTimeout);
                this.updateButtonStatesTimeout = setTimeout(() => this.updateButtonStates(), 300);
                
                // Check character count for auto-closing
                clearTimeout(this.charCountTimeout);
                this.charCountTimeout = setTimeout(() => {
                    const charCount = this.textarea.value.length;
                    if (this.onCharacterCountChange && this.currentField) {
                        this.onCharacterCountChange(this.currentField, charCount);
                    }
                }, 300);
            });
            
            // Button clicks
            this.applyFileBtn.addEventListener('click', () => this.applyToFile());
            this.applyFolderBtn.addEventListener('click', () => this.applyToFolder());
            this.resetBtn.addEventListener('click', () => this.reset());
            this.cancelBtn.addEventListener('click', () => this.close(true));
            
            // Comprehensive keyboard handler in capture phase
            document.addEventListener('keydown', (e) => {
                if (!this.isOpen()) return;
                
                // CRITICAL: Check if we're actually in the modal context
                // This prevents any keyboard events from leaking to the main app
                if (!this.box.contains(document.activeElement)) {
                    return; // Focus is outside modal, don't intercept
                }
                
                // Check what element has focus
                const activeElement = document.activeElement;
                const isTextarea = activeElement.tagName === 'TEXTAREA' || activeElement.id === 'field-edit-textarea';
                const isButton = activeElement.tagName === 'BUTTON';
                
                // Define keys that should ALWAYS be intercepted
                const alwaysInterceptKeys = [
                    'Tab', 'Escape'
                ];
                
                // Define keys that should be intercepted CONDITIONALLY
                const conditionalKeys = [
                    'Enter' // Only intercept on buttons
                ];
                
                // Arrow keys and navigation keys - ALWAYS intercept when modal is open
                // to prevent main app navigation, but handle differently based on focus
                const navigationKeys = [
                    'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
                    'Home', 'End', 'PageUp', 'PageDown'
                ];
                
                // Keys that might trigger app shortcuts
                const shortcutKeys = [
                    '/', '?', // Filter/Help shortcuts
                    's', 'S'  // Potential save shortcuts when combined with Ctrl
                ];
                
                // Determine if we should intercept this key
                let shouldIntercept = false;
                
                if (alwaysInterceptKeys.includes(e.key)) {
                    // Always intercept these keys
                    shouldIntercept = true;
                } else if (navigationKeys.includes(e.key)) {
                    // ALWAYS intercept navigation keys to prevent main app from processing them
                    shouldIntercept = true;
                } else if (conditionalKeys.includes(e.key) && !isTextarea) {
                    // Intercept these keys only when NOT in textarea
                    shouldIntercept = true;
                } else if (shortcutKeys.includes(e.key) && (e.ctrlKey || e.metaKey)) {
                    // Intercept keyboard shortcuts
                    shouldIntercept = true;
                }
                
                if (shouldIntercept) {
                    // ALWAYS stop propagation to prevent main app from seeing the event
                    e.stopPropagation();
                    e.stopImmediatePropagation();
                    
                    // For navigation keys in textarea, we stop propagation but NOT preventDefault
                    // This allows cursor movement while preventing file navigation
                    const inTextarea = activeElement.tagName === 'TEXTAREA' || activeElement.id === 'field-edit-textarea';
                    if (navigationKeys.includes(e.key) && inTextarea) {
                        // Don't call preventDefault - let cursor move naturally
                        // Don't call handleModalKeyboard - no special handling needed
                    } else {
                        // For all other intercepted keys, prevent default and handle
                        e.preventDefault();
                        this.handleModalKeyboard(e);
                    }
                }
            }, true); // true = use capture phase
            
            // Note: Escape key is handled by the comprehensive keyboard handler above
        },
        
        /**
         * Open the modal for a field
         */
        open(fieldId, fieldInfo, triggerElement) {
            // Prevent multiple modals
            if (this.isOpen()) {
                return;
            }
            
            this.currentField = fieldId;
            this.currentFieldInfo = fieldInfo;
            // Get the TRUE original content from State.originalMetadata
            this.originalContent = State.originalMetadata[fieldId] || '';
            this.triggerElement = triggerElement;
            
            // Update modal header with proper escaping
            // Extract just the filename from the full path; a selection is named by its size
            const Editor = window.MetadataRemote.Metadata.Editor;
            const selection = Editor.isSelection();
            const filename = selection
                ? Editor.selectionLabel()
                : (State.currentFile ? State.currentFile.split('/').pop() : 'Unknown file');
            this.filenameEl.textContent = filename;
            this.fieldnameEl.textContent = fieldInfo.display_name || fieldId;
            
            // A selection has one apply button, for its files, and none for the folder
            const applyText = selection ? `Apply to ${Editor.selectionLabel()}` : 'Apply to file';
            this.applyFileBtn.querySelector('.btn-status-content').textContent = applyText;
            this.applyFileBtn.setAttribute('aria-label', selection ? `Apply changes to the ${Editor.selectionLabel()} selected` : 'Apply changes to current file');
            this.applyFolderBtn.hidden = selection;
            
            // Warn for very large content
            if (this.originalContent.length > 10 * 1024 * 1024) { // 10MB
                console.warn(`Field ${fieldId} contains ${(this.originalContent.length / 1024 / 1024).toFixed(2)}MB of data`);
            }
            
            // Load content - use the current value (which may have been modified)
            // fieldInfo.value contains what the user typed before modal opened
            this.textarea.value = fieldInfo.value || '';
            
            // Reset button states
            this.updateButtonStates();
            
            // Show modal with animation
            this.overlay.classList.add('active');
            this.box.classList.add('active');
            
            // Focus textarea after animation
            setTimeout(() => {
                this.textarea.focus();
                this.textarea.setSelectionRange(0, 0);
            }, 50);
        },
        
        /**
         * Close the modal
         * @param {boolean} isCancel - Whether this is a cancel action (vs apply)
         */
        close(isCancel = false) {
            this.overlay.classList.remove('active');
            this.box.classList.remove('active');
            
            // Clear any pending timeout
            clearTimeout(this.updateButtonStatesTimeout);
            clearTimeout(this.charCountTimeout);
            
            // If canceling, restore original value
            if (isCancel && this.currentField) {
                const button = document.querySelector(`button[data-field="${this.currentField}"]`);
                
                if (button) {
                    // originalContent already contains State.originalMetadata value
                    const shouldBeInput = this.originalContent.length <= 100;
                    
                    if (shouldBeInput) {
                        // Original value is NOT oversized - convert back to input
                        const input = document.createElement('input');
                        input.type = 'text';
                        input.id = button.id;
                        input.value = this.originalContent;
                        input.setAttribute('data-field', this.currentField);
                        input.setAttribute('readonly', '');
                        input.setAttribute('data-editing', 'false');
                        
                        // Check if it's a dynamic field
                        const isDynamic = button.id.startsWith('dynamic-');
                        if (isDynamic) {
                            input.setAttribute('data-dynamic', 'true');
                        }
                        
                        // Get placeholder
                        let placeholder = '';
                        if (window.MetadataRemote.Metadata.Editor) {
                            const standardFieldsInfo = window.MetadataRemote.Metadata.Editor.standardFieldsInfo;
                            const fieldInfo = standardFieldsInfo[this.currentField];
                            if (fieldInfo) {
                                placeholder = fieldInfo.placeholder;
                            } else if (this.currentFieldInfo) {
                                // Dynamic field
                                placeholder = `Enter ${this.currentFieldInfo.display_name || this.currentField}`;
                            }
                        }
                        input.placeholder = placeholder;
                        
                        // Replace button with input
                        button.parentNode.replaceChild(input, button);
                        
                        // Attach event listeners
                        if (window.MetadataRemote.Metadata.Editor) {
                            window.MetadataRemote.Metadata.Editor.attachFieldEventListeners(input, this.currentField);
                            // A field of a selection that differs between its files says so again
                            window.MetadataRemote.Metadata.Editor.markMixedFields();
                        }
                        
                        // Store element for focus
                        this.triggerElement = input;
                    } else {
                        // Original value WAS oversized - keep button but restore value
                        button.setAttribute('data-value', this.originalContent);
                    }
                    
                    // Update the dynamicFields map with original value
                    const dynamicFields = window.MetadataRemote.Metadata.Editor.dynamicFields;
                    if (dynamicFields && dynamicFields.has(this.currentField)) {
                        const fieldInfo = dynamicFields.get(this.currentField);
                        fieldInfo.value = this.originalContent;
                        dynamicFields.set(this.currentField, fieldInfo);
                    }
                }
            }
            
            // Clear state
            this.currentField = null;
            this.currentFieldInfo = null;
            this.originalContent = '';
            
            // Return focus to trigger element
            if (this.triggerElement) {
                setTimeout(() => {
                    this.triggerElement.focus();
                    this.triggerElement = null;
                }, 200);
            }
        },
        
        /**
         * Check if modal is open
         */
        isOpen() {
            return this.overlay.classList.contains('active');
        },
        
        /**
         * Handle keyboard events within the modal
         */
        handleModalKeyboard(e) {
            // Check if we're in the textarea
            const inTextarea = document.activeElement.tagName === 'TEXTAREA' || 
                              document.activeElement.id === 'field-edit-textarea';
            
            switch(e.key) {
                case 'Tab':
                    this.handleTabNavigation(e);
                    break;
                    
                case 'Enter':
                    // If focus is on a button, activate it
                    if (document.activeElement.tagName === 'BUTTON') {
                        document.activeElement.click();
                    }
                    break;
                    
                case 'Escape':
                    this.close(true);
                    break;
                    
                // Navigation keys - handle based on context
                case 'ArrowLeft':
                case 'ArrowRight':
                case 'ArrowUp':
                case 'ArrowDown':
                case 'Home':
                case 'End':
                case 'PageUp':
                case 'PageDown':
                    if (inTextarea) {
                        // In textarea: We intercepted the event to prevent main app navigation,
                        // but we DON'T call preventDefault so cursor can move naturally
                        return; // Important: return without preventDefault!
                    } else if (document.activeElement.tagName === 'BUTTON') {
                        // On buttons: Navigate between buttons
                        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
                            this.navigateButtons(e.key === 'ArrowLeft' ? -1 : 1);
                        }
                    }
                    break;
            }
        },
        
        /**
         * Handle Tab navigation within modal
         */
        handleTabNavigation(e) {
            // Get all focusable elements within the modal
            const focusableElements = this.box.querySelectorAll(
                'textarea, button:not([disabled]):not([hidden]), [tabindex]:not([tabindex="-1"])'
            );
            
            if (focusableElements.length === 0) return;
            
            const firstElement = focusableElements[0];
            const lastElement = focusableElements[focusableElements.length - 1];
            const activeElement = document.activeElement;
            
            if (e.shiftKey) {
                // Shift+Tab: Move backwards
                if (activeElement === firstElement) {
                    // Wrap to last element
                    lastElement.focus();
                } else {
                    // Find previous element
                    const currentIndex = Array.from(focusableElements).indexOf(activeElement);
                    if (currentIndex > 0) {
                        focusableElements[currentIndex - 1].focus();
                    }
                }
            } else {
                // Tab: Move forwards
                if (activeElement === lastElement) {
                    // Wrap to first element
                    firstElement.focus();
                } else {
                    // Find next element
                    const currentIndex = Array.from(focusableElements).indexOf(activeElement);
                    if (currentIndex < focusableElements.length - 1) {
                        focusableElements[currentIndex + 1].focus();
                    }
                }
            }
        },
        
        /**
         * Navigate between action buttons with arrow keys
         */
        navigateButtons(direction) {
            const buttons = this.box.querySelectorAll('.field-edit-actions button:not([disabled]):not([hidden])');
            if (buttons.length === 0) return;
            
            const currentButton = document.activeElement;
            const currentIndex = Array.from(buttons).indexOf(currentButton);
            
            let nextIndex;
            if (currentIndex === -1) {
                // No button focused, focus first
                nextIndex = 0;
            } else {
                // Calculate next index with wrapping
                nextIndex = currentIndex + direction;
                if (nextIndex < 0) nextIndex = buttons.length - 1;
                if (nextIndex >= buttons.length) nextIndex = 0;
            }
            
            buttons[nextIndex].focus();
        },
        
        /**
         * Update button states based on changes
         */
        updateButtonStates() {
            const hasChanges = this.textarea.value !== this.originalContent;
            this.applyFileBtn.disabled = !hasChanges;
            this.applyFolderBtn.disabled = !hasChanges;
        },
        
        /**
         * Reset to original content
         */
        reset() {
            this.textarea.value = this.originalContent;
            this.updateButtonStates();
            this.textarea.focus();
        },
        
        /**
         * Store a saved value on the oversized-field button of the main UI.
         * The button's data-value is what the modal opens with next time.
         */
        updateFieldButtonValue(field, value) {
            document.querySelectorAll('button.oversized-field-button').forEach(button => {
                if (button.getAttribute('data-field') === field) {
                    button.setAttribute('data-value', value);
                }
            });
        },
        
        /**
         * Apply changes to file
         */
        async applyToFile() {
            const button = this.applyFileBtn;
            const field = this.currentField;
            const value = this.textarea.value;
            
            // Disable buttons
            button.disabled = true;
            this.applyFolderBtn.disabled = true;
            
            // Show processing state
            ButtonStatus.showButtonStatus(button, 'Saving...', 'processing');
            
            const Editor = window.MetadataRemote.Metadata.Editor;
            const selection = Editor.isSelection();
            const targets = Editor.targetFiles();
            
            try {
                if (!targets.length) {
                    throw new Error('The selection has changed');
                }
                
                // Create metadata object
                const data = {};
                data[field] = value;
                
                // Call API: the file, or every file of the selection shown
                let result;
                let outcome = null;
                if (selection) {
                    result = await API.applyFieldToFiles(targets, field, value);
                    outcome = UIUtils.describeFolderResult(result);
                } else {
                    result = await API.setMetadata(State.currentFile, data);
                }
                
                if (outcome ? outcome.ok : result.status === 'success') {
                    // Update state
                    State.originalMetadata[field] = value;
                    
                    // Keep the value held by the field's button in the main UI current
                    this.updateFieldButtonValue(field, value);
                    
                    // Update dynamic fields map if needed
                    const dynamicFields = window.MetadataRemote.Metadata.Editor.dynamicFields;
                    if (dynamicFields && dynamicFields.has(field)) {
                        const fieldInfo = dynamicFields.get(field);
                        fieldInfo.value = value;
                        dynamicFields.set(field, fieldInfo);
                    }
                    
                    // The field as the file now holds it, or the files of the selection
                    if (selection) {
                        Editor.refreshSelection([field]);
                    } else {
                        Editor.showStoredFields(result.fields);
                    }
                    
                    // Show success
                    if (outcome) {
                        ButtonStatus.showButtonStatus(button, outcome.message, outcome.type, 2000);
                    } else {
                        ButtonStatus.showButtonStatus(button, 'Saved!', 'success', 2000);
                    }
                    
                    // Close modal after delay
                    setTimeout(() => this.close(), 1500);
                    
                    // Refresh history
                    if (window.MetadataRemote.History && window.MetadataRemote.History.Manager) {
                        window.MetadataRemote.History.Manager.loadHistory();
                    }
                } else {
                    throw new Error(result.error || 'Failed to save');
                }
            } catch (err) {
                console.error('Error saving field:', err);
                ButtonStatus.showButtonStatus(button, selection ? Editor.describeFilesError(err, 'Error') : (err.message || 'Error'), 'error');
                
                // Re-enable buttons
                button.disabled = false;
                this.applyFolderBtn.disabled = false;
            }
        },
        
        /**
         * Apply changes to folder
         */
        async applyToFolder() {
            const button = this.applyFolderBtn;
            const field = this.currentField;
            const value = this.textarea.value;
            // The folder of the open file (not the one the files pane lists, which can be another)
            const folderPath = window.MetadataRemote.Metadata.Editor.openFileFolder();
            if (window.MetadataRemote.Metadata.Editor.isSelection()) return;
            
            // Disable buttons and form
            button.disabled = true;
            this.applyFileBtn.disabled = true;
            this.textarea.disabled = true;
            
            // Show processing state
            ButtonStatus.showButtonStatus(button, 'Applying to folder...', 'processing');
            
            try {
                const result = await API.applyFieldToFolder(folderPath, field, value);
                const outcome = UIUtils.describeFolderResult(result);
                
                if (outcome.ok) {
                    // Update state
                    State.originalMetadata[field] = value;
                    
                    // Keep the value held by the field's button in the main UI current
                    this.updateFieldButtonValue(field, value);
                    
                    // Update dynamic fields map
                    const dynamicFields = window.MetadataRemote.Metadata.Editor.dynamicFields;
                    if (dynamicFields && dynamicFields.has(field)) {
                        const fieldInfo = dynamicFields.get(field);
                        fieldInfo.value = value;
                        dynamicFields.set(field, fieldInfo);
                    }
                    
                    // The field as this file now holds it
                    window.MetadataRemote.Metadata.Editor.refreshStoredField(field);
                    
                    // Show success
                    ButtonStatus.showButtonStatus(button, outcome.message, outcome.type, 3000);
                    
                    // Close modal after delay
                    const file = State.currentFile;
                    setTimeout(() => {
                        this.close();
                        // Some files failed, possibly this one: show what the file now contains
                        if (outcome.partial && window.MetadataRemote.Metadata.Editor) {
                            window.MetadataRemote.Metadata.Editor.reloadCurrentFile(file);
                        }
                    }, 2000);
                    
                    // Refresh history
                    if (window.MetadataRemote.History && window.MetadataRemote.History.Manager) {
                        window.MetadataRemote.History.Manager.loadHistory();
                    }
                } else {
                    throw new Error(result.error || 'Failed to apply to folder');
                }
            } catch (err) {
                console.error('Error applying to folder:', err);
                ButtonStatus.showButtonStatus(button, err.message || 'Error', 'error');
            } finally {
                // Re-enable controls
                button.disabled = false;
                this.applyFileBtn.disabled = false;
                this.textarea.disabled = false;
            }
        }
    };
})();