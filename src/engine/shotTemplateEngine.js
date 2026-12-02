'use strict';
/**
 * Deterministic per-scene shot-template auto selection.
 * Behaviour ported from the videosprint reference (templates.ts scorer/pickForScene),
 * using VidPulse's exact 1,348-template videosprint source catalogue. No React code, no network.
 */
const MotionProfiles = require('../app/assets/js/motion-profiles.js');
const SourceTemplates = require('./vendor/source-templates.cjs');
// ROUND 65: additive retention / sound overlay. The exact 1,348 source catalogue
// is never modified; this module is only read when retention_templates_enabled.
const RetentionTemplates = require('./vendor/retention-templates.cjs');

const LEGACY_TO_SOURCE = {
    shot_layouts: 'layout',
    map_animations: 'map',
    film_looks: 'look',
    camera_motion: 'motion',
    titles: 'title',
    on_screen_text: 'text',
    transitions: 'transition',
    animated_graphics: 'graphic'
};
const SOURCE_TO_LEGACY = Object.fromEntries(Object.entries(LEGACY_TO_SOURCE).map(([legacy, source]) => [source, legacy]));
const CATEGORY_LABELS = {
    shot_layouts: 'Shot layouts',
    map_animations: 'Map animations',
    film_looks: 'Film looks',
    camera_motion: 'Camera motion',
    titles: 'Titles',
    on_screen_text: 'On-screen text',
    transitions: 'Transitions',
    animated_graphics: 'Animated graphics'
};
let cached = null;

/** The catalog is generated from the exact compiled source module, not a local approximation. */
function catalogue() {
    if (cached) return cached;
    const categories = Object.keys(LEGACY_TO_SOURCE).map(id => ({ id, label: CATEGORY_LABELS[id] }));
    const templates = Object.keys(SOURCE_TO_LEGACY).flatMap(sourceId =>
        (SourceTemplates.TEMPLATES[sourceId] || []).map(t => ({
            id: t.id, name: t.name, base: t.base, variant: t.variant, category: SOURCE_TO_LEGACY[sourceId]
        }))
    );
    cached = {
        source: 'videosprint-final-stage-v1-main/src/lib/templates.ts + presets.ts (exact compiled catalogue)',
        total: SourceTemplates.TEMPLATE_TOTAL,
        categories,
        templates
    };
    return cached;
}

function hash(text) {
    let h = 2166136261;
    const s = String(text || '');
    for (let i = 0; i < s.length; i++) {
        h ^= s.charCodeAt(i);
        h = Math.imul(h, 16777619);
    }
    return h >>> 0;
}

/** Exact source scorer. `accept` is only needed for VidPulse's AI-motion policy;
 * when a source pick is rejected, a deterministic valid variant is used. */
function pickForScene(category, seed, hints, accept, ctx) {
    const sourceCategory = LEGACY_TO_SOURCE[category] || category;
    const sourceList = SourceTemplates.TEMPLATES[sourceCategory] || [];
    if (!sourceList.length) return null;
    const sourceCtx = Object.assign({ hints: String(hints || '') }, ctx || {});
    const sourcePick = SourceTemplates.pickForScene(sourceCategory, String(seed || ''), sourceCtx);
    let picked = sourcePick || sourceList[0];
    if (accept) {
        const candidate = Object.assign({}, picked, { category });
        if (!accept(candidate)) {
            const allowed = sourceList.filter(t => accept(Object.assign({}, t, { category })));
            if (!allowed.length) return null;
            picked = allowed[hash(sourceCategory + ':' + seed) % allowed.length];
        }
    }
    return Object.assign({}, picked, { category });
}

/** ROUND 65 additive catalogue. Kept separate so `catalogue()` stays the exact 1,348 source set. */
function retentionCatalogue() {
    const categories = (RetentionTemplates.FAMILY_DEFS || []).map(d => ({ id: d.id, label: d.label }));
    const templates = Object.keys(RetentionTemplates.FAMILIES).flatMap(id =>
        RetentionTemplates.FAMILIES[id].map(t => Object.assign({}, t, { category: id }))
    );
    return {
        source: 'ROUND 65 additive retention / sound overlay',
        total: RetentionTemplates.TOTAL,
        categories,
        templates
    };
}

/**
 * Pick from an additive family. Uses the same jitter/style/favorites/strength
 * contract as the source scorer, and adds a seed-derived rotation so two
 * projects with identical hints do not receive the identical template.
 * `recentBases` supplies a per-channel cooldown window.
 */
