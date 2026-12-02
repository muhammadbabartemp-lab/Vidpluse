/**
 * VidPulse AI Desktop - Background Job Queue
 * Two kinds of task:
 *  - prepare: plan scenes, voiceover, visuals, captions -> status "ready" (user edits next)
 *  - render:  turn a ready (or edited) project into an MP4 -> status "completed"
 * Renders jump ahead of queued preparations. The primary lane ("running") drives the queue;
 * one queued preparation may overlap in the secondary lane ("preparing") once the primary
 * render reaches an actual render stage. Jobs persist in jobs.json with per-job logs.
 */

const fs = require('fs');
const path = require('path');
const config = require('../../config');
const crypto = require('crypto');
const LocalPipelineWorker = require('./localPipelineWorker');
const FfmpegRenderer = require('./ffmpegRenderer');
const apiClient = require('./apiClient');

const SAVE_THROTTLE_MS = 2000;
const SERVER_REPORT_MIN_MS = 4000;
const SERVER_REPORT_MIN_STEP = 3;
const MAX_LOG_LINES = 600;

// Stages emitted by FfmpegRenderer once a render is really underway. "checking"/"preparing"
// (and the render's "music" download) are deliberately excluded: asset checks and the
// overlapping preparation must not compete before encoding starts.
const OVERLAP_RENDER_STAGES = new Set([
    'encoding', 'encoding_scenes', 'rendering', 'concatenating',
    'caption_sync', 'burn_subtitles', 'mastering'
]);
const isOverlapRenderStage = (stage) => OVERLAP_RENDER_STAGES.has(String(stage || '').toLowerCase());

class JobQueue {
    constructor() {
        this.jobs = [];
        this.storePath = null;
        this.running = null;               // primary lane: the job driving the queue
        this.preparing = null;             // secondary lane: at most one queued prepare, while rendering
        this.listeners = new Set();
        this.saveTimer = null;
        this.lastServerReport = new Map(); // jobId -> { at, percent }
        this.renderWaiters = new Map();    // jobId -> { resolve, reject, onProgress }
        this.stopRequest = null;           // { id, mode: 'pause' | 'cancel' } for the primary lane
        this.prepStopRequest = null;       // { id, mode } for the preparation lane (independent stop)
        this.notifier = null;              // (title, body, jobId) => void: system notification, set by main
    }

    notify(title, body, jobId) {
        try { if (this.notifier) this.notifier(title, body, jobId); } catch (e) { /* notifications are a bonus */ }
    }

    /**
     * Load the saved job list. A preparation interrupted by closing the app can be retried
     * (it resumes from its checkpoint); an interrupted render goes back to "ready".
     */
    init(userDataDir) {
        this.storePath = path.join(userDataDir, 'jobs.json');
        // A reload rebuilds both lanes from disk; no in-flight slot outlives it.
        this.preparing = null;
        this.prepStopRequest = null;
        try {
            if (fs.existsSync(this.storePath)) this.jobs = JSON.parse(fs.readFileSync(this.storePath, 'utf8')) || [];
        } catch (e) {
            console.warn('[JobQueue] Could not read jobs.json:', e.message);
            this.jobs = [];
        }

        for (const job of this.jobs) {
            if (job.status !== 'running' && !(job.status === 'queued' && job.task === 'render')) continue;   // paused jobs stay paused
            if (job.task === 'render') {
                Object.assign(job, { status: 'ready', task: 'prepare', stage: 'ready', message: 'Render was interrupted. Render again when ready.' });
                this.log(job, 'error', 'Render interrupted: the app was closed');
            } else if (job.task === 'dub') {
                Object.assign(job, { status: 'failed', projectPath: null, error: 'Dub interrupted: the app was closed. Remove this and press Dub on the original video again.' });
                this.log(job, 'error', job.error);
            } else {
                Object.assign(job, { status: 'failed', error: 'Interrupted: the app was closed. Press Retry to continue where it stopped.' });
                this.log(job, 'error', job.error);
            }
            job.updatedAt = new Date().toISOString();
        }
        this.saveNow();
        this.kick();
    }

    onChange(listener) {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
    }

    list() {
        return this.jobs.map(j => this.summary(j));
    }

    summary(job) {
        // Everything except the transient fields is exposed, including videoSettings
        // when a job has one. Old jobs simply do not have the key (nothing is backfilled).
        const { payload, logs, renderPayload, ...summary } = job;
        return summary;
    }

    /** Builder A owns videoSettings.js; load it lazily so a missing module never breaks the queue. */
    videoSettingsModule() {
        if (this._videoSettings) return this._videoSettings;
        try {
            this._videoSettings = require('./videoSettings');
        } catch (e) {
            return null;
        }
        return this._videoSettings && typeof this._videoSettings.normalize === 'function' ? this._videoSettings : null;
    }

