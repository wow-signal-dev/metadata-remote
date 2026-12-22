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
 * Theme Toggle Module
 * Manages dark/light theme switching; the choice is remembered in localStorage
 */

(function() {
    'use strict';
    
    // Create namespace
    window.MetadataRemote = window.MetadataRemote || {};
    window.MetadataRemote.UI = window.MetadataRemote.UI || {};
    
    const ThemeToggle = {
        // Constants
        STORAGE_KEY: 'metadataRemote.theme',
        DARK_THEME: 'dark',
        LIGHT_THEME: 'light',
        
        // State
        currentTheme: null,
        toggleElement: null,
        checkboxElement: null,
        isInitialized: false,
        
        /**
         * Initialize the theme toggle module
         */
        init() {
            // Prevent double initialization
            if (this.isInitialized) {
                return;
            }
            
            this.isInitialized = true;
            
            // Get DOM elements
            this.toggleElement = document.querySelector('.theme-toggle');
            this.checkboxElement = document.getElementById('theme-switch');
            
            if (!this.checkboxElement) {
                console.error('Theme toggle checkbox not found');
                return;
            }
            
            // Load saved theme or default to dark
            this.loadTheme();
            
            // Set up event listeners
            this.setupEventListeners();
            
            // Apply theme
            this.applyTheme();
        },
        
        /**
         * Load theme from local storage
         */
        loadTheme() {
            try {
                const savedTheme = localStorage.getItem(this.STORAGE_KEY);
                this.currentTheme = savedTheme || this.DARK_THEME;
            } catch (e) {
                // Fallback if localStorage is not available
                this.currentTheme = this.DARK_THEME;
            }
        },
        
        /**
         * Save theme to local storage. The choice is kept across browser restarts,
         * and other open tabs follow it through the 'storage' event.
         */
        saveTheme() {
            try {
                localStorage.setItem(this.STORAGE_KEY, this.currentTheme);
            } catch (e) {
                // Fail silently if localStorage is not available
                console.warn('Unable to save theme preference:', e);
            }
        },
        
        /**
         * Apply the current theme to the document
         */
        applyTheme() {
            const root = document.documentElement;
            
            
            // Apply theme
            if (this.currentTheme === this.LIGHT_THEME) {
                root.setAttribute('data-theme', 'light');
                this.checkboxElement.checked = true;
                this.checkboxElement.setAttribute('aria-checked', 'true');
            } else {
                root.removeAttribute('data-theme');
                this.checkboxElement.checked = false;
                this.checkboxElement.setAttribute('aria-checked', 'false');
            }
            
            // Update logo. The page gives the addresses of both logos, each with the
            // version of its file (data-logo-dark, data-logo-light), so that the browser
            // can keep them; the plain addresses are for a page without them.
            const logo = document.getElementById('app-logo');
            if (logo) {
                const logoPath = this.currentTheme === this.LIGHT_THEME ? 
                    (logo.dataset.logoLight || '/static/mdrm-logo-light-theme.png') : 
                    (logo.dataset.logoDark || '/static/mdrm-logo-dark-theme.png');
                // Set only when it differs, or the browser would load the logo again
                if (logo.getAttribute('src') !== logoPath) {
                    logo.src = logoPath;
                }
            }
            
            // Update state
            if (window.MetadataRemote.State) {
                window.MetadataRemote.State.currentTheme = this.currentTheme;
            }
            
        },
        
        /**
         * Toggle between dark and light themes
         */
        toggleTheme() {
            
            // Switch theme
            this.currentTheme = this.currentTheme === this.DARK_THEME ? 
                              this.LIGHT_THEME : this.DARK_THEME;
            
            // Save and apply
            this.saveTheme();
            this.applyTheme();
            
            // Emit custom event
            const event = new CustomEvent('themeChanged', {
                detail: { theme: this.currentTheme }
            });
            document.dispatchEvent(event);
        },
        
        /**
         * Set up event listeners
         */
        setupEventListeners() {
            // Checkbox change event
            this.checkboxElement.addEventListener('change', () => {
                this.toggleTheme();
            });
            
            // Keyboard shortcut (Alt+T / Option+T on Mac)
            document.addEventListener('keydown', (e) => {
                // On some systems (particularly Mac), the Option/Alt key might be reported as metaKey
                const isAltT = (e.altKey || e.metaKey) && e.key.toLowerCase() === 't' && 
                              !e.ctrlKey && !e.shiftKey;
                
                if (isAltT) {
                    e.preventDefault();
                    this.toggleTheme();
                }
            });
            
            // Handle theme change in other tabs/windows
            window.addEventListener('storage', (e) => {
                if (e.key === this.STORAGE_KEY && e.newValue) {
                    this.currentTheme = e.newValue;
                    this.applyTheme();
                }
            });
        }
    };
    
    // Export to namespace
    window.MetadataRemote.UI.ThemeToggle = ThemeToggle;
})();