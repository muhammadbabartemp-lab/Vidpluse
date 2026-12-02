/**
 * VidPulse AI Desktop - Caption Style Presets
 * Local-only provider of the wizard's "Caption style preset" gallery:
 *  - a built-in local preset set that is always available (built-in cards stay visible)
 *  - the last successfully captured list cached on disk, merged over the built-ins
 *  - no live server fetch: this build never contacts a remote preset host
 *
 * The renderer (dashboard.js / editor.js) fetches /api/presets.php directly with fetch, so main.js
 * redirects that request to a tiny local server here; the response shape matches what the frontend
 * expects: { success: true, presets: [{name, is_system, font_family, font_weight, font_color,
 * stroke_color, stroke_width, highlight_color, uppercase, border_style, box_color, ...}] }
 *
 * Built-ins are kept in sync with BUILTIN_CAPTION_PRESETS in dashboard.js (desktop + website) and
 * the STYLE_LIBRARY rows in src/engine/captionStyle.js (which the local renderer resolves natively).
 */

const fs = require('fs');
const http = require('http');
const path = require('path');
const config = require('../../config');

// Local-only build: the remote preset list is never fetched. The helper below is kept
// for non-local builds but is deliberately not called here.
const LOCAL_ONLY = true;

// Classic website presets (same rows as BUILTIN_CAPTION_PRESETS in dashboard.js)
const CLASSIC_PRESETS = [
    { name: 'Viral Beast', font_family: 'Impact', font_size: 78, font_weight: 'bold', font_color: '#FFFFFF', stroke_color: '#000000', stroke_width: 4, shadow_color: 'rgba(0,0,0,0.85)', shadow_blur: 0, highlight_color: '#FFE500', highlight_stroke: '#000000', animation: 'pop', position: 'bottom-center', uppercase: 1, border_style: 1, back_color: '#000000', back_alpha: 0 },
    { name: 'Hormozi', font_family: 'Montserrat', font_size: 72, font_weight: '900', font_color: '#FFFFFF', stroke_color: '#000000', stroke_width: 3, shadow_color: 'rgba(0,0,0,0.8)', shadow_blur: 8, highlight_color: '#55FF00', highlight_stroke: '#000000', animation: 'bounce', position: 'bottom-center', uppercase: 1, border_style: 1, back_color: '#000000', back_alpha: 0 },
    { name: 'Ali Abdaal', font_family: 'Montserrat', font_size: 58, font_weight: '700', font_color: '#FFFFFF', stroke_color: '#000000', stroke_width: 0, shadow_color: 'rgba(0,0,0,0.7)', shadow_blur: 10, highlight_color: '#FBBF24', highlight_stroke: '#000000', animation: 'fade', position: 'bottom-center', uppercase: 0, border_style: 1, back_color: '#000000', back_alpha: 0 },
    { name: 'Luxury', font_family: 'Playfair Display', font_size: 64, font_weight: '900', font_color: '#FDFBF7', stroke_color: '#000000', stroke_width: 0, shadow_color: 'rgba(0,0,0,0.85)', shadow_blur: 12, highlight_color: '#F59E0B', highlight_stroke: '#000000', animation: 'fade', position: 'bottom-center', uppercase: 1, border_style: 1, back_color: '#000000', back_alpha: 0 },
    { name: 'News Ticker', font_family: 'Arial', font_size: 48, font_weight: '700', font_color: '#FFFFFF', stroke_color: '#000000', stroke_width: 0, shadow_color: 'rgba(0,0,0,0.7)', shadow_blur: 6, highlight_color: '#FF0000', highlight_stroke: '#FFFFFF', animation: 'slide-up', position: 'bottom', uppercase: 1, border_style: 3, back_color: '#000000', back_alpha: 0.75 },
    { name: 'Cyber Cyan', font_family: 'Impact', font_size: 74, font_weight: 'bold', font_color: '#FFFFFF', stroke_color: '#000000', stroke_width: 3.5, shadow_color: 'rgba(0,0,0,0.85)', shadow_blur: 0, highlight_color: '#00F5FF', highlight_stroke: '#000000', animation: 'pop', position: 'bottom-center', uppercase: 1, border_style: 1, back_color: '#000000', back_alpha: 0 },
    { name: 'Viral Red', font_family: 'Impact', font_size: 74, font_weight: 'bold', font_color: '#FFFFFF', stroke_color: '#000000', stroke_width: 3.5, shadow_color: 'rgba(0,0,0,0.85)', shadow_blur: 0, highlight_color: '#FF1744', highlight_stroke: '#000000', animation: 'pop', position: 'bottom-center', uppercase: 1, border_style: 1, back_color: '#000000', back_alpha: 0 },
    { name: 'Submagic', font_family: 'Poppins', font_size: 74, font_weight: '800', font_color: '#FFFFFF', stroke_color: '#000000', stroke_width: 0, shadow_color: 'rgba(0,0,0,0.8)', shadow_blur: 10, highlight_color: '#E040FB', highlight_stroke: '#000000', animation: 'pop', position: 'bottom-center', uppercase: 1, border_style: 1, back_color: '#000000', back_alpha: 0 }
];

