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
 * Mobile & Touch Support for Metadata Remote
 *
 * On narrow screens the three panes are shown one at a time (the CSS reads
 * body[data-mobile-pane]). This module owns that attribute:
 * - bottom tab bar switches panes
 * - tapping a folder that only contains files, or tapping a file, drills down
 * - the browser Back button / swipe-back steps back up one pane
 *
 * It also covers the touch gaps of the mouse-and-keyboard UI:
 * - long-press a folder to rename it (stands in for double-click)
 * - tapping a metadata field opens the on-screen keyboard on the first tap
 * - the tab bar gets out of the way while the on-screen keyboard is open
 */

(function() {
    // Create namespace if it doesn't exist
    window.MetadataRemote = window.MetadataRemote || {};
    window.MetadataRemote.UI = window.MetadataRemote.UI || {};

    const State = window.MetadataRemote.State;

    const PANES = ['folders', 'files', 'metadata'];
    const LONG_PRESS_MS = 550;
    const LONG_PRESS_MOVE_TOLERANCE = 10;
    // How long after a change of focus the layout stays as it is, so that a tap can finish
    const FOCUS_SETTLE_MS = 300;
    const mobileLayout = window.matchMedia('(max-width: 768px)');

    // Folder the user tapped last, waiting for its file list to arrive
    let pendingFolderPath = null;

    const Mobile = {
        init() {
            this.setupPaneNav();
            this.setupFolderLongPress(); // before setupDrillDown: it swallows the tap that ends a long-press
            this.setupDrillDown();
            this.setupBackNavigation();
            this.setupTapToEdit();
            this.setupKeyboardAwareness();
            this.setupFilesCount();
            this.setupThemeColor();
        },

        /**
         * @returns {boolean} True when the single-pane layout is active
         */
        isMobileLayout() {
            return mobileLayout.matches;
        },

        /**
         * @returns {string} The pane currently shown in the single-pane layout
         */
        getPane() {
            const pane = document.body.dataset.mobilePane;
            return PANES.includes(pane) ? pane : 'folders';
        },

        /**
         * Show a pane without touching the browser history
         * @param {string} pane - 'folders', 'files' or 'metadata'
         */
        showPane(pane) {
            if (!PANES.includes(pane)) return;
            document.body.dataset.mobilePane = pane;

            document.querySelectorAll('.mobile-nav-btn').forEach(btn => {
                const isActive = btn.dataset.pane === pane;
                btn.classList.toggle('active', isActive);
                if (isActive) {
                    btn.setAttribute('aria-current', 'true');
                } else {
                    btn.removeAttribute('aria-current');
                }
            });

            if (this.isMobileLayout()) {
                // Keep keyboard navigation pointed at the pane that is on screen
                State.focusedPane = pane;
            }
        },

        /**
         * Switch panes and keep the browser history in step, so that Back
         * always leads one pane up (metadata -> files -> folders)
         * @param {string} pane - 'folders', 'files' or 'metadata'
         */
        setPane(pane) {
            if (!PANES.includes(pane)) return;
            this.showPane(pane);

            if (!this.isMobileLayout()) return;

            const targetDepth = PANES.indexOf(pane);
            const currentDepth = this.historyDepth();
            if (targetDepth > currentDepth) {
                for (let depth = currentDepth + 1; depth <= targetDepth; depth++) {
                    history.pushState({ mdrmDepth: depth }, '');
                }
            } else if (targetDepth < currentDepth) {
                history.go(targetDepth - currentDepth);
            }
        },

        historyDepth() {
            const depth = history.state && history.state.mdrmDepth;
            return Number.isInteger(depth) && depth >= 0 && depth < PANES.length ? depth : 0;
        },

        setupPaneNav() {
            document.querySelectorAll('.mobile-nav-btn').forEach(btn => {
                btn.addEventListener('click', () => this.setPane(btn.dataset.pane));
            });

            // With a hardware keyboard, Tab moves between panes: follow it
            document.addEventListener('keydown', (e) => {
                if (e.key !== 'Tab' || !this.isMobileLayout()) return;
                setTimeout(() => {
                    const pane = State.focusedPane;
                    if (PANES.includes(pane) && pane !== this.getPane()) {
                        this.setPane(pane);
                        const paneElement = document.getElementById(`${pane}-pane`);
                        if (paneElement) paneElement.focus();
                    }
                }, 0);
            });
        },

        /**
         * Move to the next pane when a tap makes it the obvious next step
         */
        setupDrillDown() {
            const folderTree = document.getElementById('folder-tree');
            const fileList = document.getElementById('file-list');

            // Capture phase: tree items stop propagation of their own clicks
            folderTree.addEventListener('click', (e) => {
                const content = e.target.closest('.tree-item-content');
                if (!content || e.target.closest('.tree-rename-edit')) return;
                const item = content.closest('.tree-item');
                pendingFolderPath = item ? item.dataset.path : null;
            }, true);

            // A folder with files and no subfolders has nothing left to browse
            document.addEventListener('mdrm:files-loaded', async (e) => {
                const { path, count } = e.detail;
                if (path !== pendingFolderPath) return;
                pendingFolderPath = null;

                if (!this.isMobileLayout() || this.getPane() !== 'folders' || count === 0) return;

                // With "Include subfolders" on, the list already holds everything beneath
                // the folder: there is nothing left to browse into
                if (State.includeSubfolders) {
                    if (State.currentPath === path) this.setPane('files');
                    return;
                }

                // The row for the library root's own files ('') has nothing to browse into
                const hasSubfolders = path === '' ? false : await this.folderHasSubfolders(path);
                if (hasSubfolders === false && this.getPane() === 'folders' && State.currentPath === path) {
                    this.setPane('files');
                }
            });

            fileList.addEventListener('click', (e) => {
                if (!this.isMobileLayout()) return;
                if (e.target.closest('.play-button')) return;
                // In select mode a tap adds or removes the row; the tab bar leads to the metadata
                if (State.selectMode) return;
                if (e.target.closest('li[data-filepath]')) {
                    this.setPane('metadata');
                }
            });
        },

        /**
         * Whether a folder has subfolders. Its children are read whenever the
         * folder is tapped open, so wait for that answer.
         * @param {string} path - Folder path
         * @returns {Promise<boolean|null>} null when it could not be determined
         */
        async folderHasSubfolders(path) {
            for (let attempt = 0; attempt < 30; attempt++) {
                const children = State.treeData[path];
                const reading = window.MetadataRemote.Navigation.Tree.pendingChildren(path);
                if (children && !reading) return children.some(child => child.type === 'folder');
                // Not read yet, or being read again
                await (reading || new Promise(resolve => setTimeout(resolve, 50)));
            }
            return null;
        },

        setupBackNavigation() {
            // A reload keeps the old history entries but none of the app state:
            // rewind to the folders entry
            const staleDepth = this.historyDepth();
            if (staleDepth > 0) {
                history.go(-staleDepth);
            } else {
                history.replaceState({ mdrmDepth: 0 }, '');
            }

            window.addEventListener('popstate', () => {
                if (!this.isMobileLayout()) return;
                this.showPane(PANES[this.historyDepth()]);
            });
        },

        /**
         * Long-press a folder to rename it. The tree renames on double-click,
         * which touch screens do not reliably deliver.
         */
        setupFolderLongPress() {
            const folderTree = document.getElementById('folder-tree');
            let timer = null;
            let startX = 0;
            let startY = 0;
            let suppressClickUntil = 0;

            const cancel = () => {
                if (timer) {
                    clearTimeout(timer);
                    timer = null;
                }
            };

            folderTree.addEventListener('touchstart', (e) => {
                cancel();
                if (e.touches.length !== 1) return;
                const content = e.target.closest('.tree-item-content');
                if (!content || e.target.closest('.tree-rename-edit')) return;

                startX = e.touches[0].clientX;
                startY = e.touches[0].clientY;
                timer = setTimeout(() => {
                    timer = null;
                    // Swallow the tap that may follow when the finger lifts
                    suppressClickUntil = Date.now() + 1000;
                    if (navigator.vibrate) navigator.vibrate(10);
                    content.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }));
                }, LONG_PRESS_MS);
            }, { passive: true });

            folderTree.addEventListener('touchmove', (e) => {
                if (!timer) return;
                const touch = e.touches[0];
                if (Math.abs(touch.clientX - startX) > LONG_PRESS_MOVE_TOLERANCE ||
                    Math.abs(touch.clientY - startY) > LONG_PRESS_MOVE_TOLERANCE) {
                    cancel();
                }
            }, { passive: true });

            folderTree.addEventListener('touchend', cancel);
            folderTree.addEventListener('touchcancel', cancel);

            folderTree.addEventListener('click', (e) => {
                if (Date.now() < suppressClickUntil && !e.target.closest('.tree-rename-edit')) {
                    suppressClickUntil = 0;
                    e.stopImmediatePropagation();
                    e.preventDefault();
                }
            }, true);

            folderTree.addEventListener('contextmenu', (e) => {
                if (Date.now() < suppressClickUntil) {
                    e.preventDefault();
                }
            });
        },

        /**
         * Metadata fields are read-only until clicked. On-screen keyboards only
         * open for a field that is already editable when it receives focus, so
         * unlock the field as the finger goes down; the regular click handler
         * then puts it into edit mode as usual.
         */
        setupTapToEdit() {
            const tappableField = (target) => {
                if (!target || target.tagName !== 'INPUT' || target.type !== 'text') return false;
                return target.closest('.metadata') &&
                       target.dataset.editing === 'false' &&
                       !target.disabled &&
                       !target.classList.contains('oversized-field-input');
            };

            document.addEventListener('pointerdown', (e) => {
                if (e.pointerType === 'mouse') return;
                if (tappableField(e.target) && e.target.readOnly) {
                    e.target.readOnly = false;
                    e.target.dataset.touchUnlocked = 'true';
                }
            }, true);

            // The touch turned into a scroll: lock the field again
            document.addEventListener('pointercancel', (e) => {
                const target = e.target;
                if (target && target.dataset && target.dataset.touchUnlocked === 'true') {
                    delete target.dataset.touchUnlocked;
                    if (target.dataset.editing === 'false' && document.activeElement !== target) {
                        target.readOnly = true;
                    }
                }
            }, true);

            document.addEventListener('pointerup', (e) => {
                if (e.target && e.target.dataset) {
                    delete e.target.dataset.touchUnlocked;
                }
            }, true);
        },

        /**
         * Flag the body while the on-screen keyboard is open so the CSS can
         * give the space of the tab bar back to the form.
         *
         * A tap on a button takes the focus from the field between its mousedown
         * and its click. If the tab bar came back at that moment, the button could
         * move from under the finger and the click would miss it: when the focus
         * moves, the flag is looked at again only after the tap is over.
         */
        setupKeyboardAwareness() {
            const viewport = window.visualViewport;
            if (!viewport) return;

            let baselineWidth = viewport.width;
            let baselineHeight = viewport.height;

            const update = () => {
                if (viewport.width !== baselineWidth) {
                    // Rotation or window resize: start over
                    baselineWidth = viewport.width;
                    baselineHeight = viewport.height;
                }
                baselineHeight = Math.max(baselineHeight, viewport.height);

                const active = document.activeElement;
                const isTyping = !!active && (
                    active.tagName === 'TEXTAREA' ||
                    (active.tagName === 'INPUT' && active.type === 'text') ||
                    active.isContentEditable
                );
                const keyboardOpen = isTyping && baselineHeight - viewport.height > 150;
                document.body.classList.toggle('keyboard-open', keyboardOpen);
            };

            let focusTimer = null;
            const updateAfterTap = () => {
                clearTimeout(focusTimer);
                focusTimer = setTimeout(update, FOCUS_SETTLE_MS);
            };

            viewport.addEventListener('resize', update);
            document.addEventListener('focusin', updateAfterTap);
            document.addEventListener('focusout', updateAfterTap);
        },

        /**
         * The tab bar shows the file count of the files pane header on the "Files"
         * tab and, with several files selected, their number on the "Metadata" tab:
         * the list and the pane that edits the selection are never on screen together.
         */
        setupFilesCount() {
            const source = document.getElementById('file-count');
            const target = document.getElementById('mobile-files-count');
            const selectedTarget = document.getElementById('mobile-selected-count');
            if (!source || !target) return;

            const update = () => {
                // "(8)"; with a selection "(3 of 8)" in this layout, "(8, 3 selected)" in the wide one
                const total = /^\((?:\d+ of )?(\d+)[,)]/.exec(source.textContent.trim());
                target.textContent = total && (State.currentPath !== '' || State.rootHasAudio)
                    ? `(${Number(total[1]).toLocaleString('en-US')})` : '';
                if (selectedTarget) {
                    const selected = State.selectedFiles.length;
                    selectedTarget.textContent = selected > 1 ? `(${selected.toLocaleString('en-US')})` : '';
                }
            };
            new MutationObserver(update).observe(source, { childList: true, characterData: true, subtree: true });
            document.addEventListener('mdrm:selection-changed', update);
            update();
        },

        /**
         * Keep the browser chrome colour in step with the theme
         */
        setupThemeColor() {
            const meta = document.getElementById('theme-color-meta');
            if (!meta) return;

            const update = () => {
                const isLight = document.documentElement.getAttribute('data-theme') === 'light';
                meta.setAttribute('content', isLight ? '#e8e2c5' : '#1a1a1a');
            };
            new MutationObserver(update).observe(document.documentElement, {
                attributes: true,
                attributeFilter: ['data-theme']
            });
            update();
        }
    };

    window.MetadataRemote.UI.Mobile = Mobile;

    document.addEventListener('DOMContentLoaded', () => Mobile.init());
})();