function pickRetention(category, seed, hints, ctx, recentBases) {
    const list = RetentionTemplates.FAMILIES[category] || [];
    if (!list.length) return null;
    const hay = String(hints || '').toLowerCase();
    const meta = RetentionTemplates.META || {};
    const style = ctx.style && ctx.style !== 'auto' ? String(ctx.style) : '';
    const favorites = Array.isArray(ctx.favorites) ? ctx.favorites : [];
    const cool = Array.isArray(recentBases) ? recentBases : [];
    const strength = ctx.strength || 'medium';
    const scored = list.map(t => {
        const m = meta[t.base] || {};
        let s = hash(t.id) % 10;
        if (style && Array.isArray(m.style_affinity) && m.style_affinity.includes(style)) s += 8;
        if (Array.isArray(m.scene_kinds)) {
            for (const kind of m.scene_kinds) {
                if (kind && hay.includes(String(kind).toLowerCase())) { s += 14; break; }
            }
        }
        const job = String(m.retention_job || '').toLowerCase();
        if (job) {
            for (const word of job.split(/\s+/)) {
                if (word.length > 4 && hay.includes(word)) { s += 10; break; }
            }
        }
        if (favorites.includes(t.base)) s += 25;
        if (strength === 'subtle') s += (2 - t.variant) * 10;
        else if (strength === 'strong') s += (t.variant - 2) * 10;
        if (cool.includes(t.base)) s -= 60;
        return { t, s };
    }).sort((a, b) => b.s - a.s || hash(a.t.id) - hash(b.t.id));
    const top = scored.slice(0, Math.min(4, scored.length));
    // Per-project/channel rotation among equally good candidates (BUG-1500).
    const choice = top[hash(String(seed || '') + '|' + category) % top.length];
    return choice ? Object.assign({}, choice.t, { category }) : null;
}

function motionMode(template) {
    if (!template) return '';
    return MotionProfiles.modeOf(String(template.base || '').toLowerCase());
}

function resolveMotionPolicy(payload) {
    return MotionProfiles.policy(payload);
}

function motionCue(id) {
    return MotionProfiles.promptCue(id) || MotionProfiles.label(id);
}

/** One AI suggestion per scene, keyed by scene_number/id or by position. */
function aiSuggestionFor(suggestions, scene, index) {
    if (!suggestions || typeof suggestions !== 'object' || Array.isArray(suggestions)) return '';
    const keys = [];
    if (scene && scene.scene_number != null) keys.push(String(scene.scene_number));
    if (scene && scene.id != null) keys.push(String(scene.id));
    if (scene && scene.scene_id != null) keys.push(String(scene.scene_id));
    // Positional keys are only a fallback for scenes that carry no explicit id.
    if (!keys.length) keys.push(String(index + 1), String(index));
    for (const key of keys.filter((k, i) => keys.indexOf(k) === i)) {
        if (!Object.prototype.hasOwnProperty.call(suggestions, key)) continue;
        const value = suggestions[key];
        const candidate = value && typeof value === 'object'
            ? (value.motion != null ? value.motion : (value.camera_motion != null ? value.camera_motion : value.id))
            : value;
        const ids = MotionProfiles.normalize(candidate);
        // "random" is Auto Mix, not a specific motion. Treat it as no suggestion
        // so per-scene templates may vary instead of collapsing to one mode.
        if (ids.length && ids[0] === 'random') return '';
        if (ids.length) return ids[0];
        if (candidate != null && String(candidate).trim()) {
            console.warn('[ShotTemplateEngine] discarded unknown AI motion id: ' + String(candidate).slice(0, 60));
        }
    }
    return '';
}

function logMotionSources(scenes, fallback) {
    const counts = { template: 0, ai: 0, manual: 0 };
    scenes.forEach((scene) => {
        const source = scene && scene.motion_source;
        if (source === 'template' || source === 'ai' || source === 'manual') counts[source]++;
        else if (fallback === 'template' || fallback === 'ai' || fallback === 'manual') counts[fallback]++;
    });
    console.log('[ShotTemplateEngine] motion_source counts: template=' + counts.template +
        ' ai=' + counts.ai + ' manual=' + counts.manual);
}

function sceneHints(scene) {
    if (!scene) return '';
    return [scene.visual_description, scene.narration, scene.text, scene.phrase, scene.search_query]
        .filter(Boolean).join(' ').slice(0, 2000);
}

/** Resolve one template per catalogue category for every scene. Additive: never replaces text.
 * Motion precedence: a camera template wins only when it actually produced a motion;
 * otherwise a valid AI suggestion is kept with motion_source 'ai'. No arbitrary
 * template move is ever substituted for an AI pick with no matching base. */
