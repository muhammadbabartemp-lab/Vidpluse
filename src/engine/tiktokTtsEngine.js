/**
 * VidPulse AI Desktop - TikTok Symphony TTS Engine (ads.tiktok.com Creative Studio)
 * Voice list: POST /creative_bff_i18n/api/ai-editor/assets/list (assetType 13)
 * TTS:        POST /creative_bff_i18n/api/ai-editor/script/voiceover
 * Every request runs as an in-page fetch inside the account's own profile
 * browser (real TLS + cookies), driven over the DevTools protocol. 401/403
 * triggers one automatic ensureSession() refresh + retry.
 * Ported from the verified a-b-v4 tts_tiktok.py implementation.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const TiktokAccountManager = require('./tiktokAccountManager');

const BASE = 'https://ads.tiktok.com';
const AI_EDITOR = BASE + '/creative_bff_i18n/api/ai-editor';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/152.0.0.0 Safari/537.36';
const VOICE_TAG = 'biz/recommend';
const TIKTOK_MAX_CHARS = 220;
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;

const NATION_LANGUAGE = {
    english: ['English', 'en'], arabic: ['Arabic', 'ar'],
    chinese: ['Chinese', 'zh'], dutch: ['Dutch', 'nl'],
    filipino: ['Filipino', 'fil'], french: ['French', 'fr'],
    german: ['German', 'de'], indonesian: ['Indonesian', 'id'],
    italian: ['Italian', 'it'], japanese: ['Japanese', 'ja'],
    korean: ['Korean', 'ko'], malay: ['Malay', 'ms'],
    polish: ['Polish', 'pl'], portuguese: ['Portuguese', 'pt'],
    romanian: ['Romanian', 'ro'], russian: ['Russian', 'ru'],
    spanish: ['Spanish', 'es'], swedish: ['Swedish', 'sv'],
    thai: ['Thai', 'th'], turkish: ['Turkish', 'tr'],
    vietnamese: ['Vietnamese', 'vi']
};
const PROVIDER_LABEL = {
    elevenlabs: 'ElevenLabs', samistreaming: 'SAMI Streaming',
    sami: 'SAMI', bytevoice: 'ByteVoice'
};

const SEED_PATH = path.join(__dirname, 'seedTiktokVoices.json');

let memoryCache = null; // { ts, voices }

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

function titleCase(t) {
    return String(t || '').replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
}

function normalizeVoice(v) {
    if (!v) v = {};
    const tags = v.tags || [];
    const tag = (prefix) => {
        for (const t of tags) {
            if (String(t).startsWith(prefix)) return String(t).split('/', 2)[1] || '';
        }
        return '';
    };
    const nation = tag('nation/') || String(v.nation || '').toLowerCase();
    const lang = NATION_LANGUAGE[nation] || null;
    // Live shape: gender/provider/accent come from tags. Seed shape: plain fields.
    const tagGender = tag('gender/');
    const seedGender = String(v.gender || '').toLowerCase();
    const gender = tagGender || ((seedGender === 'male' || seedGender === 'female') ? seedGender : '');
    const providerKey = tag('provider/');
    const id = String(v.assetId || v.id || '');
    return {
        voice_id: 'tiktok-' + id,
        name: String(v.name || ''),
        gender: gender === 'male' ? 'male' : (gender === 'female' ? 'female' : ''),
        locale: lang ? lang[1] : String(v.language_code || ''),
        language: lang ? lang[0] : (String(v.language || '') || titleCase(nation) || 'Unknown'),
        country: titleCase(tag('accent/') || v.country || '') || 'Standard',
        provider: 'tiktok',
        provider_name: PROVIDER_LABEL[providerKey] || String(v.provider || '') || titleCase(providerKey) || 'TikTok Symphony',
        sample_url: String(v.previewVideoUrl || v.preview_url || '')
    };
}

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
    try { TiktokAccountManager.closeRunner(); } catch (_) {}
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
    return /\b401\b|\b403\b|cookie|session|signed.?in|login|expired/i.test(m);
}

function errorResult(err) {
    if (err && err.code === 'no-account') return { ok: false, error: err.message, code: 'no-account' };
    if (err && err.code === 'cookie-expired') return { ok: false, error: err.message, code: 'cookie-expired' };
    if (err && err.code === 'session-lost') return { ok: false, error: err.message, code: 'session-lost' };
    if (err && err.code === 'profile-open-failed') return { ok: false, error: err.message, code: 'profile-open-failed' };
    if (err && isAuthError(err)) return { ok: false, error: String(err.message || err), code: 'cookie-expired' };
    return { ok: false, error: String((err && err.message) || err || 'TikTok TTS failed') };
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
                const refresh = await TiktokAccountManager.ensureSession();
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

/** In-page POST through the account's profile browser tab */
async function pagePostJson(tab, url, body, csrf) {
    const expr = `
(async () => {
  try {
    const jar = {};
    document.cookie.split('; ').forEach(p => { const i = p.indexOf('='); if (i > 0) jar[p.slice(0, i)] = p.slice(i + 1); });
    const csrf = ${JSON.stringify(csrf || '')} || jar['ac_csrftoken'] || jar['csrftoken'] || '';
    const r = await fetch(${JSON.stringify(url)}, {
      method: 'POST', credentials: 'include',
      headers: {
        'content-type': 'application/json',
        'x-csrftoken': csrf,
        'x-creative-source': 'CreativeStudio/MiniApp/Edit',
        'App-Name': '@creative-ai/mini-editor',
        'accept': 'application/json, text/plain, */*'
      },
      body: JSON.stringify(${JSON.stringify(body)})
    });
    const text = await r.text();
    if (!r.ok) return { ok: false, status: r.status, body: text.slice(0, 400) };
    return { ok: true, status: 200, body: text };
  } catch (e) { return { ok: false, status: 0, error: String((e && e.message) || e) };
  }
})()`;
    const res = await tab.evaluate(expr);
    if (!res || typeof res !== 'object') throw new Error('TikTok studio page fetch returned nothing');
    if (res.error) throw new Error('TikTok page fetch failed: ' + res.error);
    if (!res.ok) {
        const err = new Error(`TikTok API HTTP ${res.status}: ${String(res.body || '').slice(0, 160)}`);
        err.status = res.status;
        throw err;
    }
    let data;
    try { data = JSON.parse(res.body); } catch (_) { throw new Error('TikTok API returned invalid JSON'); }
    const base = (data && data.BaseResp) || {};
    if (base.StatusCode !== undefined && base.StatusCode !== null && Number(base.StatusCode) !== 0) {
        const err = new Error(`TikTok API error ${base.StatusCode}: ${String(base.StatusMessage || '').slice(0, 160)}`);
        err.status = Number(base.StatusCode) === 401 ? 401 : undefined;
        throw err;
    }
    return data;
}

