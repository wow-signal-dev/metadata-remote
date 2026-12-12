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
 * Metadata Inference UI Module for Metadata Remote
 * Handles inference suggestions UI and interactions
 */

(function() {
    // Create namespace if it doesn't exist
    window.MetadataRemote = window.MetadataRemote || {};
    window.MetadataRemote.Metadata = window.MetadataRemote.Metadata || {};
    
    // Create shortcuts
    const State = window.MetadataRemote.State;
    const API = window.MetadataRemote.API;
    
    // Fields the inference endpoint (/infer/<file>/<field>) accepts
    const INFERABLE_FIELDS = ['title', 'artist', 'album', 'albumartist', 'date', 'genre', 'track', 'disc', 'composer'];
    
    window.MetadataRemote.Metadata.Inference = {
        /**
         * Setup inference handlers for all metadata fields
         * @param {Object} callbacks - Object containing callback functions
         */
        setupInferenceHandlers(callbacks) {
            // Don't set up handlers here - they'll be set up when fields are created
            // Just set up the global click handler once
            if (!this._globalClickHandlerSet) {
                document.addEventListener('click', (e) => {
                    // Hide all suggestion boxes when clicking outside
                    const fields = ['title', 'artist', 'album', 'albumartist', 'date', 'genre', 'composer', 'track', 'disc'];
                    fields.forEach(field => {
                        if (!e.target.closest(`#${field}`) && !e.target.closest(`#${field}-suggestions`)) {
                            this.hideInferenceSuggestions(field);
                        }
                    });
                });
                this._globalClickHandlerSet = true;
            }
        },
        
        /**
         * Attach inference handlers to a specific field
         * @param {string} field - Field name
         */
        attachInferenceHandlers(field) {
            const input = document.getElementById(field);
            if (!input) return;
            
            // Click handler for empty fields
            input.addEventListener('click', (e) => {
                if (input.value.trim() === '' && !input.disabled && State.currentFile) {
                    this.showInferenceSuggestions(field);
                }
            });
            
            // Input handler to show/hide suggestions based on field content
            input.addEventListener('input', (e) => {
                if (input.value.trim() === '' && !input.disabled && State.currentFile) {
                    // Field is now empty, show suggestions
                    this.showInferenceSuggestions(field);
                } else {
                    // Field has content, hide suggestions
                    this.hideInferenceSuggestions(field);
                }
            });
        },
        
        /**
         * Show inference suggestions for a field
         * @param {string} field - Field name to show suggestions for
         */
        async showInferenceSuggestions(field) {
            // The server can only infer the standard fields. Custom fields are passed
            // here by element ID ("dynamic-..."); there is nothing to suggest for them.
            if (!INFERABLE_FIELDS.includes(field)) return;
            
            // Suggestions are made for one file. With several files shown there are none.
            const Editor = window.MetadataRemote.Metadata.Editor;
            if (Editor && Editor.isSelection()) return;
            
            if (State.inferenceActive[field]) return;
            
            const loading = document.getElementById(`${field}-loading`);
            const suggestions = document.getElementById(`${field}-suggestions`);
            
            // Skip if loading/suggestions elements don't exist (e.g., for new field form)
            if (!loading || !suggestions) {
                return;
            }
            
            // Cancel any existing request
            if (State.inferenceAbortControllers[field]) {
                State.inferenceAbortControllers[field].abort();
            }
            
            // Create new abort controller
            const abortController = new AbortController();
            State.inferenceAbortControllers[field] = abortController;
            
            // Show loading
            loading.classList.add('active');
            State.inferenceActive[field] = true;
            
            try {
                const response = await fetch(`/infer/${encodeURIComponent(State.currentFile)}/${field}`, {
                    signal: abortController.signal
                });
                
                if (!response.ok) {
                    throw new Error('Failed to get suggestions');
                }
                
                const data = await response.json();
                
                // Hide loading
                loading.classList.remove('active');
                
                // Display suggestions if still active
                if (State.inferenceActive[field]) {
                    this.displaySuggestions(field, data.suggestions, data.lookup_failed);
                }
            } catch (error) {
                if (error.name !== 'AbortError') {
                    console.error(`Error getting suggestions for ${field}:`, error);
                    loading.classList.remove('active');
                    
                    // Show error state
                    suggestions.innerHTML = '<div class="no-suggestions">Error loading suggestions</div>';
                    suggestions.classList.add('active');
                    
                    setTimeout(() => {
                        this.hideInferenceSuggestions(field);
                    }, 2000);
                }
            }
            
            State.inferenceActive[field] = false;
        },
        
        /**
         * Display suggestions dropdown
         * @param {string} field - Field name
         * @param {Array} suggestions - Array of suggestion objects
         * @param {boolean} [lookupFailed] - The online lookup failed (MusicBrainz busy or unreachable)
         */
        displaySuggestions(field, suggestions, lookupFailed) {
            const container = document.getElementById(`${field}-suggestions`);
            container.innerHTML = '';
            
            if (!suggestions || suggestions.length === 0) {
                // Nothing found is not the same as not having been able to ask
                const message = lookupFailed
                    ? 'MusicBrainz is busy. Try again in a moment.'
                    : 'No suggestions available';
                container.innerHTML = `<div class="no-suggestions">${message}</div>`;
            } else {
                suggestions.forEach(suggestion => {
                    const item = document.createElement('div');
                    item.className = 'suggestion-item';
                    item.setAttribute('tabindex', '0');
                    item.setAttribute('role', 'option');
                    item.setAttribute('aria-selected', 'false');
                    
                    const value = document.createElement('div');
                    value.className = 'suggestion-value';
                    value.textContent = suggestion.value;
                    
                    const confidence = document.createElement('div');
                    confidence.className = 'suggestion-confidence';
                    
                    const bar = document.createElement('div');
                    bar.className = 'confidence-bar';
                    
                    const fill = document.createElement('div');
                    fill.className = 'confidence-fill';
                    fill.style.width = `${suggestion.confidence}%`;
                    
                    bar.appendChild(fill);
                    
                    const text = document.createElement('div');
                    text.className = 'confidence-text';
                    text.textContent = `${suggestion.confidence}%`;
                    
                    confidence.appendChild(bar);
                    confidence.appendChild(text);
                    
                    item.appendChild(value);
                    item.appendChild(confidence);
                    
                    // Click handler
                    item.addEventListener('click', () => {
                        document.getElementById(field).value = suggestion.value;
                        this.hideInferenceSuggestions(field);
                        
                        // Trigger input event to update apply controls
                        const event = new Event('input', { bubbles: true });
                        document.getElementById(field).dispatchEvent(event);
                        
                        // Return focus to the input field
                        document.getElementById(field).focus();
                    });

                    // Keyboard navigation handler
                    item.addEventListener('keydown', (e) => {
                        const suggestions = container.querySelectorAll('.suggestion-item');
                        const currentIndex = Array.from(suggestions).indexOf(item);
                        
                        if (e.key === 'ArrowDown') {
                            e.preventDefault();
                            if (currentIndex < suggestions.length - 1) {
                                suggestions[currentIndex + 1].focus();
                                suggestions[currentIndex + 1].classList.add('keyboard-focus');
                                item.classList.remove('keyboard-focus');
                            }
                        } else if (e.key === 'ArrowUp') {
                            e.preventDefault();
                            if (currentIndex > 0) {
                                suggestions[currentIndex - 1].focus();
                                suggestions[currentIndex - 1].classList.add('keyboard-focus');
                                item.classList.remove('keyboard-focus');
                            } else {
                                // Go back to input field
                                const input = document.getElementById(field);
                                input.focus();
                                input.dataset.editing = 'true';
                                input.readOnly = false;
                                container.querySelectorAll('.suggestion-item').forEach(s => {
                                    s.classList.remove('keyboard-focus');
                                });
                            }
                        } else if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            item.click();
                        } else if (e.key === 'Escape') {
                            e.preventDefault();
                            this.hideInferenceSuggestions(field);
                            const input = document.getElementById(field);
                            input.focus();
                        }
                    });

                    // Focus handler
                    item.addEventListener('focus', () => {
                        container.querySelectorAll('.suggestion-item').forEach(s => {
                            s.classList.remove('keyboard-focus');
                        });
                        item.classList.add('keyboard-focus');
                    });
                    
                    container.appendChild(item);
                });
            }
            
            container.classList.add('active');
        },
        
        /**
         * Hide inference suggestions for a field
         * @param {string} field - Field name
         */
        hideInferenceSuggestions(field) {
            const loading = document.getElementById(`${field}-loading`);
            const suggestions = document.getElementById(`${field}-suggestions`);
            
            // Cancel any ongoing request
            if (State.inferenceAbortControllers[field]) {
                State.inferenceAbortControllers[field].abort();
                delete State.inferenceAbortControllers[field];
            }
            
            // Only manipulate elements if they exist
            if (loading) {
                loading.classList.remove('active');
            }
            if (suggestions) {
                suggestions.classList.remove('active');
                // Clean up keyboard focus
                suggestions.querySelectorAll('.suggestion-item').forEach(item => {
                    item.classList.remove('keyboard-focus');
                });
            }
            State.inferenceActive[field] = false;
        }
    };
})();