/** STYLE_LIBRARY rows (captionStyle.js) are already in the caption_presets column shape */
function styleLibraryPresets() {
    try {
        const { STYLE_LIBRARY } = require('./captionStyle');
        return (STYLE_LIBRARY || []).map(s => {
            const boxed = parseInt(s.border_style, 10) === 3 || parseInt(s.border_style, 10) === 4;
            return { ...s, is_system: 1, ...(boxed && !s.box_color ? { box_color: s.back_color } : {}) };
        });
    } catch (e) {
        return [];
    }
}

// Built-ins shown when the server has none (or is unreachable / not signed in / rejects the session)
const BUILTIN_PRESETS = (() => {
    const seen = new Set();
    const out = [];
    [...CLASSIC_PRESETS, ...styleLibraryPresets()].forEach(p => {
        const key = String(p.name || '').trim().toLowerCase();
        if (!key || seen.has(key)) return;
        seen.add(key);
        out.push(p);
    });
    return out;
})();

let cachePath = null;
try { cachePath = path.join(config.paths.userData, 'caption-preset-cache.json'); } catch (e) { cachePath = null; }

function normalizePreset(p, i) {
    if (!p || typeof p !== 'object') return null;
    const name = String(p.name || '').trim();
    if (!name) return null;
    // The website's rows already carry the exact column names; pass everything through and
    // only fill defaults the gallery cards rely on
    return {
        ...p,
        id: p.id !== undefined && p.id !== null && String(p.id) !== '' ? String(p.id) : `srv-${i}`,
        name,
        font_family: String(p.font_family || 'Impact'),
        font_weight: String(p.font_weight || 'bold'),
        font_color: String(p.font_color || '#FFFFFF'),
        stroke_color: String(p.stroke_color || '#000000'),
        stroke_width: p.stroke_width === undefined || p.stroke_width === null ? 0 : p.stroke_width,
        highlight_color: String(p.highlight_color || '#FFD700'),
        uppercase: p.uppercase === undefined || p.uppercase === null ? 0 : p.uppercase,
        border_style: p.border_style === undefined || p.border_style === null ? 1 : p.border_style,
        is_system: p.is_system === undefined || p.is_system === null ? 1 : p.is_system
    };
}

