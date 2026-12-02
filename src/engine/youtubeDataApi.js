/**
 * VidPulse Desktop - YouTube Data API v3 channel lookup (ROUND 40).
 *
 * Main-process only. Given a public channel handle or channel id and a
 * user-supplied API key, calls channels.list and returns a small, sanitized
 * identity object. The key is used only as a query parameter on the outbound
 * request; it is never logged, returned, or included in any error message.
 */
'use strict';

const axios = require('axios');

const ENDPOINT = process.env.VIDPULSE_YT_DATA_ENDPOINT
    || 'https://www.googleapis.com/youtube/v3/channels';
const SEARCH_ENDPOINT = process.env.VIDPULSE_YT_DATA_SEARCH_ENDPOINT
    || 'https://www.googleapis.com/youtube/v3/search';
const VIDEOS_ENDPOINT = process.env.VIDPULSE_YT_DATA_VIDEOS_ENDPOINT
    || 'https://www.googleapis.com/youtube/v3/videos';
const TIMEOUT_MS = 20000;
const PARTS = 'snippet,statistics,contentDetails';
// A stable, public, long-lived channel used only to validate that a key works.
const TEST_HANDLE = '@YouTube';

/** Normalize a user-supplied channel reference to { type, value }. */
function normalizeSource(source) {
    if (typeof source !== 'string') return { type: 'invalid', value: null };
    let value = source.trim();
    if (!value || value.length > 300) return { type: 'invalid', value: null };

    // Canonical channel id: "UC" followed by 22 base64url characters.
    let m = value.match(/^UC[A-Za-z0-9_-]{22}$/);
    if (m) return { type: 'id', value };

    // Full or protocol-relative youtube.com URLs (including trailing path/query).
    m = value.match(/(?:https?:\/\/)?(?:www\.)?youtube\.com\/@([A-Za-z0-9._-]+)/i);
    if (m) return { type: 'handle', value: '@' + m[1] };

    // Channel-id URL, e.g. youtube.com/channel/UC....
    m = value.match(/(?:https?:\/\/)?(?:www\.)?youtube\.com\/channel\/(UC[A-Za-z0-9_-]{22})/i);
    if (m) return { type: 'id', value: m[1] };

    // Plain handle.
    if (/^@[A-Za-z0-9._-]+$/.test(value)) return { type: 'handle', value };

    return { type: 'invalid', value: null };
}