function resolveScenes(scenes, payload) {
    const list = Array.isArray(scenes) ? scenes : [];
    // ROUND 65 BUG-1506: retention templates must work even when the exact
    // source shot-template catalogue is switched off for a channel.
    const sourceOn = !!(payload && payload.shot_templates_enabled === true);
    const retentionOn = !!(payload && payload.retention_templates_enabled === true);
    const enabled = sourceOn || retentionOn;
    const policy = resolveMotionPolicy(payload);
    const rawSuggestions = payload && payload.ai_motion_suggestions;
    const suggestions = policy.aiEnabled && rawSuggestions && typeof rawSuggestions === 'object' && !Array.isArray(rawSuggestions)
        ? rawSuggestions : null;
    if (!enabled) {
        let resolved = list;
        if (policy.source === 'ai' && suggestions) {
            resolved = list.map((scene, i) => {
                const id = aiSuggestionFor(suggestions, scene, i);
                if (!id) return scene;
                return Object.assign({}, scene, { motion: id, motion_source: 'ai', motion_cue: motionCue(id) });
            });
        }
        logMotionSources(resolved, policy.source);
        return { scenes: resolved, summary: '', count: 0, enabled: false };
    }
    const categories = sourceOn ? (catalogue().categories || []) : [];
    if (sourceOn && !categories.length) console.warn('[ShotTemplateEngine] template catalogue has no categories; motion falls back to static');
    const seedBase = (payload && (payload.project_id || payload.projectId)) || 'vp-auto';
    // ROUND 65: channel identity is mixed into the seed so two channels with the
    // same script and scene hints do not receive the identical template mix.
    const channelSeed = (payload && (payload.channel_id || payload.channelId || payload.autopilotChannelId)) || '';
    const retentionCats = retentionOn ? (retentionCatalogue().categories || []) : [];
    const retentionRecent = {};
    let total = 0;
    const resolved = list.map((scene, i) => {
        const hints = sceneHints(scene);
        const seed = seedBase + '#' + (channelSeed ? channelSeed + '#' : '') + (scene && scene.scene_number ? scene.scene_number : i + 1);
        const sceneCtx = {
            hints,
            style: (payload && (payload.templateStyle || payload.template_style || payload.style)) || 'auto',
            strength: (payload && (payload.templateStrength || payload.template_strength)) || 'medium',
            favorites: (payload && (payload.templateFavorites || payload.template_favorites)) || [],
            seconds: estimateSeconds(scene)
        };
        const suggested = aiSuggestionFor(suggestions, scene, i);
        const targetMode = suggested ? MotionProfiles.modeOf(suggested) : '';
        const ids = {};
        const names = [];
        let camera = null;
        let look = null;
        categories.forEach((cat) => {
            let t;
            if (cat.id === 'camera_motion' && suggested) {
                // With an AI pick, take a camera template only if its mode matches.
                // A pick with no base (e.g. whip_pan or a static 'none') stays AI-owned.
                if (targetMode) t = pickForScene(cat.id, seed, hints, (candidate) => MotionProfiles.modeOf(candidate) === targetMode, sceneCtx);
            } else {
                t = pickForScene(cat.id, seed, hints, undefined, sceneCtx);
            }
            if (!t) return;
            ids[cat.id] = t.id;
            names.push(cat.label + ': ' + t.name);
            if (cat.id === 'camera_motion') camera = t;
            if (cat.id === 'film_looks') look = t;
        });
        total += categories.length;
        const retentionMeta = [];
        if (retentionOn) {
            retentionCats.forEach((cat) => {
                const t = pickRetention(cat.id, seed, hints, sceneCtx, retentionRecent[cat.id] || []);
                if (!t) return;
                ids[cat.id] = t.id;
                const m = RetentionTemplates.META[t.base] || {};
                names.push(cat.label + ': ' + t.name);
                retentionMeta.push({
                    category: cat.id,
                    id: t.id,
                    base: t.base,
                    retention_job: m.retention_job || '',
                    prompt_intent: m.prompt_intent || '',
                    audio_intent: m.audio_intent || '',
                    compatibility: m.compatibility || 'prompt-only',
                    slots: Array.isArray(m.slots) ? m.slots : []
                });
                // Short cooldown: keep a base out of the next two scenes for this channel.
                const recent = retentionRecent[cat.id] || (retentionRecent[cat.id] = []);
                recent.unshift(t.base);
                if (recent.length > 2) recent.pop();
            });
            total += retentionCats.length;
        }
        const mode = motionMode(camera);
        const templateMotion = camera ? (mode || 'zoom_in') : '';
        const out = Object.assign({}, scene, {
            template_ids: ids,
            shot_direction: names.join(' · ')
        });
        if (retentionOn) {
            out.retention_templates = retentionMeta;
            const visual = retentionMeta.filter(x => x.category === 'hook_packs' || x.category === 'retention_devices').map(x => x.prompt_intent).filter(Boolean);
            const audio = retentionMeta.map(x => x.audio_intent).filter(Boolean);
            if (visual.length || audio.length) {
                out.retention_direction = [
                    visual.length ? 'Retention visuals: ' + visual.slice(0, 3).join('; ') : '',
                    audio.length ? 'Sound design intent: ' + audio.slice(0, 2).join('; ') : ''
                ].filter(Boolean).join('. ');
                out.shot_direction = names.join(' · ') + '. ' + out.retention_direction;
            }
        }
        if (templateMotion) {
            out.motion = templateMotion;
            out.motion_source = 'template';
            out.motion_cue = motionCue(templateMotion);
        } else if (suggested) {
            // 'template' is stamped only when a camera template produced a motion.
            out.motion = suggested;
            out.motion_source = 'ai';
            out.motion_cue = motionCue(suggested);
        }
        if (look) out.film_look = String(look.base || '').toLowerCase().split('|')[0];
        return out;
    });
    logMotionSources(resolved, 'template');
    return { scenes: resolved, summary: 'Automatic per-scene templates', count: total, enabled: true };
}

