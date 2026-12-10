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
 * Audio Player Management for Metadata Remote
 * Handles audio playback controls and state
 */

(function() {
    // Create namespace if it doesn't exist
    window.MetadataRemote = window.MetadataRemote || {};
    window.MetadataRemote.Audio = window.MetadataRemote.Audio || {};
    
    // Create shortcuts
    const State = window.MetadataRemote.State;
    const UIUtils = window.MetadataRemote.UI.Utilities;
    
    window.MetadataRemote.Audio.Player = {
        audioPlayer: null,
        
        /**
         * Initialize the audio player
         * @param {HTMLAudioElement} audioElement - The audio element from the DOM
         */
        init(audioElement) {
            this.audioPlayer = audioElement;
            this.setupEventListeners();
        },
        
        /**
         * Set up audio player event listeners
         */
        setupEventListeners() {
            this.audioPlayer.addEventListener('ended', () => this.stopPlayback());
            this.audioPlayer.addEventListener('error', (e) => {
                // Only show error if we're actually trying to play something
                if (State.currentlyPlayingFile && this.audioPlayer.src) {
                    console.error('Audio playback error:', e);
                    if (this.recover()) return;  // once: the stream is asked for again
                    this.stopPlayback(); UIUtils.showStatus('Error playing audio file', 'error');
                }
            });
        },
        
        /**
         * Toggle playback for a file
         * @param {string} filepath - Path to the audio file
         * @param {HTMLElement} button - The play button element
         */
        togglePlayback(filepath, button) {
            // Safety check - prevent WMA playback
            if (filepath.toLowerCase().endsWith('.wma')) {
                console.warn('WMA playback attempted but blocked');
                return;
            }
            
            if (State.currentlyPlayingFile === filepath) {
                // The file of the playing bar again: pause it, or go on where it was paused
                this.pauseOrResume();
            } else {
                this.stopPlayback();
                State.currentlyPlayingFile = filepath;
                
                button.classList.add('loading');
                button.classList.remove('playing');
                
                // Check if it's a WavPack file
                const isWavPack = filepath.toLowerCase().endsWith('.wv');
                const streamUrl = isWavPack 
                    ? `/stream/wav/${encodeURIComponent(filepath)}`
                    : `/stream/${encodeURIComponent(filepath)}`;
                
                this.audioPlayer.src = streamUrl;
                this.audioPlayer.play()
                    .then(() => {
                        // The file list may have been rebuilt while the track was loading,
                        // so mark the row by its path instead of the button passed in
                        button.classList.remove('loading');
                        this.syncPlayButtons();
                    })
                    .catch(err => {
                        button.classList.remove('loading');
                        // A start that was replaced, stopped or paused before the track
                        // began is not a failure; playFailed() tells the two apart
                        this.playFailed(err);
                    });
            }
        },
        
        /**
         * Show the playing state on the row of the track that is playing, and on no other.
         * Called after the file list is rebuilt (filter, sort, reload), which creates new buttons.
         */
        syncPlayButtons() {
            const current = this.audioPlayer ? State.currentlyPlayingFile : null;
            const paused = current !== null && this.audioPlayer.paused;
            document.querySelectorAll('#file-list li').forEach(li => {
                const button = li.querySelector('.play-button');
                if (button) {
                    const mine = current !== null && li.dataset.filepath === current;
                    button.classList.toggle('playing', mine && !paused);
                    button.classList.toggle('paused', mine && paused);  // the bar's file, at rest
                }
            });
        },
        
        /**
         * Stop all playback
         */
        stopPlayback() {
            if (!this.audioPlayer.paused) {
                this.audioPlayer.pause();
            }
            this.unload();
            State.currentlyPlayingFile = null;
            document.querySelectorAll('.play-button.playing, .play-button.paused').forEach(btn => {
                btn.classList.remove('playing', 'paused');
            });
            document.querySelectorAll('.play-button.loading').forEach(btn => {
                btn.classList.remove('loading');
            });
        },
        
        // =============================
        // Added with the playing bar (1.4.0). The bar itself is audio/playing-bar.js;
        // it follows the audio element's events and calls the methods below.
        // =============================
        
        /** Position to show while a stream is asked for again (see reload); null otherwise */
        resumeAt: null,
        /** When the stream was last asked for again after an error */
        lastRecovery: 0,
        
        /**
         * Address of the stream of a file
         * @param {string} filepath - Path of the file in the library
         * @returns {string}
         */
        streamUrl(filepath) {
            return this.isTranscoded(filepath)
                ? `/stream/wav/${encodeURIComponent(filepath)}`
                : `/stream/${encodeURIComponent(filepath)}`;
        },
        
        /**
         * Whether a file is converted while it plays (WavPack). Such a stream has no
         * ranges: its position cannot be changed, and it cannot be asked for again
         * from the middle.
         */
        isTranscoded(filepath) {
            return !!filepath && filepath.toLowerCase().endsWith('.wv');
        },
        
        /**
         * Take the stream away from the audio element. Removing the attribute raises
         * no error event (an empty src does, and Firefox logs "Invalid URI" for it).
         */
        unload() {
            this.resumeAt = null;
            this.audioPlayer.removeAttribute('src');
            this.audioPlayer.load();
        },
        
        /**
         * Pause the loaded file, or go on from where it was paused
         */
        pauseOrResume() {
            if (!State.currentlyPlayingFile) return;
            if (this.audioPlayer.paused) {
                this.audioPlayer.play().catch(err => this.playFailed(err));
            } else {
                this.audioPlayer.pause();
            }
        },
        
        /**
         * A play() promise was rejected. Stops playback and reports it, unless the
         * start was only interrupted (AbortError: another file was started, playback
         * was stopped or paused while the track was loading) or the error event has
         * already stopped and reported it.
         * @param {Error} err
         * @returns {boolean} Whether it was a failure
         */
        playFailed(err) {
            if (err && err.name === 'AbortError') return false;
            if (!State.currentlyPlayingFile) return false;
            console.error('Error playing audio:', err);
            this.stopPlayback();
            UIUtils.showStatus('Error playing audio file', 'error');
            return true;
        },
        
        /**
         * Ask for the stream of the loaded file again and go on at a position, playing
         * or paused as before. Used when the file's address changed (a rename) and
         * when the stream failed in the middle of the file.
         * @param {number} position - Seconds
         */
        reload(position) {
            const audio = this.audioPlayer;
            const filepath = State.currentlyPlayingFile;
            if (!filepath) return;
            const wasPaused = audio.paused;
            this.resumeAt = position;
            const restore = () => {
                audio.removeEventListener('loadedmetadata', restore);
                if (State.currentlyPlayingFile !== filepath || this.resumeAt === null) return;
                this.resumeAt = null;
                if (position > 0) audio.currentTime = position;
            };
            audio.addEventListener('loadedmetadata', restore);
            audio.src = this.streamUrl(filepath);
            if (wasPaused) {
                audio.load();
            } else {
                audio.play().catch(err => this.playFailed(err));
            }
        },
        
        /**
         * The stream failed after the file had begun to play: the file was written to
         * while it played (a save or an undo moves its audio data), or the connection
         * was lost. The stream is asked for again at the position reached, once; a
         * second error within ten seconds is a failure.
         * @returns {boolean} Whether the stream was asked for again
         */
        recover() {
            const filepath = State.currentlyPlayingFile;
            const position = this.resumeAt !== null ? this.resumeAt : this.audioPlayer.currentTime;
            if (!filepath || this.isTranscoded(filepath) || !(position > 0)) return false;
            if (Date.now() - this.lastRecovery < 10000) return false;
            this.lastRecovery = Date.now();
            this.reload(position);
            return true;
        },
        
        /** What the server said about the loaded file when its stream was last looked at (see noteStream) */
        streamTag: null,
        
        /**
         * Ask the server for the state of the loaded file (a HEAD request: its ETag
         * changes with the file's date and size)
         * @returns {Promise<{filepath: string, tag: string}|null>} null when it could not be read
         */
        async readStreamTag() {
            const filepath = State.currentlyPlayingFile;
            if (!filepath || this.isTranscoded(filepath)) return null;
            try {
                const response = await fetch(this.streamUrl(filepath), { method: 'HEAD' });
                const tag = response.ok
                    ? (response.headers.get('ETag') || `${response.headers.get('Last-Modified')} ${response.headers.get('Content-Length')}`)
                    : null;
                return tag && State.currentlyPlayingFile === filepath ? { filepath, tag } : null;
            } catch (err) {
                return null;
            }
        },
        
        /**
         * Remember the state of the loaded file. Called when a stream has begun to load.
         */
        async noteStream() {
            this.streamTag = null;
            const read = await this.readStreamTag();
            if (read) this.streamTag = read;
        },
        
        /**
         * The app has written to the library. If the loaded file changed on disk (a
         * save, an album art change, an undo or a redo that touched it), its audio
         * data may have moved in the file; the browsers play on from what they hold
         * and from the old offsets, without an error. The stream is then asked for
         * again at the position reached, so that what follows is read from the file
         * as it is now.
         */
        async checkStream() {
            const read = await this.readStreamTag();
            if (!read) return;
            const known = this.streamTag;
            this.streamTag = read;
            if (known && known.filepath === read.filepath && known.tag !== read.tag) {
                this.reload(this.resumeAt !== null ? this.resumeAt : this.audioPlayer.currentTime);
            }
        },
        
        /**
         * A file or a folder was renamed in the app. If the loaded file is that file
         * or lies in that folder, it is known under its new path from now on, and its
         * stream is asked for again under the new address: the old one answers 404
         * to the next range request. A converted stream (WavPack) is one request that
         * is already under way; it is left alone.
         * @param {string} oldPath
         * @param {string} newPath
         * @param {boolean} isFolder
         */
        pathChanged(oldPath, newPath, isFolder) {
            const current = State.currentlyPlayingFile;
            if (!current) return;
            let renamed = null;
            if (!isFolder && current === oldPath) {
                renamed = newPath;
            } else if (isFolder && current.startsWith(oldPath + '/')) {
                renamed = newPath + current.substring(oldPath.length);
            }
            if (renamed === null) return;
            State.currentlyPlayingFile = renamed;
            if (!this.isTranscoded(renamed)) {
                this.reload(this.resumeAt !== null ? this.resumeAt : this.audioPlayer.currentTime);
            }
            this.syncPlayButtons();
            document.dispatchEvent(new CustomEvent('mdrm:playback-renamed', { detail: { oldPath: current, newPath: renamed } }));
        }
    };
})();