    /** Validate job settings for enqueue/render; invalid input falls back to defaults, never throws. */
    resolveVideoSettings(input) {
        const mod = this.videoSettingsModule();
        if (!mod) return null;
        const value = input === undefined || input === null
            ? (typeof mod.defaults === 'function' ? mod.defaults() : null)
            : input;
        if (value === null || value === undefined) return null;
        try {
            return mod.normalize(value);
        } catch (e) {
            try { return typeof mod.defaults === 'function' ? mod.normalize(mod.defaults()) : null; } catch (_) { return null; }
        }
    }

    /** project.json is the durable spec: job.payload is deleted when preparation finishes. */
    persistProjectSettings(job, settings) {
        if (!job || !settings) return;
        const projectPath = job.projectPath || (job.id ? LocalPipelineWorker.projectPathFor(job.id) : null);
        if (!projectPath || !fs.existsSync(projectPath)) return;
        try {
            const project = JSON.parse(fs.readFileSync(projectPath, 'utf8'));
            project.videoSettings = settings;
            fs.writeFileSync(projectPath, JSON.stringify(project, null, 2), 'utf8');
        } catch (e) {
            console.warn('[JobQueue] Could not update videoSettings in project.json:', e.message);
        }
    }

    get(id) {
        return this.jobs.find(j => j.id === id) || null;
    }

    logs(id) {
        const job = this.get(id);
        return job ? (job.logs || []) : [];
    }

    log(job, level, message) {
        if (!job.logs) job.logs = [];
        const text = String(message).slice(0, 1000);
        const last = job.logs[job.logs.length - 1];
        if (last && last.text === text) return; // progress messages repeat while a step runs
        job.logs.push({ at: new Date().toISOString(), level, text });
        if (job.logs.length > MAX_LOG_LINES) job.logs.splice(0, job.logs.length - MAX_LOG_LINES);
    }

    /**
     * While a job runs, engine warnings/errors (console) also go to that job's log
     */
    /**
     * console.warn/error are patched once; each line goes to the job whose code wrote it (tracked through
     * async calls with AsyncLocalStorage), so a voice retry and the queue running side by side no longer
     * swap or lose each other's logs. Lines from outside any job go to the running job, as before.
     * Use runWithJobConsole(job, fn); captureConsole(job) is kept for old callers.
     */
    installConsoleRouter() {
        if (this.consoleRouter) return this.consoleRouter;
        let als = null;
        try { als = new (require('async_hooks').AsyncLocalStorage)(); } catch (e) { als = null; }
        const original = { warn: console.warn, error: console.error };
        const format = (args) => args.map(a => (a instanceof Error ? a.message : (typeof a === 'string' ? a : (() => { try { return JSON.stringify(a); } catch (e) { return String(a); } })()))).join(' ');
        const router = { als, original, fallback: new Set() };
        const target = () => {
            const own = als ? als.getStore() : null;
            if (own) return own;
            if (this.running) return this.running;
            // No async tracking available: the most recent job that asked for capture
            return router.fallback.size ? [...router.fallback].pop() : null;
        };
        console.warn = (...args) => { const job = target(); if (job) { try { this.log(job, 'warn', format(args)); } catch (e) {} } original.warn.apply(console, args); };
        console.error = (...args) => { const job = target(); if (job) { try { this.log(job, 'error', format(args)); } catch (e) {} } original.error.apply(console, args); };
        this.consoleRouter = router;
        return router;
    }

    /** Run fn so that its console warnings/errors land in this job's log */
    runWithJobConsole(job, fn) {
        const router = this.installConsoleRouter();
        if (router.als) return router.als.run(job, fn);
        router.fallback.add(job);
        return Promise.resolve().then(fn).finally(() => router.fallback.delete(job));
    }

    captureConsole(job) {
        const router = this.installConsoleRouter();
        router.fallback.add(job);
        return () => { router.fallback.delete(job); };
    }

