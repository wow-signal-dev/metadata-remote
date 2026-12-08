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
 * Library Refresh for Metadata Remote
 *
 * The server reads the disk on every request; what goes stale is the page. This
 * module makes the page follow changes that another program made to the library
 * (a file manager, a downloader, a copy over the network):
 * - when the tab becomes visible or the window gets the focus again, and
 * - when the refresh button in the header of the folders pane is pressed,
 * the folder tree (the top level and the folders whose subfolders are on screen)
 * and the file list that is shown are read again and what changed is merged in.
 * Expanding a folder reads its subfolders again by itself (Navigation.Tree).
 *
 * A refresh never loads the metadata pane anew, never stops playback of a file
 * that is still there, and does not touch the page when nothing changed. Its
 * requests are sent one after the other: the server answers one request at a
 * time, and a save must not wait behind a burst of them.
 */

(function() {
    // Create namespace if it doesn't exist
    window.MetadataRemote = window.MetadataRemote || {};
    window.MetadataRemote.Navigation = window.MetadataRemote.Navigation || {};

    const State = window.MetadataRemote.State;
    const UIUtils = window.MetadataRemote.UI.Utilities;

    // The least time between the end of one refresh and a refresh nobody asked for
    const AUTO_INTERVAL_MS = 5000;
    // The most expanded folders a refresh nobody asked for reads besides the top level
    const AUTO_TREE_LEVELS = 25;
    // The button shows that it is working for at least this long
    const MIN_BUSY_MS = 400;

    let running = null;      // The refresh under way (a promise), or null
    let queued = false;      // The button was pressed while a refresh was under way
    let lastEnd = 0;         // When the last refresh ended
    let treeBehind = false;  // A refresh left the tree alone (folder search, rename in progress)

    const Refresh = {
        // The least time between two refreshes nobody asked for, in milliseconds
        minInterval: AUTO_INTERVAL_MS,
        
        init() {
            // The tab is shown again, the window is used again, the page comes back
            // from the browser's back-forward cache
            document.addEventListener('visibilitychange', () => {
                if (document.visibilityState === 'visible') this.auto();
            });
            window.addEventListener('focus', (e) => {
                if (e.target === window) this.auto();
            });
            window.addEventListener('pageshow', (e) => {
                if (e.persisted) this.auto();
            });

            const button = document.getElementById('folders-refresh-btn');
            if (button) {
                button.addEventListener('click', () => {
                    State.focusedPane = 'folders';
                    this.manual();
                });
            }
            
            // The folders filter was emptied: the tree is shown again (Navigation.Tree
            // draws it on this same event). Bring it up to date if a refresh left it alone.
            const filterInput = document.getElementById('folders-filter-input');
            if (filterInput) {
                filterInput.addEventListener('input', () => {
                    if (!filterInput.value.trim()) setTimeout(() => this.searchEnded(), 0);
                });
            }
        },

        /**
         * A refresh nobody asked for. Not while one is under way, not within a few
         * seconds of the last one (switching windows quickly must not send a burst
         * of requests), not before the page has its first tree.
         * @returns {Promise|null}
         */
        auto() {
            if (running || document.visibilityState !== 'visible') return null;
            if (Date.now() - lastEnd < this.minInterval) return null;
            if (!State.treeData['']) return null;
            return this.run(false);
        },

        /**
         * The refresh button. While a refresh is under way, one more follows it,
         * however often the button is pressed.
         * @returns {Promise}
         */
        manual() {
            if (running) {
                queued = true;
                return running;
            }
            return this.run(true);
        },

        /**
         * The folder search is over. Read the tree if a refresh left it alone meanwhile.
         */
        searchEnded() {
            if (!treeBehind || running || State.folderSearch) return;
            this.run(false, true);
        },

        /**
         * Read the tree and the file list again and merge what changed.
         * Announces 'mdrm:refreshed' when done, with what it did.
         * @param {boolean} manual - The user asked for it
         * @param {boolean} [treeOnly] - Leave the file list alone
         * @returns {Promise}
         */
        async run(manual, treeOnly) {
            const button = document.getElementById('folders-refresh-btn');
            const started = Date.now();
            const detail = {
                manual, requests: 0, treeChanged: false, filesChanged: false,
                foldersSkipped: 0, filesSkipped: false, error: null
            };

            const work = (async () => {
                if (manual && button) {
                    button.classList.add('refreshing');
                    button.setAttribute('aria-busy', 'true');
                }
                try {
                    const Tree = window.MetadataRemote.Navigation.Tree;
                    const Files = window.MetadataRemote.Files.Manager;

                    if (State.folderSearch || State.foldersFilter.trim()) {
                        // The search result is a tree of its own, and searching walks the
                        // whole library: only when asked for
                        treeBehind = true;
                        if (manual) {
                            detail.requests++;
                            detail.treeChanged = await Tree.refreshFolderSearch();
                        }
                    } else {
                        const tree = await Tree.refreshLevels({ limit: manual ? undefined : AUTO_TREE_LEVELS });
                        detail.requests += tree.requests;
                        detail.treeChanged = tree.changed;
                        detail.foldersSkipped = tree.skipped;
                        treeBehind = tree.deferred;
                    }

                    if (!treeOnly) {
                        const files = await Files.refreshFiles({ manual });
                        detail.requests += files.requests;
                        detail.filesChanged = files.changed;
                        detail.filesSkipped = files.skipped;
                    }
                } catch (err) {
                    detail.error = (err && err.message) || 'Error';
                    console.error('Error refreshing the library view:', err);
                    if (manual) {
                        UIUtils.showStatus(`Could not refresh: ${detail.error}`, 'error');
                    }
                }
                if (manual && button) {
                    const left = MIN_BUSY_MS - (Date.now() - started);
                    if (left > 0) await new Promise(resolve => setTimeout(resolve, left));
                    button.classList.remove('refreshing');
                    button.removeAttribute('aria-busy');
                }
            })();

            running = work;
            await work;
            running = null;
            lastEnd = Date.now();
            document.dispatchEvent(new CustomEvent('mdrm:refreshed', { detail }));

            if (queued) {
                queued = false;
                return this.run(true);
            }
        }
    };

    window.MetadataRemote.Navigation.Refresh = Refresh;

    document.addEventListener('DOMContentLoaded', () => Refresh.init());
})();
