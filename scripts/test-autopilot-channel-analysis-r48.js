'use strict';
/**
 * ROUND 48 regression gate (fast, no GUI): fails if instant fake analysis or
 * duplicate channel rows return. Updated to supply the real production-shaped
 * AI workspace and yt-dlp captions required by the current Analyze chain.
 * Run: node scripts/test-autopilot-channel-analysis-r48.js
 */
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-r48-gate-'));
process.env.VIDPULSE_SETTINGS_DIR = TMP;
const AG = require(path.join(ROOT, 'src', 'engine', 'antigravityManager.js'));
const W = require(path.join(ROOT, 'src', 'engine', 'autopilotAiWorkspace.js'));
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

let pass = 0, fail = 0;
function check(name, ok, detail) {
    if (ok) { pass++; console.log('PASS ' + name); }
    else { fail++; console.log('FAIL ' + name + (detail ? ' — ' + detail : '')); }
}

const main = read('main.js');
const engine = read('src/engine/autopilotEngine.js');
const api = read('src/engine/youtubeDataApi.js');
const generator = read('src/engine/autopilotContentGenerator.js');
const pattern = read('src/engine/competitorPatternEngine.js');

check('main-awaits-data-api-enrichment', /autopilotEnrichResearch\(name, payload/.test(main) &&
    /youtubeDataApi\.fetchResearchContext(WithTranscripts)?\(\s*source,\s*apiKey,\s*videoLimit\s*\)/.test(main));
check('cached-research-not-broken', /sourcePayload\.force !== true && \(found\.research \|\| \[\]\)\.length/.test(main));
check('enrichment-errors-sanitized', /research-enrichment-failed/.test(main));
check('api-exposes-research-context', /async function fetchResearchContext/.test(api) &&
    /module\.exports = \{[^}]*fetchResearchContext/.test(api));
check('api-decodes-html-entities', /function decodeText/.test(api) && /decodeText\(snippet\.title\)/.test(api));
check('engine-fails-on-lookup-error', /p\.lookupFailure/.test(engine) && /throw chainError/.test(engine));
check('engine-uses-api-research', /buildResearch\(channel, force, researchContext\)/.test(engine) &&
    /sourceType: 'youtube-data-api'/.test(engine));
check('engine-dedups-source', /analyzeSourceKey\(source\)/.test(engine) &&
    /const existing = key/.test(engine));
check('no-persisted-child-row-in-chain', /buildChainChildDraft\(channel, false\)/.test(engine) &&
    !/buildChainChildDraft\(channel\);/.test(engine));
check('host-aware-dedup', /function analyzeSourceKey/.test(engine) &&
    /analyzeSourceKey\(channelSource\(c\)\) === key/.test(engine));
check('generator-uses-api-cases', /function apiCases/.test(generator) &&
    /buildIdeas\(pattern, channelId, competitorTitles, cases\)/.test(generator));
check('pattern-accepts-derived-cases', /function generateIdeas\(pattern, count, cases\)/.test(pattern) &&
    /idea\.dataBacked/.test(pattern));
check('analyze-stage-list-contains-metadata', /key:\s*['"]metadata['"]/.test(main) &&
    /currentStage = 'metadata'/.test(engine));

const TRANSCRIPTS = [
    { id: 'tr-gate1', videoId: 'gate1', title: 'First real upload about climbing',
      text: 'Real caption evidence one. '.repeat(40), status: 'ready', source: 'yt-dlp-vtt' },
    { id: 'tr-gate2', videoId: 'gate2', title: 'Second real upload about training',
      text: 'Real caption evidence two. '.repeat(40), status: 'ready', source: 'yt-dlp-vtt' },
    { id: 'tr-gate3', videoId: 'gate3', title: 'Third real upload about the summit',
      text: 'Real caption evidence three. '.repeat(40), status: 'ready', source: 'yt-dlp-vtt' }
];
function stageOf(args) {
    const text = (args.messages || []).map((m) => m.content || '').join('\n');
    const m = text.match(/STAGE:([a-z_]+)/);
    return m ? m[1] : '';
}
function goodStage(stage) {
    if (stage === 'research') return { brief: 'AI research brief '.repeat(5),
        topics: ['climb', 'risk', 'decision'], audience: { tone: 'tense', primary: 'climbers' },
        hookPatterns: ['one decision'], opportunities: ['risk breakdown'], confidence: 88 };
    if (stage === 'script_template') return { prompt: 'Hook: {hook}. Explain {topic} for {audience}. End with {cta}. '.repeat(2),
        script: 'One decision defines the climb. '.repeat(8), style: 'documentary', structure: 'hook → evidence → payoff' };
    if (stage === 'video_ideas') return { ideas: [
        ['Why Climbers Turn Back', 'Analyze the signals that change a summit decision.'],
        ['Inside a High Altitude Rescue', 'Break down a real rescue sequence.'],
        ['The Oxygen Threshold Explained', 'Explain the physiology behind the choice.'],
        ['What Weather Windows Really Mean', 'Read the forecast like a climber.'],
        ['How Teams Choose the Final Camp', 'Map the route decision from camp.'],
        ['When Experience Becomes Caution', 'Study a veteran turnaround.']
    ].map(([title, summary]) => ({ title, summary, rationale: 'generated', sourceVideoIds: ['gate1'] })) };
    if (stage === 'metadata') return { title: 'The Gate Test Full Story',
        description: 'Original metadata generated from research. '.repeat(3),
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
    return { name: 'Gate Test Decisions', description: 'An original documentary channel plan. '.repeat(3),
        logoPrompt: 'ridge icon', bannerPrompt: 'wide ridge', angles: [{ name: 'Decision Lab', kind: 'micro' }],
        handleHint: 'gatetestdecisions', rationale: 'generated' };
}
function stubGood() {
    AG.chatCompletion = async (args) => ({ content: JSON.stringify(goodStage(stageOf(args))),
        model: 'stub', finishReason: 'stop', truncated: false });
}

(async () => {
    const E = require(path.join(ROOT, 'src/engine/autopilotEngine.js'));
    const G = require(path.join(ROOT, 'src/engine/autopilotContentGenerator.js'));
    const identity = { id: 'UCgateTest12345678901', title: 'Gate Test Channel', handle: '@gatetest',
        description: 'Gate test', subscribers: '10', videoCount: '2', thumbnail: '', publishedAt: '2020-01-01' };
    const recentVideos = [
        { id: 'gate1', title: 'First real upload about climbing', publishedAt: '2026-11-01', thumbnail: '' },
        { id: 'gate2', title: 'Second real upload about training', publishedAt: '2026-11-02', thumbnail: '' },
        { id: 'gate3', title: 'Third real upload about the summit', publishedAt: '2026-11-03', thumbnail: '' },
    ];
    stubGood();
    const generated = await W.generateAiWorkspace({ ok: true, channelIdentity: identity, recentVideos, transcripts: TRANSCRIPTS });
    check('ai-workspace-generated', generated.ok === true, generated.code || generated.message || 'ok');
    const payload = { source: 'https://www.youtube.com/@gatetest/', channelIdentity: identity,
        recentVideos, transcripts: TRANSCRIPTS, aiWorkspace: generated.workspace };
    const first = await E.dispatch('channel-research-start', payload);
    check('first-analyze-succeeds', !!(first && first.ok), first && (first.code || first.message || ''));
    const one = first && first.channel;
    check('first-creates-one-channel', (E.getState().channels || []).length === 1);
    check('no-child-channel', !(one && (one.children || []).length));
    const research = one && (one.research || [])[0];
    check('research-marked-api', !!research && research.sourceType === 'youtube-data-api');
    const metaRow = first && (first.stages || []).find((s) => s.key === 'metadata');
    check('metadata-stage-complete', !!metaRow && metaRow.status === 'complete', metaRow && metaRow.status);
    check('metadata-result-persisted', !!(one && one.metadata && one.metadata.title === 'The Gate Test Full Story'),
        one && one.metadata && one.metadata.title);
    const bundle = G.generateBundle({ id: one && one.id, name: identity.title,
        research: [{ videos: recentVideos, topics: ['climbing'] }] },
        { channelName: identity.title, channelIdentity: identity, recentVideos });
    check('ideas-come-from-real-uploads', bundle.ideas.length === 3 &&
        bundle.ideas.every((idea) => recentVideos.some((v) => v.title === idea.title)),
        JSON.stringify(bundle.ideas.map((i) => i.title)));
    check('quality-passes', bundle.quality.passed === true && bundle.quality.score === 100);
    const second = await E.dispatch('channel-research-start', payload);
    check('repeat-analyze-dedupes', !!(second && second.ok) && (E.getState().channels || []).length === 1,
        second && (second.code || second.message || ''));
    check('repeat-reuses-id', !!(one && second) && String(second.channel.id) === String(one.id));

    console.log('---');
    console.log('PASS ' + pass + ' / FAIL ' + fail);
    try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (_) { /* best effort */ }
    process.exit(fail ? 1 : 0);
})().catch((err) => { console.error('GATE ERROR ' + (err && err.stack || err)); process.exit(1); });