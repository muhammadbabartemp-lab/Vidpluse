/**
 * VidPulse AI Desktop - persistent Autopilot Control Room state.
 * Local only: state lives in the app userData folder (same convention as
 * videoSettings.js), with VIDPULSE_SETTINGS_DIR available for plain-Node tests.
 * All writes are atomic (tmp + rename); corrupt or missing files load defaults.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const config = require('../../config');

const FILE_NAME = 'autopilot-state.json';
const SCHEMA_VERSION = 1;

function dataDir() {
    if (process.env.VIDPULSE_SETTINGS_DIR) {
        return path.resolve(process.env.VIDPULSE_SETTINGS_DIR);
    }
    let electronApp = null;
    try {
        const electron = require('electron');
        // Plain Node resolves "electron" to a path string, not an object with .app.
        if (electron && typeof electron === 'object' && electron.app && typeof electron.app.getPath === 'function') {
            electronApp = electron.app;
        }
    } catch (e) { /* Electron is unavailable outside the app */ }
    if (electronApp) {
        try { return electronApp.getPath('userData'); } catch (e) { /* fall through */ }
    }
    return config.paths.userData;
}

function stateFile() {
    return path.join(dataDir(), FILE_NAME);
}

function plain(value) {
    if (value === undefined || typeof value === 'function' || typeof value === 'symbol') return null;
    try { return JSON.parse(JSON.stringify(value)); } catch (e) { return null; }
}

function obj(value) {
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
}

function arr(value) {
    return Array.isArray(value) ? value : [];
}

function str(value, max) {
    const text = String(value === undefined || value === null ? '' : value).trim();
    return typeof max === 'number' ? text.slice(0, max) : text;
}

function bool(value, fallback) {
    return typeof value === 'boolean' ? value : fallback;
}

function int(value, fallback, min, max) {
    const n = Number(value);
    if (!Number.isFinite(n)) return fallback;
    const rounded = Math.round(n);
    return Math.min(max, Math.max(min, rounded));
}

function branch(value) {
    const rows = arr(value).filter(v => v && typeof v === 'object' && !Array.isArray(v));
    return plain(rows);
}

// ROUND 55: canonical Analyze stage count. Kept local so saved state can be
// normalized without importing the engine (which would create a cycle).
const AUTOMATION_STAGE_COUNT = 8;

/** One stageStatus entry: old fields stay, new progress fields default safely. */
function stageEntry(value) {
    const src = obj(value);
    const status = ['idle', 'pending', 'running', 'complete', 'failed'].includes(src.status)
        ? src.status : 'idle';
    const error = src.error && typeof src.error === 'object' && !Array.isArray(src.error)
        ? {
            code: str(src.error.code, 60) || 'stage-failed',
            message: str(src.error.message, 400) || 'Stage failed.',
            retryable: bool(src.error.retryable, false),
        }
        : null;
    const entry = {
        status,
        detail: str(src.detail, 500),
        completed: src.completed === undefined
            ? (status === 'complete' ? AUTOMATION_STAGE_COUNT : 0)
            : int(src.completed, 0, 0, 1000000),
        total: int(src.total, AUTOMATION_STAGE_COUNT, 1, 1000000),
        error,
        at: src.at ? str(src.at, 60) : null,
    };
    if (src.score !== undefined) entry.score = int(src.score, 0, 0, 100);
    return entry;
}

function stageStatusMap(value) {
    const src = obj(value);
    const out = {};
    for (const key of Object.keys(src)) {
        if (!/^[a-z][a-z0-9_]{0,39}$/.test(key)) continue;
        out[key] = stageEntry(src[key]);
    }
    return out;
}

/** Full documented shape. Every list/dict is fresh so callers cannot share state. */
function defaultState() {
    const now = new Date().toISOString();
    return {
        schemaVersion: SCHEMA_VERSION,
        enabled: false,
        parallelism: 3,
        channels: [],
        deletedChannels: [],
        ideas: [],
        jobs: [],
        run: { status: 'idle', startedAt: null, finishedAt: null, progress: 0, completed: 0, total: 0, errors: [], logs: [] },
        publishing: { enabled: false, destinations: [], queue: [], calendar: [] },
        analysisQueue: { running: [], waiting: [] },
        jobsRetentionDays: 30,
        history: [],
        daily: [],
        prompts: {},
        settings: {},
        updatedAt: now,
    };
}

