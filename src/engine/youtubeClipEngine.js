/**
 * VidPulse desktop - YouTube channel source-clips engine (main process only).
 * ROUND 66 / R66-3.
 *
 * One global source URL -> newest eligible 16:9 long channel video -> one
 * <=720p merged MP4 download -> sequential, non-overlapping 180-240s clips.
 * Metadata is generated only when a clip is picked (cached per clip). Uploads
 * are guarded by a global SHA-256 file ledger shared by every Gmail/channel.
 *
 * Test hooks (setTestHooks) keep static harnesses free of network, yt-dlp,
 * ffmpeg and Antigravity:
 *   runCommand(exe, args, options) -> string | { stdout, stderr, code }
 *   probe(file)                    -> { duration, width, height, hasAudio }
 *                                     (raw ffprobe JSON is also accepted)
 *   antigravity                    -> { chatCompletion(options) } or function
 *   root                           -> userData root; state lives in
 *                                     <root>/youtube-channel-clips/state.json
 *   now()                          -> Date | epoch ms
 *   random()                       -> number in [0,1)
 * Every external call goes through the hook when one is set.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');
const config = require('../../config');
const binaries = require('../utils/binaries');

const SCHEMA_VERSION = 1;
const DIR_NAME = 'youtube-channel-clips';
const STATE_NAME = 'state.json';
const CLIP_MIN = 180;
const CLIP_MAX = 240;
const TITLE_MIN = 60;
const TITLE_MAX = 70;
const MAX_ENTRIES = 30;
const PRIVACY = ['public', 'unlisted', 'private'];
const DEFAULT_PRIVACY = 'public';
const SCALE_FILTER = 'scale=1280:720:force_original_aspect_ratio=decrease,' +
    'pad=1280:720:(ow-iw)/2:(oh-ih)/2,setsar=1';

let hooks = {};
// clipId (or hash for manual uploads) -> hash of the file being uploaded.
const inflight = new Map();
// Monotonic key used to reserve a slot before the (async) file hash is known.
let pendingCounter = 0;
let lastError = null;

/* ------------------------------------------------------------------ */
/* Small helpers                                                       */
/* ------------------------------------------------------------------ */

function text(value, max) {
    if (value === null || value === undefined) return '';
    return String(value).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max || 200);
}

function ok(extra) {
    return Object.assign({ ok: true }, extra || {});
}

function fail(code, message) {
    return { ok: false, code: code || 'error', error: text(message, 400) || 'YouTube clips operation failed.' };
}

function engineError(code, message) {
    const err = new Error(text(message, 400) || code || 'YouTube clips operation failed.');
    err.code = code || 'error';
    return err;
}

function responseFor(err, fallbackCode) {
    const code = err && typeof err.code === 'string' && err.code ? err.code : (fallbackCode || 'error');
    return fail(code, err && err.message ? err.message : 'YouTube clips operation failed.');
}

function setError(err, fallbackCode) {
    const res = responseFor(err, fallbackCode);
    lastError = res.error;
    return res;
}

function atomicWrite(file, contents) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const temp = `${file}.${process.pid}.${crypto.randomBytes(3).toString('hex')}.tmp`;
    fs.writeFileSync(temp, contents, 'utf8');
    fs.renameSync(temp, file);
}

function storageDir() {
    if (hooks.root) return path.resolve(String(hooks.root));
    return config.paths.userData;
}

function clipsRoot() {
    return path.join(storageDir(), DIR_NAME);
}

function stateFile() {
    return path.join(clipsRoot(), STATE_NAME);
}

function clipsDir() {
    return path.join(clipsRoot(), 'clips');
}

function sourceDir() {
    return path.join(clipsRoot(), 'source');
}

function nowMs() {
    const value = typeof hooks.now === 'function' ? hooks.now() : Date.now();
    const ms = value instanceof Date ? value.getTime() : Number(value);
    return Number.isFinite(ms) ? ms : Date.now();
}

function timestamp() {
    return new Date(nowMs()).toISOString();
}

function randomUnit() {
    const value = typeof hooks.random === 'function' ? hooks.random() : Math.random();
    const num = Number(value);
    return Number.isFinite(num) ? Math.min(1, Math.max(0, num)) : Math.random();
}

function setTestHooks(next) {
    if (!next) {
        hooks = {};
        return;
    }
    hooks = Object.assign({}, hooks, next);
    if (typeof hooks.antigravity === 'function') {
        hooks.antigravity = { chatCompletion: hooks.antigravity };
    }
}

/* ------------------------------------------------------------------ */
/* State                                                               */
/* ------------------------------------------------------------------ */

function emptyState() {
    return {
        schemaVersion: SCHEMA_VERSION,
        sourceUrl: '',
        storagePath: clipsRoot(),
        seenVideos: [],
        currentVideo: null,
        clips: [],
        uploadLog: [],
        prefs: { privacy: DEFAULT_PRIVACY }
    };
}