/** Sentence-aware splitting at the 220-char Symphony cap */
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

function readSeedVoices() {
    try {
        const data = JSON.parse(fs.readFileSync(SEED_PATH, 'utf8'));
        const raw = Array.isArray(data) ? data : (data.voices || []);
        return raw.filter(v => v && v.id).map(normalizeVoice);
    } catch (_) {
        return [];
    }
}

function readDiskCache() {
    try {
        const p = TiktokAccountManager.getVoicesCachePath();
        if (fs.existsSync(p)) {
            const blob = JSON.parse(fs.readFileSync(p, 'utf8'));
            if (blob && Array.isArray(blob.voices) && blob.voices.length) return blob;
        }
    } catch (_) {}
    return null;
}

function writeDiskCache(voices) {
    try {
        const p = TiktokAccountManager.getVoicesCachePath();
        fs.mkdirSync(path.dirname(p), { recursive: true });
        fs.writeFileSync(p, JSON.stringify({ ts: Date.now(), voices }), 'utf8');
    } catch (_) {}
}

/**
 * Seed fallback for listVoices: withAutoRefresh RETURNS error results instead
 * of throwing, so both the !res.ok path and the catch path need the same
 * fallback. Returns the seed catalog when available, else the error object.
 */
function seedResultOr(errObj) {
    const seed = readSeedVoices();
    if (seed.length) {
        if (!memoryCache) memoryCache = { ts: Date.now() - CACHE_TTL_MS + 60000, voices: seed };
        return { ok: true, voices: seed };
    }
    return errObj;
}