/* Thumbnail Template stage fields. Additive normalizers: unknown/malformed
 * input is coerced to empty or safe defaults, counts are bounded, and every
 * string is length-limited. SCHEMA_VERSION stays at 1. */
function normalizePackagingShelf(value) {
    const src = obj(value);
    const variants = arr(src.variants).slice(0, 60).map(v => {
        const row = obj(v);
        const history = arr(row.history).slice(0, 40).map(h => {
            const item = obj(h);
            return {
                id: str(item.id, 120),
                at: str(item.at, 60),
                video_title: str(item.video_title, 300),
                design_note: str(item.design_note, 1200),
                video_summary: str(item.video_summary, 1000),
                prompt: str(item.prompt, 12000),
                // Proof of a rendered invented sample must survive reload.
                thumb_path: str(item.thumb_path, 1000),
                rank: int(item.rank, 0, 0, 100),
                reason: str(item.reason, 300),
                approved: item.approved === undefined || item.approved === null
                    ? null : bool(item.approved, false),
            };
        });
        return {
            id: str(row.id, 120),
            kind: ['proven', 'invented'].includes(row.kind) ? row.kind : 'invented',
            name: str(row.name, 300),
            summary: str(row.summary, 2000),
            method: str(row.method, 4000),
            enabled: bool(row.enabled, true),
            removed: bool(row.removed, false),
            approved: bool(row.approved, false),
            template_id: str(row.template_id, 120),
            created_at: str(row.created_at, 60),
            origin: plain(obj(row.origin)),
            template: plain(obj(row.template)),
            template_prompt: str(row.template_prompt, 8000),
            history,
        };
    });
    const rawSamples = obj(src.samples);
    return {
        derived_at: str(src.derived_at || src.derivedAt, 60),
        variants,
        samples: {
            title: str(rawSamples.title, 300),
            created_at: str(rawSamples.created_at || rawSamples.createdAt, 60),
            task_id: str(rawSamples.task_id, 120),
            items: arr(rawSamples.items).slice(0, 20).map(i => {
                const item = obj(i);
                return {
                    task_id: str(item.task_id, 120),
                    variant_id: str(item.variant_id, 120),
                    variant_name: str(item.variant_name, 300),
                    kind: str(item.kind, 40),
                    thumb_path: str(item.thumb_path, 1000),
                };
            }),
        },
    };
}

function normalizeThumbnailTasks(value) {
    return arr(value).slice(0, 200).map(t => {
        const row = obj(t);
        return {
            id: str(row.id, 120),
            channel_id: str(row.channel_id, 120),
            mode: str(row.mode, 60),
            kind: str(row.kind, 40),
            status: str(row.status, 60),
            title: str(row.title, 300),
            message: str(row.message, 1000),
            error: str(row.error, 1000),
            next_step: str(row.next_step, 1000),
            template_test: bool(row.template_test, false),
            template_only: bool(row.template_only, false),
            created_at: str(row.created_at, 60),
            updated_at: str(row.updated_at || row.updatedAt, 60),
            completed: int(row.completed, 0, 0, 1000),
            total: int(row.total, 0, 0, 1000),
            // Task proof: every generated variant prompt/path and its rank
            // must survive save/load, not just the task header.
            variants: arr(row.variants).slice(0, 20).map(v => {
                const item = obj(v);
                return {
                    id: str(item.id, 120),
                    variant_id: str(item.variant_id, 120),
                    name: str(item.name, 300),
                    kind: str(item.kind, 40),
                    prompt_source: str(item.prompt_source, 20),
                    prompt: str(item.prompt, 12000),
                    path: str(item.path, 1000) || null,
                    status: str(item.status, 40),
                    error: str(item.error, 300) || null,
                    rank: int(item.rank, 0, 0, 100),
                    reason: str(item.reason, 300),
                };
            }),
            job_id: str(row.job_id, 120),
            idea_id: str(row.idea_id, 120),
        };
    });
}