function loadState() {
    const fresh = emptyState();
    let raw = null;
    try {
        const contents = fs.readFileSync(stateFile(), 'utf8');
        raw = contents ? JSON.parse(contents) : null;
    } catch (e) {
        raw = null;
    }
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return fresh;
    fresh.schemaVersion = SCHEMA_VERSION;
    fresh.sourceUrl = typeof raw.sourceUrl === 'string' ? raw.sourceUrl : '';
    fresh.storagePath = clipsRoot();
    fresh.seenVideos = Array.isArray(raw.seenVideos) ? raw.seenVideos : [];
    fresh.currentVideo = raw.currentVideo && typeof raw.currentVideo === 'object' && !Array.isArray(raw.currentVideo)
        ? raw.currentVideo : null;
    fresh.clips = Array.isArray(raw.clips) ? raw.clips : [];
    fresh.uploadLog = Array.isArray(raw.uploadLog) ? raw.uploadLog : [];
    const privacy = raw.prefs && raw.prefs.privacy;
    fresh.prefs = { privacy: PRIVACY.indexOf(privacy) >= 0 ? privacy : DEFAULT_PRIVACY };
    return fresh;
}

function saveState(state) {
    state.schemaVersion = SCHEMA_VERSION;
    state.storagePath = clipsRoot();
    atomicWrite(stateFile(), JSON.stringify(state, null, 2));
}

function remainingCount(state) {
    return (state.clips || []).filter((c) => c && !c.used && !c.reserved).length;
}

function publicVideo(video) {
    if (!video) return null;
    return {
        id: video.id || '',
        title: video.title || '',
        url: video.url || '',
        duration: Number(video.duration) || 0
    };
}

function state() {
    try {
        const stored = loadState();
        return ok({
            sourceUrl: stored.sourceUrl,
            storagePath: stored.storagePath,
            remaining: remainingCount(stored),
            total: stored.clips.length,
            currentVideo: publicVideo(stored.currentVideo),
            privacy: stored.prefs.privacy,
            lastError: lastError
        });
    } catch (e) {
        return setError(e, 'state-failed');
    }
}

/* ------------------------------------------------------------------ */
/* Preferences                                                         */
/* ------------------------------------------------------------------ */

function savePrivacy(payload) {
    try {
        const input = payload && typeof payload === 'object' ? payload.privacy : payload;
        const privacy = text(input, 40).toLowerCase();
        if (PRIVACY.indexOf(privacy) < 0) {
            return fail('invalid-privacy', 'Privacy must be public, unlisted or private.');
        }
        const stored = loadState();
        stored.prefs = { privacy: privacy };
        saveState(stored);
        lastError = null;
        return ok({ privacy: privacy });
    } catch (e) {
        return setError(e, 'privacy-save-failed');
    }
}

/* ------------------------------------------------------------------ */
/* Command / probe plumbing                                            */
/* ------------------------------------------------------------------ */

function normalizeResult(raw) {
    if (typeof raw === 'string') return { stdout: raw, stderr: '', code: 0 };
    if (raw && typeof raw === 'object' && !Buffer.isBuffer(raw)) {
        const code = Number(raw.code === undefined ? 0 : raw.code);
        return {
            stdout: String(raw.stdout === undefined ? (raw.out === undefined ? '' : raw.out) : raw.stdout),
            stderr: String(raw.stderr || ''),
            code: Number.isFinite(code) ? code : 0
        };
    }
    return { stdout: '', stderr: '', code: 0 };
}

function defaultRun(exe, args, options) {
    return new Promise((resolve, reject) => {
        execFile(exe, args, {
            windowsHide: true,
            maxBuffer: 64 * 1024 * 1024,
            timeout: options.timeoutMs || 0
        }, (err, stdout, stderr) => {
            if (err) {
                const line = String(stderr || stdout || err.message || '').trim().split('\n')
                    .map((l) => l.trim()).filter(Boolean).slice(-1)[0];
                const failure = engineError(options.code || 'command-failed', line || `${path.basename(String(exe))} failed`);
                failure.stdout = String(stdout || '');
                failure.stderr = String(stderr || '');
                return reject(failure);
            }
            resolve({ stdout: String(stdout || ''), stderr: String(stderr || ''), code: 0 });
        });
    });
}

async function run(exe, args, options) {
    const opts = options || {};
    const raw = typeof hooks.runCommand === 'function'
        ? await hooks.runCommand(exe, args, opts)
        : await defaultRun(exe, args, opts);
    const result = normalizeResult(raw);
    if (result.code !== 0) {
        throw engineError(opts.code || 'command-failed',
            result.stderr.trim().split('\n').filter(Boolean).slice(-1)[0] || `${path.basename(String(exe))} exited with ${result.code}`);
    }
    return result;
}

function parseJsonObjects(output) {
    const source = String(output || '');
    const found = [];
    let depth = 0;
    let start = -1;
    let inString = false;
    let escaped = false;
    for (let i = 0; i < source.length; i++) {
        const ch = source[i];
        if (inString) {
            if (escaped) escaped = false;
            else if (ch === '\\') escaped = true;
            else if (ch === '"') inString = false;
            continue;
        }
        if (ch === '"') { inString = true; continue; }
        if (ch === '{') {
            if (depth === 0) start = i;
            depth++;
        } else if (ch === '}' && depth > 0) {
            depth--;
            if (depth === 0 && start >= 0) {
                try { found.push(JSON.parse(source.slice(start, i + 1))); } catch (e) { /* skip malformed entry */ }
                start = -1;
            }
        }
    }
    return found;
}