    enqueue(payload) {
        const id = `vp_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
        const ownMedia = payload.avatar_video_path || payload.custom_audio_path;
        const title = String(payload.title || payload.topic || payload.user_script || (ownMedia ? `${payload.avatar_video_path ? 'Avatar video' : 'Voiceover'}: ${String(ownMedia).split(/[\\/]/).pop()}` : 'Untitled video')).trim().slice(0, 120);
        // Keep the validated settings on the job and on the payload: the worker writes
        // project.json from the payload, which is the spec kept after job.payload is deleted.
        const settings = payload && payload.videoSettings !== undefined
            ? this.resolveVideoSettings(payload.videoSettings)
            : null;
        const job = {
            id, title, task: 'prepare', status: 'queued', stage: 'queued', percent: 0,
            message: 'Waiting to start...', aspectRatio: payload.aspect_ratio || '16:9',
            createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
            ...(settings ? { videoSettings: settings } : {}),
            payload: { ...payload, project_id: id, ...(settings ? { videoSettings: settings } : {}) }
        };
        this.jobs.unshift(job);
        this.changed(true);
        this.kick();
        return this.summary(job);
    }

    /**
     * Retry a failed preparation: it resumes from its checkpoint without charging again
     */
    retry(id) {
        const job = this.get(id);
        if (!job || job.status !== 'failed' || !job.payload) return false;
        Object.assign(job, { status: 'queued', task: 'prepare', stage: 'queued', message: 'Waiting to resume...', error: null, updatedAt: new Date().toISOString() });
        this.log(job, 'info', 'Retry requested');
        this.changed(true);
        this.kick();
        return true;
    }

    /**
     * Pause: a waiting job stays aside; the running one stops at the next step and keeps its progress.
     * A paused preparation resumes where it stopped (no new charge); a stopped render goes back to "ready".
     */
    pause(id) {
        const job = this.get(id);
        if (!job) return false;
        if (job.status === 'queued') {
            if (job.task === 'render') return this.stopQueuedRender(job, 'Render stopped. Render again when ready.');
            Object.assign(job, { status: 'paused', message: 'Paused. Press Resume to continue.', updatedAt: new Date().toISOString() });
            this.log(job, 'info', 'Paused');
            this.changed(true);
            return true;
        }
        if (job.status !== 'running') return false;
        this.requestStop(job, 'pause');
        return true;
    }

    resume(id) {
        const job = this.get(id);
        if (!job || job.status !== 'paused' || !job.payload) return false;
        delete job.needs_flow_cookies;
        Object.assign(job, { status: 'queued', task: 'prepare', stage: 'queued', message: 'Waiting to resume...', error: null, updatedAt: new Date().toISOString() });
        this.log(job, 'info', 'Resume requested');
        this.changed(true);
        this.kick();
        return true;
    }

    /**
     * Cancel: stop (if running) and remove the job. A video that never became ready is reported
     * to the server, which refunds it when no visuals were delivered.
     */
    cancel(id) {
        const job = this.get(id);
        if (!job) return false;
        if (job.status === 'running' && job.task === 'dub') { job.cancelRequested = true; job.message = 'Cancelling...'; this.changed(true); return true; }
        if (job.status === 'running') {
            this.requestStop(job, 'cancel');
            return true;
        }
        if (job.status === 'queued' && job.task === 'render') return this.stopQueuedRender(job, 'Render cancelled.');
        if (['queued', 'paused', 'failed'].includes(job.status)) {
            job.status = 'failed';
            job.error = job.error || 'Cancelled by you';
            return this.remove(id);
        }
        return false;
    }

    requestStop(job, mode) {
        // Two lanes need two stop slots so stopping a render never consumes a preparation's
        // pause/cancel request (and vice versa).
        const request = { id: job.id, mode };
        if (this.preparing && this.preparing.id === job.id) this.prepStopRequest = request;
        else this.stopRequest = request;
        job.message = mode === 'pause' ? 'Pausing after the current step...' : 'Cancelling...';
        this.log(job, 'info', mode === 'pause' ? 'Pause requested' : 'Cancel requested');
        if (job.task === 'render') FfmpegRenderer.stop();
        this.changed(true);
    }

    stopQueuedRender(job, message) {
        const waiter = this.renderWaiters.get(job.id);
        this.renderWaiters.delete(job.id);
        Object.assign(job, { status: job.videoPath ? 'completed' : 'ready', task: 'prepare', stage: 'ready', message, updatedAt: new Date().toISOString() });
        delete job.renderPayload;
        if (waiter) waiter.reject(FfmpegRenderer.stoppedError());
        this.changed(true);
        return true;
    }

    /** Throws when this lane's job was asked to stop (called on every progress update) */
    checkStop(job) {
        if (this.stopRequest && this.stopRequest.id === job.id) throw FfmpegRenderer.stoppedError();
        if (this.prepStopRequest && this.prepStopRequest.id === job.id) throw FfmpegRenderer.stoppedError();
    }

    /**
     * Voice again the scenes of a ready video that have no voice (Active Jobs / editor), with
     * the video's own voice. Runs beside the queue: it only makes voice clips.
     */
    async retryVoice(id, onProgress = () => {}) {
        const job = this.get(id);
        // The render reads the voice clips this would rewrite
        if (job && (job.status === 'running' || (job.status === 'queued' && job.task === 'render'))) {
            throw new Error(job.task === 'render'
                ? 'This video is being rendered. Wait for the render to finish (or stop it), then retry the voice.'
                : 'This video is still being prepared. Wait for it to be ready, then retry the voice.');
        }
        if (job && job.voiceRetrying) throw new Error('The voice for this video is already being made again.');
        const project = this.readProject(id);
        if (!project) throw new Error('The project files for this video were not found.');
        if (job) {
            job.voiceRetrying = true;
            job.message = 'Making the missing voice clips...';
            this.log(job, 'info', 'Retry voice requested');
            this.changed(true);
        }
        try {
            const run = () => LocalPipelineWorker.retryVoice(project, (done, total) => {
                if (job) { job.message = `Voice clip ${done} of ${total} ready`; this.changed(false); }
                onProgress(done, total);
            });
            const res = job ? await this.runWithJobConsole(job, run) : await run();
            this.notify(res.failed ? 'Voice partly made' : 'Voice ready', `${job ? job.title : 'Your video'}: ${res.failed ? `${res.failed} scene(s) still without a voice` : `${res.fixed} voice clip(s) made`}`, id);
            if (job) {
                job.silentScenes = res.failed;
                job.message = res.failed ? `${res.failed} scene(s) still without a voice: ${res.error}` : `Voice ready for every scene (${res.fixed} fixed)`;
                this.log(job, res.failed ? 'warn' : 'info', job.message);
            }
            return res;
        } finally {
            if (job) { job.voiceRetrying = false; job.updatedAt = new Date().toISOString(); this.changed(true); }
        }
    }

    /**
     * Multi-language dubbing: a new job that is a translated, re-voiced copy of a ready video,
     * rendered automatically. Returns the new job's summary right away.
     */
    /** Dub any video (YouTube link or a file on this PC) into a new MP4; shows up in My Videos */
    dubExternal({ url = null, file = null, lang, voiceId = null, title = '' } = {}) {
        if (!url && !file) throw new Error('Paste a YouTube link or choose a video file.');
        const VideoDubber = require('./videoDubber');
        const newId = `vp_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
        const name = title || (file ? path.basename(file, path.extname(file)) : 'YouTube video');
        const job = {
            id: newId, title: `${name} · ${String(lang).toUpperCase()} dub`, task: 'dub', status: 'running', stage: 'dubbing', percent: 1,
            message: 'Starting the dub...', aspectRatio: '16:9', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString()
        };
        this.jobs.unshift(job);
        this.log(job, 'info', `Dubbing ${url || file} into ${lang}${voiceId ? ` with ${voiceId}` : ''}`);
        this.changed(true);
        const workDir = path.join(config.paths.temp, newId);
        (async () => {
            try {
                const res = await this.runWithJobConsole(job, () => VideoDubber.dub({
                    url, file, lang, voiceId, workDir, title: name,
                    check: () => { if (job.cancelRequested) { const e = new Error('Cancelled'); e.code = 'STOPPED'; throw e; } },
                    onProgress: (percent, message) => { Object.assign(job, { percent, message, updatedAt: new Date().toISOString() }); this.changed(false); }
                }));
                Object.assign(job, { status: 'completed', stage: 'completed', percent: 100, message: `Dub ready (${res.segments} lines)`, videoPath: res.videoPath, thumbnailPath: res.thumbnailPath, duration: res.duration });
                this.log(job, 'info', `Video saved: ${res.videoPath}`);
                this.notify('Dub ready', job.title, newId);
            } catch (err) {
                Object.assign(job, { status: 'failed', error: err.message, message: err.message });
                this.log(job, 'error', err.message);
                this.notify('Dub failed', err.message, newId);
            } finally {
                job.updatedAt = new Date().toISOString();
                this.changed(true);
                try { fs.rmSync(workDir, { recursive: true, force: true }); } catch (_) {}
            }
        })();
        return this.summary(job);
    }

