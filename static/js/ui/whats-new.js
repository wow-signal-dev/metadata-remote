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
 * What's New Module
 *
 * A dialog with the main changes of a release. Its text is in templates/index.html
 * (#whats-new-box), and the release it describes is that element's data-release
 * attribute, as "major.minor".
 *
 * The dialog opens by itself once per browser: when the page is loaded and the
 * release this browser last saw (kept in localStorage) is older than data-release,
 * or nothing was kept yet. Closing it stores data-release. A patch release leaves
 * data-release alone and so shows nothing. The "What's new" button in the help box
 * opens it at any time.
 *
 * Nothing is fetched: the text comes with the page.
 */

(function() {
    'use strict';

    window.MetadataRemote = window.MetadataRemote || {};
    window.MetadataRemote.UI = window.MetadataRemote.UI || {};

    const STORAGE_KEY = 'metadataRemote.whatsNewSeen';

    /** "1.4" or "1.4.0" as [1, 4]; null for anything else */
    function parseRelease(text) {
        const match = /^(\d+)\.(\d+)/.exec(text || '');
        return match ? [Number(match[1]), Number(match[2])] : null;
    }

    function isOlder(a, b) {
        return a[0] < b[0] || (a[0] === b[0] && a[1] < b[1]);
    }

    const WhatsNew = {
        overlay: null,
        box: null,
        release: null,          // [major, minor] the text describes
        previousFocus: null,
        isInitialized: false,

        init() {
            if (this.isInitialized) return;
            this.overlay = document.getElementById('whats-new-overlay');
            this.box = document.getElementById('whats-new-box');
            if (!this.overlay || !this.box) return;
            this.isInitialized = true;
            this.release = parseRelease(this.box.dataset.release);

            this.overlay.addEventListener('click', () => this.close());
            document.getElementById('whats-new-close').addEventListener('click', () => this.close());
            document.getElementById('whats-new-ok').addEventListener('click', () => this.close());

            const helpLink = document.getElementById('help-whats-new');
            if (helpLink) {
                helpLink.addEventListener('click', () => {
                    if (window.MetadataRemote.hideHelp) window.MetadataRemote.hideHelp();
                    this.open();
                });
            }

            // On window, capture phase: before every key handler of the app, which
            // are on document. While the dialog is open no key reaches them.
            window.addEventListener('keydown', (e) => this.handleKey(e), true);

            if (this.shouldShow()) this.open();
        },

        /**
         * True when this browser has not seen the release the text describes.
         * False when nothing can be kept in this browser: the dialog would come
         * back on every load.
         */
        shouldShow() {
            if (!this.release) return false;
            let stored;
            try {
                stored = localStorage.getItem(STORAGE_KEY);
                localStorage.setItem(STORAGE_KEY + '.test', '1');
                localStorage.removeItem(STORAGE_KEY + '.test');
            } catch (e) {
                return false;
            }
            const seen = parseRelease(stored);
            return !seen || isOlder(seen, this.release);
        },

        isOpen() {
            return !!this.box && this.box.classList.contains('active');
        },

        open() {
            if (!this.box || this.isOpen()) return;
            this.previousFocus = document.activeElement;
            this.overlay.hidden = false;
            this.box.hidden = false;
            this.overlay.classList.add('active');
            this.box.classList.add('active');
            this.box.scrollTop = 0;
            document.getElementById('whats-new-ok').focus();
        },

        close() {
            if (!this.isOpen()) return;
            const focusWasInside = this.box.contains(document.activeElement);
            this.overlay.classList.remove('active');
            this.box.classList.remove('active');
            this.overlay.hidden = true;
            this.box.hidden = true;

            if (this.release) {
                try {
                    const seen = parseRelease(localStorage.getItem(STORAGE_KEY));
                    if (!seen || isOlder(seen, this.release)) {
                        localStorage.setItem(STORAGE_KEY, this.release.join('.'));
                    }
                } catch (e) {
                    // Nothing can be kept in this browser
                }
            }

            // Back to where the keyboard was, unless the app moved the focus meanwhile
            const previous = this.previousFocus;
            this.previousFocus = null;
            if (focusWasInside && previous && previous !== document.body && document.contains(previous)) {
                previous.focus();
            }
        },

        handleKey(e) {
            if (!this.isOpen()) return;
            e.stopPropagation();
            // Shortcuts of the browser (reload, find, zoom) stay with the browser
            if (e.ctrlKey || e.metaKey || e.altKey) return;

            const active = document.activeElement;
            if (e.key === 'Escape') {
                e.preventDefault();
                this.close();
            } else if (e.key === 'Enter' || e.key === ' ') {
                // On the link to the release notes the browser does its own thing
                if (active && active.tagName === 'A' && this.box.contains(active)) return;
                e.preventDefault();
                this.close();
            } else if (e.key === 'Tab') {
                // The focus stays in the dialog
                const stops = [...this.box.querySelectorAll('a[href], button')];
                const at = stops.indexOf(active);
                const next = at < 0
                    ? stops.length - 1
                    : (at + (e.shiftKey ? -1 : 1) + stops.length) % stops.length;
                e.preventDefault();
                stops[next].focus();
            } else if (!this.box.contains(active)) {
                // The app took the focus while the dialog was open: nothing is typed
                // or moved behind it. Inside the dialog the arrow keys scroll it.
                e.preventDefault();
            }
        }
    };

    window.MetadataRemote.UI.WhatsNew = WhatsNew;
})();
