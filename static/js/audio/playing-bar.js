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
 * Playing Bar for Metadata Remote (1.4.0)
 *
 * The bar that is shown while a file is loaded in the audio player, playing or paused:
 * play / pause, the file's name, the position with a scrubber, the length, the volume
 * and a button that stops playback and takes the bar away.
 *
 * The bar keeps no playback state of its own. What it shows is read from the audio
 * element and from State.currentlyPlayingFile each time the element raises an event;
 * starting and stopping stay with Audio.Player (audio/player.js).
 *
 * Where it is: in the three-pane layout the last child of the Files pane, under the
 * list; in the single-pane layout (up to 768px) directly above the tab bar, outside the
 * panes. The element is built here and moved when the layout changes.
 */

(function() {
    // Create namespace if it doesn't exist
    window.MetadataRemote = window.MetadataRemote || {};
    window.MetadataRemote.Audio = window.MetadataRemote.Audio || {};
    
    // Create shortcuts
    const State = window.MetadataRemote.State;
    const Player = window.MetadataRemote.Audio.Player;
    
    const mobileLayout = window.matchMedia('(max-width: 768px)');
    const VOLUME_KEY = 'metadataRemote.volume';
    const SEEK_STEP = 5;            // seconds for ArrowLeft / ArrowRight
    const SEEK_STEP_LARGE = 30;     // with Shift
    const VOLUME_STEP = 0.05;
    const KEY_SEEK_DELAY = 200;     // ms after the last seek key before the position is asked for
    
    let audio = null;
    let bar = null;
    const el = {};                  // the bar's parts
    
    // A position that is shown in place of the audio element's: while the scrubber is
    // dragged, while seek keys are being pressed, and from a seek until it has arrived
    let dragPosition = null;
    let keyPosition = null;
    let pendingSeek = null;
    let keySeekTimer = null;
    let focusBefore = null;         // what had the focus before the keyboard went into the bar
    let shownPath = null;
    
    const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
    
    /**
     * Seconds as m:ss, or h:mm:ss from one hour
     * @param {number} seconds
     * @returns {string}
     */
    function formatTime(seconds) {
        if (!isFinite(seconds) || seconds < 0) seconds = 0;
        const whole = Math.floor(seconds);
        const s = String(whole % 60).padStart(2, '0');
        const m = Math.floor(whole / 60) % 60;
        const h = Math.floor(whole / 3600);
        return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
    }
    
    /**
     * A slider: a rail with a fill and a thumb that are drawn here, over a real
     * <input type="range"> that carries the role, the values and the keyboard focus.
     * The pointer is handled on the wrapper (see dragSlider), not by the input, so
     * that a click does not take the focus and a drag can be previewed.
     */
    function makeSlider(className, label) {
        const wrap = document.createElement('div');
        wrap.className = `playing-bar-slider ${className}`;
        wrap.innerHTML = '<div class="playing-bar-rail"><div class="playing-bar-fill"></div></div><div class="playing-bar-thumb"></div>';
        const input = document.createElement('input');
        input.type = 'range';
        input.tabIndex = -1;
        input.setAttribute('aria-label', label);
        wrap.appendChild(input);
        return {
            wrap,
            input,
            rail: wrap.firstChild,
            setFraction(fraction) {
                wrap.style.setProperty('--fraction', String(clamp(fraction || 0, 0, 1)));
            }
        };
    }
    
    /**
     * Follow the pointer on a slider, for mouse, touch and pen alike.
     * @param {Object} slider - From makeSlider
     * @param {Object} handlers - enabled(): boolean; move(fraction); end(fraction|null),
     *        null when the drag was cancelled (a touch the browser took over)
     */
    function dragSlider(slider, handlers) {
        let pointer = null;
        const fractionAt = (e) => {
            const rect = slider.rail.getBoundingClientRect();
            return rect.width > 0 ? clamp((e.clientX - rect.left) / rect.width, 0, 1) : 0;
        };
        const finish = (e, cancelled) => {
            if (pointer === null || e.pointerId !== pointer) return;
            pointer = null;
            slider.wrap.classList.remove('dragging');
            handlers.end(cancelled ? null : fractionAt(e));
        };
        slider.wrap.addEventListener('pointerdown', (e) => {
            if (pointer !== null || (e.pointerType === 'mouse' && e.button !== 0) || !handlers.enabled()) return;
            pointer = e.pointerId;
            try { slider.wrap.setPointerCapture(e.pointerId); } catch (err) { /* pointer already gone */ }
            slider.wrap.classList.add('dragging');
            handlers.move(fractionAt(e));
        });
        slider.wrap.addEventListener('pointermove', (e) => {
            if (pointer !== null && e.pointerId === pointer) handlers.move(fractionAt(e));
        });
        slider.wrap.addEventListener('pointerup', (e) => finish(e, false));
        slider.wrap.addEventListener('pointercancel', (e) => finish(e, true));
    }
    
    const PlayingBar = {
        /**
         * Build the bar, put it in its place and follow the audio element
         */
        init() {
            audio = document.getElementById('audio-player');
            if (!audio || bar) return;
            
            this.build();
            this.place();
            if (mobileLayout.addEventListener) {
                mobileLayout.addEventListener('change', () => this.place());
            } else if (mobileLayout.addListener) {
                mobileLayout.addListener(() => this.place());  // Safari before 14
            }
            
            this.restoreVolume();
            this.setupAudioEvents();
            this.setupPointer();
            this.setupKeyboard();
            this.setupMediaSession();
            this.sync();
        },
        
        /**
         * Create the bar's elements
         */
        build() {
            bar = document.createElement('div');
            bar.id = 'playing-bar';
            bar.className = 'playing-bar';
            bar.hidden = true;
            bar.setAttribute('role', 'group');
            bar.setAttribute('aria-label', 'Playing bar');
            
            const inner = document.createElement('div');
            inner.className = 'playing-bar-inner';
            
            el.toggle = document.createElement('button');
            el.toggle.type = 'button';
            el.toggle.className = 'play-button playing-bar-toggle';
            el.toggle.tabIndex = -1;
            el.toggle.innerHTML = '<span class="play-icon" aria-hidden="true">▶</span><span class="pause-icon" aria-hidden="true">❚❚</span><span class="play-spinner"></span>';
            
            el.name = document.createElement('span');
            el.name.className = 'playing-bar-name';
            
            el.elapsed = document.createElement('span');
            el.elapsed.className = 'playing-bar-time playing-bar-elapsed';
            
            el.seek = makeSlider('playing-bar-seek', 'Position');
            el.seek.input.min = '0';
            el.seek.input.step = 'any';
            
            el.duration = document.createElement('span');
            el.duration.className = 'playing-bar-time playing-bar-duration';
            
            el.mute = document.createElement('button');
            el.mute.type = 'button';
            el.mute.className = 'playing-bar-icon playing-bar-mute';
            el.mute.tabIndex = -1;
            
            el.volume = makeSlider('playing-bar-volume', 'Volume');
            el.volume.input.min = '0';
            el.volume.input.max = '100';
            el.volume.input.step = '5';
            
            el.close = document.createElement('button');
            el.close.type = 'button';
            el.close.className = 'playing-bar-icon playing-bar-close';
            el.close.tabIndex = -1;
            el.close.textContent = '✕';
            el.close.title = 'Stop and close (Esc in the bar)';
            el.close.setAttribute('aria-label', 'Stop and close');
            
            inner.append(el.toggle, el.name, el.elapsed, el.seek.wrap, el.duration, el.mute, el.volume.wrap, el.close);
            bar.appendChild(inner);
        },
        
        /**
         * Put the bar where the layout has it: above the tab bar in the single-pane
         * layout, at the bottom of the Files pane otherwise. Moving the element does
         * not touch the audio element, so playback goes on through a resize or a
         * rotation; the keyboard focus, which a moved element loses, is given back.
         */
        place() {
            const nav = document.getElementById('mobile-nav');
            const files = document.getElementById('files-pane');
            const parent = mobileLayout.matches && nav ? nav.parentNode : files;
            if (!parent) return;
            const hadFocus = bar.contains(document.activeElement);
            if (parent === files) {
                if (bar.parentNode !== files || bar.nextSibling) files.appendChild(bar);
            } else if (bar.nextSibling !== nav) {
                parent.insertBefore(bar, nav);
            }
            if (hadFocus) el.seek.input.focus({ preventScroll: true });
        },
        
        // =============================
        // What the bar shows
        // =============================
        
        setupAudioEvents() {
            const sync = () => this.sync();
            ['loadstart', 'loadedmetadata', 'durationchange', 'timeupdate', 'progress', 'canplay', 'waiting',
                'playing', 'seeking', 'volumechange'].forEach(type => audio.addEventListener(type, sync));
            
            // The rows of the file list follow a pause or a start made from the bar
            ['play', 'pause'].forEach(type => audio.addEventListener(type, () => {
                Player.syncPlayButtons();
                this.sync();
            }));
            
            audio.addEventListener('seeked', () => {
                pendingSeek = null;
                this.sync();
            });
            
            // Audio.Player stops playback in its own listeners for these events, and
            // they may run after this one: look again when they have run
            ['ended', 'error', 'emptied'].forEach(type => audio.addEventListener(type, () => {
                pendingSeek = null;
                setTimeout(sync, 0);
            }));
            
            document.addEventListener('mdrm:playback-renamed', sync);
            
            // The state of the file on disk is noted when its stream has begun to load
            // and compared after every write of the app (see Player.checkStream)
            audio.addEventListener('loadedmetadata', () => Player.noteStream());
            document.addEventListener('mdrm:library-written', () => Player.checkStream());
        },
        
        /**
         * Whether the position can be changed: the length is known, and the file is
         * not converted while it plays
         */
        canSeek() {
            return !!State.currentlyPlayingFile && isFinite(audio.duration) && audio.duration > 0
                && !Player.isTranscoded(State.currentlyPlayingFile);
        },
        
        /**
         * The position to show, in seconds
         */
        position() {
            if (dragPosition !== null) return dragPosition;
            if (keyPosition !== null) return keyPosition;
            if (pendingSeek !== null) return pendingSeek;
            if (Player.resumeAt !== null) return Player.resumeAt;
            return audio.currentTime || 0;
        },
        
        /**
         * Bring the bar in line with the audio element and the playing file
         */
        sync() {
            const path = State.currentlyPlayingFile;
            if (!path) {
                if (!bar.hidden) this.hide();
                return;
            }
            
            if (path !== shownPath) {
                shownPath = path;
                dragPosition = keyPosition = pendingSeek = null;
                const name = path.split('/').pop();
                el.name.textContent = name;
                el.name.title = path;
                bar.setAttribute('aria-label', `Playing: ${name}`);
                this.updateMediaSession(path);
            }
            if (bar.hidden) {
                bar.hidden = false;
                document.body.classList.add('playing-bar-shown');
            }
            
            const paused = audio.paused;
            const loading = !paused && (audio.readyState < 3 || Player.resumeAt !== null);
            el.toggle.classList.toggle('playing', !paused && !loading);
            el.toggle.classList.toggle('loading', loading);
            const action = paused ? 'Play' : 'Pause';
            el.toggle.title = `${action} (Space)`;
            el.toggle.setAttribute('aria-label', action);
            
            const duration = isFinite(audio.duration) && audio.duration > 0 ? audio.duration : null;
            const position = duration === null ? this.position() : Math.min(this.position(), duration);
            const canSeek = this.canSeek();
            el.elapsed.textContent = formatTime(position);
            el.duration.textContent = duration === null ? '' : formatTime(duration);
            el.duration.classList.toggle('unknown', duration === null);
            
            el.seek.setFraction(duration === null ? 0 : position / duration);
            el.seek.wrap.classList.toggle('disabled', !canSeek);
            el.seek.wrap.classList.toggle('no-length', duration === null);
            el.seek.wrap.title = canSeek ? ''
                : Player.isTranscoded(path) ? 'WavPack is converted while it plays: the position cannot be changed'
                : 'The length of this file is not known yet';
            const input = el.seek.input;
            input.max = String(duration === null ? 0 : duration);
            input.value = String(position);
            input.setAttribute('aria-valuetext', duration === null
                ? formatTime(position) : `${formatTime(position)} of ${formatTime(duration)}`);
            if (canSeek) {
                input.removeAttribute('aria-disabled');
            } else {
                input.setAttribute('aria-disabled', 'true');
            }
            
            const silent = audio.muted || audio.volume === 0;
            el.mute.textContent = silent ? '🔇' : '🔊';
            el.mute.title = silent ? 'Sound on (M in the bar)' : 'Mute (M in the bar)';
            el.mute.setAttribute('aria-label', 'Mute');
            el.mute.setAttribute('aria-pressed', silent ? 'true' : 'false');
            el.volume.setFraction(audio.muted ? 0 : audio.volume);
            el.volume.input.value = String(Math.round((audio.muted ? 0 : audio.volume) * 100));
            el.volume.input.setAttribute('aria-valuetext', `${Math.round((audio.muted ? 0 : audio.volume) * 100)}%`);
            el.volume.wrap.title = `Volume ${Math.round(audio.volume * 100)}% (+ and - in the bar)`;
            
            this.updateMediaPosition(duration, position);
        },
        
        /**
         * Take the bar away (nothing is loaded any more)
         */
        hide() {
            if (bar.contains(document.activeElement)) this.leave();
            bar.hidden = true;
            document.body.classList.remove('playing-bar-shown');
            shownPath = null;
            dragPosition = keyPosition = pendingSeek = null;
            clearTimeout(keySeekTimer);
            this.updateMediaSession(null);
        },
        
        // =============================
        // Actions
        // =============================
        
        toggle() {
            Player.pauseOrResume();
        },
        
        stop() {
            Player.stopPlayback();
            this.sync();
        },
        
        /**
         * Go to a position, with one request
         * @param {number} seconds
         */
        seekTo(seconds) {
            if (!this.canSeek()) return;
            // Not to the very end: WebKit ends a file there even when it is paused, and the bar would go
            const target = clamp(seconds, 0, Math.max(0, audio.duration - 0.25));
            pendingSeek = target;
            audio.currentTime = target;
            this.sync();
        },
        
        /**
         * Move the position by some seconds from the keyboard. The bar shows the new
         * position at once; the audio element is asked for it when no further key has
         * come for a moment, so that a held key does not send a request per repeat.
         * @param {number} delta - Seconds, negative for back
         */
        seekBy(delta) {
            if (!this.canSeek()) return;
            keyPosition = clamp(this.position() + delta, 0, audio.duration);
            clearTimeout(keySeekTimer);
            keySeekTimer = setTimeout(() => {
                const target = keyPosition;
                keyPosition = null;
                if (target !== null) this.seekTo(target);
            }, KEY_SEEK_DELAY);
            this.sync();
        },
        
        /**
         * Set the volume and remember it
         * @param {number} level - 0 to 1
         */
        setVolume(level) {
            const volume = clamp(Math.round(level * 100) / 100, 0, 1);
            audio.volume = volume;
            audio.muted = false;
            try {
                localStorage.setItem(VOLUME_KEY, String(volume));
            } catch (err) { /* storage not available: the level lasts until the page is closed */ }
        },
        
        toggleMute() {
            if (!audio.muted && audio.volume === 0) {
                this.setVolume(0.5);
            } else {
                audio.muted = !audio.muted;
            }
        },
        
        /**
         * Set the volume that was chosen the last time, as the theme is restored
         */
        restoreVolume() {
            try {
                const stored = parseFloat(localStorage.getItem(VOLUME_KEY));
                if (stored >= 0 && stored <= 1) audio.volume = stored;
            } catch (err) { /* storage not available */ }
        },
        
        // =============================
        // Mouse and touch
        // =============================
        
        setupPointer() {
            // A press in the bar does not take the keyboard focus: the keyboard stays in
            // the pane it is in, and a field that is being typed in stays in editing.
            // Clicks end here; they open, select and close nothing outside the bar.
            bar.addEventListener('mousedown', (e) => {
                e.preventDefault();
                e.stopPropagation();
            });
            ['click', 'dblclick', 'contextmenu'].forEach(type => bar.addEventListener(type, (e) => {
                e.stopPropagation();
                if (type === 'contextmenu') e.preventDefault();
            }));
            
            el.toggle.addEventListener('click', () => this.toggle());
            el.close.addEventListener('click', () => this.stop());
            el.mute.addEventListener('click', () => this.toggleMute());
            
            // The scrubber shows the position under the pointer while it is dragged
            // and asks for it once, when the pointer is released
            dragSlider(el.seek, {
                enabled: () => this.canSeek(),
                move: (fraction) => {
                    dragPosition = fraction * audio.duration;
                    this.sync();
                },
                end: (fraction) => {
                    dragPosition = null;
                    if (fraction !== null && this.canSeek()) {
                        this.seekTo(fraction * audio.duration);
                    } else {
                        this.sync();
                    }
                }
            });
            
            dragSlider(el.volume, {
                enabled: () => true,
                move: (fraction) => this.setVolume(fraction),
                end: (fraction) => { if (fraction !== null) this.setVolume(fraction); }
            });
            
            // Changes made to the inputs themselves (assistive technology)
            el.seek.input.addEventListener('input', () => {
                if (this.canSeek()) this.seekTo(parseFloat(el.seek.input.value));
            });
            el.volume.input.addEventListener('input', () => this.setVolume(parseFloat(el.volume.input.value) / 100));
        },
        
        // =============================
        // Keyboard
        // =============================
        
        /**
         * Whether the keyboard is in the bar
         */
        hasFocus() {
            return !!bar && bar.contains(document.activeElement);
        },
        
        /**
         * Move the keyboard into the bar (on the scrubber, the bar's one stop)
         */
        enter() {
            if (bar.hidden) return;
            focusBefore = document.activeElement;
            el.seek.input.focus({ preventScroll: true });
        },
        
        /**
         * Give the keyboard back to where it was before enter()
         */
        leave() {
            const target = focusBefore && focusBefore !== document.body && document.contains(focusBefore)
                ? focusBefore : null;
            focusBefore = null;
            if (target) {
                target.focus({ preventScroll: true });
            } else if (document.activeElement && bar.contains(document.activeElement)) {
                document.activeElement.blur();
            }
        },
        
        /**
         * Whether the keyboard is at the end of the Files list (or the list is empty),
         * from where ArrowDown leads into the bar
         */
        atEndOfFiles() {
            if (State.focusedPane !== 'files') return false;
            const Mobile = window.MetadataRemote.UI && window.MetadataRemote.UI.Mobile;
            if (Mobile && Mobile.isMobileLayout() && Mobile.getPane() !== 'files') return false;
            const rows = Array.from(document.querySelectorAll('#file-list li:not([aria-hidden="true"])'))
                .filter(item => item.dataset.filepath);
            return rows.length === 0 || rows[rows.length - 1] === State.selectedListItem;
        },
        
        /**
         * Whether a key press belongs to nobody else: nothing is being typed, no
         * button, field or menu has the focus, no box is open
         */
        keyIsFree(e) {
            // The lists give the focus to the pane or to the row the keyboard is on
            const target = e.target;
            const inList = target.closest && target.closest('#folder-tree, #file-list')
                && !/^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test(target.tagName) && !target.isContentEditable;
            if (target !== document.body && target !== document.documentElement
                && target.id !== 'folders-pane' && target.id !== 'files-pane' && !inList) return false;
            if (State.helpBoxOpen || State.sortDropdownActive || State.editingFolder) return false;
            const StateMachine = window.MetadataRemote.Navigation && window.MetadataRemote.Navigation.StateMachine;
            if (StateMachine && StateMachine.getState() !== StateMachine.States.NORMAL) return false;
            const Modal = window.MetadataRemote.Metadata && window.MetadataRemote.Metadata.FieldEditModal;
            if (Modal && Modal.isOpen && Modal.isOpen()) return false;
            return true;
        },
        
        setupKeyboard() {
            // Keys while the keyboard is in the bar. They end here, so that the lists
            // and the form do not also act on them; Tab and key combinations go on.
            bar.addEventListener('keydown', (e) => {
                if (e.ctrlKey || e.metaKey || e.altKey || e.key === 'Tab' || e.key === '?') return;
                e.stopPropagation();
                let handled = true;
                switch (e.key) {
                    case ' ':
                    case 'Enter':
                        if (!e.repeat) this.toggle();
                        break;
                    case 'ArrowLeft':
                        this.seekBy(e.shiftKey ? -SEEK_STEP_LARGE : -SEEK_STEP);
                        break;
                    case 'ArrowRight':
                        this.seekBy(e.shiftKey ? SEEK_STEP_LARGE : SEEK_STEP);
                        break;
                    case 'Home':
                        if (this.canSeek()) { keyPosition = null; clearTimeout(keySeekTimer); this.seekTo(0); }
                        break;
                    case 'm':
                    case 'M':
                        if (!e.repeat) this.toggleMute();
                        break;
                    case '+':
                    case '=':
                        this.setVolume((audio.muted ? 0 : audio.volume) + VOLUME_STEP);
                        break;
                    case '-':
                    case '_':
                        this.setVolume((audio.muted ? 0 : audio.volume) - VOLUME_STEP);
                        break;
                    case 'ArrowUp':
                        this.leave();
                        break;
                    case 'Escape':
                        this.stop();
                        break;
                    case 'ArrowDown':
                    case 'End':
                    case 'PageUp':
                    case 'PageDown':
                        break;  // no meaning here, and none for the range input either
                    default:
                        handled = false;
                }
                if (handled) e.preventDefault();
            });
            
            // Keys while the keyboard is in a list or nowhere: Space, ArrowLeft and
            // ArrowRight have no other meaning there. Capture phase, before the router.
            document.addEventListener('keydown', (e) => {
                if (!bar || bar.hidden || e.ctrlKey || e.metaKey || e.altKey) return;
                if (bar.contains(e.target) || !this.keyIsFree(e)) return;
                if (e.key === ' ' && !e.shiftKey) {
                    if (!e.repeat) this.toggle();
                } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
                    const step = e.shiftKey ? SEEK_STEP_LARGE : SEEK_STEP;
                    this.seekBy(e.key === 'ArrowLeft' ? -step : step);
                } else if (e.key === 'ArrowDown' && !e.shiftKey && !e.repeat && this.atEndOfFiles()) {
                    this.enter();
                } else {
                    return;
                }
                e.preventDefault();
                e.stopPropagation();
            }, true);
        },
        
        // =============================
        // Media keys and lock screen (where the browser has navigator.mediaSession)
        // =============================
        
        setupMediaSession() {
            if (!('mediaSession' in navigator)) return;
            const handlers = {
                play: () => { if (audio.paused) this.toggle(); },
                pause: () => { if (!audio.paused) this.toggle(); },
                stop: () => this.stop(),
                seekbackward: (details) => this.seekTo(this.position() - ((details && details.seekOffset) || SEEK_STEP)),
                seekforward: (details) => this.seekTo(this.position() + ((details && details.seekOffset) || SEEK_STEP)),
                seekto: (details) => { if (details && typeof details.seekTime === 'number') this.seekTo(details.seekTime); }
            };
            Object.keys(handlers).forEach(action => {
                try {
                    navigator.mediaSession.setActionHandler(action, handlers[action]);
                } catch (err) { /* an action this browser does not know */ }
            });
        },
        
        updateMediaSession(path) {
            if (!('mediaSession' in navigator)) return;
            try {
                if (path && window.MediaMetadata) {
                    const parts = path.split('/');
                    const name = parts.pop();
                    navigator.mediaSession.metadata = new MediaMetadata({ title: name, album: parts.pop() || '' });
                } else {
                    navigator.mediaSession.metadata = null;
                }
            } catch (err) { /* left as it was */ }
        },
        
        updateMediaPosition(duration, position) {
            if (!('mediaSession' in navigator)) return;
            try {
                navigator.mediaSession.playbackState = audio.paused ? 'paused' : 'playing';
                if (duration !== null && navigator.mediaSession.setPositionState) {
                    navigator.mediaSession.setPositionState({ duration, position: clamp(position, 0, duration), playbackRate: audio.playbackRate || 1 });
                }
            } catch (err) { /* left as it was */ }
        }
    };
    
    window.MetadataRemote.Audio.PlayingBar = PlayingBar;
    
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => PlayingBar.init());
    } else {
        PlayingBar.init();
    }
})();
