/**
 * VidPulse AI Desktop - Google Vids TTS Engine (Gemini voices via docs.google.com)
 * 30 static Gemini voices; synthesis POSTs the captured protobuf request
 * template (slot mutations: body[3][2]=text, body[4][25]=[voice],
 * body[2][13]=language) to appsgenaiserver-pa.clients6.google.com with
 * SAPISIDHASH auth minted IN-PAGE (SubtleCrypto SHA-1 from the docs.google.com
 * window of the account's profile browser). Audio is downloaded in-page too
 * and returned as base64. 401/403 triggers one automatic ensureSession()
 * refresh + retry. Ported from the verified a-b-v4 tts_extra.py/_INPAGE_GENERATE_JS.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const GvidsAccountManager = require('./gvidsAccountManager');

const GVIDS_URL = 'https://appsgenaiserver-pa.clients6.google.com/v1/genai/generate?key=AIzaSyA-njTXslyyMKk1VOogRfVP59F6fNGeNW8';
const GVIDS_ORIGIN = 'https://docs.google.com';
const GVIDS_MAX_CHARS = 2500;
const TEMPLATE_PATH = path.join(__dirname, 'vids_request_template.json');

/** Gemini v4s narration voices offered by the Vids editor (verified live) */
const GVIDS_VOICES = [
    { id: 'Kore', name: 'Kore', gender: 'Female', desc: 'Firm' },
    { id: 'Puck', name: 'Puck', gender: 'Male', desc: 'Upbeat' },
    { id: 'Zephyr', name: 'Zephyr', gender: 'Female', desc: 'Bright' },
    { id: 'Charon', name: 'Charon', gender: 'Male', desc: 'Informative' },
    { id: 'Fenrir', name: 'Fenrir', gender: 'Male', desc: 'Excitable' },
    { id: 'Leda', name: 'Leda', gender: 'Female', desc: 'Youthful' },
    { id: 'Orus', name: 'Orus', gender: 'Male', desc: 'Company' },
    { id: 'Aoede', name: 'Aoede', gender: 'Female', desc: 'Breezy' },
    { id: 'Callirrhoe', name: 'Callirrhoe', gender: 'Female', desc: 'Easy-going' },
    { id: 'Autonoe', name: 'Autonoe', gender: 'Female', desc: 'Bright' },
    { id: 'Enceladus', name: 'Enceladus', gender: 'Male', desc: 'Breathy' },
    { id: 'Iapetus', name: 'Iapetus', gender: 'Male', desc: 'Clear' },
    { id: 'Umbriel', name: 'Umbriel', gender: 'Male', desc: 'Easy-going' },
    { id: 'Algieba', name: 'Algieba', gender: 'Male', desc: 'Smooth' },
    { id: 'Despina', name: 'Despina', gender: 'Female', desc: 'Smooth' },
    { id: 'Erinome', name: 'Erinome', gender: 'Female', desc: 'Clear' },
    { id: 'Algenib', name: 'Algenib', gender: 'Male', desc: 'Gravelly' },
    { id: 'Rasalgethi', name: 'Rasalgethi', gender: 'Female', desc: 'Informative' },
    { id: 'Alnilam', name: 'Alnilam', gender: 'Female', desc: 'Firm' },
    { id: 'Achernar', name: 'Achernar', gender: 'Female', desc: 'Soft' },
    { id: 'Achird', name: 'Achird', gender: 'Male', desc: 'Friendly' },
    { id: 'Zubenelgenubi', name: 'Zubenelgenubi', gender: 'Male', desc: 'Casual' },
    { id: 'Vindemiatrix', name: 'Vindemiatrix', gender: 'Female', desc: 'Gentle' },
    { id: 'Sadachbia', name: 'Sadachbia', gender: 'Male', desc: 'Lively' },
    { id: 'Sadaltager', name: 'Sadaltager', gender: 'Male', desc: 'Knowledgeable' },
    { id: 'Sulafat', name: 'Sulafat', gender: 'Female', desc: 'Warm' },
    { id: 'Schedar', name: 'Schedar', gender: 'Male', desc: 'Even' },
    { id: 'Gacrux', name: 'Gacrux', gender: 'Female', desc: 'Mature' },
    { id: 'Pulcherrima', name: 'Pulcherrima', gender: 'Female', desc: 'Forward' },
    { id: 'Laomedeia', name: 'Laomedeia', gender: 'Female', desc: 'Upbeat' }
];

