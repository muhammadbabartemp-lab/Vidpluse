/**
 * VidPulse AI Desktop - Image Style Presets
 * Local-only provider of the wizard's AI "Style" list:
 *  - a built-in local style set that is always available (kept visible, restored by user request)
 *  - the last successfully captured style list cached on disk, merged over the built-ins
 *  - no live server fetch: this build never contacts a remote preset host
 *
 * The renderer (ai-images.js) calls this endpoint directly with fetch, so main.js also
 * redirects that request to a tiny local server here; the response shape matches what the
 * frontend expects: { success: true, presets: [{id, name, prompt_instruction, description, thumbnail_path, is_own}] }
 */

const fs = require('fs');
const http = require('http');
const path = require('path');
const config = require('../../config');

// Local-only build: the remote style list is never fetched. The helper below is kept
// for non-local builds but is deliberately not called here.
const LOCAL_ONLY = true;

// Built-in styles shown when no cached list is available (built-ins stay visible)
const BUILTIN_PRESETS = [
    { id: 'builtin-cinematic', name: 'Realistic Cinematic', prompt_instruction: 'Ultra-realistic cinematic photography, shallow depth of field, dramatic natural lighting, subtle film grain, 35mm lens', description: 'Film-like realism with dramatic lighting', thumbnail_path: 'assets/img/styles/realistic.png' },
    { id: 'builtin-anime', name: 'Anime', prompt_instruction: 'Japanese anime illustration style, clean linework, vivid colors, expressive characters, detailed backgrounds', description: 'Clean anime illustration look', thumbnail_path: 'assets/img/styles/anime.png' },
    { id: 'builtin-3d', name: '3D Render', prompt_instruction: 'Polished 3D render, Pixar-like stylized look, soft studio lighting, smooth subsurface materials, rich shading', description: 'Stylized 3D animation still', thumbnail_path: 'assets/img/styles/3d.png' },
    { id: 'builtin-watercolor', name: 'Watercolor', prompt_instruction: 'Soft watercolor painting, gentle color washes, visible paper texture, delicate brush strokes, airy composition', description: 'Soft painted watercolor look', thumbnail_path: 'assets/img/styles/watercolor.png' },
    { id: 'builtin-documentary', name: 'Dark Cinematic', prompt_instruction: 'Moody dark cinematic photography, desaturated tones, low-key lighting, high contrast, gritty film grain', description: 'Moody low-key cinematic look', thumbnail_path: 'assets/img/styles/dark-cinematic.png' },
    { id: 'builtin-cosmic', name: 'Cosmic', prompt_instruction: 'Cosmic space art, nebula sky, stars, vibrant deep blues and purples, dramatic sci-fi illustration', description: 'Nebula-lit sci-fi illustration', thumbnail_path: 'assets/img/styles/cosmic.png' },
    { id: 'builtin-comic', name: 'Comic', prompt_instruction: 'Bold black ink outlines, visible halftone dot shading, flat saturated comic-book colors, graphic novel panel art, high contrast', description: 'Bold comic-book look', thumbnail_path: 'assets/img/styles/comic.png' },
    { id: 'builtin-vintage', name: 'Vintage Film', prompt_instruction: 'Retro 1970s film look, warm faded colors, light leaks, analog film grain, slight vignette', description: 'Warm retro analog film look', thumbnail_path: 'assets/img/styles/vintage-film.png' },
    { id: 'builtin-cyberpunk', name: 'Cyberpunk Neon', prompt_instruction: 'Cyberpunk scene, glowing neon lights, rain-slicked surfaces, futuristic technology, high contrast night palette', description: 'Neon-lit futuristic night scenes', thumbnail_path: 'assets/img/styles/cyberpunk-neon.png' },
    { id: 'builtin-digitalart', name: 'Digital Art', prompt_instruction: 'Detailed digital painting, dynamic composition, rich color palette, concept-art quality lighting', description: 'Rich concept-art digital painting', thumbnail_path: 'assets/img/styles/digital-art.png' },
    { id: 'builtin-flat', name: 'Minimal Flat', prompt_instruction: 'Clean flat vector illustration, minimal geometric shapes, bold solid colors, simple modern composition', description: 'Bold minimal flat illustration', thumbnail_path: 'assets/img/styles/minimal-flat.png' }
];

let cachePath = null;
try { cachePath = path.join(config.paths.userData, 'image-preset-cache.json'); } catch (e) { cachePath = null; }