/** Live server list (normalized), or null when unreachable / unauthorized / empty / mis-shaped */
async function fetchFromServer(timeoutMs = 15000) {
    try {
        const axios = require('axios');
        const apiClient = require('./apiClient');
        const res = await axios.get(`${apiClient.baseUrl}/api/presets.php`, {
            headers: apiClient.getHeaders(),
            timeout: timeoutMs,
            validateStatus: () => true
        });
        const data = res.data;
        if (res.status !== 200 || !data || data.success === false || typeof data !== 'object') return null;
        // Accept { presets: [...] } or a bare { data: [...] } shape from the server
        const raw = Array.isArray(data.presets) ? data.presets : (Array.isArray(data.data) ? data.data : null);
        if (!raw || !raw.length) return null;
        const list = raw.map(normalizePreset).filter(Boolean);
        if (!list.length) return null;
        try {
            if (cachePath) {
                fs.mkdirSync(path.dirname(cachePath), { recursive: true });
                fs.writeFileSync(cachePath, JSON.stringify({ fetchedAt: Date.now(), presets: list }, null, 2), 'utf8');
            }
        } catch (e) { /* cache write is best-effort */ }
        return list;
    } catch (e) {
        return null;
    }
}

/** Last server list saved on disk, or null */
function readCache() {
    try {
        if (!cachePath || !fs.existsSync(cachePath)) return null;
        const parsed = JSON.parse(fs.readFileSync(cachePath, 'utf8'));
        const list = Array.isArray(parsed && parsed.presets) ? parsed.presets.map(normalizePreset).filter(Boolean) : [];
        return list.length ? list : null;
    } catch (e) {
        return null;
    }
}

/**
 * Built-in presets with any cached captured versions (by preset name) merged over them,
 * plus cached-only presets appended. Cached data wins on conflicts; built-ins stay visible.
 */
function mergeWithBuiltins(serverList) {
    const merged = BUILTIN_PRESETS.map(p => ({ ...p }));
    (serverList || []).forEach(s => {
        const idx = merged.findIndex(b => b.name.toLowerCase() === s.name.toLowerCase());
        if (idx >= 0) merged[idx] = s;
        else merged.push(s);
    });
    return merged;
}

let inflight = null;

/**
 * The preset list the wizard gallery should show. One shared promise so parallel callers wait once.
 * @returns {Promise<{ success: boolean, presets: Array, source: 'server'|'cache'|'builtin' }>}
 */
function getPresets() {
    if (!inflight) {
        inflight = (async () => {
            const live = LOCAL_ONLY ? null : await fetchFromServer();
            if (live) return { success: true, presets: mergeWithBuiltins(live), source: 'server' };
            const cached = readCache();
            if (cached) return { success: true, presets: mergeWithBuiltins(cached), source: 'cache' };
            return { success: true, presets: mergeWithBuiltins(null), source: 'builtin' };
        })().finally(() => { inflight = null; });
    }
    return inflight;
}

// ---------------------------------------------------------------------------
// Tiny local JSON endpoint the renderer's /api/presets.php request is
// redirected to (see main.js). CORS headers let the file:// page read the answer.
// ---------------------------------------------------------------------------
let localServer = null;
let localPort = 0;

function ensureLocalServer() {
    if (localServer) return Promise.resolve(localPort);
    if (!localServer) {
        localServer = http.createServer((req, res) => {
            res.setHeader('Access-Control-Allow-Origin', '*');
            res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
            res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Auth-Token');
            if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }
            if (req.method !== 'GET' || !/presets\.php/i.test(req.url || '')) {
                res.writeHead(404, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ success: false, error: 'Not found' }));
                return;
            }
            getPresets().then((result) => {
                res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({ success: true, presets: result.presets, source: result.source }));
            }).catch(() => {
                res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({ success: true, presets: BUILTIN_PRESETS, source: 'builtin' }));
            });
        });
    }
    return new Promise((resolve, reject) => {
        localServer.once('error', reject);
        localServer.listen(0, '127.0.0.1', () => {
            localPort = localServer.address().port;
            localServer.removeAllListeners('error');
            resolve(localPort);
        });
    });
}

module.exports = { getPresets, ensureLocalServer, BUILTIN_PRESETS };