    dub(id, lang, voiceId = null) {
        const source = this.readProject(id);
        if (!source) throw new Error('The project files for this video were not found. Only videos made in this app can be dubbed.');
        if (source.voiceSource === 'upload') throw new Error('This video uses your own voiceover, so it cannot be dubbed automatically.');
        const src = this.get(id) || {};
        const newId = `vp_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
        const job = {
            id: newId, title: `${src.title || source.title || 'Video'} · ${String(lang).toUpperCase()}`, task: 'dub', status: 'running',
            stage: 'dubbing', percent: 1, message: 'Starting the dub...', aspectRatio: source.aspectRatio || src.aspectRatio || '16:9',
            thumbnailPath: src.thumbnailPath || null, dubOf: id,
            createdAt: new Date().toISOString(), updatedAt: new Date().toISOString()
        };
        this.jobs.unshift(job);
        this.log(job, 'info', `Dubbing "${src.title || id}" into ${lang}`);
        this.changed(true);
        (async () => {
            try {
                const project = await this.runWithJobConsole(job, () => LocalPipelineWorker.dubProject(source, lang, newId, voiceId, (percent, message) => {
                    Object.assign(job, { percent, message, updatedAt: new Date().toISOString() });
                    this.changed(false);
                }));
                Object.assign(job, {
                    status: 'ready', stage: 'ready', percent: 100, title: project.title,
                    projectPath: LocalPipelineWorker.projectPathFor(newId), sceneCount: project.scenes.length,
                    message: 'Dub ready, rendering...'
                });
                this.log(job, 'info', 'Translation and voice ready; rendering');
                this.changed(true);
                await this.render(project).catch(err => this.log(job, 'error', `Render failed: ${err.message}`));
            } catch (err) {
                Object.assign(job, { status: 'failed', error: err.message, message: err.message });
                this.log(job, 'error', err.message);
                this.notify('Dub failed', err.message, newId);
                this.changed(true);
            }
        })();
        return this.summary(job);
    }

    /**
     * Remove a job from the list (files on disk are kept). A job that never became ready
     * is reported as failed so the server can refund it when no visuals were delivered.
     */
    remove(id) {
        const job = this.get(id);
        if (!job || job.status === 'running') return false;
        if (job.status === 'failed' && job.desktopJobId && !job.projectPath) {
            apiClient.failDesktopJob(job.desktopJobId, job.error || 'Removed by user', true, Math.round(job.percent || 0)).catch(() => {});
        }
        this.jobs = this.jobs.filter(j => j.id !== id);
        this.changed(true);
        this.deleteWorkDir(job);
        return true;
    }

    /**
     * Remove all completed jobs from the list in one persisted change.
     * Rendered files stay on disk, exactly like a single remove(). Returns removed ids.
     */
    removeCompleted() {
        const removable = this.jobs.filter(j => j.status === 'completed');
        if (!removable.length) return [];
        const ids = removable.map(j => j.id);
        const idSet = new Set(ids);
        this.jobs = this.jobs.filter(j => !idSet.has(j.id));
        this.changed(true);
        removable.forEach(job => this.deleteWorkDir(job));
        return ids;
    }

    /**
     * The removed job's working folder (temp/<id>: voice clips, pictures, checkpoint) is deleted a little
     * later. Conservative: only a folder directly inside the temp folder, never one holding the final video.
     */
    deleteWorkDir(job) {
        try {
            const tempRoot = path.resolve(config.paths.temp);
            const dir = path.resolve(tempRoot, String(job.id || ''));
            if (!job.id || /[\\/]|\.\./.test(String(job.id)) || path.dirname(dir) !== tempRoot) return;
            const inside = (p) => !!p && path.resolve(String(p)).toLowerCase().startsWith(dir.toLowerCase() + path.sep);
            if (inside(job.videoPath)) return;
            const outRoot = config.paths.output && path.resolve(config.paths.output);
            if (outRoot && (outRoot.toLowerCase() === dir.toLowerCase() || outRoot.toLowerCase().startsWith(dir.toLowerCase() + path.sep))) return;
            // A stopping job may still be closing files: wait a moment, and never delete one that came back
            setTimeout(() => {
                if (this.get(job.id)) return;
                fs.promises.rm(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 500 })
                    .catch(err => console.warn(`[JobQueue] Could not delete the work folder of ${job.id}: ${err.message}`));
            }, 3000);
        } catch (e) { /* clean-up is a bonus */ }
    }

    /**
     * Rename a video, put it in a folder (My Videos) or change its video quality.
     * Validation happens before any mutation so a bad settings object leaves the job untouched.
     */
    update(id, changes = {}) {
        const job = this.get(id);
        if (!job) return null;
        let settings = null;
        if (changes && changes.videoSettings !== undefined) {
            const mod = this.videoSettingsModule();
            if (!mod) throw new Error('Video settings are not available');
            // normalize() throws its own Error with .code; propagate it to the IPC caller.
            settings = mod.normalize(changes.videoSettings);
        }
        if (typeof changes.title === 'string') {
            const title = changes.title.replace(/\s+/g, ' ').trim().slice(0, 200);
            if (title) job.title = title;
        }
        if ('folderId' in changes) {
            job.folderId = changes.folderId ? String(changes.folderId).slice(0, 64) : null;
        }
        if (settings) {
            job.videoSettings = settings;
            this.persistProjectSettings(job, settings);
        }
        this.changed(true);
        return this.summary(job);
    }

    /**
     * Single safe path used by the `jobs-apply-settings` IPC handler.
     * `update()` already persists the normalized spec on the job AND in a readable
     * project.json (persistProjectSettings swallows unreadable files), so this
     * method must never write project.json again. A missing or corrupt project
     * still succeeds: only the background re-render is skipped, and the flag
     * reported to the UI stays false unless renderById really started.
     */
    applySettings(id, settings) {
        const job = this.update(id, { videoSettings: settings });
        if (!job) return null;

        const result = { ok: true, job, reRenderStarted: false };
        const status = String(job.status || '').toLowerCase();
        if (!['completed', 'ready', 'failed', 'error'].includes(status)) return result;

        // A re-render needs a readable project.json. readProject() parses JSON and
        // throws on a corrupt file, so both the null and the throw mean "no re-render".
        let readable = false;
        try {
            readable = !!this.readProject(id);
        } catch (err) {
            readable = false;
        }
        if (!readable) {
            result.message = 'Settings saved; re-render will use them on the next run.';
            return result;
        }

        try {
            const pending = this.renderById(id);
            if (pending && typeof pending.catch === 'function') {
                pending.catch(err => console.warn('[JobQueue] Re-render failed for', id, (err && err.message) || err));
            }
            result.reRenderStarted = true;
        } catch (err) {
            result.message = (err && err.message) ? String(err.message).slice(0, 160) : 'Re-render could not be started.';
        }
        return result;
    }

    readProject(id) {
        const job = this.get(id);
        const projectPath = job && (job.projectPath || LocalPipelineWorker.projectPathFor(id));
        if (!projectPath || !fs.existsSync(projectPath)) return null;
        return JSON.parse(fs.readFileSync(projectPath, 'utf8'));
    }

    /**
     * Queue a render of a project (edited in the editor, or as prepared). Resolves with the
     * render result; onProgress receives live progress for the editor's render window.
     */
    render(projectData, onProgress = () => {}) {
        const id = projectData.projectId || projectData.project_id;
        let job = this.get(id);
        if (!job) {
            job = {
                id, title: projectData.title || id, createdAt: new Date().toISOString(),
                aspectRatio: projectData.aspectRatio || '16:9', desktopJobId: projectData.desktopJobId
            };
            this.jobs.unshift(job);
        }
        if (job.status === 'running') return Promise.reject(new Error('This video is already being processed'));
        if (job.voiceRetrying) return Promise.reject(new Error('The missing voice clips are still being made. Render again when that has finished.'));

        // Persist the per-job spec in project.json (the durable copy) and on the job.
        const source = projectData.videoSettings !== undefined ? projectData.videoSettings : job.videoSettings;
        const settings = source !== undefined && source !== null ? this.resolveVideoSettings(source) : null;
        if (settings) {
            job.videoSettings = settings;
            projectData.videoSettings = settings;
        }
        // Save the edits so "Render" from My Jobs later uses them too
        if (projectData.workDir) {
            try {
                fs.writeFileSync(path.join(projectData.workDir, 'project.json'), JSON.stringify(projectData, null, 2), 'utf8');
                job.projectPath = path.join(projectData.workDir, 'project.json');
            } catch (e) {}
        }
        Object.assign(job, { task: 'render', status: 'queued', stage: 'queued', percent: 0, message: 'Waiting to render...', error: null, renderPayload: projectData, updatedAt: new Date().toISOString() });
        this.changed(true);
        const done = new Promise((resolve, reject) => this.renderWaiters.set(id, { resolve, reject, onProgress }));
        this.kick();
        return done;
    }

    /**
     * Render a ready job as prepared (the "Render now" button in My Jobs)
     */
    renderById(id) {
        const project = this.readProject(id);
        if (!project) return Promise.reject(new Error('Project files not found'));
        return this.render(project);
    }

    async kick() {
        if (this.running) { this.maybeStartPrep(); return; }
        const queued = [...this.jobs].reverse().filter(j => j.status === 'queued');
        const next = queued.find(j => j.task === 'render') || queued[0];
        if (!next) return;

        this.running = next;
        next.status = 'running';
        next.message = 'Starting...';
        const p = next.payload || {};
        this.log(next, 'info', next.task === 'render'
            ? 'Render started'
            : `Preparation started | visuals: ${p.image_source || 'web'} | voice: ${p.voice_id || '-'} | captions: ${p.caption_template || '-'} | ratio: ${p.aspect_ratio || '16:9'}${p.custom_audio_path ? ' | uploaded voiceover' : ''}`);
        this.changed(true);
        this.maybeStartPrep();
        const started = Date.now();

        let cancelled = false;
        try {
            await this.runWithJobConsole(next, () => (next.task === 'render' ? this.runRender(next) : this.runPrepare(next)));
            this.log(next, 'info', `Finished in ${Math.round((Date.now() - started) / 1000)}s`);
        } catch (err) {
            if (err.code === 'STOPPED') {
                const mode = this.stopRequest && this.stopRequest.id === next.id ? this.stopRequest.mode : 'pause';
                cancelled = mode === 'cancel';
                this.log(next, 'info', cancelled ? 'Cancelled' : 'Paused');
                // The stopped render's FFmpeg processes are gone; clear the global flag so
                // an overlapping preparation (or any later Retry) is not stopped again.
                FfmpegRenderer.resetStop();
            } else {
                this.log(next, 'error', err.message);
            }
        }
        if (this.stopRequest && this.stopRequest.id === next.id) this.stopRequest = null;

        next.updatedAt = new Date().toISOString();
        this.running = null;
        if (cancelled && next.task !== 'render' && next.status !== 'ready') {
            next.status = 'failed';
            next.error = 'Cancelled by you';
            this.remove(next.id);
        }
        this.changed(true);
        this.kick();
    }

    /**
     * Claim the secondary slot and run one queued preparation through exactly the same path
     * as the primary lane: runPrepare(), runWithJobConsole(), checkStop(), changed() and
     * jobs.json persistence. The slot is claimed synchronously before the first await so
     * repeated kick()/onProgress() calls cannot start a second preparation.
     */
    async startPrep(job) {
        if (this.preparing || !job || job.status !== 'queued' || job.task !== 'prepare') return;
        this.preparing = job;
        job.status = 'running';
        job.message = 'Starting...';
        const p = job.payload || {};
        this.log(job, 'info', `Preparation started | visuals: ${p.image_source || 'web'} | voice: ${p.voice_id || '-'} | captions: ${p.caption_template || '-'} | ratio: ${p.aspect_ratio || '16:9'}${p.custom_audio_path ? ' | uploaded voiceover' : ''}`);
        this.changed(true);
        const started = Date.now();

        let cancelled = false;
        try {
            await this.runWithJobConsole(job, () => this.runPrepare(job));
            this.log(job, 'info', `Finished in ${Math.round((Date.now() - started) / 1000)}s`);
        } catch (err) {
            const ownStop = this.prepStopRequest && this.prepStopRequest.id === job.id ? this.prepStopRequest : null;
            if (err.code === 'STOPPED' && !ownStop) {
                // FfmpegRenderer.stop() is global: pausing the render can also kill a short
                // ffmpeg call in this lane. Do not mislabel that as a user pause here; keep
                // the checkpoint so Retry continues it.
                Object.assign(job, { status: 'failed', error: 'Interrupted while the render was stopped. Retry to continue.', message: 'Interrupted by the render stop. Retry to continue.' });
                this.log(job, 'warn', job.message);
            } else if (err.code === 'STOPPED') {
                cancelled = ownStop.mode === 'cancel';
                this.log(job, 'info', cancelled ? 'Cancelled' : 'Paused');
            } else {
                this.log(job, 'error', err.message);
            }
        }
        if (this.prepStopRequest && this.prepStopRequest.id === job.id) this.prepStopRequest = null;

        job.updatedAt = new Date().toISOString();
        if (this.preparing === job) this.preparing = null;
        if (cancelled && job.task !== 'render' && job.status !== 'ready') {
            job.status = 'failed';
            job.error = 'Cancelled by you';
            this.remove(job.id);
        }
        this.changed(true);
        this.kick();
    }

    /**
     * Start at most one queued preparation while the primary lane is rendering an actual
     * render stage. Early "checking"/"preparing" steps are excluded on purpose.
     */
    maybeStartPrep() {
        if (this.preparing) return;
        const run = this.running;
        if (!run || run.status !== 'running' || run.task !== 'render') return;
        if (!isOverlapRenderStage(run.stage)) return;
        const queued = [...this.jobs].reverse().filter(j => j.status === 'queued' && j.task === 'prepare');
        if (!queued.length) return;
        this.startPrep(queued[0]);
    }

    async runPrepare(job) {
        try {
            const result = await LocalPipelineWorker.prepareStoryboard(job.payload, (e) => {
                this.checkStop(job);
                this.onProgress(job, e);
            }, () => {
                try { this.checkStop(job); return false; }
                catch (err) { return !!(err && err.code === 'STOPPED'); }
            });
            const silent = LocalPipelineWorker.silentScenes(result.projectData).length;
            Object.assign(job, {
                status: 'ready', stage: 'ready', percent: 100, silentScenes: silent,
                message: silent ? `Ready to edit: ${result.projectData.scenes.length} scenes, ${silent} without a voice (Retry voice)` : `Ready to edit: ${result.projectData.scenes.length} scenes`,
                projectPath: LocalPipelineWorker.projectPathFor(job.id),
                ...(result.projectData.title ? { title: result.projectData.title } : {}),
                sceneCount: result.projectData.scenes.length,
                // YouTube details (title, description, tags, thumbnail) when the AI made them
                ...(result.projectData.youtube ? { youtube: result.projectData.youtube } : {}),
                thumbnailPath: (result.projectData.youtube && result.projectData.youtube.thumbnailPath) || (result.projectData.scenes.find(s => s.localAssetPath && /\.(jpe?g|png|webp)$/i.test(s.localAssetPath)) || {}).localAssetPath || null
            });
            delete job.payload;
            this.notify('Ready to edit', `${job.title || 'Your video'}: ${job.message}`, job.id);
        } catch (err) {
            if (err.code === 'STOPPED') {
                // Payload and checkpoint are kept: Resume continues where it stopped
                Object.assign(job, { status: 'paused', error: null, message: 'Paused. Press Resume to continue where it stopped.' });
                throw err;
            }
            if (err.code === 'flow_cookies_needed' || err.code === 'signed_out') {
                Object.assign(job, {
                    status: 'paused',
                    needs_flow_cookies: true,
                    error: null,
                    message: 'Google account needed to generate AI visuals. Please connect your Google account in Settings to resume.'
                });
                this.log(job, 'warn', 'Google account needed to generate AI visuals. Waiting for account connection to resume.');
                throw { code: 'STOPPED', message: 'Paused for Google account' };
            }
            // Payload is kept so Retry can resume from the checkpoint
            Object.assign(job, { status: 'failed', error: err.message, message: err.message });
            throw err;
        }
    }

    async runRender(job) {
        const waiter = this.renderWaiters.get(job.id);
        this.renderWaiters.delete(job.id);
        try {
            const result = await LocalPipelineWorker.renderStoryboard(job.renderPayload, (e) => {
                this.checkStop(job);
                this.onProgress(job, { ...e, percent: e.percent, desktopJobId: job.renderPayload.desktopJobId, serverPercent: 50 + Math.round((e.percent || 0) / 2) });
                if (waiter) waiter.onProgress(e);
            });
            const warnings = result.warnings || [];
            Object.assign(job, {
                status: 'completed', stage: 'completed', percent: 100,
                message: warnings.length ? `Video ready. ${warnings.length} scene(s) used a replacement picture or sound: see Logs.` : 'Video rendered successfully!',
                videoPath: result.videoPath, thumbnailPath: result.thumbnailPath, duration: result.duration,
                ...(result.youtube ? { youtube: { ...result.youtube, ...(result.thumbnailPath ? { thumbnailPath: result.thumbnailPath } : {}) } } : {}),
                projectPath: path.join(result.workDir || '', 'project.json')
            });
            warnings.forEach(w => this.log(job, 'warn', w));
            this.log(job, 'info', `Video saved: ${result.videoPath}`);
            this.notify('Your video is ready', job.title || 'Video rendered', job.id);
            delete job.renderPayload;
            if (waiter) waiter.resolve(result);
        } catch (err) {
            // Still editable: back to ready with the error shown (or, when stopped, without one)
            const stopped = err.code === 'STOPPED';
            Object.assign(job, { status: job.videoPath ? 'completed' : 'ready', task: 'prepare', stage: 'ready',
                message: stopped ? 'Render stopped. Render again when ready.' : `Render failed: ${err.message}`, error: stopped ? null : err.message });
            delete job.renderPayload;
            if (waiter) waiter.reject(err);
            throw err;
        }
    }

    onProgress(job, e) {
        if (e.desktopJobId && !job.desktopJobId) job.desktopJobId = e.desktopJobId;
        const pct = Math.min(99, Math.round(e.percent || 0));
        job.percent = job.status === 'running' && job.task === 'render' ? pct : Math.max(job.percent || 0, pct);
        if (e.step) job.stage = e.step;
        // The primary render can cross into encoding long after kick() returned: start the
        // single overlap lane here. maybeStartPrep() is idempotent and slot-guarded.
        if (job === this.running && job.task === 'render' && isOverlapRenderStage(job.stage)) this.maybeStartPrep();
        if (e.message) {
            job.message = e.message;
            this.log(job, 'info', `${job.percent}% ${e.message}`);
        }
        job.updatedAt = new Date().toISOString();
        this.changed(false);
        this.reportToServer(job, e.serverPercent !== undefined ? e.serverPercent : Math.round(job.percent / 2));
    }

    /**
     * Throttled progress so the admin panel shows where the job is
     */
    reportToServer(job, serverPercent) {
        if (!job.desktopJobId) return;
        const last = this.lastServerReport.get(job.id) || { at: 0, percent: -100 };
        const now = Date.now();
        if (now - last.at < SERVER_REPORT_MIN_MS || Math.abs(serverPercent - last.percent) < SERVER_REPORT_MIN_STEP) return;
        this.lastServerReport.set(job.id, { at: now, percent: serverPercent });
        apiClient.reportDesktopProgress(job.desktopJobId, serverPercent, job.stage).catch(() => {});
    }

    changed(saveImmediately) {
        const snapshot = this.list();
        for (const listener of this.listeners) {
            try { listener(snapshot); } catch (e) {}
        }
        if (saveImmediately) this.saveNow();
        else if (!this.saveTimer) this.saveTimer = setTimeout(() => this.saveNow(), SAVE_THROTTLE_MS);
    }

    saveNow() {
        clearTimeout(this.saveTimer);
        this.saveTimer = null;
        if (!this.storePath) return;
        try {
            fs.mkdirSync(path.dirname(this.storePath), { recursive: true });
            // renderPayload is transient (the project file on disk has the edits)
            const data = this.jobs.map(({ renderPayload, ...j }) => j);
            fs.writeFileSync(this.storePath, JSON.stringify(data, null, 2), 'utf8');
        } catch (e) {
            console.warn('[JobQueue] Could not save jobs.json:', e.message);
        }
    }
}

module.exports = new JobQueue();
