/**
 * VidPulse AI Desktop - Groq Whisper caption engine.
 *
 * Port of the fast STT path from server.py (transcribe_audio_to_srt): calls
 * Groq's OpenAI-compatible audio transcriptions endpoint with
 * whisper-large-v3 / verbose_json / word-level timestamps. Returns
 * [{ word, start, end }] in seconds on the GLOBAL audio timeline.
 *
 * Main-process only. The API key is kept in memory for the duration of the
 * call: it is never logged, written to a payload, or sent anywhere except the
 * Authorization header of the request itself.
 */

'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const binaries = require('../utils/binaries');

const MODEL = 'whisper-large-v3';
const RESPONSE_FORMAT = 'verbose_json';
const DEFAULT_ENDPOINT = 'https://api.groq.com/openai/v1/audio/transcriptions';
const REQUEST_TIMEOUT_MS = 45 * 1000;
const MAX_UPLOAD_BYTES = 24 * 1024 * 1024;
const CHUNK_THRESHOLD_S = 3600;
const CHUNK_WORKERS = 4;
const RETRY_BACKOFF_MS = 2000;
const MAX_ATTEMPTS = 2; // initial request + one retry
// One 429 must not turn into a request per scene. Keep a short, shared
// cooldown for the whole main process so the current job falls straight
// back to local word timing instead of hammering Groq again.
const RATE_LIMIT_COOLDOWN_MS = 60 * 1000;
const MAX_RATE_LIMIT_COOLDOWN_MS = 2 * 60 * 1000;
let rateLimitedUntil = 0;
// A 401/403 is not transient: never retry it per scene or per job until the
// user saves a different key (main.js clears this state on key save/test).
let authDisabled = false;

/** Test hook only - production always uses the Groq endpoint above. */
function endpoint() {
    return process.env.VIDPULSE_GROQ_ENDPOINT || DEFAULT_ENDPOINT;
}

function safeMessage(err) {
    const msg = err && err.message ? String(err.message) : 'unknown error';
    return msg.replace(/\s+/g, ' ').slice(0, 120);
}

function stoppedError() {
    const err = new Error('STOPPED');
    err.code = 'STOPPED';
    return err;
}

function checkAbort(shouldAbort) {
    if (typeof shouldAbort !== 'function') return;
    let stop = false;
    try { stop = !!shouldAbort(); } catch (_) {}
    if (stop) throw stoppedError();
}

function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

function clampCooldown(ms) {
    const value = Number(ms);
    if (!Number.isFinite(value) || value <= 0) return RATE_LIMIT_COOLDOWN_MS;
    return Math.min(MAX_RATE_LIMIT_COOLDOWN_MS, Math.max(1000, Math.round(value)));
}

function rateLimitError(waitMs) {
    const ms = clampCooldown(waitMs);
    const err = new Error(`Groq rate limit reached; using local captions for ${Math.ceil(ms / 1000)}s.`);
    err.code = 'GROQ_RATE_LIMITED';
    err.retryAfterMs = ms;
    return err;
}

function typedError(code, message, status = null) {
    const err = new Error(message);
    err.code = code;
    if (status !== null) err.status = status;
    return err;
}

function authError(status) {
    authDisabled = true;
    return typedError('GROQ_AUTH', 'Groq rejected this key. Captions will use local timing.', status);
}

function isNonRetryable(err) {
    return !!err && (err.code === 'GROQ_RATE_LIMITED' || err.code === 'GROQ_AUTH');
}

/** Retry-After can be seconds or an HTTP date; missing values use the default cooldown. */
function retryAfterMs(headers) {
    try {
        const raw = headers && typeof headers.get === 'function' ? headers.get('retry-after') : null;
        if (raw) {
            const seconds = Number(raw);
            if (Number.isFinite(seconds) && seconds >= 0) return clampCooldown(seconds * 1000);
            const at = Date.parse(raw);
            if (Number.isFinite(at)) return clampCooldown(at - Date.now());
        }
    } catch (_) {}
    return RATE_LIMIT_COOLDOWN_MS;
}

function markRateLimited(waitMs) {
    const until = Date.now() + clampCooldown(waitMs);
    if (until > rateLimitedUntil) rateLimitedUntil = until;
    return rateLimitRemainingMs();
}

function rateLimitRemainingMs() {
    return Math.max(0, rateLimitedUntil - Date.now());
}

function clearRateLimit() {
    rateLimitedUntil = 0;
}

function clearGroqState() {
    rateLimitedUntil = 0;
    authDisabled = false;
}

function isAuthDisabled() {
    return authDisabled;
}

function ensureGroqUsable() {
    if (authDisabled) throw typedError('GROQ_AUTH', 'Groq rejected this key. Captions will use local timing.');
    const remaining = rateLimitRemainingMs();
    if (remaining > 0) throw rateLimitError(remaining);
}

/** ffprobe duration in seconds; null when the probe fails. */
function probeDuration(audioPath) {
    try {
        const out = execFileSync(binaries.ffprobePath, [
            '-v', 'error', '-show_entries', 'format=duration',
            '-of', 'default=noprint_wrappers=1:nokey=1', audioPath
        ], { encoding: 'utf8', windowsHide: true, timeout: 30000 });
        const sec = parseFloat(String(out).trim());
        return Number.isFinite(sec) && sec > 0 ? sec : null;
    } catch (_) {
        return null;
    }
}