/** Live catalog: paginated assets/list with the real TTS voice library tag */
async function fetchVoicesLive(tab, csrf) {
    const out = [];
    const pageSize = 100;
    const maxPages = 40;
    for (let page = 1; page <= maxPages; page++) {
        const body = {
            assetType: 13, assetName: '', keyword: '', status: 1,
            tags: [VOICE_TAG],
            pageInfo: { page, pageSize }
        };
        const data = await pagePostJson(tab, AI_EDITOR + '/assets/list', body, csrf);
        const det = (((data || {}).data || {}).assetDetails) || [];
        out.push(...det);
        const totalPage = ((((data || {}).data || {}).pageInfo) || {}).totalPage;
        if (!det.length || (totalPage && page >= Number(totalPage))) break;
        await sleep(300);
    }
    return out.map(normalizeVoice).filter(v => v.voice_id !== 'tiktok-');
}

class TiktokTtsEngine {
    /** BUG-027: hold/release the shared runner for a whole generation job. */
    static beginSession() { beginSession(); }
    static endSession() { endSession(); }

    /**
     * Contract shape: { ok, voices: [{ voice_id: 'tiktok-...', name, gender,
     * locale, country, provider: 'tiktok', provider_name, sample_url? }] }
     * Order: memory cache -> 24h disk cache -> live fetch -> seed fallback.
     */
    static async listVoices() {
        const now = Date.now();
        if (memoryCache && now - memoryCache.ts < CACHE_TTL_MS) {
            return { ok: true, voices: memoryCache.voices };
        }
        const disk = readDiskCache();
        if (disk && now - Number(disk.ts || 0) < CACHE_TTL_MS) {
            memoryCache = { ts: Number(disk.ts), voices: disk.voices };
            return { ok: true, voices: disk.voices };
        }
        // Live catalog through the account's studio page; fall back to seed.
        // withAutoRefresh returns { ok:false, ... } instead of throwing, so
        // both the error-result path and the catch path use the seed fallback.
        try {
            const res = await withAutoRefresh(() => withRunner(async () => {
                const runner = await TiktokAccountManager.getRunner();
                const csrf = await TiktokAccountManager.csrfToken(runner.port);
                const voices = await fetchVoicesLive(runner.tab, csrf);
                if (!voices.length) throw new Error('TikTok voice list came back empty');
                memoryCache = { ts: Date.now(), voices };
                writeDiskCache(voices);
                return { ok: true, voices };
            }), () => activeRunnerUses === 0);
            if (!res || !res.ok) return seedResultOr(res);
            return res;
        } catch (err) {
            return seedResultOr(errorResult(err));
        }
    }

    /** Download the audio URL outside the page (referer + UA suffice) */
    static async downloadAudio(url) {
        const res = await fetch(url, { headers: { referer: BASE + '/', 'user-agent': UA } });
        if (!res.ok) throw new Error(`TikTok audio download failed: HTTP ${res.status}`);
        const buf = Buffer.from(await res.arrayBuffer());
        if (!buf.length) throw new Error('TikTok audio download was empty');
        return buf;
    }

