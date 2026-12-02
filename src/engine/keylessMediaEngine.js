/**
 * VidPulse ROUND 26 — keyless, network-only visual media engine.
 *
 * No API keys. No cookies. No browser automation. No user sign-in.
 * Providers:
 *   Web Images     -> Bing and Google Images (Google Picker images tab, HTML fallback)
 *   Stock Images   -> Google Vids Stock photos -> Wikimedia Commons -> NASA
 *   HD Stock Videos-> Google Vids Stock clips -> Wikimedia Commons -> Archive.org
 *
 * Google Vids Stock uses the public Picker request ported from the reference
 * app the user tested. The connected Google Vids account is for TTS voices
 * only and is never used here.
 *
 * Runs in the main process; plain Node harnesses work via
 * VIDPULSE_STOCK_USERDATA. Failures are warnings, never thrown to the UI.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const WebSearchEngine = require('./webSearchEngine');
const Gvids = require('./gvidsStockEngine');
const COMMONS_FALLBACK = require('./commons-fallback-media.json');

const PREFS_FILE = 'visual-provider-prefs.json';
const CACHE_DIR = 'keyless-media-cache';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
    '(KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
const REQUEST_TIMEOUT = 12000;
const DEFAULT_PREFS = Object.freeze({
    bing: true,
    google: true,
    web: Object.freeze({ bing: true, google: true }),
    stock_images: Object.freeze({ gvids: true, commons: true, nasa: true }),
    stock_videos: Object.freeze({ gvids: true, commons: true, archive: true })
});

// Only these hosts may be contacted or downloaded from. A redirect to any
// other host is rejected after the response, not just before the request.
const ALLOWED_HOSTS = new Set([
    'www.google.com', 'www.bing.com', 'www.gstatic.com', 'docs.google.com',
    'commons.wikimedia.org', 'en.wikipedia.org', 'www.wikidata.org',
    'images-api.nasa.gov', 'images-assets.nasa.gov',
    'archive.org', 'upload.wikimedia.org', 'lh3.googleusercontent.com',
    'googleusercontent.com', 'googlevideo.com', 'redirector.googlevideo.com',
    'encrypted-tbn0.gstatic.com', 'media.tenor.com'
]);
const ALLOWED_SUFFIXES = [
    '.googleusercontent.com', '.googlevideo.com', '.archive.org',
    '.wikimedia.org', '.nasa.gov', '.gstatic.com', '.mm.bing.net', '.bing.net'
];

function userDataDir() {
    if (process.env.VIDPULSE_STOCK_USERDATA) return path.resolve(process.env.VIDPULSE_STOCK_USERDATA);
    try {
        const electron = require('electron');
        if (electron && electron.app && typeof electron.app.getPath === 'function') {
            return electron.app.getPath('userData');
        }
    } catch (e) { /* plain Node harness */ }
    const appData = process.env.APPDATA || (process.platform === 'darwin'
        ? path.join(process.env.HOME || '', 'Library', 'Application Support')
        : path.join(process.env.HOME || '', '.config'));
    return path.join(appData, 'vidpulse-ai-studio');
}

function prefsFile() { return path.join(userDataDir(), PREFS_FILE); }
function cacheDir() { return path.join(userDataDir(), CACHE_DIR); }

function atomicWrite(file, data) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = file + '.tmp-' + process.pid + '-' + Math.random().toString(36).slice(2);
    try {
        fs.writeFileSync(tmp, data);
        try { fs.renameSync(tmp, file); }
        catch (e) {
            if (fs.existsSync(file)) fs.rmSync(file, { force: true });
            fs.renameSync(tmp, file);
        }
    } catch (e) {
        try { fs.rmSync(tmp, { force: true }); } catch (_) {}
        throw e;
    }
}

function booleanPref(value, fallback) {
    return typeof value === 'boolean' ? value : fallback;
}

function group(input, fallback) {
    const src = input && typeof input === 'object' ? input : {};
    const out = {};
    Object.keys(fallback).forEach((key) => { out[key] = booleanPref(src[key], fallback[key]); });
    return out;
}

/**
 * Read saved provider switches. Legacy v1 files (bing/google only) are
 * migrated in memory: web mirrors the old values, stock providers turn on.
 * Nothing is deleted and no existing file is overwritten on read.
 */
function getProviderPrefs() {
    let saved = {};
    try { saved = JSON.parse(fs.readFileSync(prefsFile(), 'utf8')) || {}; }
    catch (e) { saved = {}; }
    const web = saved.web ? group(saved.web, DEFAULT_PREFS.web)
        : { bing: booleanPref(saved.bing, DEFAULT_PREFS.bing), google: booleanPref(saved.google, DEFAULT_PREFS.google) };
    return {
        ok: true,
        schemaVersion: 2,
        bing: web.bing,
        google: web.google,
        web,
        stock_images: group(saved.stock_images, DEFAULT_PREFS.stock_images),
        stock_videos: group(saved.stock_videos, DEFAULT_PREFS.stock_videos)
    };
}

function saveProviderPrefs(input) {
    const value = input && typeof input === 'object' ? input : {};
    const web = value.web ? group(value.web, DEFAULT_PREFS.web)
        : { bing: booleanPref(value.bing, DEFAULT_PREFS.bing), google: booleanPref(value.google, DEFAULT_PREFS.google) };
    const prefs = {
        ok: true,
        schemaVersion: 2,
        bing: web.bing,
        google: web.google,
        web,
        stock_images: group(value.stock_images, DEFAULT_PREFS.stock_images),
        stock_videos: group(value.stock_videos, DEFAULT_PREFS.stock_videos)
    };
    atomicWrite(prefsFile(), JSON.stringify({
        schemaVersion: 2, bing: web.bing, google: web.google, web,
        stock_images: prefs.stock_images, stock_videos: prefs.stock_videos
    }, null, 2) + '\n');
    return prefs;
}

function checkUrl(raw) {
    let url;
    try { url = new URL(String(raw || '')); } catch (e) { return null; }
    if (url.protocol !== 'https:') return null;
    const host = url.hostname.toLowerCase();
    if (!ALLOWED_HOSTS.has(host) && !ALLOWED_SUFFIXES.some((suffix) => host.endsWith(suffix))) return null;
    return url.toString();
}

function delay(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); }

// Wikimedia serves the same thumbnail path from two allow-listed CDN hosts.
// If one is rate-limiting anonymous traffic, the retry can use the other.
function alternateWikimediaHost(raw) {
    try {
        const u = new URL(raw);
        if (u.hostname === 'thumb.wikimedia.org') u.hostname = 'upload.wikimedia.org';
        else if (u.hostname === 'upload.wikimedia.org') u.hostname = 'thumb.wikimedia.org';
        else return raw;
        return checkUrl(u.toString()) || raw;
    } catch (e) { return raw; }
}

