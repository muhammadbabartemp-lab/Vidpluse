'use strict';
/** ROUND 62 end-to-end gate: Analyze -> Antigravity packaging -> Flow samples. */
const fs = require('fs');
const os = require('os');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-thumb-variants-e2e-'));
const SETTINGS = path.join(TMP, 'settings');
const ART = path.join(TMP, 'art');
fs.mkdirSync(SETTINGS, { recursive: true });
fs.mkdirSync(ART, { recursive: true });
process.env.VIDPULSE_SETTINGS_DIR = SETTINGS;

const AG = require(path.join(ROOT, 'src', 'engine', 'antigravityManager.js'));
const TTI = require(path.join(ROOT, 'src', 'app', 'assets', 'js', 'thumbnail-template-intelligence.js'));
const W = require(path.join(ROOT, 'src', 'engine', 'autopilotAiWorkspace.js'));
const ENGINE_PATH = path.join(ROOT, 'src', 'engine', 'autopilotEngine.js');
let Engine = require(ENGINE_PATH);
const originalChat = AG.chatCompletion;
const SOURCE = 'https://www.youtube.com/@vp_variants_e2e/';

let pass = 0;
let fail = 0;
function check(name, ok, detail) {
    if (ok) { pass++; console.log('PASS ' + name + (detail ? ' — ' + detail : '')); }
    else { fail++; console.log('FAIL ' + name + (detail ? ' — ' + detail : '')); }
}
function stageOf(args) {
    const text = (args.messages || []).map(m => m.content || '').join('\n');
    const match = text.match(/STAGE:([a-z_]+)/);
    return match ? match[1] : 'unknown';
}

const IDENTITY = { id: 'UCvariantsE2E00000000001', title: 'Variant Lab', handle: '@vp_variants_e2e',
    description: 'A channel about difficult decisions and the evidence behind them.' };
const VIDEOS = [
    { id: 'v1', title: 'The Decision That Changed the Summit' },
    { id: 'v2', title: 'Inside a High Altitude Rescue' },
    { id: 'v3', title: 'What Weather Windows Really Mean' },
];
const TRANSCRIPTS = VIDEOS.map((video, index) => ({
    id: 'tr-' + video.id, videoId: video.id, title: video.title,
    text: ('Real caption evidence about the decision. ').repeat(120),
    status: 'ready', source: 'yt-dlp-vtt', rank: index + 1,
}));
const CONTEXT = { ok: true, channelIdentity: IDENTITY, recentVideos: VIDEOS, transcripts: TRANSCRIPTS };

// 1x1 transparent PNG: a real file on disk, no network and no Electron needed.
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l1cAAAAASUVORK5CYII=';
let writtenMarker = 'CACHE_MARKER_A';
let packagingOverride = null;
const generatorCalls = [];