const GVIDS_LANGS = ['en', 'es', 'fr', 'de', 'pt', 'it', 'hi', 'ur', 'ar', 'nl', 'tr', 'ru', 'ja', 'ko', 'zh'];

let templateCache = null;

// BUG-025: the hidden runner is shared by concurrent VoiceEngine workers.
// Ref-count every operation that acquires it so it closes only after the last
// in-flight worker finishes (success or failure) — never under a live worker.
let activeRunnerUses = 0;

// BUG-027: a generation job holds one runner via beginSession()/endSession() so
// consecutive voiceover calls no longer close and respawn the hidden Chrome on
// a new CDP port. Callers without a job hold (preview, catalog probes) get a
// short idle grace instead of a close between two consecutive calls.
let sessionHolds = 0;
let closeTimer = null;
// BUG-030: endSession() during a live lease arms a terminal close so the
// runner shuts down the instant that last lease releases, not after the grace.
let terminalClose = false;
const IDLE_GRACE_MS = (() => {
    const n = Number(process.env.VIDPULSE_RUNNER_IDLE_MS);
    return Number.isFinite(n) && n > 0 ? n : 20000;
})();

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

function cancelIdleClose() {
    if (closeTimer) {
        clearTimeout(closeTimer);
        closeTimer = null;
    }
}

function closeIfIdle() {
    if (activeRunnerUses > 0 || sessionHolds > 0) return;
    cancelIdleClose();
    try { GvidsAccountManager.closeRunner(); } catch (_) {}
}

function scheduleIdleClose() {
    cancelIdleClose();
    closeTimer = setTimeout(() => {
        closeTimer = null;
        closeIfIdle();
    }, IDLE_GRACE_MS);
    if (closeTimer && typeof closeTimer.unref === 'function') closeTimer.unref();
}

/** Job-level hold: keep the shared runner open for a whole batch of calls. */
function beginSession() {
    sessionHolds++;
    terminalClose = false;
    cancelIdleClose();
}

/** Release one job hold; the last one closes the runner once all leases drain. */
function endSession() {
    sessionHolds = Math.max(0, sessionHolds - 1);
    if (sessionHolds === 0) {
        // A lease is still live: defer the close to its release instead of
        // closing under it or waiting out the full idle grace afterwards.
        if (activeRunnerUses > 0) terminalClose = true;
        else closeIfIdle();
    }
}

/** Hold a runner lease for the duration of task; the idle grace handles closing. */
async function withRunner(task) {
    activeRunnerUses++;
    cancelIdleClose();
    try {
        return await task();
    } finally {
        activeRunnerUses--;
        if (terminalClose && activeRunnerUses === 0 && sessionHolds === 0) {
            terminalClose = false;
            closeIfIdle();
        } else {
            scheduleIdleClose();
        }
    }
}

function isAuthError(err) {
    const m = String((err && err.message) || err || '');
    return /\b401\b|\b403\b|cookie|session|signed.?in|login|expired|page-not-signed-in/i.test(m);
}

function errorResult(err) {
    if (err && err.code === 'no-account') return { ok: false, error: err.message, code: 'no-account' };
    if (err && err.code === 'cookie-expired') return { ok: false, error: err.message, code: 'cookie-expired' };
    if (err && err.code === 'session-lost') return { ok: false, error: err.message, code: 'session-lost' };
    if (err && err.code === 'profile-open-failed') return { ok: false, error: err.message, code: 'profile-open-failed' };
    if (err && isAuthError(err)) return { ok: false, error: String(err.message || err), code: 'cookie-expired' };
    return { ok: false, error: String((err && err.message) || err || 'Google Vids TTS failed') };
}