/** HTTPS GET with timeout, allow-list check and bounded 429 retry. */
async function request(url, { json = false, timeout = REQUEST_TIMEOUT } = {}) {
    const safe = checkUrl(url);
    if (!safe) throw Object.assign(new Error('Blocked media URL'), { code: 'blocked-url' });
    for (let attempt = 0; attempt < 4; attempt++) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeout);
        let retry = false;
        try {
            const response = await fetch(safe, {
                headers: {
                    'User-Agent': UA,
                    'Api-User-Agent': 'VidPulseStudio/1.0 (keyless local media search)',
                    'Accept': json ? 'application/json,text/plain,*/*' : 'text/html,application/xhtml+xml,*/*',
                    'Accept-Language': 'en-US,en;q=0.9'
                },
                signal: controller.signal,
                redirect: 'follow'
            });
            if (response.status === 429 && attempt < 3) {
                await response.arrayBuffer().catch(() => {});
                retry = true;
            } else {
                if (!response.ok) throw Object.assign(new Error('HTTP ' + response.status), { code: 'http-' + response.status });
                if (!checkUrl(response.url)) throw Object.assign(new Error('Redirect host blocked'), { code: 'blocked-url' });
                return json ? response.json() : response.text();
            }
        } finally { clearTimeout(timer); }
        if (retry) await delay(2000 * (attempt + 1));
    }
    throw new Error('Request retry loop exhausted');
}

function hostOf(url) {
    try { return new URL(url).hostname.replace(/^www\./, ''); } catch (e) { return ''; }
}

function decodeEntities(text) {
    return String(text || '')
        .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
        .replace(/\\u003d/g, '=').replace(/\\u0026/g, '&').replace(/\\\//g, '/');
}

/**
 * Bing's murl points at arbitrary publisher websites, which cannot be
 * allow-listed safely. Download through Bing's own image proxy instead and
 * keep the original URL only as sourceUrl metadata.
 */
function safeBingItems(items, aspectRatio) {
    // Bing's proxy honours w/h. Until ROUND 31 it always asked for 1200x800,
    // which made every natural image look 3:2 to the aspect-ratio probe. Ask
    // for a frame-sized proxy image, but probe the UNSIZED thumbnail so the
    // original composition decides whether the asset qualifies.
    let size = 'w=1200&h=800';
    if (aspectRatio === '16:9') size = 'w=1280&h=720';
    else if (aspectRatio === '9:16') size = 'w=720&h=1280';
    else if (aspectRatio === '1:1') size = 'w=1080&h=1080';
    return (Array.isArray(items) ? items : []).map((item) => {
        const sourceUrl = decodeEntities(item && item.url);
        const thumb = checkUrl(decodeEntities(item && item.thumb));
        const original = checkUrl(sourceUrl);
        let url = thumb || original;
        if (!url) return null;
        if (thumb) url = (url.includes('?') ? url + '&' : url + '?') + size;
        return Object.assign({}, item, {
            url,
            thumb: thumb || url,
            probe_url: thumb || url,
            sourceUrl,
            provider: 'Bing'
        });
    }).filter(Boolean);
}

/* -------------------------------------------------------------------------
 * Aspect-ratio enforcement.
 *
 * The output ratio is a production contract, not a ranking hint. A 16:9
 * project rejects landscape-shaped but non-16:9 assets and every asset whose
 * real dimensions cannot be proven. Short-form (9:16) and square projects
 * stay permissive: the renderer already scales/crops those to the chosen
 * frame, which is what short-form platforms need.
 * ------------------------------------------------------------------------- */
const ASPECT_TOLERANCE = 0.06;
const SUPPORTED_RATIOS = ['16:9', '9:16', '1:1'];

function normalizeAspectRatio(value) {
    const ratio = String(value || '');
    return SUPPORTED_RATIOS.indexOf(ratio) >= 0 ? ratio : '';
}
function strictAspect(value) { return normalizeAspectRatio(value) === '16:9'; }

function ratioMatches(width, height, aspectRatio, tolerance = ASPECT_TOLERANCE) {
    const w = Number(width);
    const h = Number(height);
    if (!(w > 0 && h > 0)) return false;
    let target = 0;
    if (aspectRatio === '16:9') target = 16 / 9;
    else if (aspectRatio === '9:16') target = 9 / 16;
    else if (aspectRatio === '1:1') target = 1;
    if (!target) return true;
    return Math.abs((w / h) - target) / target <= tolerance;
}

/** Read JPEG/PNG/GIF/WebP dimensions from the first bytes of an image. */
function parseImageSize(buf) {
    const b = Buffer.isBuffer(buf) ? buf : Buffer.from(buf || []);
    if (b.length < 24) return null;
    // PNG: IHDR width/height are big-endian at 16 and 20.
    if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
        return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
    }
    // GIF: logical screen descriptor is little-endian at 6 and 8.
    if (b.toString('ascii', 0, 3) === 'GIF') {
        return { width: b.readUInt16LE(6), height: b.readUInt16LE(8) };
    }
    // WebP: VP8X / VP8 / VP8L all expose dimensions in the first ~30 bytes.
    if (b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') {
        if (b.toString('ascii', 12, 16) === 'VP8X') {
            return { width: 1 + b.readUIntLE(24, 3), height: 1 + b.readUIntLE(27, 3) };
        }
        if (b.toString('ascii', 12, 16) === 'VP8L' && b[20] === 0x2f) {
            const bits = b.readUInt32LE(21);
            return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
        }
        if (b.toString('ascii', 12, 16) === 'VP8 ' && b[23] === 0x9d && b[24] === 0x01 && b[25] === 0x2a) {
            return { width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff };
        }
        return null;
    }
    // JPEG SOF markers carry height then width after the 2-byte length.
    if (b[0] === 0xff && b[1] === 0xd8) {
        let i = 2;
        while (i + 9 < b.length) {
            if (b[i] !== 0xff) { i++; continue; }
            while (b[i] === 0xff) i++;
            const marker = b[i++];
            if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd9)) continue;
            if (i + 2 > b.length) break;
            const len = b.readUInt16BE(i);
            if (len < 2) break;
            const sof = marker >= 0xc0 && marker <= 0xcf &&
                marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
            if (sof) return { width: b.readUInt16BE(i + 5), height: b.readUInt16BE(i + 3) };
            i += len;
        }
    }
    return null;
}