/** ROUND 62: bounded written-prompt cache; no credentials or raw transport text. */
function normalizeWrittenPromptCache(value) {
    const src = obj(value);
    const out = {};
    for (const key of Object.keys(src).slice(-20)) {
        if (!/^[A-Za-z0-9_-]{1,40}$/.test(key)) continue;
        const row = obj(src[key]);
        out[key] = plain({
            title: str(row.title, 300),
            summary: str(row.summary, 1200),
            created_at: str(row.created_at, 60),
            items: arr(row.items).slice(0, 6).map(i => {
                const item = obj(i);
                return {
                    name: str(item.name, 120),
                    kind: str(item.kind, 40),
                    prompt: str(item.prompt, 12000),
                    design_note: str(item.design_note, 2000),
                    rank: int(item.rank, 0, 0, 100),
                    reason: str(item.reason, 300),
                };
            }),
        });
    }
    return out;
}

function defaultChannel(input) {
    const src = obj(input);
    const source = str(src.source || src.url || src.name, 500);
    const name = str(src.name || source, 120) || 'New channel';
    // Reuse legacy snake_case option when the camelCase field is absent.
    const videosPerDayRaw = src.videosPerDay === undefined || src.videosPerDay === null
        ? src.videos_per_day
        : src.videosPerDay;
    return {
        id: str(src.id, 80) || 'channel',
        name,
        source: str(src.source || source, 1000),
        url: str(src.url || (source.startsWith('http') ? source : ''), 1000),
        handle: str(src.handle, 120),
        parentId: str(src.parentId, 80),
        templateStyle: str(src.templateStyle, 40),
        scope: src.scope === 'all' ? 'all' : 'latest30',
        videosToStudy: int(src.videosToStudy, 30, 1, 500),
        transcriptLimit: int(src.transcriptLimit, 3, 1, 20),
        voice: str(src.voice, 120),
        auto: bool(src.auto, true),
        voiceMode: src.voiceMode === 'manual' ? 'manual' : 'automatic',
        voiceGender: src.voiceGender === 'woman' ? 'woman' : 'man',
        voiceId: str(src.voiceId, 200),
        visualMode: str(src.visualMode, 80) || 'inherit',
        // ROUND 31: the output frame survives save/load. Legacy rows default
        // to 16:9, which is the current Create Video default.
        aspectRatio: ['16:9', '9:16', '1:1'].includes(src.aspectRatio || src.aspect_ratio)
            ? (src.aspectRatio || src.aspect_ratio) : '16:9',
        testMode: bool(src.testMode, false),
        // ROUND 40: web image providers must survive save/load. Legacy rows
        // default to both keyless providers; only these two are valid.
        webProviders: (() => {
            const raw = Array.isArray(src.webProviders) ? src.webProviders
                : (src.template && Array.isArray(src.template.webProviders) ? src.template.webProviders : []);
            const valid = ['bing', 'google_images'];
            const kept = [...new Set(raw.map(v => String(v)).filter(v => valid.includes(v)))];
            return kept.length ? kept : valid.slice();
        })(),
        // ROUND 43: thumbnail workflow direction must survive save/load like webProviders.
        thumbnailTemplate: src.thumbnailTemplate && typeof src.thumbnailTemplate === 'object' && !Array.isArray(src.thumbnailTemplate)
            ? plain(src.thumbnailTemplate) : null,
        // ROUND 49: the Antigravity-generated channel plan must survive reload.
        channelPlan: src.channelPlan && typeof src.channelPlan === 'object' && !Array.isArray(src.channelPlan)
            ? plain(src.channelPlan) : null,
        workspaceSource: str(src.workspaceSource, 40) || null,
        thumbnailPrompt: str(src.thumbnailPrompt, 1800),
        thumbnailReference: str(src.thumbnailReference, 1000),
        // Presenter clip and avatar prompt must survive save/load.
        avatarPath: str(src.avatarPath, 1000),
        avatarName: str(src.avatarName, 200),
        avatarPrompt: str(src.avatarPrompt, 2000),
        avatar: bool(src.avatar, false),
        // ROUND 55: presenter toggle and AI motion are explicit per-channel
        // opt-ins. Legacy rows without avatarOn inherit the older `avatar`
        // flag; aiMotionEnabled defaults off and must never be inferred.
        avatarOn: bool(src.avatarOn !== undefined ? src.avatarOn : src.avatar, false),
        aiMotionEnabled: bool(src.aiMotionEnabled, false),
        selected: bool(src.selected, true),
        videosPerDay: int(videosPerDayRaw, 1, 1, 50),
        deletedAt: src.deletedAt ? str(src.deletedAt, 60) : null,
        recycleSlot: src.recycleSlot ? str(src.recycleSlot, 60) : null,
        status: ['idle', 'researching', 'ready', 'error'].includes(src.status) ? src.status : 'idle',
        // ROUND 45: one-click automation progress must survive save/load. Keep
        // SCHEMA_VERSION at 1 so existing user state is never wiped.
        automation: (() => {
            const srcAutomation = obj(src.automation);
            const status = ['idle', 'running', 'complete', 'failed'].includes(srcAutomation.status)
                ? srcAutomation.status : 'idle';
            return {
                status,
                stages: branch(srcAutomation.stages),
                // ROUND 55: progress fields are additive; legacy rows default safely.
                completed: srcAutomation.completed === undefined
                    ? (status === 'complete' ? AUTOMATION_STAGE_COUNT : 0)
                    : int(srcAutomation.completed, 0, 0, 1000000),
                total: int(srcAutomation.total, AUTOMATION_STAGE_COUNT, 1, 1000000),
                at: srcAutomation.at
                    ? str(srcAutomation.at, 60)
                    : (srcAutomation.updatedAt ? str(srcAutomation.updatedAt, 60) : null),
                updatedAt: srcAutomation.updatedAt ? str(srcAutomation.updatedAt, 60) : null,
                error: srcAutomation.error ? str(srcAutomation.error, 1000) : null,
            };
        })(),
        stageStatus: stageStatusMap(src.stageStatus),
        // ROUND 55: evidence/packaging additions. All default to empty values so
        // a saved channel from any earlier round loads unchanged.
        researchSnapshots: branch(src.researchSnapshots),
        researchedAt: src.researchedAt ? str(src.researchedAt, 60) : null,
        researchErrors: branch(src.researchErrors),
        viralPackagingPatterns: arr(src.viralPackagingPatterns).map(v => str(v, 300)).filter(Boolean),
        templateDraft: str(src.templateDraft, 20000),
        templateVersion: int(src.templateVersion, 0, 0, 1000000),
        formulasApplied: arr(src.formulasApplied).map(v => str(v, 200)).filter(Boolean),
        brandAuto: src.brandAuto && typeof src.brandAuto === 'object' && !Array.isArray(src.brandAuto)
            ? plain(src.brandAuto) : null,
        thumbnailTemplateId: str(src.thumbnailTemplateId || src.thumbnail_template_id, 120) || null,
        // Thumbnail Template stage (stage 7): additive, bounded fields.
        autoThumbnailTest: bool(src.autoThumbnailTest !== undefined ? src.autoThumbnailTest : src.auto_thumbnail_test, true),
        thumbnailPromptInstructions: str(src.thumbnailPromptInstructions || src.thumbnail_prompt_instructions, 20000),
        packagingShelf: normalizePackagingShelf(src.packagingShelf || src.packaging_shelf),
        thumbnail_tasks: normalizeThumbnailTasks(src.thumbnail_tasks || src.thumbnailTasks),
        // ROUND 62: last 20 written prompt sets, keyed by a short content hash.
        thumbnail_test_written_prompts: normalizeWrittenPromptCache(src.thumbnail_test_written_prompts),
        angleSuggestions: branch(src.angleSuggestions),
        savedAngleSets: branch(src.savedAngleSets),
        analysisQueuePosition: int(src.analysisQueuePosition, 0, 0, 1000000),
        research: branch(src.research),
        transcripts: branch(src.transcripts),
        selectedTranscripts: arr(src.selectedTranscripts).map(v => str(v, 120)).filter(Boolean),
        angles: branch(src.angles),
        niche: src.niche && typeof src.niche === 'object' && !Array.isArray(src.niche) ? plain(src.niche) : null,
        brand: {
            name: str(obj(src.brand).name, 120),
            description: str(obj(src.brand).description, 20000),
            logo: str(obj(src.brand).logo, 20000),
            banner: str(obj(src.brand).banner, 20000),
            handleHint: str(obj(src.brand).handleHint, 80),
            rationale: str(obj(src.brand).rationale, 3000),
            generatedBy: str(obj(src.brand).generatedBy, 40) || null,
            // ROUND 62: Channel draft enrichment. Additive, bounded fields used
            // by the Stage 8 Channel draft workspace. Every existing field above
            // is unchanged; malformed input defaults to empty/safe values.
            ...(() => {
                const brand = obj(src.brand);
                const normNames = (value) => {
                    const seen = new Set();
                    const out = [];
                    for (const item of arr(value)) {
                        const row = obj(item);
                        const name = str(row.name, 80);
                        if (!name) continue;
                        const key = name.toLowerCase();
                        if (seen.has(key)) continue;
                        seen.add(key);
                        const entry = { name, why: str(row.why, 500) };
                        /* Stage 8 stamps a per-name visual style tag on every
                           suggestion. Dropping it here erased the badges after
                           a reload even though they rendered right after the
                           generate call, so keep it when the row carries one. */
                        const rowStyle = str(row.template_style || row.templateStyle, 40);
                        if (rowStyle) entry.template_style = rowStyle;
                        out.push(entry);
                        if (out.length >= 30) break;
                    }
                    return out;
                };
                const normDraft = (value) => {
                    const row = obj(value);
                    return {
                        name: str(row.name, 80),
                        description: str(row.description, 20000),
                        logo_prompt: str(row.logo_prompt, 20000),
                        banner_prompt: str(row.banner_prompt, 20000),
                    };
                };
                const enrichment = {
                    names: normNames(brand.names),
                    best: str(brand.best, 80),
                    // Accept CDI.normalizeManualDraft's snake_case output too;
                    // the canonical persisted key stays `selectedName`.
                    selectedName: str(brand.selectedName !== undefined ? brand.selectedName : brand.selected_name, 80),
                    draft: normDraft(brand.draft),
                    styleId: str(brand.styleId, 80),
                    // Stage 8 visual style choice; distinct from the donor
                    // channel id above.
                    templateStyle: str(brand.templateStyle, 80),
                    // CDI emits `generated_at` for the same timestamp.
                    updatedAt: str(brand.updatedAt !== undefined ? brand.updatedAt : brand.generated_at, 60),
                };
                if (brand.auto && typeof brand.auto === 'object' && !Array.isArray(brand.auto)) {
                    const auto = brand.auto;
                    enrichment.auto = {
                        names: normNames(auto.names),
                        selected_name: str(auto.selected_name !== undefined ? auto.selected_name : auto.selectedName, 80),
                        best: str(auto.best, 80),
                        draft: normDraft(auto.draft),
                    };
                }
                return enrichment;
            })(),
        },
        children: branch(src.children),
        ideas: branch(src.ideas),
        schedule: normalizeSchedule(src.schedule),
        prompts: plain(obj(src.prompts)),
        template: plain(obj(src.template)),
        metadata: plain(obj(src.metadata)),
        thumbnails: plain(obj(src.thumbnails)),
        notes: str(src.notes, 10000),
        createdAt: str(src.createdAt, 60) || new Date().toISOString(),
    };
}