/**
 * AUTO-REFRESH wrapper: run fn; on auth failure run ensureSession (relaunch +
 * wait for session) and retry ONCE; map the result to the contract shape.
 */
async function withAutoRefresh(fn, mayRefresh = () => true) {
    try {
        return await fn();
    } catch (err) {
        if (err && err.code === 'no-account') return errorResult(err);
        if (err && err.code === 'profile-open-failed' && !isAuthError(err)) return errorResult(err);
        if (!isAuthError(err)) return errorResult(err);
        // Another worker still holds the shared runner: refreshing here would
        // navigate/kill its browser. Fail this scene cleanly; the next generation
        // starts a fresh runner after the last lease closes it.
        if (!mayRefresh()) return errorResult(err);
        // BUG-036: withRunner() re-armed the idle-close timer when its lease
        // released on the auth error. For callers without a job hold a slow
        // ensureSession() (90-150s) would let that timer close the runner
        // underneath the refresh. Pause the timer across refresh+retry: the
        // retry's withRunner() cancels it again on entry, and the finally
        // restores a normal idle close when refresh/retry fails.
        cancelIdleClose();
        try {
            try {
                const refresh = await GvidsAccountManager.ensureSession();
                if (!refresh || !refresh.ok) {
                    return { ok: false, error: refresh && refresh.error ? refresh.error : String(err.message || err), code: refresh && refresh.code ? refresh.code : 'cookie-expired' };
                }
            } catch (refreshErr) {
                return errorResult(refreshErr);
            }
            try {
                return await fn();
            } catch (retryErr) {
                return errorResult(retryErr);
            }
        } finally {
            scheduleIdleClose();
        }
    }
}

/** Load the captured protobuf request template (cached in memory) */
function loadTemplate() {
    if (templateCache) return templateCache;
    if (!fs.existsSync(TEMPLATE_PATH)) {
        const err = new Error('Google Vids request template missing: vids_request_template.json');
        err.code = 'profile-open-failed';
        throw err;
    }
    templateCache = JSON.parse(fs.readFileSync(TEMPLATE_PATH, 'utf8'));
    return templateCache;
}

/**
 * Deep-clone the template and mutate the three TTS slots.
 * A usable template must have every slot present (body[2][13], body[3][2],
 * body[4][25]) or a request from a different Vids feature would crash here.
 */
function buildBody(text, voiceName, language) {
    const template = loadTemplate();
    const body = JSON.parse(JSON.stringify(template));
    const okShape = Array.isArray(body) && body.length >= 5
        && Array.isArray(body[2]) && body[2].length >= 14
        && Array.isArray(body[3]) && body[3].length >= 3
        && Array.isArray(body[4]) && body[4].length >= 26;
    if (!okShape) throw new Error('Google Vids request template is not a usable TTS template (mutation slots missing)');
    body[3][2] = String(text);
    body[4][25] = [String(voiceName)];
    body[2][13] = String(language || 'en').slice(0, 2).toLowerCase();
    return body;
}

/**
 * In-page generate: mint the SAPISIDHASH trio with SubtleCrypto SHA-1 from the
 * page's own cookies, POST from the docs origin, download the audio IN-PAGE
 * and return it as base64 — one round trip, no cross-context cookies.
 */
