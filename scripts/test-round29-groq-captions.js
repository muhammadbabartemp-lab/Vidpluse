'use strict';
/**
 * ROUND 29 — Groq captions harness. Plain Node:
 *   node scripts/test-round29-groq-captions.js
 *
 * global.fetch, the bundled binaries and Electron's key store are stubbed.
 * No network request, no real encode, no real key is ever used.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const cp = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const ENGINE = path.join(ROOT, 'src', 'engine');
const KEY = 'gsk_qa_round29_SECRET_0123456789';
const ENDPOINT = 'https://api.groq.com/openai/v1/audio/transcriptions';
const CHUNK_SECONDS = 3600;

let pass = 0, fail = 0;
const realLog = console.log.bind(console);
function check(label, ok, detail) {
    if (ok) { pass++; realLog('PASS ' + label); }
    else { fail++; realLog('FAIL ' + label + (detail !== undefined ? ' :: ' + JSON.stringify(detail).slice(0, 400) : '')); }
}
function read(rel) { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); }
function readEngine(name) { return fs.readFileSync(path.join(ENGINE, name), 'utf8'); }
function stubModule(filename, exports) {
    const resolved = require.resolve(path.join(ENGINE, filename));
    require.cache[resolved] = { id: resolved, filename: resolved, loaded: true, exports };
}
const logs = [];
const realWarn = console.warn, realError = console.error, realInfo = console.info;
function captureConsole() {
    for (const method of ['warn', 'error', 'info']) {
        console[method] = (...args) => {
            logs.push(args.map((a) => (a instanceof Error ? a.message : String(a))).join(' '));
        };
    }
}
function releaseConsole() { console.warn = realWarn; console.error = realError; console.info = realInfo; }
function logText() { return logs.join('\n'); }

// ---- offline binary / filesystem stubs -----------------------------------
const binaries = require(path.join(ROOT, 'src', 'utils', 'binaries'));
binaries.ffmpegPath = 'C:/qa/ffmpeg.exe';
binaries.ffprobePath = 'C:/qa/ffprobe.exe';
binaries.isWhisperAvailable = () => true;

const execState = { durationSeconds: '5', chunkCount: 3, ffmpegCalls: [], ffprobeCalls: [], oversizedWavBytes: 0, failConcat: false };
const realExecFileSync = cp.execFileSync;
cp.execFileSync = function (bin, args, opts) {
    if (bin === binaries.ffprobePath) {
        execState.ffprobeCalls.push(args);
        const file = String(args[args.length - 1] || '');
        const value = /chunk_\d+\.mp3/.test(file) ? String(CHUNK_SECONDS) : execState.durationSeconds;
        return Buffer.from(value + '\n');
    }
    if (bin === binaries.ffmpegPath) {
        execState.ffmpegCalls.push(args);
        if (execState.failConcat && args.includes('-f') && args.includes('concat')) {
            throw new Error('simulated concat failure');
        }
        const out = String(args[args.length - 1] || '');
        try {
            if (out.includes('%03d')) {
                for (let i = 0; i < execState.chunkCount; i++) {
                    fs.writeFileSync(out.replace('%03d', String(i).padStart(3, '0')), Buffer.from('chunk'));
                }
            } else if (out && path.isAbsolute(out)) {
                fs.mkdirSync(path.dirname(out), { recursive: true });
                const size = execState.oversizedWavBytes && /\.wav$/i.test(out) ? execState.oversizedWavBytes : 64;
                fs.writeFileSync(out, Buffer.alloc(Math.min(size, 64 * 1024)));
            }
        } catch (_) {}
        return Buffer.alloc(0);
    }
    return realExecFileSync.apply(cp, arguments);
};

// The key store is main-process only; tests install a deterministic in-memory key.
const keyState = { key: KEY };
stubModule('groqKeyStore.js', {
    getKey: () => keyState.key,
    isConfigured: () => !!keyState.key,
    status: () => ({ configured: !!keyState.key, masked: keyState.key ? 'gsk_…7890' : null }),
    saveKey: (value) => { keyState.key = typeof value === 'string' && value.trim() ? value : null; return { configured: !!keyState.key, masked: keyState.key ? 'gsk_…7890' : null }; }
});

// ---- fetch stub -----------------------------------------------------------
const fetchState = { impl: null, calls: [], active: 0, peak: 0, keySeen: false };
const realFetch = global.fetch;
global.fetch = async function (url, opts) {
    fetchState.calls.push({ url, opts });
    fetchState.active++;
    fetchState.peak = Math.max(fetchState.peak, fetchState.active);
    try {
        if (opts && opts.headers && JSON.stringify(opts.headers).includes(KEY)) fetchState.keySeen = true;
        return await fetchState.impl(url, opts);
    } finally {
        fetchState.active--;
    }
};
function resetFetch(impl) {
    fetchState.impl = impl;
    fetchState.calls.length = 0;
    fetchState.active = 0;
    fetchState.peak = 0;
}
function okFetch(words) {
    return async (url, opts) => ({
        ok: true,
        status: 200,
        json: async () => ({ words: words || [{ word: 'hello', start: 0.1, end: 0.5 }] })
    });
}
function audioFile() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-groq-audio-'));
    const file = path.join(dir, 'voice.wav');
    fs.writeFileSync(file, Buffer.from('RIFFfake-audio'));
    return file;
}
function formValue(opts, name) {
    try { return opts && opts.body && typeof opts.body.get === 'function' ? opts.body.get(name) : null; }
    catch (_) { return null; }
}

let Groq = null, Stt = null;
try {
    Groq = require(path.join(ENGINE, 'groqCaptionEngine.js'));
    Stt = require(path.join(ENGINE, 'sttAligner.js'));
} catch (err) {
    check('Groq modules load', false, (err && err.message) || String(err));
}

async function requestShapeAndNormalization() {
    if (!Groq) { check('request shape and normalization', false, 'groqCaptionEngine.js is unavailable'); return; }
    execState.durationSeconds = '5';
    resetFetch(okFetch([
        { word: '  Hello ', start: 0.12, end: 0.34 },
        { word: 'world.', start: 0.5, end: 0.9 },
        { word: '   ', start: 1, end: 2 }
    ]));
    const words = await Groq.transcribeWords(audioFile(), { apiKey: KEY, lang: 'en' });
    const call = fetchState.calls[0];
    check('request: POST to Groq transcriptions endpoint', !!call && call.url === ENDPOINT && call.opts.method === 'POST', call && { url: call.url, method: call.opts.method });
    check('request: Authorization uses the API key as Bearer token', !!call && call.opts.headers.Authorization === 'Bearer ' + KEY, call && call.opts.headers);
    check('request: model is whisper-large-v3', String(formValue(call && call.opts, 'model')) === 'whisper-large-v3', String(formValue(call && call.opts, 'model')));
    check('request: response_format is verbose_json', String(formValue(call && call.opts, 'response_format')) === 'verbose_json', String(formValue(call && call.opts, 'response_format')));
    check('request: timestamp_granularities[] is word', String(formValue(call && call.opts, 'timestamp_granularities[]')) === 'word', String(formValue(call && call.opts, 'timestamp_granularities[]')));
    check('request: multipart body carries the audio file', !!formValue(call && call.opts, 'file'), call && Object.keys(call.opts.body || {}));
    check('request: fetch receives an abort signal', !!call && !!call.opts.signal, call && !!call.opts.signal);
    check('words: normalized to {word,start,end} with seconds preserved',
        Array.isArray(words) && words.length === 2 &&
        words[0].word === 'Hello' && Math.abs(words[0].start - 0.12) < 1e-6 && Math.abs(words[0].end - 0.34) < 1e-6 &&
        words[1].word === 'world.' && Math.abs(words[1].start - 0.5) < 1e-6, words);
    check('words: blank transcript entries are discarded', !words.some((w) => !String(w.word).trim()), words);

    resetFetch(okFetch());
    await Groq.transcribeWords(audioFile(), { apiKey: KEY, lang: null });
    const autoCall = fetchState.calls[0];
    check('request: auto/unknown language is not forced to English',
        !!autoCall && formValue(autoCall.opts, 'language') === null,
        autoCall && String(formValue(autoCall.opts, 'language')));

    const progress = [];
    resetFetch(okFetch());
    await Groq.transcribeWords(audioFile(), { apiKey: KEY, onProgress: (p) => progress.push(p) });
    check('request: normal (<1h) path reports Groq progress',
        progress.length >= 2 && progress[progress.length - 1] === 100, progress);
}

async function uploadCap() {
    if (!Groq) { check('24MB upload cap', false, 'groqCaptionEngine.js is unavailable'); return; }
    execState.durationSeconds = '5';
    resetFetch(okFetch());
    const realStat = fs.statSync;
    let statCalls = 0;
    fs.statSync = function (p, ...rest) {
        statCalls++;
        return /\.wav$/i.test(String(p)) ? { size: 25 * 1024 * 1024 } : realStat.call(fs, p, ...rest);
    };
    try {
        await Groq.transcribeWords(audioFile(), { apiKey: KEY });
    } catch (err) {
        check('upload: oversized WAV is downshifted without failing', false, err && err.message);
    } finally {
        fs.statSync = realStat;
    }
    const ffmpeg = execState.ffmpegCalls.map((a) => a.join(' ')).join('\n');
    check('upload: 24MB WAV triggers an MP3 ladder', statCalls > 1 && /libmp3lame/.test(ffmpeg) && /-b:a 64k/.test(ffmpeg), { statCalls, ffmpeg: ffmpeg.slice(-300) });
    check('upload: downshifted audio stays mono 16kHz', /-ac 1 .-ar 16000/.test(ffmpeg) || (/-ac 1/.test(ffmpeg) && /-ar 16000/.test(ffmpeg)), null);
}

async function retryBackoff() {
    if (!Groq) { check('retry and backoff', false, 'groqCaptionEngine.js is unavailable'); return; }
    execState.durationSeconds = '5';
    Groq.clearGroqState();
    let n = 0;
    resetFetch(async () => {
        n++;
        if (n === 1) return { ok: false, status: 500, json: async () => ({}) };
        return { ok: true, status: 200, json: async () => ({ words: [{ word: 'retry', start: 0, end: 1 }] }) };
    });
    const started = Date.now();
    const words = await Groq.transcribeWords(audioFile(), { apiKey: KEY });
    const elapsed = Date.now() - started;
    check('retry: one retry after a transient failure', fetchState.calls.length === 2 && words.length === 1, fetchState.calls.length);
    check('retry: backoff is at least two seconds', elapsed >= 1800, { elapsed });

    // Invalid keys are not transient: one request, then disable Groq until the key changes.
    Groq.clearGroqState();
    let authCalls = 0;
    resetFetch(async () => {
        authCalls++;
        return { ok: false, status: 401, json: async () => ({}) };
    });
    let authErr = null;
    try { await Groq.transcribeWords(audioFile(), { apiKey: KEY }); }
    catch (e) { authErr = e; }
    check('auth failure: 401 is not retried', authCalls === 1 && !!authErr && authErr.code === 'GROQ_AUTH',
        { calls: authCalls, error: authErr && authErr.message });
    check('auth failure: Groq is disabled until key change', Groq.isAuthDisabled() === true, Groq.isAuthDisabled());
    const before = authCalls;
    let blockedErr = null;
    try { await Groq.transcribeWords(audioFile(), { apiKey: KEY }); }
    catch (e) { blockedErr = e; }
    check('auth failure: later calls send no request', authCalls === before && !!blockedErr && blockedErr.code === 'GROQ_AUTH',
        { calls: authCalls, error: blockedErr && blockedErr.message });
    Groq.clearGroqState();
    check('auth failure: key change clears Groq state', Groq.isAuthDisabled() === false, Groq.isAuthDisabled());
}

async function rateLimitCircuitBreaker() {
    if (!Groq || !Stt) { check('rate-limit circuit breaker', false, 'Groq modules are unavailable'); return; }
    execState.durationSeconds = '5';
    keyState.key = KEY;
    if (typeof Groq.clearGroqState === 'function') Groq.clearGroqState();
    let n = 0;
    resetFetch(async () => {
        n++;
        return {
            ok: false,
            status: 429,
            headers: { get: (name) => String(name).toLowerCase() === 'retry-after' ? '2' : null },
            json: async () => ({})
        };
    });
    let err = null;
    try { await Groq.transcribeWords(audioFile(), { apiKey: KEY }); }
    catch (e) { err = e; }
    check('rate limit: 429 is not retried immediately', n === 1 && !!err && err.code === 'GROQ_RATE_LIMITED',
        { calls: n, error: err && err.message });
    check('rate limit: shared cooldown is active', Groq.isRateLimited() === true && Groq.rateLimitRemainingMs() > 0,
        Groq.rateLimitRemainingMs());

    const before = n;
    let err2 = null;
    try { await Groq.transcribeWords(audioFile(), { apiKey: KEY }); }
    catch (e) { err2 = e; }
    check('rate limit: follow-up requests skip Groq during cooldown',
        n === before && !!err2 && err2.code === 'GROQ_RATE_LIMITED', { calls: n, error: err2 && err2.message });

    const sttWords = await Stt.groqWords(audioFile(), null);
    check('rate limit: SttAligner falls back without another Groq request',
        sttWords === null && n === before, { calls: n, words: sttWords });

    const originalWhisper = Stt.transcribeWords;
    let localCalls = 0;
    Stt.transcribeWords = async () => {
        localCalls++;
        return Array.from({ length: 5 }, (_, i) => ({ word: `local${i + 1}`, start: i + 0.1, end: i + 0.9 }));
    };
    const projectDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-groq-cooldown-'));
    const scenes = Array.from({ length: 5 }, (_, i) => ({
        narration: 'local', scene_number: i + 1, audio_duration: 1, duration: 1, localAudioPath: audioFile()
    }));
    try {
        await Stt.alignScenes(scenes, projectDir, null, { lang: 'en' });
    } finally {
        Stt.transcribeWords = originalWhisper;
    }
    check('rate limit: one merged local pass replaces five scene calls',
        localCalls === 1 && n === before, { localCalls, groqCalls: n - before });
    check('rate limit: merged local words map to every scene',
        scenes.every(s => Array.isArray(s.wordTimestamps) && s.wordTimestamps.length === 1),
        scenes.map(s => s.wordTimestamps && s.wordTimestamps.length));

    Groq.clearGroqState();
    resetFetch(okFetch());
    const recovered = await Groq.transcribeWords(audioFile(), { apiKey: KEY });
    check('rate limit: Groq is usable again after cooldown reset',
        Array.isArray(recovered) && recovered.length === 1 && fetchState.calls.length === 1,
        { calls: fetchState.calls.length, words: recovered });
}

async function hybridMergedGroqAndCache() {
    if (!Groq || !Stt) { check('hybrid merged Groq', false, 'Groq modules are unavailable'); return; }
    execState.durationSeconds = '5';
    keyState.key = KEY;
    Groq.clearGroqState();
    let n = 0;
    resetFetch(async () => {
        n++;
        return okFetch([
            { word: 'groq1', start: 0.2, end: 0.8 },
            { word: 'groq2', start: 1.2, end: 1.8 },
            { word: 'groq3', start: 2.2, end: 2.8 },
            { word: 'groq4', start: 3.2, end: 3.8 }
        ])();
    });
    const originalWhisper = Stt.transcribeWords;
    let localCalls = 0;
    Stt.transcribeWords = async () => { localCalls++; return []; };
    const projectDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-hybrid-groq-'));
    const scenes = Array.from({ length: 4 }, (_, i) => ({
        narration: `groq${i + 1}`, scene_number: i + 1,
        audio_duration: 1, duration: 1, localAudioPath: audioFile()
    }));
    try {
        await Stt.alignScenes(scenes, projectDir, null, { lang: 'en' });
        check('hybrid Groq: one request for four scenes', n === 1, n);
        check('hybrid Groq: no per-scene local pass', localCalls === 0, localCalls);
        check('hybrid Groq: global words map to the owning scene',
            scenes.every((s, i) => s.wordTimestamps.length === 1 && s.wordTimestamps[0].word === `groq${i + 1}`),
            scenes.map(s => s.wordTimestamps.map(w => w.word)));
        check('hybrid Groq: timestamps are scene-local',
            scenes.every(s => s.wordTimestamps[0].offsetMs >= 0 && s.wordTimestamps[0].offsetMs < 1000),
            scenes.map(s => s.wordTimestamps[0].offsetMs));

        let SubtitleGenerator = null;
        try { SubtitleGenerator = require(path.join(ENGINE, 'subtitleGenerator.js')); } catch (e) {}
        const assPath = path.join(projectDir, 'hybrid.ass');
        if (SubtitleGenerator) SubtitleGenerator.generateAss(scenes, assPath, { style: 'mrbeast', aspectRatio: '16:9' });
        const ass = fs.existsSync(assPath) ? fs.readFileSync(assPath, 'utf8') : '';
        const assUpper = ass.toUpperCase(); // MrBeast styling intentionally uppercases captions
        check('hybrid Groq: VidPulse ASS styling still uses the mapped words',
            /Dialogue:/.test(ass) && assUpper.includes('GROQ1') && assUpper.includes('GROQ4'), ass.slice(0, 200));

        const cached = fs.readdirSync(projectDir).filter(f => /^caption_words_.*\.json$/.test(f));
        check('hybrid cache: caption word cache is written', cached.length === 1, cached);
        const before = n;
        const beforeLocal = localCalls;
        await Stt.alignScenes(scenes, projectDir, null, { lang: 'en' });
        check('hybrid cache: resume sends no Groq or local request',
            n === before && localCalls === beforeLocal, { groq: n - before, local: localCalls - beforeLocal });

        // Force a real disk restore: a fresh job would load scenes from project.json with no word times.
        const expectedWords = JSON.stringify(scenes.map(s => s.wordTimestamps));
        scenes.forEach(s => { s.wordTimestamps = []; s.wordTimesSource = null; delete s.captionWordsKey; });
        const beforeRestore = n;
        await Stt.alignScenes(scenes, projectDir, null, { lang: 'en' });
        check('hybrid cache: resume restores words from disk',
            n === beforeRestore
            && JSON.stringify(scenes.map(s => s.wordTimestamps)) === expectedWords
            && scenes.every(s => s.wordTimesSource === 'whisper' && s.wordTimeEngine === 'groq'),
            { groq: n - beforeRestore, restored: scenes.map(s => s.wordTimestamps.length) });

        scenes[0].narration = 'changed';
        await Stt.alignScenes(scenes, projectDir, null, { lang: 'en' });
        check('hybrid cache: edited narration invalidates the cache', n === before + 1, n - before);
    } finally {
        Stt.transcribeWords = originalWhisper;
        Groq.clearGroqState();
    }
}

async function hybridTextFallback() {
    if (!Groq || !Stt) { check('hybrid text fallback', false, 'Groq modules are unavailable'); return; }
    keyState.key = KEY;
    Groq.clearGroqState();
    Groq.markRateLimited(1000);
    resetFetch(async () => { throw new Error('Groq must not be called during cooldown'); });
    const originalWhisper = Stt.transcribeWords;
    const originalAvailable = binaries.isWhisperAvailable;
    let localCalls = 0;
    Stt.transcribeWords = async () => { localCalls++; return []; };
    binaries.isWhisperAvailable = () => false;
    const projectDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-hybrid-text-'));
    const scenes = Array.from({ length: 3 }, (_, i) => ({
        narration: `scene ${i + 1} words`, scene_number: i + 1,
        audio_duration: 2, duration: 2, localAudioPath: audioFile()
    }));
    try {
        await Stt.alignScenes(scenes, projectDir, null, { lang: 'en' });
        check('hybrid fallback: cooldown sends no Groq request', fetchState.calls.length === 0, fetchState.calls.length);
        check('hybrid fallback: missing whisper sends no local recognition', localCalls === 0, localCalls);
        check('hybrid fallback: narration pacing times every scene',
            scenes.every(s => s.wordTimesSource === 'text' && s.wordTimestamps.length === 3),
            scenes.map(s => [s.wordTimesSource, s.wordTimestamps.length]));
        let SubtitleGenerator = null;
        try { SubtitleGenerator = require(path.join(ENGINE, 'subtitleGenerator.js')); } catch (e) {}
        const assPath = path.join(projectDir, 'text.ass');
        if (SubtitleGenerator) SubtitleGenerator.generateAss(scenes, assPath, { style: 'mrbeast', aspectRatio: '16:9' });
        const ass = fs.existsSync(assPath) ? fs.readFileSync(assPath, 'utf8') : '';
        check('hybrid fallback: text-paced captions still render in ASS',
            /Dialogue:/.test(ass) && ass.toUpperCase().includes('SCENE'), ass.slice(0, 200));

        // Text pacing is provisional: once Groq recovers, one merged real pass must replace it.
        Groq.clearGroqState();
        resetFetch(okFetch([
            { word: 'scene', start: 0.2, end: 0.8 },
            { word: 'scene', start: 2.2, end: 2.8 },
            { word: 'scene', start: 4.2, end: 4.8 }
        ]));
        const localBeforeUpgrade = localCalls;
        await Stt.alignScenes(scenes, projectDir, null, { lang: 'en' });
        check('hybrid upgrade: recovered Groq replaces provisional text timing',
            fetchState.calls.length === 1 && localCalls === localBeforeUpgrade
            && scenes.every(s => s.wordTimesSource === 'whisper' && s.wordTimeEngine === 'groq'),
            { calls: fetchState.calls.length, sources: scenes.map(s => [s.wordTimesSource, s.wordTimeEngine]) });
    } finally {
        Stt.transcribeWords = originalWhisper;
        binaries.isWhisperAvailable = originalAvailable;
        Groq.clearGroqState();
    }
}

async function captionAudioBuildFailure() {
    if (!Groq || !Stt) { check('caption audio build failure', false, 'Groq modules are unavailable'); return; }
    keyState.key = KEY;
    Groq.clearGroqState();
    resetFetch(okFetch());
    const originalWhisper = Stt.transcribeWords;
    Stt.transcribeWords = async () => { throw new Error('whisper must not run when the merge fails'); };
    execState.failConcat = true;
    const projectDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-hybrid-concat-fail-'));
    const scenes = Array.from({ length: 2 }, (_, i) => ({
        narration: `scene ${i + 1} words`, scene_number: i + 1,
        audio_duration: 2, duration: 2, localAudioPath: audioFile()
    }));
    try {
        await Stt.alignScenes(scenes, projectDir, null, { lang: 'en' });
        check('hybrid fallback: concat failure uses narration pacing with no Groq request',
            fetchState.calls.length === 0
            && scenes.every(s => s.wordTimesSource === 'text' && s.wordTimestamps.length === 3),
            { calls: fetchState.calls.length, sources: scenes.map(s => [s.wordTimesSource, s.wordTimestamps.length]) });
    } finally {
        execState.failConcat = false;
        Stt.transcribeWords = originalWhisper;
        Groq.clearGroqState();
    }
}

async function chunking() {
    if (!Groq) { check('chunking and parallelism', false, 'groqCaptionEngine.js is unavailable'); return; }
    execState.durationSeconds = String(6 * CHUNK_SECONDS + 10);
    execState.chunkCount = 6;
    resetFetch(async (url, opts) => {
        const file = String((formValue(opts, 'file') || {}).name || '');
        const m = /chunk_(\d+)/.exec(file);
        const i = m ? Number(m[1]) : 0;
        await new Promise((r) => setTimeout(r, 40));
        return { ok: true, status: 200, json: async () => ({ words: [{ word: 'chunk' + i, start: 0.1, end: 0.4 }] }) };
    });
    const progress = [];
    const words = await Groq.transcribeWords(audioFile(), { apiKey: KEY, onProgress: (p) => progress.push(p) });
    const ffmpeg = execState.ffmpegCalls.map((a) => a.join(' ')).join('\n');
    check('chunking: >1h audio is split into 48kbps mono chunks',
        /-b:a 48k/.test(ffmpeg) && /-f segment/.test(ffmpeg) && /-segment_time 3600/.test(ffmpeg) && /-ac 1/.test(ffmpeg), ffmpeg.slice(-400));
    check('chunking: one request per chunk', fetchState.calls.length === 6, fetchState.calls.length);
    check('chunking: at most four parallel workers', fetchState.peak <= 4 && fetchState.peak >= 2, fetchState.peak);
    check('chunking: progress never moves backwards',
        progress.length === 6 && progress.every((v, i) => i === 0 || v >= progress[i - 1]), progress);
    check('chunking: offsets merged on the global timeline',
        words.length === 6 && words[1].start >= CHUNK_SECONDS && words[5].start >= 5 * CHUNK_SECONDS,
        words.map((w) => [w.word, w.start]));
    execState.chunkCount = 3;
}

async function abort() {
    if (!Groq) { check('abort handling', false, 'groqCaptionEngine.js is unavailable'); return; }
    execState.durationSeconds = '5';
    let flag = false;
    resetFetch(async () => {
        flag = true;
        return { ok: true, status: 200, json: async () => ({ words: [{ word: 'late', start: 0, end: 1 }] }) };
    });
    let err = null;
    try { await Groq.transcribeWords(audioFile(), { apiKey: KEY, shouldAbort: () => flag }); }
    catch (e) { err = e; }
    check('abort: stops without a retry', !!err && fetchState.calls.length === 1, { error: err && err.message, calls: fetchState.calls.length });
    check('abort: surfaces STOPPED to the caller', !!err && err.code === 'STOPPED', err && err.message);
}

async function pipelineStopCheck() {
    if (!Stt) { check('pipeline stop check', false, 'sttAligner.js is unavailable'); return; }
    execState.durationSeconds = '5';
    keyState.key = KEY;
    resetFetch(okFetch());
    let err = null;
    try { await Stt.groqWords(audioFile(), null, null, () => true); }
    catch (e) { err = e; }
    check('abort: pipeline stop check reaches Groq', !!err && err.code === 'STOPPED', err && err.message);
    check('abort: stopped pipeline sends no Groq request', fetchState.calls.length === 0, fetchState.calls.length);
}

async function whisperFallback() {
    if (!Stt) { check('fallback to whisper', false, 'sttAligner.js is unavailable'); return; }
    execState.durationSeconds = '5';
    keyState.key = KEY;
    resetFetch(async () => ({ ok: false, status: 500, json: async () => ({}) }));
    const originalWhisper = Stt.transcribeWords;
    let whisperCalls = 0;
    let firstWhisperAt = null;
    Stt.transcribeWords = async () => {
        whisperCalls++;
        if (firstWhisperAt === null) firstWhisperAt = fetchState.calls.length;
        return [{ word: 'local', start: 0, end: 1 }];
    };
    const audio = audioFile();
    const projectDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-groq-fallback-'));
    let scenes = null;
    try {
        scenes = await Stt.alignAndSplitAudio(audio, [{ narration: 'local' }], projectDir);
    } finally {
        Stt.transcribeWords = originalWhisper;
    }
    check('fallback: Groq was attempted before whisper',
        firstWhisperAt !== null && fetchState.calls.length >= firstWhisperAt && firstWhisperAt >= 1,
        { groqCalls: fetchState.calls.length, whisperStartedAfter: firstWhisperAt });
    check('fallback: failed Groq request falls through to bundled whisper', whisperCalls >= 1, whisperCalls);
    check('fallback: scenes keep usable word timings', Array.isArray(scenes) && scenes.length === 1 &&
        Array.isArray(scenes[0].wordTimestamps) && scenes[0].wordTimestamps.length === 1, scenes);
}

function keyHygiene() {
    const sources = [];
    for (const name of ['groqCaptionEngine.js', 'groqKeyStore.js', 'sttAligner.js']) {
        try { sources.push(readEngine(name)); } catch (_) {}
    }
    const src = sources.join('\n');
    check('key hygiene: no key value in logs', !logText().includes(KEY), logText().slice(-300));
    check('key hygiene: fetch call observed a Bearer header', fetchState.keySeen === true, fetchState.keySeen);
    check('key hygiene: engine never logs the key', !/console\.[a-z]+\([^)]*apiKey/.test(src), null);
    let html = '', preload = '', main = '', adapter = '';
    try { html = read('src/app/index.html'); } catch (_) {}
    try { preload = read('preload.js'); } catch (_) {}
    try { main = read('main.js'); } catch (_) {}
    try { adapter = read('src/app/assets/js/desktop-adapter.js'); } catch (_) {}
    check('key hygiene: renderer never receives raw key over IPC',
        /groqKeyStatus/.test(preload) && /groq-key-status/.test(main) && !/getKey\(\)/.test(preload), null);
    check('key hygiene: no apiKey variable in renderer HTML/job cards',
        !/\bapiKey\b/.test(html) && !/\bapiKey\b/.test(adapter), null);
    check('key hygiene: key store is main-process only',
        /encryptString\s*\(/.test(readEngine('groqKeyStore.js') || '') &&
        /isEncryptionAvailable\s*\(/.test(readEngine('groqKeyStore.js') || ''), null);
    const sttSource = readEngine('sttAligner.js') || '';
    check('fallback: untimed scenes use narration pacing when whisper.cpp is absent',
        /paceNarrationWords\(/.test(sttSource)
        && /applyCaptionWords\(todo, paced, 'text', 'narration', sig\)/.test(sttSource)
        && /wordTimesSource === 'text'/.test(readEngine('subtitleGenerator.js') || ''), null);
}

(async () => {
    try {
        check('modules: groqCaptionEngine and sttAligner present', !!Groq && !!Stt, null);
        captureConsole();
        await requestShapeAndNormalization();
        await uploadCap();
        await retryBackoff();
        await rateLimitCircuitBreaker();
        await hybridMergedGroqAndCache();
        await hybridTextFallback();
        await captionAudioBuildFailure();
        await chunking();
        await abort();
        await pipelineStopCheck();
        await whisperFallback();
        releaseConsole();
        keyHygiene();
    } catch (err) {
        releaseConsole();
        check('harness completed without throwing', false, (err && err.stack ? err.stack : String(err)).slice(0, 600));
    }
    global.fetch = realFetch;
    cp.execFileSync = realExecFileSync;
    realLog('SUMMARY round29-groq-captions pass=' + pass + ' fail=' + fail);
    if (fail) process.exitCode = 1;
})();