function goodStage(stage) {
    if (stage === 'research') return {
        brief: 'This channel studies high-stakes decisions and explains the evidence behind each turning point. '.repeat(2),
        topics: ['decision', 'altitude', 'evidence', 'risk'],
        audience: { tone: 'tense', primary: 'curious documentary viewers' },
        hookPatterns: ['one decision'], opportunities: ['risk breakdown'], confidence: 88,
    };
    if (stage === 'script_template') return {
        prompt: 'Hook: {hook}. Explain {topic} for {audience}. End with {cta}. '.repeat(2),
        script: 'One decision defines the climb. '.repeat(8),
        style: 'documentary', structure: 'hook → evidence → payoff',
    };
    if (stage === 'video_ideas') return { ideas: [
        ['Why Climbers Turn Back At The Summit', 'Analyse the signals that change a summit decision.'],
        ['Inside A High Altitude Mountain Rescue', 'Break down a real rescue sequence step by step.'],
        ['The Oxygen Threshold On Everest', 'Explain the physiology behind the choice to descend.'],
        ['Reading Weather Windows Like A Climber', 'Read the mountain forecast the way a climber does.'],
        ['How Teams Choose The Final Camp', 'Map the route decision from the last camp upward.'],
        ['When Experience Becomes Caution', 'Study a veteran turnaround on a difficult route.'],
    ].map(([title, summary]) => ({ title, summary, rationale: 'generated', sourceVideoIds: ['v1'] })) };
    if (stage === 'metadata') return {
        title: 'The Climbing Decision', description: 'Original metadata generated from research. '.repeat(3),
        tags: ['climb', 'risk', 'decision', 'mountain', 'safety'], audience: 'climbers',
        formattingRules: 'short paragraphs',
    };
    if (stage === 'thumbnail_template') {
        const value = {
        promptTemplate: 'Cinematic thumbnail for {VIDEO_TITLE}. Show {VIDEO_SUMMARY}. Max {MAX_WORDS} words. '.repeat(2),
        headlinePattern: 'ONE DECISION', sublinePattern: 'CHANGED ALL', style: 'high contrast',
        maxWords: 4, observedPatterns: ['altitude'],
        packaging: {
            styles: [
                { name: 'Altitude Closeup', summary: 'Tight subject with a high-contrast overlay.', source: 1,
                  template: { layout: 'subject left, bold text right', text_style: 'condensed caps',
                    palette: ['black', 'orange'], composition_rules: ['rule of thirds'],
                    visual_motifs: ['ridge line'], emotional_signal: 'urgency', lighting: 'hard side light',
                    background: 'storm sky', mobile_readability: ['four words max'], avoid: ['crowded frame'], max_words: 4 } },
                { name: 'Cold Open Evidence', summary: 'Wide evidence frame with a short verdict.', source: 2,
                  template: { layout: 'centred subject', text_style: 'bold sans', palette: ['white', 'navy'],
                    composition_rules: ['strong focal point'], visual_motifs: ['map pin'],
                    emotional_signal: 'authority', lighting: 'soft daylight', background: 'snow field',
                    mobile_readability: ['large type'], avoid: ['small text'], max_words: 3 } },
            ],
            invented: [
                { name: 'Single Word Verdict', summary: 'One decisive word dominates a quiet scene.',
                  method: 'Place one bold word centre-left; keep the background minimal and high contrast.' },
                { name: 'Split Decision', summary: 'Two contrasting outcomes side by side.',
                  method: 'Split the frame vertically; label each half with two bold words; use opposing palettes.' },
            ],
            picks: { proven: [{ name: 'Altitude Closeup', reason: 'matches the emotional promise' }],
                     invented: { name: 'Single Word Verdict', reason: 'fresh feed contrast' } },
            written: [{ name: 'Single Word Verdict', prompt:
                'Original 16:9 thumbnail for {VIDEO_TITLE}. ' + writtenMarker + '. Bold readable text. {VIDEO_SUMMARY}',
                design_note: 'One decisive word over a quiet, high-contrast scene.' }],
            ranking: [{ name: 'Altitude Closeup', rank: 2, reason: 'strong niche fit' },
                      { name: 'Cold Open Evidence', rank: 3, reason: 'niche authority' },
                      { name: 'Single Word Verdict', rank: 1, reason: 'best feed contrast' }],
        },
        };
        // ROUND 63: let a single check reshape the packaging payload without
        // duplicating this fixture (partial picks, missing written prompts).
        if (typeof packagingOverride === 'function') {
            value.packaging = packagingOverride(value.packaging);
        }
        return value;
    }
    return { name: 'Summit Decisions', description: 'An original documentary channel plan. '.repeat(3),
        logoPrompt: 'ridge icon', bannerPrompt: 'wide ridge', angles: [{ name: 'Decision Lab', kind: 'micro' }],
        handleHint: 'summitdecisions', rationale: 'generated' };
}