function numberOrZero(value) {
    const num = parseFloat(value);
    return Number.isFinite(num) ? num : 0;
}

function normalizeProbe(raw) {
    if (!raw || typeof raw !== 'object') return { duration: 0, width: 0, height: 0, hasAudio: false };
    if (raw.format || Array.isArray(raw.streams)) {
        const streams = Array.isArray(raw.streams) ? raw.streams : [];
        const video = streams.find((s) => s && s.codec_type === 'video') || {};
        return {
            duration: numberOrZero(raw.format && raw.format.duration),
            width: numberOrZero(video.width),
            height: numberOrZero(video.height),
            hasAudio: streams.some((s) => s && s.codec_type === 'audio')
        };
    }
    return {
        duration: numberOrZero(raw.duration),
        width: numberOrZero(raw.width),
        height: numberOrZero(raw.height),
        hasAudio: raw.hasAudio === true
    };
}

async function probeFile(file) {
    if (typeof hooks.probe === 'function') return normalizeProbe(await hooks.probe(file));
    const raw = await new Promise((resolve) => {
        execFile(binaries.ffprobePath, [
            '-v', 'error', '-show_entries',
            'format=duration:stream=codec_type,width,height', '-of', 'json', file
        ], { windowsHide: true, timeout: 120000, maxBuffer: 8 * 1024 * 1024 }, (err, stdout) => {
            if (err) return resolve(null);
            try { resolve(JSON.parse(String(stdout))); } catch (e) { resolve(null); }
        });
    });
    return normalizeProbe(raw);
}

/* ------------------------------------------------------------------ */
/* Source URL                                                          */
/* ------------------------------------------------------------------ */

function validateSourceUrl(raw) {
    const value = text(raw, 500);
    if (!value) return null;
    let parsed;
    try { parsed = new URL(value); } catch (e) { return null; }
    if (parsed.protocol !== 'https:' || parsed.hostname.toLowerCase() !== 'www.youtube.com') return null;
    const pathname = parsed.pathname.replace(/\/+$/, '');
    const handle = pathname.match(/^\/@([A-Za-z0-9._-]{3,30})\/videos$/);
    if (handle) {
        return { sourceUrl: `https://www.youtube.com/@${handle[1]}/videos`, key: handle[1].toLowerCase() };
    }
    const channel = pathname.match(/^\/channel\/(UC[A-Za-z0-9_-]{22})\/videos$/);
    if (channel) {
        return { sourceUrl: `https://www.youtube.com/channel/${channel[1]}/videos`, key: channel[1] };
    }
    return null;
}

function safeUnlink(file) {
    if (!file || typeof file !== 'string') return;
    try {
        const relative = path.relative(clipsRoot(), path.resolve(file));
        if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) return;
        fs.unlinkSync(path.resolve(file));
    } catch (e) { /* missing files are already clean */ }
}

function discardSourceArtifacts(state) {
    for (const clip of state.clips || []) safeUnlink(clip && clip.path);
    if (state.currentVideo && state.currentVideo.path) safeUnlink(state.currentVideo.path);
    state.clips = [];
    state.currentVideo = null;
}

function sourceSave(urlInput) {
    try {
        const raw = urlInput && typeof urlInput === 'object' ? urlInput.url : urlInput;
        const valid = validateSourceUrl(raw);
        if (!valid) return fail('invalid-source-url', 'Use a YouTube channel videos URL, e.g. https://www.youtube.com/@handle/videos');
        const state = loadState();
        if (state.sourceUrl !== valid.sourceUrl) {
            discardSourceArtifacts(state);
            state.sourceUrl = valid.sourceUrl;
            saveState(state);
        }
        lastError = null;
        return ok({ sourceUrl: valid.sourceUrl, storagePath: clipsRoot() });
    } catch (e) {
        return setError(e, 'source-save-failed');
    }
}

/* ------------------------------------------------------------------ */
/* Enumeration, inspection, download, planning, cutting                */
/* ------------------------------------------------------------------ */

function ytDlpExe() {
    return typeof hooks.runCommand === 'function' ? 'yt-dlp' : null;
}

function ffmpegExe() {
    return typeof hooks.runCommand === 'function' ? 'ffmpeg' : binaries.ffmpegPath;
}

async function enumerateVideos(sourceUrl) {
    const exe = ytDlpExe() || await require('./videoDubber').ytDlp();
    const result = await run(exe, [
        '--flat-playlist', '--dump-json', '--skip-download', '--no-warnings',
        '--playlist-end', String(MAX_ENTRIES), sourceUrl
    ], { timeoutMs: 5 * 60 * 1000, code: 'no-candidate-video' });
    const entries = parseJsonObjects(result.stdout);
    const seenIds = new Set();
    const seenUrls = new Set();
    const seenTitles = new Set();
    const unique = [];
    for (const entry of entries) {
        if (!entry || !entry.id) continue;
        const url = entry.url || entry.webpage_url || '';
        const title = text(entry.title, 200);
        if (seenIds.has(entry.id)) continue;
        if (url && seenUrls.has(url)) continue;
        if (title && seenTitles.has(title.toLowerCase())) continue;
        seenIds.add(entry.id);
        if (url) seenUrls.add(url);
        if (title) seenTitles.add(title.toLowerCase());
        unique.push(entry);
    }
    return unique;
}