/** Identify a real image/video container from leading bytes before writing. */
function magicByteKind(buf) {
    const b = Buffer.isBuffer(buf) ? buf : Buffer.from(buf || []);
    if (b.length >= 8 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image';
    if (b.length >= 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image';
    if (b.length >= 6 && b.toString('ascii', 0, 3) === 'GIF') return 'image';
    if (b.length >= 12 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') return 'image';
    if (b.length >= 12 && b.toString('ascii', 4, 8) === 'ftyp') return 'video';
    if (b.length >= 4 && b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return 'video';
    if (b.length >= 4 && b.toString('ascii', 0, 4) === 'OggS') return 'video';
    return '';
}

/** Range-probe an image's bytes; never downloads the whole asset. */
async function probeImageDimensions(url) {
    const safe = checkUrl(url);
    if (!safe) return null;
    for (let attempt = 0; attempt < 2; attempt++) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 8000);
        let retry = false;
        try {
            const response = await fetch(safe, {
                headers: {
                    'User-Agent': UA,
                    'Range': 'bytes=0-262143',
                    'Referer': /googleusercontent|gstatic|googlevideo|tenor/.test(safe)
                        ? 'https://docs.google.com/' : 'https://www.bing.com/'
                },
                signal: controller.signal,
                redirect: 'follow'
            });
            if (response.status === 429 && attempt === 0) {
                await response.arrayBuffer().catch(() => {});
                retry = true;
            } else {
                if (!response.ok && response.status !== 206) return null;
                if (!checkUrl(response.url)) return null;
                const size = parseImageSize(await response.arrayBuffer());
                if (response.body && typeof response.body.cancel === 'function') {
                    await response.body.cancel().catch(() => {});
                }
                return size;
            }
        } catch (e) { return null; }
        finally { clearTimeout(timer); }
        if (retry) await delay(1200);
    }
    return null;
}

async function itemMatchesAspect(item, aspectRatio) {
    if (!strictAspect(aspectRatio)) return true;
    // Google Vids videos are selected by the Picker tab's own 16:9 gate.
    if (item && (item.aspect_ratio_guaranteed || item.aspectRatioGuaranteed)) return true;
    if (item && Number(item.width) > 0 && Number(item.height) > 0) {
        return ratioMatches(item.width, item.height, '16:9');
    }
    const dims = await probeImageDimensions((item && item.probe_url) || (item && item.url));
    if (dims && ratioMatches(dims.width, dims.height, '16:9')) return true;
    if (item && (item.type === 'video' || /video/i.test(String(item.mime || '')))) {
        const thumbDims = await probeImageDimensions(item.thumb || item.thumbnail);
        return !!(thumbDims && ratioMatches(thumbDims.width, thumbDims.height, '16:9'));
    }
    return false;
}

/** Parse a legacy Google Images HTML result page (fallback when Picker is down). */
function parseGoogleImages(html, query, limit) {
    const found = [];
    const push = (raw, thumb) => {
        const url = checkUrl(decodeEntities(raw));
        const isGoogleThumb = /encrypted-tbn0\.gstatic\.com\/images\?q=tbn:/i.test(url || '');
        if (!url || (!/\.(jpe?g|png|webp)(\?|$)/i.test(url) && !isGoogleThumb)) return;
        if (found.some((item) => item.url === url)) return;
        found.push({
            url, thumb: checkUrl(decodeEntities(thumb || url)) || url,
            type: 'image', width: 0, height: 0,
            title: String(query) + ' — Google Images result ' + (found.length + 1),
            domain: hostOf(url), provider: 'Google Images'
        });
    };
    let match;
    const ou = /"ou":"(https?:[^"\\]+)"/g;
    while ((match = ou.exec(html)) !== null && found.length < limit) push(match[1]);
    const gstatic = /https:\\\/\\\/encrypted-tbn0\.gstatic\.com\\\/images\?q=tbn:[^"\\ ]+/g;
    while ((match = gstatic.exec(html)) !== null && found.length < limit) {
        const token = match[0];
        push('https://encrypted-tbn0.gstatic.com/images?q=tbn:' + token.split('tbn:')[1]);
    }
    const gstaticPlain = /https:\/\/encrypted-tbn0\.gstatic\.com\/images\?q=tbn:[^"'\\ ]+/g;
    while ((match = gstaticPlain.exec(html)) !== null && found.length < limit) push(match[0]);
    const plain = /https?:\/\/[^"'\\ ]+\.(?:jpe?g|png|webp)(?:\?[^"'\\ ]*)?/gi;
    while ((match = plain.exec(html)) !== null && found.length < limit) push(match[0]);
    return found.slice(0, limit);
}

/** Google Images: keyless Picker first, public HTML page as a fallback. */
async function googleImages(query, limit, aspectRatio) {
    const gvids = await Gvids.search(query, 'images', limit, aspectRatio);
    if (gvids.ok && gvids.items.length) {
        // The Picker endpoint is also used by Google Vids Stock. When this
        // function is the Web Images / Google Images provider, results must
        // keep the requested provider identity; otherwise callers cannot tell
        // Google Images apart from the separate Stock Images / Google Vids card.
        return gvids.items.map((item, i) => Object.assign({}, item, {
            provider: 'Google Images',
            title: item.title || (query + ' — Google Images result ' + (i + 1)),
            attribution: item.attribution || 'Google Images',
            license: item.license || 'Google Images search result — check source usage rights'
        }));
    }
    // ROUND 40: ask Google's HTML fallback for wide images when the caller
    // requires 16:9; without this, every returned thumbnail was rejected by
    // the strict aspect filter and Google Images never contributed an asset.
    const wideFilter = strictAspect(aspectRatio) ? '&tbs=iar:4' : '';
    const url = 'https://www.google.com/search?tbm=isch&hl=en&q=' + encodeURIComponent(query) + wideFilter;
    try {
        const items = parseGoogleImages(await request(url), query, limit);
        if (items.length) return items;
    } catch (e) { /* Picker warning is more useful */ }
    throw new Error('Google Images: ' + (gvids.error || 'no usable image URLs'));
}

async function dedupeAndRank(groups, query, aspectRatio, limit) {
    const seen = new Set();
    const terms = String(query || '').toLowerCase().split(/\s+/).filter((w) => w.length > 2);
    const strict = strictAspect(aspectRatio);
    const ranked = groups.flat().filter((item) => {
        if (!item || !item.url || seen.has(item.url)) return false;
        seen.add(item.url);
        return true;
    }).map((item) => {
        let score = 0;
        const text = String(item.title || '').toLowerCase();
        for (const term of terms) if (text.includes(term)) score += 2;
        if (String(item.provider || '').indexOf('Google Vids') >= 0) score += 2;
        if (item.width && item.height && ratioMatches(item.width, item.height, aspectRatio)) score += 3;
        return { item, score };
    }).sort((a, b) => b.score - a.score);

    if (!strict) return ranked.slice(0, limit).map((entry) => entry.item);
    const accepted = [];
    let dropped = 0;
    for (const entry of ranked) {
        if (await itemMatchesAspect(entry.item, aspectRatio)) {
            accepted.push(entry.item);
            if (accepted.length >= limit) break;
        } else {
            dropped++;
        }
    }
    // Attached metadata lets callers surface a visible warning without
    // changing the plain-array contract used by every existing consumer.
    accepted.dropped = dropped;
    return accepted;
}

/**
 * Web image search. Bing and Google run in parallel when both are enabled.
 * Returns { ok, items, warnings, providers } and never throws.
 */
async function searchWeb(options) {
    const opts = options && typeof options === 'object' ? options : {};
    const query = String(opts.query || '').trim();
    if (!query) return { ok: false, code: 'missing-query', error: 'Enter a search term.', items: [] };
    const prefs = opts.prefs || getProviderPrefs();
    const web = prefs.web || prefs;
    // ROUND 40: an explicit provider list wins only together with noStockFallback.
    // 'google_images' is the Web Images spelling of the internal 'google' provider;
    // returned item labels ('Bing' / 'Google Images') are set by each provider and
    // are deliberately left untouched.
    const requested = (Array.isArray(opts.providers) ? opts.providers : [])
        .map(p => String(p === undefined || p === null ? '' : p).trim().toLowerCase())
        .filter(p => ['bing', 'google', 'google_images'].includes(p));
    const explicit = requested.length > 0 && opts.noStockFallback === true;
    const enabled = explicit
        ? [...new Set(requested.map(p => p === 'google_images' ? 'google' : p))]
        : [web.bing ? 'bing' : '', web.google ? 'google' : ''].filter(Boolean);
    if (!enabled.length) {
        return {
            ok: false, code: 'no-web-provider', items: [], providers: [],
            error: 'No web image provider selected. Turn on Bing or Google Images under Web Images.'
        };
    }
    const limit = Math.min(Math.max(Number(opts.limit) || 35, 1), 60);
    // Strict 16:9 rejects a share of every provider's results, so ask each
    // provider for a larger pool and only then trim to the exact requested count.
    // ROUND 40: an explicit two-provider test run asks for a larger pool so a
    // strict 16:9 filter does not silently drop every result from one provider.
    const candidateLimit = strictAspect(opts.aspectRatio)
        ? Math.min(limit * (explicit ? 6 : 3), 60) : limit;
    const jobs = enabled.map(async (name) => {
        if (name === 'bing') {
            const result = await WebSearchEngine.searchBingOnce(query, candidateLimit);
            if (result.blocked || !result.items.length) throw new Error('Bing: ' + (result.blocked || 'no results'));
            const safe = safeBingItems(result.items, opts.aspectRatio);
            if (!safe.length) throw new Error('Bing: no allow-listed image proxy URLs');
            return { name, items: safe };
        }
        return { name, items: await googleImages(query, candidateLimit, opts.aspectRatio) };
    });
    const settled = await Promise.allSettled(jobs);
    const groups = [];
    const warnings = [];
    const providers = [];
    settled.forEach((entry, i) => {
        if (entry.status === 'fulfilled') {
            groups.push(entry.value.items);
            providers.push(entry.value.name);
        } else {
            warnings.push(String((entry.reason && entry.reason.message) || enabled[i] + ' failed'));
        }
    });
    // ROUND 40: a long LLM scene query can be unsearchable for one provider.
    // For an explicit two-provider run, retry the missing provider once with
    // the short channel topic before accepting a one-provider result.
    if (explicit && providers.length < enabled.length) {
        const shortQuery = String(opts.topic || '').trim().split(/\s+/).filter(Boolean).slice(0, 6).join(' ') ||
            String(query).trim().split(/\s+/).filter(Boolean).slice(0, 4).join(' ') || query;
        const variants = [shortQuery, shortQuery + ' history'];
        for (const name of enabled.filter(n => !providers.includes(n))) {
            for (const variant of variants) {
                try {
                    let items;
                    if (name === 'bing') {
                        const result = await WebSearchEngine.searchBingOnce(variant, 60);
                        items = result.blocked ? [] : safeBingItems(result.items, opts.aspectRatio);
                    } else {
                        items = await googleImages(variant, 60, opts.aspectRatio);
                    }
                    if (items.length) {
                        groups.push(items);
                        providers.push(name);
                        warnings.push(name + ' recovered with a shorter query.');
                        break;
                    }
                } catch (e) {
                    warnings.push(name + ' retry: ' + String((e && e.message) || e));
                }
            }
        }
    }
    const selection = await dedupeAndRank(groups, query, opts.aspectRatio, limit);
    let items = selection;
    // ROUND 40: when the caller explicitly asked for both web providers, keep
    // at least one item from each provider that actually returned results.
    // A provider that failed still produces a warning and never gets invented.
    if (explicit && groups.length > 1) {
        for (const group of groups) {
            const present = items.some(item => group.some(candidate => candidate === item || candidate.url === item.url));
            if (present) continue;
            const candidate = group.find(entry => entry && entry.url &&
                !items.some(item => item.url === entry.url));
            if (!candidate) continue;
            if (items.length >= limit) items[items.length - 1] = candidate;
            else items.push(candidate);
        }
    }
    if (selection.dropped) {
        warnings.push('Skipped ' + selection.dropped + ' web image' + (selection.dropped === 1 ? '' : 's') +
            ' that did not match the selected 16:9 frame.');
    }
    // Never show an empty result silently: any keyless stock source may cover it -
    // unless the caller explicitly disabled that fallback for this run.
    if (!items.length && !explicit) {
        try {
            const fallback = await searchStock({ query, kind: 'photo', count: limit, aspectRatio: opts.aspectRatio });
            if (fallback.ok && fallback.items.length) {
                warnings.push('Web image search unavailable here; used keyless stock photos instead.');
                items = fallback.items.slice(0, limit);
                providers.push('stock-fallback');
                return { ok: true, items, warnings, providers, degraded: true };
            }
        } catch (e) { warnings.push('Stock fallback failed: ' + String(e.message || e)); }
    }
    return { ok: items.length > 0, items, warnings, providers, code: items.length ? undefined : 'no-results' };
}

// ---------------------------------------------------------------------------
// Keyless stock images and videos
// ---------------------------------------------------------------------------
const commonsImageApi = (query, limit) =>
    'https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrsearch=' +
    encodeURIComponent('filetype:bitmap ' + query) + '&gsrnamespace=6&gsrlimit=' + limit +
    '&prop=imageinfo&iiprop=url%7Csize&iiurlwidth=1280&format=json';

const commonsVideoApi = (query, limit) =>
    'https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrsearch=' +
    encodeURIComponent('filetype:video ' + query) + '&gsrnamespace=6&gsrlimit=' + limit +
    '&prop=imageinfo&iiprop=url%7Csize%7Cmime&format=json';

function commonsItems(json, query, kind) {
    const pages = (json && json.query && json.query.pages) || {};
    return Object.values(pages).map((page) => {
        const info = ((page.imageinfo || [])[0]) || {};
        const url = checkUrl(info.thumburl || info.url);
        if (!url) return null;
        const isVideo = kind === 'video';
        return {
            id: String(page.pageid || ''), provider: 'Wikimedia Commons',
            type: isVideo ? 'video' : 'image', url,
            thumbnail: checkUrl(info.thumburl || info.url) || url,
            width: Number(info.thumbwidth || info.width) || 0,
            height: Number(info.thumbheight || info.height) || 0,
            title: String(page.title || query),
            sourcePage: 'https://commons.wikimedia.org/wiki/' + encodeURIComponent(String(page.title || '').replace(/ /g, '_')),
            license: 'Wikimedia Commons / see source page',
            attribution: String(page.title || 'Wikimedia Commons')
        };
    }).filter(Boolean);
}

const COMMONS_GATEWAY = 'https://api.wikimedia.org/core/v1/commons';
const WIKI_COMMONS_API = 'https://en.wikipedia.org/w/api.php';
let lastCommonsGatewayCall = 0;

/** Derive a playable 480p transcode URL from a Commons thumbnail URL. */
function commonsTranscodeUrl(thumbUrl) {
    try {
        const parts = new URL(thumbUrl).pathname.split('/');
        const at = parts.indexOf('thumb');
        if (at < 0 || !parts[at + 3]) return '';
        const hash1 = parts[at + 1];
        const hash2 = parts[at + 2];
        const file = parts[at + 3];
        return checkUrl('https://upload.wikimedia.org/wikipedia/commons/transcoded/' +
            hash1 + '/' + hash2 + '/' + file + '/' + file + '.480p.vp9.webm');
    } catch (e) { return ''; }
}

async function mediaProbe(url, useRange = false) {
    const safe = checkUrl(url);
    if (!safe) return false;
    for (let attempt = 0; attempt < 3; attempt++) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT);
        let retry = false;
        try {
            const headers = { 'User-Agent': UA, 'Api-User-Agent': 'VidPulseStudio/1.0 (keyless local media search)' };
            if (useRange) {
                headers.Range = 'bytes=0-1023';
                headers.Referer = /archive\.org/.test(safe) ? 'https://archive.org/' : 'https://docs.google.com/';
            }
            const response = await fetch(safe, { method: useRange ? 'GET' : 'HEAD', headers,
                signal: controller.signal, redirect: 'follow' });
            if (response.status === 429 && attempt < 2) retry = true;
            else {
                const ok = response.ok && !!checkUrl(response.url);
                if (useRange && response.body && typeof response.body.cancel === 'function') {
                    await response.body.cancel().catch(() => {});
                }
                return ok;
            }
        } catch (e) { return false; }
        finally { clearTimeout(timer); }
        if (retry) await delay(2000 * (attempt + 1));
    }
    return false;
}

function commonsGatewayItem(page, kind, index) {
    const thumbRaw = page && page.thumbnail && checkUrl(String(page.thumbnail.url || '').split('?')[0]);
    if (!thumbRaw) return null;
    const key = String((page && (page.key || page.title)) || '');
    const mime = String((page && page.thumbnail && page.thumbnail.mimetype) || '');
    let url = '';
    if (kind === 'video') {
        if (!/^video\//i.test(mime) && !/\.(webm|mp4)$/i.test(key)) return null;
        url = commonsTranscodeUrl(thumbRaw);
    } else {
        if (!/^image\/(jpe?g|png|webp)$/i.test(mime) && !/\.(jpe?g|png|webp)$/i.test(key)) return null;
        url = checkUrl(thumbRaw.replace(/\/(\d+)px-/, '/960px-'));
    }
    if (!url) return null;
    const title = String((page && page.title) || key).replace(/^File:/, '');
    return {
        id: String((page && page.id) || index + 1),
        provider: 'Wikimedia Commons',
        type: kind === 'video' ? 'video' : 'image',
        url,
        thumbnail: thumbRaw,
        width: Number(page && page.thumbnail && page.thumbnail.width) || 0,
        height: Number(page && page.thumbnail && page.thumbnail.height) || 0,
        title,
        sourcePage: 'https://commons.wikimedia.org/wiki/' + encodeURIComponent(String(page && page.key || key).replace(/ /g, '_')),
        license: 'Wikimedia Commons / see source page',
        attribution: title || 'Wikimedia Commons',
        mime: mime || (kind === 'video' ? 'video/webm' : 'image/jpeg')
    };
}

/** MediaWiki API on en.wikipedia also serves Commons files and is less rate-limited here. */
function wikiCommonsApi(query, kind, limit) {
    const want = Math.min(Math.max(Number(limit) || 4, 1), 30);
    const prefix = kind === 'video' ? 'filetype:video ' : 'filetype:bitmap ';
    return WIKI_COMMONS_API + '?action=query&generator=search&gsrsearch=' + encodeURIComponent(prefix + query) +
        '&gsrnamespace=6&gsrlimit=' + Math.min(want * 4, 30) +
        '&prop=imageinfo&iiprop=url%7Csize%7Cmime&iiurlwidth=960&format=json';
}

function wikiCommonsItems(json, query, kind) {
    const pages = (json && json.query && json.query.pages) || {};
    return Object.values(pages).map((page, index) => {
        const info = ((page && page.imageinfo || [])[0]) || {};
        const thumb = info.thumburl && checkUrl(String(info.thumburl).split('?')[0]);
        const direct = info.url && checkUrl(String(info.url).split('?')[0]);
        if (!thumb && !direct) return null;
        const mime = String(info.mime || '');
        const title = String((page && page.title) || '').replace(/^File:/, '') || String(query);
        let url = '';
        if (kind === 'video') {
            if (!/^video\//i.test(mime) && !/\.(webm|mp4)$/i.test(String(page.title || ''))) return null;
            url = (thumb && commonsTranscodeUrl(thumb)) || direct;
        } else {
            if (!/^image\/(jpe?g|png|webp)$/i.test(mime) && !/\.(jpe?g|png|webp)$/i.test(String(page.title || ''))) return null;
            url = thumb || direct;
        }
        if (!url || !checkUrl(url)) return null;
        return {
            id: String((page && page.pageid) || index + 1),
            provider: 'Wikimedia Commons',
            type: kind === 'video' ? 'video' : 'image',
            url,
            thumbnail: thumb || url,
            width: Number(info.thumbwidth || info.width) || 0,
            height: Number(info.thumbheight || info.height) || 0,
            title,
            sourcePage: 'https://commons.wikimedia.org/wiki/' + encodeURIComponent(String((page && page.title) || title).replace(/ /g, '_')),
            license: 'Wikimedia Commons / see source page',
            attribution: title,
            mime: mime || (kind === 'video' ? 'video/webm' : 'image/jpeg')
        };
    }).filter(Boolean);
}

async function wikiCommonsSearch(query, kind, limit) {
    const want = Math.min(Math.max(Number(limit) || 4, 1), 30);
    const items = wikiCommonsItems(await request(wikiCommonsApi(query, kind, want), { json: true }), query, kind);
    if (!items.length) throw new Error('no usable Commons files');
    if (kind !== 'video') return items.slice(0, want);
    const playable = [];
    for (const item of items) {
        if (await mediaProbe(item.url)) playable.push(item);
        if (playable.length >= want) break;
    }
    if (!playable.length) throw new Error('no playable Commons transcodes');
    return playable.slice(0, want);
}

/** Verified Commons CDN files used only when all search APIs are rate-limited. */
function commonsFallbackItems(query, kind, limit, aspectRatio) {
    const source = kind === 'video' ? COMMONS_FALLBACK.videos : COMMONS_FALLBACK.photos;
    const want = Math.min(Math.max(Number(limit) || 4, 1), source.length);
    const strict = strictAspect(aspectRatio);
    const items = source.map((entry, i) => {
        // The bundled index must obey the same URL allow-list and 16:9
        // contract as live Commons results before it is handed to a caller.
        const url = checkUrl(entry.url);
        if (!url) return null;
        if (strict && !ratioMatches(entry.width, entry.height, '16:9')) return null;
        return {
            id: 'commons-fallback-' + (i + 1),
            provider: 'Wikimedia Commons',
            type: kind === 'video' ? 'video' : 'image',
            url,
            thumbnail: checkUrl(entry.thumbnail || entry.url) || url,
            width: Number(entry.width) || 0,
            height: Number(entry.height) || 0,
            title: entry.title,
            sourcePage: entry.sourcePage,
            license: entry.license || 'Wikimedia Commons / see source page',
            attribution: entry.title,
            degraded: true
        };
    }).filter(Boolean).slice(0, want);
    items.warnings = ['Wikimedia Commons search APIs were rate-limited; used the bundled verified Commons index. Downloads still come from Wikimedia.'];
    return items;
}

/**
 * Commons search with a resilient provider ladder: the MediaWiki API on
 * en.wikipedia serves the same Commons files, then the newer API gateway,
 * then the historical commons.wikimedia.org endpoint for compatibility.
 */
async function commonsSearch(query, kind, limit, aspectRatio) {
    try {
        return await wikiCommonsSearch(query, kind, limit);
    } catch (wikiError) {
        try {
            return await commonsGatewaySearch(query, kind, limit);
        } catch (gatewayError) {
            try {
                const legacyUrl = kind === 'video' ? commonsVideoApi(query, limit) : commonsImageApi(query, limit);
                const items = commonsItems(await request(legacyUrl, { json: true }), query, kind);
                if (!items.length) throw new Error('no legacy results');
                return items;
            } catch (legacyError) {
                return commonsFallbackItems(query, kind, limit, aspectRatio);
            }
        }
    }
}

async function commonsGatewaySearch(query, kind, limit) {
    const prefix = kind === 'video' ? 'filetype:video ' : 'filetype:bitmap ';
    const want = Math.min(Math.max(Number(limit) || 4, 1), 30);
    try {
        // The anonymous gateway is polite-use only; keep calls spaced out.
        const gap = 900 - (Date.now() - lastCommonsGatewayCall);
        if (gap > 0) await delay(gap);
        lastCommonsGatewayCall = Date.now();
        const url = COMMONS_GATEWAY + '/search/page?q=' + encodeURIComponent(prefix + query) +
            '&limit=' + Math.min(want * 4, 30);
        const json = await request(url, { json: true });
        // Static harnesses still feed the legacy shape; keep it working.
        if (json && json.query && json.query.pages) {
            const legacy = commonsItems(json, query, kind);
            if (!legacy.length) throw new Error('no results');
            return legacy;
        }
        const pages = Array.isArray(json && json.pages) ? json.pages : [];
        const candidates = pages.map((page, i) => commonsGatewayItem(page, kind, i)).filter(Boolean);
        if (!candidates.length) throw new Error('no usable files');
        if (kind !== 'video') return candidates.slice(0, want);
        const playable = [];
        for (const item of candidates) {
            if (await mediaProbe(item.url)) playable.push(item);
            if (playable.length >= want) break;
        }
        if (!playable.length) throw new Error('no playable transcodes');
        return playable.slice(0, want);
    } catch (gatewayError) {
        try {
            const legacyUrl = kind === 'video' ? commonsVideoApi(query, want) : commonsImageApi(query, want);
            const items = commonsItems(await request(legacyUrl, { json: true }), query, kind);
            if (!items.length) throw new Error('no legacy results');
            return items;
        } catch (legacyError) {
            throw new Error('Wikimedia Commons: ' + String(gatewayError.message || gatewayError) +
                '; legacy API: ' + String(legacyError.message || legacyError));
        }
    }
}

async function nasaImages(query, limit) {
    const url = 'https://images-api.nasa.gov/search?q=' + encodeURIComponent(query) + '&media_type=image&page_size=' + limit;
    const json = await request(url, { json: true });
    const hits = ((json && json.collection && json.collection.items) || []);
    const items = hits.map((hit, i) => {
        const data = ((hit.data || [])[0]) || {};
        const link = ((hit.links || [])[0]) || {};
        const imageUrl = checkUrl(link.href);
        if (!imageUrl) return null;
        return {
            id: String(data.nasa_id || 'nasa-' + i), provider: 'NASA',
            type: 'image', url: imageUrl, thumbnail: imageUrl,
            width: 0, height: 0, title: String(data.title || query),
            sourcePage: 'https://images.nasa.gov/details/' + encodeURIComponent(String(data.nasa_id || '')),
            license: 'NASA media usage guidelines', attribution: String(data.title || 'NASA')
        };
    }).filter(Boolean);
    if (!items.length) throw new Error('NASA: no results');
    return items;
}

async function archiveVideos(query, limit) {
    const q = '(mediatype:movies) AND (' + query.split(/\s+/).filter(Boolean).slice(0, 5).join(' OR ') + ')';
    const rows = Math.min(Math.max(Number(limit) * 8, 1), 30);
    const searchUrl = 'https://archive.org/advancedsearch.php?q=' + encodeURIComponent(q) +
        '&fl%5B%5D=identifier&fl%5B%5D=title&rows=' + rows + '&page=1&output=json';
    const json = await request(searchUrl, { json: true });
    const docs = ((json && json.response && json.response.docs) || []).slice(0, rows);
    if (!docs.length) throw new Error('Archive.org: no results');
    const items = await Promise.all(docs.map(async (doc) => {
        try {
            const meta = await request('https://archive.org/metadata/' + encodeURIComponent(doc.identifier), { json: true });
            const candidates = (meta.files || [])
                .filter((f) => /\.mp4$/i.test(String(f.name || '')) && Number(f.size) > 10000)
                .sort((a, b) => (Number(a.size) || Infinity) - (Number(b.size) || Infinity));
            const file = candidates[0] || {};
            if (!file.name) return null;
            const url = checkUrl('https://archive.org/download/' + doc.identifier + '/' + file.name);
            if (!url) return null;
            return {
                id: String(doc.identifier), provider: 'Archive.org', type: 'video', url,
                thumbnail: 'https://archive.org/services/img/' + encodeURIComponent(doc.identifier),
                size: Number(file.size) || 0,
                width: Number(file.width) || 0, height: Number(file.height) || 0,
                title: String(doc.title || query), sourcePage: 'https://archive.org/details/' + encodeURIComponent(doc.identifier),
                license: 'See source page for usage rights', attribution: String(doc.title || 'Archive.org')
            };
        } catch (e) { return null; }
    }));
    const usable = items.filter(Boolean).sort((a, b) => (a.size || Infinity) - (b.size || Infinity));
    if (!usable.length) throw new Error('Archive.org: no playable files');
    // Some Archive mirrors answer 401/403 for a file even though the metadata
    // lists it. A tiny ranged GET proves the actual download URL will work.
    const playable = [];
    for (const item of usable) {
        if (await mediaProbe(item.url, true)) playable.push(item);
        if (playable.length >= limit) break;
    }
    if (!playable.length) throw new Error('Archive.org: no reachable files');
    return playable.slice(0, limit);
}

const PROVIDERS = {
    gvids: (query, kind, count, aspectRatio) => Gvids.search(
        query, kind === 'video' ? 'videos' : 'images', count, aspectRatio),
    commons: (query, kind, count, aspectRatio) => commonsSearch(
        query, kind === 'video' ? 'video' : 'photo', count, aspectRatio),
    nasa: (query, kind, count) => nasaImages(query, count),
    archive: (query, kind, count) => archiveVideos(query, count)
};

function providersFor(options, prefs) {
    if (Array.isArray(options.providers) && options.providers.length) return options.providers.filter((p) => PROVIDERS[p]);
    const source = options.source === 'stock_videos' || options.source === 'videos' || options.kind === 'video'
        ? 'stock_videos' : 'stock_images';
    const group = (source === 'stock_videos' ? prefs.stock_videos : prefs.stock_images) || {};
    const fallback = source === 'stock_videos' ? DEFAULT_PREFS.stock_videos : DEFAULT_PREFS.stock_images;
    return Object.keys(fallback).filter((key) => group[key] !== false);
}

function cacheKey(input) {
    return crypto.createHash('sha256').update(JSON.stringify({
        query: input.query, kind: input.kind, count: input.count,
        aspectRatio: input.aspectRatio, providers: (input.providers || []).join(',')
    })).digest('hex').slice(0, 24);
}

function readCache(key) {
    try {
        const parsed = JSON.parse(fs.readFileSync(path.join(cacheDir(), key + '.json'), 'utf8'));
        if (parsed && parsed.schemaVersion >= 2 && Array.isArray(parsed.items)) return parsed.items;
    } catch (e) { /* no cache */ }
    return null;
}

function writeCache(key, items) {
    try { atomicWrite(path.join(cacheDir(), key + '.json'), JSON.stringify({ schemaVersion: 2, items }, null, 2)); }
    catch (e) { /* cache is best-effort */ }
}

/**
 * Stock photo/video search. All enabled providers run in parallel; Google
 * Vids Stock results rank first when relevance is equal.
 */
async function searchStock(options) {
    const opts = options && typeof options === 'object' ? options : {};
    const query = String(opts.query || '').trim();
    if (!query) return { ok: false, code: 'missing-query', error: 'Query is required.', items: [] };
    const kind = opts.kind === 'video' ? 'video' : 'photo';
    const count = Math.min(Math.max(Number(opts.count) || 12, 1), 30);
    const prefs = opts.prefs || getProviderPrefs();
    const enabled = providersFor(opts, prefs);
    if (!enabled.length) {
        return { ok: false, code: 'no-stock-provider', items: [], providers: [],
            error: 'No stock provider selected. Turn one on in Create Video.' };
    }
    const key = cacheKey({ query, kind, count, aspectRatio: opts.aspectRatio, providers: enabled });
    const cached = readCache(key);
    if (cached && cached.length) {
        return { ok: true, items: cached, cached: true, providers: enabled, provider: enabled[0] };
    }
    // Strict 16:9 rejects a share of every provider's results. Ask each
    // provider for a larger pool, then select only frame-compatible assets.
    const candidateCount = strictAspect(opts.aspectRatio) ? Math.min(count * 3, 30) : count;
    const settled = await Promise.allSettled(enabled.map((name) =>
        PROVIDERS[name](query, kind, candidateCount, opts.aspectRatio)));
    const groups = [];
    const warnings = [];
    const succeeded = [];
    settled.forEach((entry, i) => {
        const value = entry.status === 'fulfilled' ? entry.value : null;
        // Commons/NASA/Archive return plain arrays; Google Vids returns {ok, items}.
        const items = Array.isArray(value) ? value : (value && value.items);
        if (items && items.length && (!value || value.ok !== false)) {
            groups.push(items);
            if (Array.isArray(value) && Array.isArray(value.warnings) && value.warnings.length) {
                warnings.push(enabled[i] + ': ' + value.warnings.join('; '));
            }
            succeeded.push(enabled[i]);
        } else {
            const reason = Array.isArray(value) ? 'no results'
                : (value && (value.error || value.warnings)) || (entry.reason && entry.reason.message);
            warnings.push(enabled[i] + ': ' + String(Array.isArray(reason) ? reason.join('; ') : reason || 'no results'));
        }
    });
    const selection = await dedupeAndRank(groups, query, opts.aspectRatio, count);
    const items = selection;
    if (selection.dropped) {
        warnings.push('Skipped ' + selection.dropped + ' stock asset' + (selection.dropped === 1 ? '' : 's') +
            ' that did not match the selected 16:9 frame.');
    }
    if (!items.length) {
        return { ok: false, code: 'no-results', items: [], warnings, providers: succeeded,
            error: 'No stock results found for this search.' };
    }
    writeCache(key, items);
    return { ok: true, items, warnings, providers: succeeded, provider: succeeded[0] };
}

function sceneNumber(scene, index) {
    const raw = scene && (scene.scene_number != null ? scene.scene_number
        : (scene.sceneNumber != null ? scene.sceneNumber : (scene.index != null ? scene.index : scene.number)));
    const n = Number(raw);
    return n > 0 ? n : index + 1;
}

function sceneType(scene) {
    return ['video', 'clip'].indexOf(String((scene && (scene.type || scene.mediaType || scene.scrape_type)) || '').toLowerCase()) >= 0
        ? 'video' : 'image';
}

function assetForScene(scene, index, items, terms, type, preferredProvider) {
    let usable = (items || []).filter((it) => it && it.url);
    let primary = usable[0];
    if (preferredProvider && usable.length > 1) {
        const wanted = String(preferredProvider).toLowerCase();
        const at = usable.findIndex(it => String(it.provider || '').toLowerCase().includes(wanted));
        if (at > 0) {
            primary = usable[at];
            usable = [primary].concat(usable.filter((_, i) => i !== at));
        }
    }
    return {
        scene_number: sceneNumber(scene, index),
        url: primary ? primary.url : '',
        search_terms: terms.slice(),
        alternate_urls: usable.slice(1).map((it) => it.url),
        type,
        provider: primary ? primary.provider : '',
        attribution: primary ? String(primary.attribution || '') : '',
        license: primary ? String(primary.license || '') : '',
        fallback_url: usable[1] ? usable[1].url : undefined
    };
}

/** Scene-level asset lookup used by localPipelineWorker.attachStockMedia. */
async function fetchSceneAssets(input) {
    const opts = input && typeof input === 'object' ? input : {};
    const scenes = Array.isArray(opts.scenes) ? opts.scenes : [];
    const topic = String(opts.topic || '');
    const webProviderLabels = (Array.isArray(opts.providers) ? opts.providers : [])
        .map(p => String(p) === 'google_images' || String(p) === 'google' ? 'Google Images' : 'Bing');
    const aspectRatio = String(opts.aspectRatio || '16:9');
    const prefs = opts.prefs || getProviderPrefs();
    const assets = [];
    for (let i = 0; i < scenes.length; i++) {
        const scene = scenes[i];
        const terms = Array.isArray(scene && scene.search_terms) ? scene.search_terms.slice(0, 4) : [];
        const query = terms.join(' ') || topic || 'scene ' + (i + 1);
        const type = sceneType(scene);
        // Four candidates per scene keep the "3-4 visuals" promise and give
        // the renderer a backup when the first URL fails to download.
        const result = opts.source === 'web'
            ? await searchWeb({
                query, topic, limit: 4, aspectRatio, prefs,
                providers: opts.providers, noStockFallback: opts.noStockFallback
            })
            : await searchStock({ query, kind: type, count: 4, aspectRatio, source: opts.source, prefs, providers: opts.providers });
        const preferred = opts.noStockFallback === true && webProviderLabels.length
            ? webProviderLabels[i % webProviderLabels.length] : '';
        assets.push(assetForScene(scene, i, result.items, terms, type, preferred));
    }
    return { ok: true, assets };
}

/** Keyless https download into an app-owned folder. */
async function download(options) {
    const opts = options && typeof options === 'object' ? options : {};
    const url = checkUrl(opts.url);
    if (!url) return { ok: false, code: 'invalid-url', error: 'Only allow-listed https media URLs can be downloaded.' };
    const dest = path.resolve(String(opts.dest || ''));
    const roots = [userDataDir(), path.join(userDataDir(), 'temp')];
    try {
        const config = require('../../config');
        roots.push(config.paths.temp, config.paths.output);
    } catch (e) { /* config unavailable in a harness */ }
    const inside = roots.filter(Boolean).some((root) => {
        const rel = path.relative(path.resolve(root), dest);
        return rel && rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel);
    });
    if (!inside) return { ok: false, code: 'invalid-dest', error: 'Destination must be inside an app-owned folder.' };

    const downloadTimeout = opts.type === 'video' ? 60000 : 30000;
    let lastError = 'unknown download error';
    let activeUrl = url;
    // Wikimedia CDN can answer 429 under bursty anonymous traffic. Retry with
    // bounded backoff, switching to the mirror CDN host when applicable.
    for (let attempt = 0; attempt < 3; attempt++) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), downloadTimeout);
        let retry = false;
        try {
            const headers = {
                'User-Agent': UA,
                'Api-User-Agent': 'VidPulseStudio/1.0 (keyless local media download)'
            };
            if (/googleusercontent|googlevideo|gstatic|tenor/.test(activeUrl)) headers.Referer = 'https://docs.google.com/';
            if (/archive\.org/.test(activeUrl)) headers.Referer = 'https://archive.org/';
            const response = await fetch(activeUrl, { headers, signal: controller.signal, redirect: 'follow' });
            if (response.status === 429 && attempt < 2) {
                lastError = 'HTTP 429';
                retry = true;
            } else {
                if (!response.ok) throw new Error('HTTP ' + response.status);
                // Re-check AFTER redirects so an allow-listed URL cannot bounce to an arbitrary host.
                if (!checkUrl(response.url)) throw new Error('Redirect host blocked');
                const buffer = Buffer.from(await response.arrayBuffer());
                const min = opts.type === 'video' ? 10000 : 2000;
                if (buffer.length < min) return { ok: false, code: 'file-too-small', error: 'The downloaded media was empty.' };
                // A 200 HTML/text error page is not media. Validate the real
                // container signature before writing; callers that do not
                // declare a type keep the previous behaviour.
                const want = opts.type === 'video' ? 'video'
                    : (opts.type === 'image' || opts.type === 'photo' ? 'image' : '');
                if (want && magicByteKind(buffer) !== want) {
                    return { ok: false, code: 'wrong-media-type',
                        error: 'The downloaded file was not a valid ' + want + ' (unexpected file signature).' };
                }
                atomicWrite(dest, buffer);
                if (opts.attribution) {
                    atomicWrite(path.join(path.dirname(dest), 'attribution.json'), JSON.stringify({
                        schemaVersion: 1, file: path.basename(dest), sourceUrl: url,
                        attribution: String(opts.attribution), license: String(opts.license || ''),
                        provider: String(opts.provider || ''), downloadedAt: new Date().toISOString()
                    }, null, 2));
                }
                return { ok: true, path: dest };
            }
        } catch (e) {
            lastError = String(e.message || e);
            if (/HTTP 429/.test(lastError) && attempt < 2) retry = true;
            else return { ok: false, code: 'download-failed', error: lastError };
        } finally { clearTimeout(timer); }
        if (retry) {
            await delay(2000 * (attempt + 1));
            activeUrl = alternateWikimediaHost(activeUrl);
        }
    }
    return { ok: false, code: 'download-failed', error: lastError };
}

module.exports = {
    getProviderPrefs, saveProviderPrefs, searchWeb, searchStock,
    fetchSceneAssets, download, parseGoogleImages, DEFAULT_PREFS, checkUrl,
    _commonsFallbackItems: commonsFallbackItems,
    // Test hooks for the aspect-ratio contract (no behaviour change).
    _parseImageSize: parseImageSize,
    _ratioMatches: ratioMatches,
    _itemMatchesAspect: itemMatchesAspect,
    _dedupeAndRank: dedupeAndRank
};