const WORDS_PER_MINUTE = 150;
function estimateSeconds(scene) {
    const text = String((scene && (scene.narration || scene.text || scene.phrase)) || '');
    const words = text.trim() ? text.trim().split(/\s+/).length : 0;
    return (words / WORDS_PER_MINUTE) * 60;
}

function scriptMinutes(payload, scenes) {
    const explicit = Number(payload && payload.video_length);
    const list = Array.isArray(scenes) ? scenes : [];
    const wordMinutes = list.reduce((n, s) => n + estimateSeconds(s), 0) / 60;
    return Math.max(Number.isFinite(explicit) ? explicit / 60 : 0, wordMinutes);
}

/** Merge scenes after minute 25 to at most four visuals per minute. Narration is never dropped. */
function applyLongFormPacing(scenes, payload) {
    const list = Array.isArray(scenes) ? scenes : [];
    if (list.some((s) => s && s.long_form_paced === true)) return { scenes: list, applied: false };
    if (!payload || payload.long_form_pacing_enabled !== true) return { scenes: list, applied: false };
    if (scriptMinutes(payload, list) <= Number(payload.long_form_threshold_minutes || 25)) return { scenes: list, applied: false };
    const totalMinutes = scriptMinutes(payload, list);
    const interval = 60 / Math.max(1, Number(payload.long_form_visuals_per_minute) || 4);
    const thresholdCount = Math.floor(list.length * Math.min(0.95, 25 / Math.max(25.01, totalMinutes)));
    const avgSeconds = Math.max(0.5, (totalMinutes * 60) / Math.max(1, list.length));
    const groupCount = Math.max(1, Math.ceil(interval / avgSeconds));
    const out = [];
    let bucket = null;
    let bucketCount = 0;
    for (let i = 0; i < list.length; i++) {
        const scene = list[i];
        if (i < thresholdCount) {
            out.push(scene);
        } else {
            if (!bucket) { bucket = Object.assign({}, scene); bucketCount = 1; }
            else {
                bucket.narration = [bucket.narration, scene.narration].filter(Boolean).join(' ');
                bucket.text = bucket.narration;
                bucket.visual_description = bucket.narration;
                bucketCount++;
            }
            if (bucketCount >= groupCount) {
                out.push(bucket);
                bucket = null;
                bucketCount = 0;
            }
        }
    }
    if (bucket) out.push(bucket);
    const applied = out.length !== list.length;
    out.forEach((s, i) => { s.scene_number = i + 1; });
    if (applied) out.forEach((s) => { s.long_form_paced = true; });
    return { scenes: out, applied };
}

/** Stock videos stop at minute 25 when the long-form rule is on. */
function allowedSourcesFor(scene, index, sources, payload, startSeconds) {
    const list = Array.isArray(sources) && sources.length ? sources : ['web'];
    if (!payload || payload.long_form_pacing_enabled !== true) return list;
    const at = Number.isFinite(startSeconds) ? startSeconds : index * 12;
    if (at < 1500) return list;
    // The UI says "videos" while the worker normalizes it to "stock_videos".
    // Accept every alias here so either representation is capped after minute 25.
    const isVideo = (s) => ['videos', 'video', 'stock_videos', 'stock_video'].includes(String(s).toLowerCase());
    const rest = list.filter(s => !isVideo(s));
    return rest.length ? rest : ['web'];
}

module.exports = {
    catalogue,
    retentionCatalogue,
    hash,
    pickForScene,
    pickRetention,
    motionMode,
    resolveScenes,
    resolveMotionPolicy,
    motionCue,
    applyLongFormPacing,
    allowedSourcesFor,
    scriptMinutes,
    estimateSeconds
};