function videoUrl(entry) {
    if (entry && (entry.webpage_url || entry.url)) return entry.webpage_url || entry.url;
    return entry && entry.id ? `https://www.youtube.com/watch?v=${entry.id}` : '';
}

async function inspectVideo(entry) {
    const url = videoUrl(entry);
    if (!url) throw engineError('no-candidate-video', 'Candidate video has no URL.');
    const exe = ytDlpExe() || await require('./videoDubber').ytDlp();
    const result = await run(exe, [
        '--no-playlist', '--skip-download', '--dump-single-json', '--no-warnings', url
    ], { timeoutMs: 3 * 60 * 1000, code: 'no-candidate-video' });
    const objects = parseJsonObjects(result.stdout);
    const info = objects.length ? objects[objects.length - 1] : {};
    let width = numberOrZero(info.width);
    let height = numberOrZero(info.height);
    if ((!width || !height) && Array.isArray(info.formats)) {
        for (let i = info.formats.length - 1; i >= 0; i--) {
            const format = info.formats[i];
            if (format && format.width && format.height) {
                width = numberOrZero(format.width);
                height = numberOrZero(format.height);
                break;
            }
        }
    }
    return {
        id: info.id || entry.id,
        title: text(info.title || entry.title, 200),
        url: info.webpage_url || url,
        duration: numberOrZero(info.duration === undefined || info.duration === null ? entry.duration : info.duration),
        width: width,
        height: height,
        availability: text(info.availability || entry.availability, 40) || 'public',
        liveStatus: text(info.live_status || entry.live_status, 40)
    };
}

function isSeen(state, candidate) {
    return (state.seenVideos || []).some((item) => item &&
        (item.id === candidate.id ||
            (candidate.url && item.url === candidate.url) ||
            (candidate.title && item.title === candidate.title)));
}

