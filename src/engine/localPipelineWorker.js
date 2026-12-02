/**
 * VidPulse AI Desktop - Local Pipeline Orchestrator
 * Stage 1 "prepare" (runs as a background job): plan scenes -> authorize credits ->
 *   voiceover and visuals in parallel -> real word timings -> storyboard ready for the editor.
 * Stage 2 "render" (started by the user from the editor or My Jobs).
 * Every stage checkpoints to project.json, so a retried job only redoes what failed.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const config = require('../../config');
const SubtitleGenerator = require('./subtitleGenerator');
const AssetManager = require('./assetManager');
const FfmpegRenderer = require('./ffmpegRenderer');
const SttAligner = require('./sttAligner');
const AvatarStore = require('./avatarStore');
const VoiceEngine = require('./voiceEngine');
const ShotTemplateEngine = require('./shotTemplateEngine');
const MotionProfiles = require('../app/assets/js/motion-profiles.js');
const apiClient = require('./apiClient');
const Quality = require('./autopilotQuality');

let VideoSettings = null;
try { VideoSettings = require('./videoSettings'); } catch (e) { VideoSettings = null; }

const PLAN_CHUNK_WORDS = 450;
// Kept low: the website runs on shared hosting with a small limit of simultaneous requests
const PLAN_CONCURRENCY = 2;

// ROUND 53 — long-script context.
// A 60-minute script is ~9,000 words / ~500 scenes, far beyond one call. The
// Google-style answer is the same one used for long-document work: build the
// expensive shared context ONCE (a "story bible", the equivalent of Gemini
// context caching), then hand every chunk a compressed digest of what came
// before it (map-reduce with a rolling summary) instead of the raw script.
const PROMPT_CHARS_PER_CALL = 4200;   // scene text sent in one image-prompt call
const MAX_SCENES_PER_BATCH = 24;
const MIN_SCENES_PER_BATCH = 8;
const BIBLE_MAX_CHARS = 1900;
const DIGEST_MAX_CHARS = 1200;
const BIBLE_EXCERPT_CHARS = 4200;
// AI video clips asked for side by side (the server's total account limit, within these bounds), and how
// long one clip may take to start or finish
const AI_VIDEO_CONCURRENCY = 6;
const AI_VIDEO_MAX_CONCURRENCY = 20;
const AI_VIDEO_WAIT_MS = 12 * 60 * 1000;
// AI scenes are never swapped for web/stock media: each scene gets this many tries (from the 3rd one a
// simpler, safer prompt is used in case the first was refused)
// Detailed wording of the built-in AI image styles (sent with every picture prompt)
const BUILTIN_STYLE_DETAILS = {
    'ink explainer': 'Minimalist hand-drawn black ink illustration on crisp off-white paper, clean confident lines, subtle hatching for depth, clear expressive poses, educational explainer aesthetic, high contrast, uncluttered composition, vector-like precision',
    '1pencil sketch': 'Hand-drawn graphite pencil sketch, expressive architectural cross-hatching, fine line art on textured parchment, soft natural shading, artistic draft aesthetic',
    'cinematic photo': 'Cinematic 35mm anamorphic photography, shallow depth of field, dramatic atmospheric lighting, natural color grading, volumetric haze, 8k resolution',
    'documentary': 'Authentic National Geographic style documentary photography, natural golden hour lighting, rich textures, honest journalistic capture, environmental storytelling',
    'marker sketch': 'Architectural Copic marker illustration, vibrant dynamic color fills, bold dark contour lines, professional concept storyboard style',
    'oil painting': 'Classical fine art oil on canvas, rich impasto brushwork, dramatic chiaroscuro lighting, textured museum masterpiece',
    'watercolor': 'Expressive fluid watercolor painting, delicate pigment bleeds, soft wet-on-wet gradients, textured cold-press cotton paper',
    'sticky': 'Minimalist humorous stick figure illustration, playful dynamic comic lines, clean white background, expressive stick figure characters'
};
const AI_IMAGE_ROUNDS = 4;
const AI_VIDEO_ROUNDS = 4;
const AI_VIDEO_STATUS_WAIT_MS = 5 * 60 * 1000;   // no AI video account free: keep checking this long

// Language helpers (Urdu, Hindi, Arabic, Chinese, ... scripts). languageSupport.js is used when present;
// these local versions keep working without it.
let LanguageSupport = null;
try { LanguageSupport = require('./languageSupport'); } catch (e) { LanguageSupport = null; }
// Sentence ends: . ! ? …  ۔ ؟ ؛ (Urdu/Arabic)  । ॥ (Devanagari)  。！？ (CJK)
const SENTENCE_MARKS = '.!?…۔؟؛।॥。！？';
// Clause marks for cutting long sentences: , ، ， 、 ; ； : — – -
const CLAUSE_END_RE = /[,;:،，、；：—–-]$/;
// A Latin "." "!" "?" "…" ends a sentence before a space ("3.5" stays whole); the other scripts' marks
// end it with or without a space (Chinese/Japanese use none)
const SENTENCE_SPLIT_RE = /(?<=[.!?…]["'”’)\]]*)\s+|(?<=[۔؟؛।॥。！？]["'”’)\]」』]*)\s*/u;
const FIRST_SENTENCE_RE = /[.!?\n…۔؟؛।॥。！？]/u;

function splitSentencesSafe(text) {
    const flat = String(text || '').replace(/\s+/g, ' ').trim();
    if (!flat) return [];
    try {
        if (LanguageSupport && typeof LanguageSupport.splitSentences === 'function') {
            const out = LanguageSupport.splitSentences(flat);
            if (Array.isArray(out) && out.length) return out.map(s => String(s).trim()).filter(Boolean);
        }
    } catch (e) { /* local split below */ }
    return flat.split(SENTENCE_SPLIT_RE).map(s => s.trim()).filter(Boolean);
}

/** { lang, script, latin } of a text, once per job */
function detectLanguage(text) {
    try {
        if (LanguageSupport && typeof LanguageSupport.detectScript === 'function') {
            const d = LanguageSupport.detectScript(String(text || '').slice(0, 20000));
            if (d && d.lang) return { lang: d.lang, script: d.script || 'latin', latin: d.latin !== false && d.script === 'latin' };
        }
    } catch (e) { /* local check below */ }
    try {
        const sample = String(text || '').slice(0, 20000);
        const letters = (sample.match(/\p{L}/gu) || []).length;
        const latin = (sample.match(/\p{Script=Latin}/gu) || []).length;
        if (!letters || latin >= letters * 0.7) return { lang: 'en', script: 'latin', latin: true };
        const has = (re) => (sample.match(re) || []).length > letters * 0.2;
        if (has(/\p{Script=Arabic}/gu)) return { lang: /[ٹڈڑںھہے]/u.test(sample) ? 'ur' : 'ar', script: 'arabic', latin: false };
        if (has(/\p{Script=Devanagari}/gu)) return { lang: 'hi', script: 'devanagari', latin: false };
        if (has(/[\p{Script=Hiragana}\p{Script=Katakana}]/gu)) return { lang: 'ja', script: 'cjk', latin: false };
        if (has(/\p{Script=Han}/gu)) return { lang: 'zh', script: 'cjk', latin: false };
        if (has(/\p{Script=Hangul}/gu)) return { lang: 'ko', script: 'hangul', latin: false };
        if (has(/\p{Script=Cyrillic}/gu)) return { lang: 'ru', script: 'cyrillic', latin: false };
        return { lang: 'auto', script: 'other', latin: false };
    } catch (e) {
        return { lang: 'en', script: 'latin', latin: true };
    }
}

/** Antigravity says the account needs attention (sign-in, onboarding, location, cooldown or capacity) */
function isAgAccountError(err) {
    return !!(err && (err.code === 'AG_AUTH' || err.code === 'AG_ONBOARDING' || err.code === 'AG_LOCATION' ||
        err.code === 'AG_COOLDOWN' || err.code === 'AG_CAPACITY'));
}

/** Pause/cancel and a sibling branch's failure are control flow, never AI failures. */
function isPipelineControlError(err) {
    return !!(err && (err.code === 'STOPPED' || err.code === 'HALTED'));
}

/** Stable identity for the complete ordered scene list, including every character. */
function fingerprintText(text) {
    return crypto.createHash('sha256').update(String(text || '')).digest('hex');
}

function sceneListSignature(scenes) {
    const list = Array.isArray(scenes) ? scenes : [];
    return fingerprintText(JSON.stringify(list.map(s => [
        String(s && s.scene_number), String((s && (s.narration || s.text)) || '').replace(/\s+/g, ' ').trim()
    ])));
}

function hasGeneratedPrompt(scene) {
    if (!scene || typeof scene.image_prompt !== 'string') return false;
    const text = scene.image_prompt.trim();
    if (text.length < 40) return false;
    return !/^(n\/?a|none|null|undefined|x|tbd|todo|see above|placeholder)\b/i.test(text);
}

// ROUND 52: a token file can still be unexpired while the proxy has already
// marked that credential unusable (403 UNSUPPORTED_LOCATION, quota cooldown).
// Refresh live credential health at the start of an AI stage; if the management
// API is unreachable, keep the last known value so generation is not blocked.
let agLiveUsable = true;
let agHealthCheckedAt = 0;
async function refreshAgLiveHealth() {
    const now = Date.now();
    if (now - agHealthCheckedAt < 15000) return;
    agHealthCheckedAt = now;
    try {
        const AG = require('./antigravityManager');
        const entries = await AG.listManagedCredentials();
        if (!Array.isArray(entries) || !entries.length) return;
        const active = entries.filter(e => !e.disabled);
        if (!active.length) return;
        agLiveUsable = active.some(e => !e.unavailable && !/error|invalid|expired/i.test(String(e.status || '')));
    } catch (_) { /* management API unavailable — keep previous health */ }
}
/**
 * ROUND 5: a connected Antigravity account keeps this job local — never contact the cloud AI.
 * listAccounts() is the same source of truth as the Accounts UI (~/.cli-proxy-api).
 */
/** A saved token exists, even if its live health is unknown/stale. */
function hasAnyAntigravityToken() {
    try {
        const AntigravityManager = require('./antigravityManager');
        const accounts = AntigravityManager.listAccounts();
        return Array.isArray(accounts) && accounts.some(a => a && !a.disabled);
    } catch (_) { return false; }
}

function hasConnectedAntigravityAccount() {
    try {
        // ROUND 52: token metadata alone is not proof of a usable account.
        if (!agLiveUsable) return false;
        const AntigravityManager = require('./antigravityManager');
        const accounts = AntigravityManager.listAccounts();
        if (!Array.isArray(accounts)) return false;
        const now = Date.now();
        return accounts.some(a => {
            if (!a || a.disabled) return false;
            const exp = a.expired;
            // Past numeric timestamp or a truthy non-numeric value that does not parse to a future date (e.g. an expired ISO string) is unusable
            if (typeof exp === 'number' && Number.isFinite(exp)) {
                const ms = exp < 1e11 ? exp * 1000 : exp;
                if (ms < now) return false;
            } else if (exp) {
                const parsed = typeof exp === 'string' ? Date.parse(exp) : NaN;
                if (!Number.isFinite(parsed) || parsed <= now) return false;
            }
            return true;
        });
    } catch (e) { return false; }
}

// ROUND 40: tiny offline image-header reader, used only to feed the quality report.
function readImageSize(file) {
    try {
        if (!file || !fs.existsSync(file)) return null;
        const fd = fs.openSync(file, 'r');
        try {
            const head = Buffer.alloc(64);
            const read = fs.readSync(fd, head, 0, head.length, 0);
            if (read >= 24 && head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47) {
                return { width: head.readUInt32BE(16), height: head.readUInt32BE(20) };
            }
            if (read >= 4 && head[0] === 0xff && head[1] === 0xd8) {
                const buf = Buffer.alloc(65536);
                const len = fs.readSync(fd, buf, 0, buf.length, 0);
                // SOI (FFD8) has no length field: starting at 0 consumed its following
                // marker as a bogus segment length and skipped the real SOF. Start at 2.
                for (let i = 2; i + 9 < len;) {
                    if (buf[i] !== 0xff) { i++; continue; }
                    let p = i;
                    while (p + 1 < len && buf[p + 1] === 0xff) p++; // fill bytes
                    if (p + 9 >= len) break;
                    const marker = buf[p + 1];
                    // TEM, SOI and RSTn are standalone markers without a length field.
                    if (marker === 0x00 || marker === 0x01 || marker === 0xd8 ||
                        (marker >= 0xd0 && marker <= 0xd7)) { i = p + 2; continue; }
                    if (marker === 0xd9 || marker === 0xda) break;
                    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
                        return { height: buf.readUInt16BE(p + 5), width: buf.readUInt16BE(p + 7) };
                    }
                    const size = buf.readUInt16BE(p + 2);
                    if (size < 2) break;
                    i = p + 2 + size;
                }
            }
        } finally { fs.closeSync(fd); }
    } catch (e) { /* not a readable image header */ }
    return null;
}

/** ROUND 40: a Google Flow account is the same source of truth as the Accounts UI. */
function hasActiveFlowAccount() {
    try {
        const FlowAccountManager = require('./flowAccountManager');
        const account = typeof FlowAccountManager.getActiveAccount === 'function'
            ? FlowAccountManager.getActiveAccount() : null;
        return !!(account && !account.disabled);
    } catch (e) { return false; }
}

/** Puts such a message in the job log (console.warn is captured per job) and returns it */
function surfaceAgAccountError(err, step) {
    const fallback = hasConnectedAntigravityAccount() ? 'local fallback' : 'server AI';
    const msg = `Antigravity: ${err && err.message ? err.message : 'account needs attention'} (${step} uses ${fallback} instead)`;
    console.warn(`[LocalPipeline] ${msg}`);
    return msg;
}

function languageNameOf(lang) {
    try {
        if (LanguageSupport && typeof LanguageSupport.languageName === 'function') return LanguageSupport.languageName(lang) || lang;
    } catch (e) { /* fall through */ }
    return lang;
}

/** Words of a text for coverage checks (letters/digits of any script; CJK counted per character) */
function wordKeys(text) {
    const s = String(text || '').toLowerCase().normalize('NFC');
    const out = [];
    for (const w of s.split(/[^\p{L}\p{M}\p{N}]+/u)) {
        if (!w) continue;
        // Scripts written without spaces: each character is a "word"
        if (/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u.test(w)) out.push(...Array.from(w));
        else out.push(w);
    }
    return out;
}

/** Share (0..1) of the source's words found in the planned narration */
function narrationCoverage(source, planned) {
    const src = wordKeys(source);
    if (!src.length) return 1;
    const have = new Map();
    for (const w of wordKeys(planned)) have.set(w, (have.get(w) || 0) + 1);
    let found = 0;
    for (const w of src) {
        const n = have.get(w) || 0;
        if (n > 0) { found++; have.set(w, n - 1); }
    }
    return found / src.length;
}

/** Spread a text over n scenes at sentence/word boundaries (keeps every word, in order) */
function spreadText(text, n) {
    const flat = String(text || '').replace(/\s+/g, ' ').trim();
    if (n <= 1 || !flat) return [flat];
    let units = splitSentencesSafe(flat);
    let joiner = ' ';
    if (units.length < n) units = flat.split(' ').filter(Boolean);
    if (units.length < n) { units = Array.from(flat); joiner = ''; }   // CJK without spaces
    const out = [];
    const per = units.length / n;
    for (let i = 0; i < n; i++) {
        out.push(units.slice(Math.round(i * per), Math.round((i + 1) * per)).join(joiner).trim());
    }
    return out;
}

