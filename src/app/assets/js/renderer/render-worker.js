/**
 * VidRush / VidPulse - Production Web Worker Video Rendering Pipeline
 * Executes non-blocking 30fps/60fps frame synthesis, WebGPU/2D compositing,
 * kinetic subtitle rasterization, WebCodecs hardware encoding, and ISOBMFF MP4 muxing.
 */

/* global importScripts, MP4Muxer, WebGPUCompositor, SubtitleDrawer, VideoEncoder, AudioEncoder, VideoFrame, AudioData */

// 1. Load dependencies using classic Worker importScripts
importScripts('mp4-muxer.js', 'webgpu-compositor.js', 'subtitle-drawer.js');

// State tracking and cancellation tokens
let activeJobId = 0;
let isJobRunning = false;
let isCancelled = false;
let videoEncoder = null;
let audioEncoder = null;
let compositor = null;
let mp4Muxer = null;
let preloadedBitmaps = new Map();

/**
 * Worker Message Router
 */
self.onmessage = async function(e) {
    const msg = e.data;
    if (!msg || !msg.type) return;

    if (msg.type === 'cancel') {
        isCancelled = true;
        activeJobId++;
        cleanup();
        self.postMessage({ type: 'cancelled', message: 'Render job cancelled by user.' });
        return;
    }

    if (msg.type === 'start') {
        // Concurrency Guard: If a job is already in progress, safely terminate it first
        if (isJobRunning) {
            isCancelled = true;
            activeJobId++;
            cleanup();
        }

        const currentJobId = ++activeJobId;
        isJobRunning = true;
        isCancelled = false;

        try {
            await executeRenderPipeline(
                currentJobId,
                msg.manifest,
                msg.audioData,
                msg.preferredCodec || 'avc1.640028',
                msg.hw || 'prefer-hardware'
            );
        } catch (err) {
            if (currentJobId === activeJobId && !isCancelled) {
                cleanup();
                self.postMessage({
                    type: 'error',
                    stage: err.stage || 'pipeline',
                    error: err.message || 'Unknown browser render error',
                    stack: err.stack || null
                });
            }
        } finally {
            if (currentJobId === activeJobId) {
                isJobRunning = false;
            }
        }
    }
};

/**
 * Main Render Pipeline Execution
 */