function workspaceFromAi() {
    const out = {};
    for (const stage of W.STAGES) out[stage] = goodStage(stage);
    return out;
}
function stub(marker) {
    writtenMarker = marker || 'CACHE_MARKER_A';
    AG.chatCompletion = async (args) => {
        const stage = stageOf(args);
        return { content: JSON.stringify(goodStage(stage)), model: 'stub',
            finishReason: 'stop', truncated: false };
    };
}
function installGenerator(behaviour) {
    Engine.setThumbnailImageGenerator(async (request) => {
        generatorCalls.push(request);
        if (behaviour === 'throw') {
            throw new Error('flow renderer crashed');
        }
        if (behaviour === 'notconnected') {
            return { ok: false, code: 'flow-not-connected',
                message: 'Google Flow is not connected.', items: [] };
        }
        if (behaviour === 'unsafe') {
            return { ok: true, source: 'flow', items: request.items.map(item => ({
                id: item.id, path: null, error: 'UNSAFE_GENERATION blocked this prompt',
            })) };
        }
        if (behaviour === 'missing') {
            return { ok: true, source: 'flow', items: request.items.map((item, index) => ({
                id: item.id,
                path: path.join(ART, request.taskId + '_missing_' + (index + 1) + '.png'),
                error: null,
            })) };
        }
        return { ok: true, source: 'flow', items: request.items.map((item, index) => {
            const filePath = path.join(ART, request.taskId + '_' + (index + 1) + '.png');
            fs.writeFileSync(filePath, Buffer.from(PNG, 'base64'));
            return { id: item.id, path: filePath, error: null };
        }) };
    });
}
async function analyze() {
    return Engine.dispatch('channel-research-start', Object.assign({}, CONTEXT, {
        source: SOURCE, aiWorkspace: workspaceFromAi(), force: true,
    }));
}
function current() { return (Engine.getState().channels || [])[0] || {}; }
function sampleTasks(channel) {
    return (channel.thumbnail_tasks || []).filter(task => task.mode === 'packaging_samples');
}
/** Replace the whole written-prompt cache through the real allow-listed write. */
async function setCache(value) {
    await Engine.dispatch('channels-update', {
        id: current().id, patch: { thumbnail_test_written_prompts: value },
    });
}
function cacheKeys() {
    return Object.keys(current().thumbnail_test_written_prompts || {});
}
/** Drop every derived variant so a run starts from the AI styles alone. */
async function clearShelf() {
    await Engine.dispatch('channels-update', {
        id: current().id,
        patch: { packagingShelf: { derived_at: '', variants: [], samples: null } },
    });
}