async function inPageGenerate(tab, body) {
    const expr = `
(async () => {
  try {
    const c = Object.fromEntries(document.cookie.split('; ').map(p => p.split('=')));
    const sap = c['SAPISID'];
    if (!sap) return { ok: false, error: 'page-not-signed-in' };
    const now = Math.floor(Date.now() / 1000);
    const enc = new TextEncoder();
    async function sha1hex(s) {
      const buf = await crypto.subtle.digest('SHA-1', enc.encode(s));
      return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
    }
    const o = 'https://docs.google.com';
    const p1 = c['__Secure-1PAPISID'] || sap, p3 = c['__Secure-3PAPISID'] || sap;
    const auth = 'SAPISIDHASH ' + now + '_' + (await sha1hex(now + ' ' + sap + ' ' + o)) + ' '
               + 'SAPISID1PHASH ' + now + '_' + (await sha1hex(now + ' ' + p1 + ' ' + o)) + ' '
               + 'SAPISID3PHASH ' + now + '_' + (await sha1hex(now + ' ' + p3 + ' ' + o));
    const payload = ${JSON.stringify(body)};
    const r = await fetch(${JSON.stringify(GVIDS_URL)}, {
      method: 'POST', credentials: 'include',
      headers: { 'authorization': auth,
                 'content-type': 'application/json+protobuf',
                 'x-goog-authuser': '0' },
      body: JSON.stringify(payload)
    });
    const text = await r.text();
    if (!r.ok) return { ok: false, status: r.status, body: text.slice(0, 300) };
    let ent;
    try { ent = JSON.parse(text)[0][0][0][0][7][0]; }
    catch (e) { return { ok: false, status: r.status, error: 'unexpected payload: ' + text.slice(0, 120) }; }
    const a = await fetch(ent[2], { credentials: 'include' });
    if (!a.ok) return { ok: false, status: a.status, error: 'audio download HTTP ' + a.status };
    const bytes = new Uint8Array(await a.arrayBuffer());
    let binary = '';
    for (let i = 0; i < bytes.length; i += 0x8000)
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return { ok: true, status: 200, b64: btoa(binary), mime: ent[1] };
  } catch (e) { return { ok: false, error: String((e && e.message) || e) }; }
})()`;
    const res = await tab.evaluate(expr);
    if (!res || typeof res !== 'object') throw new Error('Google Vids page fetch returned nothing');
    if (res.error === 'page-not-signed-in') {
        const err = new Error('Google Vids page is not signed in (no SAPISID cookie)');
        err.status = 401;
        throw err;
    }
    if (res.error) throw new Error('Google Vids page fetch failed: ' + res.error);
    if (!res.ok) {
        const err = new Error(`Google Vids API HTTP ${res.status}: ${String(res.body || '').slice(0, 160)}`);
        err.status = res.status;
        throw err;
    }
    const audio = Buffer.from(String(res.b64 || ''), 'base64');
    if (res.mime && !/audio|octet-stream/i.test(String(res.mime))) {
        throw new Error('Google Vids returned a non-audio response: ' + res.mime);
    }
    return audio;
}

/** Sentence-aware splitting for long scripts (sentence ends kept whole) */
function splitSegments(text, limit) {
    text = String(text || '').trim();
    if (!text) return [];
    if (text.length <= limit) return [text];
    const parts = [];
    let cur = '';
    for (const s of text.split(/(?<=[.!?])\s+/)) {
        let seg = s;
        while (seg.length > limit) {
            parts.push(seg.slice(0, limit));
            seg = seg.slice(limit);
        }
        if (cur.length + seg.length + 1 > limit && cur) {
            parts.push(cur);
            cur = seg;
        } else {
            cur = (cur ? cur + ' ' : '') + seg;
        }
    }
    if (cur) parts.push(cur);
    return parts.filter(p => p && p.length);
}

/** Concatenate multiple audio buffers with ffmpeg, plain concat fallback */
function concatAudio(buffers, outputPath) {
    if (buffers.length === 1) return buffers[0];
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vidpulse-gvids-'));
    try {
        const parts = [];
        buffers.forEach((buf, i) => {
            const p = path.join(tmpDir, `seg_${String(i).padStart(3, '0')}.mp3`);
            fs.writeFileSync(p, buf);
            parts.push(p);
        });
        let ffmpegPath = null;
        try { ffmpegPath = require('../utils/binaries').ffmpegPath; } catch (_) {}
        if (ffmpegPath) {
            const listFile = path.join(tmpDir, 'concat.txt');
            fs.writeFileSync(listFile, parts.map(p => `file '${p.replace(/\\/g, '/').replace(/'/g, "'\\''")}'`).join('\n'), 'utf8');
            try {
                execFileSync(ffmpegPath, ['-y', '-v', 'error', '-f', 'concat', '-safe', '0', '-i', listFile, '-c:a', 'libmp3lame', '-q:a', '2', outputPath],
                    { windowsHide: true, timeout: 120000 });
                return fs.readFileSync(outputPath);
            } catch (_) {}
        }
        return Buffer.concat(buffers);
    } finally {
        try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (_) {}
    }
}

