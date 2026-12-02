/**
 * VidPulse ROUND 26 — Google Vids keyless stock search (Node port).
 *
 * Ported from the reference app the user tested:
 *   videosprint-final-stage-v1-main/src/lib/vids-stock.server.ts
 *   videosprint-final-stage-v1-main/src/lib/vids-stock-data.ts
 *
 * The public Google Picker endpoint answers without a Google account, cookies
 * or an API key. The bundled request template contains no user credential; a
 * stale xtoken is refreshed from Google's own 400 "xsrf" reply. Voices/TTS are
 * a separate, signed-in Google Vids feature and are deliberately NOT used here.
 *
 * Returns the same normalized item shape as keylessMediaEngine providers.
 */
'use strict';

const CONFIG = require('./gvids-stock-config.json');

const TAB_CODE = Object.freeze({ images: 2, videos: 3, gifs: 4 });
const RATIO = 16 / 9;
const PCTX = CONFIG.x_client_pctx || '';
let pickerUrl = CONFIG.url;
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
    '(KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36';
const TIMEOUT = 12000;

const isHttp = (s) => typeof s === 'string' && s.startsWith('http');
const fix = (s) => (/%3D/i.test(s) || s.includes('\\/') ? decodeURIComponent(s) : s);
const is169 = (w, h, tol = 0.05) => w > 0 && h > 0 && Math.abs(w / h - RATIO) / RATIO < tol;
const normalRatio = (v) => ['16:9', '9:16', '1:1'].indexOf(String(v || '')) >= 0 ? String(v) : '';

function buildBody(query, code) {
    const swap = (o) => (o === '__QUERY__' ? query : Array.isArray(o) ? o.map(swap) : o);
    const body = swap(JSON.parse(JSON.stringify(CONFIG.template)));
    const patch = (o) => {
        if (!Array.isArray(o)) return;
        const i = o.indexOf(query);
        if (i > 0 && typeof o[i - 1] === 'number') o[i - 1] = code;
        o.forEach(patch);
    };
    patch(body);
    return body;
}

function mkItem(node) {
    const id = String((node[0] && node[0][0]) || '');
    const title = String(node[1] || '');
    const mime = String(node.find((x) => typeof x === 'string' && /^(image|video|audio)\//.test(x)) || '');
    const sizes = [];
    const collectSizes = (o) => {
        if (!Array.isArray(o)) return;
        if (o.length === 3 && isHttp(o[0]) && typeof o[1] === 'number' && typeof o[2] === 'number') {
            sizes.push([fix(o[0]), o[2], o[1]]); // picker triple is [url, H, W] -> [url, W, H]
            return;
        }
        o.forEach(collectSizes);
    };
    collectSizes(node);
    const media = [];
    const collectMedia = (o) => {
        if (!Array.isArray(o)) {
            if (isHttp(o)) {
                const u = fix(o);
                if (!u.includes('encrypted-tbn') && /googlevideo\.com|googleusercontent\.com/.test(u) || u.includes('/videoplayback')) media.push(u);
            }
            return;
        }
        o.forEach(collectMedia);
    };
    collectMedia(node);
    const klass = (mime || 'image').split('/')[0];
    const clen = (u) => Number(/clen=(\d+)/.exec(u)?.[1] ?? 0);
    const area = (u) => {
        const hit = sizes.find((s) => s[0] === u);
        return hit ? hit[1] * hit[2] : 0;
    };
    const direct = [...new Set([...sizes.map((s) => s[0]).filter((u) => !u.includes('encrypted-tbn')), ...media])];
    const isPlayable = (u) => (klass === 'video' ? /googlevideo\.com|\/videoplayback/.test(u) : true);
    const best = direct.sort((a, b) =>
        Number(isPlayable(b)) - Number(isPlayable(a)) || clen(b) - clen(a) || area(b) - area(a))[0];
    if (!best) return null;
    return { id, title, mime, best, sizes, url16: '' };
}

/** Recursively find Picker item nodes in the escaped JSON reply. */
function parseItems(data) {
    const out = [];
    const walk = (n) => {
        if (!Array.isArray(n)) return;
        if (n.length > 6 && Array.isArray(n[0]) && n[0].length === 2 &&
            typeof n[0][0] === 'string' && typeof n[1] === 'string') {
            const item = mkItem(n);
            if (item) out.push(item);
        }
        n.forEach(walk);
    };
    walk(data);
    return out;
}

/** The downloadable URL for one item, or '' when its shape does not qualify.
 *  An omitted ratio keeps the legacy 16:9-first Picker contract. */
function pickUrl(item, kind, aspectRatio) {
    const ratio = normalRatio(aspectRatio);
    const require169 = !ratio || ratio === '16:9';
    const real = item.sizes.filter(([u, w, h]) => !u.includes('encrypted-tbn') && w > 0 && h > 0);
    if (kind === 'images') {
        if ((item.mime || 'image/').startsWith('video') || item.best.includes('/videoplayback')) return '';
        // The landscape-only preference belongs to the 16:9 contract. For
        // 9:16 / 1:1 the renderer scales and crops, so portrait sources stay
        // eligible instead of being discarded outright.
        let big = real.filter(([, w, h]) => Math.min(w, h) >= 600);
        if (require169) big = big.filter(([, w, h]) => w >= h && is169(w, h, 0.06));
        big.sort((a, b) => b[1] * b[2] - a[1] * a[2]);
        return big[0] ? big[0][0] : '';
    }
    const dims = real.filter(([, w, h]) => w > 0 && h > 0);
    if (require169 && dims.length &&
        !dims.some(([, w, h]) => is169(w, h, kind === 'gifs' ? 0.12 : 0.06))) return '';
    const playable = /googlevideo\.com|\/videoplayback|googleusercontent\.com/.test(item.best);
    // Picker GIFs are served by Tenor, not the Google video CDN.
    const gifSource = /media\.tenor\.com\//i.test(item.best);
    if (kind === 'videos' && !playable) return '';
    if (kind === 'gifs' && !playable && !gifSource) return '';
    return item.best;
}

async function post(query, code) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT);
    try {
        return await fetch(pickerUrl, {
            method: 'POST',
            headers: {
                'content-type': 'text/plain;charset=UTF-8',
                accept: '*/*',
                origin: 'https://docs.google.com',
                referer: 'https://docs.google.com/',
                'x-client-pctx': PCTX,
                'user-agent': UA
            },
            body: JSON.stringify(buildBody(query, code)),
            signal: controller.signal
        });
    } finally { clearTimeout(timer); }
}