/** YouTube returns HTML-escaped titles/descriptions; keep them display-ready. */
function decodeText(value) {
    if (typeof value !== 'string') return '';
    return value
        .replace(/&#(?:x27|39);/gi, "'")
        .replace(/&quot;/gi, '"')
        .replace(/&lt;/gi, '<')
        .replace(/&gt;/gi, '>')
        .replace(/&amp;/gi, '&')
        .replace(/&#(\d+);/g, (match, code) => String.fromCharCode(Number(code)));
}

/** Only these fields ever leave this module. */
function sanitizeChannel(item) {
    const snippet = (item && item.snippet) || {};
    const stats = (item && item.statistics) || {};
    const thumbs = snippet.thumbnails || {};
    const thumb = thumbs.high || thumbs.medium || thumbs.default || {};
    const custom = typeof snippet.customUrl === 'string' ? snippet.customUrl.replace(/^@/, '') : '';
    return {
        id: typeof item.id === 'string' ? item.id : '',
        title: decodeText(snippet.title),
        handle: custom ? '@' + decodeText(custom) : '',
        description: decodeText(snippet.description),
        subscribers: stats.subscriberCount === undefined || stats.subscriberCount === null ? '' : String(stats.subscriberCount),
        videoCount: stats.videoCount === undefined || stats.videoCount === null ? '' : String(stats.videoCount),
        thumbnail: typeof thumb.url === 'string' ? thumb.url : '',
        publishedAt: typeof snippet.publishedAt === 'string' ? snippet.publishedAt : ''
    };
}

/** Map an axios failure to a renderer-safe code and a fixed (no-key) message. */
function transportError(err) {
    const status = err && err.response && err.response.status;
    if (status === 403) return { ok: false, code: 'quota', error: 'YouTube API quota or access was denied (HTTP 403).' };
    if (status === 400 || status === 401) return { ok: false, code: 'auth', error: 'YouTube rejected the API key (HTTP ' + status + ').' };
    if (status === 404) return { ok: false, code: 'not-found', error: 'No public channel was found for that handle or id.' };
    if (status) return { ok: false, code: 'error', error: 'YouTube request failed (HTTP ' + status + ').' };
    return { ok: false, code: 'network', error: 'Could not reach the YouTube Data API. Check your network connection.' };
}

/** Raw channels.list call. Never returns the key or the axios error object. */
async function callChannelsList(key, selector) {
    if (!key || typeof key !== 'string' || !key.trim()) {
        return { ok: false, code: 'missing', error: 'No YouTube Data API key is saved.' };
    }
    let response;
    try {
        response = await axios.get(ENDPOINT, {
            params: Object.assign({ part: PARTS, key: key.trim() }, selector),
            timeout: TIMEOUT_MS,
            // Keep the response small and never echo request config in errors.
            validateStatus: () => true
        });
    } catch (err) {
        return transportError(err);
    }

    const status = response && response.status;
    if (status && status >= 400) {
        return transportError({ response: { status } });
    }
    const items = response && response.data && Array.isArray(response.data.items)
        ? response.data.items : [];
    if (!items.length) return { ok: false, code: 'not-found', error: 'No public channel was found for that handle or id.' };
    return { ok: true, channel: sanitizeChannel(items[0]) };
}

/**
 * Look up a public channel by handle or id.
 * @returns {Promise<{ok:boolean, channel?:object, code?:string, error?:string}>}
 */
async function lookupChannel(source, key) {
    const normalized = normalizeSource(source);
    if (normalized.type === 'invalid') {
        return { ok: false, code: 'invalid-source', error: 'Enter a @handle, a youtube.com/@handle URL, or a UC channel id.' };
    }
    const selector = normalized.type === 'handle'
        ? { forHandle: normalized.value }
        : { id: normalized.value };
    return await callChannelsList(key, selector);
}

/** A recent public video carries only ids, title, date and thumbnail URLs. */
function sanitizeVideo(item) {
    const snippet = (item && item.snippet) || {};
    const id = (item && item.id && typeof item.id.videoId === 'string') ? item.id.videoId : '';
    const thumbs = snippet.thumbnails || {};
    const pick = (name) => {
        const t = thumbs[name];
        return t && typeof t.url === 'string' ? t.url : '';
    };
    return {
        id,
        title: decodeText(snippet.title),
        publishedAt: typeof snippet.publishedAt === 'string' ? snippet.publishedAt : '',
        thumbnail: pick('high') || pick('medium') || pick('default'),
        thumbnailMedium: pick('medium') || pick('default')
    };
}

/**
 * ROUND 43: list a channel's most recent public videos for competitor-thumbnail
 * analysis. The key is used only as a query parameter and never returned.
 * @returns {Promise<{ok:boolean, channel?:object, videos?:array, code?:string, error?:string}>}
 */
async function listRecentVideos(source, key, limit, knownChannelId) {
    if (!key || typeof key !== 'string' || !key.trim()) {
        return { ok: false, code: 'missing', error: 'No YouTube Data API key is saved.' };
    }
    // `fetchResearchContext` already resolved the identity; reuse it instead of
    // spending a second channels.list call on every analysis.
    const identity = knownChannelId
        ? { ok: true, channel: { id: knownChannelId } }
        : await lookupChannel(source, key);
    if (!identity.ok) return identity;
    const count = Math.max(1, Math.min(15, Number(limit) > 0 ? Number(limit) : 9));
    let response;
    try {
        response = await axios.get(SEARCH_ENDPOINT, {
            params: {
                part: 'snippet', channelId: identity.channel.id, order: 'date',
                maxResults: count, type: 'video', key: key.trim()
            },
            timeout: TIMEOUT_MS,
            validateStatus: () => true
        });
    } catch (err) {
        return transportError(err);
    }
    const status = response && response.status;
    if (status && status >= 400) return transportError({ response: { status } });
    const items = response && response.data && Array.isArray(response.data.items)
        ? response.data.items : [];
    return {
        ok: true,
        channel: identity.channel,
        videos: items.map(sanitizeVideo).filter((v) => v.id && v.title)
    };
}

/** ISO-8601 duration (PT1H2M3S) -> seconds; null when absent/hostile. */
function parseDurationSeconds(value) {
    if (typeof value !== 'string') return null;
    const m = /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/i.exec(value);
    if (!m) return null;
    const seconds = (Number(m[1] || 0) * 86400) + (Number(m[2] || 0) * 3600)
        + (Number(m[3] || 0) * 60) + Number(m[4] || 0);
    return Number.isFinite(seconds) && seconds >= 0 ? Math.round(seconds) : null;
}

/** Optional integers from videos.list: null means not supplied, never zero. */
function optionalInt(value) {
    if (value === undefined || value === null || value === '') return null;
    const n = Number(value);
    return Number.isFinite(n) && n >= 0 ? Math.round(n) : null;
}

/**
 * ROUND 59: enrich search.list rows with real public statistics from
 * videos.list. Never sends the key anywhere except the query parameter, never
 * returns it, and never fails research when this optional call fails: callers
 * receive the original rows plus a typed `statsUnavailable` marker.
 */
async function enrichVideosWithStats(key, videos) {
    const rows = Array.isArray(videos) ? videos.slice() : [];
    const ids = rows.map(v => v && v.id).filter(id => typeof id === 'string' && /^[A-Za-z0-9_-]{6,120}$/.test(id));
    if (!ids.length) return { ok: false, code: 'no-video-ids', videos: rows };
    const byId = new Map();
    for (let start = 0; start < ids.length; start += 50) {
        let response;
        try {
            response = await axios.get(VIDEOS_ENDPOINT, {
                params: {
                    part: 'snippet,contentDetails,statistics',
                    id: ids.slice(start, start + 50).join(','),
                    key: key.trim()
                },
                timeout: TIMEOUT_MS,
                validateStatus: () => true
            });
        } catch (err) {
            const failure = transportError(err);
            return { ok: false, code: failure.code, videos: rows };
        }
        const status = response && response.status;
        if (status && status >= 400) {
            const failure = transportError({ response: { status } });
            return { ok: false, code: failure.code, videos: rows };
        }
        const items = response && response.data && Array.isArray(response.data.items)
            ? response.data.items : [];
        items.forEach(item => {
            if (!item || typeof item.id !== 'string') return;
            const snippet = item.snippet || {};
            const details = item.contentDetails || {};
            const stats = item.statistics || {};
            const thumbs = snippet.thumbnails || {};
            const thumb = thumbs.maxres || thumbs.standard || thumbs.high || thumbs.default || {};
            byId.set(item.id, {
                viewCount: optionalInt(stats.viewCount),
                likeCount: optionalInt(stats.likeCount),
                commentCount: optionalInt(stats.commentCount),
                durationSeconds: parseDurationSeconds(details.duration),
                publishedAt: typeof snippet.publishedAt === 'string' ? snippet.publishedAt : '',
                description: decodeText(snippet.description),
                tags: Array.isArray(snippet.tags) ? snippet.tags.slice(0, 30).map(t => decodeText(String(t)).slice(0, 200)) : [],
                categoryId: typeof snippet.categoryId === 'string' ? snippet.categoryId.slice(0, 20) : '',
                thumbnailUrl: typeof thumb.url === 'string' ? thumb.url : '',
                url: 'https://www.youtube.com/watch?v=' + item.id
            });
        });
    }
    if (!byId.size) return { ok: false, code: 'no-video-details', videos: rows };
    const enriched = rows.map(video => {
        if (!video || typeof video.id !== 'string' || !byId.has(video.id)) return video;
        const detail = byId.get(video.id);
        return Object.assign({}, video, detail, {
            publishedAt: detail.publishedAt || video.publishedAt || '',
            thumbnailUrl: detail.thumbnailUrl || video.thumbnail || '',
            url: detail.url || video.url || ''
        });
    });
    return { ok: true, videos: enriched, enriched: byId.size };
}

/**
 * Validate a stored key against a stable public channel.
 * @returns {Promise<{ok:boolean, status:string, error?:string, channel?:object}>}
 */
async function testKey(key) {
    if (!key || typeof key !== 'string' || !key.trim()) {
        return { ok: false, status: 'missing', error: 'No YouTube Data API key is saved.' };
    }
    const r = await callChannelsList(key, { forHandle: TEST_HANDLE });
    if (r.ok) return { ok: true, status: 'ok', channel: r.channel };
    const statusMap = { quota: 'quota', auth: 'auth', network: 'network', missing: 'missing' };
    return { ok: false, status: statusMap[r.code] || 'error', error: r.error };
}

/**
 * ROUND 48: the complete, renderer-safe research context for Autopilot.
 * Both calls use the saved key in main process; no key or raw error object is
 * returned. A failure is propagated as a typed code so the chain can fail the
 * research stage instead of silently completing with fabricated data.
 * ROUND 56: `limit` is the number of recent uploads to study (1..15,
 * default 9); the Data API caps search.list at 15 results.
 */
async function fetchResearchContext(source, key, limit) {
    if (!key || typeof key !== 'string' || !key.trim()) {
        return { ok: false, code: 'missing', error: 'No YouTube Data API key is saved.' };
    }
    const identity = await lookupChannel(source, key);
    if (!identity.ok) return identity;
    const count = Math.max(1, Math.min(15, Number(limit) > 0 ? Math.round(Number(limit)) : 9));
    const recent = await listRecentVideos(source, key, count, identity.channel.id);
    if (!recent.ok) return recent;
    const baseVideos = Array.isArray(recent.videos) ? recent.videos : [];
    const stats = await enrichVideosWithStats(key, baseVideos);
    return {
        ok: true,
        channelIdentity: identity.channel,
        recentVideos: stats.videos || baseVideos,
        statsUnavailable: !stats.ok,
        statsErrorCode: stats.ok ? null : String(stats.code || 'stats-unavailable').slice(0, 60)
    };
}

/**
 * ROUND 49: real captions for the videos discovered with the saved YouTube
 * Data API key. The Data API does not expose transcript text, so the existing
 * verified yt-dlp helper is used only to read public VTT captions. No audio or
 * video is downloaded and no key is sent to yt-dlp.
 */
async function fetchTranscriptsWithYtDlp(key, videos, limit) {
    if (!key || typeof key !== 'string' || !key.trim()) {
        return { ok: false, code: 'missing', error: 'No YouTube Data API key is saved.' };
    }
    const rows = Array.isArray(videos) ? videos.filter(v => v && v.id) : [];
    if (!rows.length) return { ok: false, code: 'no-videos', error: 'No video ids were returned for transcript research.' };
    const crypto = require('crypto');
    const fs = require('fs');
    const os = require('os');
    const path = require('path');
    const config = require('../../config');
    const NicheCopier = require('./nicheCopier');
    const count = Math.max(1, Math.min(Number(limit) || 3, rows.length, 5));
    const out = [];
    const errors = [];
    for (const video of rows.slice(0, count)) {
        const workDir = path.join(config.paths.temp || os.tmpdir(),
            'autopilot-transcript-' + crypto.randomBytes(6).toString('hex'));
        try {
            fs.mkdirSync(workDir, { recursive: true });
            const url = 'https://www.youtube.com/watch?v=' + encodeURIComponent(video.id);
            const got = await NicheCopier.infoAndSubs(url, workDir);
            const text = String((got && got.transcript) || '').replace(/\s+/g, ' ').trim();
            if (text.length < 200) {
                errors.push(String(video.title || video.id).slice(0, 80) + ' has no public captions');
                continue;
            }
            out.push({
                id: 'tr-' + video.id,
                videoId: String(video.id),
                title: String(video.title || (got && got.meta && got.meta.title) || '').slice(0, 300),
                text: text.slice(0, 24000),
                language: String((got && got.meta && got.meta.language) || 'en').slice(0, 40),
                status: 'ready',
                source: 'yt-dlp-vtt',
                createdAt: new Date().toISOString()
            });
        } catch (err) {
            errors.push(String(err && err.message || err).slice(0, 160));
        } finally {
            try { fs.rmSync(workDir, { recursive: true, force: true }); } catch (_) {}
        }
    }
    if (!out.length) {
        return { ok: false, code: 'transcripts-unavailable',
            error: 'Public captions could not be read for the researched videos. ' + errors.slice(0, 2).join('; ') };
    }
    return { ok: true, transcripts: out, tool: 'yt-dlp-vtt', skipped: errors.length };
}

/**
 * YouTube identity + videos + real captions, all produced from the saved key
 * context. Composed from fetchResearchContext (default 9 videos) and
 * fetchTranscriptsWithYtDlp (`limit` = caption count, default 3); a failure in
 * either step is returned as that step's typed code.
 */
async function fetchResearchContextWithTranscripts(source, key, limit) {
    const context = await module.exports.fetchResearchContext(source, key);
    if (!context.ok) return context;
    const transcripts = await module.exports.fetchTranscriptsWithYtDlp(
        key, context.recentVideos, limit === undefined ? 3 : limit);
    if (!transcripts.ok) return transcripts;
    return Object.assign({}, context, {
        ok: true,
        transcripts: transcripts.transcripts,
        transcriptTool: transcripts.tool,
        transcriptsSkipped: transcripts.skipped || 0
    });
}

module.exports = { normalizeSource, lookupChannel, listRecentVideos, parseDurationSeconds,
    optionalInt, enrichVideosWithStats, testKey, fetchResearchContext,
    fetchTranscriptsWithYtDlp, fetchResearchContextWithTranscripts };
