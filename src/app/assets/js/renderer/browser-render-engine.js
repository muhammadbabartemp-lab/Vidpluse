/**
 * VidRush / VidPulse - Main Thread Browser Render Engine Orchestrator
 * Coordinates feature detection, Web Worker spawning, progress reporting,
 * secure artifact upload, and seamless bi-directional fallback to VPS Render Farm.
 */

/* global BrowserRendererCapabilities, Toast, apiGet */

class BrowserRenderEngine {
    logs = [];
    worker = null;
    activeVideoId = null;
    isRendering = false;
    attemptId = 0;
    startTime = 0;
    videoTitle = 'Video';
    isCancelled = false;
    vpsPollInterval = null;

    constructor() {
        this.logs = [];
        this.worker = null;
        this.activeVideoId = null;
        this.isRendering = false;
        this.attemptId = 0;
        this.startTime = 0;
        this.videoTitle = 'Video';
        this.logs = [];
        this.isCancelled = false;
        this.vpsPollInterval = null;
    }

    /**
     * Start rendering a video project in the browser
     * @param {string} videoId
     * @param {object} [options]
     * @param {string} [options.title] - Human-readable title
     * @param {function} [options.onProgress] - (stage, percent, message, currentFrame, totalFrames) => void
     * @param {function} [options.onSuccess] - (result) => void
     * @param {function} [options.onError] - (error, fallbackTriggered) => void
     * @param {function} [options.onFallback] - (reason) => void
     */
    async render(videoId, options = {}) {
        this.activeVideoId = videoId;
        this.videoTitle = options.title || 'Video ' + videoId;
        this.isRendering = true;
        this.startTime = Date.now();

        const onProgress = options.onProgress || (() => {});
        const onSuccess  = options.onSuccess  || (() => {});
        const onError    = options.onError    || (() => {});
        const onFallback = options.onFallback || (() => {});

        this.showFloatingWidget(this.videoTitle, 5, 'Initializing browser render engine...');
        this.addLog('INFO', 'Starting browser video synthesis pipeline for video ' + videoId);

        // Send initial heartbeat asynchronously
        apiPost('/api/browser_render_progress.php', {
            video_id: videoId,
            progress: 5,
            stage: 'initializing',
            message: 'Initializing browser render engine...'
        }).then(hb => {
            if (hb?.data?.attempt_id) this.attemptId = hb.data.attempt_id;
        }).catch(e => {
            console.warn('Initial progress heartbeat note:', e);
        });

        try {
            // 1. Check Browser Capabilities
            this.addLog('INFO', 'Checking WebCodecs and canvas hardware capabilities...');
            const caps = await BrowserRendererCapabilities.check();
            this.addLog('INFO', `Capabilities resolved: Codec=${caps.preferredVideoCodec}, HW=${caps.hardwareAcceleration}, Supported=${caps.supported}`);

            if (!caps.supported) {
                this.addLog('WARN', 'Browser rendering not supported on this device. Switching to VPS fallback.');
                console.warn('Browser rendering not supported on this client/device. Falling back to VPS...', caps);
                this.updateFloatingWidget(this.videoTitle, 5, 'Switching to VPS Render Farm...');
                onFallback('Browser hardware acceleration / WebCodecs not supported on this device.');
                return this.triggerVpsFallback(videoId, 'Browser unsupported (WebCodecs/Canvas missing)', options);
            }

            // 2. Fetch Project Render Manifest
            this.addLog('INFO', 'Fetching project render specification manifest...');
            onProgress('manifest', 5, 'Fetching project render specification...', 0, 100);
            this.updateFloatingWidget(this.videoTitle, 8, 'Loading project assets...');
            const manifestUrl = `/api/render_manifest.php?video_id=${encodeURIComponent(videoId)}`;
            const manifest = await apiGet(manifestUrl);

            if (!manifest || !manifest.success || !manifest.scenes || manifest.scenes.length === 0) {
                const errText = manifest?.error || 'Failed to load project render manifest.';
                this.addLog('ERROR', errText);
                throw new Error(errText);
            }
            this.addLog('INFO', `Manifest loaded: ${manifest.scenes.length} scenes, ${manifest.total_duration}s total duration.`);

            // 2.5 Decode Audio in Main Thread (where Web Audio API is available)
            let audioData = null;
            if (manifest.combined_audio_url) {
                try {
                    this.addLog('INFO', 'Downloading & decoding voiceover audio track...');
                    const audioResp = await fetch(manifest.combined_audio_url);
                    if (audioResp.ok) {
                        const audioArrayBuf = await audioResp.arrayBuffer();
                        const AudioCtxClass = window.AudioContext || window.webkitAudioContext;
                        if (AudioCtxClass) {
                            const actx = new AudioCtxClass({ sampleRate: 44100 });
                            const audioBuffer = await actx.decodeAudioData(audioArrayBuf);
                            await actx.close();

                            const channels = [];
                            for (let c = 0; c < audioBuffer.numberOfChannels; c++) {
                                channels.push(audioBuffer.getChannelData(c));
                            }
                            audioData = {
                                numberOfChannels: audioBuffer.numberOfChannels,
                                sampleRate: audioBuffer.sampleRate,
                                duration: audioBuffer.duration,
                                channels: channels
                            };
                            this.addLog('INFO', `Audio decoded: ${audioBuffer.numberOfChannels}ch, ${audioBuffer.sampleRate}Hz, ${audioBuffer.duration.toFixed(2)}s`);
                        }
                    }
                } catch (audioErr) {
                    this.addLog('WARN', 'Voiceover audio decode note: ' + audioErr.message);
                }
            }

            // 3. Initialize Worker
            this.addLog('INFO', 'Spawning dedicated background rendering Web Worker...');
            onProgress('worker', 10, 'Spawning background render worker...', 0, 100);
            this.updateFloatingWidget(this.videoTitle, 12, 'Synthesizing scene frames...');
            if (this.worker) {
                this.worker.terminate();
                this.worker = null;
            }

            const workerUrl = '/assets/js/renderer/render-worker.js?t=' + Date.now();
            this.worker = new Worker(workerUrl);

            let lastDbHeartbeat = Date.now();

            // 4. Handle Worker Communication
            return new Promise((resolve, reject) => {
                this.worker.onmessage = async (e) => {
                    const msg = e.data;
                    if (!msg || !msg.type) return;

                    if (msg.type === 'progress') {
                        this.addLog('RENDER', `[${msg.stage}] ${msg.message}`);
                        onProgress(msg.stage, msg.progress, msg.message, msg.current_frame || 0, msg.total_frames || 0);
                        this.updateFloatingWidget(this.videoTitle, msg.progress, msg.message);

                        // Periodically record progress into MySQL database every ~2.5 seconds
                        const now = Date.now();
                        if (now - lastDbHeartbeat > 2500) {
                            lastDbHeartbeat = now;
                            apiPost('/api/browser_render_progress.php', {
                                video_id: videoId,
                                attempt_id: this.attemptId,
                                progress: msg.progress,
                                stage: msg.stage,
                                message: msg.message
                            }).catch(() => {});
                        }
                    }

                    else if (msg.type === 'completed') {
                        this.addLog('SUCCESS', `Frame synthesis complete! Final MP4 size: ${(msg.blob.size / 1024 / 1024).toFixed(2)} MB`);
                        onProgress('uploading', 92, 'Uploading finalized MP4 to cloud storage...', 100, 100);
                        this.updateFloatingWidget(this.videoTitle, 92, 'Uploading MP4 to cloud storage...');
                        try {
                            const uploadRes = await this.uploadRenderedMp4(videoId, msg.blob, msg.duration);
                            this.addLog('SUCCESS', 'Video artifact uploaded to cloud storage successfully!');
                            this.isRendering = false;
                            this.worker.terminate();
                            this.worker = null;
                            onProgress('completed', 100, 'Video rendering complete!', 100, 100);
                            this.completeFloatingWidget('✓ Video Render Complete!');
                            if (typeof Toast !== 'undefined') {
                                Toast.success('🎉 Video rendered & saved successfully!');
                            }
                            onSuccess(uploadRes);
                            resolve(uploadRes);
                        } catch (uploadErr) {
                            this.addLog('ERROR', 'Artifact upload failed: ' + uploadErr.message);
                            console.error('Artifact upload failed:', uploadErr);
                            this.isRendering = false;
                            this.worker.terminate();
                            this.worker = null;
                            onFallback('Artifact upload failed: ' + uploadErr.message);
                            this.triggerVpsFallback(videoId, 'Browser upload error: ' + uploadErr.message, options)
                                .then(resolve)
                                .catch(reject);
                        }
                    }

                    else if (msg.type === 'error') {
                        this.addLog('ERROR', 'Worker render error: ' + msg.error);
                        console.error('Worker render error:', msg.error);
                        this.isRendering = false;
                        this.worker.terminate();
                        this.worker = null;
                        this.updateFloatingWidget(this.videoTitle, 10, 'Falling back to VPS...');
                        onFallback('Browser render error: ' + msg.error);
                        this.triggerVpsFallback(videoId, 'Browser worker error: ' + msg.error, options)
                            .then(resolve)
                            .catch(reject);
                    }

                    else if (msg.type === 'cancelled') {
                        this.addLog('WARN', 'Render job cancelled by user.');
                        this.isRendering = false;
                        this.worker.terminate();
                        this.worker = null;
                        this.hideFloatingWidget();
                        onError(new Error('Render cancelled'), false);
                        reject(new Error('Render cancelled'));
                    }
                };

                this.worker.onerror = (err) => {
                    this.addLog('FATAL', 'Worker thread error: ' + (err.message || 'Unknown error'));
                    console.error('Worker thread fatal error:', err);
                    this.isRendering = false;
                    if (this.worker) this.worker.terminate();
                    this.worker = null;
                    this.updateFloatingWidget(this.videoTitle, 10, 'Falling back to VPS...');
                    onFallback('Worker initialization failed: ' + (err.message || 'Unknown error'));
                    this.triggerVpsFallback(videoId, 'Worker thread crash', options)
                        .then(resolve)
                        .catch(reject);
                };

                // Start Worker Pipeline
                this.worker.postMessage({
                    type: 'start',
                    manifest: manifest,
                    audioData: audioData,
                    preferredCodec: caps.preferredVideoCodec || 'avc1.640028',
                    hw: caps.hardwareAcceleration || 'prefer-hardware'
                });
            });

        } catch (err) {
            console.error('Browser render setup error:', err);
            this.isRendering = false;
            this.addLog('ERROR', 'Browser render setup error: ' + err.message);
            onFallback('Browser setup error: ' + err.message);
            return this.triggerVpsFallback(videoId, 'Browser setup error: ' + err.message, options);
        }
    }