async function executeRenderPipeline(jobId, manifest, audioData, preferredCodec, hwPreference) {
    // 1. Comprehensive Environment & API Feature Detection
    if (typeof OffscreenCanvas === 'undefined') {
        const err = new Error('OffscreenCanvas is not supported in this browser worker environment.');
        err.stage = 'capabilities';
        throw err;
    }
    if (typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined') {
        const err = new Error('WebCodecs VideoEncoder API is not supported in this browser.');
        err.stage = 'capabilities';
        throw err;
    }

    // 2. Validate and Normalize Manifest & Dimensions
    if (!manifest || !Array.isArray(manifest.scenes) || manifest.scenes.length === 0) {
        const err = new Error('Invalid manifest: "scenes" array must contain at least one valid scene.');
        err.stage = 'validation';
        throw err;
    }

    // Ensure even dimensions for H.264 macroblock alignment (multiples of 2)
    const rawWidth = parseInt(manifest.width, 10) || 1920;
    const rawHeight = parseInt(manifest.height, 10) || 1080;
    const width = rawWidth % 2 === 0 ? rawWidth : rawWidth + 1;
    const height = rawHeight % 2 === 0 ? rawHeight : rawHeight + 1;
    const fps = Math.min(60, Math.max(15, parseInt(manifest.fps, 10) || 30));

    // Calculate total duration (prefer audio duration if available)
    let totalDuration = parseFloat(manifest.total_duration) || 0;
    if (audioData && audioData.duration && audioData.duration > 0.5) {
        totalDuration = audioData.duration;
    }
    if (totalDuration <= 0) {
        totalDuration = manifest.scenes.reduce((acc, s) => acc + (parseFloat(s.duration) || 5.0), 0);
    }
    totalDuration = Math.max(1.0, totalDuration);
    const totalFrames = Math.max(1, Math.round(totalDuration * fps));

    self.postMessage({
        type: 'progress',
        stage: 'preparing',
        progress: 5,
        message: 'Preloading scene media & audio waveforms...'
    });

    // 3. Preload and Validate Scene Media Bitmaps
    preloadedBitmaps.clear();
    for (let i = 0; i < manifest.scenes.length; i++) {
        if (isCancelled || jobId !== activeJobId) return;

        const scene = manifest.scenes[i];
        const candidateUrls = [scene.image_url, scene.thumb_url].filter(Boolean);
        let loadedBmp = null;

        for (const rawUrl of candidateUrls) {
            const fullUrl = rawUrl.startsWith('http') || rawUrl.startsWith('blob:') || rawUrl.startsWith('data:')
                ? rawUrl
                : (self.location.origin + (rawUrl.startsWith('/') ? rawUrl : '/' + rawUrl));

            try {
                const response = await fetch(fullUrl);
                if (!response.ok) throw new Error(`HTTP ${response.status}`);
                const blob = await response.blob();
                loadedBmp = await createImageBitmap(blob);
                if (loadedBmp) break;
            } catch (fetchErr) {
                // Silently try next candidate
            }
        }

        const primaryKey = scene.image_url || scene.thumb_url || `scene_${scene.scene_number || i + 1}`;
        if (loadedBmp) {
            preloadedBitmaps.set(primaryKey, loadedBmp);
            if (scene.image_url) preloadedBitmaps.set(scene.image_url, loadedBmp);
            if (scene.thumb_url) preloadedBitmaps.set(scene.thumb_url, loadedBmp);
        } else {
            // Generate deterministic, elegant placeholder bitmap
            const pCanvas = new OffscreenCanvas(width, height);
            const pCtx = pCanvas.getContext('2d');
            const grad = pCtx.createLinearGradient(0, 0, width, height);
            grad.addColorStop(0, '#0D1118');
            grad.addColorStop(0.5, '#161B24');
            grad.addColorStop(1, '#06070B');
            pCtx.fillStyle = grad;
            pCtx.fillRect(0, 0, width, height);

            pCtx.fillStyle = '#BEFF00';
            pCtx.font = `bold ${Math.round(height * 0.045)}px sans-serif`;
            pCtx.textAlign = 'center';
            pCtx.textBaseline = 'middle';
            pCtx.fillText(`SCENE ${scene.scene_number || (i + 1)}`, width / 2, height / 2 - 20);

            const placeholderBmp = pCanvas.transferToImageBitmap();
            preloadedBitmaps.set(primaryKey, placeholderBmp);
            if (scene.image_url) preloadedBitmaps.set(scene.image_url, placeholderBmp);
            if (scene.thumb_url) preloadedBitmaps.set(scene.thumb_url, placeholderBmp);
        }
    }

    if (isCancelled || jobId !== activeJobId) return;

    // 4. Initialize OffscreenCanvas, Compositor & Subtitle Rasterizer
    self.postMessage({
        type: 'progress',
        stage: 'initializing',
        progress: 15,
        message: 'Initializing hardware compositor & subtitle engine...'
    });

    const canvas = new OffscreenCanvas(width, height);
    compositor = new WebGPUCompositor(canvas, { width, height });
    await compositor.init();

    const subtitleDrawer = new SubtitleDrawer(canvas, manifest.caption_style || {});

    // 5. Initialize MP4 Container Muxer
    const audioSampleRate = audioData?.sampleRate || 44100;
    const audioChannels = audioData?.numberOfChannels || 2;

    mp4Muxer = new MP4Muxer({
        width,
        height,
        fps,
        audioSampleRate,
        audioChannels
    });

    // 6. Encode Audio Track (if audio data present)
    if (audioData && audioData.channels && audioData.channels.length > 0 && typeof AudioEncoder !== 'undefined') {
        try {
            audioEncoder = new AudioEncoder({
                output: (chunk, meta) => {
                    if (!isCancelled && jobId === activeJobId && mp4Muxer) {
                        mp4Muxer.addAudioChunk(chunk, meta);
                    }
                },
                error: (err) => console.warn('AudioEncoder warning:', err)
            });

            audioEncoder.configure({
                codec: 'mp4a.40.2',
                sampleRate: audioSampleRate,
                numberOfChannels: audioChannels,
                bitrate: 128000
            });

            const totalSamples = audioData.channels[0].length;
            const chunkSize = 1024;
            for (let i = 0; i < totalSamples; i += chunkSize) {
                if (isCancelled || jobId !== activeJobId) break;
                const count = Math.min(chunkSize, totalSamples - i);
                const audioFrameData = new Float32Array(count * audioChannels);
                for (let s = 0; s < count; s++) {
                    for (let c = 0; c < audioChannels; c++) {
                        audioFrameData[s * audioChannels + c] = audioData.channels[c][i + s] || 0;
                    }
                }
                const audioDataObj = new AudioData({
                    format: 'f32',
                    sampleRate: audioSampleRate,
                    numberOfFrames: count,
                    numberOfChannels: audioChannels,
                    timestamp: Math.round((i / audioSampleRate) * 1000000),
                    data: audioFrameData
                });
                audioEncoder.encode(audioDataObj);
                audioDataObj.close();
            }
            await audioEncoder.flush();
        } catch (audioErr) {
            console.warn('Audio encoding fallback note:', audioErr.message);
        }
    }

    if (isCancelled || jobId !== activeJobId) return;

    // 7. VideoEncoder Codec Negotiation with Sensible Fallbacks
    let encoderFatalError = null;
    videoEncoder = new VideoEncoder({
        output: (chunk, metadata) => {
            if (!isCancelled && jobId === activeJobId && mp4Muxer) {
                mp4Muxer.addVideoChunk(chunk, metadata);
            }
        },
        error: (err) => {
            console.error('VideoEncoder fatal error:', err);
            encoderFatalError = err;
        }
    });

    const targetBitrate = Math.min(8000000, Math.max(2500000, Math.round(width * height * fps * 0.10)));

    // Standard ordered fallback hierarchy
    const candidateCodecs = [
        preferredCodec,
        'avc1.42001f',     // H.264 Baseline Profile
        'avc1.4d001f',     // H.264 Main Profile
        'avc1.640028',     // H.264 High Profile Level 4.0
        'vp8',             // VP8 Fallback
        'vp09.00.10.08'    // VP9 Profile 0
    ].filter(Boolean);

    // Remove duplicates
    const uniqueCodecs = [...new Set(candidateCodecs)];
    const hwOptions = [hwPreference, 'no-preference', 'prefer-software'];

    let activeConfig = null;

    for (const codec of uniqueCodecs) {
        for (const hw of hwOptions) {
            const isAvc = codec.startsWith('avc1');
            const testConfig = {
                codec: codec,
                width: width,
                height: height,
                bitrate: targetBitrate,
                framerate: fps,
                hardwareAcceleration: hw
            };
            if (isAvc) {
                testConfig.avc = { format: 'avc' };
            }

            try {
                if (typeof VideoEncoder.isConfigSupported === 'function') {
                    const support = await VideoEncoder.isConfigSupported(testConfig);
                    if (support && support.supported) {
                        videoEncoder.configure(support.config || testConfig);
                        activeConfig = support.config || testConfig;
                        break;
                    }
                } else {
                    videoEncoder.configure(testConfig);
                    activeConfig = testConfig;
                    break;
                }
            } catch (confErr) {
                // Continue searching fallback list
            }
        }
        if (activeConfig) break;
    }

    if (!activeConfig) {
        const err = new Error('No supported WebCodecs video profile found on this browser.');
        err.stage = 'encoder_configuration';
        throw err;
    }

    self.postMessage({
        type: 'progress',
        stage: 'rendering',
        progress: 25,
        message: `Rendering frames with ${activeConfig.codec} (${activeConfig.hardwareAcceleration})...`
    });

    // 8. Deterministic Frame-by-Frame Render Loop
    let lastProgressTime = Date.now();

    for (let frameIdx = 0; frameIdx < totalFrames; frameIdx++) {
        if (isCancelled || jobId !== activeJobId) {
            cleanup();
            return;
        }
        if (encoderFatalError) {
            const err = new Error('Video encoding failed: ' + encoderFatalError.message);
            err.stage = 'encoding';
            throw err;
        }

        const t = frameIdx / fps;

        // Resolve active scene for timestamp t with robust boundary protection
        let activeScene = manifest.scenes[0];
        for (let sIdx = 0; sIdx < manifest.scenes.length; sIdx++) {
            const s = manifest.scenes[sIdx];
            const sStart = parseFloat(s.start_time) || 0.0;
            const sEnd = (s.end_time !== undefined && !isNaN(s.end_time))
                ? parseFloat(s.end_time)
                : sStart + (parseFloat(s.duration) || 5.0);

            if (t >= sStart && (t < sEnd || sIdx === manifest.scenes.length - 1)) {
                activeScene = s;
                break;
            }
        }

        const sceneStart = parseFloat(activeScene.start_time) || 0.0;
        const sceneDur = Math.max(0.1, parseFloat(activeScene.duration) || 5.0);
        const sceneProgress = Math.max(0.0, Math.min(1.0, (t - sceneStart) / sceneDur));

        const imgKey = activeScene.image_url || activeScene.thumb_url || `scene_${activeScene.scene_number || 1}`;
        const bitmap = preloadedBitmaps.get(imgKey);

        // A. Render Motion Compositor Frame
        compositor.renderFrame(bitmap, activeScene.motion || {}, sceneProgress);

        // B. Burn Kinetic Subtitles (if captions are enabled)
        if (!manifest.no_captions) {
            subtitleDrawer.draw(t, manifest.all_words || []);
        }

        // C. Construct and Dispatch VideoFrame
        const frameTimestampMicros = Math.round(t * 1000000);
        const frameDurationMicros  = Math.round((1 / fps) * 1000000);

        let videoFrame = null;
        try {
            videoFrame = new VideoFrame(canvas, {
                timestamp: frameTimestampMicros,
                duration: frameDurationMicros
            });

            // Keyframe interval every 1.5 seconds for fast random seeking
            const isKeyFrame = (frameIdx % Math.round(fps * 1.5) === 0);
            videoEncoder.encode(videoFrame, { keyFrame: isKeyFrame });
        } finally {
            if (videoFrame) {
                videoFrame.close();
            }
        }

        // D. Throttled UI Progress Telemetry (~100ms interval)
        const now = Date.now();
        if (now - lastProgressTime > 100 || frameIdx === totalFrames - 1) {
            lastProgressTime = now;
            const pct = Math.round(25 + ((frameIdx + 1) / totalFrames) * 62);
            self.postMessage({
                type: 'progress',
                stage: 'rendering',
                progress: pct,
                current_frame: frameIdx + 1,
                total_frames: totalFrames,
                message: `Rendering & encoding frame ${frameIdx + 1} of ${totalFrames} (${pct}%)...`
            });
        }
    }

    if (isCancelled || jobId !== activeJobId) {
        cleanup();
        return;
    }

    self.postMessage({
        type: 'progress',
        stage: 'muxing',
        progress: 90,
        message: 'Finalizing H.264 bitstream & muxing ISOBMFF container...'
    });

    // 9. Flush Encoders
    await videoEncoder.flush();

    // 10. Finalize MP4 Blob
    const mp4Blob = mp4Muxer.finalize();

    self.postMessage({
        type: 'progress',
        stage: 'completed',
        progress: 100,
        message: 'Video rendering finished successfully!'
    });

    // 11. Post Completed Result to Main Thread
    self.postMessage({
        type: 'completed',
        blob: mp4Blob,
        file_size: mp4Blob.size,
        duration: totalDuration
    });

    cleanup();
}

/**
 * Idempotent Resource Cleanup
 */
function cleanup() {
    if (videoEncoder && videoEncoder.state !== 'closed') {
        try { videoEncoder.close(); } catch (e) {}
        videoEncoder = null;
    }
    if (audioEncoder && audioEncoder.state !== 'closed') {
        try { audioEncoder.close(); } catch (e) {}
        audioEncoder = null;
    }
    if (compositor) {
        try { compositor.destroy(); } catch (e) {}
        compositor = null;
    }
    if (preloadedBitmaps && preloadedBitmaps.size > 0) {
        for (const bmp of preloadedBitmaps.values()) {
            if (bmp && typeof bmp.close === 'function') {
                try { bmp.close(); } catch (e) {}
            }
        }
        preloadedBitmaps.clear();
    }
    mp4Muxer = null;
}