/** One Picker tab search. A 400 carries a fresh xtoken: use it once and retry. */
async function stockSearch(query, kind, aspectRatio) {
    for (let attempt = 0; attempt < 2; attempt++) {
        const res = await post(query, TAB_CODE[kind]);
        const text = await res.text();
        if (res.status === 400 && attempt === 0) {
            const match = /"xsrf",\s*"([^"]+)"/.exec(text);
            if (match) {
                pickerUrl = pickerUrl.replace(/xtoken=[^&]+/, 'xtoken=' + encodeURIComponent(match[1]));
                continue;
            }
        }
        if (res.status === 400) throw new Error('Google Vids Stock session expired; no fresh token returned');
        if (res.status === 429) throw new Error('Google Vids Stock is busy (rate limited)');
        if (!res.ok) throw new Error('Google Vids Stock answered HTTP ' + res.status);
        const data = JSON.parse(text.startsWith(")]}'") ? text.slice(4) : text);
        return parseItems(data)
            .map((it) => ({ ...it, url16: pickUrl(it, kind, aspectRatio) }))
            .filter((it) => it.url16);
    }
    return [];
}

/**
 * Keyless Google Images / stock search used by every visual source.
 * @param {string} query search phrase
 * @param {'images'|'videos'|'gifs'} kind Picker tab
 * @param {number} limit maximum items
 * @returns {Promise<{ok:boolean,items:Array,warnings:string[],error?:string,provider:string}>}
 */
async function search(query, kind = 'images', limit = 12, aspectRatio = '') {
    const phrase = String(query || '').trim();
    const tab = TAB_CODE[kind] ? kind : 'images';
    const ratio = normalRatio(aspectRatio);
    const require169 = !ratio || ratio === '16:9';
    if (!phrase) return { ok: false, items: [], warnings: [], error: 'Enter a search term.', provider: 'Google Vids Stock' };
    const warnings = [];
    try {
        const items = await stockSearch(phrase, tab, ratio);
        const usable = items.slice(0, Math.min(Math.max(Number(limit) || 12, 1), 40)).map((it, i) => {
            const size = it.sizes && it.sizes.find(([u]) => u === it.url16);
            // A Picker video is only proven 16:9 when one of its real size
            // tuples is 16:9. Claiming it unconditionally would bypass the
            // shared 16:9 gate in keylessMediaEngine for dimension-less clips.
            const proven169 = (it.sizes || []).some(([u, w, h]) =>
                !u.includes('encrypted-tbn') && is169(w, h, 0.06));
            return {
                id: it.id || 'gvids-' + i,
                provider: 'Google Vids Stock',
                type: tab === 'images' ? 'image' : 'video',
                url: it.url16,
                thumb: (it.sizes && it.sizes[0] && it.sizes[0][0]) || '',
                width: size ? size[1] : 0,
                height: size ? size[2] : 0,
                title: it.title || phrase,
                attribution: it.title || 'Google Vids Stock',
                license: 'Google Vids Stock search result — check source usage rights',
                sourcePage: 'https://docs.google.com/',
                mime: it.mime || (tab === 'images' ? 'image/jpeg' : 'video/mp4'),
                // Only a real 16:9 size tuple earns the guarantee; 9:16 and
                // 1:1 requests must never claim a 16:9 frame.
                aspect_ratio_guaranteed: require169 && tab === 'videos' && proven169
            };
        });
        if (!usable.length) throw new Error('Google Vids Stock: no ' + (require169 ? '16:9 ' : '') + 'results');
        return { ok: true, items: usable, warnings, provider: 'Google Vids Stock' };
    } catch (e) {
        warnings.push('Google Vids Stock: ' + String((e && e.message) || e));
        return { ok: false, items: [], warnings, error: warnings[0], provider: 'Google Vids Stock' };
    }
}

/** Test hook: replace the endpoint in a harness without touching real config. */
function _setUrl(url) { pickerUrl = String(url || CONFIG.url); }

module.exports = { search, parseItems, pickUrl, buildBody, _setUrl, CONFIG };