class LocalPipelineWorker {
    /**
     * Stage 1: prepare the storyboard (no rendering)
     */
    static async prepareStoryboard(payload, onProgress = () => {}, shouldAbort = null) {
        const projectId = payload.project_id || payload.video_id || `vp_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
        const workDir = path.join(config.paths.temp, projectId);
        fs.mkdirSync(workDir, { recursive: true });
        const report = (percent, step, message) => onProgress({ percent, step, message, projectId, desktopJobId: state.desktopJobId });

        // Resume from a checkpoint when the job is retried
        const state = LocalPipelineWorker.loadCheckpoint(workDir) || { projectId, stages: {} };
        const voiceId = payload.voice_id || 'voice-107';
        // Own avatar video: its voice is the voiceover (and, transcribed, the script)
        if (payload.avatar_video_path && fs.existsSync(payload.avatar_video_path)) {
            const voice = path.join(workDir, 'avatar_voice.mp3');
            if (!fs.existsSync(voice) || fs.statSync(voice).size < 1000) {
                report(2, 'transcription', 'Taking the voice from your avatar video...');
                await AvatarStore.extractVoice(payload.avatar_video_path, voice);
            }
            payload = { ...payload, custom_audio_path: voice };
        }
        const customAudio = payload.custom_audio_path;
        const hasCustomAudio = !!(customAudio && fs.existsSync(customAudio));
        
        let script = String(payload.user_script || '').trim();
        const durationSecs = Math.max(15, parseInt(payload.video_length) || 60);

        // Generate full script if AI Topic mode is active or user_script is missing
        if (!hasCustomAudio && (!script || payload.script_type === 'topic') && payload.topic) {
            report(2, 'scripting', `AI writing narration script for ${payload.topic}...`);
            script = await LocalPipelineWorker.generateTopicScript(payload.topic, durationSecs, report, payload.language || payload.voice_language || payload.voice_lang || null);
            payload.user_script = script;
        } else if (!script && payload.topic) {
            script = payload.topic;
        }

        if (state.stages.planned) report(5, 'resume', 'Resuming from the last completed step...');

        // 1. Scenes to price the job (refined by the AI planner below)
        let scenes = state.scenes;
        if (!scenes) {
            report(3, 'segmentation', 'Splitting script into scenes...');
            scenes = (Array.isArray(payload.scenes) && payload.scenes.length) ? payload.scenes
                : (Array.isArray(payload.pre_split_scenes) && payload.pre_split_scenes.length) ? payload.pre_split_scenes
                : LocalPipelineWorker.splitScriptLocally(script, payload.image_pacing || payload.image_duration || '0');
            if (!scenes.length && !hasCustomAudio) throw new Error('Could not find any text to turn into scenes');
        }

        // 2. Credits & plan limits (once per job; a retry reuses the paid job)
        if (!state.desktopJobId) {
            report(6, 'authorizing', 'Checking your license...');
            // One key for this job's start (kept across retries): the server charges it once
            if (!state.startKey) {
                try { state.startKey = crypto.randomUUID(); } catch (e) { state.startKey = `${projectId}_${crypto.randomBytes(6).toString('hex')}`; }
                LocalPipelineWorker.saveCheckpoint(workDir, { ...state, scenes });
            }
            const job = await apiClient.startDesktopJob({
                idempotency_key: state.startKey,
                user_script: payload.user_script || scenes.map(s => s.narration || s.text || '').join(' '),
                topic: payload.topic || '',
                script_type: hasCustomAudio ? 'audio' : (payload.script_type || 'script'),
                audio_duration_secs: hasCustomAudio ? SttAligner.probeDuration(customAudio) : 0,
                aspect_ratio: payload.aspect_ratio || '16:9',
                voice_id: voiceId,
                caption_template: payload.caption_template || 'mrbeast',
                animation_effect: payload.animation_effect || 'random',
                image_source: payload.image_source || 'web'
            }).catch((err) => {
                // No active license (HTTP 402 license_required): keep a message the app recognises
                if (err && (err.code === 'license_required' || err.status === 402) && !/license/i.test(String(err.message || ''))) {
                    err.message = 'Your plan has ended. Please activate a license key to keep creating videos.';
                }
                throw err;
            });
            state.desktopJobId = job.video_id;
            state.creditsCharged = job.credits_charged;
            state.creditsRemaining = job.credits_remaining;
            LocalPipelineWorker.saveCheckpoint(workDir, { ...state, scenes });
        }

        try {
            return await LocalPipelineWorker.buildStoryboard({ payload, state, scenes, projectId, workDir, voiceId, customAudio, hasCustomAudio, script, report, shouldAbort });
        } catch (err) {
            // Paused or cancelled: keep what is done (voices, pictures) so Resume continues from here
            if (err && err.code === 'STOPPED') {
                const { liveScenes, ...rest } = state;
                LocalPipelineWorker.saveCheckpoint(workDir, { ...rest, scenes: liveScenes || scenes });
                throw err;
            }
            // Refunded server-side only if no stock assets were delivered yet
            await apiClient.failDesktopJob(state.desktopJobId, err.message, true).catch(e => {
                console.warn('[LocalPipeline] Could not report failed job:', e.message);
            });
            throw err;
        }
    }

    static async buildStoryboard({ payload, state, scenes, projectId, workDir, voiceId, customAudio, hasCustomAudio, script, report, shouldAbort }) {
        const aspectRatio = payload.aspect_ratio || '16:9';

        // 3. Scene plan: one AI call per script chunk (verbatim scenes + search terms)
        if (!state.stages.planned) {
            // AI images and AI videos need a prompt per scene instead of a search term (both when sources are mixed)
            const picked = LocalPipelineWorker.mediaSources(payload.image_source);
            const aiPicked = picked.filter(src => src === 'ai_images' || src === 'ai_videos');
            const visuals = aiPicked.length ? (aiPicked.length === picked.length ? 'ai' : 'both') : 'search';
            const planText = (text) => LocalPipelineWorker.planWithAi(
                state.desktopJobId, text, payload.topic || text.slice(0, 80),
                aspectRatio, visuals, LocalPipelineWorker.imageStyle(payload), picked,
                (engineInfo) => report(10, 'planning', `AI is planning scenes & visuals [${engineInfo}]...`),
                payload
            );
            const givenScenes = (Array.isArray(payload.scenes) && payload.scenes.length) || (Array.isArray(payload.pre_split_scenes) && payload.pre_split_scenes.length);
            if (hasCustomAudio) {
                // Your own voiceover: no script needed. The script text (pasted, or else the transcript)
                // goes to the AI for scenes, search terms and image prompts; the audio is cut to match
                if (script && !givenScenes) {
                    report(10, 'planning', 'AI is planning scenes & visuals...');
                    scenes = await planText(script);
                } else if (!givenScenes) {
                    scenes = [];
                }
                report(12, 'transcription', 'Transcribing & aligning your voiceover...');
                const scriptLang = script ? detectLanguage(script) : null;
                scenes = await SttAligner.alignAndSplitAudio(customAudio, scenes, workDir, (pct, message) => {
                    report(12 + Math.round(pct * 0.06), 'transcription', message);
                }, (transcript) => {
                    report(18, 'planning', 'AI is planning scenes & visuals from your voiceover...');
                    return planText(transcript);
                }, scriptLang && !scriptLang.latin
                    ? { lang: scriptLang.lang, language: scriptLang.lang, shouldAbort }
                    : { shouldAbort });
                scenes.forEach(s => { s.voiceDone = !!s.localAudioPath; });
            } else if (script && !(Array.isArray(payload.scenes) && payload.scenes.length) && !(Array.isArray(payload.pre_split_scenes) && payload.pre_split_scenes.length)) {
                report(10, 'planning', 'AI is planning scenes & visuals...');
                scenes = await planText(script);
            }
            scenes.forEach((s, i) => { s.scene_number = i + 1; s.text = s.narration = s.narration || s.text || ''; });
            state.stages.planned = true;
            state.language = null;   // detected again below from the planned narration
            state.liveScenes = scenes;
            LocalPipelineWorker.saveCheckpoint(workDir, { ...state, scenes });
        }

        // ROUND 23: deterministic per-scene shot templates and long-form pacing.
        // Both are additive: narration is never rewritten, and old jobs without the flags are untouched.
        const paced = ShotTemplateEngine.applyLongFormPacing(scenes, payload);
        scenes = paced.scenes;
        if (paced.applied) report(11, 'pacing', 'Long-form pacing on: 4 visuals per minute after 25 minutes.');
        // Opt-in AI motion: suggestions are built on a clone so the caller's payload is never mutated.
        let resolvePayload = payload;
        let suggestionsFromPlanner = 0;
        let suggestionsDerived = 0;
        if (payload && payload.ai_motion_enabled === true) {
            const suggestions = {};
            scenes.forEach((scene, i) => {
                const parsed = MotionProfiles.normalize(scene && scene.motion)[0] || '';
                const id = parsed || LocalPipelineWorker.deriveMotionSuggestion(scene, i);
                if (!id) return;
                const key = String(scene && scene.scene_number != null ? scene.scene_number : i + 1);
                suggestions[key] = id;
                if (parsed) suggestionsFromPlanner++; else suggestionsDerived++;
            });
            resolvePayload = { ...payload, ai_motion_suggestions: suggestions };
        }
        const resolvedTemplates = ShotTemplateEngine.resolveScenes(scenes, resolvePayload);
        if (payload && payload.ai_motion_enabled === true) {
            console.log(`[LocalPipeline] AI motion suggestions: ${suggestionsFromPlanner} from planner, ${suggestionsDerived} derived, ${suggestionsFromPlanner + suggestionsDerived} total.`);
        }
        scenes = resolvedTemplates.scenes;
        // Pause/Cancel persists state.liveScenes. Pacing and template resolution
        // may return clones, so re-point it AFTER those steps or the checkpoint
        // loses every voice/visual path written to the final scene objects.
        state.liveScenes = scenes;
        if (resolvedTemplates.enabled) report(11, 'templates', 'Shot templates set for each scene automatically.');

        // Language of the narration, once per job: voice, speech recognition and captions follow it
        if (!state.language || !state.language.lang) {
            state.language = detectLanguage(scenes.map(s => s.narration || s.text || '').join(' ') || script || payload.topic || '');
        }
        const langCode = state.language.lang;
        // Passed to the voice / alignment / caption modules as an extra option (they detect it themselves otherwise)
        const langOpts = langCode && langCode !== 'auto' ? { lang: langCode, language: langCode } : {};

        // YouTube details (title, description, tags, thumbnail idea): one AI call, never fails the video
        const youtubeTask = state.youtube ? Promise.resolve(state.youtube) : (async () => {
            try {
                const yt = await LocalPipelineWorker.youtubeDetails(scenes.map(s => s.narration || s.text || '').join(' ') || script, {
                    topic: payload.topic && payload.topic !== 'm...' ? payload.topic : '',
                    lang: langCode, aspectRatio, style: LocalPipelineWorker.styleDetails(payload).style
                });
                if (yt) state.youtube = yt;
                return yt;
            } catch (e) {
                console.warn('[LocalPipeline] YouTube details skipped:', e.message);
                return null;
            }
        })();

        // 4. Voiceover and visuals at the same time (visuals only need the scene text)
        const progress = { voice: state.stages.voiced ? 1 : 0, visuals: state.stages.visuals ? 1 : 0 };
        const overall = () => 20 + Math.round(70 * (0.55 * progress.voice + 0.45 * progress.visuals));

        // Pause/Cancel or a failure in one branch stops the other one too (checked in their loops via
        // report()), so a Resume never starts a second copy that writes the same files
        const halt = { error: null };
        const guardedReport = (percent, step, message) => {
            if (halt.error) throw halt.error;
            return report(percent, step, message);
        };
        const stopBoth = (err) => { if (!halt.error) halt.error = (err && err.code === 'STOPPED') ? err : LocalPipelineWorker.haltedError(err); };

        const voiceTask = state.stages.voiced ? Promise.resolve() : (async () => {
            guardedReport(overall(), 'voice_synthesis', `Generating voiceover for ${scenes.length} scenes...`);
            await VoiceEngine.synthesizeAll(scenes, {
                voiceId, workDir, speed: parseFloat(payload.voice_speed) || 1, providers: payload.voice_providers,
                videoId: state.desktopJobId,   // HeyGen voices are made by the server for this paid job
                ...langOpts,
                log: (m) => console.warn(`[Voice] ${m}`),
                onScene: (done, total) => {
                    progress.voice = done / total;
                    guardedReport(overall(), 'voice_synthesis', `Voiceover ${done} of ${total} ready`);
                }
            });
            if (halt.error) throw halt.error;
            state.stages.voiced = true;

            // Ensure master combined_audio.mp3 is mirrored to web server folder for immediate gapless preview
            // (only from a source checkout: the installed app's folder is read-only / inside app.asar)
            try {
                const localCombined = path.join(workDir, 'combined_audio.mp3');
                if (fs.existsSync(localCombined) && state.desktopJobId && LocalPipelineWorker.canMirrorToWebFolder()) {
                    const webTarget = path.join(__dirname, '../../../videos', String(state.desktopJobId), 'combined_audio.mp3');
                    fs.mkdirSync(path.dirname(webTarget), { recursive: true });
                    fs.copyFileSync(localCombined, webTarget);
                }
            } catch (copyAudioErr) {
                console.warn('[LocalPipeline] Combined audio mirror notice:', copyAudioErr.message);
            }
            // Word timings for clips that lack exact ones (runs while visuals still download)
            if (!state.stages.aligned) {
                guardedReport(overall(), 'caption_sync', 'Syncing captions to the voiceover...');
                try {
                    const stopCheck = () => Boolean(halt && halt.error) || Boolean(shouldAbort && shouldAbort());
                    await SttAligner.alignScenes(scenes, workDir, (done, total) => {
                        // Also where Pause / Cancel take effect during this step
                        guardedReport(overall(), 'caption_sync', `Syncing captions: ${done} of ${total} scenes`);
                    }, { ...langOpts, shouldAbort: stopCheck });
                } catch (err) {
                    if (err && (err.code === 'STOPPED' || halt.error)) throw halt.error && err.code !== 'STOPPED' ? halt.error : err;
                    console.warn('[LocalPipeline] Word timing unavailable, captions will use estimates:', err.message);
                }
                state.stages.aligned = true;
            }
        })();

        const visualTask = state.stages.visuals ? Promise.resolve() : (async () => {
            // Everything runs side by side: Google Flow draws the AI scenes while the other scenes are
            // searched on the web/stock sites and downloaded. AI scenes Flow could not draw get a web/stock
            // picture afterwards.
            const picked = LocalPipelineWorker.mediaSources(payload.image_source);
            const onDisk = (s) => !!(s.localAssetPath && fs.existsSync(s.localAssetPath));
            // Each scene's source: the AI planner's choice, else scenes take turns.
            // With long-form pacing on, stock videos are replaced after minute 25.
            LocalPipelineWorker.assignSources(scenes, picked, payload);
            const others = picked.filter(src => src !== 'ai_images' && src !== 'ai_videos');
            const searchPayload = { ...payload, image_source: (others.length ? others : ['web']).join(',') };
            const aiScenes = picked.includes('ai_images') ? scenes.filter(s => s.visual_source === 'ai_images' && !onDisk(s)) : [];
            const clipScenes = picked.includes('ai_videos') ? scenes.filter(s => s.visual_source === 'ai_videos' && !onDisk(s)) : [];
            const aiSet = new Set([...aiScenes, ...clipScenes]);
            const restScenes = scenes.filter(s => !aiSet.has(s));

            // Progress: AI pictures, AI clips and web/stock pictures each count for their share of the scenes
            const share = { ai: aiScenes.length / Math.max(1, scenes.length), clips: clipScenes.length / Math.max(1, scenes.length) };
            share.rest = Math.max(0, 1 - share.ai - share.clips);
            const part = { prompt: 0, ai: 0, clips: 0, search: 0, download: 0 };
            const update = (stage, message) => {
                // Prompt writing is a small prefix of the AI share; picture
                // generation owns the rest. Using one slot for both made the bar
                // hit ~90% before the first image and then freeze there.
                const aiProgress = 0.1 * part.prompt + 0.9 * part.ai;
                progress.visuals = Math.min(0.97, share.ai * aiProgress + share.clips * part.clips + share.rest * (0.3 * part.search + 0.7 * part.download));
                guardedReport(overall(), stage, message);
            };

            const aiTask = aiScenes.length ? (async () => {
                const failed = await LocalPipelineWorker.makeAiImages(state.desktopJobId, aiScenes, payload, workDir, (done, total, message, phase) => {
                    if (phase === 'prompts') part.prompt = done / Math.max(1, total);
                    else part.ai = done / Math.max(1, total);
                    update('ai_images', message || `AI pictures ready: ${done} of ${total}`);
                }, { youtube: youtubeTask, allScenes: scenes });
                if (failed.length) console.warn(`[LocalPipeline] AI images: ${failed.length} scene(s) still failed after ${AI_IMAGE_ROUNDS} tries`);
                LocalPipelineWorker.saveCheckpoint(workDir, { ...state, scenes });
                return failed;
            })() : Promise.resolve([]);

            const clipTask = clipScenes.length ? (async () => {
                const failed = await LocalPipelineWorker.makeAiVideos(state.desktopJobId, clipScenes, payload, workDir, (done, total, message) => {
                    part.clips = done / Math.max(1, total);
                    update('ai_videos', message || `AI video clips ready: ${done} of ${total}`);
                });
                if (failed.length) console.warn(`[LocalPipeline] AI videos: ${failed.length} scene(s) still failed after ${AI_VIDEO_ROUNDS} tries`);
                LocalPipelineWorker.saveCheckpoint(workDir, { ...state, scenes });
                return failed;
            })() : Promise.resolve([]);

            const restTask = (async () => {
                const needSearch = restScenes.filter(s => !s.visual_url && !onDisk(s));
                if (needSearch.length) {
                    await LocalPipelineWorker.attachStockMedia(state.desktopJobId, needSearch, searchPayload, (done, total, warning) => {
                        part.search = done / total;
                        update('searching_assets', warning || `Matched visuals for ${done} of ${total} scenes`);
                    });
                }
                part.search = 1;
                if (restScenes.length) {
                    await AssetManager.downloadAllSceneAssets(restScenes, workDir, (done, total) => {
                        part.download = done / total;
                        update('downloading_assets', `Downloaded visual ${done} of ${total}`);
                    }, { fillMissing: false });
                }
                part.download = 1;
            })();

            // All three are waited for (a failed one stops the others at their next progress report)
            const settled = await Promise.allSettled([aiTask, clipTask, restTask].map(t => t.catch(err => { stopBoth(err); throw err; })));
            const innerFail = settled.find(r => r.status === 'rejected' && !(r.reason && r.reason.code === 'HALTED'))
                || settled.find(r => r.status === 'rejected');
            if (innerFail) throw innerFail.reason;
            const [failedAi, failedClips] = settled.map(r => r.value);
            if (halt.error) throw halt.error;

            // Image search blocked for the whole job: say so instead of silently using plain frames
            if (restScenes.length && !restScenes.some(s => s.visual_url || s.fallback_url || onDisk(s))) {
                state.imageSearchBlocked = true;
                const msg = 'Image search was blocked — try AI images or again later';
                console.warn(`[LocalPipeline] ${msg} (no web/stock picture was found for any of ${restScenes.length} scene(s))`);
                guardedReport(overall(), 'searching_assets', msg);
            }

            // AI scenes that still have no picture or clip after every try: the closest AI picture/clip of this
            // video (never web/stock: the user picked AI). Web/stock only if the user also picked those sources
            // and the AI made nothing at all; with AI-only sources the video stops with a clear message.
            const stillMissing = [...(failedAi || []), ...(failedClips || [])].filter(s => !onDisk(s));
            const leftover = LocalPipelineWorker.reuseNearestAiMedia(scenes, stillMissing, workDir);
            if (leftover.length && !others.length) {
                const what = leftover.some(s => s.visual_source === 'ai_videos') ? 'AI video clips' : 'AI pictures';
                throw new Error(`The ${what} for this video could not be made after several tries, so the video was stopped instead of using stock media. Please try again in a few minutes.`);
            }
            const backup = leftover.filter(s => !s.visual_url);
            if (backup.length) {
                await LocalPipelineWorker.attachStockMedia(state.desktopJobId, backup, searchPayload, (done, total, warning) => {
                    guardedReport(overall(), 'searching_assets', warning || `Finding web pictures for ${done} of ${total} scenes the AI could not make`);
                });
            }
            // Last pass over every scene: downloads whatever is still missing and fills any gap with the
            // closest scene's picture (scenes already on disk are skipped straight away)
            await AssetManager.downloadAllSceneAssets(scenes, workDir, (done, total) => {
                guardedReport(overall(), 'downloading_assets', `Checked visual ${done} of ${total}`);
            });
            progress.visuals = 1;
            state.stages.visuals = true;
        })();

        // Both branches always finish (or stop) before this returns or throws: the first real error wins
        const branches = await Promise.allSettled([voiceTask, visualTask].map(t => t.catch(err => { stopBoth(err); throw err; })));
        const failedBranch = branches.find(r => r.status === 'rejected' && !(r.reason && r.reason.code === 'HALTED'))
            || branches.find(r => r.status === 'rejected');
        if (failedBranch) {
            const err = failedBranch.reason;
            throw (err && err.code === 'HALTED' && err.cause) ? err.cause : err;
        }
        LocalPipelineWorker.saveCheckpoint(workDir, { ...state, scenes });

        // 6. Draft captions + project file for the editor
        report(97, 'generating_subtitles', 'Preparing captions...');
        const captionTemplate = payload.caption_template || 'mrbeast';
        const subtitlesPath = path.join(workDir, 'subtitles.ass');
        // Dashboard choices on top of the preset: font picker & reveal animation
        const captionOverrides = { ...(payload.caption_overrides || {}) };
        if (payload.caption_font) captionOverrides.font = payload.caption_font;
        if (payload.caption_animation) captionOverrides.animation = payload.caption_animation;
        SubtitleGenerator.generateAss(scenes, subtitlesPath, {
            style: captionTemplate, preset: payload.caption_preset || null, aspectRatio, overrides: captionOverrides, ...langOpts
        });

        // YouTube details + thumbnail (extras: a failure only leaves them out)
        report(98, 'thumbnail', 'Preparing YouTube title, description, tags and thumbnail...');
        let youtube = null;
        try {
            youtube = await youtubeTask;
            if (youtube) {
                const thumb = await LocalPipelineWorker.makeThumbnail(scenes, youtube, workDir, aspectRatio);
                youtube = { ...youtube, thumbnailPath: thumb || null };
            }
        } catch (e) {
            console.warn('[LocalPipeline] YouTube details skipped:', e.message);
        }
        // The title chosen in Create Video always wins; AI/title heuristics only fill the gap.
        const videoTitle = LocalPipelineWorker.resolveTitle(payload, youtube, scenes);
        if (youtube && videoTitle) {
            youtube.title = videoTitle.slice(0, 100);
            state.youtube = youtube;
        }
        const projectMeta = {
            projectId,
            title: videoTitle.slice(0, 120),
            // ROUND 40 BUG-719: keep the contract's snake_case fields alongside the
            // editor's camelCase fields so run proof and downstream readers agree.
            video_length: Math.max(15, parseInt(payload.video_length, 10) || 30),
            image_source: String(payload.image_source || 'web'),
            web_image_providers: Array.isArray(payload.web_image_providers) ? payload.web_image_providers.slice() : [],
            imageSource: LocalPipelineWorker.mediaSources(payload.image_source)[0],   // the editor's media search opens on it
            // ROUND 40: the run's web-provider restriction and its quality report travel
            // with the project so the editor/run panel can show the same facts.
            webImageProviders: Array.isArray(payload.web_image_providers) ? payload.web_image_providers.slice() : [],
            noStockFallback: payload.noStockFallback === true,
            // ROUND 43: the competitor-informed thumbnail direction must survive
            // the prepare -> project.json -> render handoff.
            thumbnail_prompt: String(payload.thumbnail_prompt || '').slice(0, 1800),
            thumbnail_reference: String(payload.thumbnail_reference || '').slice(0, 1000),
            thumbnail_template: payload.thumbnail_template && typeof payload.thumbnail_template === 'object'
                ? payload.thumbnail_template : null,
            qualityReport: {
                idea: Quality.checkIdea({
                    title: payload.title || payload.topic,
                    summary: payload.topic || (youtube && youtube.description) || ''
                }),
                script: Quality.checkScript({
                    text: payload.user_script || '', video_length: payload.video_length || 30
                }),
                metadata: Quality.checkMetadata({
                    title: (youtube && youtube.title) || payload.title || payload.topic,
                    description: (youtube && youtube.description) || payload.topic || '',
                    tags: (youtube && youtube.tags) || []
                }),
                // Replaced with the real file facts after the render finishes.
                thumbnail: Quality.checkThumbnail({ exists: false })
            },
            shotDirection: resolvedTemplates.enabled ? resolvedTemplates.summary : LocalPipelineWorker.shotDirection(payload),
            shotTemplatesEnabled: resolvedTemplates.enabled,
            retentionTemplatesEnabled: payload.retention_templates_enabled === true,
            // ROUND 66: the durable flag that tells renderStoryboard to compile the selected
            // film looks and retention devices into real FFmpeg filters instead of metadata only.
            templateOverlaysEnabled: resolvedTemplates.enabled,
            longFormPacing: { enabled: payload.long_form_pacing_enabled === true, thresholdMinutes: 25, visualsPerMinute: 4 },
            workDir,
            scenes,
            subtitlesPath,
            captionTemplate,
            captionPreset: payload.caption_preset || null,
            captionPresets: Array.isArray(payload.caption_presets) ? payload.caption_presets : [],
            captionOverrides,
            aspectRatio,
            animationEffect: payload.animation_effect || 'random',
            bgMusic: payload.bg_music_url ? {
                url: payload.bg_music_url,
                title: payload.bg_music_title || '',
                volume: Math.min(0.6, Math.max(0.02, Number(payload.bg_music_volume) || 0.15))
            } : null,
            voiceId,
            // For "Retry voice": the same voice settings; an uploaded voiceover is never re-voiced
            voiceSource: hasCustomAudio ? 'upload' : 'tts',
            voiceSpeed: parseFloat(payload.voice_speed) || 1,
            voiceProviders: payload.voice_providers || null,
            // Presenter avatar drawn over every scene: { path, loop, layout, name }
            avatar: LocalPipelineWorker.cleanAvatar(payload.avatar),
            // Narration language ('en', 'ur', 'hi', ...): renders and voice retries use it too
            narrationLanguage: langCode || null,
            ...(youtube ? { youtube } : {}),
            ...(state.imageSearchBlocked ? { warnings: ['Image search was blocked — try AI images or again later'] } : {}),
            desktopJobId: state.desktopJobId,
            createdAt: state.createdAt || new Date().toISOString()
        };
        projectMeta.quality = projectMeta.qualityReport;
        // The metadata generator writes its own thumbnail_prompt; the explicit
        // workflow prompt supplied by Autopilot wins when present.
        if (projectMeta.thumbnail_prompt && projectMeta.youtube) {
            projectMeta.youtube = Object.assign({}, projectMeta.youtube, {
                thumbnail_prompt: projectMeta.thumbnail_prompt,
                thumbnail_text: ''
            });
        }
        LocalPipelineWorker.saveCheckpoint(workDir, { ...state, scenes, createdAt: projectMeta.createdAt, stages: { ...state.stages, done: true } });
        fs.writeFileSync(path.join(workDir, 'project.json'), JSON.stringify(projectMeta, null, 2), 'utf8');

        await apiClient.markDesktopReady(state.desktopJobId).catch(err => console.warn('[LocalPipeline] Could not mark job ready:', err.message));
        report(100, 'ready', 'Ready to edit: voiceover, visuals and captions prepared');

        return {
            success: true,
            projectId,
            projectData: projectMeta,
            creditsCharged: state.creditsCharged,
            creditsRemaining: state.creditsRemaining
        };
    }

    /** The other branch's stop when one branch of the preparation failed */
    static haltedError(cause) {
        const err = new Error(`Stopped because another step failed: ${cause && cause.message ? cause.message : cause}`);
        err.code = 'HALTED';
        err.cause = cause;
        return err;
    }

    /**
     * The combined_audio preview copy goes to ../../../videos (the website folder) only when running from a
     * source checkout whose folder exists and is writable; never from the installed (packaged) app.
     */
    static canMirrorToWebFolder() {
        try {
            let packaged = false;
            try { const electron = require('electron'); packaged = !!(electron && electron.app && electron.app.isPackaged); } catch (e) { /* not in Electron */ }
            if (packaged || /app\.asar/i.test(__dirname) || process.resourcesPath && __dirname.startsWith(process.resourcesPath)) return false;
            const webRoot = path.join(__dirname, '../../..');
            const videosDir = path.join(webRoot, 'videos');
            fs.accessSync(fs.existsSync(videosDir) ? videosDir : webRoot, fs.constants.W_OK);
            return true;
        } catch (e) {
            return false;
        }
    }

    /**
     * Generate a complete, rich voiceover script from a topic when user chooses "AI Topic" mode.
     * Enforces the exact duration selected by the user.
     */
    static async generateTopicScript(topic, durationSecs, report = () => {}, language = null) {
        await refreshAgLiveHealth();
        durationSecs = Math.max(15, parseInt(durationSecs) || 60);
        // The script is written in the topic's language (or the picked voice language when given)
        const topicLang = detectLanguage(topic);
        // A topic typed in a non-Latin script wins (the voice picker defaults to en-US); otherwise a picked
        // non-English voice language; otherwise "the topic's own language"
        const picked = String(language || '').trim();
        const pickedBase = picked.split(/[-_]/)[0].toLowerCase();
        const wantLang = (!topicLang.latin && topicLang.lang !== 'auto') ? topicLang.lang
            : (picked && pickedBase && pickedBase !== 'en' && pickedBase !== 'auto' ? picked : null);
        const langName = wantLang ? languageNameOf(String(wantLang).split(/[-_]/)[0].toLowerCase()) || wantLang : null;
        const languageRule = langName
            ? `- LANGUAGE: Write the ENTIRE script in ${langName}, in its native script. Do NOT write it in English and do NOT transliterate.`
            : '- LANGUAGE: Write the script in the same language the topic above is written in.';
        const mins = Math.round(durationSecs / 60);
        const targetWords = Math.max(60, Math.round(durationSecs * 2.33));
        const minWords = Math.round(targetWords * 0.90);
        const maxWords = Math.round(targetWords * 1.15);
        const minParagraphs = Math.max(3, Math.ceil(durationSecs / 30));

        report(2, 'scripting', `AI writing ${mins > 0 ? mins + '-minute ' : ''}narration script (~${targetWords} words)...`);

        // 1. Try Antigravity Local Proxy first
        let agAccountFailed = false;
        try {
            const AntigravityManager = require('./antigravityManager');
            const st = await AntigravityManager.checkProxyStatus();
            if (st.online && st.settings && st.settings.enabled !== false && st.accountsCount > 0) {
                const modelUsed = st.settings.scriptModel || st.settings.primaryModel || 'gemini-3-flash';
                console.log(`[LocalPipeline] Generating topic script with Antigravity (${modelUsed})`);
                
                const prompt = `You are a master YouTube documentary director and scriptwriter.
Write an enthralling, complete, highly detailed narration voiceover script on the topic: "${topic}".

CRITICAL DURATION & LENGTH MANDATE (NON-NEGOTIABLE):
- Target runtime: ${mins >= 1 ? `${mins} minutes (${durationSecs} seconds)` : `${durationSecs} seconds`} of spoken voiceover.
- You MUST write between ${minWords} and ${maxWords} words. (Target: ~${targetWords} words).
- You MUST write at least ${minParagraphs} distinct, well-developed paragraphs.
- DO NOT summarize, do NOT write an outline, and DO NOT stop prematurely.
- Write the FULL, word-for-word spoken narration with engaging hooks, rich details, narrative progression, and a memorable conclusion.
${languageRule}

Output ONLY the raw spoken voiceover narration text in clear paragraphs. Do NOT include titles, scene markers, visual prompts, audio cues, or preambles.`;

                const res = await AntigravityManager.chatCompletion({
                    messages: [{ role: 'user', content: prompt }],
                    model: modelUsed,
                    max_tokens: Math.min(8000, Math.max(1500, Math.round(maxWords * 2.5)))
                });

                let text = String(res.content || '').replace(/```[\s\S]*?```/g, '').trim();
                text = text.replace(/^#+.*$/gm, '').trim();
                
                if (text.length > 80) {
                    console.log(`[LocalPipeline] Antigravity generated script: ${text.split(/\s+/).length} words${langName ? ` (${langName})` : ''}`);
                    return text;
                }
            }
        } catch (agErr) {
            const connected = hasConnectedAntigravityAccount();   // ROUND 5: one local status only
            // ROUND 52: an account-level block (location/quota/capacity) is actionable
            // even when the token file still looks connected — surface the real reason once.
            if (isAgAccountError(agErr)) {
                agAccountFailed = true;
                try { report(2, 'scripting', surfaceAgAccountError(agErr, 'script writing')); } catch (e) { if (e && e.code === 'STOPPED') throw e; }
            } else if (!connected) {
                console.warn(`[LocalPipeline] Antigravity topic script fallback: ${agErr.message}`);
            }
        }

        // ROUND 5: a connected Antigravity account stays local — skip the cloud script call entirely
        // ROUND 52: a blocked account also stays local instead of leaking the job to cloud AI.
        if (hasConnectedAntigravityAccount() || agAccountFailed) {
            console.warn('[LocalPipeline] ' + (agAccountFailed ? 'Antigravity account unavailable' : 'Antigravity busy') +
                ' — using the built-in local script template (cloud AI skipped; your account stays local)');
            return `This video explores the fascinating topic of ${topic}. Let's dive in and discover key aspects, details, and insights about ${topic} today.`;
        }

