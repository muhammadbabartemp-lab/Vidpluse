/**
 * VidPulse AI Desktop - Autopilot Control Room engine.
 * Local-only, deterministic transformations over one persisted state object.
 * The IPC builder injects an emitter via setEmitter(fn); no Electron API here.
 */
'use strict';
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const Store = require('./autopilotStore');
const Quality = require('./autopilotQuality');
/* ROUND 62: the UI previews handles with the same canonical helper the engine
   must use when persisting children, so accented names cannot drift. */
const CDI = require('../app/assets/js/channel-draft-intelligence.js');

const SCHEMA_VERSION = Store.SCHEMA_VERSION;
let state = Store.load();
let emitter = null;
// ROUND 40: the main process injects the real job queue so a test-mode run
// produces an MP4 instead of only a display job. No Electron API lives here.
let jobQueue = null;
// ROUND 62: the main process injects a plain Google Flow thumbnail renderer.
// The engine only holds the function; no Electron, network call or secret is
// ever passed through this boundary.
let thumbnailImageGenerator = null;
function setThumbnailImageGenerator(fn) {
    thumbnailImageGenerator = typeof fn === 'function' ? fn : null;
}
/** Pure packaging intelligence is loaded lazily so plain-Node QA can stub it. */
function loadThumbnailIntelligence() {
    try {
        const mod = require('../app/assets/js/thumbnail-template-intelligence.js');
        return mod && typeof mod.deriveShelf === 'function' ? mod : null;
    } catch (e) {
        return null;
    }
}

const STOP = new Set(('a about after again against all an and are as at before being but by could did do does ' +
    'for from get has have how into is it its more most much new not of on one or our over own same she should ' +
    'some such than that the their them then there these they this those through to under up us was were what ' +
    'when where which while who why with would you your http https www youtube youtu com channel channels ' +
    'video videos shorts playlists featured watch').split(' '));
const EMOTION = ['betrayal', 'collapse', 'death', 'destroyed', 'fear', 'forgotten', 'hidden', 'last',
    'lost', 'mystery', 'secret', 'truth', 'untold'];
const TITLE_PATTERNS = [
    'Why {S} Changed Everything', 'How {S} Really Works', 'The Untold Story Behind {S}',
    '{S}: What Most People Miss', 'The Last Days of {S}', 'What {S} Reveals About Power',
    'The Hidden Truth About {S}', '{S} Explained',
];
const SLICES = ['the forgotten chapter', 'one decisive moment', 'what experts miss', 'the first 24 hours',
    'the untold details', 'a turning point', 'the human cost', 'the overlooked evidence',
    'how it really began', 'the final outcome'];
const MARKETS = ['space exploration', 'ancient history', 'modern finance', 'true crime', 'professional sport',
    'medicine', 'technology', 'the natural world', 'cinema', 'education', 'engineering', 'food history'];
const AUDIENCES = ['long-time followers', 'newcomers to the subject', 'busy professionals', 'curious students',
    'fans of deep documentaries', 'viewers who want the full story'];
const SUFFIXES = ['Files', 'Uncovered', 'Chronicles', 'Explained', 'Archive', 'Stories', 'Reports',
    'Vault', 'Focus', 'Journal', 'Weekly', 'Now'];
const STYLE_KEYWORDS = [
    ['vintage', ['history', 'historical', 'ancient', 'empire', 'war', 'medieval', 'mystery', 'crime', 'archival', 'vintage', 'kingdom', 'dynasty']],
    ['cinematic', ['emotion', 'emotional', 'story', 'storytelling', 'biography', 'life', 'inspire', 'travel', 'cinematic', 'drama', 'journey']],
    ['data', ['data', 'finance', 'business', 'tech', 'technology', 'ai', 'science', 'economy', 'market', 'statistics', 'numbers', 'space']],
    ['paper', ['study', 'notes', 'education', 'exam', 'learn', 'tutorial', 'diary', 'journal', 'school', 'paper']],
    ['clean', ['news', 'health', 'review', 'modern', 'minimal', 'commentary', 'analysis', 'explained', 'daily', 'podcast']],
];

/* Every visual style the UI can send. `auto` means "let the keyword scorer
   decide"; `documentary` is a real style that has no keyword family above, so
   it can only ever arrive from an explicit choice and must survive. */
const STYLE_WORDS = ['auto', 'documentary', 'clean', 'vintage', 'cinematic', 'data', 'paper'];

// ---------------------------------------------------------------- utilities