class GvidsTtsEngine {
    /** BUG-027: hold/release the shared runner for a whole generation job. */
    static beginSession() { beginSession(); }
    static endSession() { endSession(); }

    /**
     * Contract shape: { ok, voices: [{ voice_id: 'gvids-...', name, gender,
     * locale, provider: 'gvids' }] } — the static 30-voice Gemini catalog.
     */
    static async listVoices() {
        const voices = GVIDS_VOICES.map(v => ({
            voice_id: 'gvids-' + v.id,
            name: v.name,
            gender: v.gender.toLowerCase(),
            locale: 'multi',
            language: 'Multilingual',
            country: '',
            provider: 'gvids',
            provider_name: 'Google Vids',
            desc: v.desc
        }));
        return { ok: true, voices };
    }

    /** One chunk -> audio Buffer (SAPISIDHASH in-page, audio base64 in-page) */
    static async synthChunk(tab, text, voiceName, language) {
        const body = buildBody(String(text || '').slice(0, GVIDS_MAX_CHARS), voiceName, language);
        return inPageGenerate(tab, body);
    }

    /**
     * Contract shape: { voiceId, text, outputPath, language? } -> { ok, path }
     */
    static async synthesize({ voiceId, text, outputPath, language = 'en' }) {
        const voiceName = String(voiceId || '').replace(/^gvids-/, '');
        const script = String(text || '').trim();
        if (!voiceName) return { ok: false, error: 'No Google Vids voice selected' };
        if (!script) return { ok: false, error: 'Empty narration text' };
        if (!outputPath) return { ok: false, error: 'No output path given' };
        let lang = String(language || 'en').slice(0, 2).toLowerCase();
        // Google Vids accepts a fixed set of codes; for anything else (th/fa/bn/he/id/vi...)
        // keep the selected voice and synthesize in English instead of failing over to Edge.
        if (!GVIDS_LANGS.includes(lang)) lang = 'en';
        const chunks = splitSegments(script, GVIDS_MAX_CHARS);
        if (!chunks.length) return { ok: false, error: 'Empty narration text' };

        return withAutoRefresh(() => withRunner(async () => {
            const runner = await GvidsAccountManager.getRunner();
            const buffers = [];
            for (const chunk of chunks) {
                buffers.push(await GvidsTtsEngine.synthChunk(runner.tab, chunk, voiceName, lang));
                await sleep(200);
            }
            const audio = concatAudio(buffers, outputPath);
            fs.mkdirSync(path.dirname(outputPath), { recursive: true });
            fs.writeFileSync(outputPath, audio);
            if (fs.existsSync(outputPath) && fs.statSync(outputPath).size > 1000) {
                return { ok: true, path: outputPath };
            }
            throw new Error('Google Vids TTS produced no usable audio');
        }), () => activeRunnerUses === 0);
    }

    /**
     * Contract shape: { voiceId } -> { ok, path } (temp file, cached).
     */
    static async preview({ voiceId }) {
        const voiceName = String(voiceId || '').replace(/^gvids-/, '');
        const voice = GVIDS_VOICES.find(v => v.id === voiceName);
        if (!voice) return { ok: false, error: `Unknown Google Vids voice "${voiceName}"` };
        const cachePath = path.join(os.tmpdir(), `vidpulse-gvids-preview-${voiceName.toLowerCase()}.mp3`);
        try {
            if (fs.existsSync(cachePath) && fs.statSync(cachePath).size > 1000) {
                return { ok: true, path: cachePath };
            }
        } catch (_) {}
        const text = `Hello! This is the ${voice.name} voice, sounding ${voice.desc.toLowerCase()}. A short preview.`;
        const res = await GvidsTtsEngine.synthesize({ voiceId: 'gvids-' + voice.id, text, outputPath: cachePath, language: 'en' });
        return res.ok ? { ok: true, path: cachePath } : res;
    }
}

module.exports = GvidsTtsEngine;
