/**
 * VidPulse AI Desktop - Asset Downloader & Local Cache Manager
 * Handles parallel multi-stream downloads of images, stock footage, and AI assets with fallback ladders.
 */

const axios = require('axios');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { ffmpegPath } = require('../utils/binaries');

// A download with no new bytes for this long is treated as dead
const DOWNLOAD_IDLE_MS = 20000;
// Floor for the whole-file limit (timeout x 3), so big stock clips on slow lines still finish
const DOWNLOAD_MIN_TOTAL_MS = 120000;
// One scene (all its candidates and the backup) may never hold up the rest of the job longer than this
const SCENE_DOWNLOAD_LIMIT_MS = 6 * 60 * 1000;

class AssetManager {
    /**
     * Download a media file to local destination
     */
    static async downloadFile(url, destPath, timeoutMs = 25000, { signal = null } = {}) {
        if (!url) throw new Error('Missing URL');

        const dir = path.dirname(destPath);
        if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

        // If local file path
        if (fs.existsSync(url)) {
            fs.copyFileSync(url, destPath);
            return destPath;
        }
        if (signal && signal.aborted) throw AssetManager.abortedError();

        // Written under a temporary name and moved into place only when complete, so a download that was
        // given up on (and may still be running) never leaves or overwrites a half-written scene file
        const tmpPath = `${destPath}.${process.pid}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}.part`;

        // Wikimedia requires an identifiable client; open web hosts require standard browser User-Agent
        let parsedOrigin = '';
        try { parsedOrigin = new URL(url).origin; } catch (_) {}
        const isWiki = url.includes('wikimedia.org') || url.includes('wikipedia.org');
        const userAgent = isWiki
            ? 'VidPulseAI-Desktop/1.0 (local offline desktop video creation app)'
            : 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

        const request = () => axios({
            method: 'GET',
            url: url,
            responseType: 'stream',
            timeout: timeoutMs,
            maxRedirects: 5,
            ...(signal ? { signal } : {}),
            headers: {
                'User-Agent': userAgent,
                'Accept': 'image/avif,image/webp,image/apng,image/svg+xml,image/*,video/*;q=0.9,*/*;q=0.8',
                'Accept-Language': 'en-US,en;q=0.9',
                ...(parsedOrigin ? { 'Referer': parsedOrigin + '/' } : {})
            }
        });
        const attempt = async () => {
            let response;
            try {
                response = await request();
            } catch (err) {
                const status = err.response && err.response.status;
                if (status !== 429 && status !== 503) throw err;
                if (signal && signal.aborted) throw AssetManager.abortedError();
                await new Promise(r => setTimeout(r, 2000));
                if (signal && signal.aborted) throw AssetManager.abortedError();
                response = await request();
            }

            // Some sites answer blocked hotlinks with an HTML page and status 200
            const contentType = String(response.headers['content-type'] || '').toLowerCase();
            if (contentType && !/^(image|video)\/|application\/octet-stream|binary\//.test(contentType)) {
                response.data.destroy();
                throw new Error(`Not a media file (${contentType})`);
            }
            await AssetManager.saveStream(response, tmpPath, timeoutMs, signal);
            if (signal && signal.aborted) {
                try { fs.unlinkSync(tmpPath); } catch (e) {}
                throw AssetManager.abortedError();
            }
            AssetManager.moveIntoPlace(tmpPath, destPath);
            return destPath;
        };

        try {
            return await attempt();
        } catch (err) {
            if (signal && signal.aborted) throw AssetManager.abortedError();
            // A connection that died mid-file usually works on a second try with a brief pause
            if (!/stalled|incomplete|aborted|ECONNRESET|ETIMEDOUT|socket hang up|timeout/i.test(err.message || err.code || '')) throw err;
            await new Promise(r => setTimeout(r, 600));
            if (signal && signal.aborted) throw AssetManager.abortedError();
            console.warn(`[AssetManager] Download interrupted (${err.message}); retrying once`);
            return await attempt();
        } finally {
            try { if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath); } catch (e) { /* in use: harmless leftover */ }
        }
    }

    static abortedError() {
        const err = new Error('Download given up (took too long)');
        err.code = 'DOWNLOAD_ABORTED';
        return err;
    }

    /** Replace destPath with the finished temp file (rename; copy when the target is briefly locked) */
    static moveIntoPlace(tmpPath, destPath) {
        try {
            fs.renameSync(tmpPath, destPath);
        } catch (err) {
            fs.copyFileSync(tmpPath, destPath);
            try { fs.unlinkSync(tmpPath); } catch (e) {}
        }
    }

    /**
     * Write a download to disk. Settles on every outcome: a source stream that errors, closes
     * early or stops sending data rejects (a hung download used to block the whole job).
     * Partial files are deleted.
     */
    static saveStream(response, destPath, timeoutMs, signal = null) {
        const source = response.data;
        const expected = parseInt(response.headers['content-length'], 10) || 0;
        let received = 0;

        return new Promise((resolve, reject) => {
            let settled = false;
            const writer = fs.createWriteStream(destPath);
            const fail = (err) => {
                if (settled) return;
                settled = true;
                clearTimeout(idleTimer);
                clearTimeout(totalTimer);
                source.destroy();
                writer.destroy();
                writer.once('close', () => { try { if (fs.existsSync(destPath)) fs.unlinkSync(destPath); } catch (e) {} });
                reject(err);
            };

            // No bytes for a while: the connection is dead even if no error arrives
            let idleTimer = null;
            const resetIdle = () => {
                clearTimeout(idleTimer);
                idleTimer = setTimeout(() => fail(new Error(`Download stalled (no data for ${DOWNLOAD_IDLE_MS / 1000}s)`)), DOWNLOAD_IDLE_MS);
            };
            // Hard cap on the whole file, however slowly it trickles in
            const totalTimer = setTimeout(() => fail(new Error('Download took too long')), Math.max(timeoutMs * 3, DOWNLOAD_MIN_TOTAL_MS));

            resetIdle();
            if (signal) {
                if (signal.aborted) { fail(AssetManager.abortedError()); return; }
                signal.addEventListener('abort', () => fail(AssetManager.abortedError()), { once: true });
            }
            source.on('data', (chunk) => { received += chunk.length; resetIdle(); });
            source.on('error', (err) => fail(err));
            source.on('aborted', () => fail(new Error('Download aborted by the server')));
            source.on('close', () => {
                if (!source.readableEnded) fail(new Error('Download connection closed early'));
            });
            writer.on('error', (err) => fail(err));
            writer.on('finish', () => {
                if (settled) return;
                if (expected && received < expected) {
                    fail(new Error(`Download incomplete (${received} of ${expected} bytes)`));
                    return;
                }
                settled = true;
                clearTimeout(idleTimer);
                clearTimeout(totalTimer);
                resolve(destPath);
            });
            source.pipe(writer);
        });
    }

    /**
     * Download all scene visual assets in parallel with concurrency limiter
     */
    static async downloadAllSceneAssets(scenes, projectDir, onProgress = null, { fillMissing = true } = {}) {
        let completed = 0;
        const total = scenes.length;
        // Each scene's first-choice picture is reserved, so alternates never duplicate another scene
        const usedUrls = new Set(scenes.map(s => s.image_url || s.imageUrl || s.video_url || s.visual_url).filter(Boolean));

        // Each scene counts once, whether its download finishes or hits the per-scene limit
        const counted = new Set();
        // Pause/Cancel arrives as an error thrown by onProgress: it is remembered (never thrown inside a
        // timer or a download), running downloads are stopped and no new one starts; thrown at the end
        let stopError = null;
        const activeControllers = new Set();
        const markDone = (scene) => {
            if (counted.has(scene)) return;
            counted.add(scene);
            completed++;
            if (!onProgress || stopError) return;
            try {
                onProgress(completed, total);
            } catch (err) {
                stopError = err;
                for (const c of activeControllers) { try { c.abort(); } catch (e) {} }
            }
        };

        const downloadTasks = scenes.map((scene, idx) => async (signal = null) => {
            // Named by scene number, so several download runs over parts of the scene list never clash
            const sceneNum = scene.scene_number || idx + 1;
            delete scene.assetMissing;   // a scene that failed in an earlier run gets a fresh try
            // Already on disk (resumed job or a visual picked in the editor)
            if (scene.assetDone && scene.localAssetPath && fs.existsSync(scene.localAssetPath)) {
                markDone(scene);
                return scene;
            }
            const assetUrl = scene.image_url || scene.imageUrl || scene.video_url || scene.visual_url || '';
            const isVideo = assetUrl.toLowerCase().endsWith('.mp4') || (scene.asset_type === 'video');
            let destPath = path.join(projectDir, `scene_${sceneNum}${isVideo ? '.mp4' : '.jpg'}`);

            let downloaded = false;
            const isHttp = (u) => typeof u === 'string' && /^https?:\/\//i.test(u);
            if (isHttp(assetUrl)) {
                // The chosen web result first, then the next-best results for the same search:
                // a site that refuses the download (403, HTML page, ...) costs one try, not the scene
                const alternates = (Array.isArray(scene.alternate_urls) ? scene.alternate_urls : [])
                    .filter(u => isHttp(u) && u !== assetUrl);
                const candidates = [assetUrl, ...alternates];
                const failedHosts = new Set();

                for (let k = 0; k < candidates.length && !downloaded; k++) {
                    const url = candidates[k];
                    let host = '';
                    try { host = new URL(url).hostname; } catch (_) {}

                    // If this host previously failed with DNS or connection failure, skip remaining URLs on it
                    if (host && failedHosts.has(host)) continue;

                    // Another scene already shows this picture
                    if (k > 0 && usedUrls.has(url)) continue;
                    try {
                        // HD stock clips are 10-40 MB; give them longer than stills
                        await AssetManager.downloadFile(url, destPath, isVideo && k === 0 ? 90000 : 25000, { signal });
                        downloaded = fs.existsSync(destPath) && fs.statSync(destPath).size >= 1024;
                        if (!downloaded) throw new Error('File too small to be a picture');
                        usedUrls.add(url);
                        if (k > 0) console.warn(`[AssetManager] Scene ${sceneNum}: used web result #${k + 1}`);
                    } catch (err) {
                        if (signal && signal.aborted) break;
                        if (/ENOTFOUND|ECONNREFUSED|ETIMEDOUT|ECONNRESET/i.test(err.message) && host) {
                            failedHosts.add(host);
                        }
                        const more = k + 1 < candidates.length ? '; trying the next web result' : '';
                        console.warn(`[AssetManager] Asset download failed for scene ${sceneNum} (web result #${k + 1}): ${err.message}${more}`);
                    }
                }
            } else if (assetUrl && fs.existsSync(assetUrl)) {
                fs.copyFileSync(assetUrl, destPath);
                downloaded = true;
            }

            // User specifically requested NO backup stock photo fallback for web/ai_images scenes!
            // When all candidates fail, leave it for nearest-neighbor visual reuse or AI retry (never a random stock photo)

            // Given up on by the per-scene limit: that already marked the scene; touch nothing more
            if (signal && signal.aborted) return scene;

            // Fallback 1: High quality Unsplash/Picsum (a still image, never a video)
            let usedVideo = isVideo && downloaded && destPath.endsWith('.mp4');
            if (!downloaded || !fs.existsSync(destPath)) {
                // Filled from the nearest scene's visual after all downloads (never a random photo)
                scene.assetMissing = true;
                markDone(scene);
                return scene;
            }

            // Fallback 2: Guaranteed local 1080p canvas frame (100% reliable, zero network dependency)
            if (!fs.existsSync(destPath) || fs.statSync(destPath).size < 100) {
                try {
                    await AssetManager.makePlainFrame(destPath);
                } catch(e) {
                    const defaultJpg = Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=', 'base64');
                    fs.writeFileSync(destPath, defaultJpg);
                }
            }

            scene.localAssetPath = destPath;
            scene.isLocalAssetVideo = usedVideo;
            scene.assetDone = true;

            markDone(scene);
            return scene;
        });

        // Up to 8 downloads at once; a new one starts as soon as any finishes
        const PARALLEL = 8;
        let nextTask = 0;
        const runOne = (fn) => {
                const idx = downloadTasks.indexOf(fn);
                const scene = scenes[idx];
                let timer;
                // Stops the scene's download when the limit is hit, so it cannot keep writing the scene file
                const controller = typeof AbortController === 'function' ? new AbortController() : null;
                if (controller) activeControllers.add(controller);
                const limit = new Promise((resolve) => {
                    timer = setTimeout(() => {
                        try { if (controller) controller.abort(); } catch (e) {}
                        if (!scene.assetDone) {
                            console.warn(`[AssetManager] Scene ${idx + 1}: download did not finish in ${SCENE_DOWNLOAD_LIMIT_MS / 60000} min; moving on`);
                            scene.assetMissing = true;
                        }
                        markDone(scene);
                        resolve(scene);
                    }, SCENE_DOWNLOAD_LIMIT_MS);
                });
                return Promise.race([fn(controller ? controller.signal : null).catch((err) => {
                    if (controller && controller.signal.aborted) return;
                    console.warn(`[AssetManager] Scene ${idx + 1}: ${err.message}`);
                    scene.assetMissing = true;
                    markDone(scene);
                }), limit]).finally(() => { clearTimeout(timer); if (controller) activeControllers.delete(controller); });
        };
        await Promise.all(Array.from({ length: Math.min(PARALLEL, downloadTasks.length) }, async () => {
            while (nextTask < downloadTasks.length && !stopError) await runOne(downloadTasks[nextTask++]);
        }));
        if (stopError) throw stopError;
        if (!fillMissing) return scenes;

        // Scenes without a visual reuse the closest scene's (same story moment), else a plain frame
        const missing = scenes.map((s, i) => (s.assetMissing ? i : -1)).filter(i => i >= 0);
        for (const i of missing) {
            const scene = scenes[i];
            let donor = null;
            for (let d = 1; d < scenes.length && !donor; d++) {
                for (const k of [i - d, i + d]) {
                    const s = scenes[k];
                    if (s && !s.assetMissing && s.localAssetPath && fs.existsSync(s.localAssetPath)) { donor = s; break; }
                }
            }
            const ext = donor && donor.isLocalAssetVideo ? '.mp4' : '.jpg';
            const destPath = path.join(projectDir, `scene_${scene.scene_number || i + 1}${ext}`);
            if (donor) {
                fs.copyFileSync(donor.localAssetPath, destPath);
                console.warn(`[AssetManager] Scene ${i + 1}: no visual found, reusing scene ${scenes.indexOf(donor) + 1}'s (replace it in the editor)`);
            } else {
                try {
                    await AssetManager.makePlainFrame(destPath);
                } catch (e) {}
            }
            Object.assign(scene, { localAssetPath: destPath, isLocalAssetVideo: !!(donor && donor.isLocalAssetVideo), assetDone: true });
            delete scene.assetMissing;
        }

        return scenes;
    }

    /** A plain 1080p frame, made without blocking the app window (was execFileSync) */
    static makePlainFrame(destPath, timeoutMs = 120000) {
        return new Promise((resolve, reject) => {
            let proc;
            try {
                proc = spawn(ffmpegPath, ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=0x0B132B:s=1920x1080', '-frames:v', '1', destPath], { stdio: 'ignore', windowsHide: true });
            } catch (err) { return reject(err); }
            const timer = setTimeout(() => { try { proc.kill('SIGKILL'); } catch (e) {} reject(new Error('FFmpeg took too long')); }, timeoutMs);
            proc.on('error', (err) => { clearTimeout(timer); reject(err); });
            proc.on('close', (code) => {
                clearTimeout(timer);
                if (code === 0 && fs.existsSync(destPath)) resolve(destPath);
                else reject(new Error(`FFmpeg exit ${code}`));
            });
        });
    }
}

module.exports = AssetManager;