(async () => {
    stub('CACHE_MARKER_A');
    installGenerator('ok');
    const first = await analyze();
    check('first-analyze-ok', first.ok === true, first.code || first.message || 'ok');
    const channel = current();
    const shelf = channel.packagingShelf || {};
    check('shelf-has-variants', (shelf.variants || []).length >= 3,
        'count=' + (shelf.variants || []).length);
    check('shelf-has-both-kinds',
        (shelf.variants || []).some(v => v.kind === 'proven') &&
        (shelf.variants || []).some(v => v.kind === 'invented'),
        (shelf.variants || []).map(v => v.kind).join(','));
    check('samples-three', (shelf.samples.items || []).length === 3,
        'count=' + (shelf.samples.items || []).length);
    check('sample-paths-are-real-files',
        (shelf.samples.items || []).length === 3 &&
        (shelf.samples.items || []).every(item => !!item.thumb_path && fs.existsSync(item.thumb_path)),
        String((shelf.samples.items || []).length));
    const tasks = sampleTasks(channel);
    check('one-done-packaging-task', tasks.length === 1 && tasks[0].status === 'done',
        'tasks=' + tasks.length + ' status=' + (tasks[0] && tasks[0].status));
    const firstTitle = (channel.ideas || [])[0] && (channel.ideas || [])[0].title;
    const prompts = (generatorCalls[0] && generatorCalls[0].items || []).map(item => item.prompt);
    check('prompts-include-idea-title-and-no-timestamp-rule',
        prompts.length === 3 && prompts.every(prompt =>
            !!firstTitle && prompt.indexOf(firstTitle) >= 0 &&
            prompt.indexOf(TTI.NO_TIMESTAMP_RULE) >= 0 && /16:9/.test(prompt)),
        'title=' + String(firstTitle).slice(0, 32));
    check('ranking-attached-to-variants',
        tasks[0] && tasks[0].variants.length === 3 &&
        tasks[0].variants[0].rank === 2 && tasks[0].variants[1].rank === 3 &&
        tasks[0].variants[2].rank === 1 && !!tasks[0].variants[2].reason,
        JSON.stringify((tasks[0] && tasks[0].variants || []).map(v => v.rank)) + ' ' + JSON.stringify((tasks[0] && tasks[0].variants || []).map(v => v.name)));
    const invented = (shelf.variants || []).find(v => v.kind === 'invented' && v.name === 'Single Word Verdict');
    check('invented-history-has-proof-and-rank',
        !!invented && !!invented.history[0] && invented.history[0].rank === 1 &&
        !!invented.history[0].thumb_path && !!invented.history[0].prompt,
        'history=' + (invented ? invented.history.length : 0) + ' ' + JSON.stringify(invented && invented.history[0]));
    check('written-prompt-cache-saved',
        Object.keys(channel.thumbnail_test_written_prompts || {}).length === 1,
        'keys=' + Object.keys(channel.thumbnail_test_written_prompts || {}).length);

    // Reload from disk: paths and task proof must survive normalization.
    delete require.cache[ENGINE_PATH];
    Engine = require(ENGINE_PATH);
    const reloaded = current();
    check('reload-preserves-sample-paths',
        ((reloaded.packagingShelf || {}).samples || {}).items &&
        reloaded.packagingShelf.samples.items.length === 3 &&
        reloaded.packagingShelf.samples.items.every(item => !!item.thumb_path && fs.existsSync(item.thumb_path)),
        'count=' + ((((reloaded.packagingShelf || {}).samples || {}).items || []).length));
    const reloadedTasks = sampleTasks(reloaded);
    check('reload-preserves-task-variants',
        reloadedTasks.length === 1 && reloadedTasks[0].variants.length === 3 &&
        reloadedTasks[0].variants.every(v => !!v.prompt && v.rank >= 1),
        'variants=' + (reloadedTasks[0] && reloadedTasks[0].variants.length));
    check('reload-preserves-cache',
        Object.keys(reloaded.thumbnail_test_written_prompts || {}).length === 1);

    // Same shelf/title/summary but a NEW written prompt: the cache must win.
    stub('CACHE_MARKER_B');
    installGenerator('ok');
    const second = await analyze();
    check('second-analyze-ok', second.ok === true, second.code || second.message || 'ok');
    const secondCall = generatorCalls[generatorCalls.length - 1];
    const secondPrompts = (secondCall && secondCall.items || []).map(item => item.prompt);
    check('written-prompt-cache-reused',
        secondPrompts.some(prompt => prompt.indexOf('CACHE_MARKER_A') >= 0) &&
        !secondPrompts.some(prompt => prompt.indexOf('CACHE_MARKER_B') >= 0),
        'markers=' + secondPrompts.filter(p => /CACHE_MARKER_[AB]/.test(p)).length);

    // UNSAFE_GENERATION poisons the cached prompt set; the entry is deleted.
    stub('CACHE_MARKER_A');
    installGenerator('unsafe');
    const third = await analyze();
    check('unsafe-analyze-still-succeeds', third.ok === true, third.code || third.message || 'ok');
    const unsafeTasks = sampleTasks(current());
    check('unsafe-task-marked-failed',
        unsafeTasks[unsafeTasks.length - 1] && unsafeTasks[unsafeTasks.length - 1].status === 'failed',
        String(unsafeTasks[unsafeTasks.length - 1] && unsafeTasks[unsafeTasks.length - 1].status));
    check('unsafe-cache-self-healed',
        Object.keys(current().thumbnail_test_written_prompts || {}).length === 0,
        'keys=' + Object.keys(current().thumbnail_test_written_prompts || {}).length);

    // No Flow renderer at all: variants stay saved, task becomes needs-flow.
    Engine.setThumbnailImageGenerator(null);
    const fourth = await analyze();
    check('no-generator-analyze-still-succeeds', fourth.ok === true, fourth.code || fourth.message || 'ok');
    const noFlowChannel = current();
    const noFlowTasks = sampleTasks(noFlowChannel);
    check('no-generator-task-needs-flow',
        noFlowTasks[noFlowTasks.length - 1] && noFlowTasks[noFlowTasks.length - 1].status === 'needs-flow',
        String(noFlowTasks[noFlowTasks.length - 1] && noFlowTasks[noFlowTasks.length - 1].status));
    check('no-generator-variants-persist',
        ((noFlowChannel.packagingShelf || {}).variants || []).length >= 3);

    // A returned path that does not exist must never count as a rendered sample.
    stub('CACHE_MARKER_C');
    installGenerator('missing');
    const missingFile = await analyze();
    check('missing-file-analyze-still-succeeds', missingFile.ok === true,
        missingFile.code || missingFile.message || 'ok');
    const missingTasks = sampleTasks(current());
    const missingTask = missingTasks[missingTasks.length - 1];
    check('missing-file-sample-rejected',
        missingTask && missingTask.status === 'failed' && missingTask.completed === 0 &&
        missingTask.variants.every(v => v.status === 'failed' && !v.path),
        'status=' + (missingTask && missingTask.status) +
        ' completed=' + (missingTask && missingTask.completed));
    check('missing-file-cache-not-poisoned',
        Object.keys(current().thumbnail_test_written_prompts || {}).length === 0,
        'keys=' + Object.keys(current().thumbnail_test_written_prompts || {}).length);

    // channels-update must sanitize the cache, not accept arbitrary keys/rows.
    const cacheChannelId = current().id;
    await Engine.dispatch('channels-update', {
        id: cacheChannelId,
        patch: {
            thumbnail_test_written_prompts: {
                'bad key!': { items: [{ name: 'x' }] },
                goodkey: {
                    title: 'T', summary: 'S',
                    items: [{ name: 'A', kind: 'invented', prompt: 'P', design_note: 'D', rank: 1, reason: 'R' }],
                },
            },
        },
    });
    const sanitizedCache = current().thumbnail_test_written_prompts || {};
    check('channels-update-sanitizes-cache',
        !('bad key!' in sanitizedCache) && !!sanitizedCache.goodkey &&
        sanitizedCache.goodkey.items.length === 1 && sanitizedCache.goodkey.items[0].prompt === 'P',
        'keys=' + Object.keys(sanitizedCache).join(','));

    // Malformed packaging is a typed thumbnail stage failure at both layers.
    AG.chatCompletion = async (args) => {
        const stage = stageOf(args);
        const value = goodStage(stage);
        if (stage === 'thumbnail_template') value.packaging = { styles: [], invented: [] };
        return { content: JSON.stringify(value), model: 'stub', finishReason: 'stop', truncated: false };
    };
    const invalidWorkspace = await W.generateAiWorkspace(CONTEXT);
    check('workspace-malformed-packaging-invalid',
        invalidWorkspace.ok === false && invalidWorkspace.code === 'ai-stage-invalid' &&
        invalidWorkspace.stage === 'thumbnail_template',
        String(invalidWorkspace.code) + '/' + String(invalidWorkspace.stage) + ' :: ' + String(invalidWorkspace.error));
    const badWorkspace = workspaceFromAi();
    badWorkspace.thumbnail_template.packaging = { styles: [], invented: [] };
    const badResult = await Engine.dispatch('channel-research-start', Object.assign({}, CONTEXT, {
        source: SOURCE, aiWorkspace: badWorkspace, force: true,
    }));
    check('engine-malformed-packaging-invalid',
        badResult.ok === false && badResult.code === 'ai-stage-invalid' &&
        badResult.stage === 'thumbnail_template',
        String(badResult.code) + '/' + String(badResult.stage));

    // ---- ROUND 63: partial picks, fallback caching, no-Flow status, LRU ----
    installGenerator('ok');

    // A valid shelf may hold a single proven style, which yields only two
    // picks. Flow must still run instead of waiting for a third variant.
    await setCache({});
    await clearShelf();
    packagingOverride = (base) => Object.assign({}, base, { styles: base.styles.slice(0, 1) });
    const partialCallsBefore = generatorCalls.length;
    const partial = await analyze();
    const partialTask = sampleTasks(current()).slice(-1)[0];
    check('partial-picks-analyze-ok', partial.ok === true, partial.code || 'ok');
    check('partial-picks-generator-called',
        generatorCalls.length === partialCallsBefore + 1 &&
        ((generatorCalls[generatorCalls.length - 1] || {}).items || []).length === 2,
        'items=' + (((generatorCalls[generatorCalls.length - 1] || {}).items || []).length));
    check('partial-picks-samples-two',
        !!partialTask && partialTask.status === 'done' && partialTask.completed === 2 &&
        ((current().packagingShelf.samples || {}).items || []).length === 2,
        'status=' + (partialTask && partialTask.status) + ' completed=' + (partialTask && partialTask.completed));
    check('prompt-source-recorded',
        !!partialTask && partialTask.variants.every(v =>
            ['template', 'ai', 'cache', 'fallback'].indexOf(v.prompt_source) >= 0) &&
        partialTask.variants.some(v => v.prompt_source === 'ai'),
        JSON.stringify((partialTask && partialTask.variants || []).map(v => v.prompt_source)));

    // A deterministic fallback prompt must never be cached: a cached entry wins
    // over a fresh AI hint, so caching the fallback would shadow it forever.
    packagingOverride = null;
    await setCache({});
    packagingOverride = (base) => Object.assign({}, base, { written: [] });
    const fallbackRun = await analyze();
    check('fallback-run-ok', fallbackRun.ok === true, fallbackRun.code || 'ok');
    check('fallback-prompt-not-cached', cacheKeys().length === 0, 'keys=' + cacheKeys().length);
    const fallbackPrompt = (((generatorCalls[generatorCalls.length - 1] || {}).items || [])
        .filter(item => item.kind === 'invented')[0] || {}).prompt || '';
    check('fallback-prompt-used', fallbackPrompt.indexOf('METHOD:') >= 0, String(fallbackPrompt).slice(0, 60));
    packagingOverride = null;
    await analyze();
    check('ai-prompt-cached-after-fallback-run', cacheKeys().length === 1, 'keys=' + cacheKeys().length);

    // No Flow account: prompts are valid, so nothing failed and the cache stays.
    Engine.setThumbnailImageGenerator(null);
    const keysBeforeNoFlow = cacheKeys().length;
    const noFlow = await analyze();
    const noFlowTask = sampleTasks(current()).slice(-1)[0];
    check('no-flow-analyze-ok', noFlow.ok === true, noFlow.code || 'ok');
    check('no-flow-variants-pending-not-failed',
        !!noFlowTask && noFlowTask.status === 'needs-flow' &&
        noFlowTask.variants.every(v => v.status === 'needs-flow' && !v.error),
        JSON.stringify((noFlowTask && noFlowTask.variants || []).map(v => v.status + ':' + (v.error || ''))));
    check('no-flow-cache-preserved',
        keysBeforeNoFlow === 1 && cacheKeys().length === 1,
        'before=' + keysBeforeNoFlow + ' after=' + cacheKeys().length);

    // A real Flow account outage comes back as ok:false from the installed
    // generator, not as a missing generator: same rules must apply.
    installGenerator('notconnected');
    const keysBeforeOutage = cacheKeys().length;
    const outage = await analyze();
    const outageTask = sampleTasks(current()).slice(-1)[0];
    check('flow-outage-analyze-ok', outage.ok === true, outage.code || 'ok');
    check('flow-outage-task-needs-flow',
        !!outageTask && outageTask.status === 'needs-flow' &&
        /not connected/i.test(outageTask.message),
        'status=' + (outageTask && outageTask.status) + ' msg=' + (outageTask && outageTask.message));
    check('flow-outage-variants-pending',
        !!outageTask && outageTask.variants.every(v => v.status === 'needs-flow' && !v.error),
        JSON.stringify((outageTask && outageTask.variants || []).map(v => v.status)));
    check('flow-outage-cache-preserved',
        keysBeforeOutage === 1 && cacheKeys().length === 1,
        'before=' + keysBeforeOutage + ' after=' + cacheKeys().length);

    // An approved design must drive its own sample prompt, not the channel default.
    installGenerator('ok');
    const approvedShelf = JSON.parse(JSON.stringify(current().packagingShelf || {}));
    (approvedShelf.variants || []).forEach(variant => {
        if (variant.kind === 'proven') {
            variant.template_prompt = 'APPROVED_DESIGN_MARKER thumbnail for {VIDEO_TITLE}.';
            // A real approval assigns a new template id, which must invalidate
            // any cached prompt for the previous design.
            variant.template_id = 'tpl-approved-' + variant.id;
        }
    });
    await Engine.dispatch('channels-update', {
        id: current().id, patch: { packagingShelf: approvedShelf },
    });
    check('approved-template-persists',
        ((current().packagingShelf || {}).variants || [])
            .some(variant => String(variant.template_prompt || '').indexOf('APPROVED_DESIGN_MARKER') >= 0),
        'withPrompt=' + (((current().packagingShelf || {}).variants) || [])
            .filter(variant => variant.template_prompt).length);
    await analyze();
    const approvedPrompts = ((generatorCalls[generatorCalls.length - 1] || {}).items || [])
        .map(item => item.prompt);
    check('approved-template-id-survives-rederive',
        ((current().packagingShelf || {}).variants || [])
            .some(variant => String(variant.template_id || '').indexOf('tpl-approved-') === 0),
        JSON.stringify((((current().packagingShelf || {}).variants) || [])
            .map(variant => variant.template_id)));
    check('approved-template-drives-sample',
        approvedPrompts.some(prompt => prompt.indexOf('APPROVED_DESIGN_MARKER') >= 0),
        'markers=' + approvedPrompts.filter(prompt => prompt.indexOf('APPROVED_DESIGN_MARKER') >= 0).length);

    // A thrown renderer error must reach the task message, not vanish.
    installGenerator('throw');
    const keysBeforeThrow = cacheKeys().length;
    const thrown = await analyze();
    const throwTask = sampleTasks(current()).slice(-1)[0];
    check('flow-throw-analyze-ok', thrown.ok === true, thrown.code || 'ok');
    check('flow-throw-message-kept',
        !!throwTask && throwTask.status === 'needs-flow' && /crashed/i.test(throwTask.message),
        'status=' + (throwTask && throwTask.status) + ' msg=' + (throwTask && throwTask.message));
    check('flow-throw-cache-preserved',
        keysBeforeThrow === cacheKeys().length,
        'before=' + keysBeforeThrow + ' after=' + cacheKeys().length);

    // LRU: a reused cache key must move to the newest position, otherwise the
    // next write evicts the entry that was just used.
    installGenerator('ok');
    await analyze();
    const reusedKey = cacheKeys()[cacheKeys().length - 1];
    const seeded = {};
    seeded[reusedKey] = current().thumbnail_test_written_prompts[reusedKey];
    for (let i = 0; i < 19; i++) {
        seeded['seed' + String(i).padStart(2, '0')] = {
            title: 'T' + i, summary: 'S', created_at: '2026-01-01',
            items: [{ name: 'A', kind: 'invented', prompt: 'P' + i, design_note: 'D', rank: 1, reason: 'R' }],
        };
    }
    await setCache(seeded);
    check('cache-seeded-twenty', cacheKeys().length === 20, 'keys=' + cacheKeys().length);
    await analyze();
    const bumped = {};
    cacheKeys().forEach(key => { bumped[key] = current().thumbnail_test_written_prompts[key]; });
    bumped.seed99 = {
        title: 'T', summary: 'S', created_at: '2026-01-01',
        items: [{ name: 'A', kind: 'invented', prompt: 'P99', design_note: 'D', rank: 1, reason: 'R' }],
    };
    await setCache(bumped);
    check('cache-lru-keeps-reused-key',
        !!current().thumbnail_test_written_prompts[reusedKey] &&
        !current().thumbnail_test_written_prompts.seed00,
        'keys=' + cacheKeys().length + ' hasReused=' + !!current().thumbnail_test_written_prompts[reusedKey]);

    // ---- ROUND 63: disabled variants must not create empty tasks ----
    installGenerator('ok');
    const disabledShelf = JSON.parse(JSON.stringify(current().packagingShelf || {}));
    (disabledShelf.variants || []).forEach(variant => { variant.enabled = false; });
    await Engine.dispatch('channels-update', { id: current().id, patch: { packagingShelf: disabledShelf } });
    const tasksBeforeDisabled = sampleTasks(current()).length;
    const callsBeforeDisabled = generatorCalls.length;
    const disabledRun = await analyze();
    check('all-disabled-analyze-ok', disabledRun.ok === true, disabledRun.code || 'ok');
    check('all-disabled-no-task-and-no-flow',
        sampleTasks(current()).length === tasksBeforeDisabled &&
        generatorCalls.length === callsBeforeDisabled,
        'tasks=' + sampleTasks(current()).length + ' calls=' + generatorCalls.length);
    check('all-disabled-keeps-shelf',
        ((current().packagingShelf || {}).variants || []).length === (disabledShelf.variants || []).length,
        'variants=' + (((current().packagingShelf || {}).variants) || []).length);

    // ---- ROUND 63: approval conversion through the reference prompt ----
    // The IPC handler lives in main.js, which needs Electron; assert its
    // contract statically so a refactor cannot silently drop it.
    const mainSrc = fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8');
    check('approval-action-handled-in-main',
        mainSrc.indexOf("name === 'thumbnail-variant-approve'") >= 0 &&
        mainSrc.indexOf('convertVariantToTemplate(variant, { historyEntry, channelBrief })') >= 0,
        'handler');
    check('approval-action-before-research-enrichment',
        mainSrc.indexOf("name === 'thumbnail-variant-approve'") <
        mainSrc.indexOf('let enriched = null;'), 'order');
    check('approval-action-typed-failures',
        mainSrc.indexOf("code: 'invalid-approval'") >= 0 &&
        mainSrc.indexOf("code: 'channel-not-found'") >= 0 &&
        mainSrc.indexOf("code: 'variant-not-found'") >= 0, 'codes');
    check('approval-action-no-new-ipc',
        (mainSrc.match(/ipcMain\.handle\('autopilot/g) || []).length === 2,
        'handles=' + (mainSrc.match(/ipcMain\.handle\('autopilot/g) || []).length);
    // A model outage must not surface as a failed approval toast.
    check('approval-failure-not-an-error',
        mainSrc.indexOf('ok: true, converted: false') >= 0, 'fallback shape');

    const approvalVariant = {
        name: 'Single Word Verdict', summary: 'One decisive word dominates a quiet scene.',
        method: 'Place one bold word centre-left; keep the background minimal.',
        history: [{ video_title: 'A', video_summary: 'B', design_note: 'D', prompt: 'P' }],
    };
    let approvalArgs = null;
    AG.chatCompletion = async (args) => {
        approvalArgs = args;
        return { content: JSON.stringify({
            name: 'Verdict System', summary: 'Reusable verdict packaging.',
            template: { layout: 'word left, subject right', text_style: 'condensed caps',
                max_words: 99, palette: ['red', 'black'], avoid: ['crowded frame'] },
        }), model: 'stub', finishReason: 'stop', truncated: false };
    };
    const converted = await W.convertVariantToTemplate(approvalVariant, { channelBrief: 'brief' });
    check('approval-convert-ok',
        converted.ok === true && converted.name === 'Verdict System' &&
        converted.template.layout === 'word left, subject right',
        JSON.stringify({ ok: converted.ok, name: converted.name, code: converted.code }));
    check('approval-convert-clamps-max-words', converted.ok === true && converted.template.max_words === 20,
        'max_words=' + (converted.ok && converted.template.max_words));
    check('approval-convert-forces-badge-rule',
        converted.ok === true && converted.template.avoid.some(x => /time-?stamp|duration badge/i.test(x)),
        JSON.stringify(converted.ok && converted.template.avoid));
    const approvalText = (approvalArgs && (approvalArgs.messages || [])
        .map(m => m.content || '').join('\n')) || '';
    check('approval-prompt-contract',
        approvalText.indexOf('STAGE:thumbnail_template') >= 0 &&
        approvalText.indexOf('Answer with ONLY a JSON object') >= 0 &&
        approvalText.indexOf(TTI.NO_TIMESTAMP_RULE) >= 0 &&
        approvalText.indexOf('Single Word Verdict') >= 0,
        approvalText.slice(0, 60));

    AG.chatCompletion = async () => ({ content: 'not json at all', model: 'stub', truncated: false });
    const badJson = await W.convertVariantToTemplate(approvalVariant, {});
    check('approval-convert-invalid-json', badJson.ok === false && badJson.code === 'ai-invalid-json',
        String(badJson.code));
    AG.chatCompletion = async () => ({
        content: '{"name":"x","summary":"y","template":{}}', model: 'stub', truncated: false });
    const noFields = await W.convertVariantToTemplate(approvalVariant, {});
    check('approval-convert-needs-layout', noFields.ok === false && noFields.code === 'ai-stage-invalid',
        String(noFields.code));
    AG.chatCompletion = async () => { const err = new Error('boom transport'); err.code = 'AG_LOCATION'; throw err; };
    const failed = await W.convertVariantToTemplate(approvalVariant, {});
    check('approval-convert-typed-error',
        failed.ok === false && failed.code === 'AG_LOCATION' && !/boom/.test(failed.error),
        String(failed.code) + ' :: ' + String(failed.error));
    const noVariant = await W.convertVariantToTemplate({}, {});
    check('approval-convert-needs-variant', noVariant.ok === false && noVariant.code === 'ai-stage-invalid',
        String(noVariant.code));

    AG.chatCompletion = originalChat;
    Engine.setThumbnailImageGenerator(null);
    try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (_) {}
    console.log('---');
    console.log('THUMBNAIL VARIANTS E2E pass=' + pass + ' fail=' + fail);
    process.exit(fail ? 1 : 0);
})().catch((err) => {
    AG.chatCompletion = originalChat;
    try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (_) {}
    console.error('E2E ERROR ' + (err && err.stack || err));
    process.exit(1);
});