        // 2. Server fallback if Antigravity unavailable (no connected account only)
        try {
            const res = await apiClient.postJson('/api/generate_topic_script.php', { topic, duration: durationSecs, ...(wantLang ? { language: wantLang } : {}) }, 60000);
            if (res && res.script) return res.script;
        } catch (e) {
            const detail = e && e.detail ? ` (${String(e.detail).slice(0, 300)})` : '';
            console.warn(`[LocalPipeline] Cloud script generation notice: ${e.message}${detail}`);
        }

        return `This video explores the fascinating topic of ${topic}. Let's dive in and discover key aspects, details, and insights about ${topic} today.`;
    }

    /**
     * Extracts a concise core subject entity (e.g. "GTA 6", "SpaceX", "Bitcoin")
     * from a verbose video title or topic, avoiding bloated 9-word search terms.
     */
    static extractCoreSubject(topic, script) {
        let t = (topic && topic !== 'm...' && topic.length > 2)
            ? topic
            : (script ? script.slice(0, 100).split(FIRST_SENTENCE_RE)[0].trim() : 'Visual Subject');
        // The English title rules below make garbage of Urdu/Hindi/Chinese/... titles: no subject prefix
        // then (search terms come from the planner's English visual prompts instead)
        if (!detectLanguage(t).latin) return '';

        let clean = t
            .replace(/^(How|Why|What|When|Where|Who|The Secret Behind|The Truth About|Inside The|History Of|The Rise Of|The Story Of|Everything About)\s+/i, '')
            .replace(/\s+(Becomes|Became|Is|Was|Will|Can|Could|Has|Have|Had|Worked|Works|Made|Makes|Lands|Builds|Creates|Destroys|Survives|Dominates|Explained|Review|Trailer|Gameplay|Documentary|In\s+The\s+World|In\s+History|Ever|Today).*$/i, '')
            .trim();

        // BUG-745: a subtitle colon ("Elon Musk: from Blastar to reusable rockets")
        // made the first three words "Elon Musk: from", which the planner then bound
        // into every search term as a 5-6 word anchor. Use the head before the colon
        // when it names the subject on its own.
        const colon = clean.search(/[:\uFF1A]/);
        if (colon > 0) {
            const head = clean.slice(0, colon).trim();
            if (head.length >= 2 && head.split(/\s+/).length <= 4) return head;
        }
        if (clean && clean.length >= 2 && clean.split(/\s+/).length <= 4) {
            return clean;
        }
        const words = (clean || t).split(/\s+/);
        // BUG-746: trim the THREE-WORD FALLBACK itself. Checking the end of the whole
        // title missed "How Sushi Went from Tokyo to the World" -> "Sushi Went from",
        // which was then echoed into every search term. Strip trailing filler/verbs
        // from the candidate anchor, and a leading article when the name is longer.
        const candidate = words.slice(0, 3).join(' ').replace(/[:\uFF1A]\s*$/, '').trim();
        const parts = candidate.split(/\s+/).filter(Boolean);
        while (parts.length > 1 && /^(from|of|the|a|an|and|to|in|on|with|for|about|as|at|by|went|goes|became|becomes|made|makes|turned|got|[:\uFF1A])$/i.test(parts[parts.length - 1])) parts.pop();
        if (parts.length > 2 && /^(the|a|an)$/i.test(parts[0]) && !/^(the moon landing|the avengers|the beatles)$/i.test(parts.join(' '))) parts.shift();
        return parts.join(' ') || 'Visual Subject';
    }

    /**
     * Script -> scenes via the AI planner. If local Antigravity proxy is online and enabled,
     * uses the frontier Project Agent with full-script memory. Otherwise falls back to server chunks.
     */
    /**
     * Short composition-only line for an AI image prompt. Opt-in: with ai_motion_enabled off
     * this returns '' so every legacy prompt stays byte-for-byte unchanged.
     */
    static motionCue(scene, payload) {
        if (!payload || payload.ai_motion_enabled !== true || !scene) return '';
        const ids = MotionProfiles.normalize(scene.motion);
        if (ids.length) {
            const label = MotionProfiles.label(ids[0]);
            if (!label) return '';
            const cue = MotionProfiles.promptCue(ids[0]);
            return `Motion: ${label}${cue ? ' — ' + cue : ''}`;
        }
        // motion_cue from resolveScenes is already a plain composition sentence, not an id.
        // Cap caller-supplied text so a single scene cannot bloat or steer the prompt.
        const text = String(scene.motion_cue || '').trim().slice(0, 200);
        return text ? `Motion: ${text}` : '';
    }

    /** Deterministic fallback suggestion from narration words/mood, constrained by the registry. */
    static deriveMotionSuggestion(scene, index) {
        const text = String((scene && (scene.narration || scene.text || scene.visual_description)) || '').toLowerCase();
        if (!text.trim()) return '';
        const mood = /calm|gentle|soft|slow|quiet|peace|memory|emotional|serious|grief|loss|history/.test(text) ? 'calm' : '';
        const cues = [
            [/push|forward|advance|rush|march|drive/, 'camera_push'],
            [/pull|back|retreat|reveal|landscape|wide/, 'zoom_out'],
            [/zoom|close-up|closeup|detail|focus|notice/, 'zoom_in'],
            [/right|across|sweep/, 'pan_right'],
            [/left/, 'pan_left'],
            [/up|rise|climb|sky|tall|build/, 'pan_up'],
            [/down|fall|descend|below/, 'pan_down'],
            [/shake|handheld|documentary|street|raw/, 'shake'],
            [/float|drift|sway|wave|water|sea/, 'drift'],
            [/spin|rotate|dance/, 'rotation_spin'],
            [/glitch|digital|code|error/, 'glitch'],
            [/punch|beat|rhythm|pulse|heart/, 'pulse']
        ];
        let id = '';
        for (const cue of cues) { if (cue[0].test(text)) { id = cue[1]; break; } }
        if (!id) {
            const pool = MotionProfiles.RENDER_MODES.filter(m => m !== 'glitch' && m !== 'shake');
            id = pool[ShotTemplateEngine.hash(text + '#' + (index + 1)) % pool.length];
        }
        return MotionProfiles.constrain(id, { mood })[0] || '';
    }

    static async planWithAi(videoId, script, topic, aspectRatio, visuals = 'search', imageStyle = null, sources = [], onSource = null, payload = {}) {
        await refreshAgLiveHealth();
        const cleanTopic = (topic && topic !== 'm...' && topic.length > 2)
            ? topic
            : (script.slice(0, 100).split(FIRST_SENTENCE_RE)[0].trim() || 'General Subject');
        const scriptLang = detectLanguage(script);
        const nonLatin = !scriptLang.latin;
        const extracted = LocalPipelineWorker.extractCoreSubject(cleanTopic, script);
        // Non-Latin scripts: the planner names the subject in English itself
        const coreSubject = extracted || 'SUBJECT';
        const subjectNote = extracted ? '' : `\nNOTE: "SUBJECT" below means the main subject of this project translated to ENGLISH (e.g. a name or place from the title). Write it in English in every search term.`;
        const languageRule = `\n🚨 LANGUAGE RULE (NON-NEGOTIABLE): Copy the narration text VERBATIM in the same language as the script${nonLatin ? ` (${languageNameOf(scriptLang.lang)}, in its own script)` : ''}; never translate or paraphrase. Every word of the script must appear in the narrations, in order. Only "search_terms" and "image_prompt" are written in English.`;
        const arLabel = (aspectRatio === '9:16') ? '9:16 Vertical (Shorts/Reels/TikTok)' : (aspectRatio === '1:1') ? '1:1 Square' : '16:9 Widescreen Landscape';
        const arComposition = aspectRatio === '9:16' ? 'vertical 9:16 composition' : aspectRatio === '1:1' ? 'square 1:1 composition' : 'widescreen 16:9 composition';
        // Search terms for scripts that are not in Latin letters: English ones from the visual prompt
        const englishTerms = (s) => {
            let terms = (Array.isArray(s.search_terms) ? s.search_terms : [s.search_terms]).filter(x => typeof x === 'string' && x.trim());
            if (!extracted) terms = terms.map(x => x.replace(/\bSUBJECT\b\s*/g, '').trim()).filter(Boolean);
            if (nonLatin) {
                terms = terms.filter(x => detectLanguage(x).latin);
                if (!terms.length) {
                    try {
                        const q = require('./webSearchEngine').promptQuery(s.image_prompt || '');
                        if (q) terms = [q];
                    } catch (e) { /* none */ }
                }
            }
            return terms;
        };
        const rawStyle = imageStyle ? (imageStyle.name || imageStyle) : '';
        const isAdaptive = !rawStyle || /^(none|no style|adaptive|auto)$/i.test(rawStyle);
        const styleName = isAdaptive ? 'Adaptive / Dynamic (No fixed style preset: visual aesthetic matches the organic context of each scene)' : (imageStyle.name || imageStyle);
        const pacing = String((payload && (payload.image_pacing || payload.image_duration)) || '0');
        const shotDirection = LocalPipelineWorker.shotDirection(payload);
        // Opt-in only: with ai_motion_enabled off these stay empty so the prompt is unchanged.
        const motionEnabled = payload && payload.ai_motion_enabled === true;
        const motionRule = motionEnabled
            ? `OPTIONAL MOTION: each scene may include "motion": "<id>" chosen from [${MotionProfiles.MOTIONS.map(m => m.value).join(', ')}] to fit that scene's action; omit it when unsure.\n`
            : '';
        const motionExample = motionEnabled ? ',\n    "motion": "zoom_in"' : '';

        // Try local Antigravity Project Agent first
        let agBlocked = null;   // ROUND 52: account-level block (location/quota/capacity)
        try {
            const AntigravityManager = require('./antigravityManager');
            const st = await AntigravityManager.checkProxyStatus();
            if (st.online && st.settings && st.settings.enabled !== false && st.accountsCount > 0) {
                const modelUsed = st.settings.primaryModel || 'gemini-3-flash';
                if (typeof onSource === 'function') onSource(`Antigravity: ${modelUsed}`);
                console.log(`[LocalPipeline] Using local Antigravity Agent (${modelUsed}) with full script context (core: "${coreSubject}", pacing: ${pacing})`);

                // Chunk scripts according to pacing for fast, responsive generation
                const chunkWordSize = (pacing === '1' || pacing === 'words_fast') ? 60 : (pacing === '2' || pacing === 'words_medium') ? 100 : 180;
                const chunks = LocalPipelineWorker.chunkScript(script, chunkWordSize);
                const chunkResults = new Array(chunks.length);
                let cNext = 0;
                let agAccountErr = null;   // Antigravity not signed in / not activated

                const planWorker = async () => {
                    while (cNext < chunks.length && !agAccountErr) {
                        const cIdx = cNext++;
                        const chunkText = chunks[cIdx];
                        let pacingRule = '';
                        if (pacing === '1' || pacing === 'words_fast') {
                            pacingRule = `🚨 PACING MODE: FAST (VIRAL CUTS ON COMPLETE ACTION CLAUSES) 🚨
- Split sentences at punchy rhythmic action clauses (5 to 9 words per scene, ~2.5 to 3.5 seconds per scene).
- ❌ STRICTLY FORBIDDEN: DO NOT split into tiny 1 to 3 word fragments (NEVER make single prepositions or isolated words like "into" or "artists" its own scene)!
- Every scene MUST be a complete, coherent spoken clause or thought with minimum 5 words so the visual holds on screen for at least 2.5 seconds and the voice remains 100% natural and fluid.
- EXAMPLE:
  Sentence: "Imagine walking into a nightclub, driving through a crowded city, watching people react naturally, and experiencing a world that feels alive."
  Break into 3-4 natural action clauses:
  1) narration: "Imagine walking into a nightclub," -> search_terms: ["${coreSubject} Night Club", "${coreSubject} neon club interior"]
  2) narration: "driving through a crowded city," -> search_terms: ["${coreSubject} Driving in Crowd", "${coreSubject} city traffic"]
  3) narration: "watching people react naturally," -> search_terms: ["${coreSubject} NPC React with Player", "${coreSubject} crowd reaction"]
  4) narration: "and experiencing a world that feels alive." -> search_terms: ["${coreSubject} Living World", "${coreSubject} open world city"]
  ❌ NEVER prepend the full video title into search_terms! Only 2 to 4 crisp keywords combining "${coreSubject}" with the specific visual!`;
                        } else if (pacing === '2' || pacing === 'words_medium') {
                            pacingRule = `🚨 PACING MODE: DYNAMIC (RHYTHMIC YOUTUBE CUTS) 🚨
- Split sentences at natural clauses or breath pauses (typically 7 to 13 words per scene, ~3.5 to 5.5 seconds).
- ❌ NEVER split into tiny word fragments. Every scene must be a rich, coherent clause.
- search_terms MUST combine "${coreSubject}" + [the clause's key action/subject] (e.g. ["${coreSubject} Driving in Crowd", "${coreSubject} Night Club"]). Keep it 2 to 4 words.`;
                        } else {
                            pacingRule = `🚨 PACING MODE: WHOLE SENTENCE (STANDARD CINEMATIC PACING) 🚨
- Split by complete natural sentences (10 to 20 words per scene, ~5 to 8 seconds).
- 1 full sentence per scene.
- search_terms MUST directly describe the concrete visual subject of that specific sentence, binding "${coreSubject}" to the subject (2-4 words max).`;
                        }

                        const prompt = `You are a world-class visual director and master cinematographer planning scenes for a high-production video project.

=== PROJECT MASTER CONTEXT & MEMORY ===
PROJECT TITLE: "${cleanTopic}"
CORE SUBJECT ENTITY: "${coreSubject}" (CRITICAL: Every search term must bind to this concise entity, e.g. "${coreSubject}")
TARGET ASPECT RATIO: ${arLabel}
VISUAL STYLE: ${styleName}${payload && payload.niche_visual_style ? `\nCHANNEL LOOK (match it in every visual and search term): ${String(payload.niche_visual_style).slice(0, 500)}` : ''}${shotDirection ? `\nSHOT TEMPLATES (apply every selected category to composition, camera motion, on-screen text, transitions and graphics): ${shotDirection}` : ''}
SECTION: ${cIdx + 1} of ${chunks.length}${subjectNote}${languageRule}
${cIdx > 0 ? `
=== STORY SO FAR (earlier sections of this same video) ===
${LocalPipelineWorker.chunksDigest(chunks, cIdx)}
Keep characters, places and facts consistent with it. Never re-introduce something already established as if it were new, and do not repeat the same visual that was already used for an earlier line.
` : ''}

🚨 MANDATORY SUBJECT INTEGRITY & CONTEXT RULES (STRICTLY ENFORCED):
1. ACCURATE CONTEXTUAL SUBJECT VISUALIZATION:
   - ALWAYS illustrate the EXACT subject matter described in THAT specific sentence:
     * When narration describes the lore, gameplay, or in-world action: visualize the authentic world itself (e.g. Vice City neon boulevards, supercars, characters, landmarks, action).
     * When narration describes the creators, developers, engineers, artists, studio, budget, or history: visualize the actual professionals, creative studio workstations, software engineering teams, or design studios (e.g. "${coreSubject} game development studio", "${coreSubject} creative studio artists", "${coreSubject} software engineers coding").
     * When narration mentions financial numbers or budget (e.g. "$2 Billion"): visualize stacks of money, financial growth charts, high-tech corporate game studio boardroom, digital banking screens.
     * ❌ STRICTLY BANNED: Showing a viewer/gamer sitting on a couch watching a screen, or substituting completely unrelated scenes (e.g. NEVER show a bank heist when narration is talking about artists, writers, and engineers!).
2. ACCURATE CONCISE SEARCH TERMS:
   - Every "search_terms" item MUST be 2 to 4 words IN TOTAL, counting the ${coreSubject} words inside it, and must directly describe the concrete visual subject of THAT specific sentence (e.g. for "engineers, artists, writers", use ["${coreSubject} artists studio", "${coreSubject} software engineers", "${coreSubject} game studio team"]; for "luxury yacht", use ["${coreSubject} luxury yacht", "${coreSubject} mega yacht night"]).
   - BUG-747: when "${coreSubject}" is already 2 or 3 words, add only 1 or 2 more words so the FULL term stays at 4 words or fewer. A 3-word proper noun like "The Moon Landing" must become e.g. "The Moon Landing engineers" (4 words), never "The Moon Landing NASA control room" (6 words).
   - ❌ NEVER prepend long sentences or the full video title into search_terms! Only 2 to 4 crisp keywords!
3. IMAGE PROMPT RULES:
   - Highly detailed cinematic prompt (30-50 words) describing camera lens (e.g. 35mm anamorphic, 85mm portrait), dynamic volumetric lighting, in-universe character/action, and atmospheric depth.
   - ${isAdaptive ? 'Style instruction: Adapt visual aesthetics dynamically to the scene subject without forcing a rigid preset tag.' : `Style instruction: Visual style consistency is applied globally via Gemini Style Lock. Focus purely on describing the standalone physical scene subject, camera angle, dynamic lighting, and action. Do NOT prefix or suffix with style names like "${styleName}" or "Style: ...".`}
   - Append: "${arComposition}, 8k, cinematic masterpiece, no text, no watermarks".

Script Text for this section:
${chunkText}

CRITICAL: ${pacingRule}
${motionRule}Return ONLY a valid JSON array of scenes without markdown or preamble:
[
  {
    "narration": "Exact line of script spoken in this scene (verbatim, same language as the script)",
    "search_terms": ["2 to 4 precise visual keywords binding ${coreSubject}"],
    "image_prompt": "Highly detailed in-universe cinematic prompt",
    "source": "ai_images"${motionExample}
  }
]`;

                        // Each chunk: one try and one retry; a chunk that still fails (or comes back
                        // truncated) is split locally, so no script text is ever lost
                        for (let attempt = 1; attempt <= 2 && !chunkResults[cIdx]; attempt++) {
                            try {
                                const res = await AntigravityManager.chatCompletion({
                                    messages: [{ role: 'user', content: prompt }],
                                    model: modelUsed,
                                    max_tokens: 4000
                                });

                                const raw = String(res.content || '').trim();
                                const jsonMatch = raw.match(/\[\s*\{[\s\S]*\}\s*\]/);
                                if (!jsonMatch) throw new Error('no JSON scene list in the answer (cut off?)');
                                const parsed = JSON.parse(jsonMatch[0]);
                                if (!Array.isArray(parsed) || !parsed.length) throw new Error('empty scene list');
                                chunkResults[cIdx] = LocalPipelineWorker.ensureNarrationCoverage(parsed.map(s => ({
                                    narration: String((s && (s.narration || s.text)) || '').trim(),
                                    search_terms: englishTerms(s || {}),
                                    image_prompt: (s && s.image_prompt) || '',
                                    visual_source: (s && s.source) || (sources.includes('ai_images') ? 'ai_images' : 'web'),
                                    ...(motionEnabled ? { motion: MotionProfiles.normalize(s && s.motion)[0] || '' } : {})
                                })), chunkText, cIdx + 1);
                                chunkResults[cIdx].forEach(s => {
                                    if (!s.search_terms.length && extracted) s.search_terms = [`${coreSubject} cinematic visual`];
                                });
                                chunkOk[cIdx] = true;
                            } catch (pErr) {
                                if (isPipelineControlError(pErr)) throw pErr;
                                // ROUND 5: capacity/auth errors stop every part; ONE status below, no per-part spam
                                if (isAgAccountError(pErr)) { agAccountErr = agAccountErr || pErr; break; }
                                console.warn(`[LocalPipeline] Antigravity chunk ${cIdx + 1} planning error (try ${attempt} of 2): ${pErr.message}`);
                                if (attempt < 2) await new Promise(r => setTimeout(r, 1500));
                            }
                        }
                        if (!chunkResults[cIdx]) {
                            if (!agAccountErr) console.warn(`[LocalPipeline] Antigravity could not plan part ${cIdx + 1}; using sentence split for it (no text is dropped)`);
                            chunkResults[cIdx] = LocalPipelineWorker.splitScriptLocally(chunkText, pacing)
                                .map(s => ({ narration: s.narration, search_terms: [], image_prompt: '', visual_source: '' }));
                        }
                    }
                };
                const chunkOk = new Array(chunks.length).fill(false);

                await Promise.all(Array.from({ length: Math.min(2, chunks.length) }, async (_, workerIdx) => {
                    if (workerIdx > 0) await new Promise(r => setTimeout(r, workerIdx * 450));
                    return planWorker();
                }));
                // ROUND 52: surface the real reason even when the token file still
                // looks connected — a blocked account is not "busy".
                if (agAccountErr) {
                    agBlocked = agAccountErr;
                    const msg = surfaceAgAccountError(agAccountErr, 'scene planning');
                    if (typeof onSource === 'function') { try { onSource(msg); } catch (e) { if (e && e.code === 'STOPPED') throw e; } }
                }
                // In script order; at least one part planned by the AI (else the server planner below)
                if (!agAccountErr && chunkOk.some(Boolean)) {
                    return chunkResults.map(r => r || []).flat().filter(s => String(s.narration || '').trim());
                }
                // An account error at part 9 must not discard parts 1-8. Keep every
                // successful AI plan and split only the unplanned parts locally.
                if (agAccountErr && chunkOk.some(Boolean)) {
                    const merged = chunkResults.map((r, i) => (r && r.length)
                        ? r
                        : LocalPipelineWorker.splitScriptLocally(chunks[i], pacing)
                            .map(s => ({ narration: s.narration, search_terms: [], image_prompt: '', visual_source: '' })));
                    console.warn(`[LocalPipeline] Antigravity stopped early; keeping ${chunkOk.filter(Boolean).length} AI-planned part(s) and splitting the rest locally`);
                    return merged.flat().filter(s => String(s.narration || '').trim());
                }
            }
        } catch (agErr) {
            if (isPipelineControlError(agErr)) throw agErr;
            const connected = hasConnectedAntigravityAccount();   // ROUND 5: one local status only
            if (isAgAccountError(agErr)) {
                agBlocked = agBlocked || agErr;
                surfaceAgAccountError(agErr, 'scene planning');
            } else if (!connected) {
                console.warn(`[LocalPipeline] Antigravity planner fallback: ${agErr.message}`);
            }
        }

        // ROUND 5: a connected Antigravity account never reaches the cloud — keep every script line local
        // ROUND 52: a blocked account also stays local instead of leaking the job to cloud AI.
        if (hasConnectedAntigravityAccount() || agBlocked) {
            const localMsg = (agBlocked ? 'Antigravity account unavailable' : 'Antigravity busy') +
                ' — using local scene split (cloud AI skipped; your account stays local)';
            if (typeof onSource === 'function') onSource(localMsg);
            console.warn(`[LocalPipeline] ${localMsg}`);
            return LocalPipelineWorker.chunkScript(script, PLAN_CHUNK_WORDS)
                .map(c => LocalPipelineWorker.splitScriptLocally(c, pacing)).flat();
        }

        if (typeof onSource === 'function') onSource('Cloud Server AI');
        console.log('[LocalPipeline] Using Cloud Server AI for scene planning');

        // Standard chunk-by-chunk fallback
        const chunks = LocalPipelineWorker.chunkScript(script, PLAN_CHUNK_WORDS);
        const results = new Array(chunks.length);
        let next = 0;
        let authDead = false;      // ROUND 5: one rejected token stops every remaining cloud call
        let authLogged = false;    // ROUND 5: log the token failure once, not per part
        let firstDone = false;
        let finishFirst = null;
        const firstGate = new Promise(r => { finishFirst = r; });
        const worker = async () => {
            while (next < chunks.length) {
                const i = next++;
                // ROUND 5: after a token failure the rest of the parts are split locally
                if (authDead) { results[i] = LocalPipelineWorker.splitScriptLocally(chunks[i], pacing); continue; }
                if (firstDone) await firstGate;   // wait for the first call to reveal an auth failure
                if (authDead) { results[i] = LocalPipelineWorker.splitScriptLocally(chunks[i], pacing); continue; }
                const isFirst = !firstDone;
                if (isFirst) firstDone = true;
                try {
                    // Bound every cloud request: current section plus a compact
                    // rolling view of its neighbours, never the whole raw script.
                    const sceneContext = LocalPipelineWorker.chunksDigest(chunks, i) +
                        (shotDirection ? `\n\nSHOT TEMPLATE DIRECTION: ${shotDirection}` : '');
                    const planned = await apiClient.planScenes(videoId, chunks[i], topic, aspectRatio, visuals, imageStyle, sources, sceneContext);
                    if (!planned.length) throw new Error('empty plan');
                    results[i] = LocalPipelineWorker.ensureNarrationCoverage(
                        planned.map(s => ({ narration: String(s.narration || s.text || '').trim(), search_terms: nonLatin || !extracted ? englishTerms(s) : (s.search_terms || []), image_prompt: s.image_prompt || '', visual_source: s.source || '', ...(motionEnabled ? { motion: MotionProfiles.normalize(s && s.motion)[0] || '' } : {}) })),
                        chunks[i], i + 1);
                } catch (err) {
                    if (/invalid or expired token|unauthorized|401|403/i.test(String((err && err.message) || err))) {
                        authDead = true;
                        if (!authLogged) {
                            const detail = err && err.detail ? ` (${String(err.detail).slice(0, 300)})` : '';
                            console.warn(`[LocalPipeline] AI scene planning: cloud token rejected (${err.message})${detail}; using local scene split for the remaining parts`);
                            authLogged = true;
                        }
                    } else {
                        console.warn(`[LocalPipeline] AI scene planning failed for part ${i + 1} (${err.message}); using sentence split`);
                    }
                    results[i] = LocalPipelineWorker.splitScriptLocally(chunks[i], pacing);
                } finally {
                    if (isFirst) finishFirst();
                }
            }
        };
        await Promise.all(Array.from({ length: Math.min(PLAN_CONCURRENCY, chunks.length) }, worker));
        return results.flat();
    }

    /**
     * The planned narration must be the script itself, in order. A word-bag
     * coverage score alone accepted missing words and reversed scenes; compare
     * the complete token sequence and restore the source on any mismatch.
     */
    static ensureNarrationCoverage(scenes, sourceText, partNo = 0) {
        try {
            const list = (scenes || []).filter(Boolean);
            if (!list.length) return list;
            const joined = list.map(s => s.narration || '').join(' ');
            const sourceKeys = wordKeys(sourceText);
            const plannedKeys = wordKeys(joined);
            const exact = sourceKeys.length === plannedKeys.length &&
                sourceKeys.every((word, i) => word === plannedKeys[i]);
            if (exact) return list.filter(s => String(s.narration || '').trim());
            const coverage = narrationCoverage(sourceText, joined);
            console.warn(`[LocalPipeline] Planned narration of part ${partNo} is not the verbatim ordered script (${Math.round(coverage * 100)}% word coverage); restoring the script text for its ${list.length} scene(s)`);
            const texts = spreadText(sourceText, list.length);
            list.forEach((s, i) => { s.narration = texts[i] || ''; });
            return list.filter(s => String(s.narration || '').trim());
        } catch (e) {
            return scenes;
        }
    }

    /** Scenes with words but no voice file (every voice engine failed for them) */
    static silentScenes(project) {
        return (project && Array.isArray(project.scenes) ? project.scenes : [])
            .filter(s => (s.narration || s.text || '').trim() && !(s.localAudioPath && fs.existsSync(s.localAudioPath)));
    }

    /**
     * Voice again only the scenes that have no voice, with the video's own voice and settings.
     * Updates the project (and project.json) in place.
     * @returns {Promise<{ project, fixed: number, failed: number, error?: string }>}
     */
    static async retryVoice(project, onProgress = () => {}) {
        if (!project || !Array.isArray(project.scenes)) throw new Error('No project to voice');
        if (project.voiceSource === 'upload') throw new Error('This video uses your own voiceover, so it is not voiced again.');
        const silent = LocalPipelineWorker.silentScenes(project);
        if (!silent.length) return { project, fixed: 0, failed: 0 };
        const workDir = project.workDir || path.join(config.paths.temp, project.projectId);
        fs.mkdirSync(workDir, { recursive: true });
        silent.forEach(s => { s.voiceDone = false; s.localAudioPath = null; s.wordTimesSource = null; s.wordTimestamps = []; });
        let done = 0;
        const retryLang = project.narrationLanguage || detectLanguage(project.scenes.map(s => s.narration || s.text || '').join(' ')).lang;
        const langOpts = retryLang && retryLang !== 'auto' ? { lang: retryLang, language: retryLang } : {};
        await VoiceEngine.synthesizeAll(project.scenes, {
            voiceId: project.voiceId || 'voice-107', workDir,
            speed: Number(project.voiceSpeed) || 1, providers: project.voiceProviders || null,
            videoId: project.desktopJobId,   // HeyGen voices are made by the server for this job
            ...langOpts,
            log: (m) => console.warn(`[Voice] ${m}`),
            onScene: (n, total, scene) => {
                if (silent.includes(scene)) onProgress(++done, silent.length);
            }
        });
        // Word timings for the new clips that lack exact ones
        try {
            await SttAligner.alignScenes(silent.filter(s => s.localAudioPath), workDir, null, { ...langOpts });
        } catch (err) {
            console.warn('[LocalPipeline] Word timing unavailable for the new voice clips:', err.message);
        }
        const failed = LocalPipelineWorker.silentScenes(project);
        try {
            fs.writeFileSync(path.join(workDir, 'project.json'), JSON.stringify(project, null, 2), 'utf8');
        } catch (err) {
            console.warn('[LocalPipeline] Could not save the project after the voice retry:', err.message);
        }
        return {
            project, fixed: silent.length - failed.length, failed: failed.length,
            error: failed.length ? (failed[0].voiceError || 'The voice services did not answer') : undefined
        };
    }

    /**
     * Multi-language dubbing: a copy of a prepared project with every scene's narration translated
     * to `lang`, voiced by a native neural voice. Visuals, timing style, captions style and music
     * are kept; captions follow the new language (font, right-to-left) when the copy is rendered.
     * @returns {Promise<object>} the new project (saved as project.json in its own folder)
     */
    static async dubProject(source, lang, newId, chosenVoice = null, onProgress = () => {}) {
        if (!source || !Array.isArray(source.scenes) || !source.scenes.length) throw new Error('This video has no scenes to dub.');
        const LS = require('./languageSupport');
        const info = LS.normalizeLanguage(lang);
        if (!info || !info.locale) throw new Error(`Unknown language: ${lang}`);
        const langName = LS.languageName ? LS.languageName(info.lang) : info.lang;

        // 1. Own folder: copy the source files (visuals, music) so the dub survives deleting the original
        const srcDir = source.workDir || path.join(config.paths.temp, source.projectId);
        const workDir = path.join(config.paths.temp, newId);
        fs.mkdirSync(workDir, { recursive: true });
        onProgress(2, 'Copying the visuals...');
        if (fs.existsSync(srcDir)) {
            for (const f of fs.readdirSync(srcDir)) {
                if (/^(_render|whisper_|audio_|scene_audio_)|\.(mp3|wav|json)$/i.test(f)) continue;
                const from = path.join(srcDir, f);
                try { if (fs.statSync(from).isFile()) fs.copyFileSync(from, path.join(workDir, f)); } catch (_) {}
            }
        }
        const swapDir = (v) => typeof v === 'string' && v.startsWith(srcDir) && !/\.(mp3|wav)$/i.test(v) ? path.join(workDir, v.slice(srcDir.length)) : v;
        const project = JSON.parse(JSON.stringify(source), (k, v) => swapDir(v));

        // 2. Translate the narration in batches (keeps the scene count and order)
        const AntigravityManager = require('./antigravityManager');
        const texts = project.scenes.map(s => String(s.narration || s.text || ''));
        const out = [];
        const BATCH = 30;
        for (let i = 0; i < texts.length; i += BATCH) {
            const part = texts.slice(i, i + BATCH);
            onProgress(5 + Math.round((i / texts.length) * 35), `Translating to ${langName}... (${i + part.length}/${texts.length})`);
            let translated = null;
            for (let attempt = 0; attempt < 2 && !translated; attempt++) {
                try {
                    const res = await AntigravityManager.chatCompletion({
                        temperature: 0.3, max_tokens: 8000,
                        messages: [
                            { role: 'system', content: `You translate video narration into ${langName} (${info.locale}). Natural spoken ${langName} for a voiceover, same meaning and tone, similar length. Keep names and numbers. Reply with ONLY a JSON array of strings, one per input item, same order and count.` },
                            { role: 'user', content: JSON.stringify(part) }
                        ]
                    });
                    const m = String(res.content || '').match(/\[[\s\S]*\]/);
                    const arr = m ? JSON.parse(m[0]) : null;
                    if (Array.isArray(arr) && arr.length === part.length && arr.every(t => typeof t === 'string')) translated = arr;
                } catch (err) {
                    if (attempt === 1) throw new Error(`Translation failed: ${err.message}. Check that the AI engine is connected (Connect Accounts).`);
                }
            }
            if (!translated) throw new Error('Translation came back incomplete. Please try again.');
            out.push(...translated);
        }

        // 3. New voice: native neural voice of the same gender as the original
        let genderHint = String(source.voiceGender || source.voiceId || '');
        try {
            const cat = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'speechma_voices.json'), 'utf8'));
            const entry = Array.isArray(cat) && cat.find(v => v.id === source.voiceId);
            if (entry && entry.gender) genderHint = entry.gender;
        } catch (_) {}
        const female = /female|uzma|ava|aria|jenny|katja|elvira|isabella|denise|salma/i.test(genderHint);
        const voiceId = chosenVoice || LS.defaultEdgeVoice(info.locale, female ? 'female' : 'male');
        project.scenes.forEach((s, idx) => {
            s.narration = out[idx];
            if ('text' in s) s.text = out[idx];
            Object.assign(s, { voiceDone: false, localAudioPath: null, wordTimesSource: null, wordTimestamps: [], voiceError: null });
        });
        Object.assign(project, {
            projectId: newId, workDir, voiceId, voiceSource: 'tts', narrationLanguage: info.lang,
            voiceProviders: { primary: 'edge', secondary: 'speechma', enabled: ['edge', 'speechma'] },
            title: `${String(source.title || 'Video').slice(0, 100)} · ${langName}`,
            desktopJobId: null, dubOf: source.projectId, outputPath: null, videoPath: null
        });
        delete project.captionFont;

        // 4. Voice every scene (same path as "Retry voice"); scene lengths follow the new audio
        onProgress(45, `Recording the ${langName} voice...`);
        const res = await LocalPipelineWorker.retryVoice(project, (done, total) => onProgress(45 + Math.round((done / total) * 50), `${langName} voice: scene ${done} of ${total}`));
        if (res.failed === project.scenes.length) throw new Error(`No ${langName} voice could be made: ${res.error || 'voice service did not answer'}`);
        fs.writeFileSync(path.join(workDir, 'project.json'), JSON.stringify(project, null, 2), 'utf8');
        return project;
    }

    /** Single source of truth for the final video title. Explicit user choice wins. */
    static resolveTitle(payload, youtube, scenes) {
        const chosen = String((payload && payload.title) || '').trim();
        if (chosen) return chosen.slice(0, 120);
        const ai = String((youtube && youtube.title) || '').trim();
        if (ai) return ai.slice(0, 120);
        const topic = String((payload && payload.topic) || '').trim();
        if (topic) return topic.slice(0, 120);
        const narrations = Array.isArray(scenes) ? scenes.map(s => (s && (s.narration || s.text)) || '').join(' ') : '';
        return String(narrations).replace(/\s+/g, ' ').trim().split(' ').slice(0, 8).join(' ');
    }

    /** Template direction for prompts. With auto templates on, describe the categories that resolve per scene. */
    static shotDirection(payload = {}) {
        const raw = (payload && (payload.shot_direction || payload.template_direction)) || '';
        const given = String(raw).replace(/\s+/g, ' ').trim();
        if (given) return given.slice(0, 2000);
        if (payload && payload.shot_templates_enabled === true) {
            const cats = ShotTemplateEngine.catalogue().categories || [];
            return ('Automatic per-scene templates: ' + cats.map(c => c.label || c.id).join(', ')).slice(0, 2000);
        }
        return '';
    }

    /**
     * YouTube publishing details for a narration in ONE AI call (same language as the narration):
     * { title, description, tags[], tagsText, thumbnail_prompt, thumbnail_text }, or null when the AI is unavailable.
     * @param {string} text  the narration
     * @param {{ topic?: string, lang?: string, aspectRatio?: string, style?: string }} opts
     */
    static async youtubeDetails(text, opts = {}) {
        const sample = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 3500);
        if (sample.length < 40) return null;
        const vertical = opts.aspectRatio === '9:16';
        const frame = vertical ? 'vertical 9:16' : 'widescreen 16:9';
        const style = String(opts.style || '').trim().slice(0, 400);
        const system = `You are a YouTube growth expert. Reply with ONLY one JSON object, no markdown:
{"title":"","description":"","tags":[],"thumbnail_prompt":"","thumbnail_text":""}
Write title, description, tags and thumbnail_text in the SAME language as the narration${opts.lang && opts.lang !== 'auto' ? ` (language code: ${opts.lang})` : ''}.
- title: max 70 characters, curiosity or benefit driven, main keyword early, no clickbait lies, no quotes.
- description: 2-3 short paragraphs (hook, what the viewer learns, call to action), then 3-5 relevant hashtags on the last line. Max 4500 characters.
- tags: 15-25 relevant search tags (broad and long-tail), no "#". All tags joined with commas must be under 500 characters.
- thumbnail_prompt: ONE detailed English image prompt for a COMPLETE high click-through YouTube thumbnail INCLUDING its headline text, ${frame}${style ? `, in this visual style: ${style}` : ''}. It must state: the exact thumbnail_text in double quotes, written in its own language and script; where the text sits (e.g. left third, vertically centered; top third for vertical); its size (huge, bold, filling about 40% of the frame width); the font style (heavy condensed sans-serif, all caps for Latin); colours (bright yellow and white letters with a thick black outline and drop shadow); then one clear subject with strong emotion or contrast on the opposite side, rule of thirds, bold saturated colors, dramatic lighting, sharp focus. Text spelled exactly, no other text, no logos, no watermarks.
- thumbnail_text: 2-4 punchy words that add to the title (not a copy of it).
Examples of great thumbnail prompts:
1. "Huge bold condensed sans-serif headline \"LOST TEMPLE\" in bright yellow with a thick black outline and drop shadow on the left third, vertically centered; on the right third a shocked young explorer with wide eyes lit by orange firelight, ancient golden temple glowing behind him, deep teal shadows, high contrast, cinematic 16:9, text spelled exactly, no other text"
2. "Massive white all-caps headline \"IT EXPLODED\" with a heavy black outline on the left, filling 40% of the width; a cracked smartphone on the right bursting into bright red sparks, dark navy background, dramatic rim light, ultra sharp 16:9, no other text"
3. "Vertical 9:16: giant bold yellow headline \"DON'T SWIM\" with thick black outline across the top third; below, a great white shark rising from deep blue water toward a tiny swimmer, sun rays from above, intense scale contrast, no other text"`;
        const user = `${opts.topic ? `Topic: ${String(opts.topic).slice(0, 150)}\n` : ''}Narration:\n${sample}`;
        const AntigravityManager = require('./antigravityManager');
        const res = await AntigravityManager.chatCompletion({
            temperature: 0.6, max_tokens: 1800,
            messages: [{ role: 'system', content: system }, { role: 'user', content: user }]
        });
        const raw = String((res && res.content) || '');
        const m = raw.match(/\{[\s\S]*\}/);
        if (!m) return null;
        let d;
        try { d = JSON.parse(m[0]); } catch (e) { return null; }
        return LocalPipelineWorker.cleanYoutubeDetails(d, { frame, style });
    }

    /** Applies YouTube's limits to AI-written details (title 70, description 4500, tags under 500 characters) */
    static cleanYoutubeDetails(d, { frame = 'widescreen 16:9', style = '' } = {}) {
        if (!d || typeof d !== 'object') return null;
        const one = (s) => String(s || '').replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
        const cut = (s, n) => {
            if (s.length <= n) return s;
            const part = s.slice(0, n);
            const sp = part.lastIndexOf(' ');
            return (sp > n * 0.6 ? part.slice(0, sp) : part).replace(/[\s,;:\-–—|]+$/, '');
        };
        const title = cut(one(d.title).replace(/^["'“”«]+|["'“”»]+$/g, '').replace(/[<>]/g, ''), 70);
        if (!title) return null;
        const description = String(d.description || '').replace(/[<>]/g, '').replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, 4500);
        const list = Array.isArray(d.tags) ? d.tags : String(d.tags || '').split(',');
        const seen = new Set();
        const tags = [];
        for (const t of list) {
            const tag = one(t).replace(/^#+/, '').replace(/[<>,"]/g, '').slice(0, 60).trim();
            const key = tag.toLowerCase();
            if (!tag || seen.has(key)) continue;
            if ([...tags, tag].join(', ').length >= 500) continue;   // YouTube: under 500 characters in total
            seen.add(key);
            tags.push(tag);
            if (tags.length >= 25) break;
        }
        let prompt = one(d.thumbnail_prompt).slice(0, 1200);
        if (prompt && style && !prompt.toLowerCase().includes(style.slice(0, 25).toLowerCase())) prompt += `. Visual style: ${style}`;
        const words = one(d.thumbnail_text).replace(/["“”]/g, '').split(' ').filter(Boolean).slice(0, 4);
        // The picture carries its own headline: make sure the exact words and their look are in the prompt
        const headline = words.join(' ');
        if (prompt && headline && !prompt.includes(headline)) prompt += `. Huge bold headline text "${headline}" in bright yellow and white with a thick black outline and drop shadow, ${/9:16/.test(frame) ? 'across the top third' : 'on the left third, vertically centered'}, spelled exactly`;
        if (prompt && !/9:16|16:9/.test(prompt)) prompt += `, ${frame}`;
        if (prompt && !/no other text/i.test(prompt)) prompt += ', no other text, no logos, no watermarks';
        return {
            title, description, tags, tagsText: tags.join(', '),
            thumbnail_prompt: prompt, thumbnail_text: words.join(' ').slice(0, 40),
            createdAt: new Date().toISOString()
        };
    }

    /** The visual style text sent with AI images (the preset's instruction, a built-in style, or its name) */
    static styleDetails(payload = {}) {
        const presetName = String(payload.image_preset_name || '').trim();
        // ROUND 26: the user can switch the visual style lock off; then no style
        // is written into Gemini's lock UI or appended to scene prompts.
        if (payload.visual_style_lock === false) return { presetName, style: '' };
        let style = String(payload.image_preset_instruction || '').trim();
        if (!style || style.length < 15) {
            const key = presetName.toLowerCase();
            if (BUILTIN_STYLE_DETAILS[key]) style = BUILTIN_STYLE_DETAILS[key];
            else if (presetName && !/adaptive|none/i.test(presetName)) style = presetName;
        }
        return { presetName, style };
    }

    /**
     * Final YouTube thumbnail: the picture cropped to 1280x720 (720x1280 vertical) with big bold text
     * on the left (top for vertical), in a bundled font (the script's own font for non-Latin text).
     * @returns {Promise<string|null>} the jpg path, or null
     */
    static async composeThumbnail(imagePath, text, outPath, { aspectRatio = '16:9', workDir = null } = {}) {
        if (!imagePath || !fs.existsSync(imagePath)) return null;
        const dir = workDir || path.dirname(outPath);
        const vertical = aspectRatio === '9:16';
        const W = vertical ? 720 : 1280, H = vertical ? 1280 : 720;
        const fontDir = path.join(__dirname, '..', 'app', 'assets', 'fonts');
        const tmpFonts = path.join(dir, 'thumb_fonts');
        const assFile = path.join(dir, 'thumb_text.ass');
        try {
            let vf = `scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},eq=contrast=1.06:saturation=1.15`;
            const words = String(text || '').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean).slice(0, 4);
            if (words.length) {
                const d = detectLanguage(words.join(' '));
                let family = 'Anton', file = 'Anton-400.ttf', upper = true;
                if (!d.latin && LanguageSupport && typeof LanguageSupport.fontForScript === 'function') {
                    const f = LanguageSupport.fontForScript(d.script, true, d.lang);
                    family = f.family; file = f.bundled ? f.file : null; upper = false;
                } else if (!d.latin) {
                    family = 'Segoe UI'; file = null; upper = false;
                }
                fs.mkdirSync(tmpFonts, { recursive: true });
                // A copy next to the job: FFmpeg cannot read inside the packaged app (app.asar)
                if (file && fs.existsSync(path.join(fontDir, file))) fs.writeFileSync(path.join(tmpFonts, file), fs.readFileSync(path.join(fontDir, file)));
                // Two balanced lines (one line for a single word)
                const shown = words.map(w => upper ? w.toUpperCase() : w);
                let lines = [shown.join(' ')];
                if (shown.length > 1) {
                    let best = 1, diff = Infinity;
                    for (let i = 1; i < shown.length; i++) {
                        const a = shown.slice(0, i).join(' ').length, b = shown.slice(i).join(' ').length;
                        if (Math.abs(a - b) < diff) { diff = Math.abs(a - b); best = i; }
                    }
                    lines = [shown.slice(0, best).join(' '), shown.slice(best).join(' ')];
                }
                const longest = Math.max(...lines.map(l => [...l].length), 1);
                const boxW = vertical ? W * 0.9 : W * 0.52;
                const charW = upper ? 0.46 : 0.6;   // Anton is narrow; other fonts are wider
                // Arabic-script fonts draw small for their size (tall line metrics): a bigger size looks the same
                const sizeBoost = (d.script === 'arabic' || d.script === 'hebrew') ? 1.4 : (d.script === 'cjk' || d.script === 'hangul') ? 0.75 : 1;
                const size = Math.round(sizeBoost * Math.max(56, Math.min(vertical ? 150 : 170, boxW / (longest * charW), (H * (vertical ? 0.3 : 0.7)) / (lines.length * 1.05))));
                const esc = (s) => s.replace(/\\/g, '\\\\').replace(/[{}]/g, '');
                // Right-to-left scripts: base direction from the text (and no letter spacing: it breaks joined letters)
                const rtl = d.script === 'arabic' || d.script === 'hebrew';
                const body = lines.map((l, i) => `{\\c&H${i === 0 ? '00FFFF' : 'FFFFFF'}&}${rtl ? '‏' : ''}${esc(l)}`).join('\\N');
                const ass = `[Script Info]\nScriptType: v4.00+\nPlayResX: ${W}\nPlayResY: ${H}\nWrapStyle: 2\n\n[V4+ Styles]\n` +
                    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\n' +
                    `Style: T,${family},${size},&H00FFFFFF,&H00FFFFFF,&H00000000,&H96000000,${upper ? 0 : 1},0,0,0,100,100,${upper ? 1 : 0},0,1,${Math.max(6, Math.round(size / 12))},${Math.max(4, Math.round(size / 16))},${vertical ? 8 : 4},${vertical ? 40 : 60},40,${vertical ? 120 : 40},${rtl ? -1 : 1}\n\n` +
                    '[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n' +
                    `Dialogue: 0,0:00:00.00,0:00:10.00,T,,0,0,0,,${body}\n`;
                fs.writeFileSync(assFile, '﻿' + ass, 'utf8');
                vf += ',ass=thumb_text.ass:fontsdir=thumb_fonts:shaping=complex';
            }
            await FfmpegRenderer.runFfmpeg(['-y', '-v', 'error', '-i', path.resolve(imagePath), '-vf', vf, '-frames:v', '1', '-q:v', '2', path.resolve(outPath)], { cwd: dir, maxMs: 60000 });
            return fs.existsSync(outPath) && fs.statSync(outPath).size > 1000 ? outPath : null;
        } finally {
            try { fs.rmSync(tmpFonts, { recursive: true, force: true }); } catch (e) {}
            try { fs.unlinkSync(assFile); } catch (e) {}
        }
    }

    /** Thumbnail for a prepared video: the AI thumbnail picture, else the first scene picture; never throws */
    static async makeThumbnail(scenes, youtube, workDir, aspectRatio) {
        try {
            const ai = path.join(workDir, 'thumbnail_ai.jpg');
            const firstPic = (scenes.find(s => s.localAssetPath && /\.(jpe?g|png|webp)$/i.test(s.localAssetPath) && fs.existsSync(s.localAssetPath)) || {}).localAssetPath;
            const sources = [fs.existsSync(ai) ? ai : null, firstPic].filter(Boolean);
            for (const src of sources) {
                try {
                    const out = await LocalPipelineWorker.composeThumbnail(src, src === ai ? '' : (youtube && youtube.thumbnail_text), path.join(workDir, 'thumbnail.jpg'), { aspectRatio, workDir });
                    if (out) return out;
                } catch (e) {
                    console.warn(`[LocalPipeline] Thumbnail from ${path.basename(src)} failed: ${e.message}`);
                }
            }
        } catch (e) {
            console.warn('[LocalPipeline] Thumbnail skipped:', e.message);
        }
        return null;
    }

    /** A usable presenter avatar from the job/project, or null */
    static cleanAvatar(avatar) {
        if (!avatar || !avatar.path || !fs.existsSync(avatar.path)) return null;
        const layouts = ['card_right', 'card_left', 'strip_right', 'strip_left'];
        const b = avatar.box;
        const custom = avatar.layout === 'custom' && b && ['x', 'y', 'w', 'h'].every(k => Number.isFinite(Number(b[k])));
        return {
            path: avatar.path,
            loop: avatar.loop !== false,
            // ROUND 23: windowed channel avatars must survive checkpoint resume.
            ...(avatar.windowed === true ? {
                windowed: true,
                introSeconds: Number(avatar.introSeconds) || 4,
                repeatSeconds: Number(avatar.repeatSeconds) || 40
            } : {}),
            layout: custom ? 'custom' : (layouts.includes(avatar.layout) ? avatar.layout : 'card_right'),
            ...(custom ? { box: { x: +b.x, y: +b.y, w: +b.w, h: +b.h }, round: avatar.round !== false } : {}),
            name: String(avatar.name || '').slice(0, 120),
        };
    }

    /**
     * Split a script into chunks of whole sentences, up to maxWords each
     */
    static chunkScript(script, maxWords) {
        const sentences = splitSentencesSafe(script);
        const chunks = [];
        let current = [];
        let count = 0;
        // A "sentence" longer than a chunk (transcripts can lack punctuation) is cut into pieces
        const pieces = sentences.flatMap((sentence) => {
            const w = sentence.split(' ');
            if (w.length <= maxWords) return [sentence];
            const out = [];
            for (let i = 0; i < w.length; i += maxWords) out.push(w.slice(i, i + maxWords).join(' '));
            return out;
        });
        for (const sentence of pieces) {
            const n = sentence.split(' ').length;
            if (count && count + n > maxWords) {
                chunks.push(current.join(' '));
                current = [];
                count = 0;
            }
            current.push(sentence);
            count += n;
        }
        if (current.length) chunks.push(current.join(' '));
        return chunks;
    }

    /**
     * Ask the server for script-matched media, in batches (web search runs per scene, so smaller).
     * With several sources picked, scenes take turns between them; a scene its source found nothing
     * for tries the other sources, then its own again after a pause (often a busy moment on the host).
     */
    static async attachStockMedia(videoId, scenes, payload, onBatchDone = () => {}) {
        const sources = LocalPipelineWorker.mediaSources(payload.image_source);
        const CONCURRENCY = 3;
        const batchSize = (source) => (source === 'web' ? 5 : 20);
        const base = { aspectRatio: payload.aspect_ratio || '16:9', topic: payload.topic || '' };
        const byNumber = new Map(scenes.map(s => [s.scene_number, s]));
        const hasVisual = (s) => !!(s.visual_url || s.fallback_url);

        const apply = (assets, source) => {
            for (const asset of assets) {
                const scene = byNumber.get(asset.scene_number);
                if (!scene) continue;
                if (Array.isArray(asset.search_terms) && asset.search_terms.length) scene.search_terms = asset.search_terms;
                if (asset.url) {
                    scene.visual_url = asset.url;
                    scene.asset_type = asset.type;
                    scene.media_source = source;
                }
                // ROUND 40: keep the provider identity ('Bing', 'Google Images', ...)
                // on the scene so project.json records where each visual came from.
                if (asset.provider) scene.provider = asset.provider;
                if (asset.fallback_url) scene.fallback_url = asset.fallback_url;
                if (Array.isArray(asset.alternate_urls) && asset.alternate_urls.length) scene.alternate_urls = asset.alternate_urls;
            }
        };

        // Requests per source, two at a time
        const fetchAll = async (groups, countProgress) => {
            const jobs = [];
            for (const [source, list] of groups) {
                for (let i = 0; i < list.length; i += batchSize(source)) jobs.push({ source, batch: list.slice(i, i + batchSize(source)) });
            }
            let done = 0;
            let next = 0;
            const worker = async () => {
                while (next < jobs.length) {
                    const { source, batch } = jobs[next++];
                    const isStock = source === 'stock_images' || source === 'stock_videos';
                    let warning = null;
                    try {
                        if (source === 'web') {
                            // ROUND 26: honour the saved Bing / Google Images switches here too.
                            const Keyless = require('./keylessMediaEngine');
                            const webRes = await Keyless.fetchSceneAssets({
                                videoId, scenes: batch, source: 'web',
                                topic: payload.channel_name || payload.topic || '', aspectRatio: payload.aspect_ratio || '16:9',
                                prefs: Keyless.getProviderPrefs(),
                                // ROUND 40: restrict web search to the run's providers and
                                // never silently substitute keyless stock when requested.
                                providers: Array.isArray(payload.web_image_providers)
                                    ? payload.web_image_providers : undefined,
                                noStockFallback: payload.noStockFallback === true
                            });
                            const webAssets = Array.isArray(webRes) ? webRes : ((webRes && webRes.assets) || []);
                            if (!webAssets.length || webAssets.every(a => !a.url)) throw new Error('No web image provider returned a usable image');
                            apply(webAssets, source);
                        } else if (isStock) {
                            let Stock;
                            try { Stock = require('./stockMediaEngine'); }
                            catch (e) { throw new Error(`Stock media engine unavailable: ${e.message}`); }
                            if (!Stock || typeof Stock.fetchSceneAssets !== 'function') throw new Error('Stock media engine unavailable');
                            // The engine reads scene.type to choose photo vs video footage
                            const engineScenes = source === 'stock_videos' ? batch.map(s => ({ ...s, type: 'video' })) : batch;
                            const res = await Stock.fetchSceneAssets({ videoId, scenes: engineScenes, source: 'auto', ...base });
                            const assets = Array.isArray(res) ? res : ((res && res.assets) || []);
                            apply(assets, source);
                        } else {
                            apply(await apiClient.fetchSceneAssets(videoId, batch, { ...base, source }), source);
                        }
                    } catch (err) {
                        const detail = `${source} search failed for scenes ${batch[0].scene_number}-${batch[batch.length - 1].scene_number}: ${err.message}`;
                        console.warn(`[LocalPipeline] ${detail}${isStock ? ' (check the keyless stock providers in Create Video)' : ''}`);
                        if (isStock) warning = `Stock search failed: ${err.message}`;
                    }
                    done += batch.length;
                    if (countProgress) onBatchDone(done, scenes.length, warning);
                }
            };
            await Promise.all(Array.from({ length: Math.min(CONCURRENCY, jobs.length) }, worker));
        };
        const groupBy = (list, pick) => {
            const groups = new Map();
            list.forEach((scene, i) => {
                const source = pick(scene, i);
                if (!groups.has(source)) groups.set(source, []);
                groups.get(source).push(scene);
            });
            return groups;
        };

        // Each scene's own source: the one chosen for it (AI planner), else scenes take turns
        const order = new Map(scenes.map((s, i) => [s.scene_number, i]));
        await fetchAll(groupBy(scenes, (s, i) => (sources.includes(s.visual_source) ? s.visual_source : sources[i % sources.length])), true);

        // Scenes left without a visual: the other picked sources, then their own source once more
        const motionRetry = !!(payload && payload.ai_motion_enabled === true);
        for (let round = 1; round <= sources.length; round++) {
            const empty = scenes.filter(s => !hasVisual(s));
            if (!empty.length) break;
            if (round === sources.length) await new Promise(r => setTimeout(r, 3000));
            console.warn(`[LocalPipeline] No visual yet for ${empty.length} scene(s); searching again (round ${round})`);
            // Retry-only, opt-in: nudge the first query with the registry hint, restore the
            // original search_terms as soon as this attempt finishes. Primary terms are untouched.
            const restore = [];
            if (motionRetry) {
                for (const scene of empty) {
                    if (!MotionProfiles.normalize(scene.motion).length) continue;
                    const hint = MotionProfiles.searchHint(scene.motion);
                    if (!hint || !Array.isArray(scene.search_terms) || !scene.search_terms.length) continue;
                    const first = String(scene.search_terms[0] || '').trim();
                    if (!first || first.indexOf(hint) >= 0) continue;
                    restore.push({ scene, terms: scene.search_terms.slice() });
                    scene.search_terms = [`${first} ${hint}`].concat(scene.search_terms.slice(1));
                }
            }
            try {
                await fetchAll(groupBy(empty, (s) => sources[(order.get(s.scene_number) + round) % sources.length]), false);
            } finally {
                for (const item of restore) item.scene.search_terms = item.terms;
            }
        }
    }

    /**
     * ROUND 40: one final 1280x720 thumbnail saved in the job output directory.
     * Google Flow is used only when an account is actually active; a failed or
     * unavailable Flow call is never reported as a Flow result. In every other
     * case a real frame is extracted from the rendered MP4 and a warning is set.
     */
    static async produceFinalThumbnail(payload, workDir, finalVideoPath, projectId) {
        const outputDir = path.dirname(finalVideoPath);
        const dest = path.join(outputDir, `${projectId}_thumbnail.jpg`);
        const result = { path: null, source: null, warning: null };
        const youtube = (payload && payload.youtube) || {};
        const title = String(payload.title || payload.topic || youtube.title || 'Video').slice(0, 120);
        // ROUND 43: prefer the competitor-template prompt produced by the
        // workflow; fall back to the original generic prompt only when absent.
        const prompt = String(payload.thumbnail_prompt || youtube.thumbnail_prompt ||
            `Editorial 16:9 thumbnail illustration for a video about ${title}, dramatic cinematic lighting, clear focal subject, high contrast, no letters or words`
        ).slice(0, 1800);
        const reference = String(payload.thumbnail_reference || youtube.thumbnail_reference || '');
        const referenceOpts = reference && fs.existsSync(reference) ? {
            label: 'Visual reference',
            prompt: 'Match the uploaded competitor thumbnail system.',
            imagePath: reference,
            instruction: 'Use the uploaded reference image for palette, composition, typography and archival-collage treatment; do not copy its people or its text.'
        } : null;

        if (hasActiveFlowAccount()) {
            try {
                const FlowImageEngine = require('./flowImageEngine');
                const outBase = path.join(workDir, `flow_thumb_${projectId}`);
                const generated = await FlowImageEngine.generate(
                    [{ key: 'autopilot_thumbnail', prompt, outPath: outBase }],
                    { aspectRatio: '16:9', style: '', character: referenceOpts, onProgress: () => {} }
                );
                const entry = generated && generated.autopilot_thumbnail;
                if (entry && entry.path && fs.existsSync(entry.path)) {
                    await FfmpegRenderer.runFfmpeg(
                        ['-y', '-v', 'error', '-i', entry.path, '-frames:v', '1', '-vf', 'scale=1280:720', '-q:v', '2', dest],
                        { maxMs: 30000 }
                    );
                    if (fs.existsSync(dest)) {
                        result.path = dest;
                        result.source = 'flow';
                        return result;
                    }
                }
                result.warning = 'Google Flow did not return a thumbnail image; used a frame from the rendered video instead.';
            } catch (err) {
                result.warning = `Google Flow thumbnail generation failed (${err.message}); used a frame from the rendered video instead.`;
            }
        }

        // No active Flow account, or Flow did not deliver: extract a real MP4 frame.
        try {
            await FfmpegRenderer.runFfmpeg(
                ['-y', '-v', 'error', '-ss', '2', '-i', finalVideoPath, '-frames:v', '1', '-vf', 'scale=1280:720', '-q:v', '2', dest],
                { maxMs: 30000 }
            );
            if (fs.existsSync(dest)) {
                result.path = dest;
                result.source = 'rendered-frame';
                if (!result.warning) result.warning = 'No active Google Flow account; thumbnail extracted from the rendered video instead.';
            } else if (!result.warning) {
                result.warning = 'Thumbnail could not be extracted from the rendered video.';
            }
        } catch (err) {
            if (!result.warning) result.warning = `Thumbnail extraction failed: ${err.message}`;
        }
        return result;
    }

    /**
     * Stage 2: render the (edited) storyboard to MP4
     */
    static async renderStoryboard(payload, onProgress = () => {}) {
        const projectId = payload.project_id || payload.projectId || `vp_${Date.now()}`;
        const workDir = payload.workDir || path.join(config.paths.temp, projectId);
        const outputDir = config.paths.output;
        fs.mkdirSync(workDir, { recursive: true });
        fs.mkdirSync(outputDir, { recursive: true });

        const finalVideoPath = path.join(outputDir, `${projectId}.mp4`);
        const scenes = payload.scenes || [];
        if (scenes.length === 0) throw new Error('No scenes provided for video rendering');

        // Background music from the project: downloaded once into the project folder
        let bgMusicPath = payload.bg_music_path || null;
        const bgMusic = payload.bgMusic || (payload.bg_music_url ? { url: payload.bg_music_url, volume: payload.bg_music_volume } : null);
        if (!bgMusicPath && bgMusic && bgMusic.url) {
            const dest = path.join(workDir, 'bg_music' + (path.extname(new URL(bgMusic.url).pathname) || '.mp3'));
            try {
                if (!fs.existsSync(dest) || fs.statSync(dest).size < 10000) {
                    onProgress({ percent: 2, step: 'music', message: 'Downloading background music...', projectId });
                    await AssetManager.downloadFile(bgMusic.url, dest, 60000);
                }
                bgMusicPath = dest;
            } catch (err) {
                console.warn(`[LocalPipeline] Background music skipped: ${err.message}`);
            }
        }

        // Quality: this job's settings, else the saved project's; old jobs without the field use defaults
        let savedProject = null;
        try { savedProject = JSON.parse(fs.readFileSync(path.join(workDir, 'project.json'), 'utf8')); } catch (e) { /* no project file yet */ }
        // ROUND 66: a ready project is the durable handoff after job.payload is deleted.
        // Either source templates or the retention overlay turns on real visual compilation.
        const templateOverlays = payload.shot_templates_enabled === true
            || payload.retention_templates_enabled === true
            || (savedProject && (
                savedProject.templateOverlaysEnabled === true
                || savedProject.shotTemplatesEnabled === true
                || savedProject.retentionTemplatesEnabled === true
            ));
        const projectSettings = payload.videoSettings || (savedProject && savedProject.videoSettings) || null;
        let videoSettings = null;
        try {
            if (VideoSettings) {
                const settings = projectSettings ? VideoSettings.normalize(projectSettings) : VideoSettings.defaults();
                videoSettings = VideoSettings.withDefaults({ videoSettings: settings }, VideoSettings.defaults()).videoSettings;
            }
        } catch (err) {
            console.warn(`[LocalPipeline] Video settings ignored, using defaults: ${err.message}`);
        }
        if (!videoSettings || typeof videoSettings !== 'object') {
            videoSettings = projectSettings && typeof projectSettings === 'object'
                ? projectSettings : { resolution: '1080p', fps: 30, kbps: 6000 };
        }

        // Captions are rebuilt by the renderer from the real clip timings, with the latest edits & style
        const captionStyle = payload.caption_template || payload.captionTemplate || 'mrbeast';
        const renderResult = await FfmpegRenderer.renderVideo({
            videoSettings,
            scenes,
            workDir,
            // "No captions" picked: nothing is burned in
            subtitleOptions: String(captionStyle).toLowerCase() === 'none' ? null : {
                style: captionStyle,
                preset: payload.caption_preset || payload.captionPreset || null,
                overrides: payload.captionOverrides || payload.caption_overrides || {}
            },
            outputPath: finalVideoPath,
            aspectRatio: payload.aspect_ratio || payload.aspectRatio || '16:9',
            animationEffect: payload.animation_effect || payload.animationEffect || 'random',
            bgMusicPath,
            bgMusicVolume: (bgMusic && Number(bgMusic.volume)) || payload.bg_music_volume || 0.15,
            avatar: LocalPipelineWorker.cleanAvatar(payload.avatar),
            templateOverlays,
            lang: payload.narrationLanguage || null,   // the project's narration language (detected by the renderer if absent)
            onProgress
        });

        if (payload.desktopJobId) {
            const fileSize = fs.existsSync(finalVideoPath) ? fs.statSync(finalVideoPath).size : null;
            apiClient.completeDesktopJob(payload.desktopJobId, renderResult.duration, fileSize).catch(err => {
                console.warn('[LocalPipeline] Could not mark desktop job complete:', err.message);
            });
        }

        // YouTube thumbnail next to the video (<video>_thumbnail.jpg); the frame grab otherwise
        let thumbnailPath = renderResult.thumbnailPath;
        try {
            const yt = payload.youtube && payload.youtube.thumbnailPath;
            const src = yt && fs.existsSync(yt) ? yt : (fs.existsSync(path.join(workDir, 'thumbnail.jpg')) ? path.join(workDir, 'thumbnail.jpg') : null);
            if (src) {
                const dest = finalVideoPath.replace(/\.mp4$/i, '') + '_thumbnail.jpg';
                fs.copyFileSync(src, dest);
                thumbnailPath = dest;
            }
        } catch (e) {
            console.warn('[LocalPipeline] Could not copy the thumbnail next to the video:', e.message);
        }

        // ROUND 40: one final 1280x720 thumbnail - real Flow output when an account
        // is active, otherwise a real frame from the rendered MP4 plus a warning.
        let thumbnailSource = null;
        let thumbnailWarning = null;
        const finalThumb = await LocalPipelineWorker.produceFinalThumbnail(payload, workDir, finalVideoPath, projectId);
        if (finalThumb.path) {
            thumbnailPath = finalThumb.path;
            thumbnailSource = finalThumb.source;
        }
        if (finalThumb.warning) {
            thumbnailWarning = finalThumb.warning;
            console.warn(`[LocalPipeline] ${thumbnailWarning}`);
        }

        // Persist the final thumbnail facts and completed quality report in project.json.
        try {
            const projectPath = path.join(workDir, 'project.json');
            if (fs.existsSync(projectPath)) {
                const saved = JSON.parse(fs.readFileSync(projectPath, 'utf8'));
                saved.thumbnail_path = thumbnailPath || null;
                saved.thumbnail_source = thumbnailSource || null;
                const size = thumbnailPath ? readImageSize(thumbnailPath) : null;
                saved.qualityReport = Object.assign({}, saved.qualityReport || {}, {
                    thumbnail: Quality.checkThumbnail({
                        path: thumbnailPath || '',
                        exists: !!(thumbnailPath && fs.existsSync(thumbnailPath)),
                        width: size ? size.width : undefined,
                        height: size ? size.height : undefined,
                        source: thumbnailSource || ''
                    })
                });
                saved.quality = saved.qualityReport;
                fs.writeFileSync(projectPath, JSON.stringify(saved, null, 2), 'utf8');
            }
        } catch (e) {
            console.warn('[LocalPipeline] Could not update thumbnail in project.json:', e.message);
        }

        onProgress({ percent: 100, step: 'completed', message: 'Video rendered successfully!', projectId });
        return {
            success: true,
            projectId,
            videoPath: finalVideoPath,
            workDir,
            thumbnailPath,
            thumbnailSource,
            youtube: payload.youtube || null,
            duration: renderResult.duration,
            warnings: (renderResult.warnings || []).concat(thumbnailWarning ? [thumbnailWarning] : [])
        };
    }

    static loadCheckpoint(workDir) {
        try {
            return JSON.parse(fs.readFileSync(path.join(workDir, 'checkpoint.json'), 'utf8'));
        } catch (e) {
            return null;
        }
    }

    static saveCheckpoint(workDir, state) {
        try {
            const { liveScenes, ...data } = state;   // liveScenes is the in-memory copy of scenes
            fs.writeFileSync(path.join(workDir, 'checkpoint.json'), JSON.stringify(data, null, 2), 'utf8');
        } catch (e) {
            console.warn('[LocalPipeline] Could not save checkpoint:', e.message);
        }
    }

    /**
     * Dashboard "Visual Asset Source" -> server media source
     */
    /** The whole narration; callers that need a bounded request pass an explicit limit. */
    static fullScript(scenes, maxChars = Infinity) {
        const text = (Array.isArray(scenes) ? scenes : []).map(s => s.narration || s.text || '').join(' ').replace(/\s+/g, ' ').trim();
        return Number.isFinite(maxChars) && text.length > maxChars ? text.slice(0, maxChars) : text;
    }

    // ---------------------------------------------------------------------
    // ROUND 53 — long-script memory (story bible + rolling digest)
    // ---------------------------------------------------------------------

    /** The one-line subject the whole video is about, resolved once. */
    static resolveTopic(scenes, payload) {
        const given = payload && typeof payload.topic === 'string' ? payload.topic.trim() : '';
        if (given && given !== 'm...' && given.length > 2) return given.slice(0, 120);
        const first = String((scenes && scenes[0] && (scenes[0].narration || scenes[0].text)) || '')
            .slice(0, 140).split(FIRST_SENTENCE_RE)[0].trim();
        return first || 'Cinematic Documentary';
    }

    /**
     * Head + middle + tail of a script, so the bible call itself still fits in
     * one window when the script is an hour long.
     */
    static scriptExcerpt(script, maxChars = BIBLE_EXCERPT_CHARS) {
        const text = String(script || '').replace(/\s+/g, ' ').trim();
        if (text.length <= maxChars) return text;
        const headLen = Math.round(maxChars * 0.40);
        const midLen = Math.round(maxChars * 0.25);
        const tailLen = maxChars - headLen - midLen;
        const midStart = Math.max(0, Math.floor((text.length - midLen) / 2));
        return [
            text.slice(0, headLen),
            text.slice(midStart, midStart + midLen),
            text.slice(text.length - tailLen)
        ].join(' […] ').trim();
    }

    static storyBiblePath(workDir) { return path.join(workDir, 'story-bible.json'); }

    static loadStoryBible(workDir, signature) {
        try {
            if (!signature) return null;
            const p = LocalPipelineWorker.storyBiblePath(workDir);
            if (!fs.existsSync(p)) return null;
            const saved = JSON.parse(fs.readFileSync(p, 'utf8'));
            const b = saved && saved.bible;
            if (!saved || saved.sig !== signature || !b || typeof b.subject !== 'string' || !b.subject.trim() || b.fallback) return null;
            // Reject corrupt/legacy cache shapes instead of stringifying objects.
            if ((b.characters !== undefined && !Array.isArray(b.characters)) ||
                (b.locations !== undefined && !Array.isArray(b.locations)) ||
                (b.beats !== undefined && !Array.isArray(b.beats))) return null;
            return b;
        } catch (_) { return null; }
    }

    static saveStoryBible(workDir, bible, signature) {
        try {
            if (!signature || !bible || bible.fallback) return bible;
            fs.writeFileSync(LocalPipelineWorker.storyBiblePath(workDir), JSON.stringify({ sig: signature, bible }, null, 2));
        } catch (_) {}
        return bible;
    }

    /** Deterministic bible used when the AI cannot be reached — never blocks a job. */
    static fallbackBible(scenes, payload, topic) {
        const lines = [];
        const list = Array.isArray(scenes) ? scenes : [];
        const step = Math.max(1, Math.ceil(list.length / 8));
        for (let i = 0; i < list.length; i += step) {
            const t = String(list[i].narration || list[i].text || '').replace(/\s+/g, ' ').trim();
            if (t) lines.push(t.slice(0, 90));
        }
        return {
            title: topic,
            subject: topic,
            setting: '',
            characters: [],
            locations: [],
            palette: '',
            tone: '',
            beats: lines.slice(0, 10),
            fallback: true
        };
    }

    /**
     * One AI call per job. Returns a compact, reusable description of the whole
     * video so chunk 20 writes prompts for the same world as chunk 1.
     */
    static async buildStoryBible({ script, scenes, payload, model, workDir }) {
        const topic = LocalPipelineWorker.resolveTopic(scenes, payload);
        const fallback = LocalPipelineWorker.fallbackBible(scenes, payload, topic);
        const source = String(script || '').trim() || LocalPipelineWorker.fullScript(scenes || []);
        if (!source) return fallback;
        const signature = fingerprintText(source.replace(/\s+/g, ' ').trim());
        const cached = workDir ? LocalPipelineWorker.loadStoryBible(workDir, signature) : null;
        if (cached) {
            console.log('[LocalPipeline] Story bible reused from checkpoint');
            return cached;
        }

        const excerpt = LocalPipelineWorker.scriptExcerpt(source);
        try {
            const AntigravityManager = require('./antigravityManager');
            const res = await AntigravityManager.chatCompletion({
                model,
                temperature: 0.2,
                max_tokens: 900,
                messages: [{
                    role: 'user',
                    content: `You are the story editor for a long-form documentary. Write a compact STORY BIBLE that another writer will reuse for EVERY chunk of this video, so the whole video stays visually consistent.

Reply with ONLY this JSON object, no commentary:
{
  "title": "short video title",
  "subject": "the single core subject, 2 to 6 words",
  "setting": "where and when this happens",
  "characters": [{ "name": "name or role", "look": "fixed visual description: age, build, clothing, distinguishing features" }],
  "locations": ["named place plus one visual cue"],
  "palette": "colour and light palette to keep across the video",
  "tone": "emotional register",
  "beats": ["one line per story beat, in order"]
}

Rules:
- characters: only people who actually appear. "look" must be reusable verbatim inside an image prompt.
- beats: 6 to 12 items covering the beginning, middle and end, in order.
- If the script is an excerpt, still describe the whole story it belongs to.

TOPIC: "${topic}"
SCRIPT:
"""${excerpt}"""`
                }]
            });
            const raw = String(res && res.content || '').trim();
            const jsonMatch = raw.match(/\{[\s\S]*\}/);
            if (!jsonMatch) throw new Error('no JSON in the story bible answer');
            const parsed = JSON.parse(jsonMatch[0]);
            const bible = {
                title: String(parsed.title || topic).slice(0, 140),
                subject: String(parsed.subject || topic).slice(0, 140),
                setting: String(parsed.setting || '').slice(0, 300),
                characters: Array.isArray(parsed.characters)
                    ? parsed.characters.slice(0, 8).map(c => ({
                        name: String((c && c.name) || '').slice(0, 60),
                        look: String((c && (c.look || c.description)) || '').slice(0, 220)
                    })).filter(c => c.name || c.look)
                    : [],
                locations: Array.isArray(parsed.locations)
                    ? parsed.locations.slice(0, 10).map(l => String(
                        l && typeof l === 'object' ? (l.name || l.cue || l.location || '') : (l || '')
                    ).slice(0, 120)).filter(Boolean)
                    : [],
                palette: String(parsed.palette || '').slice(0, 200),
                tone: String(parsed.tone || '').slice(0, 120),
                beats: Array.isArray(parsed.beats)
                    ? parsed.beats.slice(0, 12).map(b => String(
                        b && typeof b === 'object' ? (b.text || b.beat || b.name || '') : (b || '')
                    ).slice(0, 140)).filter(Boolean)
                    : []
            };
            console.log(`[LocalPipeline] Story bible built (${bible.characters.length} character(s), ${bible.beats.length} beat(s))`);
            return workDir ? LocalPipelineWorker.saveStoryBible(workDir, bible, signature) : bible;
        } catch (err) {
            if (isPipelineControlError(err)) throw err;
            // A transient failure must not poison every later batch/resume with
            // a permanent fallback bible. The next attempt may succeed.
            console.warn(`[LocalPipeline] Story bible unavailable (${err && err.message}); using the narration digest only`);
            return fallback;
        }
    }

    /** Renders the bible as the shared prompt prefix every chunk receives. */
    static formatBible(bible) {
        if (!bible || !bible.subject) return '';
        const lines = [];
        lines.push(`SUBJECT: ${bible.subject}`);
        if (bible.title) lines.push(`TITLE: ${bible.title}`);
        if (bible.setting) lines.push(`SETTING: ${bible.setting}`);
        if (bible.palette) lines.push(`PALETTE / LIGHT: ${bible.palette}`);
        if (bible.tone) lines.push(`TONE: ${bible.tone}`);
        const chars = (bible.characters || []).filter(c => c && (c.name || c.look)).slice(0, 8);
        if (chars.length) {
            lines.push('CHARACTERS (reuse these exact visual descriptions whenever one appears):');
            chars.forEach(c => lines.push(`  - ${c.name || 'unnamed'}: ${c.look || ''}`.trim()));
        }
        const locs = (bible.locations || []).filter(Boolean).slice(0, 10);
        if (locs.length) lines.push(`LOCATIONS: ${locs.join('; ')}`);
        const beats = (bible.beats || []).filter(Boolean).slice(0, 12);
        if (beats.length) lines.push(`STORY ARC: ${beats.map((b, i) => `${i + 1}) ${b}`).join(' ')}`);
        return lines.join('\n').slice(0, BIBLE_MAX_CHARS);
    }

    /**
     * Extractive "story so far": evenly sampled first sentences from everything
     * before `endExclusive`, plus the immediately preceding line verbatim so the
     * seam between chunks is continuous. No AI call.
     */
    static storyDigest(scenes, endExclusive, maxChars = DIGEST_MAX_CHARS) {
        const list = Array.isArray(scenes) ? scenes : [];
        const end = Math.max(0, Math.min(list.length, endExclusive));
        if (!end) return '';
        const seam = String(list[end - 1].narration || list[end - 1].text || '').replace(/\s+/g, ' ').trim();
        const seamLine = seam ? `(the line immediately before this section, verbatim) "${seam.slice(0, 200)}"` : '';
        const lines = list.slice(0, end).map(s => String((s && (s.narration || s.text)) || ''));
        return LocalPipelineWorker.boundedDigest(lines, seamLine, maxChars);
    }

    /** Build a digest without ever letting the reserved continuity seam be sliced off. */
    static boundedDigest(items, seamLine, maxChars) {
        const limit = Math.max(0, Number(maxChars) || 0);
        const seam = String(seamLine || '').slice(0, Math.max(0, limit - 2));
        const budget = Math.max(0, limit - seam.length - (seam ? 1 : 0));
        const room = Math.max(1, Math.floor(budget / 80));
        const step = Math.max(1, Math.ceil(items.length / room));
        const parts = [];
        let used = 0;
        for (let i = 0; i < items.length; i += step) {
            const raw = String(items[i] || '').replace(/\s+/g, ' ').trim();
            if (!raw) continue;
            const first = raw.split(FIRST_SENTENCE_RE)[0] || raw;
            const line = `- ${first.slice(0, 100)}`;
            if (used + (parts.length ? 1 : 0) + line.length > budget) break;
            parts.push(line);
            used += (parts.length > 1 ? 1 : 0) + line.length;
        }
        return [parts.join('\n'), seam].filter(Boolean).join('\n').slice(0, limit);
    }

    /** Looking forward: the NEXT line is the seam, never the final line of the video. */
    static scenesAheadDigest(scenes, startInclusive, maxChars = 700) {
        const list = Array.isArray(scenes) ? scenes : [];
        if (startInclusive >= list.length) return '';
        const slice = list.slice(startInclusive);
        const next = String(slice[0] && (slice[0].narration || slice[0].text) || '').replace(/\s+/g, ' ').trim();
        const seamLine = next ? `(the next line of the video, verbatim) "${next.slice(0, 200)}"` : '';
        const rest = slice.slice(1).map(s => String((s && (s.narration || s.text)) || ''));
        return LocalPipelineWorker.boundedDigest(rest, seamLine, maxChars);
    }

    /** Planner-side digest: the script chunks that come before this one. */
    static chunksDigest(chunks, endExclusive, maxChars = DIGEST_MAX_CHARS) {
        const list = Array.isArray(chunks) ? chunks : [];
        const end = Math.max(0, Math.min(list.length, endExclusive));
        if (!end) return '';
        const seam = String(list[end - 1] || '').replace(/\s+/g, ' ').trim();
        const seamLine = seam ? `(the text immediately before this section, verbatim) "${seam.slice(-220)}"` : '';
        return LocalPipelineWorker.boundedDigest(list.slice(0, end), seamLine, maxChars);
    }

    /**
     * Batch scenes by real narration length instead of a fixed count, so a chunk
     * of short sentences does not waste a call and a chunk of dense prose cannot
     * truncate at max_tokens.
     */
    static promptSceneText(scene, maxChars = 1000) {
        const text = String((scene && (scene.narration || scene.text)) || '').replace(/\s+/g, ' ').trim();
        if (text.length <= maxChars) return text;
        const head = Math.ceil(maxChars * 0.7);
        const tail = Math.max(0, maxChars - head - 5);
        return text.slice(0, head) + ' […] ' + text.slice(text.length - tail);
    }

    static sizePromptBatches(scenes, charBudget = PROMPT_CHARS_PER_CALL, payload = null) {
        const list = Array.isArray(scenes) ? scenes : [];
        const batches = [];
        let cur = [];
        let chars = 0;
        const cost = (s) => LocalPipelineWorker.promptSceneText(s).length + 60 +
            String((s && s.shot_direction) || '').length +
            (payload ? String(LocalPipelineWorker.motionCue(s, payload) || '').length : 0);
        for (const s of list) {
            const len = cost(s);
            if (cur.length && (cur.length >= MAX_SCENES_PER_BATCH || chars + len > charBudget)) {
                batches.push(cur);
                cur = [];
                chars = 0;
            }
            cur.push(s);
            chars += len;
        }
        if (cur.length) batches.push(cur);
        // Fold a tiny tail only when BOTH scene count and real text budget allow it.
        if (batches.length > 1) {
            const last = batches[batches.length - 1];
            const prev = batches[batches.length - 2];
            const mergedChars = prev.concat(last).reduce((n, s) => n + cost(s), 0);
            if (last.length < MIN_SCENES_PER_BATCH && prev.length + last.length <= MAX_SCENES_PER_BATCH && mergedChars <= charBudget) {
                batches.splice(batches.length - 2, 2, prev.concat(last));
            }
        }
        return batches;
    }

    /** The AI image preset chosen on the create page (its name helps the AI write fitting prompts) */
    static imageStyle(payload) {
        return payload.image_preset_name ? { name: String(payload.image_preset_name).slice(0, 60) } : null;
    }

    static cleanPromptText(raw, styleName = '') {
        let p = String(raw || '').replace(/\r?\n/g, ' ').trim();
        p = p.replace(/^[^,.:;]+?\bstyle\b\s*[,.:;]?\s*/gi, '');
        p = p.replace(/^[^,.:;]+?\baesthetic\b\s*[,.:;]?\s*/gi, '');
        p = p.replace(/^(?:Ink Explainer|1Pencil Sketch|Pencil Sketch|Cinematic Photo|Documentary|Marker Sketch|Oil Painting|Watercolor|sticky)\b(?:\s+style)?\s*[,.:;]?\s*/gi, '');
        if (styleName && styleName.length > 2) {
            const esc = styleName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            p = p.replace(new RegExp(`^${esc}(?:\\s+style)?\\s*[,.:;]?\\s*`, 'gi'), '');
            p = p.replace(new RegExp(`(?:,\\s*)?${esc}(?:\\s+style)?\\b`, 'gi'), '');
        }
        p = p.replace(/(?:,\s*)?(?:Visual\s+)?style(?:\s+instruction)?\s*:\s*[^,.]+/gi, '');
        p = p.replace(/^[,.\s]+/, '').replace(/[,.\s]+$/, '').trim();
        return p;
    }

    /**
     * Niche Copier videos: the niche's look leads every picture prompt, photo/cinematic wording is
     * removed and the niche's "avoid" cues are added, so the pictures match the copied style.
     */
    static nicheLockPrompt(prompt, payload = {}, style = '') {
        if (!payload.niche_style_lock || !style) return prompt;
        const base = String(prompt || '')
            .replace(/\b(ultra[- ]detailed\s*8k|8k|4k|photorealistic( masterpiece)?|photo[- ]?realistic|hyper[- ]?realistic|cinematic( lighting| still| shot)?|\d{2}mm( anamorphic| lens)?|anamorphic|volumetric lighting|atmospheric haze|bokeh|dslr|realistic photo(graph)?|photograph(ic)?)\b/gi, '')
            .replace(/\s*,(\s*,)+/g, ',').replace(/\(\s*\)/g, '').replace(/\s{2,}/g, ' ').replace(/^[\s,.]+|[\s,]+$/g, '').trim();
        const look = String(style).trim().replace(/[.\s]+$/, '');
        const avoid = String(payload.niche_negative || '').trim().replace(/[.\s]+$/, '');
        return `${look}. ${base}${avoid ? `. Avoid: ${avoid}.` : ''}`;
    }

    /**
     * ROUND 26 — Character lock. When on, every AI image prompt carries the same
     * character description and (when supplied) an instruction to keep the
     * imported reference portrait's identity. The portrait file itself is
     * attached by FlowImageEngine through the Gemini upload control.
     */
    static characterLockPrompt(prompt, payload = {}) {
        if (!payload.character_lock) return prompt;
        const parts = [];
        const text = String(payload.character_prompt || '').trim();
        if (text) parts.push('same character: ' + text.replace(/[.\s]+$/, ''));
        if (payload.character_image_path) parts.push('keep the exact face, hair and clothing of the uploaded reference portrait');
        if (!parts.length) return prompt;
        return 'Character lock — ' + parts.join('; ') + '. ' + String(prompt || '');
    }

    /**
     * AI pictures from Google Flow: image prompts for scenes that lack one, then one picture per scene with the
     * preset's style added to every prompt. Returns the scenes that got no picture (they fall back to web/stock).
     */
    static async makeAiImages(videoId, scenes, payload, workDir, onProgress = () => {}, extra = {}) {
        // `scenes` is the AI subset; continuity must still describe the WHOLE
        // video when other scenes use stock media. Fall back for direct callers.
        const contextScenes = Array.isArray(extra.allScenes) && extra.allScenes.length ? extra.allScenes : scenes;
        const { presetName, style } = LocalPipelineWorker.styleDetails(payload);
        const shotDirection = LocalPipelineWorker.shotDirection(payload);
        const motionRuleSentence = payload && payload.ai_motion_enabled === true
            ? `\nMOTION COMPOSITION: respect each scene's "Motion:" line for headroom, framing and subject placement; it is composition only - never add style tags or change the visual style.`
            : '';
        // ROUND 53: resume. A 90-minute job can stop at batch 12 of 30; prompts
        // already written are kept so the account is not spent twice.
        // The checkpoint is fingerprinted against THIS scene list: a different
        // script in a reused job folder must never inherit another video's
        // prompts, or the fail-closed guarantee is silently bypassed.
        const partialPath = path.join(workDir, 'image-prompts.partial.json');
        // Prompts hard-code the frame, preset and shot direction. A retry at a
        // different aspect/style must not reuse the old composition.
        const promptContextSig = fingerprintText(JSON.stringify({
            aspect: payload.aspect_ratio || '16:9',
            preset: presetName || '',
            shot: shotDirection || '',
            style: style || ''
        }));
        const promptsSignature = `v3:${sceneListSignature(scenes)}:${promptContextSig}`;
        try {
            if (fs.existsSync(partialPath)) {
                const saved = JSON.parse(fs.readFileSync(partialPath, 'utf8')) || {};
                if (saved && saved.sig === promptsSignature && saved.prompts && typeof saved.prompts === 'object') {
                    let restored = 0;
                    for (const s of scenes) {
                        if (hasGeneratedPrompt(s)) continue;
                        const p = saved.prompts[String(s.scene_number)];
                        if (typeof p === 'string' && p.trim()) { s.image_prompt = p.trim(); restored++; }
                    }
                    if (restored) console.log(`[LocalPipeline] Resumed ${restored} AI image prompt(s) from the checkpoint`);
                } else {
                    console.warn('[LocalPipeline] Ignoring an image-prompt checkpoint from a different script');
                }
            }
        } catch (_) {}
        const savePartialPrompts = () => {
            try {
                const prompts = {};
                for (const s of scenes) {
                    if (hasGeneratedPrompt(s)) prompts[String(s.scene_number)] = String(s.image_prompt).trim();
                }
                fs.writeFileSync(partialPath, JSON.stringify({ sig: promptsSignature, prompts }));
            } catch (_) {}
        };

        const missing = scenes.filter(s => !hasGeneratedPrompt(s));
        if (missing.length) onProgress(0, missing.length, 'Writing AI image prompts...', 'prompts');

        // 1. Try local Antigravity Agent for image prompts first (with full scene list context)
        let agPromptError = null;   // ROUND 52: account-level failure while writing prompts
        try {
            const AntigravityManager = require('./antigravityManager');
            const st = await AntigravityManager.checkProxyStatus();
            if (st.online && st.settings && st.settings.enabled !== false && st.accountsCount > 0 && missing.length) {
                const promptModel = st.settings.imagePromptModel || 'claude-sonnet-4-6';
                onProgress(0, missing.length, `Writing AI image prompts [Antigravity: ${promptModel}]...`, 'prompts');
                console.log(`[LocalPipeline] Writing image prompts via local Antigravity Agent (${promptModel})`);
                const resolvedTopic = LocalPipelineWorker.resolveTopic(contextScenes, payload);
                // ROUND 53: one story-bible call, cached in the job folder, shared by
                // every batch — the context-cache step. Without it, batch 20 of an
                // hour-long video knows nothing about the video beyond its opening.
                const bible = await LocalPipelineWorker.buildStoryBible({
                    script: LocalPipelineWorker.fullScript(contextScenes),
                    scenes: contextScenes, payload, model: promptModel, workDir
                });
                const bibleText = LocalPipelineWorker.formatBible(bible);
                const sceneIndex = new Map();
                contextScenes.forEach((s, i) => sceneIndex.set(s, i));
                const arLabel = (payload.aspect_ratio === '9:16') ? 'vertical 9:16 frame' : (payload.aspect_ratio === '1:1') ? 'square 1:1 frame' : 'widescreen 16:9 frame';
                const buildScenesList = (batch) => batch.map(s => {
                    const cue = LocalPipelineWorker.motionCue(s, payload);
                    return `Scene ${s.scene_number}: "${LocalPipelineWorker.promptSceneText(s)}"${s.shot_direction ? `\n  Automatic templates: ${s.shot_direction}` : ''}${cue ? `\n  ${cue}` : ''}`;
                }).join('\n');
                
                const buildPrompt = (scenesList, ctx = {}) => `You are a master cinematic photographer and prompt engineer for Google Flow (Nano Banana / Imagen 3).

=== STORY BIBLE — THE WHOLE VIDEO (never contradict it) ===
${bibleText || `SUBJECT: ${resolvedTopic}`}

=== WHAT ALREADY HAPPENED EARLIER IN THIS VIDEO ===
${ctx.before || '(this is the opening of the video)'}

=== WHAT COMES AFTER THIS SECTION ===
${ctx.after || '(this is the final section of the video)'}

=== WHERE THIS SECTION SITS ===
${ctx.position || 'This section is part of a longer video.'}
TARGET FORMAT: ${arLabel}
VISUAL STYLE: Global style consistency is applied via Gemini Style Lock. Focus purely on describing concrete scene content.
${shotDirection ? `SHOT / TEMPLATE DIRECTION: each scene below carries its own automatic template picks; reflect that composition, motion and look in that scene's prompt. Global context: ${shotDirection}.` : ''}${motionRuleSentence}

🚨 LONG-VIDEO CONTINUITY RULES (NON-NEGOTIABLE):
1. The scenes below are only ONE SECTION of a much longer video. Prompt ONLY the scenes listed. Never summarise or invent scenes outside this section.
2. Reuse the story bible's character descriptions and locations EXACTLY when they appear — the same person must look the same in every part of the video.
3. Do NOT repeat a framing already described in "what already happened": vary camera distance, angle and light from scene to scene and from the previous section.
4. Stay consistent with the STORY ARC position — the opening establishes, the middle complicates, the ending pays off.

🚨 MANDATORY SUBJECT INTEGRITY & DIEGETIC RULES (NON-NEGOTIABLE):
1. IN-UNIVERSE DIEGETIC SCENES ONLY — ZERO VIEWER/CONSUMER META-PERSPECTIVE:
   - NEVER illustrate a gamer, consumer, or viewer at home! 
   - ❌ STRICTLY BANNED: "A young adult sitting in a dark living room bathed in neon light from a TV", "someone playing a game with controller", "person at a computer desk".
   - ALWAYS illustrate the ACTUAL DIEGETIC WORLD of "${resolvedTopic}":
     * If the video is about a game (e.g. Grand Theft Auto VI): Depict the in-game fictional world — Vice City tropical palm boulevards at sunset, luxury muscle cars, ocean drive neon strip, bank heist getaways, Lucia or Jason, police pursuits.
     * If about space: Depict lunar landscape, Apollo spacesuits, lunar rover, starry cosmos, Earthrise.
     * If about cars: Depict the actual vehicle speeding on coastal highways, race tracks, or design studios.
${payload.niche_style_lock && style ? `2. Every scene prompt describes the concrete subject, composition and action, drawn in THIS exact look: ${style}. Do not make it photographic, cinematic or photorealistic unless that look says so.
3. Append "${arLabel}, no text, no logos".` : `2. Every scene prompt must be a standalone photographic masterpiece specifying: camera angle, focal length (e.g. 35mm anamorphic / 50mm cinematic), volumetric lighting (e.g. golden hour rim light, neon reflection), atmospheric haze, color palette, and the exact diegetic subject action.
3. Append "${arLabel}, ultra-detailed 8k, photorealistic masterpiece, no text, no logos".`}

Scenes to prompt:
${scenesList}

CRITICAL: Return ONLY a valid JSON array of objects without markdown or commentary:
[
  { "scene_number": 1, "prompt": "hyper-detailed prompt describing the in-universe visual scene..." }
]`;

                // ROUND 52/53: a long script yields hundreds of scenes. Sending them
                // all in one call truncates at max_tokens, so batches are sized by
                // real narration length (not a fixed count) and merged by scene_number.
                // Every batch also receives the story bible plus a digest of the video
                // before and after it, so no batch is ever context-blind.
                const batchContext = (batch) => {
                    const first = sceneIndex.has(batch[0]) ? sceneIndex.get(batch[0]) : 0;
                    const last = sceneIndex.has(batch[batch.length - 1])
                        ? sceneIndex.get(batch[batch.length - 1])
                        : first + batch.length - 1;
                    const frac = contextScenes.length ? first / contextScenes.length : 0;
                    const where = frac < 0.34 ? 'the opening third' : (frac < 0.67 ? 'the middle third' : 'the final third');
                    return {
                        before: LocalPipelineWorker.storyDigest(contextScenes, first),
                        after: LocalPipelineWorker.scenesAheadDigest(contextScenes, last + 1),
                        position: `Scenes ${first + 1} to ${last + 1} of ${contextScenes.length} — this is ${where} of the video.`
                    };
                };
                const runPromptBatches = async (batches, progressTotal = missing.length, progressBase = 0) => {
                    let nextBatch = 0;
                    let finished = progressBase;
                    const workers = Math.max(1, Math.min(PLAN_CONCURRENCY || 2, batches.length));
                    await Promise.all(Array.from({ length: workers }, async () => {
                        while (nextBatch < batches.length && !agPromptError) {
                            const batch = batches[nextBatch++];
                            const prompt = buildPrompt(buildScenesList(batch), batchContext(batch));
                            for (let attempt = 1; attempt <= 2 && !agPromptError; attempt++) {
                                try {
                                    const res = await AntigravityManager.chatCompletion({
                                        messages: [{ role: 'user', content: prompt }],
                                        model: promptModel,
                                        max_tokens: 6000
                                    });
                                    const raw = String(res.content || '').trim();
                                    const jsonMatch = raw.match(/\[\s*\{[\s\S]*\}\s*\]/);
                                    if (!jsonMatch) throw new Error('no JSON prompt list in the answer');
                                    const parsed = JSON.parse(jsonMatch[0]);
                                    if (!Array.isArray(parsed) || !parsed.length) throw new Error('empty prompt list');
                                    const byNumber = new Map(batch.map(s => [String(s.scene_number), s]));
                                    for (const p of parsed) {
                                        if (!p || typeof p !== 'object') continue;
                                        const scene = byNumber.get(String(p.scene_number));
                                        if (scene && typeof p.prompt === 'string' && p.prompt.trim()) {
                                            scene.image_prompt = p.prompt.trim().slice(0, 6000);
                                        }
                                    }
                                    break;
                                } catch (pErr) {
                                    if (isPipelineControlError(pErr)) throw pErr;
                                    if (isAgAccountError(pErr)) { agPromptError = agPromptError || pErr; break; }
                                    if (attempt < 2) { await new Promise(r => setTimeout(r, 800)); continue; }
                                    console.warn(`[LocalPipeline] Image prompt batch failed: ${pErr.message}`);
                                }
                            }
                            finished = Math.min(progressTotal, finished + batch.filter(s => hasGeneratedPrompt(s)).length);
                            savePartialPrompts();
                            onProgress(finished, progressTotal, `Writing AI image prompts: ${finished} of ${progressTotal}`, 'prompts');
                        }
                    }));
                };
                await runPromptBatches(LocalPipelineWorker.sizePromptBatches(missing, PROMPT_CHARS_PER_CALL, payload));

                // A model can answer with a partial list (valid JSON, fewer entries).
                // Repair the gaps once in small batches before declaring the prompts
                // unwritten — one missed scene must not discard 243 good prompts.
                let promptGap = missing.filter(s => !hasGeneratedPrompt(s));
                if (promptGap.length && !agPromptError) {
                    console.warn(`[LocalPipeline] AI image prompts: ${promptGap.length} scene(s) came back without a prompt; repairing them in small batches`);
                    const writtenBefore = missing.filter(s => hasGeneratedPrompt(s)).length;
                    await runPromptBatches(LocalPipelineWorker.sizePromptBatches(promptGap, 1200, payload), missing.length, writtenBefore);
                    promptGap = missing.filter(s => !hasGeneratedPrompt(s));
                }
            }
        } catch (agErr) {
            if (isPipelineControlError(agErr)) throw agErr;
            const connected = hasConnectedAntigravityAccount();   // ROUND 5: one local status only
            if (isAgAccountError(agErr)) {
                agPromptError = agPromptError || agErr;
                surfaceAgAccountError(agErr, 'image prompt writing');
            } else if (!connected) {
                console.warn(`[LocalPipeline] Antigravity image prompts fallback: ${agErr.message}`);
            }
        }

        // 2. If Antigravity was offline or incomplete, a real cloud AI may still
        // supply prompts. Local-only mode rejects this path; it must NOT silently
        // replace AI prompts with narration-derived text.
        let promptFailureReason = agPromptError;
        const stillMissing = scenes.filter(s => !hasGeneratedPrompt(s));
        if (stillMissing.length && !agPromptError && !hasAnyAntigravityToken()) {
            onProgress(0, stillMissing.length, 'Writing AI image prompts [Cloud Server AI]...', 'prompts');
            const promptBatches = [];
            for (let i = 0; i < stillMissing.length; i += 20) promptBatches.push(stillMissing.slice(i, i + 20));
            let nextBatch = 0;
            let cloudDone = 0;
            let authDead = false;      // ROUND 5: one rejected token stops all remaining batches
            let authLogged = false;    // ROUND 5: log the token failure once, not per batch
            let firstDone = false;
            let finishFirst = null;
            const firstGate = new Promise(r => { finishFirst = r; });
            await Promise.all(Array.from({ length: Math.min(PLAN_CONCURRENCY, promptBatches.length) }, async () => {
              while (nextBatch < promptBatches.length) {
                const batch = promptBatches[nextBatch++];
                if (authDead) continue;   // the fail-closed check below stops the job
                if (firstDone) await firstGate;
                if (authDead) continue;
                const isFirst = !firstDone;
                if (isFirst) firstDone = true;
                try {
                    const prompts = await apiClient.imagePrompts(videoId, batch.map(s => ({ scene_number: s.scene_number, narration: s.narration || s.text || '' })), payload.topic || '', LocalPipelineWorker.imageStyle(payload), LocalPipelineWorker.scriptExcerpt(LocalPipelineWorker.fullScript(contextScenes)));
                    if (!Array.isArray(prompts)) throw new Error('cloud returned no prompt list');
                    const byNumber = new Map(batch.map(s => [String(s.scene_number), s]));
                    for (const p of prompts) {
                        if (!p || typeof p !== 'object') continue;
                        const scene = byNumber.get(String(p.scene_number));
                        if (scene && typeof p.prompt === 'string' && p.prompt.trim()) {
                            scene.image_prompt = p.prompt.trim().slice(0, 6000);
                            const cue = LocalPipelineWorker.motionCue(scene, payload);
                            if (cue && scene.image_prompt.indexOf(cue) < 0) scene.image_prompt = `${scene.image_prompt} ${cue}`;
                        }
                    }
                } catch (err) {
                    if (isPipelineControlError(err)) throw err;
                    promptFailureReason = promptFailureReason || err;
                    if (/invalid or expired token|unauthorized|401|403/i.test(String((err && err.message) || err))) {
                        authDead = true;
                        if (!authLogged) {
                            const detail = err && err.detail ? ` (${String(err.detail).slice(0, 300)})` : '';
                            console.warn(`[LocalPipeline] AI image prompts: cloud token rejected (${err.message})${detail}; stopping the remaining batches`);
                            authLogged = true;
                        }
                    } else {
                        console.warn(`[LocalPipeline] AI image prompts failed: ${err.message}`);
                    }
                } finally {
                    if (isFirst) finishFirst();
                    savePartialPrompts();
                    cloudDone += batch.filter(s => hasGeneratedPrompt(s)).length;
                    onProgress(cloudDone, stillMissing.length, `Writing AI image prompts [Cloud Server AI]: ${cloudDone} of ${stillMissing.length}`, 'prompts');
                }
              }
            }));
        }

        // Fail closed for EVERY path, including no account / offline cloud.
        // Narration-derived text is not an AI image prompt and must never be
        // used to bypass this guard or launch Gemini Visual Studio.
        const unwritten = scenes.filter(s => !hasGeneratedPrompt(s));
        if (unwritten.length) {
            const reason = promptFailureReason
                ? `${promptFailureReason.code || 'AI_ERROR'}: ${promptFailureReason.message}`
                : `the AI returned no prompts for ${unwritten.length} scene(s)`;
            const msg = `AI image prompts were NOT generated (${reason}). The job stopped before opening Gemini Visual Studio so it does not render without AI prompts. Connect or fix Antigravity in Connect Accounts (Test), then retry.`;
            onProgress(0, scenes.length, 'AI image prompts were NOT generated — stopping before Gemini Visual Studio');
            console.warn(`[LocalPipeline] ${msg}`);
            const err = new Error(msg);
            err.code = 'AG_PROMPTS_NOT_GENERATED';
            throw err;
        }

        // Google Flow, round after round: every scene that got no picture is sent again (up to AI_IMAGE_ROUNDS)
        let pending = scenes.slice();
        const made = () => scenes.length - pending.length;
        // YouTube thumbnail picture: one extra item at the end of the same batch (first two tries only)
        let thumbItem = null;
        const thumbJpg = path.join(workDir, 'thumbnail_ai.jpg');
        try {
            const yt = extra && extra.youtube ? await extra.youtube : null;
            if (yt && yt.thumbnail_prompt && !fs.existsSync(thumbJpg)) {
                thumbItem = { key: 'yt_thumbnail', prompt: LocalPipelineWorker.cleanPromptText(yt.thumbnail_prompt, presetName), outPath: path.join(workDir, 'thumbnail_ai') };
            }
        } catch (e) { thumbItem = null; }
        for (let round = 1; round <= AI_IMAGE_ROUNDS && pending.length; round++) {
            if (round > 1) {
                onProgress(made(), scenes.length, `Trying again for ${pending.length} AI picture(s) (try ${round} of ${AI_IMAGE_ROUNDS})...`, 'images');
                await new Promise(r => setTimeout(r, 4000 * round));
            }
            let results = {};
            try {
                // Loaded here: it needs Electron's browser, which only the app has
                const FlowImageEngine = require('./flowImageEngine');
                const base = made();
                const flowItems = pending.map(s => {
                    const locked = LocalPipelineWorker.characterLockPrompt(s.image_prompt, payload);
                    const rawP = LocalPipelineWorker.nicheLockPrompt(round >= 3 ? LocalPipelineWorker.saferPrompt(locked, payload) : locked, payload, style);
                    const cleanP = LocalPipelineWorker.cleanPromptText(rawP, presetName);
                    return {
                        key: s.scene_number,
                        prompt: cleanP,
                        outPath: path.join(workDir, `scene_${s.scene_number}`),
                    };
                });
                // A prompt can become empty after style stripping. Stop BEFORE
                // Flow instead of rendering a blank request.
                const blank = flowItems.filter(it => !String(it.prompt || '').trim());
                if (blank.length) {
                    const msg = `AI image prompts were NOT generated correctly (${blank.length} scene(s) became empty after style cleanup). The job stopped before opening Gemini Visual Studio.`;
                    console.warn(`[LocalPipeline] ${msg}`);
                    const err = new Error(msg);
                    err.code = 'AG_PROMPTS_NOT_GENERATED';
                    throw err;
                }
                results = await FlowImageEngine.generate(
                    flowItems.concat(thumbItem && round <= 2 ? [thumbItem] : []),
                    {
                        aspectRatio: payload.aspect_ratio || '16:9',
                        style,
                        character: payload.character_lock ? {
                            prompt: String(payload.character_prompt || '').trim(),
                            imagePath: String(payload.character_image_path || '').trim(),
                        } : null,
                        presetName,
                        onProgress: (d, t, m) => onProgress(Math.min(scenes.length, base + d), scenes.length, m, 'images'),
                        onImageReady: (sceneNumber, filePath) => {
                            const sc = scenes.find(s => s.scene_number === sceneNumber);
                            if (sc) {
                                Object.assign(sc, {
                                    localAssetPath: filePath,
                                    local_path: filePath,
                                    local_media_path: filePath,
                                    media_url: 'file:///' + filePath.replace(/\\/g, '/'),
                                    assetDone: true,
                                    asset_type: 'image',
                                    media_source: 'ai_images',
                                    isLocalAssetVideo: false
                                });
                            }
                        }
                    }
                );
            } catch (err) {
                console.warn(`[LocalPipeline] Gemini AI images (try ${round}) failed: ${err.message}`);
                // Not signed in: another try cannot help, the user has to reconnect Google Account
                if (err && (err.code === 'signed_out' || err.code === 'flow_cookies_needed')) throw err;
                // Pause/Cancel, the other branch failed, or prompts are unusable:
                // stop now instead of starting another round.
                if (err && (err.code === 'STOPPED' || err.code === 'HALTED' || err.code === 'AG_PROMPTS_NOT_GENERATED')) throw err;
            }
            try {
                const tr = thumbItem && results[thumbItem.key];
                if (tr && tr.path && fs.existsSync(tr.path)) {
                    await FfmpegRenderer.runFfmpeg(['-y', '-v', 'error', '-i', tr.path, '-frames:v', '1', '-q:v', '2', thumbJpg], { maxMs: 30000 }).catch(() => {});
                    if (!fs.existsSync(thumbJpg) && /\.jpe?g$/i.test(tr.path)) fs.copyFileSync(tr.path, thumbJpg);
                    if (fs.existsSync(thumbJpg)) { try { if (tr.path !== thumbJpg) fs.unlinkSync(tr.path); } catch (e) {} thumbItem = null; }
                }
            } catch (e) { console.warn('[LocalPipeline] AI thumbnail picture not kept:', e.message); }
            for (const s of pending) {
                const r = results[s.scene_number];
                if (r && r.path) {
                    Object.assign(s, {
                        localAssetPath: r.path,
                        local_path: r.path,
                        local_media_path: r.path,
                        media_url: 'file:///' + r.path.replace(/\\/g, '/'),
                        assetDone: true,
                        asset_type: 'image',
                        media_source: 'ai_images',
                        isLocalAssetVideo: false
                    });
                } else if (r && r.error) {
                    console.warn(`[LocalPipeline] Scene ${s.scene_number} image failed: ${r.error}`);
                    if (r.isPolicy) {
                        onProgress(made(), scenes.length, `Scene ${s.scene_number}: Prompt flagged by AI safety filters (${r.error}). Auto-adjusting to safe prompt...`);
                    }
                }
            }
            pending = pending.filter(s => !(s.localAssetPath && fs.existsSync(s.localAssetPath) && s.media_source === 'ai_images'));
        }
        return pending;
    }

    /** A plain, family-friendly prompt for a scene whose own prompt kept failing (it may have been refused) */
    static saferPrompt(s, payload) {
        const topic = String(payload.topic && payload.topic !== 'm...' ? payload.topic : '').trim().slice(0, 120);
        let said = String(s.narration || s.text || s.image_prompt || '').replace(/\s+/g, ' ').trim().slice(0, 220);
        said = said.replace(/\b(kill|dead|death|blood|war|attack|gun|weapon|murder|wound|fail|error|crash|destroy|explosion|disaster|tragedy|nude|naked|hate)\b/gi, 'event');
        const ar = (payload.aspect_ratio === '9:16') ? 'vertical 9:16' : (payload.aspect_ratio === '1:1') ? 'square 1:1' : 'widescreen 16:9';
        return `A cinematic in-universe photograph${topic ? ` from the world of ${topic}` : ''} showing ${said}. Photorealistic, 8k, serene natural lighting, ${ar}, no text, no logos.`;
    }

    /**
     * AI scenes that still have nothing after every try reuse the closest scene's AI picture or clip
     * (same kind first: a clip scene prefers a clip). Returns the scenes no AI media could be found for.
     */
    static reuseNearestAiMedia(scenes, missing, workDir) {
        const isAi = (s) => (s.media_source === 'ai_images' || s.media_source === 'ai_videos') && s.localAssetPath && fs.existsSync(s.localAssetPath);
        const left = [];
        for (const scene of missing) {
            const i = scenes.indexOf(scene);
            const wantVideo = scene.visual_source === 'ai_videos';
            let donor = null;
            for (const sameKind of [true, false]) {
                for (let d = 1; d < scenes.length && !donor; d++) {
                    for (const k of [i - d, i + d]) {
                        const s = scenes[k];
                        if (s && s !== scene && isAi(s) && (!sameKind || (s.media_source === 'ai_videos') === wantVideo)) { donor = s; break; }
                    }
                }
                if (donor) break;
            }
            if (!donor) { left.push(scene); continue; }
            const video = donor.media_source === 'ai_videos';
            const dest = path.join(workDir, `scene_${scene.scene_number}${video ? '.mp4' : path.extname(donor.localAssetPath) || '.jpg'}`);
            fs.copyFileSync(donor.localAssetPath, dest);
            Object.assign(scene, { localAssetPath: dest, assetDone: true, asset_type: video ? 'video' : 'image', media_source: donor.media_source, isLocalAssetVideo: video });
            console.warn(`[LocalPipeline] Scene ${scene.scene_number}: AI ${wantVideo ? 'clip' : 'picture'} failed every try, reusing scene ${donor.scene_number}'s AI ${video ? 'clip' : 'picture'} (replace it in the editor)`);
        }
        return left;
    }

    /**
     * AI video clips (~5 seconds each) for scenes: the scene's AI prompt (written by the planner, else asked
     * for now) is sent to the server, which makes the clip on a vibes.ai account; several clips are made side
     * by side. Returns the scenes that got no clip (they fall back to web/stock visuals).
     */
    static async makeAiVideos(videoId, scenes, payload, workDir, onProgress = () => {}) {
        // 1:1 is asked for as such (the server uses its nearest supported shape, today 16:9, and the render
        // crops the center), so the prompt keeps the subject in the middle of the frame
        const aspect = payload.aspect_ratio === '9:16' ? '9:16' : payload.aspect_ratio === '1:1' ? '1:1' : '16:9';
        const shotDirection = LocalPipelineWorker.shotDirection(payload);
        const centerHint = aspect === '1:1' ? ' Keep the main subject centered in the frame.' : '';
        const sleep = (ms) => new Promise(r => setTimeout(r, ms));

        // No AI video account free on the server: wait for one (never web/stock instead)
        let concurrency = AI_VIDEO_CONCURRENCY;
        const statusBy = Date.now() + AI_VIDEO_STATUS_WAIT_MS;
        for (;;) {
            try {
                const status = await apiClient.aiVideoStatus();
                if (status.available) {
                    if (status.capacity > 0) concurrency = Math.min(AI_VIDEO_MAX_CONCURRENCY, status.capacity);
                    break;
                }
            } catch (err) {
                console.warn(`[LocalPipeline] AI video status check failed: ${err.message}`);
                break;   // cannot tell: just try to make the clips
            }
            if (Date.now() > statusBy) throw new Error('AI video is not available right now, so the video was stopped instead of using stock media. Please try again in a few minutes.');
            onProgress(0, scenes.length, 'Waiting for a free AI video account...');
            await sleep(20000);
        }

        // 1. A prompt for every scene: the planner's, else written now (20 scenes per call)
        const missing = scenes.filter(s => !hasGeneratedPrompt(s));
        if (missing.length) onProgress(0, scenes.length, 'Writing AI video prompts...');
        for (let i = 0; i < missing.length; i += 20) {
            const batch = missing.slice(i, i + 20);
            try {
                const prompts = await apiClient.imagePrompts(videoId, batch.map(s => ({ scene_number: s.scene_number, narration: s.narration || s.text || '' })), payload.topic || '', LocalPipelineWorker.imageStyle(payload), LocalPipelineWorker.scriptExcerpt(LocalPipelineWorker.fullScript(scenes)));
                for (const p of prompts) {
                    const scene = batch.find(s => s.scene_number === p.scene_number);
                    if (scene && p.prompt) scene.image_prompt = p.prompt;
                }
            } catch (err) {
                console.warn(`[LocalPipeline] AI video prompts failed: ${err.message}`);
            }
        }
        // ROUND 26: the visual style lock governs AI videos too. When it is off,
        // no preset instruction is injected into any clip prompt.
        const style = LocalPipelineWorker.styleDetails(payload).style.replace(/[.\s]+$/, '');
        const promptFor = (s, round = 1) => {
            const base = round >= 3
                ? LocalPipelineWorker.saferPrompt(s, payload)
                : (hasGeneratedPrompt(s) ? String(s.image_prompt).trim() : `A clear scene that shows: ${(s.narration || s.text || '').slice(0, 300)}`);
            const perScene = s.shot_direction || shotDirection;
            const directionText = perScene
                ? ` Shot templates: ${perScene}. Apply this scene's composition, motion, transitions and graphics.`
                : '';
            return style
                ? `${base} Style: ${style}.${directionText} Keep this exact style for the whole clip, with smooth, natural motion.${centerHint}`
                : `${base} Cinematic video with smooth, natural camera movement.${directionText}${centerHint}`;
        };

        // 2. The clips, several at a time (the server spreads them over its accounts)
        const failed = [];
        let done = 0;
        let next = 0;
        onProgress(0, scenes.length, `Making AI video clips (0 of ${scenes.length})...`);
        const makeOne = async (s, round) => {
            const outPath = path.join(workDir, `scene_${s.scene_number}.mp4`);
            if (!(fs.existsSync(outPath) && fs.statSync(outPath).size > 20000)) {
                // Start: every account busy -> wait and ask again. The server briefly unable to reach
                // vibes.ai (502/503) is retried a few times too; a refused prompt or a limit is not.
                let jobId = null;
                let networkTries = 0;
                const startBy = Date.now() + AI_VIDEO_WAIT_MS;
                while (!jobId) {
                    let res = {};
                    let lastErrStatus = 0;
                    try {
                        res = await apiClient.startAiVideo(videoId, s.scene_number, promptFor(s, round), aspect);
                    } catch (err) {
                        lastErrStatus = err.status || 0;
                        if (![429, 502, 503].includes(err.status) || ++networkTries > 15) throw err;
                        console.warn(`[LocalPipeline] AI video clip for scene ${s.scene_number}: ${err.message}; waiting and trying again`);
                    }
                    if (res.job_id) { jobId = res.job_id; break; }
                    onProgress(done, scenes.length);   // Pause/Cancel take effect while waiting for a free account
                    if (Date.now() > startBy) throw new Error('every AI video account stayed busy');
                    await sleep(lastErrStatus === 429 ? 8000 + Math.random() * 4000 : (networkTries ? 5000 + Math.random() * 5000 : 4000));
                }
                // Follow it: each poll waits up to 8s on the server, then the next one starts at once
                const giveUpAt = Date.now() + AI_VIDEO_WAIT_MS;
                let job = { status: 'running' };
                while (job.status === 'running') {
                    if (Date.now() > giveUpAt) throw new Error('the clip took too long');
                    onProgress(done, scenes.length);   // Pause/Cancel take effect here (throws STOPPED)
                    try {
                        job = await apiClient.pollAiVideo(jobId);
                    } catch (err) {
                        if (err.status === 404) throw err;
                        await sleep(5000);   // network blip: keep following
                    }
                }
                if (job.status !== 'completed' || !job.video_url) throw new Error(job.error || 'no clip was made');
                await AssetManager.downloadFile(job.video_url, outPath, 120000);
                if (!(fs.existsSync(outPath) && fs.statSync(outPath).size > 20000)) throw new Error('the clip download was empty');
            }
            Object.assign(s, { localAssetPath: outPath, assetDone: true, asset_type: 'video', media_source: 'ai_videos', isLocalAssetVideo: true });
        };
        // Round after round: every scene that got no clip is sent again (up to AI_VIDEO_ROUNDS).
        // A limit (429) or a finished job (403) cannot be fixed by trying again, so those stop the rounds.
        let pending = scenes.slice();
        let finalError = null;
        for (let round = 1; round <= AI_VIDEO_ROUNDS && pending.length && !finalError; round++) {
            if (round > 1) {
                onProgress(done, scenes.length, `Trying again for ${pending.length} AI video clip(s) (try ${round} of ${AI_VIDEO_ROUNDS})...`);
                await sleep(5000 * round);
            }
            const list = pending;
            next = 0;
            await Promise.all(Array.from({ length: Math.min(concurrency, list.length) }, async (_, workerIdx) => {
                if (workerIdx > 0) await sleep(workerIdx * 1200);
                while (next < list.length && !finalError) {
                    const s = list[next++];
                    try {
                        await makeOne(s, round);
                        done++;
                    } catch (err) {
                        if (err && (err.code === 'STOPPED' || err.code === 'HALTED')) throw err;
                        console.warn(`[LocalPipeline] AI video clip for scene ${s.scene_number} (try ${round}) failed: ${err.message}`);
                        const isFatalLimit = err.status === 403 || (err.status === 429 && /today'?s (ai video )?limit|plan limit|video already used/i.test(String(err.message || '')));
                    if (isFatalLimit) finalError = err;
                    }
                    onProgress(done, scenes.length, `AI video clips ready: ${done} of ${scenes.length}`);
                }
            }));
            pending = list.filter(s => !(s.localAssetPath && fs.existsSync(s.localAssetPath) && s.media_source === 'ai_videos'));
        }
        failed.push(...pending);
        return failed;
    }

    /**
     * Give every scene a source from the picked ones. The planner's choice is kept; scenes without one
     * take turns. A run of more than 3 scenes with the same source gets its 4th scene moved to another
     * picked source, so the video keeps a mix.
     */
    static assignSources(scenes, picked, payload = null) {
        if (!picked.length) return;
        const longForm = payload && payload.long_form_pacing_enabled === true;
        const totalMinutes = longForm ? ShotTemplateEngine.scriptMinutes(payload, scenes) : 0;
        const thresholdIndex = longForm
            ? Math.floor(scenes.length * Math.min(0.95, 25 / Math.max(25.01, totalMinutes))) : scenes.length;
        scenes.forEach((s, i) => {
            const allowed = ShotTemplateEngine.allowedSourcesFor(s, i, picked, payload, i >= thresholdIndex ? 1500 : 0);
            if (!allowed.includes(s.visual_source)) s.visual_source = allowed[i % allowed.length];
        });
        if (picked.length < 2) return;
        let run = 1;
        for (let i = 1; i < scenes.length; i++) {
            const allowed = ShotTemplateEngine.allowedSourcesFor(scenes[i], i, picked, payload, i >= thresholdIndex ? 1500 : 0);
            run = scenes[i].visual_source === scenes[i - 1].visual_source ? run + 1 : 1;
            if (run > 3 && !scenes[i].localAssetPath) {
                const others = allowed.filter(p => p !== scenes[i].visual_source);
                if (others.length) {
                    scenes[i].visual_source = others[i % others.length];
                    run = 1;
                }
            }
        }
    }

    /** The picked sources as a list: "web,stock_images,videos" -> ['web', 'stock_images', 'stock_videos'] */
    static mediaSources(imageSource) {
        const list = [...new Set(String(imageSource || 'web').split(',').map(v => v.trim()).filter(Boolean).map(LocalPipelineWorker.mediaSource))];
        return list.length ? list : ['web'];
    }

    static mediaSource(imageSource) {
        if (imageSource === 'ai_videos' || imageSource === 'ai_video') return 'ai_videos';
        if (imageSource === 'ai_images' || imageSource === 'ai') return 'ai_images';
        if (imageSource === 'stock_images' || imageSource === 'images') return 'stock_images';
        if (imageSource === 'videos' || imageSource === 'video' || imageSource === 'stock_videos') return 'stock_videos';
        return 'web';
    }

    static projectPathFor(projectId) {
        return path.join(config.paths.temp, projectId, 'project.json');
    }

    /**
     * Local scene split (used when the AI planner is unavailable): sentences of 6-22 words;
     * very short sentences join their neighbour, long ones split at a comma near the middle.
     */
    static splitScriptLocally(rawText, pacing = '0') {
        let MIN_WORDS = 8;
        let MAX_WORDS = 22;
        const p = String(pacing || '0');
        if (p === '1' || p === 'words_fast') {
            MIN_WORDS = 5;
            MAX_WORDS = 9;
        } else if (p === '2' || p === 'words_medium') {
            MIN_WORDS = 7;
            MAX_WORDS = 13;
        }
        const sentences = splitSentencesSafe(rawText);

        const pieces = [];
        for (const sentence of sentences) {
            const words = sentence.split(' ');
            if (words.length <= MAX_WORDS) {
                pieces.push(sentence);
                continue;
            }
            // Split long sentences at the punctuation closest to the middle, else in even parts
            let rest = words;
            while (rest.length > MAX_WORDS) {
                const mid = Math.floor(rest.length / 2);
                let cut = -1;
                for (let d = 0; d < mid - 3 && cut < 0; d++) {
                    for (const k of [mid + d, mid - d]) {
                        if (k > 3 && k < rest.length - 3 && CLAUSE_END_RE.test(rest[k - 1])) { cut = k; break; }
                    }
                }
                if (cut < 0) cut = Math.min(14, mid);
                pieces.push(rest.slice(0, cut).join(' '));
                rest = rest.slice(cut);
            }
            pieces.push(rest.join(' '));
        }

        // Join short pieces ("Better reasoning.") with the next one, or the previous at the end
        const merged = [];
        for (const piece of pieces) {
            const last = merged[merged.length - 1];
            if (last && last.split(' ').length < MIN_WORDS && (last + ' ' + piece).split(' ').length <= MAX_WORDS + 4) {
                merged[merged.length - 1] = `${last} ${piece}`;
            } else {
                merged.push(piece);
            }
        }
        if (merged.length > 1 && merged[merged.length - 1].split(' ').length < MIN_WORDS) {
            const tail = merged.pop();
            merged[merged.length - 1] += ` ${tail}`;
        }

        return merged.map((text, i) => ({ narration: text, text, scene_number: i + 1, visual_description: text }));
    }
}

module.exports = LocalPipelineWorker;