    addLog(level, msg) {
        if (!Array.isArray(this.logs)) this.logs = [];
        const time = new Date().toTimeString().split(' ')[0];
        const line = `[${time}] [${level}] ${msg}`;
        this.logs.push(line);
        if (this.logs.length > 200) this.logs.shift();
        
        const consoleEl = document.getElementById('browser-render-console-text');
        if (consoleEl) {
            consoleEl.textContent = this.logs.join('\n');
            consoleEl.scrollTop = consoleEl.scrollHeight;
        }
    }

    getLogsText() {
        if (!Array.isArray(this.logs) || this.logs.length === 0) return 'No logs recorded yet.';
        return this.logs.join('\n');
    }

    copyLogs() {
        const text = this.getLogsText();
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text);
        }
        if (typeof Toast !== 'undefined') {
            Toast.success('Logs copied to clipboard!');
        }
    }

    openLogModal() {
        let modal = document.getElementById('browser-render-log-modal');
        if (!modal) {
            modal = document.createElement('div');
            modal.id = 'browser-render-log-modal';
            modal.style.cssText = `
                position: fixed; inset: 0; background: rgba(0,0,0,0.75);
                z-index: 100000; display: flex; align-items: center; justify-content: center;
                backdrop-filter: blur(6px); font-family: monospace;
            `;
            modal.innerHTML = `
                <div style="background:#090B10; border:1px solid rgba(190,255,0,0.3); width:90%; max-width:680px; border-radius:12px; box-shadow:0 20px 50px rgba(0,0,0,0.8); display:flex; flex-direction:column; overflow:hidden;">
                    <div style="display:flex; justify-content:space-between; align-items:center; padding:12px 16px; border-bottom:1px solid rgba(255,255,255,0.1); background:#0F121C;">
                        <div style="display:flex; align-items:center; gap:8px;">
                            <span style="display:inline-block; width:8px; height:8px; border-radius:50%; background:#BEFF00;"></span>
                            <span style="color:#BEFF00; font-weight:700; font-size:0.85rem;">Browser Render Engine Console Logs</span>
                        </div>
                        <div style="display:flex; gap:8px;">
                            <button type="button" onclick="window.browserRenderEngine.copyLogs()" style="background:rgba(255,255,255,0.1); border:none; color:#fff; padding:4px 10px; border-radius:4px; font-size:0.75rem; cursor:pointer;">Copy</button>
                            <button type="button" onclick="document.getElementById('browser-render-log-modal').style.display='none'" style="background:transparent; border:none; color:#888; cursor:pointer; font-size:16px; padding:0 4px;">✕</button>
                        </div>
                    </div>
                    <pre id="browser-render-console-text" style="margin:0; padding:14px; background:#04060A; color:#38BDF8; font-size:0.75rem; max-height:380px; overflow-y:auto; line-height:1.5; white-space:pre-wrap;"></pre>
                </div>
            `;
            document.body.appendChild(modal);
        }
        modal.style.display = 'flex';
        const consoleEl = document.getElementById('browser-render-console-text');
        if (consoleEl) {
            consoleEl.textContent = this.getLogsText();
            consoleEl.scrollTop = consoleEl.scrollHeight;
        }
    }

    // ==========================================
    // NON-BLOCKING FLOATING BACKGROUND RENDER WIDGET
    // ==========================================

    showFloatingWidget(title, pct, message) {
        let el = document.getElementById('floating-browser-render-widget');
        if (!el) {
            el = document.createElement('div');
            el.id = 'floating-browser-render-widget';
            el.style.cssText = `
                position: fixed;
                bottom: 24px;
                right: 24px;
                width: 360px;
                background: rgba(15, 18, 28, 0.95);
                border: 1px solid rgba(190, 255, 0, 0.35);
                border-radius: 12px;
                padding: 14px 16px;
                box-shadow: 0 12px 40px rgba(0,0,0,0.7), 0 0 20px rgba(190,255,0,0.1);
                backdrop-filter: blur(12px);
                z-index: 99999;
                font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
                color: #fff;
                display: flex;
                flex-direction: column;
                gap: 8px;
                transition: all 0.3s ease;
            `;
            document.body.appendChild(el);
        }

        el.style.display = 'flex';
        el.innerHTML = `
            <div style="display:flex; justify-content:space-between; align-items:center;">
                <div style="display:flex; align-items:center; gap:8px;">
                    <span style="display:inline-block; width:8px; height:8px; border-radius:50%; background:#BEFF00; box-shadow:0 0 8px #BEFF00; animation:pulse 1.5s infinite;"></span>
                    <span style="font-size:0.75rem; font-weight:800; text-transform:uppercase; letter-spacing:0.5px; color:#BEFF00;">Background Render</span>
                </div>
                <div style="display:flex; align-items:center; gap:8px;">
                    <button type="button" onclick="window.browserRenderEngine.openLogModal()" style="background:rgba(255,255,255,0.08); border:1px solid rgba(255,255,255,0.15); color:#94A3B8; cursor:pointer; font-size:0.68rem; font-weight:600; padding:2px 6px; border-radius:4px;" title="View Live Console Logs">📋 Logs</button>
                    <span id="float-render-pct" style="font-size:0.8rem; font-weight:800; font-family:monospace; color:#fff;">${pct}%</span>
                    <button type="button" onclick="window.browserRenderEngine.cancel()" title="Cancel render" style="background:transparent; border:none; color:#888; cursor:pointer; font-size:14px; padding:0 2px; line-height:1;">✕</button>
                </div>
            </div>
            <div style="font-size:0.82rem; font-weight:600; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; color:#fff;" id="float-render-title">
                ${title || 'Video Project'}
            </div>
            <div style="font-size:0.72rem; color:#94A3B8; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;" id="float-render-msg">
                ${message || 'Rendering...'}
            </div>
            <div style="width:100%; height:6px; background:rgba(255,255,255,0.1); border-radius:3px; overflow:hidden; margin-top:2px;">
                <div id="float-render-bar" style="width:${pct}%; height:100%; background:linear-gradient(90deg, #BEFF00, #00F2FE); border-radius:3px; transition:width 0.2s ease;"></div>
            </div>
            <div style="font-size:0.68rem; color:#64748B; margin-top:2px;">
                ⚡ You can browse or edit freely while this finishes in background.
            </div>
        `;
    }

    updateFloatingWidget(title, pct, message) {
        const pctEl = document.getElementById('float-render-pct');
        const msgEl = document.getElementById('float-render-msg');
        const barEl = document.getElementById('float-render-bar');
        const titleEl = document.getElementById('float-render-title');

        if (pctEl) pctEl.textContent = Math.round(pct) + '%';
        if (msgEl) msgEl.textContent = message || 'Processing...';
        if (barEl) barEl.style.width = Math.round(pct) + '%';
        if (titleEl && title) titleEl.textContent = title;
    }

    completeFloatingWidget(successMsg) {
        const pctEl = document.getElementById('float-render-pct');
        const msgEl = document.getElementById('float-render-msg');
        const barEl = document.getElementById('float-render-bar');

        if (pctEl) pctEl.textContent = '100%';
        if (msgEl) {
            msgEl.textContent = successMsg || '✓ Render Complete!';
            msgEl.style.color = '#BEFF00';
            msgEl.style.fontWeight = '700';
        }
        if (barEl) {
            barEl.style.width = '100%';
            barEl.style.background = '#BEFF00';
        }

        setTimeout(() => {
            this.hideFloatingWidget();
        }, 4000);
    }

    hideFloatingWidget() {
        const el = document.getElementById('floating-browser-render-widget');
        if (el) {
            el.style.opacity = '0';
            el.style.transform = 'translateY(10px)';
            setTimeout(() => {
                if (el) el.style.display = 'none';
            }, 300);
        }
    }

    /**
     * Upload rendered MP4 Blob to server storage
     */
    async uploadRenderedMp4(videoId, mp4Blob, duration) {
        const formData = new FormData();
        formData.append('video_id', videoId);
        formData.append('video_file', mp4Blob, `${videoId}.mp4`);
        formData.append('render_duration', String(duration || 0));
        formData.append('render_time_seconds', String(((Date.now() - this.startTime) / 1000).toFixed(2)));

        const resp = await fetch('/api/upload_browser_render.php', {
            method: 'POST',
            body: formData,
            headers: {
                // Auth cookie automatically attached by browser
            }
        });

        if (!resp.ok) {
            const errData = await resp.json().catch(() => ({}));
            throw new Error(errData.error || `Server returned HTTP ${resp.status}`);
        }

        return await resp.json();
    }

    /**
     * Automatic Fallback to VPS Render Farm
     */
    async triggerVpsFallback(videoId, reason, options = {}) {
        if (this.isCancelled) {
            console.log('Skipping VPS fallback: render was cancelled by user.');
            return;
        }

        const onProgress = options.onProgress || (() => {});
        const onError    = options.onError    || (() => {});

        console.info(`Triggering VPS Fallback for Video ${videoId} (Reason: ${reason})...`);
        this.addLog('INFO', `Switching to VPS Render Farm fallback (${reason})...`);
        onProgress('vps_fallback', 10, `Switching to VPS Render Farm (${reason})...`, 0, 100);

        try {
            const resp = await fetch('/api/save_editor.php', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    video_id: videoId,
                    force_vps: true
                })
            });

            if (!resp.ok) {
                const errData = await resp.json().catch(() => ({}));
                throw new Error(errData.error || 'Failed to dispatch render job to VPS');
            }

            // Start VPS polling
            this.pollVpsProgress(videoId, options);
        } catch (vpsErr) {
            console.error('VPS Fallback failed:', vpsErr);
            this.addLog('ERROR', 'VPS Fallback failed: ' + vpsErr.message);
            onError(vpsErr, false);
            throw vpsErr;
        }
    }

    /**
     * Poll VPS telemetry until completed
     */
    pollVpsProgress(videoId, options = {}) {
        const onProgress = options.onProgress || (() => {});
        const onSuccess  = options.onSuccess  || (() => {});
        const onError    = options.onError    || (() => {});

        if (this.vpsPollInterval) clearInterval(this.vpsPollInterval);

        this.vpsPollInterval = setInterval(async () => {
            if (this.isCancelled) {
                clearInterval(this.vpsPollInterval);
                return;
            }
            try {
                const data = await apiGet(`/api/status.php?video_id=${encodeURIComponent(videoId)}`);
                const video = data.video;

                const progressPct = data.live_progress?.progress || video.progress || 0;
                const progressMsg = data.live_progress?.message || 'VPS rendering in progress...';
                const stage       = data.live_progress?.step || 'vps_render';

                onProgress(stage, progressPct, `🖥️ VPS Farm: ${progressMsg}`, 0, 100);

                if (video.status === 'completed') {
                    clearInterval(this.vpsPollInterval);
                    onProgress('completed', 100, 'Video rendered successfully by VPS!', 100, 100);
                    onSuccess(data);
                } else if (video.status === 'failed' || video.status === 'cancelled') {
                    clearInterval(this.vpsPollInterval);
                    if (video.status === 'failed') {
                        onError(new Error(video.error_message || 'VPS rendering failed'), false);
                    }
                }
            } catch (pollErr) {
                console.warn('VPS Polling error:', pollErr);
            }
        }, 2000);
    }

    /**
     * Cancel active render job
     */
    cancel() {
        this.isCancelled = true;
        this.isRendering = false;

        if (this.vpsPollInterval) {
            clearInterval(this.vpsPollInterval);
            this.vpsPollInterval = null;
        }

        if (this.worker) {
            try { this.worker.postMessage({ type: 'cancel' }); } catch(e) {}
            try { this.worker.terminate(); } catch(e) {}
            this.worker = null;
        }

        if (this.activeVideoId) {
            apiPost('/api/cancel.php', { video_id: this.activeVideoId }).catch(() => {});
        }

        localStorage.removeItem('vidpulse_active_browser_render');
        this.hideFloatingWidget();
        this.addLog('WARN', 'Render cancelled by user.');

        if (typeof Toast !== 'undefined') {
            Toast.info('Rendering stopped.');
        }
    }
}

// Global Singleton Instance
window.browserRenderEngine = new BrowserRenderEngine();
