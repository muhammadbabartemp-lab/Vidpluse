/**
 * VidRush - Caption Studio Editor
 * Loads the actual generated video, overlays real-time caption preview on canvas,
 * syncs captions to video playback time.
 */

document.addEventListener('DOMContentLoaded', () => {
    Auth.init();
    if (!Auth.requireAuth()) return;
    Editor.init();
});

const Editor = {
    videoId: null,
    video: null,
    scenes: [], // Holds our local timeline scenes state
    currentPreset: null,
    presets: [],
    canvas: null,
    ctx: null,
    videoEl: null,
    audioEl: null,
    rafId: null,
    isDraftMode: true,
    playbackRate: 1.0,
    imageCache: new Map(),
    videoCache: new Map(),
    segments: [],   // subtitle segments from VTT
    customPreset: {
        font_family: 'Impact',
        font_size: 72,
        font_weight: 'bold',
        font_color: '#FFFFFF',
        stroke_color: '#000000',
        stroke_width: 4,
        shadow_color: 'rgba(0,0,0,0.8)',
        shadow_blur: 10,
        highlight_color: '#FFD700',
        highlight_stroke: '#FF6600',
        animation: 'pop',
        position: 'bottom-center',
        uppercase: false,
    },
    pollInterval: null,

    async init() {
        const params  = new URLSearchParams(window.location.search);
        this.videoId  = params.get('video_id') || params.get('id');

        this.canvas   = document.getElementById('caption-overlay');
        this.ctx      = this.canvas?.getContext('2d');
        this.videoEl  = document.getElementById('preview-video');
        this.imgEl    = document.getElementById('preview-image');
        this.audioEl  = document.getElementById('preview-audio');

        if (!this.videoId) {
            this.showError('No video ID specified. Please open this page from My Videos.');
            return;
        }

        this.bindControls();

        // Global spacebar shortcut for play/pause
        window.addEventListener('keydown', (e) => {
            if (e.code === 'Space' && !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) {
                e.preventDefault();
                this.togglePlay();
            }
        });

        // Build custom selects first so that syncControlsFromPreset can update them
        ['ctrl-font-family', 'ctrl-font-weight', 'ctrl-animation', 'ctrl-position', 'ctrl-safe-zone', 'ctrl-border-style'].forEach(id => {
            const el = document.getElementById(id);
            if (el) this.buildCustomSelect(el);
        });

        // Load video data first, then load presets (so this.video is populated when renderPresetGallery runs)
        await this.loadVideo();
        await this.loadPresets();

        // Start canvas render loop synced to video / audio
        this.startRenderLoop();
    },

    showLoading(show) {
        const el = document.getElementById('video-loading');
        if (el) el.style.display = show ? 'flex' : 'none';
    },

    showError(msg) {
        const el = document.getElementById('video-error');
        const msgEl = document.getElementById('video-error-msg');
        if (el) el.style.display = 'block';
        if (msgEl) msgEl.textContent = msg || 'Video not available';
        this.showLoading(false);
    },

    async loadPresets() {
        try {
            const data = await apiGet('/api/presets.php');
            this.presets = data.presets || [];
            this.renderPresetGallery();
        } catch(e) {
            console.warn('Presets load error:', e);
        }
    },

    preloadSceneImages() {
        if (!this.scenes) return;
        this.scenes.forEach(scene => {
            const thumbUrl = scene.thumb_url ? resolveUrl(scene.thumb_url) : (scene.image_url ? resolveUrl(scene.image_url) : null);
            if (thumbUrl && !thumbUrl.toLowerCase().includes('.mp4') && !this.imageCache.has(thumbUrl)) {
                const img = new Image();
                img.crossOrigin = 'anonymous';
                img.onload = () => this.renderCaption();
                img.src = thumbUrl;
                this.imageCache.set(thumbUrl, img);
            }
        });
    },

    async loadVideo() {
        this.showLoading(true);
        try {
            const data = await apiGet(`/api/status.php?video_id=${this.videoId}`);
            // Populate our local scenes state and normalize continuous timestamps (ZERO initial gap)
            let curOffset = 0;
            this.scenes = (data.timeline_data || []).map((s, idx) => {
                const dur = (parseFloat(s.duration) > 0) ? parseFloat(s.duration) : (parseFloat(s.actual_audio_duration) > 0 ? parseFloat(s.actual_audio_duration) : 5.0);
                const startTime = idx === 0 ? 0.0 : curOffset;
                const endTime = startTime + dur;
                curOffset = endTime;
                return {
                    ...s,
                    duration: dur,
                    start_time: startTime,
                    end_time: endTime
                };
            });
            this.video = data.video;
            this.defaultImageProvider = data.default_image_provider || 'brave';

            document.getElementById('editor-video-title').textContent =
                this.video.title || this.video.topic || 'Caption Studio';

            // Preload scene images for instant 60fps canvas drawing
            this.preloadSceneImages();

            this.isDraftMode = true;

            const modeBadge = document.getElementById('player-mode-badge');
            if (modeBadge) {
                modeBadge.textContent = '🎨 LIVE STUDIO PREVIEW';
                modeBadge.style.color = 'var(--primary)';
                modeBadge.style.borderColor = 'rgba(190,255,0,0.3)';
                modeBadge.style.background = 'rgba(190,255,0,0.12)';
            }

            // Set canvas dimensions based on video aspect ratio
            if (this.video?.aspect_ratio === '9:16') {
                this.canvas.width  = 1080;
                this.canvas.height = 1920;
            } else if (this.video?.aspect_ratio === '1:1') {
                this.canvas.width  = 1080;
                this.canvas.height = 1080;
            } else {
                this.canvas.width  = 1920;
                this.canvas.height = 1080;
            }

            // Load clean combined audio for synchronized playback
            const audioUrl = data.combined_audio_url || `/videos/${this.videoId}/combined_audio.mp3`;
            this.audioEl.src = resolveUrl(audioUrl) + '?t=' + Date.now();
            this.audioEl.load();

            // ---- Load VTT subtitles ----
            if (data.subtitle_urls?.vtt) {
                try {
                    await this.loadSubtitles(resolveUrl(data.subtitle_urls.vtt));
                } catch (subErr) {
                    console.warn('Failed to load subtitles track:', subErr);
                }
            }
            if (!this.segments || this.segments.length === 0) {
                this.segments = this.rebuildSubtitlesFromScenes();
            }

            // Restore & Apply initial playback speed
            if (this.video && this.video.voice_speed) {
                this.playbackRate = parseFloat(this.video.voice_speed) || 1.0;
            }
            this.setPlaybackSpeed(this.playbackRate, false);

            // Render all UI elements and hide loading immediately so user can edit & play!
            this.buildTimeline();
            this.renderScenesList();
            this.showLoading(false);

            // Paint initial canvas frame immediately
            this.renderCaption();

        } catch(e) {
            this.showError('Failed to load video: ' + e.message);
        }
    },

    setPlaybackSpeed(speed, showToast = true) {
        const rate = Math.max(0.25, Math.min(4.0, parseFloat(speed) || 1.0));
        this.playbackRate = rate;

        if (this.videoEl) {
            this.videoEl.playbackRate = rate;
            this.videoEl.defaultPlaybackRate = rate;
        }
        if (this.audioEl) {
            this.audioEl.playbackRate = rate;
            this.audioEl.defaultPlaybackRate = rate;
        }

        // Sync Transport bar select
        const playerSelect = document.getElementById('player-speed-select');
        if (playerSelect) {
            playerSelect.value = rate.toString();
        }

        // Sync Left Sidebar Audio Tab select
        const ctrlSelect = document.getElementById('ctrl-video-speed');
        if (ctrlSelect) {
            ctrlSelect.value = rate.toString();
        }

        // Sync Speed Label text
        const speedLabel = document.getElementById('ctrl-speed-label');
        if (speedLabel) {
            speedLabel.textContent = rate.toFixed(2) + 'x';
        }

        if (showToast && typeof Toast !== 'undefined') {
            Toast.info(`⚡ Video speed set to ${rate.toFixed(2)}x`);
        }
    },

    getCurrentTime() {
        if (this.isDraftMode) {
            if (this.audioEl && !isNaN(this.audioEl.currentTime) && this.audioEl.currentTime > 0) {
                return this.audioEl.currentTime;
            }
            return this.draftCurrentTime || 0;
        }
        return this.videoEl ? (this.videoEl.currentTime || 0) : 0;
    },

    getTotalDuration() {
        if (this.isDraftMode) {
            if (this.audioEl && this.audioEl.duration && !isNaN(this.audioEl.duration) && this.audioEl.duration > 0) {
                return this.audioEl.duration;
            }
            if (this.scenes && this.scenes.length > 0) {
                const totalSceneDur = this.scenes.reduce((acc, s) => {
                    const d = (parseFloat(s.duration) > 0) ? parseFloat(s.duration) : (parseFloat(s.actual_audio_duration) > 0 ? parseFloat(s.actual_audio_duration) : 5.0);
                    return acc + d;
                }, 0);
                if (totalSceneDur > 0) return totalSceneDur;
            }
        } else {
            if (this.videoEl && this.videoEl.duration && !isNaN(this.videoEl.duration) && this.videoEl.duration > 0) {
                return this.videoEl.duration;
            }
        }
        return parseFloat(this.video?.duration || 0) || 60;
    },

    isPlaying() {
        if (this.isDraftMode) {
            const audioPlaying = this.audioEl ? (!this.audioEl.paused && !this.audioEl.ended) : false;
            return audioPlaying || (this.draftIsPlaying === true);
        }
        return this.videoEl ? (!this.videoEl.paused && !this.videoEl.ended) : false;
    },

    togglePlay() {
        const centerPlayBtn = document.getElementById('canvas-play-center-btn');
        const transportPlayIcon = document.getElementById('transport-play-icon');

        if (this.isPlaying()) {
            this.draftIsPlaying = false;
            if (this.audioEl) this.audioEl.pause();
            if (this.videoEl && !this.videoEl.paused) this.videoEl.pause();
            if (centerPlayBtn) centerPlayBtn.style.display = 'flex';
            if (transportPlayIcon) transportPlayIcon.setAttribute('data-lucide', 'play');
        } else {
            this.draftIsPlaying = true;
            this.draftLastTick = performance.now();
            if (this.audioEl) {
                this.audioEl.play().catch(e => {
                    console.warn('Audio play prevented or unavailable, playing canvas clock timer:', e);
                });
            }
            if (this.videoEl && this.videoEl.style.display !== 'none') {
                this.videoEl.play().catch(() => {});
            }
            if (centerPlayBtn) centerPlayBtn.style.display = 'none';
            if (transportPlayIcon) transportPlayIcon.setAttribute('data-lucide', 'pause');
        }
        if (typeof lucide !== 'undefined') lucide.createIcons();
    },

    seekToTime(seconds) {
        const target = Math.max(0, Math.min(seconds, this.getTotalDuration()));
        this.draftCurrentTime = target;
        if (this.isDraftMode) {
            if (this.audioEl) {
                try { this.audioEl.currentTime = target; } catch(e) {}
            }
        } else {
            if (this.videoEl) {
                try { this.videoEl.currentTime = target; } catch(e) {}
            }
        }
        this.renderCaption();
    },

    seekToScene(sceneNum) {
        const scene = this.scenes.find(s => s.scene_number === sceneNum);
        if (scene && scene.start_time !== undefined && !isNaN(scene.start_time)) {
            this.seekToTime(scene.start_time);
            return;
        }
        let sceneStart = 0;
        for (let i = 0; i < this.scenes.length; i++) {
            const s = this.scenes[i];
            if (s.scene_number === sceneNum) {
                this.seekToTime(sceneStart);
                return;
            }
            sceneStart += parseFloat(s.duration || 5.0);
        }
    },

    rebuildSubtitlesFromScenes() {
        if (!this.scenes || this.scenes.length === 0) return [];
        const segments = [];
        this.scenes.forEach(sc => {
            const curStart = (sc.start_time !== undefined && !isNaN(sc.start_time)) ? parseFloat(sc.start_time) : 0;
            const dur = (parseFloat(sc.duration) > 0) ? parseFloat(sc.duration) : Math.max(3.0, (sc.narration || '').split(' ').length / 2.5);
            const words = (sc.narration || '').trim().split(/\s+/).filter(Boolean);
            if (words.length > 0) {
                // If sentence is short, 1 segment. If longer, split into 3-5 word cues
                const chunkSize = words.length > 6 ? 4 : words.length;
                const chunks = [];
                for (let i = 0; i < words.length; i += chunkSize) {
                    chunks.push(words.slice(i, i + chunkSize).join(' '));
                }
                const chunkDur = dur / chunks.length;
                chunks.forEach((chk, cIdx) => {
                    segments.push({
                        start: curStart + (cIdx * chunkDur),
                        end: curStart + ((cIdx + 1) * chunkDur),
                        text: chk
                    });
                });
            }
        });
        return segments;
    },

    async loadSubtitles(vttUrl) {
        try {
            const text = await fetch(vttUrl).then(r => r.text());
            let segs = this.parseVTT(text);
            const hasBloatedTiming = segs.some(s => (s.end - s.start) > 35);
            if (!segs.length || hasBloatedTiming) {
                segs = this.rebuildSubtitlesFromScenes();
            }
            this.segments = segs;
        } catch(e) {
            console.warn('Subtitle load error, using dynamic scene narration cues:', e);
            this.segments = this.rebuildSubtitlesFromScenes();
        }
    },

    parseVTT(text) {
        const segments = [];
        const lines = text.split(/\r?\n/);
        let i = 0;
        while (i < lines.length) {
            if (lines[i].includes('-->')) {
                const [startStr, endStr] = lines[i].split(' --> ');
                const start = this.parseVttTime(startStr.trim());
                const end   = this.parseVttTime(endStr.split(' ')[0].trim());
                let textLines = [];
                i++;
                while (i < lines.length && lines[i].trim() !== '') {
                    textLines.push(lines[i].replace(/<[^>]+>/g, '').trim());
                    i++;
                }
                const joined = textLines.join(' ').trim();
                if (joined) segments.push({ start, end, text: joined });
            } else {
                i++;
            }
        }
        return segments;
    },

    parseVttTime(str) {
        const parts = str.split(':');
        if (parts.length === 3) {
            return parseFloat(parts[0]) * 3600 + parseFloat(parts[1]) * 60 + parseFloat(parts[2]);
        }
        return parseFloat(parts[0]) * 60 + parseFloat(parts[1]);
    },

    timeScale: 80,

    zoomTimeline(delta) {
        this.timeScale = Math.max(35, Math.min(220, (this.timeScale || 80) + delta));
        const zoomEl = document.getElementById('timeline-zoom-level');
        if (zoomEl) zoomEl.textContent = Math.round(this.timeScale / 80 * 100) + '%';
        this.buildTimeline();
    },

    formatTimeWithMs(seconds) {
        const s = Math.max(0, seconds || 0);
        const mins = Math.floor(s / 60);
        const secs = Math.floor(s % 60);
        const ms = Math.floor((s % 1) * 10);
        return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}.${ms}`;
    },

    buildTimeline() {
        const scenesRow = document.getElementById('timeline-scenes-row');
        const subsRow   = document.getElementById('timeline-subs-row');
        const ruler     = document.getElementById('timeline-ruler');
        if (!ruler) return;

        const timeScale = this.timeScale || 80; // px per second
        ruler.innerHTML = '';
        if (scenesRow) scenesRow.innerHTML = '';
        if (subsRow) subsRow.innerHTML = '';

        const totalDur = Math.max(
            this.segments.length ? this.segments[this.segments.length - 1].end : 0,
            this.videoEl?.duration || 0,
            this.scenes.reduce((acc, s) => acc + parseFloat(s.duration || 5), 0),
            60
        );

        // Populate ruler ticks
        const tickStep = timeScale > 100 ? 2 : 5;
        for (let t = 0; t <= totalDur + tickStep; t += tickStep) {
            const mark = document.createElement('div');
            mark.className = 'ruler-mark';
            mark.style.cssText = 'width:' + (tickStep * timeScale) + 'px;text-align:left;flex-shrink:0;cursor:pointer;font-family:var(--font-mono);font-size:10px;opacity:0.7;user-select:none;';
            const m = Math.floor(t / 60);
            const s = Math.floor(t % 60);
            mark.textContent = `${m}:${String(s).padStart(2,'0')}`;
            mark.addEventListener('click', () => {
                this.seekToTime(t);
            });
            ruler.appendChild(mark);
        }

        // 1. Populate Scene Video Track
        if (scenesRow && this.scenes && this.scenes.length > 0) {
            let currentOffset = 0;
            this.scenes.forEach((scene) => {
                const dur = parseFloat(scene.duration || 5.0);
                const sceneTime = (scene.start_time !== undefined && !isNaN(scene.start_time)) ? parseFloat(scene.start_time) : currentOffset;
                const w = Math.max(dur * timeScale, 55);
                const block = document.createElement('div');
                block.className = 'timeline-scene-block';
                block.id = `t-scene-${scene.scene_number}`;
                block.style.width = (w - 2) + 'px';
                
                const imgUrl = scene.thumb_url ? resolveUrl(scene.thumb_url) : (scene.image_url ? resolveUrl(scene.image_url) : '');
                const isVid = (scene.image_url && scene.image_url.toLowerCase().includes('.mp4')) || (scene.media_type === 'video');
                const isDirectMp4 = isVid && imgUrl.toLowerCase().includes('.mp4');

                let thumbHtml = '';
                if (imgUrl) {
                    if (isDirectMp4) {
                        thumbHtml = `
                            <div style="position:relative; width:20px; height:20px; margin-right:6px; flex-shrink:0;">
                                <video src="${imgUrl}" muted preload="metadata" playsinline style="width:20px; height:20px; border-radius:3px; object-fit:cover; border:1px solid rgba(255,255,255,0.25);"></video>
                                <span style="position:absolute;bottom:0;right:0;font-size:7px;background:rgba(0,0,0,0.7);color:var(--primary);line-height:1;padding:1px;border-radius:1px;">🎬</span>
                            </div>
                        `;
                    } else {
                        thumbHtml = `
                            <div style="position:relative; width:20px; height:20px; margin-right:6px; flex-shrink:0;">
                                <img src="${imgUrl}" style="width:20px; height:20px; border-radius:3px; object-fit:cover; border:1px solid rgba(255,255,255,0.25);" onerror="this.style.display='none'">
                                ${isVid ? '<span style="position:absolute;bottom:0;right:0;font-size:7px;background:rgba(0,0,0,0.7);color:var(--primary);line-height:1;padding:1px;border-radius:1px;">🎬</span>' : ''}
                            </div>
                        `;
                    }
                }

                block.innerHTML = `
                    ${thumbHtml}
                    <span style="font-weight:800;color:var(--primary);margin-right:5px;font-size:10px;flex-shrink:0;">S${scene.scene_number}</span>
                    <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:11px;opacity:0.9;">${scene.narration || 'Scene ' + scene.scene_number}</span>
                `;
                block.title = `Scene ${scene.scene_number} (${dur}s): ${scene.narration}`;
                block.addEventListener('click', () => {
                    this.seekToTime(sceneTime);
                    // Scroll scene card into view in left sidebar
                    const card = document.getElementById(`scard-${scene.scene_number}`);
                    if (card) {
                        card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                        document.querySelectorAll('.scene-card').forEach(c => c.classList.remove('active'));
                        card.classList.add('active');
                    }
                });
                scenesRow.appendChild(block);
                currentOffset = sceneTime + dur;
            });
        }

        // 2. Populate Subtitles Track
        if (subsRow) {
            this.segments.forEach((seg, idx) => {
                const segDur = Math.max(0.1, seg.end - seg.start);
                const w = Math.max(segDur * timeScale, 28);
                const block = document.createElement('div');
                block.className = 'timeline-sub-block';
                block.id = `t-sub-${idx}`;
                block.style.width = (w - 2) + 'px';
                block.textContent = seg.text;
                block.title = `"${seg.text}" (${seg.start.toFixed(1)}s - ${seg.end.toFixed(1)}s)`;
                block.addEventListener('click', () => {
                    this.seekToTime(seg.start);
                });
                subsRow.appendChild(block);
            });
        }

        // Click on timeline background to seek
        const trackContainer = document.getElementById('timeline-track-container');
        if (trackContainer && !trackContainer.dataset.seekBound) {
            trackContainer.dataset.seekBound = '1';
            trackContainer.addEventListener('click', (e) => {
                if (e.target.closest('.timeline-scene-block') || e.target.closest('.timeline-sub-block')) return;
                const rect = trackContainer.getBoundingClientRect();
                const clickX = e.clientX - rect.left + trackContainer.scrollLeft - 80;
                if (clickX >= 0) {
                    const seekTime = clickX / (this.timeScale || 80);
                    this.seekToTime(seekTime);
                }
            });
        }
    },

    // ==========================================
    // CAPCUT-STYLE SCENE TIMELINE & MEDIA EDITOR
    // ==========================================
    renderScenesList() {
        const listContainer = document.getElementById('scenes-editor-list');
        if (!listContainer) return;

        if (this.scenes.length === 0) {
            listContainer.innerHTML = `<div style="text-align:center;padding:2rem;color:var(--text-muted)">No scenes found</div>`;
            return;
        }

        listContainer.innerHTML = this.scenes.map((scene, idx) => {
            const sceneNum = scene.scene_number;
            const currentImg = scene.image_url || 'assets/img/placeholder.jpg';
            const currentPath = scene.image_path || '';
            
            // Create a list of all raw image items in stable chronological order
            const rawImages = [];
            const altImages = scene.alt_images || [];
            const activeInAlt = altImages.some(alt => alt.path === scene.image_path);

            if (scene.image_path && !activeInAlt) {
                rawImages.push({ 
                    url: scene.image_url, 
                    thumb_url: scene.thumb_url || scene.image_url,
                    path: scene.image_path, 
                    meta_account: scene.meta_account,
                    media_type: scene.media_type || (scene.image_path.toLowerCase().endsWith('.mp4') ? 'video' : 'image')
                });
            }

            if (Array.isArray(altImages)) {
                altImages.forEach(alt => {
                    if (alt.path && alt.url) {
                        rawImages.push({ 
                            url: alt.url, 
                            thumb_url: alt.thumb_url || alt.url,
                            path: alt.path, 
                            meta_account: alt.meta_account,
                            media_type: alt.media_type || (alt.path.toLowerCase().endsWith('.mp4') ? 'video' : 'image')
                        });
                    }
                });
            }

            // Deduplicate by path and set correct selected highlight
            const uniquePool = [];
            const seenPaths = new Set();
            rawImages.forEach(img => {
                if (img.path && !seenPaths.has(img.path)) {
                    seenPaths.add(img.path);
                    uniquePool.push({
                        url: img.url,
                        thumb_url: img.thumb_url || img.url,
                        path: img.path,
                        isSelected: (img.path === currentPath),
                        meta_account: img.meta_account || '',
                        media_type: img.media_type || (img.path.toLowerCase().endsWith('.mp4') ? 'video' : 'image')
                    });
                }
            });

            // Fallback unique pool if empty
            if (uniquePool.length === 0) {
                uniquePool.push({ url: currentImg, thumb_url: scene.thumb_url || currentImg, path: currentPath, isSelected: true, meta_account: '', media_type: 'image' });
            }

            // Map unique pool images to thumbs HTML with inline delete and insert buttons!
            const thumbsHtmlParts = [];
            uniquePool.forEach((img, tIdx) => {
                // If it is the first option, prepend an insert button before it (slot index 0)
                if (tIdx === 0) {
                    thumbsHtmlParts.push(`
                        <div class="thumb-insert-btn" onclick="Editor.openReplaceImageModal(${sceneNum}, 'add', 0)" title="Insert option at start">
                            <i data-lucide="plus" style="width:8px;height:8px;"></i>
                        </div>
                    `);
                }

                // Show delete button only if there's more than 1 image option
                const deleteBtnHtml = uniquePool.length > 1
                    ? `<button type="button" class="thumb-delete-btn" onclick="event.stopPropagation(); Editor.deleteImageOption(${sceneNum}, '${img.path.replace(/\\/g, '\\\\')}')" title="Delete Option">✕</button>`
                    : '';

                // Account label underneath the thumbnail
                const accountLabelHtml = img.meta_account
                    ? `<div class="thumb-account-label" style="font-size: 0.58rem; color: #60a5fa; text-align: center; margin-top: 3px; font-weight: 500; max-width: 60px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;" title="${img.meta_account}">${img.meta_account}</div>`
                    : '';

                const isVid = img.media_type === 'video' || (img.path && img.path.toLowerCase().endsWith('.mp4')) || (img.url && img.url.toLowerCase().endsWith('.mp4'));
                const displayThumb = img.thumb_url ? resolveUrl(img.thumb_url) : resolveUrl(img.url);
                const videoBadgeHtml = isVid 
                    ? `<span style="position:absolute; bottom:2px; right:2px; background:rgba(0,0,0,0.8); color:var(--primary); font-size:7.5px; font-weight:800; padding:1px 3px; border-radius:2px; line-height:1; pointer-events:none; border:1px solid rgba(190,255,0,0.4);">🎬 VIDEO</span>` 
                    : '';

                const thumbTag = (isVid && displayThumb.toLowerCase().includes('.mp4'))
                    ? `<video class="media-thumb-img" src="${displayThumb}" muted preload="metadata" playsinline style="width:100%; height:100%; object-fit:cover;"></video>`
                    : `<img class="media-thumb-img" src="${displayThumb}" onerror="this.src='assets/img/placeholder.jpg'">`;

                thumbsHtmlParts.push(`
                    <div style="display: flex; flex-direction: column; align-items: center; justify-content: flex-start; gap: 2px;">
                        <div class="media-thumb-wrapper ${img.isSelected ? 'selected' : ''}" 
                             style="position:relative;"
                             onclick="Editor.openReplaceImageModal(${sceneNum}, 'replace')"
                             title="Click to preview / replace Scene ${sceneNum} media">
                            ${thumbTag}
                            ${videoBadgeHtml}
                            ${deleteBtnHtml}
                        </div>
                        ${accountLabelHtml}
                    </div>
                `);

                // Prepend insert button after each thumbnail (slot index tIdx + 1)
                thumbsHtmlParts.push(`
                    <div class="thumb-insert-btn" onclick="Editor.openReplaceImageModal(${sceneNum}, 'add', ${tIdx + 1})" title="Insert new option here">
                        <i data-lucide="plus" style="width:8px;height:8px;"></i>
                    </div>
                `);
            });
            const thumbsHtml = thumbsHtmlParts.join('');

            // Let's format the search terms
            const termsList = (scene.search_terms || [])
                .map(t => `<span style="display:inline-block; font-size:0.68rem; background:rgba(255,255,255,0.06); border:1px solid rgba(255,255,255,0.1); padding:2px 8px; border-radius:12px; margin-right:4px; margin-bottom:4px; color:var(--text-secondary);">${t}</span>`)
                .join('');

            return `
                <div class="scene-card" id="scard-${sceneNum}">
                    <div class="scene-card-header">
                        <span class="scene-number-badge">Scene ${sceneNum}</span>
                        ${scene.meta_account ? `<span class="scene-meta-account-badge" style="font-size: 0.65rem; background: rgba(59, 130, 246, 0.15); color: #60a5fa; border: 1px solid rgba(59, 130, 246, 0.3); padding: 1px 6px; border-radius: 4px; margin-left: 8px; font-weight: 500;">Meta AI: ${scene.meta_account}</span>` : ''}
                        <span class="scene-play-link" onclick="Editor.seekToScene(${sceneNum})">
                            <i data-lucide="play" style="width:12px;height:12px"></i> Preview Scene
                        </span>
                    </div>
                    <textarea class="scene-caption-textarea" 
                              rows="2" 
                              id="textarea-scene-${sceneNum}" 
                              oninput="Editor.updateSceneNarration(${sceneNum}, this.value)"
                              placeholder="Scene subtitle/narration text...">${scene.narration}</textarea>
                    
                    <div class="scene-media-selector">
                        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:4px;">
                            <div class="media-grid-label" style="flex:1; margin:0;">Choose Media Option:</div>
                            <div style="display:flex; gap:4px;">
                                <button type="button" class="btn btn-ghost btn-sm" onclick="Editor.openReplaceImageModal(${sceneNum}, 'replace')" style="padding:2px 8px; font-size:0.68rem; height:auto; display:flex; align-items:center; gap:4px; border:1px solid rgba(255,255,255,0.1);" title="Replace active image">
                                    <i data-lucide="refresh-cw" style="width:10px;height:10px;"></i> Replace
                                </button>
                                <button type="button" class="btn btn-ghost btn-sm" onclick="Editor.openReplaceImageModal(${sceneNum}, 'add')" style="padding:2px 8px; font-size:0.68rem; height:auto; display:flex; align-items:center; gap:4px; border:1px solid rgba(255,255,255,0.1); color:var(--primary-light);" title="Add new image option">
                                    <i data-lucide="plus" style="width:10px;height:10px;"></i> Add Option
                                </button>
                                <button type="button" class="btn btn-ghost btn-sm" onclick="Editor.triggerSceneAudioUpload(${sceneNum})" style="padding:2px 8px; font-size:0.68rem; height:auto; display:flex; align-items:center; gap:4px; border:1px solid rgba(255,255,255,0.1); color:var(--primary-light);" title="Upload custom scene audio">
                                    <i data-lucide="upload" style="width:10px;height:10px;"></i> Audio
                                </button>
                                ${(scene.audio_url || scene.audio_path) ? `
                                <button type="button" class="btn btn-ghost btn-sm" onclick="Editor.playSceneAudio('${(scene.audio_url || scene.audio_path).replace(/\\/g, '\\\\')}', this)" style="padding:2px 8px; font-size:0.68rem; height:auto; display:flex; align-items:center; gap:4px; border:1px solid rgba(255,255,255,0.1);" title="Listen to scene audio">
                                    <i data-lucide="play" style="width:10px;height:10px;"></i> Listen
                                </button>
                                ` : ''}
                            </div>
                        </div>
                        <div class="media-thumbs-row" style="margin-bottom:8px;">
                            ${thumbsHtml}
                        </div>
                    </div>

                    <div class="scene-search-terms-wrapper" style="margin-top:4px;">
                        <div style="font-size:0.65rem; text-transform:uppercase; letter-spacing:0.05em; color:var(--text-muted); font-weight:600; margin-bottom:4px;">Search Terms:</div>
                        <div style="display:flex; flex-wrap:wrap;">
                            ${termsList || '<span style="font-size:0.68rem; color:var(--text-muted)">No search terms</span>'}
                        </div>
                    </div>
                </div>
            `;
        }).join('');

        if (typeof lucide !== 'undefined') lucide.createIcons();
    },

    updateSceneNarration(sceneNum, text) {
        const scene = this.scenes.find(s => s.scene_number === sceneNum);
        if (scene) {
            scene.narration = text;

            // Recalculate time range of this scene
            let sceneStart = 0;
            for (let i = 0; i < this.scenes.length; i++) {
                const s = this.scenes[i];
                if (s.scene_number < sceneNum) {
                    sceneStart += parseFloat(s.duration || 5.0);
                }
            }
            const sceneDur = parseFloat(scene.duration || 5.0);
            const sceneEnd = sceneStart + sceneDur;

            // Filter out old segments belonging to this scene's time range
            this.segments = this.segments.filter(seg => seg.end <= sceneStart || seg.start >= sceneEnd);

            // Group the new text into segments (approx. 5 words per subtitle block) and distribute
            const words = text.trim().split(/\s+/).filter(w => w);
            if (words.length > 0) {
                const maxWords = 5;
                const groups = [];
                for (let i = 0; i < words.length; i += maxWords) {
                    groups.push(words.slice(i, i + maxWords).join(' '));
                }
                const groupDuration = sceneDur / groups.length;
                const newSegs = groups.map((groupText, gIdx) => ({
                    start: sceneStart + gIdx * groupDuration,
                    end: sceneStart + (gIdx + 1) * groupDuration,
                    text: groupText
                }));
                this.segments.push(...newSegs);
                this.segments.sort((a, b) => a.start - b.start);
            }
        }
    },

    selectSceneImage(sceneNum, path, el) {
        const scene = this.scenes.find(s => s.scene_number === sceneNum);
        if (scene) {
            scene.image_path = path;
            
            // Update UI selected highlight
            const parent = el.parentElement;
            parent.querySelectorAll('.media-thumb-wrapper').forEach(thumb => {
                thumb.classList.remove('selected');
            });
            el.classList.add('selected');
            
            // Instantly update the main scene object's active image URL to reflect changes
            const matchedThumb = scene.alt_images?.find(alt => alt.path === path) || { url: scene.image_url };
            scene.image_url = matchedThumb.url;
            // Call the quick image swap API in the background (no auto render)
            apiPost('/api/update_scene_image.php', {
                video_id: this.videoId,
                scene_number: sceneNum,
                image_path: path,
                no_render: true
            }).then(res => {
                Toast.success(`Scene ${sceneNum} media option changed locally! Click 'Save & Re-render Video' to apply.`);
            }).catch(err => {
                console.error(err);
                Toast.error(`Failed to update scene media: ${err.message}`);
            });
        }
    },


    // ==========================================
    // RENDER PROCESS & RE-RENDER POLLING
    // ==========================================
    showRenderProgress(show) {
        const overlay = document.getElementById('rendering-overlay');
        if (overlay) overlay.style.display = show ? 'flex' : 'none';
    },

    async saveAndRender() {
        const btn = document.getElementById('btn-save-render');
        if (btn) {
            btn.disabled = true;
            btn.innerHTML = '<span class="spinner" style="width:14px;height:14px;border-width:2px;display:inline-block;margin-right:6px;"></span> Saving changes...';
        }

        const preset = this.getActivePreset();
        const templateName = this.currentPreset?.name || preset.name || preset.caption_template || this.video?.caption_template || 'mrbeast';

        const payload = {
            video_id: this.videoId,
            caption_template: templateName,
            animation_effect: this.video?.animation_effect || preset.animation || 'random',
            voice_speed: this.playbackRate || 1.0,
            scenes: (this.scenes || []).map(s => ({
                scene_number: s.scene_number,
                narration: s.narration,
                image_path: s.image_path,
                duration: s.duration
            })),
            // Pass all formatting styles
            ...preset
        };

        try {
            // 1. First save all editor state overrides to database without queuing server worker
            await apiPost('/api/save_editor.php', { ...payload, save_only: true });

            // 2. Fetch rendering strategy from settings
            let strategy = 'browser';
            try {
                const settingsData = await apiGet('/api/settings.php?public=1');
                strategy = settingsData?.settings?.render_primary || 'browser';
            } catch (e) {
                strategy = 'browser';
            }

            // Restore button state
            if (btn) {
                btn.disabled = false;
                btn.innerHTML = '<i data-lucide="sparkles" class="icon-xs"></i> Save & Re-render Video';
                if (typeof lucide !== 'undefined') lucide.createIcons();
            }

            // If Browser Primary: store active background task and redirect to My Videos
            if (strategy === 'browser') {
                localStorage.setItem('vidpulse_active_browser_render', JSON.stringify({
                    video_id: this.videoId,
                    title: this.video?.title || this.video?.topic || 'Video #' + this.videoId
                }));

                Toast.success('🚀 Video saved! Redirecting to My Videos while rendering in background...');
                setTimeout(() => {
                    window.location.href = 'dashboard#history';
                }, 350);
                return;
            }

            // Primary = VPS: dispatch to VPS and redirect to My Jobs
            await apiPost('/api/save_editor.php', payload);
            Toast.success('🖥️ Video re-render submitted to VPS Farm! Redirecting to My Jobs...');
            setTimeout(() => {
                window.location.href = 'dashboard#jobs';
            }, 350);
        } catch(e) {
            if (btn) {
                btn.disabled = false;
                btn.innerHTML = '<i data-lucide="sparkles" class="icon-xs"></i> Save & Re-render Video';
                if (typeof lucide !== 'undefined') lucide.createIcons();
            }
            Toast.error('Save failed: ' + e.message);
        }
    },

    startRenderPolling() {
        if (this.pollInterval) clearInterval(this.pollInterval);

        this.pollInterval = setInterval(async () => {
            try {
                const data = await apiGet(`/api/status.php?video_id=${this.videoId}`);
                const video = data.video;

                if (video.status === 'completed') {
                    clearInterval(this.pollInterval);
                    Toast.success('🎉 VPS Video render complete!');
                    await this.loadVideo();
                } else if (video.status === 'failed') {
                    clearInterval(this.pollInterval);
                    Toast.error('VPS Re-render failed: ' + (video.error_message || 'Unknown error'));
                }
            } catch(e) {
                console.error('Polling error:', e);
            }
        }, 2500);
    },

    // ================================
    // CONTINUOUS CANVAS RENDER LOOP
    // ================================
    startRenderLoop() {
        const loop = (now) => {
            if (this.isDraftMode && this.draftIsPlaying) {
                if (!this.audioEl || this.audioEl.paused || isNaN(this.audioEl.currentTime)) {
                    const delta = (now - (this.draftLastTick || now)) / 1000 * (this.playbackRate || 1.0);
                    this.draftCurrentTime = (this.draftCurrentTime || 0) + delta;
                    if (this.draftCurrentTime >= this.getTotalDuration()) {
                        this.draftCurrentTime = 0;
                        this.draftIsPlaying = false;
                    }
                } else {
                    this.draftCurrentTime = this.audioEl.currentTime;
                }
                this.draftLastTick = now;
            }
            this.renderCaption();
            this.rafId = requestAnimationFrame(loop);
        };
        this.rafId = requestAnimationFrame(loop);
    },

    formatTime(seconds) {
        const s = Math.max(0, Math.floor(seconds || 0));
        const mins = Math.floor(s / 60);
        const secs = s % 60;
        return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
    },

    drawImageCover(media, w, h) {
        const mw = media.naturalWidth || media.videoWidth || media.width || w;
        const mh = media.naturalHeight || media.videoHeight || media.height || h;
        if (!mw || !mh) return;

        const scale = Math.max(w / mw, h / mh);
        const nw = mw * scale;
        const nh = mh * scale;
        const nx = (w - nw) / 2;
        const ny = (h - nh) / 2;
        this.ctx.drawImage(media, nx, ny, nw, nh);
    },

    renderCaption() {
        if (!this.canvas || !this.ctx) return;

        const w = this.canvas.width  || 1920;
        const h = this.canvas.height || 1080;
        const t = this.getCurrentTime();
        const totalDur = this.getTotalDuration();

        this.ctx.clearRect(0, 0, w, h);

        // Manage active scene visual background layer
        if (this.isDraftMode && this.scenes && this.scenes.length > 0) {
            let activeScene = this.scenes[0];
            let activeSceneStart = 0;
            let activeSceneDur = parseFloat(activeScene.duration) || 5.0;

            for (let i = 0; i < this.scenes.length; i++) {
                const s = this.scenes[i];
                const sStart = (s.start_time !== undefined && !isNaN(s.start_time)) ? parseFloat(s.start_time) : 0;
                const sDur   = (parseFloat(s.duration) > 0) ? parseFloat(s.duration) : 5.0;
                const sEnd   = (s.end_time !== undefined && !isNaN(s.end_time)) ? parseFloat(s.end_time) : (sStart + sDur);

                if (t >= sStart && (t < sEnd || i === this.scenes.length - 1)) {
                    activeScene = s;
                    activeSceneStart = sStart;
                    activeSceneDur = sDur;
                    break;
                }
            }

            if (activeScene) {
                const mediaUrl = activeScene.image_url ? resolveUrl(activeScene.image_url) : null;
                const thumbUrl = activeScene.thumb_url ? resolveUrl(activeScene.thumb_url) : (mediaUrl || 'assets/img/placeholder.jpg');
                const isVid = (mediaUrl && mediaUrl.toLowerCase().includes('.mp4')) || (activeScene.media_type === 'video');

                if (isVid && mediaUrl && this.videoEl) {
                    if (this.imgEl) this.imgEl.style.display = 'none';
                    this.videoEl.style.display = 'block';

                    if (!this.videoEl.src || !this.videoEl.src.includes(activeScene.image_url)) {
                        this.videoEl.src = mediaUrl;
                    }

                    const localT = Math.max(0, (t - activeSceneStart) % (this.videoEl.duration || activeSceneDur));
                    if (Math.abs(this.videoEl.currentTime - localT) > 0.3) {
                        try { this.videoEl.currentTime = localT; } catch(e) {}
                    }

                    if (this.isPlaying()) {
                        if (this.videoEl.paused) this.videoEl.play().catch(() => {});
                    } else {
                        if (!this.videoEl.paused) this.videoEl.pause();
                    }
                } else {
                    if (this.videoEl) {
                        if (!this.videoEl.paused) this.videoEl.pause();
                        this.videoEl.style.display = 'none';
                    }
                    if (this.imgEl) {
                        this.imgEl.style.display = 'block';
                        if (!this.imgEl.src || !this.imgEl.src.includes(thumbUrl)) {
                            this.imgEl.src = thumbUrl;
                        }
                    }
                }
            }
        }

        // Draw animated caption cue
        const seg = this.segments.find(s => t >= s.start && t < s.end);
        if (seg) {
            const preset = this.getActivePreset();
            this.drawCaption(seg.text, preset, w, h, t, seg);
        }

        // Update Timeline Playhead Position & Timecode
        const timeScale = this.timeScale || 80;
        const playhead = document.getElementById('timeline-playhead');
        if (playhead) {
            playhead.style.left = (80 + t * timeScale) + 'px';
        }

        const timecodeEl = document.getElementById('timeline-timecode');
        if (timecodeEl) {
            timecodeEl.textContent = `${this.formatTimeWithMs(t)} / ${this.formatTimeWithMs(totalDur)}`;
        }

        // Highlight Active Subtitle Block in Timeline
        if (this.segments && this.segments.length > 0) {
            this.segments.forEach((s, idx) => {
                const subBlock = document.getElementById(`t-sub-${idx}`);
                if (subBlock) {
                    if (t >= s.start && t < s.end) {
                        subBlock.classList.add('active');
                    } else {
                        subBlock.classList.remove('active');
                    }
                }
            });
        }

        // Highlight Active Scene Block in Timeline
        if (this.scenes && this.scenes.length > 0) {
            this.scenes.forEach((sc, idx) => {
                const scStart = (sc.start_time !== undefined && !isNaN(sc.start_time)) ? parseFloat(sc.start_time) : 0;
                const scDur   = (parseFloat(sc.duration) > 0) ? parseFloat(sc.duration) : 5.0;
                const scEnd   = (sc.end_time !== undefined && !isNaN(sc.end_time)) ? parseFloat(sc.end_time) : (scStart + scDur);
                const scBlock = document.getElementById(`t-scene-${sc.scene_number}`);
                if (scBlock) {
                    if (t >= scStart && (t < scEnd || idx === this.scenes.length - 1)) {
                        scBlock.classList.add('active');
                    } else {
                        scBlock.classList.remove('active');
                    }
                }
            });
        }

        // Update Transport Controls Display
        const timeCurEl = document.getElementById('player-time-current');
        const timeDurEl = document.getElementById('player-time-duration');
        if (timeCurEl) timeCurEl.textContent = this.formatTime(t);
        if (timeDurEl) timeDurEl.textContent = this.formatTime(totalDur);

        // Update play/pause indicators
        const isCurrentlyPlaying = this.isPlaying();
        const centerPlayBtn = document.getElementById('canvas-play-center-btn');
        const transportPlayIcon = document.getElementById('transport-play-icon');
        if (centerPlayBtn) {
            centerPlayBtn.style.display = isCurrentlyPlaying ? 'none' : 'flex';
        }
        if (transportPlayIcon) {
            const currentIcon = transportPlayIcon.getAttribute('data-lucide');
            const targetIcon = isCurrentlyPlaying ? 'pause' : 'play';
            if (currentIcon !== targetIcon) {
                transportPlayIcon.setAttribute('data-lucide', targetIcon);
                if (typeof lucide !== 'undefined') lucide.createIcons();
            }
        }

        // Update Audio tab active scene preview
        if (this.scenes && this.scenes.length > 0) {
            let activeScene = this.scenes[0];
            for (let i = 0; i < this.scenes.length; i++) {
                const s = this.scenes[i];
                const sStart = (s.start_time !== undefined && !isNaN(s.start_time)) ? parseFloat(s.start_time) : 0;
                const sDur   = (parseFloat(s.duration) > 0) ? parseFloat(s.duration) : 5.0;
                const sEnd   = (s.end_time !== undefined && !isNaN(s.end_time)) ? parseFloat(s.end_time) : (sStart + sDur);
                if (t >= sStart && (t < sEnd || i === this.scenes.length - 1)) {
                    activeScene = s;
                    break;
                }
            }
            
            if (activeScene && this.lastActiveSceneNum !== activeScene.scene_number) {
                this.lastActiveSceneNum = activeScene.scene_number;
                this.updateAudioTabForScene(activeScene);
            }
        }
    },

    updateAudioTabForScene(scene) {
        const label = document.getElementById('upload-scene-num-label');
        if (label) label.textContent = scene.scene_number;
        
        const player = document.getElementById('sceneAudioPlayer');
        const placeholder = document.getElementById('sceneAudioPlaceholder');
        if (player && placeholder) {
            if (scene.audio_path) {
                player.src = resolveUrl(scene.audio_path) + '?t=' + Date.now();
                player.style.display = 'block';
                placeholder.style.display = 'none';
            } else {
                player.src = '';
                player.style.display = 'none';
                placeholder.style.display = 'block';
                placeholder.textContent = 'No voiceover audio for this scene.';
            }
        }
    },

    triggerSceneAudioUpload(sceneNum) {
        this.uploadingSceneNumber = sceneNum;
        const input = document.getElementById('input-scene-audio');
        if (input) input.click();
    },

    playSceneAudio(audioPath, btn) {
        if (this.activeAudioPreview) {
            this.activeAudioPreview.pause();
            if (this.activeAudioPreviewBtn) {
                this.activeAudioPreviewBtn.innerHTML = '<i data-lucide="play" style="width:10px;height:10px;"></i> Listen';
                if (typeof lucide !== 'undefined') lucide.createIcons();
            }
            if (this.activeAudioPreviewBtn === btn) {
                this.activeAudioPreview = null;
                this.activeAudioPreviewBtn = null;
                return;
            }
        }
        
        const audio = new Audio(resolveUrl(audioPath));
        audio.play();
        btn.innerHTML = '<i data-lucide="square" style="width:10px;height:10px;"></i> Stop';
        if (typeof lucide !== 'undefined') lucide.createIcons();
        
        this.activeAudioPreview = audio;
        this.activeAudioPreviewBtn = btn;
        
        audio.onended = () => {
            btn.innerHTML = '<i data-lucide="play" style="width:10px;height:10px;"></i> Listen';
            if (typeof lucide !== 'undefined') lucide.createIcons();
            this.activeAudioPreview = null;
            this.activeAudioPreviewBtn = null;
        };
    },

    powerWords: [
        'million', 'billion', 'thousand', 'hundred', 'free', 'secret', 'hack',
        'proven', 'guaranteed', 'instantly', 'immediately', 'never', 'always',
        'best', 'worst', 'amazing', 'incredible', 'shocking', 'insane', 'crazy',
        'money', 'rich', 'wealth', 'profit', 'income', 'earn', 'make', 'save'
    ],

    shouldHighlightWord(word) {
        if (!word) return false;
        const clean = word.toLowerCase().replace(/[^a-zA-Z0-9$%]/g, '');
        if (/^\$[\d,]+/.test(clean)) return true;
        if (/^\d+/.test(clean)) return true;
        return this.powerWords.some(pw => clean.includes(pw));
    },

    drawCaption(text, preset, w, h, t = 0, seg = null) {
        const ctx = this.ctx;

        const fontSize   = Math.round(preset.font_size * (w / 1920));
        const fontWeight = (preset.font_weight === 'bold' || parseInt(preset.font_weight) >= 700) ? (preset.font_weight || '900') : (preset.font_weight || 'normal');
        const customFont = preset.font_family ? `"${preset.font_family}", ` : '';
        ctx.font = `${fontWeight} ${fontSize}px ${customFont}Montserrat, Impact, sans-serif`;
        ctx.textAlign    = 'center';
        ctx.textBaseline = 'middle';

        const displayText = preset.uppercase ? text.toUpperCase() : text;
        const words = displayText.split(/\s+/);
        const y = this.getCaptionY(preset.position, h, fontSize);

        // Word-by-word active timing detection
        let activeWordIdx = -1;
        if (seg && words.length > 0) {
            if (Array.isArray(seg.word_timings) && seg.word_timings.length > 0) {
                for (let i = 0; i < seg.word_timings.length; i++) {
                    const wt = seg.word_timings[i];
                    if (t >= wt.start && t <= wt.end) {
                        activeWordIdx = i;
                        break;
                    }
                }
            }
            if (activeWordIdx === -1 && t >= seg.start && t <= seg.end) {
                const duration = Math.max(0.01, seg.end - seg.start);
                const timeElapsed = Math.max(0, t - seg.start);
                const wordDuration = duration / words.length;
                activeWordIdx = Math.floor(timeElapsed / wordDuration);
                if (activeWordIdx >= words.length) activeWordIdx = words.length - 1;
            }
        }

        // Measure widths of all words and spaces
        const spaceWidth = ctx.measureText(' ').width;
        const wordWidths = words.map(wd => ctx.measureText(wd).width);
        const totalWidth = wordWidths.reduce((a, b) => a + b, 0) + (words.length - 1) * spaceWidth;

        // Start drawing from left edge of center-aligned block
        let currentX = (w / 2) - (totalWidth / 2);

        // Apply Canvas Entry Animations (Pop, Bounce, Slide-Up, Fade)
        ctx.save();
        const animType = (preset.animation || preset.caption_animation || '').toLowerCase();
        if (seg && animType && animType !== 'none') {
            const animAge = Math.max(0, t - seg.start);
            if (animType === 'pop' && animAge < 0.18) {
                const scale = 0.88 + 0.20 * Math.sin((animAge / 0.18) * Math.PI);
                ctx.translate(w / 2, y);
                ctx.scale(scale, scale);
                ctx.translate(-(w / 2), -y);
            } else if (animType === 'bounce' && animAge < 0.22) {
                const bounceOffset = Math.sin((animAge / 0.22) * Math.PI) * (-14 * (h / 1080));
                ctx.translate(0, bounceOffset);
            } else if ((animType === 'slide-up' || animType === 'slide_up') && animAge < 0.20) {
                const slideOffset = (1 - (animAge / 0.20)) * (24 * (h / 1080));
                ctx.translate(0, slideOffset);
            } else if (animType === 'fade' && animAge < 0.15) {
                ctx.globalAlpha = Math.min(1.0, animAge / 0.15);
            }
        }

        // Draw background box if border_style is 3 or back_alpha > 0
        const borderStyle = parseInt(preset.border_style) || 1;
        const backAlpha   = parseFloat(preset.back_alpha) || 0;
        const backColor   = preset.back_color || '#000000';

        if (borderStyle === 3 || backAlpha > 0) {
            ctx.save();
            const paddingX = Math.round(24 * (w / 1920));
            const paddingY = Math.round(14 * (w / 1920));
            const boxWidth = totalWidth + paddingX * 2;
            const boxHeight = fontSize + paddingY * 2;
            const boxX = (w / 2) - (boxWidth / 2);
            const boxY = y - (fontSize / 2) - paddingY;
            const radius = Math.round(8 * (w / 1920));

            ctx.globalAlpha = backAlpha > 0 ? backAlpha : 0.75;
            ctx.fillStyle = backColor;

            // Draw rounded rectangle
            ctx.beginPath();
            ctx.moveTo(boxX + radius, boxY);
            ctx.lineTo(boxX + boxWidth - radius, boxY);
            ctx.quadraticCurveTo(boxX + boxWidth, boxY, boxX + boxWidth, boxY + radius);
            ctx.lineTo(boxX + boxWidth, boxY + boxHeight - radius);
            ctx.quadraticCurveTo(boxX + boxWidth, boxY + boxHeight, boxX + boxWidth - radius, boxY + boxHeight);
            ctx.lineTo(boxX + radius, boxY + boxHeight - radius);
            ctx.quadraticCurveTo(boxX, boxY + boxHeight, boxX, boxY + boxHeight - radius);
            ctx.lineTo(boxX, boxY + radius);
            ctx.quadraticCurveTo(boxX, boxY, boxX + radius, boxY);
            ctx.closePath();
            ctx.fill();
            ctx.restore();
        } else if (borderStyle === 4 && activeWordIdx >= 0) {
            // DYNAMIC TRACKER: Draw solid highlight container box behind the active word!
            ctx.save();
            const paddingX = Math.round(20 * (w / 1920));
            const paddingY = Math.round(10 * (w / 1920));
            
            // Calculate coordinates for the active word
            let activeX = currentX;
            for (let i = 0; i < activeWordIdx && i < words.length; i++) {
                activeX += wordWidths[i] + spaceWidth;
            }
            const activeW = wordWidths[activeWordIdx] || 0;
            
            const boxWidth = activeW + paddingX * 2;
            const boxHeight = fontSize + paddingY * 2;
            const boxX = activeX - paddingX;
            const boxY = y - (fontSize / 2) - paddingY;
            const radius = Math.round(22 * (w / 1920));

            ctx.globalAlpha = 1.0;
            ctx.fillStyle = preset.back_color || '#FF6600';

            // Draw rounded rectangle
            ctx.beginPath();
            ctx.moveTo(boxX + radius, boxY);
            ctx.lineTo(boxX + boxWidth - radius, boxY);
            ctx.quadraticCurveTo(boxX + boxWidth, boxY, boxX + boxWidth, boxY + radius);
            ctx.lineTo(boxX + boxWidth, boxY + boxHeight - radius);
            ctx.quadraticCurveTo(boxX + boxWidth, boxY + boxHeight, boxX + boxWidth - radius, boxY + boxHeight);
            ctx.lineTo(boxX + radius, boxY + boxHeight - radius);
            ctx.quadraticCurveTo(boxX, boxY + boxHeight, boxX, boxY + boxHeight - radius);
            ctx.lineTo(boxX, boxY + radius);
            ctx.quadraticCurveTo(boxX, boxY, boxX + radius, boxY);
            ctx.closePath();
            ctx.fill();
            ctx.restore();
        }

        // Draw outline and fills word by word with active karaoke highlight
        words.forEach((word, idx) => {
            const isActiveWord = (idx === activeWordIdx);
            const isHighlight = isActiveWord || (borderStyle !== 4 && this.shouldHighlightWord(word));
            const wordW = wordWidths[idx];
            const wordCenterX = currentX + (wordW / 2);

            // Handle shadow per word
            if (borderStyle === 4 && isActiveWord) {
                ctx.shadowColor = 'transparent';
                ctx.shadowBlur = 0;
            } else if (preset.shadow_blur > 0) {
                ctx.shadowColor = preset.shadow_color || 'rgba(0,0,0,0.8)';
                ctx.shadowBlur  = preset.shadow_blur;
            }

            // Draw Stroke (outline)
            if (preset.stroke_width > 0 && !(borderStyle === 4 && isActiveWord)) {
                ctx.strokeStyle = isHighlight ? (preset.highlight_stroke || '#FF6600') : (preset.stroke_color || '#000000');
                ctx.lineWidth   = preset.stroke_width * (w / 1920) * 2;
                ctx.lineJoin    = 'round';
                ctx.strokeText(word, wordCenterX, y);
            }

            // Draw Fill (Primary or Active Highlight color)
            ctx.fillStyle = isHighlight ? (preset.highlight_color || '#FFD700') : (preset.font_color || '#FFFFFF');
            ctx.fillText(word, wordCenterX, y);

            // Move cursor to next word
            currentX += wordW + spaceWidth;
        });

        // Restore animation context
        ctx.restore();
    },

    getCaptionY(position, h, fontSize) {
        switch(position) {
            case 'top':
            case 'top-center': return fontSize * 1.5 + 40;
            case 'middle':     return h / 2;
            default:           return h - fontSize - 60;
        }
    },

    getPresetPreviewHtml(p) {
        const name = (p.name || '').trim();
        const family = p.font_family || 'Impact';
        const weight = (p.font_weight === 'bold' || parseInt(p.font_weight) >= 700) ? '900' : '600';
        const strokeWidth = p.stroke_width || 2;
        const strokeColor = p.stroke_color || '#000000';
        const fontColor = p.font_color || '#FFFFFF';
        const highlightColor = p.highlight_color || '#FFD700';
        const borderStyle = parseInt(p.border_style) || 1;
        const isUpper = p.uppercase;

        if (name === 'Viral Beast' || name === 'MrBeast') {
            return `
                <div style="font-family:Impact,sans-serif; font-size:14px; font-weight:900; text-transform:uppercase; color:#fff; -webkit-text-stroke:1.2px #000; text-shadow:1.5px 1.5px 0 #000; letter-spacing:0.5px;">
                    VIRAL <span style="color:#FFE500; -webkit-text-stroke:1px #FF4500;">BEAST</span>
                </div>
            `;
        }
        if (name.includes('Hormozi')) {
            return `
                <div style="font-family:'Montserrat',sans-serif; font-size:13px; font-weight:900; text-transform:uppercase; color:#fff; -webkit-text-stroke:1px #000; text-shadow:1.5px 1.5px 0 #000;">
                    HORMOZI <span style="color:#FFF200; -webkit-text-stroke:1px #000;">YELLOW</span>
                </div>
            `;
        }
        if (name === 'Green White' || name === 'Grrren White') {
            return `
                <div style="font-family:'Montserrat',sans-serif; font-size:13px; font-weight:900; text-transform:uppercase; color:#fff; -webkit-text-stroke:1px #000; text-shadow:1.5px 1.5px 0 #000;">
                    GREEN <span style="color:#00FF00; -webkit-text-stroke:1px #000;">WHITE</span>
                </div>
            `;
        }
        if (name.includes('Viral Red')) {
            return `
                <div style="font-family:'Archivo Black',sans-serif; font-size:13px; font-weight:900; text-transform:uppercase; color:#fff; -webkit-text-stroke:1px #000; text-shadow:1.5px 1.5px 0 #000;">
                    VIRAL <span style="color:#FF1744; -webkit-text-stroke:1px #7F0000; filter:drop-shadow(0 0 6px rgba(255,23,68,0.8));">RED</span>
                </div>
            `;
        }
        if (name.includes('Cyber Cyan')) {
            return `
                <div style="font-family:'Montserrat',sans-serif; font-size:13px; font-weight:900; text-transform:uppercase; color:#fff; -webkit-text-stroke:1px #000; text-shadow:1.5px 1.5px 0 #000;">
                    CYBER <span style="color:#00F5FF; -webkit-text-stroke:1px #003366; filter:drop-shadow(0 0 6px rgba(0,245,255,0.8));">CYAN</span>
                </div>
            `;
        }
        if (name.includes('Submagic')) {
            return `
                <div style="font-family:'Montserrat',sans-serif; font-size:13px; font-weight:900; text-transform:uppercase; color:#fff; -webkit-text-stroke:1px #000; text-shadow:1.5px 1.5px 0 #000;">
                    SUBMAGIC <span style="color:#E040FB; -webkit-text-stroke:1px #4A148C; filter:drop-shadow(0 0 6px rgba(224,64,251,0.8));">POP</span>
                </div>
            `;
        }
        if (name.includes('Ali Abdaal')) {
            return `
                <div style="font-family:'Montserrat',sans-serif; font-size:12px; font-weight:700; color:#FFFFFF; text-shadow:1px 1px 3px rgba(0,0,0,0.8);">
                    Ali Abdaal <span style="color:#FBBF24;">Clean</span>
                </div>
            `;
        }
        if (name.includes('Iman Gadzhi') || name.includes('Luxury')) {
            return `
                <div style="font-family:'Playfair Display',serif; font-size:13px; font-weight:900; text-transform:uppercase; color:#FDFBF7; text-shadow:1px 1px 4px rgba(0,0,0,0.9); letter-spacing:0.5px;">
                    LUXURY <span style="color:#F59E0B; filter:drop-shadow(0 0 5px rgba(245,158,11,0.7));">GOLD</span>
                </div>
            `;
        }
        if (name === 'News Ticker') {
            return `
                <div style="font-family:Arial,sans-serif; font-size:12px; font-weight:700; text-transform:uppercase; color:#fff; background:rgba(0,0,0,0.6); padding:2px 6px; border-radius:4px; border-left:3px solid #FF0000;">
                    NEWS <span style="color:#FF0000;">ALERT</span>
                </div>
            `;
        }

        return `
            <div style="
                font-family:'${family}',sans-serif;
                font-size:13px;
                font-weight:${weight};
                color:${fontColor};
                text-shadow:${Math.min(strokeWidth, 2)}px ${Math.min(strokeWidth, 2)}px 0 ${strokeColor};
                text-transform:${isUpper ? 'uppercase' : 'none'};
                text-align:center;
                line-height:1.2;
            ">
                ${name} <span style="color:${highlightColor};">${isUpper ? 'STYLE' : 'Text'}</span>
            </div>
        `;
    },

    // ================================
    // PRESET GALLERY
    // ================================
    renderPresetGallery() {
        const gallery = document.getElementById('preset-gallery');
        if (!gallery) return;

        // Determine active preset based on video's caption_template
        let activePreset = null;
        if (this.video && this.video.caption_template && this.presets.length > 0) {
            const tempLower = this.video.caption_template.toLowerCase();
            activePreset = this.presets.find(p => p.name.toLowerCase() === tempLower);
        }
        if (!activePreset && this.presets.length > 0) {
            activePreset = this.presets[0];
        }

        if (activePreset) {
            this.currentPreset = activePreset;
        }

        gallery.innerHTML = this.presets.map((p) => {
            const isActive = this.currentPreset && p.id === this.currentPreset.id;
            return `
                <div class="preset-thumb ${isActive ? 'active' : ''}"
                     data-preset-id="${p.id}"
                     onclick="Editor.applyPreset(${p.id})"
                     title="${p.name}">
                    ${this.getPresetPreviewHtml(p)}
                </div>
            `;
        }).join('');

        if (this.currentPreset) {
            let mergedPreset = { ...this.currentPreset };
            if (this.video && this.video.caption_options) {
                let opts = {};
                try {
                    opts = typeof this.video.caption_options === 'string' 
                        ? JSON.parse(this.video.caption_options) 
                        : this.video.caption_options;
                } catch(e) {
                    console.warn('Failed to parse caption_options:', e);
                }
                if (opts && typeof opts === 'object') {
                    mergedPreset = { ...mergedPreset, ...opts };
                }
            }
            this.syncControlsFromPreset(mergedPreset);
        }
    },

    applyPreset(presetId) {
        const preset = this.presets.find(p => p.id === presetId);
        if (!preset) return;
        this.currentPreset = preset;

        document.querySelectorAll('.preset-thumb').forEach(el => {
            el.classList.toggle('active', parseInt(el.dataset.presetId) === presetId);
        });

        this.syncControlsFromPreset(preset);
        Toast.info(`Applied "${preset.name}" preset`);
    },

    syncControlsFromPreset(preset) {
        const fields = {
            'ctrl-font-family':    preset.font_family,
            'ctrl-font-size':      preset.font_size,
            'ctrl-font-color':     preset.font_color,
            'ctrl-stroke-color':   preset.stroke_color,
            'ctrl-stroke-width':   preset.stroke_width,
            'ctrl-highlight-color':preset.highlight_color,
            'ctrl-animation':      preset.animation,
            'ctrl-position':       preset.position,
            'ctrl-border-style':   preset.border_style || 1,
            'ctrl-back-color':     preset.back_color || '#000000',
            'ctrl-back-alpha':     (preset.back_alpha !== undefined) ? Math.round(preset.back_alpha * 100) : 0,
        };
        Object.entries(fields).forEach(([id, val]) => {
            const el = document.getElementById(id);
            if (el) {
                el.value = val;
                this.updateCustomSelect(id);
            }
        });

        const uppercaseToggle = document.getElementById('ctrl-uppercase');
        if (uppercaseToggle) uppercaseToggle.checked = !!preset.uppercase;

        const sizeLabel = document.getElementById('font-size-label');
        if (sizeLabel) sizeLabel.textContent = preset.font_size;
        const strokeLabel = document.getElementById('stroke-width-label');
        if (strokeLabel) strokeLabel.textContent = preset.stroke_width;
        const alphaLabel = document.getElementById('back-alpha-label');
        if (alphaLabel) alphaLabel.textContent = (preset.back_alpha !== undefined) ? Math.round(preset.back_alpha * 100) : 0;
    },

    getActivePreset() {
        const base = this.currentPreset || this.customPreset;
        return {
            ...base,
            font_family:    document.getElementById('ctrl-font-family')?.value     || base.font_family,
            font_size:      parseInt(document.getElementById('ctrl-font-size')?.value) || base.font_size,
            font_color:     document.getElementById('ctrl-font-color')?.value      || base.font_color,
            stroke_color:   document.getElementById('ctrl-stroke-color')?.value    || base.stroke_color,
            stroke_width:   parseFloat(document.getElementById('ctrl-stroke-width')?.value) || base.stroke_width,
            highlight_color:document.getElementById('ctrl-highlight-color')?.value || base.highlight_color,
            animation:      document.getElementById('ctrl-animation')?.value       || base.animation,
            position:       document.getElementById('ctrl-position')?.value        || base.position,
            uppercase:      document.getElementById('ctrl-uppercase')?.checked     ?? !!base.uppercase,
            border_style:   parseInt(document.getElementById('ctrl-border-style')?.value)  || base.border_style || 1,
            back_color:     document.getElementById('ctrl-back-color')?.value      || base.back_color || '#000000',
            back_alpha:     parseFloat(document.getElementById('ctrl-back-alpha')?.value) / 100,
        };
    },

    getCustomPresetValues() {
        return this.getActivePreset();
    },

    // ================================
    // CONTROLS & EXPORT
    // ================================
    bindControls() {
        // Save custom preset
        document.getElementById('btn-save-preset')?.addEventListener('click', () => this.saveCustomPreset());

        // Save & Render Video button
        document.getElementById('btn-save-render')?.addEventListener('click', () => this.saveAndRender());

        // Export captions
        document.getElementById('btn-export-srt')?.addEventListener('click', () => {
            if (this.video) window.open(resolveUrl(`/videos/${this.videoId}/subs.srt`));
        });
        document.getElementById('btn-export-vtt')?.addEventListener('click', () => {
            if (this.video) window.open(resolveUrl(`/videos/${this.videoId}/subs.vtt`));
        });

        // Download video
        document.getElementById('btn-download')?.addEventListener('click', () => {
            if (this.video?.status === 'completed') {
                const a = document.createElement('a');
                a.href = resolveUrl(`/videos/${this.videoId}/output.mp4`);
                a.download = (this.video.title || 'vidrush') + '.mp4';
                a.click();
            } else {
                Toast.error('Video is not ready for download yet.');
            }
        });

        // Search in replace modal
        document.getElementById('btn-replace-search')?.addEventListener('click', () => this.searchReplacementImages());
        document.getElementById('replace-search-query')?.addEventListener('keypress', (e) => {
            if (e.key === 'Enter') this.searchReplacementImages();
        });

        // AI Image generation in replace modal
        document.getElementById('btn-replace-ai-generate')?.addEventListener('click', () => this.generateAiReplacementImage());

        // Audio Uploads
        document.getElementById('btn-upload-scene-audio')?.addEventListener('click', () => {
            const activeSceneNum = this.uploadingSceneNumber || (this.scenes[0] ? this.scenes[0].scene_number : 1);
            this.uploadingSceneNumber = activeSceneNum;
            document.getElementById('input-scene-audio').click();
        });
        document.getElementById('btn-upload-combined-audio')?.addEventListener('click', () => {
            document.getElementById('input-combined-audio').click();
        });

        document.getElementById('input-scene-audio')?.addEventListener('change', async (e) => {
            const file = e.target.files[0];
            if (!file) return;
            const sceneNum = this.uploadingSceneNumber;
            if (!sceneNum) return;

            const formData = new FormData();
            formData.append('video_id', this.videoId);
            formData.append('scene_number', sceneNum);
            formData.append('audio', file);

            Toast.info('Uploading audio...');
            try {
                const response = await fetch(resolveUrl('api/upload_custom_voiceover.php'), {
                    method: 'POST',
                    headers: {
                        'Authorization': Auth.token ? `Bearer ${Auth.token}` : '',
                        'X-Authorization': Auth.token ? `Bearer ${Auth.token}` : ''
                    },
                    body: formData
                });
                const d = await response.json();
                if (!d.success) throw new Error(d.error || 'Upload failed');

                Toast.success('Scene audio uploaded successfully! Click \'Save & Re-render Video\' to apply.');
                await this.loadVideo();
            } catch (err) {
                Toast.error('Upload failed: ' + err.message);
            } finally {
                e.target.value = '';
            }
        });

        document.getElementById('input-combined-audio')?.addEventListener('change', async (e) => {
            const file = e.target.files[0];
            if (!file) return;

            const formData = new FormData();
            formData.append('video_id', this.videoId);
            formData.append('audio', file);

            Toast.info('Uploading and splitting combined audio...');
            try {
                const response = await fetch(resolveUrl('api/upload_custom_voiceover.php'), {
                    method: 'POST',
                    headers: {
                        'Authorization': Auth.token ? `Bearer ${Auth.token}` : '',
                        'X-Authorization': Auth.token ? `Bearer ${Auth.token}` : ''
                    },
                    body: formData
                });
                const d = await response.json();
                if (!d.success) throw new Error(d.error || 'Upload failed');

                Toast.success('Combined audio uploaded and split successfully! Click \'Save & Re-render Video\' to apply.');
                await this.loadVideo();
            } catch (err) {
                Toast.error('Upload failed: ' + err.message);
            } finally {
                e.target.value = '';
            }
        });
    },

    async saveCustomPreset() {
        const name = prompt('Enter preset name:');
        if (!name) return;

        const preset = this.getActivePreset();
        try {
            await apiPost('/api/presets.php', { ...preset, name });
            Toast.success('Preset saved!');
            await this.loadPresets();
        } catch(e) {
            Toast.error(e.message);
        }
    },

    // ==========================================
    // PREMIUM CUSTOM SELECT FOR EDITOR
    // ==========================================
    buildCustomSelect(selectEl) {
        if (!selectEl) return;
        
        let container = selectEl.parentElement.querySelector('.custom-select-container');
        if (container) container.remove();

        selectEl.style.display = 'none';

        container = document.createElement('div');
        container.className = 'custom-select-container';

        const trigger = document.createElement('div');
        trigger.className = 'custom-select-trigger';
        
        const activeOption = selectEl.options[selectEl.selectedIndex] || selectEl.options[0];
        trigger.textContent = activeOption ? activeOption.textContent : 'Select...';

        const optionsContainer = document.createElement('div');
        optionsContainer.className = 'custom-select-options';

        Array.from(selectEl.options).forEach(opt => {
            const optDiv = document.createElement('div');
            optDiv.className = 'custom-select-option' + (opt.selected ? ' selected' : '');
            optDiv.textContent = opt.textContent;
            optDiv.dataset.value = opt.value;

            optDiv.addEventListener('click', (e) => {
                e.stopPropagation();
                selectEl.value = opt.value;
                trigger.textContent = opt.textContent;
                
                container.querySelectorAll('.custom-select-option').forEach(d => d.classList.remove('selected'));
                optDiv.classList.add('selected');
                
                container.classList.remove('open');
                
                // Dispatch change event to the native select
                selectEl.dispatchEvent(new Event('change'));
            });

            optionsContainer.appendChild(optDiv);
        });

        trigger.addEventListener('click', (e) => {
            e.stopPropagation();
            document.querySelectorAll('.custom-select-container').forEach(c => {
                if (c !== container) c.classList.remove('open');
            });
            container.classList.toggle('open');
        });

        // Close when clicking anywhere outside
        document.addEventListener('click', (e) => {
            if (!container.contains(e.target)) {
                container.classList.remove('open');
            }
        });

        container.appendChild(trigger);
        container.appendChild(optionsContainer);
        selectEl.parentElement.appendChild(container);
    },

    updateCustomSelect(id) {
        const selectEl = document.getElementById(id);
        if (!selectEl) return;
        const container = selectEl.parentElement.querySelector('.custom-select-container');
        if (!container) return;
        const trigger = container.querySelector('.custom-select-trigger');
        const activeOption = selectEl.options[selectEl.selectedIndex] || selectEl.options[0];
        if (trigger && activeOption) {
            trigger.textContent = activeOption.textContent;
            container.querySelectorAll('.custom-select-option').forEach(d => {
                d.classList.toggle('selected', d.dataset.value === selectEl.value);
            });
        }
    },

    replaceSceneNumber: null,
    selectedAiRatio: '16:9',
    currentReplaceTab: 'search',

    switchReplaceTab(tab) {
        this.currentReplaceTab = tab;
        
        // Update tab buttons
        document.querySelectorAll('.replace-tab-btn').forEach(btn => btn.classList.remove('active'));
        document.getElementById(`replace-tab-btn-${tab}`)?.classList.add('active');

        // Update tab bodies
        document.getElementById('replace-body-search')?.classList.toggle('hidden', tab !== 'search');
        document.getElementById('replace-body-ai')?.classList.toggle('hidden', tab !== 'ai');

        // Reset search results label
        const results = document.getElementById('replace-search-results');
        if (results) {
            results.innerHTML = `<div style="grid-column:1/-1; text-align:center; padding:2rem; color:var(--text-muted); font-size:0.8rem;">Type a query above and click Search or Generate to see results.</div>`;
        }
    },

    selectAiRatio(ratio, el) {
        this.selectedAiRatio = ratio;
        el.parentElement.querySelectorAll('.ratio-ai-btn').forEach(btn => btn.classList.remove('active'));
        el.classList.add('active');
    },

    switchReplaceTab(tabName) {
        document.querySelectorAll('.replace-tab-btn').forEach(btn => btn.classList.remove('active'));
        const activeBtn = document.getElementById(`replace-tab-btn-${tabName}`);
        if (activeBtn) activeBtn.classList.add('active');

        const searchBody = document.getElementById('replace-body-search');
        const aiBody = document.getElementById('replace-body-ai');
        const engineSelect = document.getElementById('replace-search-engine');

        if (tabName === 'ai') {
            if (searchBody) searchBody.classList.add('hidden');
            if (aiBody) aiBody.classList.remove('hidden');
        } else if (tabName === 'stock_videos') {
            if (searchBody) searchBody.classList.remove('hidden');
            if (aiBody) aiBody.classList.add('hidden');
            if (engineSelect) engineSelect.value = 'stock_videos';
            this.searchReplacementImages();
        } else {
            if (searchBody) searchBody.classList.remove('hidden');
            if (aiBody) aiBody.classList.add('hidden');
            if (engineSelect) {
                if (engineSelect.value === 'stock_videos') engineSelect.value = 'brave';
            }
            this.searchReplacementImages();
        }
    },

    openReplaceImageModal(sceneNum, action = 'replace', insertIndex = -1) {
        this.replaceSceneNumber = sceneNum;
        this.replaceAction = action;
        this.replaceInsertIndex = insertIndex;

        const modal = document.getElementById('replace-image-modal');
        const titleText = document.getElementById('replace-modal-title-text');
        const input = document.getElementById('replace-search-query');
        const engineSelect = document.getElementById('replace-search-engine');
        const aiPrompt = document.getElementById('replace-ai-prompt');
        const results = document.getElementById('replace-search-results');
        const previewImg = document.getElementById('replace-current-preview-img');
        const sceneBadge = document.getElementById('replace-modal-scene-badge');
        const searchTermBadge = document.getElementById('replace-modal-search-term-badge');
        const narrationText = document.getElementById('replace-modal-narration-text');
        const candidatesRow = document.getElementById('replace-modal-candidates-row');
        
        if (modal) {
            const scene = this.scenes.find(s => s.scene_number === sceneNum);
            const isStockVideoMode = (this.video && ['stock_videos', 'videos', 'video'].includes(this.video.image_source)) || (scene && (scene.media_type === 'video' || (scene.image_url && scene.image_url.includes('.mp4'))));

            if (titleText) {
                titleText.textContent = action === 'add' ? `Add Visual Option to Scene ${sceneNum}` : `Scene ${sceneNum} Media & Replacement Studio`;
            }
            if (sceneBadge) {
                sceneBadge.textContent = `Scene ${sceneNum}`;
            }
            if (previewImg && scene) {
                previewImg.src = scene.thumb_url ? resolveUrl(scene.thumb_url) : resolveUrl(scene.image_url || 'assets/img/placeholder.jpg');
            }
            if (narrationText && scene) {
                narrationText.textContent = scene.narration || '';
            }
            if (searchTermBadge && scene) {
                searchTermBadge.textContent = (scene.search_terms && scene.search_terms.length > 0) ? `Query: ${scene.search_terms[0]}` : '';
            }

            // Populate Candidates in modal
            if (candidatesRow && scene) {
                const altImages = scene.alt_images || [];
                const allImgs = [];
                if (scene.image_path) {
                    allImgs.push({ url: scene.image_url, thumb_url: scene.thumb_url || scene.image_url, path: scene.image_path, isSelected: true });
                }
                if (Array.isArray(altImages)) {
                    altImages.forEach(alt => {
                        if (alt.path && alt.path !== scene.image_path) {
                            allImgs.push({ url: alt.url, thumb_url: alt.thumb_url || alt.url, path: alt.path, isSelected: false });
                        }
                    });
                }
                candidatesRow.innerHTML = allImgs.map((img, idx) => `
                    <div class="media-thumb-wrapper ${img.isSelected ? 'selected' : ''}" 
                         style="width:54px; height:30px; cursor:pointer;"
                         onclick="Editor.selectSceneImage(${sceneNum}, '${img.path.replace(/\\/g, '\\\\')}', this); Editor.updateModalActivePreview('${(img.thumb_url || img.url).replace(/'/g, "\\'")}');"
                         title="Switch to candidate ${idx + 1}">
                        <img class="media-thumb-img" src="${resolveUrl(img.thumb_url || img.url)}" onerror="this.src='assets/img/placeholder.jpg'">
                    </div>
                `).join('');
            }

            // Set search input
            if (input && scene) {
                input.value = (scene.search_terms && scene.search_terms.length > 0) ? scene.search_terms[0] : (scene.visual_description || scene.narration || '');
            }
            if (aiPrompt && scene) {
                aiPrompt.value = scene.narration || '';
            }
            
            modal.classList.remove('hidden');
            
            // Intelligently switch to Stock Videos tab if video mode, or Web search if image mode
            if (isStockVideoMode) {
                if (engineSelect) engineSelect.value = 'stock_videos';
                this.switchReplaceTab('stock_videos');
            } else {
                if (engineSelect) engineSelect.value = this.defaultImageProvider || 'brave';
                this.switchReplaceTab('search');
            }

            if (typeof lucide !== 'undefined') lucide.createIcons();
        }
    },

    updateModalActivePreview(imageUrl) {
        const previewImg = document.getElementById('replace-current-preview-img');
        const previewVid = document.getElementById('replace-current-preview-vid');
        const isVid = (imageUrl || '').toLowerCase().includes('.mp4');

        if (isVid && previewVid) {
            previewVid.src = resolveUrl(imageUrl);
            previewVid.style.display = 'block';
            if (previewImg) previewImg.style.display = 'none';
        } else if (previewImg) {
            previewImg.src = resolveUrl(imageUrl);
            previewImg.style.display = 'block';
            if (previewVid) previewVid.style.display = 'none';
        }
    },

    closeReplaceImageModal() {
        const modal = document.getElementById('replace-image-modal');
        if (modal) modal.classList.add('hidden');
        this.replaceSceneNumber = null;
        this.replaceAction = null;
    },

    async searchReplacementImages() {
        const query = document.getElementById('replace-search-query')?.value?.trim();
        const results = document.getElementById('replace-search-results');
        const countBadge = document.getElementById('replace-results-count');
        const searchBtn = document.getElementById('btn-replace-search');
        const engine = document.getElementById('replace-search-engine')?.value || 'stock_videos';
        const isVideoEngine = (engine === 'stock_videos' || engine === 'videos' || engine === 'pexels' || engine === 'pixabay');
        
        if (!query) {
            Toast.error('Please enter a search keyword');
            return;
        }
        if (!results) return;

        results.innerHTML = `
            <div style="grid-column:1/-1; text-align:center; padding:3rem;">
                <div class="spinner" style="margin:0 auto; width:32px; height:32px;"></div>
                <div style="margin-top:10px; font-size:0.8rem; color:var(--text-muted); font-weight:600;">Searching ${isVideoEngine ? 'HD Stock Videos (Pexels & Pixabay)' : 'Web Photos'}...</div>
            </div>
        `;
        if (countBadge) countBadge.textContent = '';
        if (searchBtn) searchBtn.disabled = true;

        try {
            const aspect = this.video ? (this.video.aspect_ratio || '16:9') : '16:9';
            const data = await apiGet(`/api/image.php?q=${encodeURIComponent(query)}&engine=${encodeURIComponent(engine)}&aspect_ratio=${encodeURIComponent(aspect)}`);
            const images = data.images || [];
            
            if (images.length === 0) {
                results.innerHTML = `<div style="grid-column:1/-1; text-align:center; padding:2rem; color:var(--text-muted); font-size:0.8rem;">No ${isVideoEngine ? 'videos' : 'images'} found for "${query}". Try different keywords.</div>`;
                return;
            }

            if (countBadge) countBadge.textContent = `${images.length} Found`;

            results.innerHTML = images.map((img, idx) => {
                const isVid = img.media_type === 'video' || (img.url && img.url.includes('.mp4'));
                const thumb = img.thumb_url || img.url;
                const durTag = img.duration ? `${img.duration}s` : 'HD';
                const providerTag = img.provider || (isVid ? 'Stock Video' : 'Photo');

                return `
                    <div class="replace-result-thumb" 
                         onclick="Editor.replaceWithImage('${img.url.replace(/'/g, "\\'")}', this, '${isVid ? 'video' : 'image'}')"
                         style="position:relative; aspect-ratio:16/9; border-radius:8px; overflow:hidden; cursor:pointer; border:2px solid rgba(255,255,255,0.08); background:#06080D; transition:all 0.2s ease;"
                         title="Select ${isVid ? 'Stock Video' : 'Image'} (${providerTag})">
                        <img src="${resolveUrl(thumb)}" style="width:100%; height:100%; object-fit:cover;" onerror="this.parentElement.remove();">
                        
                        ${isVid ? `
                            <div style="position:absolute; top:5px; left:5px; background:rgba(0,0,0,0.75); color:var(--primary); font-size:0.65rem; font-weight:800; padding:1px 6px; border-radius:4px; display:flex; align-items:center; gap:3px;">
                                <span>🎬 VIDEO</span>
                            </div>
                            <div style="position:absolute; bottom:5px; right:5px; background:rgba(0,0,0,0.8); color:#fff; font-size:0.65rem; font-family:var(--font-mono); padding:1px 5px; border-radius:3px;">
                                ${durTag}
                            </div>
                        ` : ''}
                        
                        <div style="position:absolute; bottom:5px; left:5px; background:rgba(0,0,0,0.6); color:rgba(255,255,255,0.7); font-size:0.6rem; padding:1px 4px; border-radius:2px;">
                            ${providerTag}
                        </div>
                    </div>
                `;
            }).join('');

        } catch(e) {
            results.innerHTML = `<div style="grid-column:1/-1; text-align:center; padding:2rem; color:var(--danger); font-size:0.8rem;">Search failed: ${e.message}</div>`;
        } finally {
            if (searchBtn) searchBtn.disabled = false;
        }
    },

    async generateAiReplacementImage() {
        const prompt = document.getElementById('replace-ai-prompt')?.value?.trim();
        const results = document.getElementById('replace-search-results');
        const genBtn = document.getElementById('btn-replace-ai-generate');

        if (!prompt) {
            Toast.error('Please enter a description for the image.');
            return;
        }
        if (!results) return;

        results.innerHTML = `
            <div style="grid-column:1/-1; text-align:center; padding:3rem;">
                <div class="spinner" style="margin:0 auto; width:32px; height:32px;"></div>
                <div style="margin-top:10px; font-size:0.8rem; color:var(--text-muted); font-weight:600;">Generating AI Image with Meta AI...</div>
                <div style="margin-top:4px; font-size:0.7rem; color:var(--text-muted);">This usually takes 8 to 15 seconds.</div>
            </div>
        `;
        if (genBtn) genBtn.disabled = true;

        try {
            const data = await apiPost('/api/generate_ai_image.php', {
                video_id: this.videoId,
                prompt: prompt,
                aspect_ratio: this.selectedAiRatio
            });

            if (data.image_url) {
                // Render the single generated image in the results row so they can click it to replace
                results.innerHTML = `
                    <div style="grid-column:1/-1; font-size:0.75rem; color:var(--primary-light); font-weight:600; margin-bottom:4px; text-align:left;">Generated Image (Click to Swap):</div>
                    <div class="replace-result-thumb" 
                         onclick="Editor.replaceWithImage('${data.image_url.replace(/'/g, "\\'")}', this, 'image')"
                         style="position:relative; aspect-ratio:${this.selectedAiRatio === '16:9' ? '16/9' : (this.selectedAiRatio === '9:16' ? '9/16' : '1/1')}; border-radius:6px; overflow:hidden; cursor:pointer; border:2px solid transparent; background:rgba(0,0,0,0.4); transition:all 0.2s ease; grid-column:span 3"
                         title="Select Generated Image">
                        <img src="${resolveUrl(data.image_url)}" style="width:100%; height:100%; object-fit:cover;">
                    </div>
                `;
                Toast.success('AI Image generated! Click on it below to apply to the scene.');
            } else {
                results.innerHTML = `<div style="grid-column:1/-1; text-align:center; padding:2rem; color:var(--danger); font-size:0.8rem;">Generation failed. Please try again.</div>`;
            }
        } catch (e) {
            results.innerHTML = `<div style="grid-column:1/-1; text-align:center; padding:2rem; color:var(--danger); font-size:0.8rem;">Generation error: ${e.message}</div>`;
        } finally {
            if (genBtn) genBtn.disabled = false;
        }
    },

    async replaceWithImage(imageUrl, thumbEl, mediaType = 'image') {
        if (!this.replaceSceneNumber) return;
        
        // Visual indicator that it is downloading
        const results = document.getElementById('replace-search-results');
        if (results) {
            results.querySelectorAll('.replace-result-thumb').forEach(t => t.style.pointerEvents = 'none');
        }
        thumbEl.style.borderColor = 'var(--primary)';
        
        const loader = document.createElement('div');
        loader.style.cssText = 'position:absolute; top:0; left:0; width:100%; height:100%; background:rgba(0,0,0,0.7); display:flex; align-items:center; justify-content:center;';
        loader.innerHTML = '<div class="spinner" style="width:20px; height:20px;"></div>';
        thumbEl.appendChild(loader);

        try {
            const res = await apiPost('/api/download_custom_image.php', {
                video_id: this.videoId,
                scene_number: this.replaceSceneNumber,
                image_url: imageUrl,
                media_type: mediaType,
                action: this.replaceAction || 'replace',
                insert_index: this.replaceInsertIndex !== undefined ? this.replaceInsertIndex : -1,
                no_render: true
            });

            const assetLabel = mediaType === 'video' ? 'Stock video' : 'Image';
            const successMsg = this.replaceAction === 'add'
                ? `New ${assetLabel.toLowerCase()} option added successfully! Click 'Save & Re-render Video' to apply.`
                : `${assetLabel} option replaced locally! Click 'Save & Re-render Video' to apply.`;
            Toast.success(successMsg);
            this.closeReplaceImageModal();
            
            // Reload video studio workspace (shows the new image option, selected)
            await this.loadVideo();

        } catch(e) {
            Toast.error(`Failed to download selected ${mediaType}: ${e.message}`);
            loader.remove();
            if (results) {
                results.querySelectorAll('.replace-result-thumb').forEach(t => t.style.pointerEvents = 'auto');
            }
            thumbEl.style.borderColor = 'rgba(255,255,255,0.08)';
        }
    },

    async deleteImageOption(sceneNum, path) {
        if (!confirm('Are you sure you want to delete this media option?')) return;
        try {
            await apiPost('/api/delete_scene_image.php', {
                video_id: this.videoId,
                scene_number: sceneNum,
                image_path: path,
                no_render: true
            });
            Toast.success('Media option deleted successfully! Click \'Save & Re-render Video\' to apply.');
            await this.loadVideo();
        } catch (e) {
            Toast.error(`Failed to delete option: ${e.message}`);
        }
    }
};
