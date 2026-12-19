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
 * UI Utility Functions for Metadata Remote
 * General UI helpers and formatting utilities
 */

(function() {
    // Create namespace if it doesn't exist
    window.MetadataRemote = window.MetadataRemote || {};
    window.MetadataRemote.UI = window.MetadataRemote.UI || {};
    
    window.MetadataRemote.UI.Utilities = {
        /**
         * Show status message (legacy function - kept for compatibility)
         * @param {string} message - Status message
         * @param {string} type - Status type
         */
        showStatus(message, type) {
            // Legacy function - kept for compatibility but hidden - status is now hidden by CSS
            const status = document.getElementById('status');
            if (status) {
                status.textContent = message;
                status.className = `status ${type}`;
            }
            
            // For errors, also show an alert since the status element is hidden
            if (type === 'error') {
                alert(`Error: ${message}`);
            }
        },
    
        /**
         * Summarise the response of a folder-wide operation.
         * The backend answers 'success' when every file was written and 'partial'
         * when some were written and others failed; both mean files were changed.
         * @param {Object} result - Response with status, filesUpdated and errors
         * @param {string} verb - Start of the message, e.g. 'Applied to'
         * @returns {{ok: boolean, partial: boolean, type: string, message: string}}
         */
        describeFolderResult(result, verb = 'Applied to') {
            const partial = result.status === 'partial';
            const ok = result.status === 'success' || partial;
            const updated = result.filesUpdated || 0;
            const failed = (result.errors || []).length;
            
            if (partial) {
                console.warn('Folder operation finished with errors:', result.errors);
            }
            
            return {
                ok,
                partial,
                type: partial ? 'warning' : 'success',
                message: partial
                    ? `${verb} ${updated} files, ${failed} failed`
                    : `${verb} ${updated} files!`
            };
        },
    
        /**
         * Hide status message (legacy function - kept for compatibility)
         */
        hideStatus() {
            // Legacy function - kept for compatibility
            const status = document.getElementById('status');
            status.style.display = 'none';
        },
    
        /**
         * Enable or disable all form inputs and buttons
         * @param {boolean} enabled - Whether to enable or disable
         * @param {boolean} [paneOnly] - Only the buttons of the metadata pane and of the
         *     long-field editor. For reading a file into the pane: that happens at every
         *     step through the file list, and the buttons of the folders and files panes,
         *     the tab bar of the phone layout and the help box have no part in it. A
         *     click or a key press on one of them while it is switched off is lost.
         */
        setFormEnabled(enabled, paneOnly = false) {
            const inputs = document.querySelectorAll('#metadata-form input');
            const buttons = document.querySelectorAll(paneOnly ? '.metadata button, .field-edit-btn' : 'button');
            
            inputs.forEach(input => input.disabled = !enabled);
            buttons.forEach(button => {
                // Skip history panel buttons
                if (button.classList.contains('history-btn') || 
                    button.classList.contains('history-clear-btn')) {
                    return;
                }
                if (!button.classList.contains('btn-status') || !button.classList.contains('processing')) {
                    // Don't re-enable buttons that are disabled due to format restrictions
                    if (enabled && button.title && button.title.includes('does not support embedded album art')) {
                        return; // Skip re-enabling this button
                    }
                    // Nor the album art buttons of a selection that is too large for album art
                    if (enabled && button.dataset.artRefused) {
                        return;
                    }
                    button.disabled = !enabled;
                }
            });
        },
    
        /**
         * Get emoji icon for file format
         * @param {string} filename - The filename
         * @returns {string} Emoji character
         */
        getFormatEmoji(filename) {
            const ext = filename.split('.').pop().toLowerCase();
            const FORMAT_EMOJIS = {
                'mp3': '🎵',
                'flac': '💿',
                'm4a': '🎶',
                'm4b': '📚',
                'wav': '🌊',
                'wma': '🪟',
                'wv': '📦',
                'ogg': '🎼',
                'opus': '🎹'
            };
            return FORMAT_EMOJIS[ext] || '🎵';
        },
    
        /**
         * Get format badge HTML with visual indicators
         * @param {string} filename - The filename
         * @returns {string} HTML string for format badge
         */
        getFormatBadge(filename) {
            const ext = filename.split('.').pop().toUpperCase();
            const lossless = ['FLAC', 'WAV', 'WV', 'OGG', 'OPUS'];
            const limitedMetadata = ['WAV', 'WV'];
            const noAlbumArt = ['WAV', 'WV'];
            
            const isLossless = lossless.includes(ext);
            const hasLimitations = limitedMetadata.includes(ext) || noAlbumArt.includes(ext);
            
            // Check for audiobook format
            const isAudiobook = ext === 'M4B';
            
            let badgeHtml = `<span style="
                font-size: 0.7rem;
                padding: 0.2rem 0.4rem;
                border-radius: 4px;
                background: ${isAudiobook ? 'rgba(139, 92, 246, 0.2)' : (isLossless ? 'rgba(74, 222, 128, 0.2)' : 'rgba(255, 169, 77, 0.2)')};
                color: ${isAudiobook ? '#8b5cf6' : (isLossless ? '#4ade80' : '#ffa94d')};
                margin-left: 0.5rem;
                font-weight: 500;
            ">${ext}</span>`;
            
            if (hasLimitations) {
                const limitations = [];
                if (limitedMetadata.includes(ext)) {
                    limitations.push('limited metadata');
                }
                if (noAlbumArt.includes(ext)) {
                    limitations.push('no album art');
                }
                
                badgeHtml += `<span style="
                    font-size: 0.65rem;
                    padding: 0.15rem 0.3rem;
                    border-radius: 4px;
                    background: rgba(255, 107, 107, 0.2);
                    color: #ff6b6b;
                    margin-left: 0.3rem;
                    font-weight: 400;
                " title="${limitations.join(', ')}">⚠</span>`;
            }
            
            return badgeHtml;
        },
        
        /**
         * Change the rows of a scrolling list without the rows on screen moving: the
         * first row in view is where it was afterwards, whatever was added or removed
         * above it. A list scrolled to its top stays at its top.
         * @param {HTMLElement} scroller - The scrolling element
         * @param {string} rowSelector - Selector of the rows inside it
         * @param {Function} keyOf - Row element -> text that names the row (the rows may be drawn anew)
         * @param {Function} change - Makes the change
         */
        keepScrollPosition(scroller, rowSelector, keyOf, change) {
            if (!scroller || scroller.scrollTop === 0) {
                change();
                return;
            }
            const scrollTop = scroller.scrollTop;
            const edge = scroller.getBoundingClientRect().top;
            let key = null;
            let top = 0;
            for (const row of scroller.querySelectorAll(rowSelector)) {
                const box = row.getBoundingClientRect();
                if (box.height > 0 && box.bottom > edge) {
                    key = keyOf(row);
                    top = box.top;
                    break;
                }
            }
            
            change();
            
            const row = key === null ? null
                : Array.from(scroller.querySelectorAll(rowSelector)).find(candidate => keyOf(candidate) === key);
            if (row) {
                scroller.scrollTop += row.getBoundingClientRect().top - top;
            } else {
                scroller.scrollTop = scrollTop;
            }
        }
    };
})();
