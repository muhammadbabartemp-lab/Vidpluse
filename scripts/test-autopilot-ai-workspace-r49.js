'use strict';
/** ROUND 49 fast regression gate: AI workspace, no fallback, no copied ideas. */
const fs = require('fs');
const os = require('os');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-r49-gate-'));
process.env.VIDPULSE_SETTINGS_DIR = TMP;

const AG = require(path.join(ROOT, 'src', 'engine', 'antigravityManager.js'));
const W = require(path.join(ROOT, 'src', 'engine', 'autopilotAiWorkspace.js'));
const Engine = require(path.join(ROOT, 'src', 'engine', 'autopilotEngine.js'));
const originalChat = AG.chatCompletion;

let pass = 0, fail = 0;
function check(name, ok, detail) {
    if (ok) { pass++; console.log('PASS ' + name + (detail ? ' — ' + detail : '')); }
    else { fail++; console.log('FAIL ' + name + (detail ? ' — ' + detail : '')); }
}
function read(rel) { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); }

const main = read('main.js');
const api = read('src/engine/youtubeDataApi.js');
const engineSrc = read('src/engine/autopilotEngine.js');
const store = read('src/engine/autopilotStore.js');
const home = read('src/app/assets/js/ap-home.js');
const researchUi = read('src/app/assets/js/ap-research.js');
const shell = read('src/app/assets/js/autopilot-v2.js');
check('main-uses-key-transcript-context', /fetchResearchContext\(/.test(main));
check('main-uses-antigravity-workspace', /generateAiWorkspace/.test(main) && /autopilotAiWorkspace/.test(main));
check('api-fetches-real-captions', /fetchTranscriptsWithYtDlp/.test(api) && /yt-dlp-vtt/.test(api));
check('engine-contains-ai-stage-builders', /buildAiIdeas/.test(engineSrc) && /applyAiChannelPlan/.test(engineSrc) && /ai-workspace-incomplete/.test(engineSrc));
check('store-preserves-channel-plan', /channelPlan/.test(store));
check('ui-targets-analyzed-channel', /home-analyze-open/.test(home) && /data-id/.test(home) && /selectedId/.test(shell));
check('research-analyze-runs-full-chain', /full:\s*true/.test(researchUi) && /p\.full/.test(engineSrc));
check('refresh-skips-ai-in-main', /wantsAi = action !== 'channels-research'/.test(main) &&
    !/wantsAi = name !== 'channels-research'/.test(main));
check('main-reads-engine-state-shape', /stateResult && stateResult\.state \? stateResult\.state : stateResult/.test(main));
check('identity-based-dedup', /byIdentity/.test(engineSrc));

const IDENTITY = { id: 'UCgate1234567890123456', title: 'Gate Channel', handle: '@gatechannel', description: 'test' };
const VIDEOS = [
    { id: 'gate1', title: 'Competitor Upload One' },
    { id: 'gate2', title: 'Competitor Upload Two' },
    { id: 'gate3', title: 'Competitor Upload Three' },
];
const TRANSCRIPTS = VIDEOS.map((v, i) => ({ id: 'tr-' + v.id, videoId: v.id, title: v.title,
    text: 'Real caption evidence ' + (i + 1) + '. '.repeat(120), status: 'ready', source: 'yt-dlp-vtt' }));
const CONTEXT = { ok: true, channelIdentity: IDENTITY, recentVideos: VIDEOS, transcripts: TRANSCRIPTS };

function goodStage(stage) {
    if (stage === 'research') return { brief: 'AI research brief '.repeat(5), topics: ['climb', 'risk', 'decision'],
        audience: { tone: 'tense', primary: 'climbers' }, hookPatterns: ['one decision'], opportunities: ['risk breakdown'], confidence: 88 };
    if (stage === 'script_template') return { prompt: 'Hook: {hook}. Explain {topic} for {audience}. End with {cta}. '.repeat(2),
        script: 'One decision defines the climb. '.repeat(8), style: 'documentary', structure: 'hook → evidence → payoff' };
    if (stage === 'video_ideas') return { ideas: [
        ['Why Climbers Turn Back', 'Analyze the signals that change a summit decision.'],
        ['Inside a High Altitude Rescue', 'Break down a real rescue sequence.'],
        ['The Oxygen Threshold Explained', 'Explain the physiology behind the choice.'],
        ['What Weather Windows Really Mean', 'Read the forecast like a climber.'],
        ['How Teams Choose the Final Camp', 'Map the route decision from camp.'],
        ['When Experience Becomes Caution', 'Study a veteran turnaround.'],
    ].map(([title, summary]) => ({ title, summary, rationale: 'generated', sourceVideoIds: ['gate1'] })) };
    if (stage === 'metadata') return { title: 'The Climbing Decision', description: 'Original metadata generated from research. '.repeat(3),
        tags: ['climb', 'risk', 'decision', 'mountain', 'safety'], audience: 'climbers', formattingRules: 'short paragraphs' };
    if (stage === 'thumbnail_template') return { promptTemplate: 'Cinematic thumbnail for {VIDEO_TITLE}. Show {SPECIFIC_QUOTATIONS}. Max {MAX_WORDS}. '.repeat(2),
        headlinePattern: 'ONE DECISION', sublinePattern: 'CHANGED ALL', style: 'high contrast', maxWords: 4, observedPatterns: ['altitude'],
        packaging: {
            styles: [
                { name: 'Altitude Closeup', summary: 'A tight subject with a high-contrast overlay.', source: 1,
                  template: { layout: 'subject left, bold text right', text_style: 'condensed caps',
                    palette: ['black', 'orange'], composition_rules: ['rule of thirds'],
                    visual_motifs: ['ridge line'], emotional_signal: 'urgency', lighting: 'hard side light',
                    background: 'storm sky', mobile_readability: ['four words max'], avoid: ['crowded frame'], max_words: 4 } },
                { name: 'Cold Open Evidence', summary: 'A wide evidence frame with a short verdict.', source: 2,
                  template: { layout: 'centred subject', text_style: 'bold sans', palette: ['white', 'navy'],
                    composition_rules: [' centred focal point'], visual_motifs: ['map pin'],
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
            written: [{ name: 'Single Word Verdict', prompt: 'Original 16:9 thumbnail for {VIDEO_TITLE}. ' +
                'Bold readable text. {VIDEO_SUMMARY}',
                design_note: 'One decisive word over a quiet, high-contrast scene.' }],
            ranking: [{ name: 'Altitude Closeup', rank: 2, reason: 'strong niche fit' },
                      { name: 'Single Word Verdict', rank: 1, reason: 'best feed contrast' }],
        } };
    return { name: 'Summit Decisions', description: 'An original documentary channel plan. '.repeat(3),
        logoPrompt: 'ridge icon', bannerPrompt: 'wide ridge', angles: [{ name: 'Decision Lab', kind: 'micro' }],
        handleHint: 'summitdecisions', rationale: 'generated' };
}
function stageOf(args) {
    const text = (args.messages || []).map(m => m.content || '').join('\n');
    const m = text.match(/STAGE:([a-z_]+)/);
    return m ? m[1] : 'unknown';
}
function stubGood() {
    AG.chatCompletion = async (args) => ({ content: JSON.stringify(goodStage(stageOf(args))),
        model: 'stub', usage: null, finishReason: 'stop', truncated: false });
}

(async () => {
    AG.chatCompletion = async () => {
        const e = new Error('capacity'); e.code = 'AG_CAPACITY'; throw e;
    };
    const failed = await W.generateAiWorkspace(CONTEXT);
    check('ai-failure-is-typed', failed.ok === false && failed.code === 'AG_CAPACITY', failed.code || 'ok');

    AG.chatCompletion = async (args) => {
        const stage = stageOf(args);
        const value = goodStage(stage);
        if (stage === 'video_ideas') value.ideas[0].title = VIDEOS[0].title;
        return { content: JSON.stringify(value), model: 'stub', finishReason: 'stop', truncated: false };
    };
    const copied = await W.generateAiWorkspace(CONTEXT);
    check('copied-competitor-idea-rejected', copied.ok === false && copied.code === 'ai-stage-invalid',
        copied.code || 'ok');

    stubGood();
    const generated = await W.generateAiWorkspace(CONTEXT);
    check('generated-workspace-ok', generated.ok === true && generated.workspace.video_ideas.ideas.length === 6,
        generated.code || 'ok');
    const seenStages = [];
    AG.chatCompletion = async (args) => {
        const stage = stageOf(args);
        seenStages.push({ stage, text: (args.messages || []).map((m) => m.content || '').join('\n') });
        return { content: JSON.stringify(goodStage(stage)), model: 'stub', finishReason: 'stop', truncated: false };
    };
    const briefed = await W.generateAiWorkspace(Object.assign({}, CONTEXT, {
        metadataBrief: {
            promptInstructions: 'SAVED PROMPT {VIDEO_TITLE}',
            descriptionTemplate: 'SAVED DESC {VIDEO_SUMMARY}',
            tags: ['climb', 'risk'],
            formattingRules: 'KEEP SHORT',
            oneOff: { title: 'One video', summary: 'A script' }
        }
    }));
    check('metadata-brief-reaches-only-metadata-stage', briefed.ok === true &&
        seenStages.filter((s) => s.stage === 'metadata' && s.text.indexOf('SAVED PROMPT') >= 0).length === 1 &&
        !seenStages.some((s) => s.stage !== 'metadata' && s.text.indexOf('SAVED PROMPT') >= 0),
        'stage=' + seenStages.length);
    stubGood();
    const TTI = require(path.join(ROOT, 'src', 'app', 'assets', 'js', 'thumbnail-template-intelligence.js'));
    const packaging = (generated.workspace && generated.workspace.thumbnail_template || {}).packaging || {};
    check('packaging-styles-and-invented-bounded',
        (packaging.styles || []).length >= 1 && (packaging.styles || []).length <= 6 &&
        (packaging.invented || []).length >= 2 && (packaging.invented || []).length <= 6,
        'styles=' + (packaging.styles || []).length + ' invented=' + (packaging.invented || []).length);
    check('packaging-no-timestamp-rule',
        (packaging.styles || []).length > 0 && packaging.styles.every(s =>
            Array.isArray(s.template.avoid) && s.template.avoid.indexOf(TTI.NO_TIMESTAMP_RULE) >= 0),
        'rule=' + String(TTI.NO_TIMESTAMP_RULE).slice(0, 24));
    const result = await Engine.dispatch('channel-research-start', Object.assign({}, CONTEXT,
        { source: 'https://www.youtube.com/@alex_lastclimb/', aiWorkspace: generated.workspace, force: true }));
    check('engine-accepts-ai-workspace', result.ok === true, result.code || result.message || 'ok');
    const metaStage = (result.stages || []).find((s) => s.key === 'metadata');
    check('engine-metadata-stage-complete', !!metaStage && metaStage.status === 'complete',
        metaStage ? metaStage.status : 'missing');    const channel = (Engine.getState().channels || [])[0] || {};
    check('engine-persists-original-ideas', (channel.ideas || []).length === 6 &&
        (channel.ideas || []).every(i => i.source === 'antigravity-ai') &&
        !(channel.ideas || []).some(i => VIDEOS.some(v => v.title === i.title)),
        JSON.stringify((channel.ideas || []).map(i => i.title).slice(0, 2)));
    check('engine-persists-ai-plan', !!channel.channelPlan && channel.brand.name === 'Summit Decisions',
        channel.brand && channel.brand.name);
    check('engine-persists-real-transcripts', (channel.transcripts || []).length === 3 &&
        (channel.transcripts || []).every(t => t.status === 'ready' && t.source === 'yt-dlp-vtt'),
        String((channel.transcripts || []).length));
    check('engine-one-row', (Engine.getState().channels || []).length === 1,
        String((Engine.getState().channels || []).length));

    const enginePath = require.resolve(path.join(ROOT, 'src', 'engine', 'autopilotEngine.js'));
    delete require.cache[enginePath];
    const EngineReloaded = require(enginePath);
    const persisted = (EngineReloaded.getState().channels || [])[0] || {};
    check('reload-preserves-ai-metadata', !!persisted.metadata &&
        persisted.metadata.title === 'The Climbing Decision' &&
        (persisted.metadata.tags || []).length === 5 && !!persisted.metadata.quality,
        String(persisted.metadata && persisted.metadata.title));
    check('reload-preserves-ai-workspace', !!persisted.channelPlan &&
        (persisted.ideas || []).length === 6 &&
        (persisted.transcripts || []).every(t => t.status === 'ready') &&
        String((persisted.research || [])[0] && (persisted.research || [])[0].generatedBy) === 'antigravity',
        'plan=' + !!(persisted.channelPlan) + ' ideas=' + (persisted.ideas || []).length);

    AG.chatCompletion = originalChat;
    try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (_) {}
    console.log('---');
    console.log('R49 REGRESSION CHECKS pass=' + pass + ' fail=' + fail);
    process.exit(fail ? 1 : 0);
})().catch((e) => { AG.chatCompletion = originalChat; console.error('GATE ERROR ' + (e && e.stack || e)); process.exit(1); });