function runFfmpeg(args, timeoutMs) {
    try {
        execFileSync(binaries.ffmpegPath,
            ['-y', '-hide_banner', '-loglevel', 'error', ...args],
            { stdio: 'ignore', windowsHide: true, timeout: timeoutMs || 1800000 });
    } catch (err) {
        throw new Error(`Audio conversion failed: ${safeMessage(err)}`);
    }
}

/**
 * Prepare one file for upload: 16 kHz mono WAV, falling back to a 64k then
 * 32k mono MP3 ladder when the WAV would exceed Groq's 24MB cap.
 */
function prepareUpload(audioPath, tempDir, tag) {
    const wavPath = path.join(tempDir, `groq_${tag}_16k.wav`);
    runFfmpeg(['-i', audioPath, '-vn', '-ac', '1', '-ar', '16000',
        '-c:a', 'pcm_s16le', wavPath]);
    if (fs.statSync(wavPath).size <= MAX_UPLOAD_BYTES) return wavPath;

    for (const kbps of [64, 32]) {
        const mp3Path = path.join(tempDir, `groq_${tag}_${kbps}k.mp3`);
        runFfmpeg(['-i', wavPath, '-vn', '-ac', '1', '-ar', '16000',
            '-c:a', 'libmp3lame', '-b:a', `${kbps}k`, mp3Path]);
        if (fs.statSync(mp3Path).size <= MAX_UPLOAD_BYTES) return mp3Path;
    }
    return wavPath; // best effort - a <=1h file at 32kbps mono fits comfortably
}

/**
 * Split narration longer than 1 hour into 48kbps mono MP3 chunks. Offsets are
 * accumulated from each chunk's REAL probed duration because the ffmpeg
 * segment muxer cuts at packet boundaries (index * 3600 would drift).
 */
function splitChunks(audioPath, tempDir, tag) {
    const chunkDir = path.join(tempDir, `groq_chunks_${tag}`);
    fs.mkdirSync(chunkDir, { recursive: true });
    const pattern = path.join(chunkDir, 'chunk_%03d.mp3');
    runFfmpeg([
        '-i', audioPath, '-vn', '-ac', '1', '-ar', '16000',
        '-c:a', 'libmp3lame', '-b:a', '48k',
        '-f', 'segment', '-segment_time', String(CHUNK_THRESHOLD_S),
        '-reset_timestamps', '1', pattern
    ], 3600000);

    const files = fs.readdirSync(chunkDir)
        .filter(f => f.startsWith('chunk_') && f.endsWith('.mp3'))
        .sort();
    if (!files.length) throw new Error('Audio chunking produced no chunks');

    let offset = 0;
    return files.map(f => {
        const file = path.join(chunkDir, f);
        const job = { path: file, offset };
        offset += probeDuration(file) || CHUNK_THRESHOLD_S;
        return job;
    });
}

/** Tiny bounded-concurrency map: stops scheduling after the first error. */
async function mapLimit(items, limit, fn) {
    const results = new Array(items.length);
    let next = 0;
    let firstError = null;
    const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
        while (next < items.length && !firstError) {
            const i = next++;
            try {
                results[i] = await fn(items[i], i);
            } catch (err) {
                if (!firstError) firstError = err;
            }
        }
    });
    await Promise.all(workers);
    if (firstError) throw firstError;
    return results;
}

function buildForm(uploadPath, lang) {
    const buffer = fs.readFileSync(uploadPath);
    const form = new FormData();
    const mime = /\.mp3$/i.test(uploadPath) ? 'audio/mpeg' : 'audio/wav';
    form.append('file', new Blob([buffer], { type: mime }), path.basename(uploadPath));
    form.append('model', MODEL);
    form.append('response_format', RESPONSE_FORMAT);
    form.append('timestamp_granularities[]', 'word');
    // Omit the field for auto/unknown languages so Groq detects them instead of
    // forcing English on Spanish/French/etc. narration.
    const language = lang && lang !== 'auto' ? String(lang) : null;
    if (language) form.append('language', language);
    return form;
}

/** One HTTP POST with a 45s timeout and cooperative abort polling. */
async function postForm(form, apiKey, shouldAbort) {
    checkAbort(shouldAbort);
    const controller = new AbortController();
    let stopped = false;
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    const poll = typeof shouldAbort === 'function'
        ? setInterval(() => {
            let flag = false;
            try { flag = !!shouldAbort(); } catch (_) {}
            if (flag) { stopped = true; controller.abort(); }
        }, 200)
        : null;

    try {
        const res = await fetch(endpoint(), {
            method: 'POST',
            headers: { Authorization: `Bearer ${apiKey}` },
            body: form,
            signal: controller.signal
        });
        if (res.status === 429) {
            const wait = retryAfterMs(res.headers);
            markRateLimited(wait);
            throw rateLimitError(wait);
        }
        if (res.status === 401 || res.status === 403) throw authError(res.status);
        if (!res.ok) throw typedError('GROQ_HTTP', `Groq request failed (HTTP ${res.status})`, res.status);
        const data = await res.json();
        checkAbort(shouldAbort);
        return data;
    } catch (err) {
        if (stopped) throw stoppedError();
        checkAbort(shouldAbort);
        if (err && err.name === 'AbortError') throw typedError('GROQ_TIMEOUT', 'Groq request timed out');
        if (err && err.code) throw err;
        throw typedError('GROQ_NETWORK', `Groq request failed: ${safeMessage(err)}`);
    } finally {
        clearTimeout(timer);
        if (poll) clearInterval(poll);
    }
}

