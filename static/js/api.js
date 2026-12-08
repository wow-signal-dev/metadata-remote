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
 * API Communication Layer for Metadata Remote
 * Handles all HTTP requests to the backend
 */

// Create namespace if it doesn't exist
window.MetadataRemote = window.MetadataRemote || {};

// API module
window.MetadataRemote.API = {
    /**
     * Make an API call with centralized error handling
     * @param {string} url - The API endpoint
     * @param {Object} options - Fetch options
     * @returns {Promise} Response data
     */
    async call(url, options = {}) {
        let response;
        try {
            response = await fetch(url, options);
        } catch (error) {
            // fetch() only rejects when no response arrived (server unreachable, request aborted)
            console.error(`API error for ${url}:`, error);
            if (error.name === 'AbortError') {
                throw error;
            }
            const networkError = new Error('Network error');
            networkError.isNetworkError = true;
            throw networkError;
        }
        
        if (!response.ok) {
            // The body carries the server's message when it is JSON; a proxy or crash page is not
            let data = null;
            try {
                data = await response.json();
            } catch (parseError) {
                data = null;
            }
            const error = new Error(
                (data && (data.message || data.error)) || `Request failed (${response.status})`
            );
            error.status = response.status;
            error.data = data;
            console.error(`API error for ${url}:`, error);
            throw error;
        }
        
        return await response.json();
    },
    
    // Tree and folder operations
    async loadTree() {
        return this.call('/tree/');
    },
    
    async loadTreeChildren(path) {
        return this.call(`/tree/${encodeURIComponent(path)}`);
    },
    
    async searchFolders(query) {
        return this.call(`/tree-search?q=${encodeURIComponent(query)}`);
    },
    
    async loadFiles(folderPath, recursive = false) {
        // recursive: also the files of every folder beneath it (each with its 'folder')
        return this.call(`/files/${encodeURIComponent(folderPath)}${recursive ? '?recursive=1' : ''}`);
    },
    
    // File operations
    async renameFile(oldPath, newName) {
        return this.call('/rename', {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({
                oldPath: oldPath,
                newName: newName
            })
        });
    },
    
    async renameFolder(oldPath, newName) {
        return this.call('/rename-folder', {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({
                oldPath: oldPath,
                newName: newName
            })
        });
    },
    
    // Metadata operations
    async getMetadata(filepath) {
        return this.call(`/metadata/${encodeURIComponent(filepath)}`);
    },
    
    async setMetadata(filepath, data) {
        return this.call(`/metadata/${encodeURIComponent(filepath)}`, {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify(data)
        });
    },
    
    // Batch operations
    async applyArtToFolder(folderPath, art) {
        return this.call('/apply-art-to-folder', {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({
                folderPath: folderPath,
                art: art
            })
        });
    },
    
    async applyFieldToFolder(folderPath, field, value) {
        return this.call('/apply-field-to-folder', {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({
                folderPath: folderPath,
                field: field,
                value: value
            })
        });
    },
    
    // Inference operations
    // History operations
    async loadHistory() {
        return this.call('/history');
    },
    
    async getHistoryAction(actionId) {
        return this.call(`/history/${actionId}`);
    },
    
    async undoAction(actionId) {
        return this.call(`/history/${actionId}/undo`, {
            method: 'POST'
        });
    },
    
    async redoAction(actionId) {
        return this.call(`/history/${actionId}/redo`, {
            method: 'POST'
        });
    },
    
    async clearHistory() {
        return this.call('/history/clear', {
            method: 'POST'
        });
    },
    
    // Delete metadata field
    async deleteMetadataField(filepath, fieldId) {
        const url = `/metadata/${encodeURIComponent(filepath)}/${fieldId.replace(/\//g, '__')}`;
        return this.call(url, {
            method: 'DELETE'
        });
    },
    
    // Delete metadata field from entire folder
    async deleteFieldFromFolder(folderPath, fieldId) {
        return this.call('/delete-field-from-folder', {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({
                folderPath: folderPath,
                fieldId: fieldId
            })
        });
    },
    
    // Create new metadata field
    async createField(filepath, fieldName, fieldValue) {
        return this.call('/metadata/create-field', {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({
                filepath: filepath,
                field_name: fieldName,
                field_value: fieldValue
            })
        });
    },
    
    // Fetch an image from a web address through the server; answers with the image as a data URL
    async getImageFromUrl(imageUrl) {
        return this.call('/image-from-url', {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({ url: imageUrl })
        });
    }
};