// Tiny diagnostic trail (last 40 lines) so "styles not showing" can always be explained
const debugLogPath = (() => { try { return path.join(config.paths.userData, 'preset-debug.log'); } catch (e) { return null; } })();
function debugLog(message) {
    try {
        if (!debugLogPath) return;
        fs.mkdirSync(path.dirname(debugLogPath), { recursive: true });
        const line = `${new Date().toISOString()} ${message}\n`;
        fs.appendFileSync(debugLogPath, line);
        const lines = fs.readFileSync(debugLogPath, 'utf8').split('\n');
        if (lines.length > 42) fs.writeFileSync(debugLogPath, lines.slice(-40).join('\n'));
    } catch (e) { /* diagnostics must never break the app */ }
}

function normalizePreset(p, i) {
    if (!p || typeof p !== 'object') return null;
    const name = String(p.name || '').trim();
    if (!name) return null;
    return {
        id: p.id !== undefined && p.id !== null && String(p.id) !== '' ? String(p.id) : `srv-${i}`,
        name,
        prompt_instruction: String(p.prompt_instruction || p.instruction || ''),
        description: String(p.description || ''),
        thumbnail_path: String(p.thumbnail_path || p.thumbnail || ''),
        is_own: !!(p.is_own || p.isOwn)
    };
}

/** Live server list (normalized), or null when unreachable / unauthorized / empty / mis-shaped */
async function fetchFromServer(timeoutMs = 15000, token = null) {
    try {
        const axios = require('axios');
        const apiClient = require('./apiClient');
        // token: forwarded from the renderer's own request (see ensureLocalServer) - used when
        // the main-process session has no server-valid token but the wizard page does
        const headers = token
            ? { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}`, 'X-Authorization': `Bearer ${token}` }
            : apiClient.getHeaders();
        const res = await axios.get(`${apiClient.baseUrl}/api/image_presets.php`, {
            headers,
            timeout: timeoutMs,
            validateStatus: () => true
        });
        debugLog(`fetch image_presets.php status=${res.status} token=${token ? 'forwarded' : (apiClient.token ? 'main-session' : 'none')}`);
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

let inflight = new Map();   // key: forwarded renderer token ('' = main-process session only)

/**
 * Built-in styles with any cached captured versions (by style name) merged over them,
 * plus cached-only styles appended. Cached data wins on conflicts.
 * USER PREFERENCE (restored 14:57): keep the built-in cards visible alongside the cached
 * styles - they are the only styles available when no cache exists.
 */
function mergeWithBuiltins(serverList) {
    const merged = BUILTIN_PRESETS.map(p => ({ ...p, thumbnail_path: p.thumbnail_path || '', is_own: false }));
    (serverList || []).forEach(s => {
        const idx = merged.findIndex(b => b.name.toLowerCase() === s.name.toLowerCase());
        if (idx >= 0) merged[idx] = s;
        else merged.push(s);
    });
    return merged;
}

/**
 * The preset list the wizard should show. One shared promise per token so parallel callers wait once.
 * Disk cache merged over the built-ins; built-ins alone as the last resort (no server fetch).
 * @returns {Promise<{ success: boolean, presets: Array, source: 'server'|'cache'|'builtin' }>}
 */
function getPresets(forwardedToken) {
    const key = String(forwardedToken || '');
    if (!inflight.has(key)) {
        inflight.set(key, (async () => {
            let live = LOCAL_ONLY ? null : await fetchFromServer();
            if (!live && key && !LOCAL_ONLY) live = await fetchFromServer(15000, key);
            if (live) return { success: true, presets: mergeWithBuiltins(live), source: 'server' };
            const cached = readCache();
            if (cached) { debugLog(`cache used: ${cached.length} styles`); return { success: true, presets: mergeWithBuiltins(cached), source: 'cache' }; }
            debugLog('no server list and no cache: built-in styles only');
            return { success: true, presets: mergeWithBuiltins(null), source: 'builtin' };
        })().finally(() => inflight.delete(key)));
    }
    return inflight.get(key);
}

// ---------------------------------------------------------------------------
// Tiny local JSON endpoint the renderer's /api/image_presets.php request is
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
            res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Authorization');
            if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }
            if (req.method !== 'GET' || !/image_presets/i.test(req.url || '')) {
                res.writeHead(404, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ success: false, error: 'Not found' }));
                return;
            }
            // The wizard page sends its own session headers; the redirect keeps them, so the
            // renderer's token can succeed where the main-process session cannot
            const rawAuth = String((req.headers && (req.headers['authorization'] || req.headers['x-authorization'])) || '');
            const forwarded = rawAuth.replace(/^Bearer\s+/i, '').trim() || null;
            getPresets(forwarded).then((result) => {
                res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({ success: true, presets: result.presets }));
            }).catch(() => {
                res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({ success: true, presets: BUILTIN_PRESETS }));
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