const DAY_KEYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

function normalizeSchedule(input) {
    const src = obj(input);
    const days = arr(src.days).map(v => {
        const text = str(v, 12).toLowerCase();
        if (/^\d$/.test(text)) return DAY_KEYS[(Number(text) + 6) % 7];
        return DAY_KEYS.includes(text.slice(0, 3)) ? text.slice(0, 3) : null;
    }).filter(Boolean);
    const times = arr(src.times).map(v => {
        const text = str(v, 5);
        return /^([01]\d|2[0-3]):[0-5]\d$/.test(text) ? text : null;
    }).filter(Boolean).sort();
    return {
        timezone: str(src.timezone, 80) || 'UTC',
        days: [...new Set(days)],
        times: [...new Set(times)],
        videosPerDay: int(src.videosPerDay, 1, 0, 50),
    };
}

/** Coerce any parsed JSON into the documented shape without throwing. */
function normalize(input) {
    const src = obj(input);
    const base = defaultState();
    const state = {
        schemaVersion: SCHEMA_VERSION,
        enabled: bool(src.enabled, false),
        parallelism: int(src.parallelism, 3, 1, 20),
        channels: arr(src.channels).filter(v => v && typeof v === 'object' && !Array.isArray(v)).map(defaultChannel),
        deletedChannels: arr(src.deletedChannels).filter(v => v && typeof v === 'object' && !Array.isArray(v)).map(defaultChannel),
        ideas: branch(src.ideas).filter(v => v && str(v.title)),
        jobs: branch(src.jobs),
        run: {
            status: ['idle', 'running', 'paused', 'stopped'].includes(obj(src.run).status) ? src.run.status : 'idle',
            startedAt: obj(src.run).startedAt ? str(obj(src.run).startedAt, 60) : null,
            finishedAt: obj(src.run).finishedAt ? str(obj(src.run).finishedAt, 60) : null,
            progress: int(obj(src.run).progress, 0, 0, 100),
            // ROUND 55: additive run counters; no existing field is touched.
            completed: int(obj(src.run).completed, 0, 0, 1000000),
            total: int(obj(src.run).total, 0, 0, 1000000),
            errors: branch(obj(src.run).errors),
            logs: branch(obj(src.run).logs),
        },
        publishing: {
            enabled: bool(obj(src.publishing).enabled, false),
            destinations: branch(obj(src.publishing).destinations),
            queue: branch(obj(src.publishing).queue),
            calendar: branch(obj(src.publishing).calendar),
        },
        analysisQueue: {
            running: branch(obj(src.analysisQueue).running),
            waiting: branch(obj(src.analysisQueue).waiting),
        },
        jobsRetentionDays: int(src.jobsRetentionDays, 30, 1, 365),
        history: branch(src.history),
        daily: branch(src.daily),
        prompts: plain(obj(src.prompts)),
        settings: plain(obj(src.settings)),
        updatedAt: str(src.updatedAt, 60) || base.updatedAt,
    };
    return state;
}