/** Normalize a Groq verbose_json `words` array into {word,start,end} seconds. */
function normalizeWords(rawWords, offsetSeconds) {
    const offset = Number(offsetSeconds) || 0;
    const words = [];
    for (const item of (Array.isArray(rawWords) ? rawWords : [])) {
        if (!item || typeof item !== 'object') continue;
        const word = String(item.word == null ? '' : item.word).trim();
        const start = Number(item.start);
        const end = Number(item.end);
        if (!word || !Number.isFinite(start) || !Number.isFinite(end)) continue;
        words.push({ word, start: start + offset, end: end + offset });
    }
    return words;
}

/** One upload: paced retries for transient errors only; auth and 429 never retry. */
async function requestWords(uploadPath, lang, apiKey, shouldAbort, onProgress = null) {
    let lastErr = null;
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
        checkAbort(shouldAbort);
        if (typeof onProgress === 'function') onProgress(attempt ? 40 : 0, 'Transcribing with Groq…');
        if (attempt > 0) await sleep(RETRY_BACKOFF_MS * Math.pow(2, attempt - 1));
        checkAbort(shouldAbort);
        ensureGroqUsable();
        try {
            const data = await postForm(buildForm(uploadPath, lang), apiKey, shouldAbort);
            const words = normalizeWords(data && data.words, 0);
            if (typeof onProgress === 'function') onProgress(100, 'Groq captions ready.');
            return words;
        } catch (err) {
            if (err && (err.code === 'STOPPED' || err.code === 'HALTED')) throw err;
            if (isNonRetryable(err)) throw err;
            lastErr = err;
        }
    }
    const failure = lastErr || typedError('GROQ_FAILED', 'Groq transcription failed');
    if (!failure.code) failure.code = 'GROQ_FAILED';
    throw failure;
}

/**
 * Transcribe audio with Groq Whisper.
 * @param {string} audioPath - source audio file
 * @param {{apiKey:string, lang?:string, onProgress?:Function, shouldAbort?:Function}} opts
 * @returns {Promise<Array<{word:string,start:number,end:number}>>} word times in seconds
 */
async function transcribeWords(audioPath, opts) {
    const { apiKey, lang, onProgress, shouldAbort } = opts || {};
    if (!apiKey || typeof apiKey !== 'string' || !apiKey.trim()) {
        throw new Error('Groq API key is required');
    }
    if (!audioPath || !fs.existsSync(audioPath)) {
        throw new Error('Audio file not found');
    }
    checkAbort(shouldAbort);
    ensureGroqUsable();
    if (typeof fetch !== 'function' || typeof FormData === 'undefined' || typeof Blob === 'undefined') {
        throw typedError('GROQ_UNAVAILABLE', 'Groq transcription is unavailable in this runtime');
    }

    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-groq-'));
    const tag = `${process.pid}_${Math.random().toString(36).slice(2, 8)}`;
    try {
        const duration = probeDuration(audioPath) || 0;
        let words;
        if (duration > CHUNK_THRESHOLD_S) {
            const jobs = splitChunks(audioPath, tempDir, tag);
            let doneChunks = 0;
            const results = await mapLimit(jobs, CHUNK_WORKERS, async (job, i) => {
                checkAbort(shouldAbort);
                const upload = prepareUpload(job.path, tempDir, `${tag}_${i}`);
                const chunkWords = await requestWords(upload, lang, apiKey, shouldAbort);
                doneChunks++;
                if (typeof onProgress === 'function') {
                    onProgress(Math.round((doneChunks / jobs.length) * 100), 'Transcribing with Groq…');
                }
                return chunkWords.map(w => ({
                    word: w.word,
                    start: w.start + job.offset,
                    end: w.end + job.offset
                }));
            });
            words = results.reduce((acc, arr) => acc.concat(arr), [])
                .sort((a, b) => a.start - b.start);
        } else {
            const upload = prepareUpload(audioPath, tempDir, tag);
            words = await requestWords(upload, lang, apiKey, shouldAbort, onProgress);
        }
        if (!words.length) throw new Error('Groq returned no word timestamps');
        return words;
    } finally {
        try { fs.rmSync(tempDir, { recursive: true, force: true }); } catch (_) {}
    }
}

module.exports = {
    transcribeWords,
    isRateLimited: () => rateLimitRemainingMs() > 0,
    rateLimitRemainingMs,
    markRateLimited,
    isAuthDisabled,
    clearRateLimit,
    clearGroqState
};