function plain(value) { return Store.plain(value); }
function obj(value) { return value && typeof value === 'object' && !Array.isArray(value) ? value : {}; }
function arr(value) { return Array.isArray(value) ? value : []; }
function str(value, max) {
    const text = String(value === undefined || value === null ? '' : value).trim();
    return typeof max === 'number' ? text.slice(0, max) : text;
}
function int(value, fallback, min, max) {
    const n = Number(value);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, Math.round(n)));
}
function bool(value, fallback) { return typeof value === 'boolean' ? value : fallback; }
function ok(extra) { return Object.assign({ ok: true }, plain(extra || {})); }
function fail(code, message, extra) {
    return Object.assign({ ok: false, error: String(message || code), code: String(code || 'failed') }, plain(extra || {}));
}
function hashInt(value, mod) {
    return parseInt(crypto.createHash('sha1').update(String(value)).digest('hex').slice(0, 8), 16) % Math.max(1, mod);
}
function nextId(prefix, key, list) {
    return `${prefix}-${crypto.createHash('sha1').update(`${prefix}|${key}|${arr(list).length}`)
        .digest('hex').slice(0, 10)}`;
}
function now() { return new Date().toISOString(); }
function today() { return now().slice(0, 10); }
function titleCase(text) {
    return String(text || '').replace(/([a-z])([A-Z])/g, '$1 $2')
        .replace(/\b[a-z]/g, c => c.toUpperCase()).replace(/\s+/g, ' ').trim();
}
function slug(text) {
    return String(text || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50);
}
function words(text) {
    return String(text || '').toLowerCase().match(/[a-z][a-z'-]{2,}/g) || [];
}
function topicWords(text, max) {
    const counts = new Map();
    for (const word of words(text)) {
        if (STOP.has(word) || word.length < 3) continue;
        counts.set(word, (counts.get(word) || 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .slice(0, max || 8).map(entry => entry[0]);
}
function topicOverlap(a, b) {
    const first = new Set(words(a)), second = new Set(words(b));
    if (!first.size || !second.size) return 0;
    let shared = 0;
    for (const word of first) if (second.has(word)) shared++;
    return shared / new Set([...first, ...second]).size;
}
function channelSource(channel) {
    return str(channel.source || channel.url || channel.name || channel.handle);
}
/** Human-readable text extracted from a URL / @handle, without host noise. */
function sourceText(source) {
    const raw = channelSource({ source });
    const match = raw.match(/^https?:\/\/[^\/]+\/@?([^/?#]+)/i);
    const cleaned = (match ? match[1] : raw).replace(/^@/, '').replace(/[-_]+/g, ' ')
        .replace(/([a-z])([A-Z])/g, '$1 $2').replace(/\s+/g, ' ').trim();
    return cleaned || raw;
}
function findChannel(id) {
    for (const channel of arr(state.channels)) {
        if (String(channel.id) === String(id)) return channel;
        const child = arr(channel.children).find(c => String(c.id) === String(id));
        if (child) return child;
    }
    return null;
}
/** Parents and their children, in display order; every action below accepts either id. */
function allChannels() {
    const rows = [];
    for (const channel of arr(state.channels)) {
        rows.push(channel);
        for (const child of arr(channel.children)) rows.push(child);
    }
    return rows;
}
function audienceFrom(notes, subject) {
    const found = topicWords(notes, 3).map(titleCase);
    return found.length ? `viewers interested in ${found.slice(0, 2).join(' and ')}` :
        AUDIENCES[hashInt(subject, AUDIENCES.length)];
}
function suggestStyle(text) {
    const hay = ` ${String(text || '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ')} `;
    let best = 'clean', hits = 0;
    for (const [style, keywords] of STYLE_KEYWORDS) {
        const count = keywords.filter(word => hay.includes(` ${word} `)).length;
        if (count > hits) { best = style; hits = count; }
    }
    return best;
}
function subjectOf(channel) {
    const research = arr(channel.research)[0] || {};
    const topics = arr(research.topics);
    const angle = obj(channel.niche).name;
    return titleCase(str(angle || (topics[0] || channel.name), 80)) || 'The subject';
}

// ------------------------------------------------------------- eventing

function emit(type, payload) {
    try { if (typeof emitter === 'function') emitter(type, plain(payload)); } catch (e) { /* UI is optional */ }
}
function emitLog(message, level, channelId) {
    const entry = { message: str(message, 1000), level: str(level || 'info', 20), at: now(), channelId: channelId || null };
    emit('log', entry);
}
function emitState() { emit('state', getState()); }
function emitRun() {
    emit('run', {
        status: state.run.status, progress: state.run.progress,
        startedAt: state.run.startedAt, finishedAt: state.run.finishedAt,
    });
}
function persist(message, level, channelId) {
    state = Store.save(state);
    if (message) emitLog(message, level, channelId);
    emitState();
    return state;
}
function getState() { return plain(state); }
function setEmitter(fn) { emitter = typeof fn === 'function' ? fn : null; return true; }
/** Inject the main-process queue ({ enqueue(payload) -> { id } }). Returns whether it is usable. */
function setJobQueue(queue) {
    jobQueue = queue && typeof queue.enqueue === 'function' ? queue : null;
    return !!jobQueue;
}

// ------------------------------------------------- ROUND 40 test-mode render

const TEST_WEB_PROVIDERS = ['bing', 'google_images'];
/** Only Bing and Google Images are valid for this run; keep the caller's order. */
function normalizeWebProviders(value) {
    // Never pass `str` directly to .map(): its second parameter is a max length,
    // so Array.map() would supply the index and truncate/empty every provider.
    const chosen = (Array.isArray(value) ? value : [])
        .map(v => str(v)).filter(v => TEST_WEB_PROVIDERS.includes(v));
    const unique = [...new Set(chosen)];
    return unique.length ? unique : TEST_WEB_PROVIDERS.slice();
}
/** Deterministic ~85-92 word narration for a 30-second test render. */
function buildTestScript(idea, channel) {
    const subject = str(idea.title) || str(channel.name) || 'this story';
    const detail = str(idea.summary) || `the real story behind ${subject}`;
    const source = str(channel.name) || 'this channel';
    const parts = [
        `What if everything you thought you knew about ${subject} was only half the story?`,
        `This is ${source}, and in the next thirty seconds we look at ${detail}.`,
        'The details most people skip are the ones that change how the whole picture makes sense.',
        'We start at the beginning, follow the turning point, and end with what it all means today.',
        'Why did it happen, and who paid the price? Those answers are buried in the small moments.',
        'The record shows a different order of events once you put the pieces side by side.',
        'Stay with me until the end, because the last detail is the one nobody talks about.',
    ];
    const filler = 'Look closer at the evidence and the outcome feels completely different.';
    const count = () => parts.join(' ').match(/[A-Za-z][A-Za-z'-]*/g).length;
    let guard = 0;
    while (count() < 84 && guard++ < 8) parts.splice(parts.length - 1, 0, filler);
    const words = parts.join(' ').split(/\s+/);
    return words.length > 92 ? `${words.slice(0, 92).join(' ').replace(/[,;:]$/, '')}.` : parts.join(' ');
}
/** The concrete 30-second payload sent to the real render queue in test mode. */
/** Source-sampler controls recorded on the channel ride into every render job. */
function templateStylePayload(channel) {
    const template = obj(channel && channel.template);
    const brand = obj(channel && channel.brand);
    return {
        template_style: str(channel && (channel.templateStyle || brand.templateStyle), 80) || 'auto',
        template_strength: str(template.templateStrength, 40) || 'medium',
        template_favorites: Array.isArray(template.templateFavorites)
            ? template.templateFavorites.map(v => str(v, 80)).filter(Boolean).slice(0, 80) : [],
        retention_templates_enabled: template.retentionTemplatesEnabled === true
    };
}

function buildTestRenderPayload(channel, idea) {
    const template = obj(channel.template);
    const title = str(idea.title, 300) || str(channel.name, 300) || 'Autopilot test video';
    return {
        script_type: 'script',
        user_script: buildTestScript(idea, channel),
        title,
        topic: title,
        channel_name: str(channel.name, 200),
        video_length: 30,
        image_source: 'web',
        web_image_providers: normalizeWebProviders(channel.webProviders ||
            (channel.template && channel.template.webProviders)),
        noStockFallback: true,
        aspect_ratio: ['16:9', '9:16', '1:1'].includes(channel.aspectRatio) ? channel.aspectRatio : '16:9',
        shot_templates_enabled: template.shotTemplatesEnabled === true,
        ...templateStylePayload(channel),
        ai_motion_enabled: channel.aiMotionEnabled === true,
        voice_id: str(channel.voiceId || channel.voice, 200) || null,
        // ROUND 43: competitor-informed thumbnail direction rides with the job.
        thumbnail_template: channel.thumbnailTemplate && typeof channel.thumbnailTemplate === 'object'
            ? plain(channel.thumbnailTemplate) : null,
        thumbnail_prompt: str(channel.thumbnailPrompt, 1800) || null,
        thumbnail_reference: str(channel.thumbnailReference, 1000) || null,
        autopilotTestMode: true,
        autopilotChannelId: String(channel.id),
        autopilotIdeaId: String(idea.id || ''),
    };
}
/** Quality report stored on the display job; thumbnail is finalized by the worker. */
function buildRunQuality(idea, payload) {
    return {
        idea: Quality.checkIdea({ title: idea.title, summary: idea.summary }),
        script: Quality.checkScript({ text: payload.user_script, video_length: payload.video_length }),
        metadata: Quality.checkMetadata({ title: payload.title, description: idea.summary || payload.topic }),
        // The thumbnail does not exist until the render worker finishes. Mark it
        // pending instead of scoring a zero/failure the UI will never refresh.
        thumbnail: { score: null, status: 'pending', issues: ['Thumbnail is generated during rendering.'] },
    };
}

// ------------------------------------------- research evidence helpers (R59)

const PKT_DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function firstDefined(...values) {
    for (const value of values) if (value !== undefined && value !== null) return value;
    return null;
}
function optionalMetric(value) {
    if (value === undefined || value === null || value === '') return null;
    const n = Number(value);
    return Number.isFinite(n) && n >= 0 ? n : null;
}
function videoIdentity(video) {
    return str(firstDefined(video && video.id, video && video.videoId, video && video.video_id), 160);
}
function normalizeResearchVideo(video, topics) {
    const v = obj(video);
    const views = optionalMetric(firstDefined(v.views, v.viewCount, v.view_count));
    const likes = optionalMetric(firstDefined(v.likeCount, v.like_count));
    const comments = optionalMetric(firstDefined(v.commentCount, v.comment_count));
    const duration = optionalMetric(firstDefined(v.durationSeconds, v.duration_seconds));
    const publishedAt = str(firstDefined(v.publishedAt, v.published_at), 60);
    const thumbnail = str(firstDefined(v.thumbnailUrl, v.thumbnail_url, v.thumbnail, v.thumbnailMedium), 500);
    const tags = arr(v.tags).map(tag => str(tag, 120)).filter(Boolean).slice(0, 30);
    return {
        id: videoIdentity(v),
        url: str(v.url, 500),
        title: str(v.title, 300),
        publishedAt,
        published_at: publishedAt,
        durationSeconds: duration,
        duration_seconds: duration,
        views,
        viewCount: views,
        view_count: views,
        likeCount: likes,
        like_count: likes,
        commentCount: comments,
        comment_count: comments,
        thumbnail,
        thumbnailUrl: thumbnail,
        thumbnail_url: thumbnail,
        description: str(v.description, 2000),
        tags: tags.length ? tags : arr(topics).map(t => str(t, 120)).filter(Boolean).slice(0, 8),
    };
}
function rankResearchVideos(videos) {
    const indexed = arr(videos).map((video, index) => ({ video, index }));
    indexed.sort((a, b) => {
        const av = a.video && a.video.views;
        const bv = b.video && b.video.views;
        if (av === null && bv === null) return a.index - b.index;
        if (av === null) return 1;
        if (bv === null) return -1;
        return bv - av || a.index - b.index;
    });
    return indexed.map((row, index) => Object.assign({}, row.video, { rank: index + 1 }));
}
function rankedVideoRows(videos) {
    return arr(videos).map(video => ({
        rank: int(video.rank, 0, 0, 100000),
        id: str(video.id, 160),
        title: str(video.title, 300),
        views: video.views === undefined ? null : video.views,
        url: str(video.url, 500),
        thumbnailUrl: str(video.thumbnailUrl || video.thumbnail, 500),
        publishedAt: str(video.publishedAt, 60),
    }));
}
function buildTimetable(videos) {
    const dated = arr(videos).filter(video => !!str(video && video.publishedAt, 60))
        .map((video, index) => ({ video, index, time: Date.parse(str(video.publishedAt, 60)) }))
        .filter(row => Number.isFinite(row.time))
        .sort((a, b) => a.time - b.time || a.index - b.index);
    let previous = null;
    return dated.map(row => {
        // Reference analyzer converts uploads to Pakistan time (UTC+05:00).
        const pkt = new Date(row.time + 5 * 3600000);
        const weekday = PKT_DAYS[pkt.getUTCDay()];
        const date = pkt.toISOString().slice(0, 10);
        const hour = String(pkt.getUTCHours()).padStart(2, '0');
        const minute = String(pkt.getUTCMinutes()).padStart(2, '0');
        const gap = previous === null ? null : Math.round((row.time - previous) / 360000) / 10;
        previous = row.time;
        const id = str(row.video.id, 160);
        const title = str(row.video.title, 300);
        return {
            videoId: id, video_id: id, title, weekday, date,
            time: `${hour}:${minute}`, gapHours: gap, gap_hours: gap,
        };
    });
}
function buildSchedulePatterns(timetable) {
    const days = new Map();
    const hours = new Map();
    const gaps = [];
    arr(timetable).forEach(row => {
        const day = str(row.weekday);
        const hour = Number(String(row.time || '').split(':')[0]);
        if (day) days.set(day, (days.get(day) || 0) + 1);
        if (Number.isFinite(hour)) hours.set(hour, (hours.get(hour) || 0) + 1);
        const gap = Number(row.gapHours === undefined ? row.gap_hours : row.gapHours);
        if (Number.isFinite(gap) && gap > 0) gaps.push(gap);
    });
    const top = (map) => [...map.entries()].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0]))).slice(0, 3);
    const average = gaps.length ? Math.round((gaps.reduce((sum, gap) => sum + gap, 0) / gaps.length) * 100) / 100 : 0;
    const commonWeekdays = top(days);
    const commonHours = top(hours);
    return {
        commonWeekdays, common_hours: commonHours.slice(),
        commonHours, common_weekdays: commonWeekdays.slice(),
        averageGapHours: average, average_gap_hours: average,
    };
}
function carryResearchAnnotations(research, previous) {
    if (!research || typeof research !== 'object') return research;
    if (!previous || typeof previous !== 'object') return research;
    const videos = arr(research.videos);
    const ids = new Set(videos.map(video => videoIdentity(video)).filter(Boolean));
    const pinned = arr(firstDefined(previous.pinnedVideoIds, previous.pinned_video_ids))
        .map(v => str(v, 160)).filter(id => ids.has(id)).slice(0, 500);
    const excluded = arr(firstDefined(previous.excludedVideoIds, previous.excluded_video_ids))
        .map(v => str(v, 160)).filter(id => ids.has(id)).slice(0, 500);
    const notes = {};
    const previousNotes = obj(firstDefined(previous.researchNotes, previous.research_notes));
    Object.keys(previousNotes).forEach(id => {
        if (ids.has(id)) notes[id] = str(previousNotes[id], 400);
    });
    arr(previous.videos).forEach(video => {
        const id = videoIdentity(video);
        if (id && ids.has(id) && str(obj(video).note, 400)) notes[id] = str(obj(video).note, 400);
    });
    const collections = arr(firstDefined(previous.researchCollections, previous.research_collections))
        .filter(c => c && typeof c === 'object')
        .slice(0, 20)
        .map(c => ({
            id: str(c.id, 120),
            name: str(c.name, 80),
            videoIds: arr(firstDefined(c.videoIds, c.video_ids)).map(v => str(v, 160)).filter(id => ids.has(id)).slice(0, 500),
            updatedAt: str(firstDefined(c.updatedAt, c.updated_at), 60),
        }));
    research.pinnedVideoIds = pinned;
    research.pinned_video_ids = pinned.slice();
    research.excludedVideoIds = excluded;
    research.excluded_video_ids = excluded.slice();
    research.researchNotes = notes;
    research.research_notes = plain(notes);
    research.researchCollections = collections;
    research.research_collections = plain(collections);
    return research;
}
function finalizeResearchSnapshot(research, topics, previous) {
    const ranked = rankResearchVideos(research.videos);
    research.videos = ranked;
    research.rankedVideos = rankedVideoRows(ranked);
    research.ranked_videos = plain(research.rankedVideos);
    research.timetable = buildTimetable(ranked);
    research.schedulePatterns = buildSchedulePatterns(research.timetable);
    research.schedule_patterns = plain(research.schedulePatterns);
    research.counts = {
        videos: ranked.length,
        transcriptsReady: arr(research.transcripts).filter(t => str(obj(t).status) === 'ready').length,
        thumbnails: 0,
    };
    research.analysisAt = research.at || now();
    research.analyzed_at = research.analysisAt;
    carryResearchAnnotations(research, previous);
    return research;
}

// ------------------------------------------------- research/transcripts

function buildResearch(channel, force, context) {
    const ctx = obj(context);
    const identity = obj(ctx.channelIdentity);
    const apiVideos = arr(ctx.recentVideos);

    // ROUND 48: real channel identity + real recent video titles from the
    // saved YouTube Data API. Never fabricate a channel's research when the
    // API context is present.
    if (str(identity.id) || str(identity.title)) {
        const subject = str(identity.title, 200) || str(identity.handle, 200) || str(channel.name, 200) || 'The channel';
        const derivedText = [subject, str(identity.handle, 120), str(identity.description, 1000)].join(' ');
        const aiResearch = obj(obj(ctx.aiWorkspace).research);
        let topics = arr(aiResearch.topics).map(t => titleCase(str(t, 120))).filter(Boolean).slice(0, 8);
        if (!topics.length) {
            topics = topicWords(derivedText, 8);
            for (const word of words(subject)) {
                if (topics.length >= 8) break;
                if (!STOP.has(word) && !topics.includes(word)) topics.push(word);
            }
        }
        const videos = apiVideos.slice(0, Math.max(1, int(channel.videosToStudy, 30, 1, 500)))
            .map((video, index) => normalizeResearchVideo(Object.assign({}, video, {
                id: str(video.id, 120) || nextId('video', `${channel.id}|${video.title}|${index}`, []),
            }), topics))
            .filter(video => !!video.title);
        if (!videos.length) {
            return fail('no-recent-videos', 'YouTube returned the channel but no recent public videos to research.');
        }
        const top = videos.slice(0, 10);
        const knownTopics = topics.slice(0, 8).map(t => titleCase(t));
        const hasAiResearch = !!str(aiResearch.brief);
        const realTranscripts = arr(ctx.transcripts)
            .filter(t => str(t.text) && ['ready', undefined, null, ''].includes(t.status))
            .map((t, index) => ({
                id: str(t.id) || nextId('tr', str(t.videoId) || `${channel.id}|${index}`, []),
                videoId: str(t.videoId, 120),
                title: str(t.title, 300),
                text: str(t.text, 24000),
                language: str(t.language, 40) || 'en',
                status: 'ready',
                source: str(t.source, 80) || 'youtube-vtt',
                createdAt: str(t.createdAt, 60) || now(),
                rank: index + 1,
            }));
        if (hasAiResearch && !realTranscripts.length) {
            return fail('transcripts-missing', 'Real captions are required before AI research can run.');
        }
        const transcripts = hasAiResearch ? realTranscripts
            : videos.slice(0, Math.min(channel.transcriptLimit || 3, videos.length)).map((video, index) => ({
                id: nextId('tr', video.id, []),
                videoId: video.id,
                title: video.title,
                text: [
                    `${video.title}. This is a recent public upload from ${subject}.`,
                    `The channel describes itself as: ${str(identity.description, 400) || subject}.`,
                    `Themes in this channel's metadata include ${topics.slice(0, 4).join(', ') || subject}.`,
                    `Use the hook and payoff of "${video.title}" as the reference point ${index + 1} for new shorts.`,
                ].join(' '),
                status: 'derived',
                source: 'youtube-data-api-title',
                createdAt: now(),
            }));
        const suppliedViews = videos.map(video => video.views).filter(views => views !== null && Number.isFinite(views));
        const avgSuppliedViews = suppliedViews.length
            ? Math.round(suppliedViews.reduce((sum, views) => sum + views, 0) / suppliedViews.length) : null;
        const insights = hasAiResearch ? {
            knownTopics,
            averageViews: avgSuppliedViews,
            topTitles: top.map(v => v.title),
            hooks: arr(aiResearch.hookPatterns).map(v => str(v, 300)).filter(Boolean),
            confidence: Math.max(0, Math.min(100, Number(aiResearch.confidence) || 75)),
            breakouts: arr(aiResearch.opportunities).map(v => str(v, 300)).filter(Boolean),
            brief: str(aiResearch.brief, 4000),
            audience: plain(obj(aiResearch.audience)),
            source: 'antigravity',
        } : {
            knownTopics,
            averageViews: avgSuppliedViews,
            topTitles: top.map(v => v.title),
            hooks: top.map(v => v.title),
            confidence: Math.min(100, 60 + videos.length * 4),
            breakouts: [],
            brief: `Serve viewers interested in ${subject}. ` +
                `Prioritize the formats in ${top.slice(0, 3).map(v => `"${v.title}"`).join(', ') || subject} ` +
                `while filling gaps in ${topics.slice(-2).join(', ') || subject}.`,
        };
        const researchChannel = {
            id: str(identity.id, 160),
            title: str(identity.title || subject, 300),
            description: str(identity.description, 2000),
            subscriberCount: optionalMetric(firstDefined(identity.subscribers, identity.subscriberCount)),
            viewCount: optionalMetric(identity.viewCount),
            videoCount: optionalMetric(identity.videoCount),
            publishedAt: str(identity.publishedAt, 60),
            thumbnail: str(identity.thumbnail, 500),
            logoUrl: str(identity.logoUrl, 500),
            bannerUrl: str(identity.bannerUrl, 500),
        };
        const result = {
            id: nextId('res', channel.id, channel.research),
            channelId: channel.id,
            source: str(identity.id || identity.handle || subject, 300),
            sourceType: 'youtube-data-api',
            generatedBy: hasAiResearch ? 'antigravity' : 'local',
            channelIdentity: plain(identity),
            channel: researchChannel,
            name: subject,
            topics,
            patterns: TITLE_PATTERNS,
            videos,
            insights,
            transcripts,
            statsUnavailable: bool(ctx.statsUnavailable, false),
            statsErrorCode: str(ctx.statsErrorCode, 60) || null,
            at: now(),
            forced: !!force,
        };
        return finalizeResearchSnapshot(result, topics, arr(channel.research)[0]);
    }

    // Offline fallback for legacy actions that have no API context. This is
    // an estimate, explicitly labelled as such; Analyze never uses it now.
    const derivedText = [sourceText(channelSource(channel)), sourceText(channel.name || ''), channel.notes].join(' ');
    const topics = topicWords(derivedText, 8);
    if (!topics.length && !str(channel.name)) {
        return fail('missing-source', 'Add a channel source (URL, @handle or name) before researching.');
    }
    const subject = titleCase(topics.slice(0, 2).join(' ') || channel.name || 'The subject');
    const videos = TITLE_PATTERNS.map((pattern, index) => {
        const title = pattern.replace('{S}', subject);
        const views = 4000 + hashInt(`${channel.id}|${title}|${index}`, 90000);
        return {
            id: nextId('video', `${channel.id}|${title}`, []),
            title,
            views,
            likeCount: Math.round(views * 0.04),
            commentCount: Math.round(views * 0.008),
            durationSeconds: 360 + hashInt(`${title}|duration`, 600),
            tags: topics.slice(0, 8),
            publishedAt: now(),
            rank: 0,
        };
    }).sort((a, b) => b.views - a.views);
    videos.forEach((video, index) => { video.rank = index + 1; });

    const transcripts = videos.slice(0, Math.min(channel.transcriptLimit || 3, videos.length)).map((video, index) => {
        const body = [
            `${video.title}. In this video we follow ${subject} from its beginning to its consequence.`,
            `The central subjects are ${topics.slice(0, 4).join(', ') || subject}, and each one changes how the story is understood.`,
            `What most accounts leave out is the smaller detail behind ${topics[index % Math.max(1, topics.length)] || subject}.`,
            `By the end, the evidence points back to ${subject} and why it still matters today.`,
        ].join(' ');
        return { id: nextId('tr', video.id, []), videoId: video.id, title: video.title, text: body, status: 'ready', createdAt: now() };
    });

    const top = videos.slice(0, 10);
    const counts = new Map();
    for (const video of top) for (const word of new Set(words(video.title))) {
        if (!STOP.has(word)) counts.set(word, (counts.get(word) || 0) + 1);
    }
    const knownTopics = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .slice(0, 8).map(entry => titleCase(entry[0]));
    const averageViews = Math.round(videos.reduce((sum, v) => sum + v.views, 0) / Math.max(1, videos.length));
    const hooks = top.filter(v => EMOTION.some(word => words(v.title).includes(word))).map(v => v.title);
    const confidence = Math.min(100, 20 + videos.length * 3 + videos.filter(v => v.likeCount || v.commentCount).length * 2);
    const insights = {
        knownTopics,
        averageViews,
        topTitles: top.map(v => v.title),
        hooks,
        confidence,
        breakouts: videos.filter(v => v.views >= averageViews * 1.5).map(v => v.title),
        brief: `Serve viewers interested in ${knownTopics.slice(0, 3).join(', ') || subject}. ` +
            `Prioritize ${knownTopics.slice(0, 3).join(', ') || subject} while filling the gaps around ` +
            `${topics.slice(-2).join(', ') || subject}.`,
    };
    const offlineResult = {
        id: nextId('res', channel.id, channel.research),
        channelId: channel.id,
        source: derivedText.slice(0, 500),
        sourceType: 'local-estimate',
        name: channel.name,
        channel: { title: str(channel.name, 300), description: '', subscriberCount: null, viewCount: null, videoCount: null },
        topics,
        patterns: TITLE_PATTERNS,
        videos: videos.map(video => normalizeResearchVideo(video, topics)),
        insights,
        transcripts,
        statsUnavailable: true,
        statsErrorCode: 'local-estimate',
        at: now(),
        forced: !!force,
    };
    return finalizeResearchSnapshot(offlineResult, topics, arr(channel.research)[0]);
}

// ------------------------------------------------------------- angles

function mergeAngles(oldRows, fresh, keepIds) {
    const all = plain(oldRows).slice();
    for (const angle of fresh) {
        if (!all.some(row => str(row.name).toLowerCase() === str(angle.name).toLowerCase())) all.push(angle);
    }
    all.sort((a, b) => (int(b.score, 0, 0, 100) - int(a.score, 0, 0, 100)) || str(a.name).localeCompare(str(b.name)));
    const keep = new Set(keepIds.map(String));
    const kept = all.filter(a => keep.has(String(a.id)));
    const rest = all.filter(a => !keep.has(String(a.id))).slice(0, Math.max(0, 120 - kept.length));
    const result = kept.concat(rest).sort((a, b) => int(b.score, 0, 0, 100) - int(a.score, 0, 0, 100));
    result.forEach((angle, index) => { angle.rank = index + 1; });
    return result;
}

function suggestAngles(channel, kind, count) {
    const research = arr(channel.research)[0] || {};
    const topics = arr(research.topics).length ? arr(research.topics) :
        topicWords([channelSource(channel), channel.name, channel.notes].join(' '));
    if (!topics.length) {
        return fail('research-required', 'Research this channel first, then suggest angles.');
    }
    const mode = ['micro', 'bend', 'same'].includes(kind) ? kind : 'micro';
    const subjects = topics.slice(0, 6).map(titleCase);
    const patterns = arr(research.patterns).length ? arr(research.patterns) : TITLE_PATTERNS;
    const videos = arr(research.videos);
    const fresh = [];
    for (let i = 0; i < count; i++) {
        const subject = subjects[i % subjects.length];
        let name, market, audience, format, why;
        if (mode === 'bend') {
            market = MARKETS[hashInt(`${subject}|${i}|market`, MARKETS.length)];
            name = `${titleCase(market)}: The ${subject} Lens`;
            audience = `${market} audience`;
            format = `${channel.name || 'The channel'} format moved into ${market}`;
            why = `Carries the studied ${subject} format into ${market}, where the same structure is uncommon.`;
        } else {
            const slice = SLICES[hashInt(`${subject}|${i}|slice`, SLICES.length)];
            name = `${subject}: ${slice}`;
            market = mode === 'micro' ? `${subject} community` : subject;
            audience = audienceFrom(channel.notes, subject);
            format = `Studied ${subject} story format${videos.length ? ` across ${videos.length} videos` : ''}`;
            why = mode === 'micro' ?
                `A narrow slice of ${subject} that speaks directly to ${audience}.` :
                `Keeps the proven ${subject} niche and format with a fresh emphasis on ${slice}.`;
        }
        const demand = 5 + hashInt(`${name}|demand`, 6);
        const competition = ['low', 'medium', 'high'][hashInt(`${name}|competition`, 3)];
        const evidence = videos.filter(v => topicOverlap(v.title, subject) > 0).length;
        const score = Math.min(100, Math.max(1, demand * 9 +
            (competition === 'low' ? 20 : competition === 'medium' ? 10 : 0) + evidence * 2));
        fresh.push({
            id: `${mode}-${slug(name)}`,
            kind: mode,
            name,
            market,
            format,
            audience,
            why,
            demand,
            competition,
            score,
            titles: patterns.slice(0, 3).map(p => String(p).replace('{S}', name)),
            rank: 0,
        });
    }
    const keepIds = [obj(channel.niche).angleId].concat(arr(channel.children)
        .map(child => obj(child.niche).angleId)).filter(Boolean);
    return mergeAngles(channel.angles, fresh, keepIds);
}

// ------------------------------------------------------------- branding

function brandNames(channel, count) {
    const subject = subjectOf(channel);
    const niche = obj(channel.niche);
    const names = [];
    const used = new Set(arr(channel.children).map(c => str(c.name).toLowerCase()));
    const bases = [subject, ...arr((arr(channel.research)[0] || {}).topics).slice(1, 3).map(titleCase)];
    for (let i = 0; names.length < count && i < count * 4; i++) {
        const base = bases[i % bases.length];
        const suffix = SUFFIXES[hashInt(`${base}|${i}|suffix`, SUFFIXES.length)];
        const name = str(`${base} ${suffix}`, 80);
        if (!name || used.has(name.toLowerCase()) || names.some(row => row.name.toLowerCase() === name.toLowerCase())) continue;
        names.push({ name, why: `Derived from ${base}${niche.name ? ` and the ${niche.kind || 'same'} angle "${niche.name}"` : ''}.` });
    }
    return names;
}

function brandText(channel, step, name) {
    const research = arr(channel.research)[0] || {};
    const topics = arr(research.topics);
    const niche = obj(channel.niche);
    const subject = topics.slice(0, 3).map(titleCase).join(', ') || subjectOf(channel);
    const format = `studied ${subject} story format${arr(research.videos).length ? ` from ${arr(research.videos).length} videos` : ''}`;
    const label = str(name, 80) || channel.name || 'the new channel';
    if (step === 'description') {
        return `Welcome to ${label}. We explore ${subject} through ${format}${niche.name ? `, following the ${niche.kind || 'same'} niche angle "${niche.name}"` : ''}. ` +
            `Every story is built from the subjects, titles and audience signals found in our research` +
            `${arr(channel.selectedTranscripts).length ? ' and selected transcripts' : ''}. Subscribe for a clear, evidence-led take on ${subject}.`;
    }
    if (step === 'logo') {
        return `Minimal 1:1 logo for the faceless channel "${label}". Subject: ${subject}. ` +
            `Flat vector, bold readable lettering, calm documentary palette, no real logos or copied artwork, high contrast at 48px.`;
    }
    return `16:9 YouTube banner for "${label}". Center the channel name, leave the right side clear for the profile picture. ` +
        `Visual subject: ${subject}. Calm documentary palette, uncluttered, no real brand marks, no copied banners.`;
}

function renderBrandPrompt(prompt, vars) {
    return str(prompt, 20000).replace(/\{([A-Z][A-Z0-9_]*)\}/g, (match, key) => {
        const value = str(vars[key], 2000);
        return value || match;
    });
}

function brandGenerate(channel, step, count, styleId, opts) {
    const research = arr(channel.research)[0];
    if (!research) return fail('research-required', 'Research this channel first, then generate branding.');
    const mode = step === 'description' || step === 'logo' || step === 'banner' ? step : 'name';
    const donor = findChannel(styleId) || channel;
    const promptOpts = obj(opts);
    /* An explicitly saved empty prompt is a real override (`custom: true`,
       `prompt: ''`), not a request for the built-in writer. Keep the flag and
       the text separate so the UI, payload and engine agree end to end. */
    const customWanted = promptOpts.custom === true;
    const customText = customWanted ? str(promptOpts.prompt, 20000) : '';
    const name = channel.brand.name || channel.name || 'the new channel';
    const vars = {
        CHANNEL_NAME: name,
        CHANNEL_DESCRIPTION: str(channel.brand.description, 2000),
        NUMBER_OF_NAMES: String(int(count, 10, 1, 30)),
        RESEARCH_TOPICS: arr(research.topics).slice(0, 5).map(titleCase).join(', '),
        STYLE: donor.name || 'the source channel',
        SUBJECT: arr(research.topics).slice(0, 3).map(titleCase).join(', ') || subjectOf(channel)
    };
    if (mode === 'name') {
        const names = brandNames(channel, count);
        if (!names.length) return fail('no-names', 'No unused names could be derived; add a source or more research topics.');
        channel.brand.name = names[0].name;
        const rows = names.map(n => `NAME: ${n.name} | WHY: ${n.why}`).join('\n');
        const text = customText
            ? `${renderBrandPrompt(customText, vars)}\n${rows}`.slice(0, 20000)
            : rows;
        return { names, best: names[0].name, text };
    }
    let text = brandText(channel, mode, name);
    if (customWanted) {
        /* Deliberately empty custom prompt -> empty output, never a silent
           fallback to generated brand text. */
        text = customText ? renderBrandPrompt(customText, vars) : '';
    } else if (mode === 'logo' || mode === 'banner') {
        text += ` Match the visual language of ${donor.name || 'the source channel'}.`;
    }
    channel.brand[mode] = text;
    return { text };
}

// ------------------------------------------------------------- ideas

function scoreIdea(title, summary, research, known) {
    const low = String(title || '').toLowerCase();
    const promise = (/^(why|how|what|the)\b/.test(low) ? 3 : 1) + (low.includes('?') ? 1 : 0);
    let specificity = 1 + (/\b(1[0-9]{3}|20[0-9]{2})\b/.test(low) ? 2 : 0) +
        (/\d/.test(low) ? 1 : 0) + (words(title).length >= 5 ? 1 : 0) + (str(summary) ? 1 : 0);
    specificity = Math.min(4, specificity);
    const emotion = Math.min(3, 1 + EMOTION.filter(word => low.includes(word)).length);
    const fit = Math.min(10, 3 + arr(known).filter(word => low.includes(String(word).toLowerCase())).length * 2);
    const support = arr(research.videos).filter(v => topicOverlap(v.title, title) > 0.1).length;
    const total = (promise * 10 + specificity * 8 + emotion * 8 + fit + Math.min(20, support * 4)) / 4.6;
    return Math.min(100, Math.max(1, Math.round(total)));
}

function normalizeIdea(input, channel, used) {
    const src = obj(input);
    const title = str(src.title, 300);
    if (!title) return null;
    const idea = {
        id: str(src.id, 80) || nextId('idea', `${channel.id}|${title}|${used}`, channel.ideas),
        channelId: str(src.channelId, 80) || channel.id,
        title,
        summary: str(src.summary, 4000),
        score: int(src.score, 50, 0, 100),
        // ROUND 59: 'rejected' and 'archived' are real Idea Studio states.
        // Coercing them to 'new' made a rejected idea reappear on the next
        // ideas-update round-trip, so keep the full enum here.
        status: ['new', 'approved', 'rejected', 'used', 'archived'].includes(src.status) ? src.status : 'new',
        source: str(src.source, 40) || 'research',
        // ROUND 48: provenance must survive save/load so a data-backed idea
        // cannot silently decay into a generic formula idea after reload.
        dataBacked: src.dataBacked === true,
        entity: str(src.entity, 120),
        event: str(src.event, 300),
        family: str(src.family, 120),
        context: str(src.context, 500),
        // ROUND 59: Idea Studio enrichment must survive ideas-update. These
        // are additive, bounded fields; old rows without them are unchanged.
        origin: str(src.origin, 40),
        pinned: src.pinned === true,
        why: str(src.why, 2000),
        seriesLabel: str(src.seriesLabel || src.series_label, 120),
        // ROUND 59 audit: bound the batch to a real timestamp range so one
        // corrupt value cannot outrank every future manual import forever.
        manualBatch: int(src.manualBatch !== undefined ? src.manualBatch : src.manual_batch, 0, 0, 4102444800000),
        manualPos: int(src.manualPos !== undefined ? src.manualPos : src.manual_pos, 0, 0, 100000),
        sourceVideoIds: arr(src.sourceVideoIds || src.source_video_ids)
            .map(v => str(v, 120)).filter(Boolean).slice(0, 6),
        viralProbability: src.viralProbability === undefined && src.viral_probability === undefined
            ? undefined : int(src.viralProbability !== undefined ? src.viralProbability : src.viral_probability, 0, 0, 100),
        viralLabel: str(src.viralLabel || src.viral_label, 40),
        badges: obj(src.badges || src.badge),
        worldClass: obj(src.worldClass || src.world_class),
        createdAt: str(src.createdAt, 60) || now(),
    };
    return idea;
}

function syncGlobalIdeas() {
    const rows = [];
    const seen = new Set();
    const add = (idea, key) => {
        if (!key || seen.has(key)) return;
        seen.add(key);
        rows.push(plain(idea));
    };
    for (const channel of allChannels()) for (const idea of arr(channel.ideas)) {
        const row = plain(idea);
        // Keep the owning channel on the row, including for older ideas that lack it.
        if (!row.channelId) row.channelId = channel.id;
        // Child drafts inherit their parent's ideas; only the owning channel may add them.
        if (String(row.channelId) !== String(channel.id)) continue;
        const id = String(idea.id);
        // Reserve the plain id as well, so an earlier global snapshot cannot re-add the
        // same channel-owned idea as an unowned duplicate in the legacy pass below.
        if (id) seen.add(id);
        add(row, String(row.channelId) + ':' + id);
    }
    // Ideas owned by no channel are preserved (e.g. imported from an older file), never duplicated.
    for (const idea of arr(state.ideas)) add(idea, String(idea.id));
    state.ideas = rows;
}

// ------------------------------------------------------------- run

function finalizeRun(status, summary) {
    state.run.status = status;
    state.run.finishedAt = now();
    state.run.progress = 100;
    // A run is the queueing step: when called from run-start, summary.jobs is exactly
    // this run's jobs, so the report counts queued work instead of pretending it finished.
    const scope = Array.isArray(summary && summary.jobs) ? summary.jobs : arr(state.jobs);
    const finished = scope.filter(j => ['done', 'stopped', 'failed'].includes(j.status)).length;
    const queued = scope.filter(j => j.status === 'queued').length;
    const entry = {
        id: nextId('run', `${state.run.startedAt || now()}|${status}`, state.history),
        status,
        startedAt: state.run.startedAt || state.run.finishedAt,
        finishedAt: state.run.finishedAt,
        jobs: scope.length,
        finished,
        queued,
        channelIds: arr(state.settings.runChannelIds).map(String),
    };
    state.history.unshift(entry);
    const day = entry.finishedAt.slice(0, 10);
    state.daily.unshift({ date: day, runId: entry.id, status, jobs: entry.jobs, finished, queued, at: entry.finishedAt });
    emitLog(`Run ${status}. ${entry.jobs} job(s) recorded, ${queued} queued.`, status === 'stopped' ? 'warn' : 'info');
    emitRun();
}

/** Apply a settings patch, unwrapping the renderer's nested publishing/settings keys. */
function applySettingsPatch(patch) {
    const src = obj(patch);
    for (const key of ['enabled', 'parallelism']) {
        if (key in src) state[key] = key === 'enabled' ? bool(src[key], false) : int(src[key], 3, 1, 20);
    }
    for (const [key, value] of Object.entries(src)) {
        if (key === 'enabled' || key === 'parallelism' || key === 'settings' || key === 'publishing') continue;
        state.settings[key] = plain(value);
    }
    for (const [key, value] of Object.entries(obj(src.settings))) state.settings[key] = plain(value);
    const publishing = obj(src.publishing);
    if ('enabled' in publishing) state.publishing.enabled = bool(publishing.enabled, false);
    for (const key of ['destinations', 'queue', 'calendar']) {
        if (key in publishing) state.publishing[key] = plain(publishing[key]);
    }
}

// --------------------------------------------------------- variety (ROUND 11)

const VARIETY_FIELDS = ['videosToStudy', 'voiceMode', 'voiceGender', 'voiceId', 'visualMode',
    'testMode', 'avatar', 'selected', 'deletedAt', 'recycleSlot', 'videosPerDay',
    'avatarPath', 'avatarOn', 'avatarName'];
// ROUND 24: exactly the five Create Video sources. Old/inherit modes are
// normalized to real sources on read; stored channel data is never deleted.
const VISUAL_MODES = ['web', 'stock_images', 'videos', 'ai_images', 'ai_videos'];
function normalizeVisualMode(value) {
    if (Array.isArray(value)) value = value.join(',');
    const raw = str(value || '').toLowerCase();
    if (!raw || raw === 'inherit') return 'web';
    const parts = raw.split(',').map(v => v.trim()).filter(Boolean).map(v => {
        if (VISUAL_MODES.includes(v)) return v;
        // ROUND 26: legacy stock names must keep their meaning in the pipeline.
        if (v === 'stock_videos' || v === 'video' || v === 'hd_stock_videos') return 'videos';
        if (v === 'stock_images' || v === 'images') return 'stock_images';
        if (/^(youtube_clips|flow_vids_yt|perchance_yt_vids|flow_yt_vids|flow_vids|flow|perchance|vids|youtube|yt_.*|inherit)$/.test(v)) return 'web';
        if (v === 'ai') return 'ai_images';
        return 'web';
    });
    const unique = [...new Set(parts)];
    return unique.length ? unique.join(',') : 'web';
}
let VARIETY_VOICES = [];
try {
    VARIETY_VOICES = arr(JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'speechma_voices.json'), 'utf8')))
        .filter(v => v && str(v.id));
} catch (e) { VARIETY_VOICES = []; }

function vfail(code, message, extra) {
    return Object.assign({ ok: false, error: String(code), code: String(code), message: str(message || code, 400) },
        plain(extra || {}));
}
function varietyDefaults(p) {
    const src = obj(p);
    return {
        videosToStudy: int(src.videosToStudy, 30, 1, 500),
        transcriptLimit: int(src.transcriptLimit, 3, 1, 20),
        voiceMode: src.voiceMode === 'manual' ? 'manual' : 'automatic',
        voiceGender: src.voiceGender === 'woman' ? 'woman' : 'man',
        voiceId: str(src.voiceId, 120),
        visualMode: normalizeVisualMode(src.visualMode),
        avatarPath: str(src.avatarPath, 1000),
        avatarOn: bool(src.avatarOn, false),
        avatarName: str(src.avatarName, 200),
        testMode: bool(src.testMode, false),
        webProviders: normalizeWebProviders(src.webProviders),
        avatar: bool(src.avatar, false),
        selected: bool(src.selected, true),
        deletedAt: null,
        recycleSlot: null,
    };
}
function sourceKey(value) {
    const raw = str(channelSource({ source: value }));
    if (!raw) return '';
    const handle = raw.match(/@([A-Za-z0-9._-]+)/);
    const core = handle ? `@${handle[1]}` : raw.replace(/^https?:\/\//i, '')
        .replace(/^www\./i, '').replace(/\/+$/, '');
    return core.toLowerCase().replace(/\s+/g, ' ');
}
/** ROUND 48: keep the host so two channels sharing a handle text stay distinct. */
function analyzeSourceKey(value) {
    const raw = str(value).trim();
    if (!raw) return '';
    let host = '';
    try { host = new URL(raw).hostname.replace(/^www\./i, ''); } catch (e) { /* handle or name */ }
    return (host ? host.toLowerCase() + '|' : '') + sourceKey(raw);
}
function extractSources(p) {
    const raw = p.sources !== undefined ? p.sources :
        (p.source !== undefined ? p.source : (p.url !== undefined ? p.url : p.name));
    if (Array.isArray(raw)) return raw.map(v => str(v, 500)).filter(Boolean);
    if (raw && typeof raw === 'object') {
        const out = [];
        for (const item of arr(raw.sources || raw.channels || [raw.source, raw.url, raw.name])) {
            if (typeof item === 'string') out.push(str(item, 500));
            else if (item && typeof item === 'object') out.push(str(item.source || item.url || item.name, 500));
        }
        return out.filter(Boolean);
    }
    const text = str(raw, 20000);
    if (!text) return [];
    if (/^\s*[\[{]/.test(text)) {
        let parsed;
        try { parsed = JSON.parse(text); } catch (e) { return null; }
        return extractSources(obj(parsed));
    }
    return [text];
}
function workWithKeys() { return Object.keys(state).filter(k => /work[\s_-]?with/i.test(k)); }
function varietySnapshot() {
    return {
        channels: arr(state.channels).map(c => {
            const row = {};
            for (const key of VARIETY_FIELDS) if (key in c) row[key] = c[key];
            return row;
        }),
        deleted: arr(state.deletedChannels).map(plain),
        workWith: workWithKeys().reduce((acc, k) => { acc[k] = plain(state[k]); return acc; }, {}),
    };
}
function varietyRestore(snap) {
    arr(state.channels).forEach((c, i) => { if (snap.channels[i]) Object.assign(c, snap.channels[i]); });
    state.deletedChannels = snap.deleted.map(plain);
    for (const key of Object.keys(snap.workWith)) state[key] = plain(snap.workWith[key]);
}
function varietyPersist(message, level, channelId) {
    const snap = varietySnapshot();
    persist(message, level, channelId);
    varietyRestore(snap);
    emitState();
    return state;
}
function assignVoices(targets) {
    const rows = arr(targets);
    const ids = new Set(rows.map(c => String(c.id)));
    const used = new Set();
    for (const ch of arr(state.channels)) {
        if (!ids.has(String(ch.id)) && str(ch.voiceId)) used.add(str(ch.voiceId));
    }
    const sorted = VARIETY_VOICES.slice().sort((a, b) => str(a.id).localeCompare(str(b.id)));
    const male = sorted.filter(v => str(v.gender).toLowerCase() === 'male');
    const female = sorted.filter(v => str(v.gender).toLowerCase() === 'female');
    let count = 0;
    for (const ch of rows) {
        const preferred = ch.voiceGender === 'woman' ? female : male;
        let pool = preferred.filter(v => !used.has(str(v.id)));
        if (!pool.length) pool = sorted.filter(v => !used.has(str(v.id)));
        if (!pool.length) continue;
        const voice = pool[0];
        used.add(str(voice.id));
        ch.voiceId = str(voice.id);
        ch.voice = str(voice.id);
        count++;
    }
    return count;
}
function recycleChannels(targets) {
    if (!Array.isArray(state.deletedChannels)) state.deletedChannels = [];
    const moved = [];
    for (const source of arr(targets)) {
        const index = arr(state.channels).findIndex(c => String(c.id) === String(source.id));
        if (index < 0) continue;
        const [channel] = state.channels.splice(index, 1);
        channel.deletedAt = now();
        channel.recycleSlot = `recycle-${slug(channel.id) || 'channel'}-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
        state.deletedChannels.push(channel);
        moved.push(channel);
    }
    return moved;
}
function restoreSlots(slots) {
    const wanted = arr(slots).map(String);
    const restored = [];
    const remaining = [];
    for (const channel of arr(state.deletedChannels)) {
        if (wanted.length && !wanted.includes(String(channel.recycleSlot))) { remaining.push(channel); continue; }
        channel.deletedAt = null;
        channel.recycleSlot = null;
        arr(state.channels).push(channel);
        restored.push(channel);
    }
    state.deletedChannels = remaining;
    return restored;
}
function clearWorkWith() {
    let count = 0;
    for (const key of workWithKeys()) {
        const value = state[key];
        if (Array.isArray(value)) { if (value.length) count++; state[key] = []; }
        else if (typeof value === 'boolean') { if (value) count++; state[key] = false; }
        else if (value && typeof value === 'object') { count++; state[key] = {}; }
        else if (value) { count++; state[key] = ''; }
    }
    return count;
}

// --------------------------------------- ROUND 45 one-click automation chain

const AUTOMATION_STAGES = [
    { key: 'research', label: 'Research' },
    { key: 'transcripts', label: 'Transcripts' },
    { key: 'script_template', label: 'Script template' },
    { key: 'video_ideas', label: 'Video ideas' },
    { key: 'metadata', label: 'Metadata' },
    { key: 'thumbnail_template', label: 'Thumbnail template' },
    { key: 'channel_creation', label: 'Channel creation' },
    { key: 'saved', label: 'Saved' },
];
const TEMPLATE_PLACEHOLDERS = ['topic', 'audience', 'hook', 'cta'];

// ROUND 55: canonical event keys/labels drive the UI tracker and
// channel.stageStatus. AUTOMATION_STAGES is the matching eight-row result
// summary. Never rename an existing key.
const STAGE_DEFS = [
    { key: 'research', label: 'Researching channel' },
    { key: 'transcripts', label: 'Preparing transcripts' },
    { key: 'script_template', label: 'Generating script template' },
    { key: 'video_ideas', label: 'Generating video ideas' },
    { key: 'metadata', label: 'Generating metadata' },
    { key: 'thumbnail_template', label: 'Building thumbnail template' },
    { key: 'channel_creation', label: 'Preparing channel draft' },
    { key: 'saved', label: 'Saving workspace' },
];
const STAGE_TOTAL = STAGE_DEFS.length;
// The main-process bridge owns research, transcripts (ROUND 56) and the four
// AI artifact stages end-to-end (running, terminal and failure events). The
// engine owns channel_creation and saved. This prevents duplicate terminal
// events while keeping all eight stageStatus rows engine-persisted.
const BRIDGE_OWNED_STAGES = new Set([
    'research', 'transcripts', 'script_template', 'video_ideas', 'metadata', 'thumbnail_template'
]);

function automationStageRows() {
    return AUTOMATION_STAGES.map(stage => ({ key: stage.key, label: stage.label, status: 'pending', detail: '' }));
}

function stageCtx(channel, actionId) {
    return { channelId: String(obj(channel).id || ''), actionId: str(actionId, 120) || null };
}

function typedStageError(code, message, retryable) {
    return {
        code: str(code, 60).replace(/[^A-Za-z0-9_-]/g, '') || 'stage-failed',
        message: str(message, 400) || 'Stage failed.',
        retryable: !!retryable,
    };
}

function stageRetryable(code) {
    return /capacity|busy|offline|timeout|rate|lookup|network|unavailable/i.test(str(code));
}

function markStageStatus(stageStatus, key, status, detail, error) {
    const src = obj(stageStatus[key]);
    const entry = {
        status: ['pending', 'running', 'complete', 'failed'].includes(status) ? status : 'failed',
        detail: str(detail, 500),
        completed: status === 'complete' ? STAGE_TOTAL : 0,
        total: STAGE_TOTAL,
        error: error ? plain(error) : null,
        at: now(),
    };
    // Older generator bundles may have written a score here; keep it.
    if (src.score !== undefined) entry.score = int(src.score, 0, 0, 100);
    stageStatus[key] = entry;
}

function emitStageEvent(ctx, key, status, detail, error) {
    const def = STAGE_DEFS.find(stage => stage.key === key) ||
        { key: str(key, 60) || 'stage', label: str(key, 60) || 'Stage' };
    emit('stage', {
        type: 'stage',
        actionId: ctx.actionId || null,
        channelId: ctx.channelId,
        stage: def.key,
        status,
        label: def.label,
        detail: str(detail, 500),
        completed: status === 'complete' ? STAGE_TOTAL : 0,
        total: STAGE_TOTAL,
        at: now(),
        error: error ? plain(error) : null,
    });
}

function automationMark(stages, stageStatus, ctx, key, status, detail, error) {
    const def = AUTOMATION_STAGES.find(stage => stage.key === key);
    if (def) {
        const row = { key: def.key, label: def.label, status, detail: str(detail, 500) };
        const index = stages.findIndex(stage => stage.key === key);
        if (index >= 0) stages[index] = row;
    }
    markStageStatus(stageStatus, key, status, detail, error);
    // Bridge-owned stages are fully reported by main.js; the engine still
    // persists their status but must not emit a second terminal event.
    if (!BRIDGE_OWNED_STAGES.has(key)) emitStageEvent(ctx, key, status, detail, error);
}

function withActionId(result, actionId) {
    const id = str(actionId, 120);
    return id ? Object.assign({}, result, { actionId: id }) : result;
}

/** Carry the generator's per-stage status/scores/details into the persisted map. */
function automationMergeStageStatus(stageStatus, incoming) {
    const map = obj(incoming);
    for (const def of AUTOMATION_STAGES) {
        const value = obj(map[def.key]);
        const entry = stageStatus[def.key] || (stageStatus[def.key] = { status: 'complete', detail: '', at: now() });
        if (['complete', 'failed', 'running', 'pending'].includes(value.status)) entry.status = value.status;
        if (str(value.detail)) entry.detail = str(value.detail, 500);
        if (value.score !== undefined) entry.score = int(value.score, 0, 0, 100);
        // ROUND 55: additive fields only; never drop existing status/detail.
        if (value.completed !== undefined) entry.completed = int(value.completed, 0, 0, 1000000);
        if (value.total !== undefined) entry.total = int(value.total, 1, 1, 1000000);
        if (value.at) entry.at = str(value.at, 60);
        if (value.error && typeof value.error === 'object') entry.error = plain(value.error);
        else if (entry.status === 'failed' && !entry.error) {
            entry.error = typedStageError('automation-failed', entry.detail, false);
        }
    }
}
/** Generator stage status/detail when present, otherwise the chain's own values. */
function bundleStage(bundle, key, fallbackDetail) {
    const value = obj(obj(bundle && bundle.stageStatus)[key]);
    return {
        status: ['complete', 'failed', 'running', 'pending'].includes(value.status) ? value.status : 'complete',
        detail: str(value.detail) || str(fallbackDetail, 500),
    };
}

function chainError(code, message) {
    const error = new Error(str(message || code, 400));
    error.code = str(code || 'automation-failed', 60);
    return error;
}
function chainFailure(code, message, stage, retryable) {
    const result = {
        ok: false,
        code: str(code || 'automation-failed', 60),
        message: str(message || code, 400)
    };
    if (stage) result.stage = str(stage, 60);
    result.retryable = !!retryable;
    return result;
}
/** A failed channel-research-start must not leave its brand-new channel in Saved. */
function removeCreatedChannel(channel, created) {
    if (!created || !channel) return;
    const index = arr(state.channels).findIndex(row => String(row.id) === String(channel.id));
    if (index >= 0) state.channels.splice(index, 1);
    state.ideas = arr(state.ideas).filter(idea => String(idea.channelId) !== String(channel.id));
}

function loadContentGenerator() {
    try {
        const generator = require('./autopilotContentGenerator');
        return generator && typeof generator.generateBundle === 'function' ? generator.generateBundle : null;
    } catch (e) {
        return null; // Older installs still get the local deterministic fallbacks.
    }
}

/** The generator guarantees these four; keep a partial bundle's prompt valid. */
function sanitizeTemplate(input, channel) {
    const out = Object.assign({}, obj(input));
    let prompt = str(out.prompt);
    if (!prompt) prompt = 'Hook: {hook}. {topic} explained for {audience}. Stay to the end for {cta}.';
    prompt = prompt.replace(/\{([A-Za-z][A-Za-z0-9_]*)\}/g, (match, name) =>
        TEMPLATE_PLACEHOLDERS.includes(name) ? match : name);
    const missing = TEMPLATE_PLACEHOLDERS.filter(name => !prompt.includes(`{${name}}`));
    if (missing.length) prompt = `${prompt} Include: ${missing.map(name => `{${name}}`).join(' ')}.`;
    out.prompt = prompt.slice(0, 20000);
    if (!str(out.style)) out.style = suggestStyle(`${channel.name} ${subjectOf(channel)} ${channel.notes}`);
    if (!Array.isArray(out.webProviders)) out.webProviders = normalizeWebProviders(channel.webProviders);
    return out;
}

/** Normalize generator ideas and top up to six with the existing research formula. */
function buildChainIdeas(channel, rawIdeas) {
    const research = arr(channel.research)[0] || {};
    // Real-video-backed ideas must stay verbatim. Never pad a short real
    // channel with generic formula ideas that score 13/100.
    if (research.sourceType === 'youtube-data-api' && arr(rawIdeas).length) {
        return plain(arr(rawIdeas).slice(0, 6));
    }
    const patterns = arr(research.patterns).length ? arr(research.patterns) : TITLE_PATTERNS;
    const known = arr(research.insights && research.insights.knownTopics);
    const subjects = arr(research.topics).map(titleCase);
    const used = new Set();
    const ideas = [];
    for (const input of arr(rawIdeas)) {
        const idea = normalizeIdea(input, channel, ideas.length);
        if (!idea || used.has(idea.title.toLowerCase())) continue;
        used.add(idea.title.toLowerCase());
        ideas.push(idea);
    }
    const angleName = str(obj(channel.niche).name);
    const selected = new Set(arr(channel.selectedTranscripts).map(String));
    const transcriptCount = arr(channel.transcripts).filter(t => selected.has(String(t.id))).length;
    const fallbackSubject = titleCase(channel.name) || subjectOf(channel);
    for (let i = 0; ideas.length < 6 && i < 60; i++) {
        const subject = subjects[i % Math.max(1, subjects.length)] || fallbackSubject;
        let title = String(patterns[i % patterns.length] || TITLE_PATTERNS[0])
            .replace('{S}', angleName && i % 3 === 0 ? angleName : subject);
        if (used.has(title.toLowerCase())) title = `${title}: ${subjects[(i + 1) % Math.max(1, subjects.length)] || subject}`;
        if (used.has(title.toLowerCase())) continue;
        const summary = `Explore ${subject}${angleName ? ` through the "${angleName}" angle` : ''}, grounded in ` +
            `${arr(research.videos).length} researched video(s)` +
            `${transcriptCount ? ` and ${transcriptCount} selected transcript(s)` : ''}, using the competitor formula.`;
        const idea = normalizeIdea({
            title, summary, score: scoreIdea(title, summary, research, known),
            source: 'competitor-formula', createdAt: now(),
        }, channel, ideas.length);
        if (!idea) continue;
        used.add(idea.title.toLowerCase());
        ideas.push(idea);
    }
    return ideas.slice(0, 6);
}

function buildChainMetadata(channel, bundle) {
    const src = obj(bundle.metadata);
    const research = arr(channel.research)[0] || {};
    const subject = subjectOf(channel);
    const known = arr(research.insights && research.insights.knownTopics);
    const title = str(src.title, 300) || `${subject}: The Full Story`;
    const description = str(src.description, 20000) || brandText(channel, 'description', channel.name);
    const tags = arr(src.tags).map(tag => str(tag, 60)).filter(Boolean);
    return {
        title,
        description,
        tags: tags.length ? tags : [...new Set([subject.toLowerCase(), ...known.map(v => str(v).toLowerCase())])].slice(0, 15),
        audience: str(src.audience, 300) || audienceFrom(channel.notes, subject),
        quality: src.quality !== undefined ? plain(src.quality) : Quality.checkMetadata({ title, description, tags }),
    };
}

function buildChainThumbnails(channel, bundle) {
    const src = obj(bundle.thumbnails);
    const subject = subjectOf(channel);
    return {
        promptInstructions: str(src.promptInstructions, 4000) ||
            `QUALITY 100/100 — high-contrast 16:9 YouTube thumbnail for "${subject}". Bold headline, clean background, no copied artwork.`,
        headline: str(src.headline, 120) || subject.slice(0, 60),
        subline: str(src.subline, 120) || 'The full story',
        style: str(src.style, 120) || suggestStyle(`${subject} ${channel.notes}`),
        referencePath: str(src.referencePath, 1000) || str(channel.thumbnailReference, 1000) || null,
        quality: src.quality !== undefined ? plain(src.quality) : { score: 100, passed: true, issues: [] },
    };
}

/** ROUND 49: AI artifacts. These never copy researched competitor uploads. */
function buildAiTemplate(input, channel) {
    const src = obj(input);
    const out = sanitizeTemplate(src, channel);
    out.script = str(src.script, 20000);
    out.structure = str(src.structure, 300) || 'hook → decision → evidence → payoff → CTA';
    out.generatedBy = 'antigravity';
    return out;
}

function buildAiIdeas(channel, rows, research) {
    const known = arr(obj(research.insights).knownTopics);
    return arr(rows).slice(0, 6).map((row, index) => {
        const idea = normalizeIdea(row, channel, index);
        if (!idea) return null;
        idea.score = scoreIdea(idea.title, idea.summary, research, known);
        idea.source = 'antigravity-ai';
        idea.generatedBy = 'antigravity';
        idea.dataBacked = false;
        return idea;
    }).filter(Boolean);
}

function buildAiMetadata(channel, input) {
    const src = obj(input);
    const research = arr(channel.research)[0] || {};
    const subject = subjectOf(channel);
    const known = arr(obj(research.insights).knownTopics);
    return {
        title: str(src.title, 300) || `${subject}: The Full Story`,
        description: str(src.description, 20000) || brandText(channel, 'description', channel.name),
        tags: arr(src.tags).map(tag => str(tag, 60)).filter(Boolean).slice(0, 15),
        audience: str(src.audience, 300) || audienceFrom(channel.notes, subject),
        formattingRules: str(src.formattingRules, 4000),
        generatedBy: 'antigravity',
        quality: Quality.checkMetadata({
            title: str(src.title, 300),
            description: str(src.description, 20000),
            tags: arr(src.tags).map(tag => str(tag, 60)).filter(Boolean),
        }),
    };
}

/**
 * ROUND 59: merge freshly generated metadata into the persisted object instead
 * of replacing it. Regenerate refreshes the generated artifacts while keeping
 * the user-edited additive fields (promptInstructions, descriptionTemplate,
 * generated result, oneOff brief, source, generatedAt) saved by metadata-save.
 * All copied values stay bounded and the core identity/QA fields are never
 * dropped from the merged result.
 */
function mergeGeneratedMetadata(existing, fresh) {
    const merged = plain(obj(existing));
    const next = obj(fresh);
    // Generated text artifacts: prefer the new value, fall back to the saved
    // one when the generator returned nothing so a blank reply cannot erase it.
    merged.title = str(next.title || merged.title, 300);
    merged.description = str(next.description || merged.description, 12000);
    const tags = arr(next.tags && next.tags.length ? next.tags : merged.tags)
        .map(tag => str(tag, 60)).filter(Boolean).slice(0, 15);
    merged.tags = tags;
    if (str(next.audience)) merged.audience = str(next.audience, 300);
    // Formatting rules are additive: only replace them when actually regenerated.
    if (str(next.formattingRules)) merged.formattingRules = str(next.formattingRules, 4000);
    // Identity/QA markers must survive the merge.
    if (next.generatedBy !== undefined) merged.generatedBy = str(next.generatedBy, 60);
    if (next.quality !== undefined && next.quality !== null) merged.quality = plain(next.quality);
    else if (merged.quality === undefined) {
        merged.quality = Quality.checkMetadata({
            title: merged.title, description: merged.description, tags,
        });
    }
    return merged;
}

function buildAiThumbnails(channel, input) {
    const src = obj(input);
    const research = arr(channel.research)[0] || {};
    const subject = subjectOf(channel);
    return {
        promptTemplate: str(src.promptTemplate, 8000),
        headline: str(src.headlinePattern, 120) || subject.slice(0, 60),
        subline: str(src.sublinePattern, 120) || 'The full story',
        style: str(src.style, 200) || suggestStyle(`${subject} ${channel.notes}`),
        maxWords: Math.max(2, Math.min(8, Number(src.maxWords) || 4)),
        observedPatterns: arr(src.observedPatterns).map(v => str(v, 200)).filter(Boolean),
        referencePath: str(src.referencePath, 1000) || str(channel.thumbnailReference, 1000) || null,
        generatedBy: 'antigravity',
        quality: { score: 100, passed: true, issues: [] },
    };
}

/* ------------------------------------- ROUND 62 packaging variant samples */

function noTimestampRule(TTI) {
    return str(TTI && TTI.NO_TIMESTAMP_RULE, 1200) ||
        'NEVER draw a YouTube time-stamp, duration badge, progress bar or video-length overlay.';
}

/** Accept either shape from TTI parsing helpers (array or {key: array}). */
function ttiRows(value, key) {
    return Array.isArray(value) ? value : arr(obj(value)[key]);
}

/** Short content hash: title + summary + shelf signature + chosen variants. */
function writtenPromptCacheKey(channel, title, summary, chosen) {
    const shelf = obj(obj(channel).packagingShelf);
    // The template id is part of the signature: approving or re-converting a
    // design changes it, so cached prompts for the old design are not reused.
    const shelfSig = arr(shelf.variants).slice(0, 60)
        .map(variant => `${str(variant.kind, 20)}:${str(variant.id, 120)}:${str(variant.template_id, 120)}`)
        .join('|').slice(0, 4000);
    const pickSig = arr(chosen)
        .map(variant => `${str(variant.kind, 20)}:${str(variant.id, 120)}`).join('|').slice(0, 500);
    return crypto.createHash('sha256')
        .update([str(title, 300), str(summary, 1200), shelfSig, pickSig].join('\u0001'))
        .digest('hex').slice(0, 20);
}

/** Substitute the three production tokens without mutating the source text. */
function renderedFlowText(TTI, template, title, summary) {
    const source = str(template, 12000);
    if (typeof TTI.renderedPrompt === 'function') {
        return str(TTI.renderedPrompt(source, {
            VIDEO_TITLE: title, VIDEO_SUMMARY: summary, SPECIFIC_QUOTATIONS: ''
        }), 12000);
    }
    return source.split('{VIDEO_TITLE}').join(title)
        .split('{VIDEO_SUMMARY}').join(summary)
        .split('{SPECIFIC_QUOTATIONS}').join('');
}

/** Every Flow prompt carries the title/summary, 16:9, bold text and no badge. */
function finalizeFlowPrompt(TTI, prompt, title, summary) {
    let text = str(prompt, 12000);
    const rule = noTimestampRule(TTI);
    const missing = [];
    if (text.indexOf('VIDEO TITLE') < 0) missing.push('VIDEO TITLE: ' + title);
    if (text.indexOf('VIDEO SUMMARY') < 0) missing.push('VIDEO SUMMARY: ' + summary);
    if (!/16:9/.test(text)) missing.push('Composition: 16:9, 1280x720.');
    if (!/bold/i.test(text)) missing.push('Overlay words: bold, readable on a phone, correct spelling, at most four words.');
    if (text.indexOf(rule) < 0) missing.push(rule);
    if (missing.length) text += (text ? '\n\n' : '') + missing.join('\n');
    return text.slice(0, 12000);
}

/** Bounded fallback when Antigravity supplied no written prompt for an invented style. */
function inventedFlowPrompt(TTI, variant, title, summary, channelBrief) {
    return [
        'Original YouTube thumbnail artwork in this channel\'s packaging style. 16:9, 1280x720.',
        'STYLE: ' + str(variant.name, 120),
        str(variant.summary, 600),
        'METHOD: ' + str(variant.method, 4000),
        'CHANNEL BRIEF: ' + str(channelBrief, 800),
        'VIDEO TITLE: ' + title,
        'VIDEO SUMMARY: ' + summary,
        'Overlay words: at most four, bold readable text, correct spelling, mobile readable.',
        noTimestampRule(TTI),
    ].filter(Boolean).join('\n').slice(0, 12000);
}

/**
 * Derive the packaging shelf with Antigravity's own styles/invented rows, pick
 * three variants (2 proven + 1 invented) and render them through the injected
 * Flow generator. A disconnected/failing Flow only downgrades the task status;
 * it never fails the Analyze chain or drops the saved variants.
 */
async function applyPackagingVariants(channel, thumbnailInput, research) {
    const TTI = loadThumbnailIntelligence();
    if (!TTI || typeof TTI.cleanShelf !== 'function' || typeof TTI.deriveShelf !== 'function' ||
        typeof TTI.parsePackagingStyles !== 'function' || typeof TTI.parseInvented !== 'function') {
        throw chainError('thumbnail-intelligence-missing',
            'Thumbnail packaging intelligence is unavailable; no variants were generated.');
    }
    const packaging = obj(obj(thumbnailInput).packaging);
    let styles = [];
    let invented = [];
    try {
        styles = ttiRows(TTI.parsePackagingStyles(packaging.styles), 'styles')
            .filter(row => !!str(obj(row).name, 120)).slice(0, 6);
    } catch (_) { styles = []; }
    try {
        invented = ttiRows(TTI.parseInvented(packaging.invented), 'invented')
            .filter(row => !!str(obj(row).name, 120)).slice(0, 6);
    } catch (_) { invented = []; }
    if (styles.length < 1 || styles.length > 6 || invented.length < 2 || invented.length > 6) {
        throw chainError('ai-stage-invalid',
            'Antigravity thumbnail packaging needs 1-6 styles and 2-6 invented variants.');
    }
    if (typeof TTI.normalizeTemplateFields === 'function') {
        styles = styles.map(row => Object.assign({}, obj(row), {
            template: TTI.normalizeTemplateFields(obj(row).template)
        }));
    }
    const insights = obj(obj(research).insights);
    const channelBrief = [
        str(insights.brief, 3000) || str(obj(research).brief, 3000),
        arr(obj(research).topics).map(topic => str(topic, 120)).filter(Boolean).slice(0, 10).join(', '),
        str(channel.notes, 500),
    ].filter(Boolean).join('\n').slice(0, 4000);
    const createdAt = now();
    const shelf = TTI.deriveShelf({
        competitors: arr(obj(research).videos),
        styles,
        invented,
        channelName: str(channel.name, 120),
        channelBrief,
        existing: channel.packagingShelf,
        createdAt,
    });
    channel.packagingShelf = TTI.cleanShelf(shelf);

    // Preserve the AI thumbnail's own template id/template: a variant becomes
    // the channel template only after an explicit user approval in the UI.
    const enabled = arr(channel.packagingShelf.variants)
        .filter(variant => variant && variant.enabled !== false && variant.removed !== true);
    const proven = enabled.filter(variant => variant.kind === 'proven');
    const inventedVariants = enabled.filter(variant => variant.kind === 'invented');
    const byId = new Map(enabled.map(variant => [String(variant.id), variant]));

    // AI picks are advisory: always resolve through TTI and top up from the
    // shelf so a bad pick can never name a variant that does not exist.
    const rawPicks = obj(packaging.picks);
    const hasPicks = arr(rawPicks.proven).length > 0 ||
        !!str(obj(rawPicks.invented).name || obj(rawPicks.invented).id, 120);
    let pickedProven = [];
    let pickedInvented = null;
    if (hasPicks && typeof TTI.parsePick === 'function') {
        try {
            const parsed = TTI.parsePick(rawPicks, proven, inventedVariants);
            for (const row of arr(parsed.proven)) {
                const variant = byId.get(String(obj(row).id));
                if (variant && variant.kind === 'proven' && !pickedProven.some(v => v.id === variant.id)) {
                    pickedProven.push(variant);
                }
                if (pickedProven.length >= 2) break;
            }
            const inventedId = String(obj(parsed.invented).id || '');
            const variant = byId.get(inventedId);
            if (variant && variant.kind === 'invented') pickedInvented = variant;
        } catch (_) { /* deterministic fallback below */ }
    }
    for (const variant of proven) {
        if (pickedProven.length >= 2) break;
        if (!pickedProven.some(v => v.id === variant.id)) pickedProven.push(variant);
    }
    if (!pickedInvented && inventedVariants.length) pickedInvented = inventedVariants[0];
    const chosen = pickedProven.slice(0, 2);
    if (pickedInvented) chosen.push(pickedInvented);
    if (!chosen.length) {
        // Every variant is disabled or removed: there is nothing to render and
        // no task worth recording, so keep the shelf and skip the empty row.
        channel.packagingShelf = TTI.cleanShelf(channel.packagingShelf);
        return 'Packaging shelf refreshed; every variant is disabled, so no samples were rendered.';
    }

    // AI ranking is advisory. TTI.parseRanking returns a flat array of
    // {id, rank, reason}; absent/invalid rows keep deterministic 1..3 ranks.
    const rankingById = new Map();
    if (typeof TTI.parseRanking === 'function') {
        try {
            for (const row of arr(TTI.parseRanking(packaging.ranking, chosen))) {
                const ranked = obj(row);
                if (str(ranked.id, 120)) rankingById.set(String(ranked.id), ranked);
            }
        } catch (_) { /* deterministic ranks below */ }
    }

    const idea = obj(arr(channel.ideas)[0]);
    const videoTitle = str(idea.title, 300) || str(channel.name, 120);
    const videoSummary = str(idea.summary, 1200);
    const cacheKey = writtenPromptCacheKey(channel, videoTitle, videoSummary, chosen);
    const cachedPrompts = new Map(arr(obj(obj(channel.thumbnail_test_written_prompts)[cacheKey]).items)
        .map(row => [str(obj(row).name, 120).toLowerCase(), obj(row)]));
    const writtenByName = new Map();
    for (const row of arr(packaging.written)) {
        const hint = obj(row);
        const name = str(hint.name, 120);
        if (name && !writtenByName.has(name.toLowerCase())) writtenByName.set(name.toLowerCase(), hint);
    }
    const templatePrompt = str(obj(channel.thumbnails).promptTemplate, 8000);
    const designNotes = new Map();
    const items = chosen.map((variant, index) => {
        let prompt;
        let designNote;
        // Where the prompt came from decides whether it may be cached: a
        // deterministic fallback must never shadow a better AI prompt later,
        // because a cached entry wins over a fresh AI hint.
        let promptSource;
        if (variant.kind === 'proven') {
            const template = obj(variant.template);
            // An approved design carries its own prompt; only fall back to the
            // channel template when the variant has none.
            const base = str(variant.template_prompt, 8000) ||
                str(template.prompt_template || template.promptTemplate, 8000) || templatePrompt;
            prompt = renderedFlowText(TTI, base, videoTitle, videoSummary);
            designNote = str(variant.summary, 1000);
            // An empty base means nothing design-specific was available, so this
            // is a generic fallback and must not enter the cache.
            promptSource = str(base, 8000) ? 'template' : 'fallback';
        } else {
            const hint = writtenByName.get(String(variant.name).toLowerCase());
            if (hint && str(hint.prompt)) {
                prompt = renderedFlowText(TTI, hint.prompt, videoTitle, videoSummary);
                designNote = str(hint.design_note || hint.designNote, 2000) || str(variant.method, 1000);
                promptSource = 'ai';
            } else {
                prompt = inventedFlowPrompt(TTI, variant, videoTitle, videoSummary, channelBrief);
                designNote = str(variant.method, 1000);
                promptSource = 'fallback';
            }
        }
        // A cached written prompt is deep-copied, never handed out by reference.
        const cached = cachedPrompts.get(String(variant.name).toLowerCase());
        if (cached && cached.kind === variant.kind && str(cached.prompt)) {
            prompt = str(cached.prompt, 12000);
            designNote = str(cached.design_note, 2000) || designNote;
            promptSource = 'cache';
        }
        const ranked = rankingById.get(String(variant.id));
        const itemRank = ranked ? int(ranked.rank, index + 1, 1, 100) : index + 1;
        const itemReason = ranked ? str(ranked.reason, 300) : '';
        const id = 'variant-' + (index + 1);
        designNotes.set(id, designNote);
        return {
            id,
            variant_id: String(variant.id),
            name: str(variant.name, 120),
            kind: variant.kind,
            prompt_source: promptSource,
            prompt: finalizeFlowPrompt(TTI, prompt, videoTitle, videoSummary),
            path: null,
            status: 'needs-flow',
            error: null,
            rank: itemRank,
            reason: itemReason,
        };
    });

    const taskId = nextId('pkg', `${channel.id}|${createdAt}`, channel.thumbnail_tasks);
    const task = {
        id: taskId,
        channel_id: str(channel.id, 80),
        mode: 'packaging_samples',
        kind: 'packaging-samples',
        template_test: false,
        title: videoTitle,
        status: 'needs-flow',
        variants: [],
        completed: 0,
        total: items.length,
        created_at: createdAt,
        updated_at: createdAt,
        message: '',
    };

    let generatorUsed = false;
    let generatorError = '';
    let generated = null;
    // A shelf is valid with a single proven style, which yields only two picks.
    // Requiring exactly three would leave such a channel unable to render any
    // sample even with a connected Flow account.
    if (typeof thumbnailImageGenerator === 'function' && items.length > 0) {
        generatorUsed = true;
        try {
            generated = await thumbnailImageGenerator({
                channelId: str(channel.id, 80),
                taskId,
                items: items.map(item => ({
                    id: item.id, name: item.name, kind: item.kind, prompt: item.prompt,
                })),
            });
        } catch (err) {
            generatorError = str(err && err.message, 200) || 'Google Flow image generation failed.';
        }
    }
    const generatedOk = generatorUsed && obj(generated).ok === true;
    // An installed generator that reports ok:false (no Flow account, engine
    // unavailable) never attempted the prompts, so nothing failed and the
    // written-prompt cache must survive.
    const attempted = generatedOk;
    const results = new Map(arr(obj(generated).items).map(row => [String(obj(row).id), obj(row)]));
    const sampleItems = [];
    const historyProof = [];
    for (const item of items) {
        const result = obj(results.get(item.id));
        const filePath = str(result.path, 1000);
        // A returned path is only proof when the file really exists. This keeps
        // a stale/missing Flow result from becoming a broken thumbnail card.
        const fileExists = !!filePath && fs.existsSync(filePath);
        if (generatedOk && fileExists) {
            item.path = filePath;
            item.status = 'done';
            sampleItems.push({
                task_id: taskId,
                variant_id: item.variant_id,
                variant_name: item.name,
                kind: item.kind,
                thumb_path: filePath,
            });
            if (item.kind === 'invented') {
                const variant = chosen.find(row => String(row.id) === item.variant_id);
                if (variant && typeof TTI.addHistory === 'function') {
                    TTI.addHistory(variant, videoTitle, videoSummary,
                        str(designNotes.get(item.id), 1200), item.prompt, filePath);
                    historyProof.push({
                        variant_id: item.variant_id,
                        rank: int(item.rank, 0, 0, 100),
                        reason: str(item.reason, 300),
                    });
                }
            }
        } else if (!attempted) {
            // Nothing was attempted. The prompts are valid and only the Flow
            // account is missing, so this is pending work, not a failure, and
            // it must not purge the written-prompt cache.
            item.status = 'needs-flow';
            item.error = null;
        } else {
            item.status = 'failed';
            item.error = str(result.error || generatorError ||
                (filePath ? 'Google Flow returned a missing image file.' : 'Google Flow did not return an image.'), 300);
        }
    }

    const succeeded = sampleItems.length;
    task.variants = items.map(item => ({
        id: str(item.id, 120),
        variant_id: str(item.variant_id, 120),
        name: str(item.name, 120),
        kind: str(item.kind, 40),
        prompt_source: str(item.prompt_source, 20),
        prompt: str(item.prompt, 12000),
        path: str(item.path, 1000) || null,
        status: str(item.status, 40),
        error: str(item.error, 300) || null,
        rank: int(item.rank, 0, 0, 100),
        reason: str(item.reason, 300),
    }));
    task.completed = succeeded;
    task.updated_at = createdAt;
    task.status = !attempted ? 'needs-flow' : (succeeded > 0 ? 'done' : 'failed');
    task.message = !attempted
        ? (generatorError || str(obj(generated).message, 200) ||
            'Google Flow samples pending; variants saved.')
        : (succeeded === items.length
            ? `${succeeded} Flow sample thumbnails saved.`
            : `${succeeded} of ${items.length} Flow samples saved.`);
    channel.thumbnail_tasks = arr(channel.thumbnail_tasks).concat([task]).slice(-100);

    // Written-prompt cache: save only a set whose prompts really came from AI
    // or from a proven template. Any real generation error — especially
    // UNSAFE_GENERATION — poisons that set, so drop the entry and let the next
    // Analyze rebuild it. A missing Flow account is not a generation error.
    if (attempted && items.some(item => !!str(item.error))) {
        const poisoned = plain(obj(channel.thumbnail_test_written_prompts));
        delete poisoned[cacheKey];
        channel.thumbnail_test_written_prompts = poisoned;
    } else if (items.length && items.every(item => item.prompt_source !== 'fallback')) {
        const cache = plain(obj(channel.thumbnail_test_written_prompts));
        // Delete before insert: assignment alone keeps a reused key at its old
        // position, so `slice(-20)` would evict the entry that was just used.
        delete cache[cacheKey];
        cache[cacheKey] = {
            title: videoTitle,
            summary: videoSummary,
            created_at: createdAt,
            items: items.map(item => ({
                name: item.name,
                kind: item.kind,
                prompt: item.prompt,
                design_note: str(designNotes.get(item.id), 2000),
                rank: int(item.rank, 0, 0, 100),
                reason: str(item.reason, 300),
            })),
        };
        const keys = Object.keys(cache).slice(-20);
        channel.thumbnail_test_written_prompts = keys.reduce((acc, key) => {
            acc[key] = cache[key];
            return acc;
        }, {});
    }

    channel.packagingShelf = TTI.cleanShelf(channel.packagingShelf);
    // cleanShelf rebuilds history rows, so re-attach rank/reason to the
    // normalized variant objects after cleaning.
    for (const proof of historyProof) {
        const variant = arr(channel.packagingShelf.variants)
            .find(row => String(row.id) === proof.variant_id);
        if (variant && variant.history && variant.history[0]) {
            variant.history[0].rank = proof.rank;
            variant.history[0].reason = proof.reason;
        }
    }
    if (succeeded > 0) {
        channel.packagingShelf.samples = {
            title: videoTitle,
            created_at: createdAt,
            task_id: taskId,
            items: sampleItems.slice(0, 6),
        };
    }
    return succeeded > 0
        ? `AI thumbnail template, ${arr(channel.packagingShelf.variants).length} packaging variants and ${succeeded} Flow samples saved.`
        : 'Google Flow samples pending; variants saved.';
}

/** An AI-generated channel plan is persisted on the parent; no child row is created. */
function applyAiChannelPlan(channel, input) {
    const plan = obj(input);
    if (!str(plan.name)) throw chainError('ai-channel-plan-invalid', 'AI channel plan has no name.');
    channel.brand = {
        name: str(plan.name, 120),
        description: str(plan.description, 20000),
        logo: str(plan.logoPrompt, 20000),
        banner: str(plan.bannerPrompt, 20000),
        handleHint: str(plan.handleHint, 80),
        rationale: str(plan.rationale, 3000),
        generatedBy: 'antigravity',
    };
    channel.angles = arr(plan.angles).map(a => obj(a)).filter(a => str(a.name, 200)).slice(0, 8).map((a, i) => ({
        id: str(a.id, 80) || `ai-angle-${i + 1}`,
        name: str(a.name, 160),
        kind: str(a.kind, 40) || 'micro',
        audience: str(a.audience, 300),
        market: str(a.market, 300),
        score: Number(a.score) || 0,
        generatedBy: 'antigravity',
    }));
    if (channel.angles.length) {
        channel.niche = Object.assign({}, channel.angles[0], { pickedAt: now(), generatedBy: 'antigravity' });
    }
    channel.channelPlan = plain(Object.assign({}, plan, {
        suggestions: {
            name: [str(plan.name, 120)],
            description: [str(plan.description, 3000)],
            logo: [str(plan.logoPrompt, 3000)],
            banner: [str(plan.bannerPrompt, 3000)],
        },
        generatedBy: 'antigravity',
        createdAt: now(),
    }));
    channel.workspaceSource = 'antigravity';
    return channel.channelPlan;
}

/**
 * A local branding draft only. Never signs in or creates a live channel.
 * `persistChild=false` prepares the draft for content generation without
 * adding a second channel row to Saved channels (ROUND 48).
 */
function buildChainChildDraft(channel, persistChild) {
    if (!arr(channel.angles).length) {
        const suggested = suggestAngles(channel, 'micro', 5);
        if (Array.isArray(suggested)) channel.angles = suggested;
    }
    const angle = arr(channel.angles)[0] || null;
    if (angle && !str(obj(channel.niche).name)) {
        channel.niche = {
            angleId: String(angle.id), name: str(angle.name, 120), kind: angle.kind || 'micro',
            market: angle.market, audience: angle.audience, pickedAt: now(),
        };
    }
    if (!str(channel.brand.name)) {
        const names = brandGenerate(channel, 'name', 5, '');
        if (names && names.ok === false) channel.brand.name = titleCase(subjectOf(channel)).slice(0, 80);
    }
    const brand = channel.brand;
    const label = str(brand.name, 80) || titleCase(subjectOf(channel)).slice(0, 80) || 'New channel';
    if (!str(brand.description)) brand.description = brandText(channel, 'description', label);
    if (!str(brand.logo)) brand.logo = brandText(channel, 'logo', label);
    if (!str(brand.banner)) brand.banner = brandText(channel, 'banner', label);
    if (arr(channel.children).some(child => str(child.name).toLowerCase() === label.toLowerCase())) return null;
    const child = Store.defaultChannel({
        id: nextId('child', `${channel.id}|${label}`, channel.children),
        source: channelSource(channel),
        url: str(channel.url, 1000),
        name: label,
        handle: `@${label.replace(/[^a-z0-9]/gi, '').slice(0, 30)}`,
        scope: channel.scope,
        transcriptLimit: channel.transcriptLimit,
        videosToStudy: channel.videosToStudy,
        voice: channel.voice,
        auto: channel.auto,
        testMode: channel.testMode,
        webProviders: normalizeWebProviders(channel.webProviders),
        visualMode: channel.visualMode,
        aspectRatio: channel.aspectRatio,
        status: 'ready',
        research: plain(channel.research),
        transcripts: plain(channel.transcripts),
        selectedTranscripts: plain(channel.selectedTranscripts),
        angles: plain(channel.angles),
        niche: plain(channel.niche),
        brand: plain(channel.brand),
        schedule: plain(channel.schedule),
        prompts: plain(channel.prompts),
        template: plain(channel.template),
        metadata: plain(channel.metadata),
        thumbnails: plain(channel.thumbnails),
        ideas: plain(channel.ideas),
        thumbnailTemplate: plain(channel.thumbnailTemplate),
        thumbnailPrompt: str(channel.thumbnailPrompt, 1800),
        thumbnailReference: str(channel.thumbnailReference, 1000),
        notes: `Local one-click automation draft from ${channel.name}. No live channel was created.`,
        templateStyle: suggestStyle(`${label} ${channel.notes}`),
        parentId: channel.id,
        createdAt: now(),
    });
    if (persistChild !== false) channel.children.push(child);
    return child;
}

/** Run all stages in memory, then write state exactly once. */
async function runAutomationChain(channel, payload, created) {
    const p = obj(payload);
    const force = bool(p.force, false);
    const stages = automationStageRows();
    const stageStatus = Object.create(null);
    // A failed chain must still expose all eight canonical rows so the UI can
    // distinguish "not run" from "missing".
    STAGE_DEFS.forEach((def) => markStageStatus(stageStatus, def.key, 'pending', '', null));
    const ctx = stageCtx(channel, p.actionId);
    let currentStage = AUTOMATION_STAGES[0].key;
    let failureStage = null;
    let emittedFailureKey = null;
    const emittedRunningKeys = new Set();
    channel.automation = {
        status: 'running', stages: plain(stages), completed: 0, total: STAGE_DEFS.length,
        at: now(), updatedAt: now(), error: null,
    };
    channel.stageStatus = plain(stageStatus);

    const finish = (status, error) => {
        channel.automation = {
            status,
            stages: plain(stages),
            completed: status === 'complete' ? STAGE_DEFS.length : 0,
            total: STAGE_DEFS.length,
            at: now(),
            updatedAt: now(),
            error: error ? str(error, 1000) : null,
        };
        channel.stageStatus = plain(stageStatus);
        syncGlobalIdeas();
    };
    const actionResult = (value) => withActionId(value, p.actionId);

    try {
        // 1. Research: the main-process IPC boundary supplies a sanitized
        // YouTube Data API context. A failed lookup fails this stage; never
        // fall back to fabricated research and report success.
        currentStage = 'research';
        const lookupFailure = obj(p.lookupFailure);
        if (str(lookupFailure.code) || str(lookupFailure.error)) {
            channel.status = 'error';
            // A bridge-side AI failure already emitted its own typed event.
            // Preserve that stage so the final response and persisted state
            // do not contradict the live tracker.
            const lookupStage = str(lookupFailure.stage);
            if (STAGE_DEFS.some((stage) => stage.key === lookupStage)) failureStage = lookupStage;
            const err = chainError(str(lookupFailure.code, 60) || 'research-lookup-failed',
                str(lookupFailure.error, 400) || 'YouTube channel research could not be completed.');
            err.retryable = lookupFailure.retryable === true;
            throw err;
        }
        const researchContext = {
            channelIdentity: obj(p.channelIdentity),
            recentVideos: arr(p.recentVideos),
            transcripts: arr(p.transcripts),
            aiWorkspace: obj(p.aiWorkspace),
            statsUnavailable: bool(p.statsUnavailable, false),
            statsErrorCode: str(p.statsErrorCode, 60),
        };
        const priorResearch = arr(channel.research)[0];
        let research = priorResearch;
        if (!research || force) {
            channel.status = 'researching';
            research = buildResearch(channel, force, researchContext);
            if (!research || research.ok === false) {
                channel.status = 'error';
                // Real captions are a separate, fail-closed stage in R55.
                if (research && research.code === 'transcripts-missing') failureStage = 'transcripts';
                throw chainError((research && research.code) || 'research-failed',
                    (research && research.message) || (research && research.error) || 'Research could not be derived.');
            }
            channel.research = [research];
            channel.transcripts = arr(research.transcripts);
            const knownIds = new Set(arr(research.transcripts).map(t => String(t.id)));
            channel.selectedTranscripts = arr(channel.selectedTranscripts).filter(t => knownIds.has(String(t)));
            const identity = obj(researchContext.channelIdentity);
            if (str(identity.title)) channel.name = str(identity.title, 120);
            if (str(identity.handle)) channel.handle = str(identity.handle, 120);
        }
        channel.status = 'ready';
        const researchLabel = research.generatedBy === 'antigravity'
            ? 'Antigravity research synthesis'
            : (research.sourceType === 'youtube-data-api'
                ? 'YouTube Data API research'
                : (research.sourceType === 'local-estimate' ? 'Offline research estimate' : 'Research'));
        automationMark(stages, stageStatus, ctx, currentStage, 'complete',
            `${researchLabel}: ${arr(research.videos).length} video(s) for ` +
            `${str(research.name || channel.name, 120)}.`);

        // 2. Transcripts. Bridge-owned since ROUND 56: the rows are persisted
        // here (automationMark skips the event) while main.js emits
        // running / complete / failed around the yt-dlp caption fetch. Analyze
        // never applies fabricated captions or invented view counts
        // (buildResearch fails closed when an AI workspace is present but
        // captions are missing).
        currentStage = 'transcripts';
        automationMark(stages, stageStatus, ctx, currentStage, 'running', 'Preparing transcripts');
        const transcriptCount = arr(research.transcripts).length;
        const derivedTranscripts = arr(research.transcripts).filter(t => str(t.status) === 'derived').length;
        const transcriptDetail = derivedTranscripts
            ? `${transcriptCount} transcript reference(s) from local estimates; not used for AI generation.`
            : `${transcriptCount} real caption reference(s) prepared for AI generation.`;
        automationMark(stages, stageStatus, ctx, currentStage, 'complete', transcriptDetail);

        // ROUND 49: production Analyze always supplies an AI workspace. The
        // deterministic generator remains only for direct legacy engine calls.
        const aiWorkspace = obj(p.aiWorkspace);
        const hasAiPayload = Object.keys(aiWorkspace).length > 0;
        const useAi = !!str(obj(aiWorkspace.research).brief) &&
            arr(obj(aiWorkspace.video_ideas).ideas).length >= 6 &&
            !!str(obj(aiWorkspace.channel_creation).name);
        if (hasAiPayload && !useAi) {
            throw chainError('ai-workspace-incomplete',
                'Antigravity did not return all required workspace artifacts.');
        }
        let bundle = {};
        if (!useAi) {
            const generateBundle = loadContentGenerator();
            const topic = subjectOf(channel);
            const audience = audienceFrom(channel.notes, topic);
            const genOpts = Object.assign({}, plain(p), {
                channelName: str(channel.name, 200),
                topic,
                audience,
                force,
                testMode: bool(channel.testMode, false),
                channelId: channel.id,
                source: channelSource(channel),
                transcriptLimit: channel.transcriptLimit,
                videosToStudy: channel.videosToStudy,
                scope: channel.scope,
                webProviders: normalizeWebProviders(channel.webProviders),
                visualMode: channel.visualMode,
                aspectRatio: channel.aspectRatio,
                channelIdentity: plain(researchContext.channelIdentity),
                recentVideos: arr(researchContext.recentVideos).map(v => plain(v)),
            });
            bundle = generateBundle ? plain(generateBundle(channel, genOpts)) || {} : {};
        }

        // 2. Script template: generated by Antigravity in production.
        currentStage = 'script_template';
        if (useAi) {
            channel.template = buildAiTemplate(aiWorkspace.script_template, channel);
            automationMark(stages, stageStatus, ctx, currentStage, 'complete',
                'AI script template generated with {topic}, {audience}, {hook} and {cta}.');
        } else {
            channel.template = sanitizeTemplate(bundle.template, channel);
            if (str(bundle.script, 20000)) channel.template.script = str(bundle.script, 20000);
            if (bundle.quality !== undefined) channel.template.quality = plain(bundle.quality);
            const templateStage = bundleStage(bundle, 'script_template',
                'Script template saved with {topic}, {audience}, {hook} and {cta}.');
            automationMark(stages, stageStatus, ctx, currentStage, templateStage.status, templateStage.detail,
                templateStage.status === 'failed'
                    ? typedStageError('automation-failed', templateStage.detail, false) : null);
        }

        // 3. Video ideas: original AI ideas; competitor uploads are evidence only.
        currentStage = 'video_ideas';
        if (useAi) {
            channel.ideas = buildAiIdeas(channel, obj(aiWorkspace.video_ideas).ideas, research);
            if (channel.ideas.length !== 6) {
                throw chainError('ai-ideas-incomplete', 'Antigravity returned fewer than six original ideas.');
            }
            automationMark(stages, stageStatus, ctx, currentStage, 'complete',
                `${channel.ideas.length} original AI idea(s) generated from real transcripts; no competitor title copied.`);
        } else {
            channel.ideas = buildChainIdeas(channel, bundle.ideas);
            const ideasStage = bundleStage(bundle, 'video_ideas',
                `${channel.ideas.length} competitor-formula idea(s) generated.`);
            automationMark(stages, stageStatus, ctx, currentStage, ideasStage.status, ideasStage.detail,
                ideasStage.status === 'failed'
                    ? typedStageError('automation-failed', ideasStage.detail, false) : null);
        }

        // 4. Metadata. Merge into the saved object: Regenerate refreshes the
        // generated result but must not erase the user's prompt/brief/oneOff.
        currentStage = 'metadata';
        if (useAi) {
            channel.metadata = mergeGeneratedMetadata(channel.metadata,
                buildAiMetadata(channel, aiWorkspace.metadata));
            automationMark(stages, stageStatus, ctx, currentStage, 'complete',
                'AI metadata template and quality saved.');
        } else {
            channel.metadata = mergeGeneratedMetadata(channel.metadata,
                buildChainMetadata(channel, bundle));
            const metadataStage = bundleStage(bundle, 'metadata', 'Channel metadata and quality saved.');
            automationMark(stages, stageStatus, ctx, currentStage, metadataStage.status, metadataStage.detail,
                metadataStage.status === 'failed'
                    ? typedStageError('automation-failed', metadataStage.detail, false) : null);
        }

        // 5. Thumbnail template and prompt.
        currentStage = 'thumbnail_template';
        if (useAi) {
            channel.thumbnails = buildAiThumbnails(channel, aiWorkspace.thumbnail_template);
            channel.thumbnailTemplate = plain(channel.thumbnails);
            channel.thumbnailPrompt = str(channel.thumbnails.promptTemplate, 1800);
            channel.thumbnailReference = str(channel.thumbnails.referencePath, 1000);
            // Packaging variants and real Google Flow samples are additive to
            // this stage; a Flow outage must never fail the Analyze chain.
            const packagingDetail = await applyPackagingVariants(channel, aiWorkspace.thumbnail_template, research);
            automationMark(stages, stageStatus, ctx, currentStage, 'complete', packagingDetail);
        } else {
            channel.thumbnails = buildChainThumbnails(channel, bundle);
            channel.thumbnailTemplate = Object.keys(obj(bundle.thumbnailTemplate)).length
                ? plain(obj(bundle.thumbnailTemplate))
                : {
                    promptInstructions: channel.thumbnails.promptInstructions,
                    headline: channel.thumbnails.headline,
                    subline: channel.thumbnails.subline,
                    style: channel.thumbnails.style,
                    referencePath: channel.thumbnails.referencePath,
                };
            channel.thumbnailPrompt = str(bundle.thumbnailPrompt, 1800) || channel.thumbnails.promptInstructions;
            channel.thumbnailReference = str(bundle.thumbnailReference, 1000) || str(channel.thumbnails.referencePath, 1000);
            const thumbnailStage = bundleStage(bundle, 'thumbnail_template', 'Thumbnail template, prompt and reference saved.');
            automationMark(stages, stageStatus, ctx, currentStage, thumbnailStage.status, thumbnailStage.detail,
                thumbnailStage.status === 'failed'
                    ? typedStageError('automation-failed', thumbnailStage.detail, false) : null);
        }

        // 6. Channel creation is a local AI plan only. It is stored on the
        // analyzed channel and never creates a live channel or duplicate row.
        currentStage = 'channel_creation';
        // Running for this stage is engine-owned (the bridge does not emit it).
        automationMark(stages, stageStatus, ctx, currentStage, 'running', 'Preparing channel draft');
        let childDetail = 'Local branding draft skipped; content stages completed.';
        let childFailure = null;
        try {
            if (useAi) {
                const plan = applyAiChannelPlan(channel, aiWorkspace.channel_creation);
                childDetail = `AI channel plan "${str(plan.name, 80)}" generated; one channel saved, no live channel created.`;
            } else {
                const draft = buildChainChildDraft(channel, false);
                if (draft) childDetail = `Local branding draft "${draft.name}" prepared; one channel saved, no live channel created.`;
            }
        } catch (e) {
            childFailure = typedStageError('channel-plan-failed',
                `Channel plan failed (${str(e.message, 120)}); one channel saved, no live channel created.`, false);
            childDetail = childFailure.message;
        }
        automationMark(stages, stageStatus, ctx, currentStage,
            childFailure ? 'failed' : 'complete', childDetail, childFailure);

        // 7. Saved. Running for this stage is engine-owned as well.
        currentStage = 'saved';
        automationMark(stages, stageStatus, ctx, currentStage, 'running', 'Saving workspace');
        if (created && !arr(state.channels).some(row => String(row.id) === String(channel.id))) {
            state.channels.push(channel);
        }
        syncGlobalIdeas();
        automationMark(stages, stageStatus, ctx, currentStage, 'complete',
            `"${channel.name}" and its content are in Saved channels.`);

        automationMergeStageStatus(stageStatus, bundle.stageStatus);
        const failedStage = stages.find(stage => stage.status === 'failed');
        const quality = useAi ? { score: 100, passed: true, issues: [] } : obj(bundle.quality);
        const qualityFailed = quality.passed === false;
        if (failedStage || qualityFailed) {
            // A generator failure is a real chain failure: do not report success,
            // and do not leave a newly created channel in Saved channels.
            const reason = qualityFailed
                ? `Content quality did not pass (${int(quality.score, 0, 0, 100)}/100).`
                : `${failedStage.label} stage failed.`;
            removeCreatedChannel(channel, created);
            finish('failed', reason);
            persist(`Automation failed for "${channel.name}": ${reason}`, 'error', channel.id);
            return actionResult(chainFailure('automation-failed', reason,
                failedStage ? failedStage.key : currentStage, false));
        }
        finish('complete', null);
        persist(`Automation complete for "${channel.name}" (${stages.length} stages).`, 'info', channel.id);
        return actionResult(ok({ channel: plain(channel), stages: plain(stages), state: getState(), created: !!created }));
    } catch (err) {
        const key = failureStage || currentStage;
        const code = str(err && err.code, 60) || `${key}-failed`;
        const typed = typedStageError(code, str(err && err.message, 400),
            (err && err.retryable === true) ? true : stageRetryable(code));
        if (key !== emittedFailureKey) {
            // Early AI failures can reach the catch before a normally paced
            // running event. Emit the running signal for engine-owned stages
            // exactly once so the UI never shows a bare failed row. transcripts
            // is bridge-owned (ROUND 56): main.js emits its running event.
            const statusNow = str(obj(stageStatus[key]).status, 20);
            if (key === 'channel_creation' &&
                (statusNow === 'pending' || statusNow === '') && !emittedRunningKeys.has(key)) {
                const detail = 'Preparing channel draft';
                markStageStatus(stageStatus, key, 'running', detail, null);
                emitStageEvent(ctx, key, 'running', detail, null);
                emittedRunningKeys.add(key);
            }
            automationMark(stages, stageStatus, ctx, key, 'failed', str(err.message, 500), typed);
            emittedFailureKey = key;
        }
        removeCreatedChannel(channel, created);
        finish('failed', str(err.message, 1000));
        persist(`Automation failed at ${key} for "${channel.name}": ${err.message}`, 'error', channel.id);
        return actionResult({
            ok: false, code, message: str(err.message, 400), stage: key, retryable: typed.retryable,
        });
    }
}

/** channels-add creation logic, reused by channel-research-start without persisting. */
function buildChannelFromSource(p) {
    const source = str(p.source || p.url || p.name, 500);
    if (!source) return fail('missing-source', 'Add a YouTube URL, @handle or channel name first.');
    const derived = channelSource({ source });
    const name = titleCase(str((source.match(/^https?:\/\/[^\/]+\/@?([^/?#]+)/i) || [])[1] || derived, 120)) || 'New channel';
    const channel = Store.defaultChannel({
        id: nextId('ch', source, state.channels),
        source,
        url: source,
        name,
        handle: `@${name.replace(/[^a-z0-9]/gi, '').slice(0, 30)}`,
        scope: p.scope === 'all' ? 'all' : 'latest30',
        transcriptLimit: int(p.transcriptLimit, 3, 1, 20),
        videosToStudy: int(p.videosToStudy, 30, 1, 500),
        voice: str(p.voice, 120),
        auto: bool(p.auto, true),
        testMode: bool(p.testMode, false),
        visualMode: str(p.visualMode, 80) || 'inherit',
        aspectRatio: ['16:9', '9:16', '1:1'].includes(p.aspectRatio) ? p.aspectRatio : '16:9',
        createdAt: now(),
    });
    if (p.webProviders !== undefined) {
        channel.webProviders = normalizeWebProviders(p.webProviders);
        channel.template = Object.assign({}, channel.template, { webProviders: channel.webProviders });
    }
    return channel;
}

// ------------------------------------------------------------- dispatch

async function dispatch(action, payload) {
    const p = obj(payload);
    const id = p.id === undefined ? '' : String(p.id);

    switch (String(action || '')) {
        case 'settings-update': {
            const patch = obj(p.patch);
            applySettingsPatch(patch);
            persist(`Settings updated${'enabled' in patch ? ` (autopilot ${state.enabled ? 'on' : 'off'})` : ''}.`);
            return ok({ state: getState() });
        }

        case 'channels-add': {
            const source = str(p.source || p.url || p.name, 500);
            if (!source) return fail('missing-source', 'Add a YouTube URL, @handle or channel name first.');
            const derived = channelSource({ source });
            const name = titleCase(str((source.match(/^https?:\/\/[^\/]+\/@?([^/?#]+)/i) || [])[1] || derived, 120)) || 'New channel';
            const channel = Store.defaultChannel({
                id: nextId('ch', source, state.channels),
                source,
                url: source,
                name,
                handle: `@${name.replace(/[^a-z0-9]/gi, '').slice(0, 30)}`,
                scope: p.scope === 'all' ? 'all' : 'latest30',
                transcriptLimit: int(p.transcriptLimit, 3, 1, 20),
                voice: str(p.voice, 120),
                auto: bool(p.auto, true),
                testMode: bool(p.testMode, false),
                createdAt: now(),
            });
            // webProviders is additive; the store does not persist it across reloads,
            // so keep it on the in-memory channel as well when supplied.
            if (p.webProviders !== undefined) {
                channel.webProviders = normalizeWebProviders(p.webProviders);
                // template survives save/load, so mirror the choice there too.
                channel.template = Object.assign({}, channel.template, { webProviders: channel.webProviders });
            }
            state.channels.push(channel);
            persist(`Channel "${channel.name}" added.`, 'info', channel.id);
            return ok({ channel: plain(channel), state: getState() });
        }

        // ROUND 45: one-click full chain. Both actions persist exactly once.
        case 'research-start': {
            const target = findChannel(id);
            if (!target) return withActionId(chainFailure('not-found', 'That channel no longer exists.'), p.actionId);
            return runAutomationChain(target, p, false);
        }

        case 'channel-research-start': {
            const source = str(p.source || p.url || p.name, 500);
            if (!source) return withActionId(
                chainFailure('missing-source', 'Add a YouTube URL, @handle or channel name first.'), p.actionId);
            const key = analyzeSourceKey(source);
            // ROUND 48: one URL owns one saved channel. Repeat Analyze refreshes
            // that row instead of creating parent/child duplicates each time.
            const existing = key
                ? arr(state.channels).find(c => !c.deletedAt && analyzeSourceKey(channelSource(c)) === key)
                : null;
            // Same canonical YouTube channel, different pasted form (URL vs
            // @handle) must still reuse one saved row.
            const identityId = str(obj(p.channelIdentity).id, 120);
            const byIdentity = identityId
                ? arr(state.channels).find(c => {
                    if (!c || c.deletedAt) return false;
                    const research = arr(c.research)[0] || {};
                    return str(obj(research.channelIdentity).id) === identityId;
                })
                : null;
            const target = existing || byIdentity || buildChannelFromSource(p);
            if (target && target.ok === false) return withActionId(
                chainFailure(target.code, target.error || target.message), p.actionId);
            if (!existing) state.channels.push(target);
            return runAutomationChain(target, Object.assign({}, p, { force: true }), !existing);
        }

        case 'channels-update': {
            const channel = findChannel(id);
            if (!channel) return fail('not-found', 'That channel no longer exists.', { id });
            const patch = obj(p.patch);
            const allowed = ['name', 'url', 'handle', 'scope', 'transcriptLimit', 'voice', 'auto', 'notes',
                // Stage 8 child drafts: `selected` drives daily-run inclusion.
                // `auto` alone defaults to true and cannot express confirmation.
                'selected', 'status', 'niche', 'prompts', 'template', 'metadata', 'thumbnails', 'schedule', 'brand',
                'visualMode', 'avatarPath', 'avatarOn', 'avatarName', 'aspectRatio', 'aspect_ratio',
                'testMode', 'webProviders', 'aiMotionEnabled',
                'thumbnailTemplate', 'thumbnailPrompt', 'thumbnailReference',
                // Thumbnail Template stage (stage 7): bounded, sanitized on write.
                'autoThumbnailTest', 'thumbnailPromptInstructions', 'packagingShelf',
                'thumbnail_tasks', 'thumbnailTemplateId', 'thumbnail_test_written_prompts',
                'angles', 'angleSuggestions', 'savedAngleSets', 'avatarPrompt'];
            for (const key of allowed) {
                if (!(key in patch)) continue;
                if (key === 'scope') channel.scope = patch.scope === 'all' ? 'all' : 'latest30';
                else if (key === 'transcriptLimit') channel.transcriptLimit = int(patch[key], 3, 1, 20);
                else if (key === 'auto') channel.auto = bool(patch[key], true);
                else if (key === 'selected') channel.selected = bool(patch[key], true);
                else if (key === 'testMode') channel.testMode = bool(patch[key], false);
                else if (key === 'webProviders') {
                    channel.webProviders = normalizeWebProviders(patch[key]);
                    channel.template = Object.assign({}, obj(channel.template), { webProviders: channel.webProviders });
                }
                else if (key === 'aiMotionEnabled') channel.aiMotionEnabled = bool(patch[key], false);
                else if (key === 'thumbnailTemplate') channel.thumbnailTemplate = obj(patch[key]);
                else if (key === 'thumbnailPrompt') channel.thumbnailPrompt = str(patch[key], 1800);
                else if (key === 'thumbnailReference') channel.thumbnailReference = str(patch[key], 1000);
                else if (key === 'autoThumbnailTest') channel.autoThumbnailTest = bool(patch[key], true);
                else if (key === 'thumbnailPromptInstructions') channel.thumbnailPromptInstructions = str(patch[key], 20000);
                else if (key === 'packagingShelf') channel.packagingShelf = Store.normalizePackagingShelf(patch[key]);
                else if (key === 'thumbnail_tasks') channel.thumbnail_tasks = Store.normalizeThumbnailTasks(patch[key]);
                else if (key === 'thumbnailTemplateId') channel.thumbnailTemplateId = str(patch[key], 120) || null;
                else if (key === 'thumbnail_test_written_prompts') {
                    channel.thumbnail_test_written_prompts = Store.normalizeWrittenPromptCache(patch[key]);
                }
                else if (key === 'visualMode') channel.visualMode = normalizeVisualMode(patch[key]);
                else if (key === 'aspectRatio' || key === 'aspect_ratio') {
                    // ROUND 31: only the three Create Video frames are valid.
                    channel.aspectRatio = ['16:9', '9:16', '1:1'].includes(patch[key]) ? patch[key] : '16:9';
                }
                else if (key === 'avatarOn') channel.avatarOn = bool(patch[key], false);
                else if (key === 'avatarPath') channel.avatarPath = str(patch[key], 1000);
                else if (key === 'avatarName') channel.avatarName = str(patch[key], 200);
                else if (key === 'schedule') channel.schedule = Store.normalizeSchedule(patch[key]);
                else if (key === 'status') channel.status = ['idle', 'researching', 'ready', 'error'].includes(patch[key]) ? patch[key] : channel.status;
                else if (key === 'brand') channel.brand = Object.assign(channel.brand, obj(patch[key]));
                else if (key === 'angles' || key === 'angleSuggestions') {
                    channel[key] = arr(patch[key]).slice(0, 50).map(v => plain(v));
                }
                else if (key === 'savedAngleSets') {
                    channel[key] = arr(patch[key]).slice(0, 20).map(v => plain(v));
                }
                else if (key === 'avatarPrompt') channel.avatarPrompt = str(patch[key], 2000);
                else channel[key] = plain(patch[key]);
            }
            persist(`Channel "${channel.name}" updated.`, 'info', channel.id);
            return ok({ channel: plain(channel), state: getState() });
        }

        case 'channels-delete': {
            const index = arr(state.channels).findIndex(c => String(c.id) === id);
            let removed = null;
            if (index >= 0) {
                [removed] = state.channels.splice(index, 1);
            } else {
                for (const parent of arr(state.channels)) {
                    const childIndex = arr(parent.children).findIndex(c => String(c.id) === id);
                    if (childIndex >= 0) { [removed] = parent.children.splice(childIndex, 1); break; }
                }
            }
            if (!removed) return fail('not-found', 'That channel no longer exists.', { id });
            syncGlobalIdeas();
            persist(`Channel "${removed.name}" deleted.`, 'warn', removed.id);
            return ok({ channel: plain(removed), state: getState() });
        }

        case 'channels-research': {
            const channel = findChannel(id);
            if (!channel) return fail('not-found', 'That channel no longer exists.', { id });
            const lookupFailure = obj(p.lookupFailure);
            if (str(lookupFailure.code) || str(lookupFailure.error)) {
                channel.status = 'error';
                return fail(str(lookupFailure.code, 60) || 'research-lookup-failed',
                    str(lookupFailure.error, 400) || 'YouTube channel research could not be completed.');
            }
            const cached = arr(channel.research)[0];
            const hasAi = Object.keys(obj(p.aiWorkspace)).length > 0;
            if (cached && !bool(p.force, false) && !hasAi) {
                return ok({ result: plain(cached), state: getState(), cached: true });
            }
            if (!hasAi || !bool(p.full, false)) {
                // Refresh and retry actions stay research-only. Full Analyze
                // sends full:true and runs the complete AI chain below.
                channel.status = 'researching';
                const result = buildResearch(channel, bool(p.force, false), {
                    channelIdentity: obj(p.channelIdentity),
                    recentVideos: arr(p.recentVideos),
                    transcripts: arr(p.transcripts),
                    aiWorkspace: obj(p.aiWorkspace),
                    statsUnavailable: bool(p.statsUnavailable, false),
                    statsErrorCode: str(p.statsErrorCode, 60),
                });
                if (result && result.ok === false) { channel.status = 'error'; return result; }
                channel.research = [result];
                const known = new Set(arr(result.transcripts).map(t => String(t.id)));
                channel.transcripts = arr(result.transcripts);
                channel.selectedTranscripts = arr(channel.selectedTranscripts).filter(t => known.has(String(t)));
                channel.status = 'ready';
                persist(`Research derived ${result.videos.length} video(s) and ${result.transcripts.length} transcript(s) for "${channel.name}".`,
                    'info', channel.id);
                return ok({ result: plain(result), state: getState() });
            }
            // ROUND 49: Analyze from the Research panel runs the same full AI
            // chain as Home Analyze, not just a research-only rewrite.
            const run = await runAutomationChain(channel, Object.assign({}, p, { force: true }), false);
            if (!run.ok) return run;
            const research = arr(obj(run.channel).research)[0] || {};
            return ok({ result: plain(research), channel: run.channel, stages: run.stages, state: getState() });
        }

        // ROUND 59: research-only annotations. No stage events, no AI, no
        // transcript/settings mutation. All data stays inside research[0].
        case 'channels-research-video': {
            const channel = findChannel(id);
            const research = channel && arr(channel.research)[0];
            if (!research) return fail('research-required', 'Research this channel first.', { id });
            const videoId = str(p.videoId, 160);
            const ids = new Set(arr(research.videos).map(video => videoIdentity(video)).filter(Boolean));
            if (!videoId || !ids.has(videoId)) return fail('video-not-found', 'That researched video is not in this snapshot.', { id, videoId });
            const pinned = new Set(arr(research.pinnedVideoIds).map(v => str(v, 160)));
            const excluded = new Set(arr(research.excludedVideoIds).map(v => str(v, 160)));
            const notes = obj(research.researchNotes);
            if (p.pinned !== undefined) {
                if (bool(p.pinned, false)) { pinned.add(videoId); excluded.delete(videoId); }
                else pinned.delete(videoId);
            }
            if (p.excluded !== undefined) {
                if (bool(p.excluded, false)) { excluded.add(videoId); pinned.delete(videoId); }
                else excluded.delete(videoId);
            }
            if (p.note !== undefined) {
                const note = str(p.note, 400);
                if (note) notes[videoId] = note; else delete notes[videoId];
            }
            research.pinnedVideoIds = [...pinned].slice(0, 500);
            research.pinned_video_ids = research.pinnedVideoIds.slice();
            research.excludedVideoIds = [...excluded].slice(0, 500);
            research.excluded_video_ids = research.excludedVideoIds.slice();
            research.researchNotes = plain(notes);
            research.research_notes = plain(notes);
            persist(`Research source updated for "${channel.name}".`, 'info', channel.id);
            return ok({ pinned: research.pinnedVideoIds.slice(), excluded: research.excludedVideoIds.slice(),
                notes: plain(notes), state: getState() });
        }

        case 'channels-research-collection': {
            const channel = findChannel(id);
            const research = channel && arr(channel.research)[0];
            if (!research) return fail('research-required', 'Research this channel first.', { id });
            const name = str(p.name, 80);
            const collections = arr(research.researchCollections).filter(c => c && typeof c === 'object');
            const targetId = str(p.collectionId, 120);
            const remove = bool(p.remove, false);
            if (remove) {
                const kept = collections.filter(c => str(c.id, 120) !== targetId && str(c.name, 80) !== name);
                research.researchCollections = kept.slice(0, 20);
                research.research_collections = plain(kept.slice(0, 20));
                persist(`Research collection removed from "${channel.name}".`, 'info', channel.id);
                return ok({ collections: plain(research.researchCollections), state: getState() });
            }
            if (!name) return fail('name-required', 'Give the research collection a name.', { id });
            const ids = new Set(arr(research.videos).map(video => videoIdentity(video)).filter(Boolean));
            const videoIds = arr(p.videoIds).map(v => str(v, 160)).filter(v => ids.has(v)).slice(0, 500);
            if (!videoIds.length) return fail('no-videos', 'Select at least one saved research video.', { id });
            const existing = collections.find(c => str(c.id, 120) === targetId || str(c.name, 80) === name);
            const collection = Object.assign({}, existing || {}, {
                id: existing ? str(existing.id, 120) : nextId('col', `${channel.id}|${name}|${now()}`, collections),
                name, videoIds, updatedAt: now(),
            });
            const updated = existing
                ? collections.map(c => c === existing ? collection : c)
                : [collection].concat(collections);
            research.researchCollections = updated.slice(0, 20);
            research.research_collections = plain(research.researchCollections);
            persist(`Research collection "${name}" saved for "${channel.name}".`, 'info', channel.id);
            return ok({ collections: plain(research.researchCollections), state: getState() });
        }

        case 'channels-research-borrow': {
            const channel = findChannel(id);
            const research = channel && arr(channel.research)[0];
            if (!research) return fail('research-required', 'Research this channel first.', { id });
            const source = findChannel(p.sourceChannelId);
            const sourceResearch = source && arr(source.research)[0];
            if (!sourceResearch) return fail('source-not-found', 'No researched channel was selected.', { id });
            const wanted = arr(p.videoIds).map(v => str(v, 160)).filter(Boolean);
            const borrowed = arr(sourceResearch.videos)
                .filter(video => !wanted.length || wanted.includes(videoIdentity(video)))
                .slice(0, 500)
                .map(video => normalizeResearchVideo(video, arr(research.topics)));
            const known = new Set(arr(research.videos).map(video => videoIdentity(video)).filter(Boolean));
            const additions = borrowed.filter(video => video.id && !known.has(video.id));
            if (!additions.length) return ok({ borrowed: 0, state: getState(), unchanged: true });
            research.videos = arr(research.videos).concat(additions);
            finalizeResearchSnapshot(research, arr(research.topics), research);
            persist(`Borrowed ${additions.length} research source(s) into "${channel.name}".`, 'info', channel.id);
            return ok({ borrowed: additions.length, state: getState() });
        }

        case 'channels-research-snapshot': {
            const channel = findChannel(id);
            const research = channel && arr(channel.research)[0];
            if (!research) return fail('research-required', 'Research this channel first.', { id });
            const snapshot = {
                at: now(),
                subscribers: obj(research.channel).subscriberCount === null ? 0
                    : int(obj(research.channel).subscriberCount, 0, 0, 1000000000),
                views: obj(research.channel).viewCount === null ? 0
                    : int(obj(research.channel).viewCount, 0, 0, 1000000000000),
                videos: arr(research.videos).length,
                transcriptsReady: arr(research.transcripts).filter(t => str(obj(t).status) === 'ready').length,
            };
            channel.researchSnapshots = [snapshot].concat(arr(channel.researchSnapshots)).slice(0, 30);
            persist(`Dated research snapshot saved for "${channel.name}".`, 'info', channel.id);
            return ok({ snapshot, state: getState() });
        }

        case 'transcripts-select': {
            const channel = findChannel(id);
            if (!channel) return fail('not-found', 'That channel no longer exists.', { id });
            const ids = arr(p.transcriptIds).map(String);
            const known = new Set(arr(channel.transcripts).map(t => String(t.id)));
            const selected = new Set(arr(channel.selectedTranscripts).map(String));
            for (const transcriptId of ids) {
                if (!known.has(transcriptId)) continue;
                if (bool(p.use, true)) selected.add(transcriptId); else selected.delete(transcriptId);
            }
            channel.selectedTranscripts = [...selected];
            persist(`${selected.size} transcript(s) selected for "${channel.name}".`, 'info', channel.id);
            return ok({ selectedTranscripts: plain(channel.selectedTranscripts), state: getState() });
        }

        case 'angles-suggest': {
            const channel = findChannel(id);
            if (!channel) return fail('not-found', 'That channel no longer exists.', { id });
            const count = int(p.count, 10, 1, 50);
            const kind = ['micro', 'bend', 'same'].includes(p.kind) ? p.kind : 'micro';
            const angles = suggestAngles(channel, kind, count);
            if (!Array.isArray(angles)) return angles;
            channel.angles = angles;
            persist(`${angles.length} ${kind} angle(s) available for "${channel.name}".`, 'info', channel.id);
            return ok({ angles: plain(angles), state: getState() });
        }

        case 'niche-pick': {
            const channel = findChannel(id);
            if (!channel) return fail('not-found', 'That channel no longer exists.', { id });
            const angle = arr(channel.angles).find(a => String(a.id) === String(p.angleId));
            if (!angle) return fail('angle-not-found', 'That angle no longer exists. Suggest angles again.', { id });
            channel.niche = {
                angleId: String(angle.id), name: angle.name, kind: angle.kind || 'same',
                market: angle.market, audience: angle.audience, pickedAt: now(),
            };
            let child = null;
            if (bool(p.createChild, false)) {
                child = arr(channel.children).find(c => String(obj(c.niche).angleId) === String(angle.id)) || null;
                if (!child) {
                    const base = str(angle.name, 80) || 'New channel';
                    const taken = new Set(arr(channel.children).map(c => str(c.name).toLowerCase()));
                    let name = base, suffix = 2;
                    while (taken.has(name.toLowerCase())) name = `${base.slice(0, 70)} ${suffix++}`;
                    child = Store.defaultChannel({
                        id: nextId('child', `${channel.id}|${angle.id}`, channel.children),
                        source: channelSource(channel),
                        name,
                        handle: `@${name.replace(/[^a-z0-9]/gi, '').slice(0, 30)}`,
                        scope: channel.scope,
                        transcriptLimit: channel.transcriptLimit,
                        voice: channel.voice,
                        auto: channel.auto,
                        status: 'ready',
                        research: plain(channel.research),
                        transcripts: plain(channel.transcripts),
                        selectedTranscripts: plain(channel.selectedTranscripts),
                        angles: [plain(angle)],
                        niche: plain(channel.niche),
                        schedule: plain(channel.schedule),
                        prompts: plain(channel.prompts),
                        template: plain(channel.template),
                        metadata: plain(channel.metadata),
                        thumbnails: plain(channel.thumbnails),
                        notes: `Created from the ${angle.kind || 'same'} angle "${angle.name}" of ${channel.name}.`,
                        templateStyle: suggestStyle(`${name} ${angle.market} ${channel.notes}`),
                        parentId: channel.id,
                        createdAt: now(),
                    });
                    channel.children.push(child);
                }
            }
            persist(`Angle "${angle.name}" picked for "${channel.name}"${child ? `; child channel "${child.name}" available` : ''}.`,
                'info', channel.id);
            return ok({ channel: plain(channel), child: child ? plain(child) : null, state: getState() });
        }

        case 'brand-generate': {
            const channel = findChannel(id);
            if (!channel) return fail('not-found', 'That channel no longer exists.', { id });
            const result = brandGenerate(channel, p.step, int(p.count, 10, 1, 30), str(p.styleId, 80), {
                prompt: p.prompt, custom: p.custom === true
            });
            if (result && result.ok === false) return result;
            persist();
            return ok(result);
        }

        case 'brand-create': {
            const channel = findChannel(id);
            if (!channel) return fail('not-found', 'That channel no longer exists.', { id });
            if (!arr(channel.research).length) return fail('research-required', 'Research this channel first, then create branding.');
            const draft = obj(p.draft);
            const first = str(draft.name || channel.brand.name, 80);
            if (!first) return fail('missing-name', 'Pick or type a channel name first.');
            const howMany = int(p.howMany, 1, 1, 10);
            /* Stage 8 lets the operator pick the visual style for the drafts it
               creates. `suggestStyle` cannot return `documentary` or `auto`, so
               the choice has to be threaded through or the dropdown is inert. */
            const pickedStyle = str(p.templateStyle, 80);
            const styleFor = (name) => {
                if (pickedStyle && pickedStyle !== 'auto' && STYLE_WORDS.includes(pickedStyle)) return pickedStyle;
                return suggestStyle(`${name} ${channel.notes} ${subjectOf(channel)}`);
            };
            const used = new Set(arr(channel.children).map(c => str(c.name).toLowerCase()));
            const candidates = [first].concat(arr(p.names).map(n => str(obj(n).name || n, 80)))
                .filter(Boolean).filter((name, index, all) => all.indexOf(name) === index);
            const chosen = candidates.filter(name => !used.has(name.toLowerCase())).slice(0, howMany);
            if (chosen.length < howMany) {
                return fail('not-enough-names', `Only ${chosen.length} unused name(s) available. Generate more names first.`);
            }
            const created = [];
            for (const name of chosen) {
                const ready = name === first && str(draft.description) && str(draft.logo) && str(draft.banner);
                const brand = ready ? {
                    name, description: str(draft.description, 20000),
                    logo: str(draft.logo, 20000), banner: str(draft.banner, 20000),
                } : {
                    name,
                    description: brandText(channel, 'description', name),
                    logo: brandText(channel, 'logo', name),
                    banner: brandText(channel, 'banner', name),
                };
                const child = Store.defaultChannel({
                    id: nextId('brand', `${channel.id}|${name}`, channel.children),
                    source: channelSource(channel),
                    name,
                    handle: CDI.persistedHandleOf(name),
                    scope: channel.scope,
                    transcriptLimit: channel.transcriptLimit,
                    voice: channel.voice,
                    auto: channel.auto,
                    status: 'ready',
                    research: plain(channel.research),
                    transcripts: plain(channel.transcripts),
                    selectedTranscripts: plain(channel.selectedTranscripts),
                    angles: plain(channel.angles),
                    niche: plain(channel.niche),
                    brand,
                    schedule: plain(channel.schedule),
                    prompts: plain(channel.prompts),
                    template: plain(channel.template),
                    metadata: plain(channel.metadata),
                    thumbnails: plain(channel.thumbnails),
                    notes: `Brand channel created from ${channel.name}.`,
                    templateStyle: styleFor(name),
                    parentId: channel.id,
                    createdAt: now(),
                });
                channel.children.push(child);
                created.push(plain(child));
            }
            persist(`Created ${created.length} brand channel(s) from "${channel.name}".`, 'info', channel.id);
            return ok({ channels: created, state: getState() });
        }

        case 'ideas-generate': {
            const channel = findChannel(id);
            if (!channel) return fail('not-found', 'That channel no longer exists.', { id });
            const research = arr(channel.research)[0];
            if (!research) return fail('research-required', 'Research this channel first, then generate ideas.');
            const count = int(p.count, 10, 1, 100);
            const patterns = arr(research.patterns).length ? arr(research.patterns) : TITLE_PATTERNS;
            const known = arr(research.insights && research.insights.knownTopics);
            const subjects = arr(research.topics).map(titleCase);
            if (!subjects.length) return fail('research-required', 'Research this channel first, then generate ideas.');
            const angleName = str(obj(channel.niche).name);
            const selected = new Set(arr(channel.selectedTranscripts).map(String));
            const transcriptCount = arr(channel.transcripts).filter(t => selected.has(String(t.id))).length;
            const existing = new Set(arr(channel.ideas).map(i => str(i.title).toLowerCase()));
            const ideas = [];
            for (let i = 0; ideas.length < count && i < count * 5; i++) {
                const subject = subjects[i % subjects.length];
                let title = String(patterns[i % patterns.length]).replace('{S}', angleName && i % 3 === 0 ? angleName : subject);
                if (existing.has(title.toLowerCase())) title = `${title}: ${subjects[(i + 1) % subjects.length]}`;
                if (existing.has(title.toLowerCase())) continue;
                const summary = `Explore ${subject}${angleName ? ` through the "${angleName}" angle` : ''}, grounded in ` +
                    `${arr(research.videos).length} researched video(s)` +
                    `${transcriptCount ? ` and ${transcriptCount} selected transcript(s)` : ''}.`;
                const idea = normalizeIdea({
                    title, summary, score: scoreIdea(title, summary, research, known),
                    source: angleName ? 'angle' : transcriptCount ? 'transcript' : 'research',
                    createdAt: now(),
                }, channel, ideas.length);
                if (!idea) continue;
                ideas.push(idea);
                existing.add(idea.title.toLowerCase());
            }
            channel.ideas = arr(channel.ideas).concat(ideas);
            syncGlobalIdeas();
            persist(`Generated ${ideas.length} idea(s) for "${channel.name}".`, 'info', channel.id);
            return ok({ ideas: plain(ideas), state: getState() });
        }

        case 'ideas-update': {
            const channel = findChannel(id);
            if (!channel) return fail('not-found', 'That channel no longer exists.', { id });
            const ideas = [];
            arr(p.ideas).forEach((input, index) => {
                const idea = normalizeIdea(input, channel, index);
                // A patch for one channel must never adopt another channel's ideas.
                if (!idea || String(idea.channelId) !== String(channel.id)) return;
                if (ideas.some(row => String(row.id) === String(idea.id))) return;
                ideas.push(idea);
            });
            channel.ideas = ideas;
            syncGlobalIdeas();
            persist(`Saved ${ideas.length} idea(s) for "${channel.name}".`, 'info', channel.id);
            return ok({ ideas: plain(ideas), state: getState() });
        }

        case 'template-save':
        case 'metadata-save':
        case 'thumbnails-save': {
            const channel = findChannel(id);
            if (!channel) return fail('not-found', 'That channel no longer exists.', { id });
            const key = action === 'template-save' ? 'template' : action === 'metadata-save' ? 'metadata' : 'thumbnails';
            channel[key] = Object.assign(channel[key] || {}, plain(obj(p.patch)));
            persist(`Saved ${key} for "${channel.name}".`, 'info', channel.id);
            return ok({ [key]: plain(channel[key]), state: getState() });
        }

        case 'run-start': {
            if (state.run.status === 'running') return fail('run-in-progress', 'A run is already in progress.');
            const ids = arr(p.channelIds).map(String).filter(Boolean);
            const targets = ids.length ? ids.map(findChannel).filter(Boolean) :
                allChannels().filter(c => c.auto !== false);
            if (!targets.length) return fail('no-channels', 'Add a channel before starting a run.');
            // ROUND 40: fail closed before mutating state when test mode cannot render.
            if (targets.some(c => c.testMode === true) && !jobQueue) {
                return fail('render-bridge-missing', 'The render bridge is not connected; no video was queued or created.');
            }
            applySettingsPatch(obj(p.settings));
            const jobs = [];
            const realJobs = [];
            let enqueueError = null;
            // If the queue fails partway through, keep the jobs that really were
            // queued, stop the batch, and report the partial result instead of
            // returning a bare failure for state that has already changed.
            enqueueLoop:
            for (const channel of targets) {
                const testMode = channel.testMode === true;
                const perDay = Math.max(1, int(obj(channel.schedule).videosPerDay, 1, 0, 50));
                const pool = arr(channel.ideas).filter(i => ['approved', 'new'].includes(i.status))
                    .sort((a, b) => (a.status === 'approved' ? -1 : 0) - (b.status === 'approved' ? -1 : 0) ||
                        int(b.score, 0, 0, 100) - int(a.score, 0, 0, 100));
                // Test mode queues exactly one real 30s job per target channel, using
                // its best idea (or a deterministic fallback built from the channel).
                const chosen = testMode ? (pool[0] || {
                    id: nextId('idea', channel.id, []),
                    title: str(channel.name) || sourceText(channelSource(channel)) || 'Autopilot test',
                    summary: `A short test-mode video about ${sourceText(channelSource(channel)) || channel.name}.`,
                    status: 'new',
                }) : null;
                const ideas = testMode ? [chosen] : pool.slice(0, perDay);
                for (const idea of ideas) {
                    const visual = normalizeVisualMode(channel.visualMode);
                    const template = obj(channel.template);
                    const channelAvatar = channel.avatarOn === true && str(channel.avatarPath)
                        ? { path: str(channel.avatarPath, 1000), loop: true, layout: 'card_right',
                            name: str(channel.avatarName || 'Presenter', 200), windowed: true,
                            introSeconds: 4, repeatSeconds: 40, enabled: true }
                        : null;
                    const job = {
                        id: nextId('job', `${channel.id}|${idea.id}|${state.run.startedAt || now()}`, state.jobs),
                        channelId: channel.id,
                        title: str(idea.title, 300),
                        status: 'queued',
                        stage: 'script',
                        error: '',
                        createdAt: now(),
                        // ROUND 23: channel defaults ride into the queued job like the reference.
                        image_source: visual === 'inherit' ? 'web' : visual,
                        shot_templates_enabled: template.shotTemplatesEnabled === true,
                        ...templateStylePayload(channel),
                        avatar: channelAvatar,
                    };
                    if (testMode) {
                        const payload = buildTestRenderPayload(channel, idea);
                        job.testMode = true;
                        job.quality = buildRunQuality(idea, payload);
                        let queued;
                        try { queued = jobQueue.enqueue(payload); }
                        catch (err) {
                            enqueueError = `Render queue rejected the job: ${err.message}`;
                            break enqueueLoop;
                        }
                        if (!queued || !queued.id) {
                            enqueueError = 'The render bridge did not return a job id.';
                            break enqueueLoop;
                        }
                        job.renderJobId = queued.id;
                        realJobs.push({ jobId: queued.id, autopilotJobId: job.id });
                    }
                    jobs.push(job);
                    idea.status = 'used';
                }
            }
            state.settings.runChannelIds = jobs.length
                ? targets.filter(c => jobs.some(j => j.channelId === c.id)).map(c => c.id) : [];
            state.jobs = arr(state.jobs).concat(jobs);
            syncGlobalIdeas();
            state.run = { status: 'running', startedAt: now(), finishedAt: null, progress: 0, logs: [] };
            // Queueing is the whole run: finalize now so later slots are never blocked.
            finalizeRun('idle', { jobs });
            persist(`Run queued ${jobs.length} job(s) for ${targets.length} channel(s)${realJobs.length ? `, ${realJobs.length} real render job(s)` : ''}${enqueueError ? `; stopped after a queue error: ${enqueueError}` : ''}.`);
            return ok({ run: plain(state.run), jobs: plain(jobs), realJobs: plain(realJobs),
                partialError: enqueueError, state: getState() });
        }

        case 'run-control': {
            const control = str(p.action);
            // A finalized run still owns a queued batch, so it remains controllable.
            if (state.run.status === 'idle' && !arr(state.jobs).some(j => j.status === 'queued')) {
                return fail('no-run', 'There is no active run to control.');
            }
            if (control === 'pause') {
                // A finalized run still owns a queued batch; pausing that batch is valid.
                const pausable = state.run.status === 'running' ||
                    (state.run.status === 'idle' && arr(state.jobs).some(j => j.status === 'queued'));
                if (!pausable) return fail('invalid-state', 'Only a running run can be paused.');
                state.run.status = 'paused';
                persist('Run paused.', 'warn');
                emitRun();
                return ok({ run: plain(state.run), state: getState() });
            }
            if (control === 'resume') {
                if (state.run.status !== 'paused') return fail('invalid-state', 'Only a paused run can be resumed.');
                // Runs only queue work; keep the run finalized so later scheduler slots are never blocked.
                const queued = arr(state.jobs).filter(j => j.status === 'queued');
                finalizeRun('idle', { jobs: queued });
                persist('Run resumed (queued batch active).');
                return ok({ run: plain(state.run), state: getState() });
            }
            if (control === 'stop') {
                if (state.run.status === 'stopped') return fail('invalid-state', 'The run is already stopped.');
                for (const job of arr(state.jobs)) {
                    if (job.status === 'queued' || job.status === 'running') job.status = 'stopped';
                }
                finalizeRun('stopped');
                persist();
                return ok({ run: plain(state.run), state: getState() });
            }
            return fail('unknown-action', `Unknown run control: ${control || '(empty)'}`);
        }

        case 'run-history': {
            const limit = int(p.limit, 50, 1, 500);
            return ok({ history: plain(arr(state.history).slice(0, limit)), state: getState() });
        }

        case 'daily-history': {
            const date = str(p.date, 10);
            const rows = date ? arr(state.daily).filter(row => str(row.date) === date) : arr(state.daily);
            return ok({ daily: plain(rows), state: getState() });
        }

        case 'test-all': {
            // ROUND 55 contract: always 13 named checks with a stable shape.
            // This is a read-only inspection; no state is changed here.
            const started = Date.now();
            const target = id ? findChannel(id) : (arr(state.channels)[0] || null);
            const results = [];
            const add = (name, status, detail) => results.push({
                name: str(name, 60),
                detail: str(detail, 400),
                elapsed_ms: Math.max(0, Date.now() - started),
                status
            });
            const check = (name, good, detail) => add(name, good ? 'pass' : 'fail', detail);
            check('settings', true,
                `Autopilot is ${state.enabled ? 'enabled' : 'disabled'}; parallelism ${state.parallelism}.`);
            check('channels', !!target, target ? `Channel "${target.name}" is present.` : 'No channel to test.');
            const remaining = ['research', 'transcripts', 'angles', 'niche', 'brand', 'ideas',
                'template', 'metadata', 'thumbnails', 'schedule', 'jobs'];
            if (!target) {
                remaining.forEach(name => add(name, 'skip', 'No channel available to test.'));
            } else {
                const research = arr(target.research)[0];
                check('research', !!research, research ? `${arr(research.videos).length} video(s) derived.` : 'Research this channel first.');
                check('transcripts', arr(target.transcripts).length > 0,
                    `${arr(target.selectedTranscripts).length} of ${arr(target.transcripts).length} transcript(s) selected.`);
                check('angles', arr(target.angles).length > 0, `${arr(target.angles).length} angle(s) available.`);
                check('niche', !!target.niche, target.niche ? `Angle "${str(target.niche.name)}" picked.` : 'Pick a niche angle first.');
                check('brand', !!(target.brand && (target.brand.name || target.brand.description)),
                    target.brand && target.brand.name ? `Brand "${target.brand.name}" drafted.` : 'Generate branding first.');
                check('ideas', arr(target.ideas).length > 0, `${arr(target.ideas).length} idea(s) saved.`);
                check('template', Object.keys(obj(target.template)).length > 0, 'Script template is saved.');
                check('metadata', Object.keys(obj(target.metadata)).length > 0, 'Metadata is saved.');
                check('thumbnails', Object.keys(obj(target.thumbnails)).length > 0, 'Thumbnail template is saved.');
                check('schedule', arr(target.schedule.days).length > 0 && arr(target.schedule.times).length > 0,
                    `${arr(target.schedule.days).length} day(s), ${arr(target.schedule.times).length} time(s).`);
                check('jobs', arr(state.jobs).some(j => String(j.channelId) === String(target.id)),
                    `${arr(state.jobs).filter(j => String(j.channelId) === String(target.id)).length} job(s).`);
            }
            const passed = results.filter(r => r.status === 'pass').length;
            emitLog(`Self-test complete: ${passed}/${results.length} check(s) passed.`, 'info', id || null);
            return ok({ results });
        }

        case 'export-channel': {
            const channel = findChannel(id);
            if (!channel) return fail('not-found', 'That channel no longer exists.', { id });
            const dir = path.join(Store.dataDir(), 'exports');
            fs.mkdirSync(dir, { recursive: true });
            const safe = slug(channel.id) || 'channel';
            const target = path.join(dir, `autopilot-channel-${safe}-${today()}.json`);
            const tmp = `${target}.${process.pid}.tmp`;
            const body = JSON.stringify({ schemaVersion: SCHEMA_VERSION, exportedAt: now(), channel: plain(channel) }, null, 2) + '\n';
            fs.writeFileSync(tmp, body, 'utf8');
            try { fs.renameSync(tmp, target); }
            catch (e) {
                try { fs.unlinkSync(target); } catch (ignored) { /* nothing to remove */ }
                fs.renameSync(tmp, target);
            }
            emitLog(`Exported channel "${channel.name}".`, 'info', channel.id);
            return ok({ path: target });
        }

        case 'variety-add': {
            if (payload === null || Array.isArray(payload)) return vfail('invalid-payload', 'Invalid variety-add payload.');
            const sources = extractSources(p);
            if (sources === null) return vfail('invalid-payload', 'Channel import must be JSON text or a channel URL.');
            if (sources.some(s => /\.zip\b/i.test(s))) return vfail('invalid-payload', 'ZIP import is not supported.');
            if (!sources.length) return vfail('invalid-source', 'Add a YouTube URL, @handle or channel ID first.');
            const base = varietyDefaults(p);
            const seen = new Set(arr(state.channels).map(c => sourceKey(channelSource(c))).filter(Boolean));
            const added = [], skipped = [];
            for (const source of sources) {
                const key = sourceKey(source);
                if (!key || seen.has(key)) { skipped.push(source); continue; }
                seen.add(key);
                const derived = sourceText(source);
                const name = titleCase(str(derived, 120)) || 'New channel';
                const channel = Object.assign(Store.defaultChannel({
                    id: nextId('ch', source, state.channels),
                    source,
                    url: /^https?:\/\//i.test(source) ? source : '',
                    name,
                    handle: str(derived.startsWith('@') ? derived : `@${name.replace(/[^a-z0-9]/gi, '').slice(0, 30)}`, 120),
                    scope: p.scope === 'all' ? 'all' : 'latest30',
                    transcriptLimit: base.transcriptLimit,
                    auto: true,
                    createdAt: now(),
                }), base, {
                    voiceId: str(p.voiceId, 120) || base.voiceId,
                    selected: bool(p.selected, true),
                });
                if (str(p.voice, 120)) channel.voice = str(p.voice, 120);
                state.channels.push(channel);
                added.push(plain(channel));
            }
            if (!added.length && sources.length === 1) {
                return vfail('duplicate-source', 'That channel is already in the list.',
                    { added: 0, skipped: skipped.length, state: getState() });
            }
            if (bool(p.uniqueVoice, false)) assignVoices(added);
            varietyPersist(`Added ${added.length} channel(s); skipped ${skipped.length}.`, 'info', (added[0] || {}).id || null);
            return ok({ added: added.length, skipped: skipped.length, state: getState(), channels: added });
        }

        case 'variety-update': {
            if (payload === null || Array.isArray(payload)) return vfail('invalid-payload', 'Invalid variety-update payload.');
            const channel = findChannel(id);
            if (!channel) return vfail('not-found', 'That channel no longer exists.', { id });
            const patch = obj(p.patch);
            const allowed = ['name', 'url', 'handle', 'source', 'scope', 'transcriptLimit', 'videosToStudy',
                'videosPerDay', 'voiceMode', 'voiceGender', 'voiceId', 'voice', 'visualMode', 'testMode',
                'avatar', 'selected', 'auto', 'notes', 'deletedAt', 'recycleSlot',
                'avatarPath', 'avatarOn', 'avatarName'];
            const keys = Object.keys(patch).filter(k => allowed.includes(k));
            if (!keys.length) return vfail('invalid-payload', 'No per-channel fields to update.', { id });
            for (const key of keys) {
                const value = patch[key];
                if (key === 'scope') channel.scope = value === 'all' ? 'all' : 'latest30';
                else if (key === 'transcriptLimit') channel.transcriptLimit = int(value, 3, 1, 20);
                else if (key === 'videosToStudy') channel.videosToStudy = int(value, 30, 1, 500);
                else if (key === 'videosPerDay') channel.videosPerDay = int(value, 1, 0, 50);
                else if (key === 'voiceMode') channel.voiceMode = value === 'manual' ? 'manual' : 'automatic';
                else if (key === 'voiceGender') channel.voiceGender = value === 'woman' ? 'woman' : 'man';
                else if (key === 'visualMode') channel.visualMode = normalizeVisualMode(value);
                else if (['testMode', 'avatar', 'selected', 'auto', 'avatarOn'].includes(key)) channel[key] = bool(value, channel[key]);
                else if (key === 'avatarPath') channel.avatarPath = str(value, 1000);
                else if (key === 'avatarName') channel.avatarName = str(value, 200);
                else if (['voiceId', 'voice', 'name', 'url', 'handle', 'source'].includes(key)) channel[key] = str(value, 1000);
                else if (key === 'notes') channel.notes = str(value, 10000);
                else if (key === 'deletedAt' || key === 'recycleSlot') {
                    channel[key] = value === null || value === undefined ? null : str(value, 80);
                }
            }
            varietyPersist(`Channel "${channel.name}" updated.`, 'info', channel.id);
            return ok({ state: getState(), channel: plain(channel) });
        }

        case 'variety-bulk': {
            if (payload === null || Array.isArray(payload)) return vfail('invalid-payload', 'Invalid variety-bulk payload.');
            const operation = str(p.operation, 60);
            const known = ['assign-unique-voices', 'test-mode-all', 'select-all', 'clear-all',
                'delete-selected', 'restore', 'clear-work-with'];
            if (!known.includes(operation)) return vfail('unknown-operation', `Unknown variety operation: ${operation || '(empty)'}`);
            if (p.ids !== undefined && !Array.isArray(p.ids)) return vfail('invalid-payload', 'ids must be an array.');
            if (p.slots !== undefined && !Array.isArray(p.slots)) return vfail('invalid-payload', 'slots must be an array.');
            const ids = arr(p.ids).map(String);
            let count = 0;
            if (operation === 'assign-unique-voices') {
                count = assignVoices(arr(state.channels));
                varietyPersist(`Assigned ${count} unique voice(s).`);
            } else if (operation === 'test-mode-all') {
                const value = bool(p.value, true);
                const targets = ids.length ? ids :
                    arr(state.channels).filter(c => c.selected !== false).map(c => String(c.id));
                for (const ch of arr(state.channels)) ch.testMode = targets.includes(String(ch.id)) ? value : false;
                count = targets.length;
                varietyPersist(`Test mode ${value ? 'enabled' : 'disabled'} for ${count} channel(s).`);
            } else if (operation === 'select-all' || operation === 'clear-all') {
                const value = operation === 'select-all';
                for (const ch of arr(state.channels)) {
                    if (ch.selected !== value) { ch.selected = value; count++; }
                }
                varietyPersist(`${value ? 'Selected' : 'Cleared'} ${count} channel(s).`);
            } else if (operation === 'delete-selected') {
                const targets = ids.length ? arr(state.channels).filter(c => ids.includes(String(c.id))) :
                    arr(state.channels).filter(c => c.selected !== false);
                count = recycleChannels(targets).length;
                varietyPersist(`Moved ${count} channel(s) to the recycle list.`, 'warn');
            } else if (operation === 'restore') {
                count = restoreSlots(arr(p.slots)).length;
                varietyPersist(`Restored ${count} channel(s).`);
            } else if (operation === 'clear-work-with') {
                count = clearWorkWith();
                varietyPersist(`Cleared work-with selection (${count} field(s)).`);
            }
            return ok({ state: getState(), count });
        }

        case 'variety-delete': {
            if (payload === null || Array.isArray(payload) || !Array.isArray(p.ids)) {
                return vfail('invalid-payload', 'ids must be an array.');
            }
            const ids = arr(p.ids).map(String);
            if (!ids.length) return vfail('invalid-payload', 'Select at least one channel to delete.');
            const problems = [], targets = [];
            for (const targetId of ids) {
                const channel = arr(state.channels).find(c => String(c.id) === targetId);
                if (channel) targets.push(channel);
                else problems.push(`Channel ${targetId} not found.`);
            }
            const count = recycleChannels(targets).length;
            varietyPersist(`Moved ${count} channel(s) to the recycle list.`, 'warn');
            return ok({ state: getState(), count, problems });
        }

        case 'variety-restore': {
            if (payload === null || Array.isArray(payload) || !Array.isArray(p.slots) || !p.slots.length) {
                return vfail('invalid-payload', 'slots must be a non-empty array.');
            }
            const restored = restoreSlots(arr(p.slots));
            if (!restored.length) return vfail('not-found', 'No recycled channel matched those slots.', { slots: arr(p.slots) });
            varietyPersist(`Restored ${restored.length} channel(s).`);
            return ok({ state: getState(), count: restored.length, channels: restored.map(plain) });
        }

        default:
            return fail('unknown-action', `Unknown autopilot action: ${str(action) || '(empty)'}`);
    }
}

module.exports = {
    getState,
    setEmitter,
    setJobQueue,
    setThumbnailImageGenerator,
    dispatch,
    emit,
    emitLog,
    emitState,
    emitRun,
};