/** Saved state or defaults; corrupt/missing/wrong-version files never throw. */
function load() {
    try {
        const parsed = JSON.parse(fs.readFileSync(stateFile(), 'utf8'));
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || parsed.schemaVersion !== SCHEMA_VERSION) {
            return defaultState();
        }
        return normalize(parsed);
    } catch (e) {
        return defaultState();
    }
}

/** Atomic write: temp file in the same folder, then rename over the target. */
function save(input) {
    const state = normalize(input);
    state.updatedAt = new Date().toISOString();
    const dir = dataDir();
    const target = path.join(dir, FILE_NAME);
    fs.mkdirSync(dir, { recursive: true });
    const tmp = path.join(dir, `${FILE_NAME}.${process.pid}.${Date.now()}.tmp`);
    try {
        fs.writeFileSync(tmp, JSON.stringify(state, null, 2) + '\n', 'utf8');
        try {
            fs.renameSync(tmp, target);
        } catch (e) {
            // Windows cannot rename over an existing file in some cases.
            try { fs.unlinkSync(target); } catch (ignored) { /* nothing to remove */ }
            fs.renameSync(tmp, target);
        }
    } catch (e) {
        try { fs.unlinkSync(tmp); } catch (ignored) { /* best effort cleanup */ }
        throw e;
    }
    return state;
}

module.exports = {
    SCHEMA_VERSION,
    dataDir,
    stateFile,
    defaultState,
    defaultChannel,
    normalizeSchedule,
    normalizePackagingShelf,
    normalizeThumbnailTasks,
    normalizeWrittenPromptCache,
    normalize,
    load,
    save,
    plain,
};