    /** One chunk -> mp3 bytes */
    static async synthChunk(tab, csrf, text, voiceId, speed) {
        const body = {
            script: String(text || '').slice(0, 500),
            voiceId: String(voiceId),
            videoId: '',
            advancedSetting: { Speed: String(speed || '1.0') }
        };
        const data = await pagePostJson(tab, AI_EDITOR + '/script/voiceover', body, csrf);
        const url = ((((data || {}).data || {}).MergeTts) || {}).tts_url;
        if (!url) throw new Error('TikTok tts returned no audio url: ' + JSON.stringify(data).slice(0, 160));
        return TiktokTtsEngine.downloadAudio(url);
    }

    /**
     * Contract shape: { voiceId, text, outputPath, speed? } -> { ok, path }
     * Chunks >220 chars are synthesized separately and concatenated.
     */
    static async synthesize({ voiceId, text, outputPath, speed = 1 }) {
        const id = String(voiceId || '').replace(/^tiktok-/, '');
        const script = String(text || '').trim();
        if (!id) return { ok: false, error: 'No TikTok voice selected' };
        if (!script) return { ok: false, error: 'Empty narration text' };
        if (!outputPath) return { ok: false, error: 'No output path given' };
        const speedStr = String(Number(speed) || 1);
        const chunks = splitSegments(script, TIKTOK_MAX_CHARS);
        if (!chunks.length) return { ok: false, error: 'Empty narration text' };

        return withAutoRefresh(() => withRunner(async () => {
            const runner = await TiktokAccountManager.getRunner();
            const csrf = await TiktokAccountManager.csrfToken(runner.port);
            const buffers = [];
            for (const chunk of chunks) {
                buffers.push(await TiktokTtsEngine.synthChunk(runner.tab, csrf, chunk, id, speedStr));
                await sleep(250);
            }
            const audio = buffers.length === 1 ? buffers[0] : Buffer.concat(buffers);
            fs.mkdirSync(path.dirname(outputPath), { recursive: true });
            fs.writeFileSync(outputPath, audio);
            if (fs.existsSync(outputPath) && fs.statSync(outputPath).size > 1000) {
                return { ok: true, path: outputPath };
            }
            throw new Error('TikTok TTS produced no usable audio');
        }), () => activeRunnerUses === 0);
    }

    /**
     * Contract shape: { voiceId } -> { ok, path } (temp file).
     * Prefers the catalog's free CDN sample, falls back to a short synthesis.
     */
    static async preview({ voiceId }) {
        const id = String(voiceId || '').replace(/^tiktok-/, '');
        if (!id) return { ok: false, error: 'No TikTok voice selected' };
        const cachePath = path.join(os.tmpdir(), `vidpulse-tiktok-preview-${crypto.createHash('md5').update(id).digest('hex')}.mp3`);
        try {
            if (fs.existsSync(cachePath) && fs.statSync(cachePath).size > 2000) {
                return { ok: true, path: cachePath };
            }
        } catch (_) {}

        // Find the voice's sample url in seed/cache/live catalogs (one lookup only)
        let sampleUrl = '';
        let foundVoice = null;
        try {
            const { ok, voices } = await TiktokTtsEngine.listVoices();
            if (ok) {
                foundVoice = voices.find(x => x.voice_id === 'tiktok-' + id) || null;
                if (foundVoice && foundVoice.sample_url) sampleUrl = foundVoice.sample_url;
            }
        } catch (_) {}
        if (sampleUrl.startsWith('http')) {
            try {
                const buf = await TiktokTtsEngine.downloadAudio(sampleUrl);
                if (buf.length > 2000) {
                    fs.writeFileSync(cachePath, buf);
                    return { ok: true, path: cachePath };
                }
            } catch (_) {}
        }

        // Fallback: synthesize a short line
        const name = (foundVoice && foundVoice.name) || 'TikTok';
        const text = `Hello, this is the ${name} voice. A short preview.`;
        const res = await TiktokTtsEngine.synthesize({ voiceId: 'tiktok-' + id, text, outputPath: cachePath, speed: 1 });
        return res.ok ? { ok: true, path: cachePath } : res;
    }
}

module.exports = TiktokTtsEngine;