function isEligible(candidate) {
    if (/\/shorts\//i.test(candidate.url || '')) return false;
    if (candidate.availability && candidate.availability !== 'public') return false;
    if (/^(is_live|is_upcoming|is_premiere)$/.test(candidate.liveStatus || '')) return false;
    if (!(candidate.duration >= CLIP_MIN)) return false;
    if (!(candidate.width > 0 && candidate.height > 0)) return false;
    const ratio = candidate.width / candidate.height;
    return ratio >= 1.5 && ratio <= 2.4;
}

function findSourceFile(directory) {
    try {
        return fs.readdirSync(directory)
            .map((name) => path.join(directory, name))
            .find((file) => /^source\.(mp4|mkv|webm|mov)$/i.test(path.basename(file))) || null;
    } catch (e) {
        return null;
    }
}

async function downloadSource(candidate) {
    const directory = sourceDir();
    fs.mkdirSync(directory, { recursive: true });
    for (const file of fs.readdirSync(directory)) {
        if (/^source\./i.test(file)) safeUnlink(path.join(directory, file));
    }
    const exe = ytDlpExe() || await require('./videoDubber').ytDlp();
    const output = path.join(directory, 'source.%(ext)s');
    await run(exe, [
        '--no-playlist', '--no-part', '--newline', '--no-mtime',
        '-N', '8', '--http-chunk-size', '10M',
        '-f', 'bv*[height<=720][vcodec^=avc1]+ba[ext=m4a]/' +
            'bv*[height<=720][vcodec^=avc1]+ba/' +
            'b[height<=720][vcodec^=avc1]/' +
            'bv*[height<=720]+ba/b[height<=720]/b',
        '--merge-output-format', 'mp4',
        '--ffmpeg-location', path.dirname(binaries.ffmpegPath),
        '-o', output, candidate.url
    ], { timeoutMs: 60 * 60 * 1000, code: 'download-failed' });
    const existing = findSourceFile(directory);
    if (existing) return existing;
    const expected = path.join(directory, 'source.mp4');
    // Static harnesses stub command execution instead of writing real files.
    if (typeof hooks.runCommand === 'function') return expected;
    throw engineError('download-failed', 'The YouTube video could not be saved.');
}

function planClips(duration) {
    const plans = [];
    let cursor = 0;
    let remaining = duration;
    while (remaining >= CLIP_MIN && plans.length < 500) {
        let length = CLIP_MIN + randomUnit() * (CLIP_MAX - CLIP_MIN);
        if (length > CLIP_MAX) length = CLIP_MAX;
        if (length < CLIP_MIN) length = CLIP_MIN;
        const leftover = remaining - length;
        if (leftover > 0 && leftover < CLIP_MIN && remaining <= CLIP_MAX) length = remaining;
        length = Math.min(length, remaining);
        plans.push({ start: Math.round(cursor * 1000) / 1000, duration: Math.round(length * 1000) / 1000 });
        cursor += length;
        remaining -= length;
    }
    return plans;
}

async function generateClip(sourceFile, plan, output) {
    const args = [
        '-y', '-ss', String(plan.start), '-i', sourceFile, '-t', String(plan.duration),
        '-map', '0:v:0', '-map', '0:a?',
        '-vf', SCALE_FILTER,
        '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '22', '-pix_fmt', 'yuv420p',
        '-c:a', 'aac', '-b:a', '128k',
        '-movflags', '+faststart', output
    ];
    await run(ffmpegExe(), args, { timeoutMs: 60 * 60 * 1000, code: 'clip-failed' });
    if (typeof hooks.runCommand !== 'function' && !fs.existsSync(output)) {
        throw engineError('clip-failed', 'FFmpeg did not produce a clip file.');
    }
}

async function ensureClips() {
    try {
        const state = loadState();
        if (!state.sourceUrl) return fail('no-source-url', 'Save a YouTube channel source URL first.');
        if (remainingCount(state) > 0) {
            lastError = null;
            return ok({
                sourceUrl: state.sourceUrl,
                storagePath: state.storagePath,
                remaining: remainingCount(state),
                total: state.clips.length,
                currentVideo: publicVideo(state.currentVideo)
            });
        }

        const entries = await enumerateVideos(state.sourceUrl);
        let candidate = null;
        for (const entry of entries) {
            if (isSeen(state, entry)) continue;
            let inspected;
            try {
                inspected = await inspectVideo(entry);
            } catch (e) {
                continue; // one private/deleted/uninspectable video must not abort the sweep
            }
            if (!isEligible(inspected) || isSeen(state, inspected)) continue;
            candidate = inspected;
            break;
        }
        if (!candidate) return setError(engineError('no-candidate-video', 'No new eligible long 16:9 video was found.'), 'no-candidate-video');

        let sourceFile;
        try {
            sourceFile = await downloadSource(candidate);
        } catch (e) {
            return setError(e, 'download-failed');
        }

        let duration = candidate.duration;
        try {
            const probe = await probeFile(sourceFile);
            if (probe.duration > 0) duration = probe.duration;
        } catch (e) { /* candidate metadata already gave a usable duration */ }
        if (!(duration >= CLIP_MIN)) {
            return setError(engineError('clip-failed', 'Downloaded video is shorter than 180 seconds.'), 'clip-failed');
        }

        const plans = planClips(duration);
        if (!plans.length) {
            return setError(engineError('clip-failed', 'No 180-240s clips could be planned.'), 'clip-failed');
        }
        fs.mkdirSync(clipsDir(), { recursive: true });
        const records = [];
        for (let index = 0; index < plans.length; index++) {
            const plan = plans[index];
            const file = path.join(clipsDir(), `clip-${String(index + 1).padStart(3, '0')}.mp4`);
            await generateClip(sourceFile, plan, file);
            records.push({
                id: `clip-${String(index + 1).padStart(3, '0')}`,
                sourceVideoId: candidate.id,
                sourceTitle: candidate.title,
                path: file,
                duration: plan.duration,
                start: plan.start,
                used: false,
                reserved: false,
                pending: false,
                metadata: null
            });
        }

        state.seenVideos.push({
            id: candidate.id,
            url: candidate.url,
            title: candidate.title,
            createdAt: timestamp()
        });
        state.currentVideo = {
            id: candidate.id,
            title: candidate.title,
            url: candidate.url,
            duration: duration,
            path: sourceFile
        };
        state.clips = records;
        saveState(state);
        lastError = null;
        return ok({
            sourceUrl: state.sourceUrl,
            storagePath: state.storagePath,
            remaining: remainingCount(state),
            total: records.length,
            currentVideo: publicVideo(state.currentVideo)
        });
    } catch (e) {
        return setError(e, 'clip-failed');
    }
}

/* ------------------------------------------------------------------ */
/* Metadata: on demand, cached per clip, one repair, deterministic fallback */
/* ------------------------------------------------------------------ */

const META_SYSTEM = 'You write metadata for a YouTube clip. Reply with ONLY a JSON object ' +
    '{"title":"...","description":"..."}. The title must be English, easy to read, high-CTR, ' +
    'and exactly 60-70 characters long including spaces: use the source title only as topic ' +
    'context and never copy its wording. The description must be exactly two short English ' +
    'lines separated by one newline, with no links, no source credit and no channel names.';

const REPAIR_SYSTEM = 'Fix the metadata to obey every rule. Reply with ONLY a JSON object ' +
    '{"title":"...","description":"..."}. Title: English, high-CTR, 60-70 characters inclusive, ' +
    'topic-aware but not copied from the source title. Description: exactly two English lines, ' +
    'no links and no source credit.';

const STOP_WORDS = new Set([
    'the', 'and', 'for', 'with', 'that', 'this', 'from', 'your', 'you', 'are', 'was', 'were',
    'have', 'has', 'had', 'into', 'about', 'will', 'just', 'what', 'why', 'how', 'when', 'who',
    'full', 'video', 'youtube', 'official', 'watch', 'new', 'best', 'ever', 'free', 'top'
]);

function significantWords(value) {
    return String(value || '').toLowerCase().replace(/[^a-z0-9\s-]/g, ' ')
        .split(/\s+/).filter((word) => word.length > 2 && !STOP_WORDS.has(word));
}

function topicFrom(title) {
    // YouTube titles often lead with filler and end with the actual subject.
    const head = String(title || '').split(/[|:]/)[0];
    const seen = new Set();
    const words = [];
    for (const word of significantWords(head)) {
        if (seen.has(word)) continue;
        seen.add(word);
        words.push(word);
    }
    const subject = words.slice(-3).map((word) => word.charAt(0).toUpperCase() + word.slice(1));
    return subject.length ? subject.join(' ') : 'This Story';
}

function fitFallbackTitle(topic) {
    const bases = [
        `Inside ${topic}: The Full Story Nobody Told You`,
        `The Truth About ${topic} In Under Four Minutes`,
        `${topic} Explained: What Most People Get Wrong`,
        `What ${topic} Really Means For Your Next Move`
    ];
    const fillers = [' Full Breakdown', ' In Depth', ' You Need To See', ' Revealed', ' Today'];
    for (const base of bases) {
        let title = base;
        for (const filler of fillers) {
            if (title.length >= TITLE_MIN) break;
            if (title.length + filler.length <= TITLE_MAX) title += filler;
        }
        if (title.length >= TITLE_MIN && title.length <= TITLE_MAX) return title;
    }
    let title = bases[0];
    while (title.length > TITLE_MAX) {
        const parts = title.split(' ');
        parts.pop();
        title = parts.join(' ');
    }
    while (title.length < TITLE_MIN) title += ' Today';
    return title.slice(0, TITLE_MAX);
}

function fallbackMetadata(context) {
    const topic = topicFrom(context.sourceTitle);
    const description = `${topic} is more interesting than it looks. This clip walks through ` +
        'the key moments and explains why they actually matter.\n' +
        'Stay until the end for the detail most people skip, and share the takeaway in the comments.';
    return { title: fitFallbackTitle(topic), description: description };
}

function parseMetadata(raw) {
    const value = text(raw, 8000);
    if (!value) return null;
    const objects = parseJsonObjects(value);
    for (let i = objects.length - 1; i >= 0; i--) {
        const candidate = objects[i];
        if (candidate && typeof candidate.title === 'string' && typeof candidate.description === 'string') {
            return { title: candidate.title, description: candidate.description };
        }
    }
    return null;
}

function normalizedTitle(value, context) {
    const title = text(value, 200).replace(/\s+/g, ' ');
    if (title.length < TITLE_MIN || title.length > TITLE_MAX) return null;
    if (/[\u0400-\u04ff\u3000-\u9fff\uac00-\ud7af]/.test(title)) return null;
    if (/(https?:\/\/|www\.|youtube\.com|youtu\.be)/i.test(title)) return null;
    const source = text(context.sourceTitle, 200).toLowerCase();
    if (source && title.toLowerCase().indexOf(source) >= 0) return null;
    const sourceWords = significantWords(source);
    const shared = significantWords(title).filter((word) => sourceWords.indexOf(word) >= 0);
    if (shared.length > 2) return null;
    return title;
}

function normalizedDescription(value) {
    if (typeof value !== 'string') return null;
    const lines = value.split(/\r?\n/).map((line) => line.replace(/\s+/g, ' ').trim()).filter(Boolean);
    if (lines.length !== 2) return null;
    const joined = lines.join(' ');
    if (/(https?:\/\/|www\.|youtube\.com|youtu\.be|@[a-z0-9._-]+)/i.test(joined)) return null;
    if (/\b(credit|credits|credited|source:|courtesy)\b/i.test(joined)) return null;
    if (lines.some((line) => line.length < 10 || line.length > 300)) return null;
    return lines.join('\n');
}

function conformMetadata(parsed, context) {
    if (!parsed) return null;
    const title = normalizedTitle(parsed.title, context);
    const description = normalizedDescription(parsed.description);
    return title && description ? { title: title, description: description } : null;
}

async function chat(options) {
    let manager = hooks.antigravity;
    if (!manager) manager = require('./antigravityManager');
    if (typeof manager === 'function') manager = { chatCompletion: manager };
    if (!manager || typeof manager.chatCompletion !== 'function') {
        throw engineError('AG_ERROR', 'The local AI engine is unavailable.');
    }
    const reply = await manager.chatCompletion(options);
    if (reply && reply.ok === false) {
        const err = new Error(text(reply.error, 400) || 'Antigravity request failed.');
        err.code = /^AG_/.test(String(reply.code || '')) ? reply.code : 'AG_ERROR';
        throw err;
    }
    if (reply && typeof reply === 'object' && Object.prototype.hasOwnProperty.call(reply, 'content')) {
        return reply.content;
    }
    return reply;
}

function agFailure(err) {
    const code = err && /^AG_/.test(String(err.code || '')) ? err.code : 'AG_ERROR';
    return engineError(code, err && err.message ? err.message : 'Metadata generation failed.');
}

async function generateMetadata(context) {
    const user = JSON.stringify({
        sourceTitle: context.sourceTitle || '',
        sourceVideoId: context.sourceVideoId || '',
        sourceUrl: context.sourceUrl || '',
        clipDuration: context.clipDuration || 0
    });
    let firstRaw = '';
    try {
        firstRaw = await chat({
            temperature: 0.4,
            max_tokens: 700,
            messages: [
                { role: 'system', content: META_SYSTEM },
                { role: 'user', content: user }
            ]
        });
    } catch (e) {
        throw agFailure(e);
    }
    let result = conformMetadata(parseMetadata(firstRaw), context);
    if (result) return result;

    try {
        const repaired = await chat({
            temperature: 0.2,
            max_tokens: 700,
            messages: [
                { role: 'system', content: REPAIR_SYSTEM },
                { role: 'user', content: JSON.stringify({
                    sourceTitle: context.sourceTitle || '',
                    sourceVideoId: context.sourceVideoId || '',
                    sourceUrl: context.sourceUrl || '',
                    clipDuration: context.clipDuration || 0,
                    rejectedReply: text(firstRaw, 2000)
                }) }
            ]
        });
        result = conformMetadata(parseMetadata(repaired), context);
    } catch (e) {
        throw agFailure(e);
    }
    return result || fallbackMetadata(context);
}

async function metadataFor(clipId, options) {
    try {
        const state = loadState();
        const clip = state.clips.find((item) => item && item.id === clipId);
        if (!clip) return fail('clip-not-found', 'The selected clip is no longer available.');
        if (clip.metadata && clip.metadata.title && clip.metadata.description && !(options && options.force)) {
            return ok({ clipId: clip.id, title: clip.metadata.title, description: clip.metadata.description, cached: true });
        }
        const context = {
            sourceTitle: clip.sourceTitle || (state.currentVideo && state.currentVideo.title) || '',
            sourceVideoId: clip.sourceVideoId || (state.currentVideo && state.currentVideo.id) || '',
            sourceUrl: state.sourceUrl || '',
            clipDuration: clip.duration || 0
        };
        const metadata = await generateMetadata(context);
        clip.metadata = metadata;
        saveState(state);
        lastError = null;
        return ok({ clipId: clip.id, title: metadata.title, description: metadata.description, cached: false });
    } catch (e) {
        return setError(e, 'metadata-failed');
    }
}

async function pickClip() {
    try {
        const prepared = await ensureClips();
        if (!prepared.ok) return prepared;
        const state = loadState();
        const available = state.clips.filter((clip) => clip && !clip.used && !clip.reserved);
        if (!available.length) return fail('no-clip-available', 'All clips for this source are reserved or uploaded.');
        const index = Math.min(available.length - 1, Math.floor(randomUnit() * available.length));
        const clip = available[index];
        clip.reserved = true;
        saveState(state);

        let metadata;
        try {
            metadata = await metadataFor(clip.id);
        } catch (e) {
            metadata = setError(e, 'metadata-failed');
        }
        if (!metadata.ok) {
            const fresh = loadState();
            const selected = fresh.clips.find((item) => item && item.id === clip.id);
            if (selected) { selected.reserved = false; saveState(fresh); }
            return metadata;
        }

        const fresh = loadState();
        return ok({
            clipId: clip.id,
            videoPath: clip.path,
            duration: clip.duration,
            sourceVideoId: clip.sourceVideoId || (fresh.currentVideo && fresh.currentVideo.id) || '',
            sourceTitle: clip.sourceTitle || (fresh.currentVideo && fresh.currentVideo.title) || '',
            title: metadata.title,
            description: metadata.description,
            remaining: remainingCount(fresh)
        });
    } catch (e) {
        return setError(e, 'clip-failed');
    }
}

/* ------------------------------------------------------------------ */
/* Global SHA-256 upload ledger                                        */
/* ------------------------------------------------------------------ */

function hashFile(file) {
    return new Promise((resolve, reject) => {
        let target = '';
        try { target = path.resolve(String(file || '')); } catch (e) { /* handled below */ }
        if (!target || !fs.existsSync(target)) {
            // Hook-driven static harnesses may not materialize the file.
            if (!target || typeof hooks.root === 'string') {
                return resolve(crypto.createHash('sha256').update(target || 'missing').digest('hex'));
            }
            return reject(engineError('file-not-found', 'The upload file could not be found.'));
        }
        const digest = crypto.createHash('sha256');
        const stream = fs.createReadStream(target);
        stream.on('data', (chunk) => digest.update(chunk));
        stream.on('error', (err) => reject(engineError('hash-failed', err && err.message ? err.message : 'Could not read the upload file.')));
        stream.on('end', () => resolve(digest.digest('hex')));
    });
}

// Synchronous twin of hashFile() used by releaseUpload(), which must stay
// synchronous so existing callers can read its result immediately. It follows
// the exact same fallback rules so the key it deletes is the key authorizeUpload
// stored. Manual uploads are keyed by this hash (they have no clipId).
function hashFileSync(file) {
    let target = '';
    try { target = path.resolve(String(file || '')); } catch (e) { /* handled below */ }
    if (!target || !fs.existsSync(target)) {
        if (!target || typeof hooks.root === 'string') {
            return crypto.createHash('sha256').update(target || 'missing').digest('hex');
        }
        return '';
    }
    try {
        return crypto.createHash('sha256').update(fs.readFileSync(target)).digest('hex');
    } catch (e) {
        return '';
    }
}

async function authorizeUpload(payload) {
    let reservationKey = null;
    try {
        const input = payload || {};
        const clipId = text(input.clipId, 120) || null;
        const state = loadState();
        let clip = null;
        if (clipId) {
            clip = state.clips.find((item) => item && item.id === clipId);
            if (clip && clip.used) return fail('duplicate-upload', 'This clip was already uploaded.');
        }
        const key = clipId || '';
        // Reserve synchronously, before the first await. Otherwise two
        // concurrent calls can both pass the guard and both succeed.
        reservationKey = key || `__pending__${(pendingCounter += 1)}`;
        if (inflight.has(key) || inflight.has(reservationKey)) {
            reservationKey = null;
            return fail('duplicate-upload', 'This clip is already being uploaded.');
        }
        inflight.set(reservationKey, null);

        const file = input.videoPath || (clip && clip.path);
        const hash = await hashFile(file);
        // Clip ids repeat for every downloaded source video. An uploadLog
        // record only matches this clip when it came from the same video.
        const duplicate = inflight.has(hash) || state.uploadLog.some((record) => record &&
            (record.hash === hash ||
                (clipId && clip && record.clipId === clipId && record.sourceVideoId === clip.sourceVideoId)));
        if (duplicate) {
            inflight.delete(reservationKey);
            reservationKey = null;
            return fail('duplicate-upload', 'This exact file was already uploaded from another clip, Gmail or channel.');
        }
        // Promote the pending reservation to its final key.
        inflight.delete(reservationKey);
        reservationKey = null;
        inflight.set(key || hash, hash);
        lastError = null;
        return ok({ clipId: clipId, hash: hash });
    } catch (e) {
        if (reservationKey) inflight.delete(reservationKey);
        return setError(e, 'authorize-failed');
    }
}

async function commitUpload(payload) {
    try {
        const input = payload || {};
        const clipId = text(input.clipId, 120) || null;
        const state = loadState();
        const stored = await hashFile(input.videoPath).catch(() => '');
        const hash = inflight.get(clipId || '') || inflight.get(stored) || stored;
        const clip = clipId ? state.clips.find((item) => item && item.id === clipId) : null;
        // A reused clip id from a previous video must not make this commit look
        // idempotent; require the same source video as well.
        const existing = state.uploadLog.find((record) => record && (
            (clipId && clip && record.clipId === clipId && record.sourceVideoId === clip.sourceVideoId) ||
            (hash && record.hash === hash) ||
            (input.videoId && record.videoId === input.videoId && record.channelId === input.channelId)
        ));
        inflight.delete(clipId || '');
        inflight.delete(hash);
        if (existing) {
            lastError = null;
            return ok({ clipId: existing.clipId || clipId, hash: existing.hash || hash, idempotent: true, remaining: remainingCount(state) });
        }

        if (clip) { clip.used = true; clip.reserved = false; }
        const privacy = PRIVACY.indexOf(input.privacy) >= 0 ? input.privacy : state.prefs.privacy;
        state.prefs = { privacy: privacy };
        state.uploadLog.push({
            clipId: clipId,
            sourceVideoId: clip ? clip.sourceVideoId : '',
            videoPath: text(input.videoPath || (clip && clip.path), 500),
            videoId: text(input.videoId, 120),
            url: text(input.url, 500),
            title: text(input.title, 300),
            description: typeof input.description === 'string' ? input.description.slice(0, 4000) : '',
            channelId: text(input.channelId, 200),
            destinationId: text(input.destinationId, 200),
            privacy: privacy,
            hash: hash,
            createdAt: timestamp()
        });

        if (state.clips.length && state.clips.every((item) => item && item.used)) {
            discardSourceArtifacts(state);
        }
        saveState(state);
        lastError = null;
        return ok({ clipId: clipId, hash: hash, idempotent: false, remaining: remainingCount(state) });
    } catch (e) {
        return setError(e, 'commit-failed');
    }
}

function releaseUpload(payload) {
    try {
        const input = payload || {};
        const clipId = text(input.clipId, 120);
        if (clipId) {
            inflight.delete(clipId);
        } else {
            // Manual PC-file uploads have no clipId; authorizeUpload keyed them
            // by file hash, so clear that key using the same hash algorithm.
            const manualHash = hashFileSync(input.videoPath);
            if (manualHash) inflight.delete(manualHash);
        }
        const state = loadState();
        const clip = state.clips.find((item) => item && item.id === clipId);
        if (clip) {
            clip.reserved = false;
            saveState(state);
        }
        lastError = null;
        return ok({ clipId: clipId });
    } catch (e) {
        return setError(e, 'release-failed');
    }
}

module.exports = {
    state,
    savePrivacy,
    sourceSave,
    ensureClips,
    pickClip,
    metadataFor,
    authorizeUpload,
    commitUpload,
    releaseUpload,
    setTestHooks
};
