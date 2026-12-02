'use strict';
/**
 * ROUND 49 reproduction + verification: full AI-generated Autopilot workspace.
 *
 * Real Electron harness. ELECTRON_RUN_AS_NODE must be unset.
 *   env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron scripts/repro-autopilot-ai-workspace-r49.js
 *
 * Legacy contract emulation (ROUND 48 behavior; must FAIL the new checks):
 *   R49_LEGACY=1 env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron scripts/repro-autopilot-ai-workspace-r49.js
 *
 * Local mode uses a stubbed YouTube Data API, stubbed public captions and a
 * stubbed Antigravity chatCompletion. No API key or OAuth token is logged.
 */
if (process.env.ELECTRON_RUN_AS_NODE) {
    console.error('FAIL harness requires real Electron: unset ELECTRON_RUN_AS_NODE first.');
    process.exit(1);
}
const http = require('http');
const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const LEGACY = process.env.R49_LEGACY === '1';
const LIVE = process.env.R49_LIVE === '1';
const APPDATA = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-r49-workspace-'));
const SETTINGS = path.join(TMP, 'settings');
const USERDATA = path.join(TMP, 'userdata');
const OUT = path.join(ROOT, 'screenshots', 'after',
    LIVE ? 'round49-live-ai-alex-lastclimb' : 'round49-ai-workspace');
[SETTINGS, USERDATA, OUT].forEach((d) => fs.mkdirSync(d, { recursive: true }));
process.env.VIDPULSE_SETTINGS_DIR = SETTINGS;
app.setName('vidpulse-ai-studio');
// Live mode reads the real encrypted YouTube key from the product profile;
// Autopilot state and evidence remain isolated.
app.setPath('userData', LIVE ? path.join(APPDATA, 'vidpulse-ai-studio') : USERDATA);
const mk = require(path.join(ROOT, 'ota', 'master-keys.js'));
mk.hook(app);

const TARGET_URL = 'https://www.youtube.com/@alex_lastclimb/';
const PRIOR_URL = 'https://www.youtube.com/@afterthecrown-j6q';
const API_DELAY_MS = 500;
const AI_DELAY_MS = 70;
const IDENTITY = {
    id: 'UCalex_lastclimbR49',
    title: 'Alex Last Climb',
    handle: '@alex_lastclimb',
    description: 'Deterministic local identity for the supplied channel URL.',
    subscribers: '42000',
    videoCount: '137',
    thumbnail: 'https://yt3.ggpht.com/qa-round49-alex',
    publishedAt: '2020-05-01T00:00:00Z'
};
const VIDEO_TITLES = [
    'These Gym Girls K2 Storm Warning',
    'Everest Summit Oxygen Decision',
    'K2 Descent Rope Team Breakdown',
    'A Climber Explains Crevasse Rescue',
    'Why Solo Climbers Turn Back',
    'The Last Camp Before the Push',
    'Altitude Sickness Symptoms Explained',
    'What A Real Summit Day Looks Like',
    'Four Sisters K2 Tribute Climb'
];

const apiCalls = [];
const aiCalls = [];
const transcriptCalls = [];
const contextCalls = [];
const qaActions = [];
const keyCalls = [];
let liveAntigravityInfo = null;
let server = null;
let apiBase = '';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function startApi() {
    server = http.createServer((req, res) => {
        const url = new URL(req.url, 'http://127.0.0.1');
        apiCalls.push({ path: url.pathname, at: new Date().toISOString() });
        res.setHeader('content-type', 'application/json');
        const respond = (body) => { res.writeHead(200); res.end(JSON.stringify(body)); };
        if (url.pathname === '/youtube/v3/channels') {
            setTimeout(() => respond({ items: [{
                id: IDENTITY.id,
                snippet: {
                    title: IDENTITY.title,
                    customUrl: IDENTITY.handle.replace('@', ''),
                    description: IDENTITY.description,
                    thumbnails: { high: { url: IDENTITY.thumbnail } },
                    publishedAt: IDENTITY.publishedAt
                },
                statistics: { subscriberCount: IDENTITY.subscribers, videoCount: IDENTITY.videoCount }
            }] }), API_DELAY_MS);
            return;
        }
        if (url.pathname === '/youtube/v3/search') {
            setTimeout(() => respond({ items: VIDEO_TITLES.map((title, i) => ({
                id: { videoId: 'r49vid' + String(i + 1).padStart(10, '0') },
                snippet: { title, publishedAt: '2026-11-2' + String((i % 8) + 1) + 'T10:00:00Z',
                    thumbnails: { medium: { url: 'https://i.ytimg.com/vi/r49/' + i + '.jpg' } } }
            })) }), 100);
            return;
        }
        res.writeHead(404); res.end('{}');
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    apiBase = 'http://127.0.0.1:' + server.address().port;
    process.env.VIDPULSE_YT_DATA_ENDPOINT = apiBase + '/youtube/v3/channels';
    process.env.VIDPULSE_YT_DATA_SEARCH_ENDPOINT = apiBase + '/youtube/v3/search';
}

const engine = require(path.join(ROOT, 'src', 'engine', 'autopilotEngine.js'));
// youtubeDataApi reads its endpoint overrides at require time, so these must
// be loaded only after startApi() has set the local endpoint environment.
let youtubeDataApi = null;
let youtubeDataApiKey = null;
let AntigravityManager = null;
const workspaceModulePath = path.join(ROOT, 'src', 'engine', 'autopilotAiWorkspace.js');
let workspaceEngine = null;
let liveKey = '';

const STAGES = ['research', 'script_template', 'video_ideas', 'metadata', 'thumbnail_template', 'channel_creation'];
function stageFromPrompt(text) {
    for (const stage of STAGES) if (String(text || '').includes('STAGE:' + stage)) return stage;
    return 'unknown';
}
function aiStubOutput(stage) {
    if (stage === 'research') return {
        brief: 'AI synthesis: the researched channel repeatedly tests judgment under altitude pressure.',
        topics: ['decision making', 'climbing safety', 'summit strategy'],
        audience: { tone: 'tense and practical', primary: 'armchair climbers' },
        hookPatterns: ['one decision changed everything'],
        opportunities: ['decision breakdowns', 'rescue anatomy'],
        confidence: 91
    };
    if (stage === 'script_template') return {
        prompt: 'Hook: {hook}. Explain {topic} for {audience}. Payoff first, then evidence. End with {cta}.',
        style: 'tense documentary',
        script: 'One decision changes the whole climb. {hook}. Here is what the footage really shows about {topic}. Stay for {cta}.',
        structure: 'hook → decision → evidence → payoff → CTA'
    };
    if (stage === 'video_ideas') return {
        ideas: [
            ['The Oxygen Call That Changed This Summit', 'Analyze the decision point behind a high-altitude summit attempt.'],
            ['How Teams Actually Survive a K2 Descent', 'Break down rope systems and timing under pressure.'],
            ['Why Strong Climbers Turn Back', 'Explain judgment, weather windows and risk tolerance.'],
            ['Inside a Crevasse Rescue, Step by Step', 'Turn one rescue scene into a practical mini-documentary.'],
            ['The Hour Before the Final Push', 'Reconstruct preparation, doubt and the final go or no-go call.'],
            ['What Altitude Does to Decision Making', 'Connect physiology to the choices visible in the uploads.']
        ].map(([title, summary], i) => ({ title, summary, rationale: 'Generated from researched evidence ' + (i + 1), sourceVideoIds: ['r49vid' + String(i + 1).padStart(10, '0')] }))
    };
    if (stage === 'metadata') return {
        title: 'The Climbing Decision That Changed Everything',
        description: 'An original breakdown of high-altitude judgment, grounded in the researched channel.',
        tags: ['climbing', 'decision making', 'K2', 'Everest', 'mountain safety'],
        audience: 'climbers and documentary viewers',
        formattingRules: 'Use short paragraphs and one clear question per section.'
    };
    if (stage === 'thumbnail_template') return {
        promptTemplate: 'Cinematic 16:9 thumbnail about {VIDEO_TITLE}. Show {SPECIFIC_QUOTATIONS}. Max {MAX_WORDS} words.',
        headlinePattern: 'ONE DECISION',
        sublinePattern: 'CHANGED THE CLIMB',
        style: 'high contrast documentary',
        maxWords: 4,
        observedPatterns: ['extreme altitude', 'single decisive moment']
    };
    return {
        name: 'Summit Judgment',
        description: 'A documentary channel about decisions that define high-altitude climbing.',
        logoPrompt: 'Minimal mountain ridge icon',
        bannerPrompt: 'Wide snowy ridge at dawn',
        angles: [{ name: 'Decision Lab', kind: 'micro', audience: 'climbers', market: 'documentary shorts' }],
        handleHint: 'summitjudgment',
        rationale: 'AI-generated from the researched channel and its transcript evidence.'
    };
}

// Stub only generation and caption transport; research still uses the real
// youtubeDataApi.fetchResearchContext() code path against the local API.
function installStubs() {
    youtubeDataApi.fetchTranscriptsWithYtDlp = async function (key, videos, limit) {
        transcriptCalls.push({ at: new Date().toISOString(), keyConfigured: !!key, videos: videos.length, limit });
        const rows = videos.slice(0, Math.max(1, limit || 3)).map((video, i) => ({
            id: 'tr-r49-' + i,
            videoId: video.id,
            title: video.title,
            text: 'Real caption evidence ' + (i + 1) + ' from ' + video.title + '. ' +
                'The climber explains the decision, the weather window and the outcome in detail. ' +
                'The team reviews the route, checks the oxygen supply and discusses turning back. '.repeat(3),
            language: 'en',
            status: 'ready',
            source: 'youtube-vtt-stub',
            createdAt: new Date().toISOString()
        }));
        return { ok: true, transcripts: rows, tool: 'stub' };
    };
    const originalChat = AntigravityManager.chatCompletion;
    AntigravityManager.chatCompletion = async function (args) {
        const stage = stageFromPrompt((args && args.messages || []).map(m => m && m.content).join('\n'));
        aiCalls.push({ stage, at: new Date().toISOString(), model: args && args.model || 'default',
            maxTokens: args && args.max_tokens || 0 });
        await sleep(AI_DELAY_MS);
        return { content: JSON.stringify(aiStubOutput(stage)), model: 'stub-model',
            usage: null, finishReason: 'stop', truncated: false };
    };
    return () => { AntigravityManager.chatCompletion = originalChat; };
}

/** Live mode: observe real calls without changing their behavior. */
function installLiveInstrumentation() {
    const originalChat = AntigravityManager.chatCompletion;
    AntigravityManager.chatCompletion = async function (args) {
        const stage = stageFromPrompt((args && args.messages || []).map(m => m && m.content).join('\n'));
        aiCalls.push({ stage, at: new Date().toISOString(), model: args && args.model || 'default',
            maxTokens: args && args.max_tokens || 0 });
        try { return await originalChat.call(AntigravityManager, args); }
        catch (err) {
            aiCalls[aiCalls.length - 1].failed = true;
            aiCalls[aiCalls.length - 1].code = err && err.code || 'ai-error';
            throw err;
        }
    };
    const originalTranscripts = youtubeDataApi.fetchTranscriptsWithYtDlp;
    youtubeDataApi.fetchTranscriptsWithYtDlp = async function (key, videos, limit) {
        transcriptCalls.push({ at: new Date().toISOString(), keyConfigured: !!key,
            videos: videos.length, limit, live: true });
        return originalTranscripts.call(youtubeDataApi, key, videos, limit);
    };
    return function restore() {
        AntigravityManager.chatCompletion = originalChat;
        youtubeDataApi.fetchTranscriptsWithYtDlp = originalTranscripts;
    };
}

let mainWin = null;
function recordAction(action, payload, result) {
    qaActions.push({ action, at: new Date().toISOString(),
        source: payload && (payload.source || payload.url) || '',
        hasChannelIdentity: !!(payload && payload.channelIdentity),
        transcriptCount: payload && Array.isArray(payload.transcripts) ? payload.transcripts.length : 0,
        hasAiWorkspace: !!(payload && payload.aiWorkspace),
        ok: !!(result && result.ok), code: result && result.code, message: result && result.message });
    if (mainWin && !mainWin.isDestroyed() && action === 'channel-research-start') {
        mainWin.webContents.executeJavaScript('(function(){var h=window.__r49;if(h){h.result=' +
            JSON.stringify(result) + ';h.ok=' + (result && result.ok === true ? 'true' : 'false') +
            ';h.finishedAt=Date.now();h.done=true;}return true;})()').catch(() => {});
    }
}

async function buildStubs() {
    return {
        'get-license': async () => null, 'get-auth': async () => null, 'save-auth': async () => true,
        'clear-auth': async () => true, 'save-license': async () => true, 'clear-license': async () => true,
        'get-device-id': async () => 'r49', 'local-license-activate': async () => ({}),
        'local-license-check': async () => ({}), 'local-offline-session': async () => mk.offlineSession('r49'),
        'ota-status': async () => ({}), 'ota-check': async () => ({}), 'ota-restart': async () => ({}),
        'get-install-info': async () => ({}), 'get-app-version': async () => '1.1.54',
        'get-config': async () => ({}), 'set-config': async () => ({}), 'get-system-info': async () => ({}),
        'avatars-list': async () => [], 'stock-media-keys-get': async () => ({ ok: true, keys: {} }),
        'character-lock-image-get': async () => ({ ok: true, path: '' }),
        'character-lock-image-save': async () => ({ ok: true, path: '' }),
        'character-lock-image-clear': async () => ({ ok: true }),
        'video-settings-get': async () => ({ ok: true, settings: { resolution: '1080p', fps: '30', kbps: 6000 } }),
        'video-settings-save': async () => ({ ok: true }),
        'visual-provider-prefs-get': async () => ({ ok: true, bing: true, google: true,
            web: { bing: true, google: true }, stock_images: {}, stock_videos: {} }),
        'visual-provider-prefs-save': async () => ({ ok: true }),
        'groq-key-status': async () => ({ ok: true, configured: false, masked: '' }),
        'groq-key-save': async () => ({ ok: true, configured: false, masked: '' }),
        'groq-key-test': async () => ({ ok: true, status: 'missing' }),
        'edge-voices': async () => ({}), 'tiktok-voices': async () => ({}), 'gvids-voices': async () => ({}),
        'flow-status': async () => ({ connected: false }), 'flow-accounts-list': async () => [],
        'antigravity-status': async () => ({ online: true, accountsCount: 1, accounts: [], models: [], settings: {} }),
        'antigravity-accounts': async () => [], 'tiktok-accounts-list': async () => ({ accounts: [] }),
        'gvids-accounts-list': async () => ({ accounts: [] }),
        'image-presets-list': async () => ({ ok: true, presets: [] }), 'caption-style-previews': async () => [],
        'niches-list': async () => [], 'media-search': async () => ({ results: [] }),
        'jobs-list': async () => [], 'open-external': async () => true,
        'youtube-status': async () => ({ ok: true, destinations: [], enabled: false }),
        'youtube-queue': async () => ({ ok: true, items: [] }),
        'youtube-disconnect': async () => ({ ok: true }),
        'ytc-accounts-get': async () => ({ ok: true, accounts: [] }),
        'yt-data-key-status': async () => {
            keyCalls.push({ name: 'status', at: new Date().toISOString() });
            const status = youtubeDataApiKey.status();
            return { ok: true, configured: status.configured, masked: status.masked };
        },
        'yt-data-key-test': async () => youtubeDataApi.testKey(youtubeDataApiKey.getKey()),
        'yt-data-channel-lookup': async (event, payload) =>
            youtubeDataApi.lookupChannel(payload && payload.source, youtubeDataApiKey.getKey()),
        'jobs-enqueue': async () => ({ ok: true, id: 'r49-job', jobId: 'r49-job' }),
        'autopilot-state': async () => ({ ok: true, state: engine.getState() }),
        'autopilot-action': async (event, action, payload) => {
            let finalPayload = payload || {};
            const name = String(action || '');
            if (['channel-research-start', 'research-start', 'channels-research'].includes(name)) {
                const source = String(finalPayload.source || finalPayload.url || '').trim();
                if (source) {
                    if (LEGACY) {
                        const context = await youtubeDataApi.fetchResearchContext(source,
                            LIVE ? liveKey : youtubeDataApiKey.getKey());
                        contextCalls.push({ at: new Date().toISOString(), ok: context.ok, mode: 'legacy' });
                        if (!context.ok) finalPayload = Object.assign({}, finalPayload,
                            { lookupFailure: { code: context.code, error: context.error } });
                        else finalPayload = Object.assign({}, finalPayload, context);
                    } else if (workspaceEngine) {
                        const context = await youtubeDataApi.fetchResearchContextWithTranscripts(
                            source, LIVE ? liveKey : youtubeDataApiKey.getKey(), 3);
                        contextCalls.push({ at: new Date().toISOString(), ok: context.ok, mode: 'workspace' });
                        if (!context.ok) {
                            finalPayload = Object.assign({}, finalPayload,
                                { lookupFailure: { code: context.code, error: context.error } });
                        } else {
                            const generated = await workspaceEngine.generateAiWorkspace(context);
                            if (!generated.ok) {
                                finalPayload = Object.assign({}, finalPayload,
                                    { lookupFailure: { code: generated.code, error: generated.error } });
                            } else {
                                finalPayload = Object.assign({}, finalPayload, context,
                                    { aiWorkspace: generated.workspace });
                            }
                        }
                    }
                }
            }
            const result = await engine.dispatch(action, finalPayload);
            recordAction(name, finalPayload, result);
            return result;
        },
    };
}

let pass = 0, fail = 0;
function check(name, ok, detail) {
    if (ok) { pass++; console.log('PASS ' + name + (detail ? ' — ' + detail : '')); }
    else { fail++; console.log('FAIL ' + name + (detail ? ' — ' + detail : '')); }
}
async function js(win, code) { return win.webContents.executeJavaScript(code, true); }
async function click(win, selector) {
    return js(win, '(function(){var e=document.querySelector(' + JSON.stringify(selector) +
        ');if(!e)return false;e.click();return true;})()');
}
async function waitFor(win, expression, tries) {
    for (let i = 0; i < (tries || 250); i++) {
        try { if (await js(win, expression)) return true; } catch (_) {}
        await sleep(100);
    }
    return false;
}
async function shot(win, name, shots) {
    await sleep(200);
    const png = (await win.webContents.capturePage()).toPNG();
    const magic = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const valid = png.length > 24 && png.subarray(0, magic.length).equals(magic);
    check('png-' + name, valid, valid ? png.length + ' bytes' : 'invalid');
    if (valid) { fs.writeFileSync(path.join(OUT, (LEGACY ? 'legacy-' : '') + name + '.png'), png); shots.push(name); }
}
async function typeSource(win, url) {
    return js(win, '(function(){var i=document.getElementById("ap2-home-source");if(!i)return false;' +
        'i.value=' + JSON.stringify(url) + ';i.dispatchEvent(new Event("input",{bubbles:true}));' +
        'i.dispatchEvent(new Event("change",{bubbles:true}));return true;})()');
}
function targetChannel() {
    const rows = engine.getState().channels || [];
    return rows.find(c => String(c.source || '') === TARGET_URL) || null;
}
function artifactSnapshot() {
    const c = targetChannel() || {};
    const research = (c.research || [])[0] || {};
    const transcripts = c.transcripts || [];
    return {
        id: c.id,
        name: c.name,
        source: c.source,
        stageStatus: c.automation && c.automation.status,
        stages: (c.automation && c.automation.stages || []).map(s => s.key + ':' + s.status),
        researchSourceType: research.sourceType || '',
        researchBrief: research.insights && research.insights.brief || '',
        researchVideos: (research.videos || []).map(v => v.title),
        transcripts: transcripts.map(t => ({ id: t.id, status: t.status, source: t.source, chars: String(t.text || '').length })),
        template: { prompt: String((c.template || {}).prompt || ''), script: String((c.template || {}).script || '') },
        ideas: (c.ideas || []).map(i => ({ title: i.title, source: i.source, dataBacked: !!i.dataBacked,
            rationale: i.rationale || '', score: i.score })),
        metadata: { title: String((c.metadata || {}).title || ''), description: String((c.metadata || {}).description || ''),
            tags: (c.metadata || {}).tags || [] },
        thumbnails: { headline: String((c.thumbnails || {}).headline || ''), style: String((c.thumbnails || {}).style || ''),
            prompt: String((c.thumbnailTemplate || {}).promptTemplate || (c.thumbnailPrompt || '')) },
        channelPlan: c.channelPlan || null,
        brand: c.brand || {},
        niche: c.niche || {},
        angles: c.angles || [],
        children: (c.children || []).map(x => x.id)
    };
}

/** CLIProxyAPI refreshes its model catalog asynchronously after a cold start. */
async function waitForLiveAntigravityModels(AG, timeoutMs = 45000) {
    await AG.ensureProxyRunning();
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        try {
            const models = await AG.fetchModelIds();
            if (models.length) return models;
        } catch (_) {}
        await sleep(500);
    }
    throw new Error('Antigravity model catalog stayed empty after proxy start.');
}

Promise.all([LIVE ? Promise.resolve() : startApi(), app.whenReady()]).then(async () => {
    youtubeDataApi = require(path.join(ROOT, 'src', 'engine', 'youtubeDataApi.js'));
    youtubeDataApiKey = require(path.join(ROOT, 'src', 'engine', 'youtubeDataApiKey.js'));
    AntigravityManager = require(path.join(ROOT, 'src', 'engine', 'antigravityManager.js'));
    if (!LEGACY && fs.existsSync(workspaceModulePath)) workspaceEngine = require(workspaceModulePath);
    if (LIVE) {
        // The key store prefers VIDPULSE_SETTINGS_DIR; read the product key
        // once, then restore isolation before any engine state is written.
        const isolatedDir = process.env.VIDPULSE_SETTINGS_DIR;
        delete process.env.VIDPULSE_SETTINGS_DIR;
        try { liveKey = youtubeDataApiKey.getKey() || ''; }
        finally { process.env.VIDPULSE_SETTINGS_DIR = isolatedDir; }
        check('live-saved-key-available', !!liveKey, liveKey ? 'configured' : 'none');
        if (!liveKey) throw new Error('No saved YouTube Data API key in the product profile.');
        const liveModels = await waitForLiveAntigravityModels(AntigravityManager);
        check('live-antigravity-models-available', liveModels.length > 0, liveModels.slice(0, 5).join(','));
        const liveAccounts = AntigravityManager.listAccounts().filter(a => a.type === 'antigravity');
        const accountTests = [];
        for (const account of liveAccounts) {
            const tested = await AntigravityManager.testAccount({ file: account.file, email: account.email });
            accountTests.push({ email: account.email, connected: !!tested.connected, code: tested.code,
                model: tested.model, latencyMs: tested.latencyMs, reply: tested.reply, error: tested.error });
            check('live-antigravity-test-' + account.email, !!tested.connected,
                JSON.stringify(accountTests[accountTests.length - 1]));
        }
        liveAntigravityInfo = { modelCount: liveModels.length, accountTests };
    } else {
        const status = youtubeDataApiKey.saveKey('AIzaFAKE_R49_LOCAL_ONLY_TEST_KEY');
        if (!status.configured) throw new Error('Local fake key could not be stored in the isolated profile.');
    }
    const restoreStubs = LIVE ? installLiveInstrumentation() : installStubs();
    Object.entries(await buildStubs()).forEach(([channel, fn]) => ipcMain.handle(channel, fn));

    const timings = { mode: LEGACY ? 'legacy-contract' : 'ai-workspace', startedAt: new Date().toISOString(),
        runs: [], screenshots: [], liveAntigravity: liveAntigravityInfo };
    const consoleMessages = [];
    const win = new BrowserWindow({ width: 1440, height: 1000, show: true, webPreferences: {
        preload: path.join(ROOT, 'preload.js'), nodeIntegration: false, contextIsolation: true, sandbox: true
    } });
    mainWin = win;
    win.webContents.on('console-message', (e, level, msg) => consoleMessages.push(String(msg)));
    try {
        await win.loadFile(path.join(ROOT, 'src', 'app', 'index.html'), { hash: 'antigravity' });
        await sleep(300);
        await js(win, 'window.showView("autopilot"); true');
        await click(win, '[data-ap2-action="home-tab"][data-key="analyze"]');
        check('home-analyze-ready', await waitFor(win,
            '!!document.getElementById("ap2-home-source") && !!document.getElementById("ap2-home-run-controls")'));
        await js(win, '(function(){var s=document.createElement("style");s.textContent=' +
            '"*{animation:none!important;transition:none!important;opacity:1!important}";' +
            'document.head.appendChild(s);return true;})()');
        await engine.dispatch('channels-add', { source: PRIOR_URL, testMode: true });
        await js(win, '(async function(){if(window.AutopilotUI2)await window.AutopilotUI2.load();return true;})()');

        async function runAnalyze(url, label) {
            check(label + '-url-entered', await typeSource(win, url) === true);
            await js(win, '(function(){window.__r49={done:false,ok:false,result:null,' +
                'startedAt:Date.now(),finishedAt:0};return true;})()');
            const before = { ai: aiCalls.length, api: apiCalls.length, actions: qaActions.length };
            check(label + '-analyze-clicked', await click(win, '[data-ap2-action="home-analyze"]') === true);
            const done = await waitFor(win, '!!(window.__r49 && window.__r49.done)', LIVE ? 3600 : 300);
            check(label + '-analyze-resolved', done);
            const t = JSON.parse(await js(win, 'JSON.stringify({startedAt:window.__r49.startedAt,' +
                'finishedAt:window.__r49.finishedAt||Date.now()})'));
            const run = { label, url, elapsedMs: t.finishedAt - t.startedAt,
                apiCalls: apiCalls.length - before.api, aiCalls: aiCalls.slice(before.ai),
                transcriptCalls: transcriptCalls.slice(), dispatched: qaActions.slice(before.actions),
                artifact: artifactSnapshot(), channelRows: (engine.getState().channels || []).length };
            timings.runs.push(run);
            console.log('RUN ' + label + ' elapsed=' + run.elapsedMs + 'ms api=' + run.apiCalls +
                ' ai=' + run.aiCalls.length + ' rows=' + run.channelRows);
            return run;
        }

        const first = await runAnalyze(TARGET_URL, 'first');
        await shot(win, 'after-first-analysis', timings.screenshots);
        const a = first.artifact;
        const aiStages = first.aiCalls.map(c => c.stage).filter(s => s !== 'unknown');
        const uniqueStages = [...new Set(aiStages)];
        const competitorTitles = new Set((LIVE ? a.researchVideos : VIDEO_TITLES).map(t => String(t).toLowerCase()));
        const ideasAreCopied = a.ideas.some(i => competitorTitles.has(String(i.title).toLowerCase()));

        if (LEGACY) {
            check('bug-instant-completion', first.elapsedMs < 800, first.elapsedMs + 'ms');
            check('bug-zero-ai-calls', first.aiCalls.length === 0, 'calls=' + first.aiCalls.length);
            check('bug-competitor-titles-as-ideas', ideasAreCopied, 'copied=' + ideasAreCopied);
            check('bug-transcripts-not-real', a.transcripts.every(t => t.status !== 'ready'),
                JSON.stringify(a.transcripts.slice(0, 2)));
            check('bug-no-ai-channel-plan', !a.channelPlan, 'plan=' + JSON.stringify(a.channelPlan));
            check('bug-present', first.elapsedMs < 800 && first.aiCalls.length === 0 && ideasAreCopied);
        } else {
            check('all-six-ai-stages-called', uniqueStages.length === 6 && STAGES.every(s => uniqueStages.includes(s)),
                JSON.stringify(uniqueStages));
            check('analyze-waits-for-ai', first.elapsedMs >= AI_DELAY_MS * 6, first.elapsedMs + 'ms');
            check('real-youtube-key-context', first.dispatched.some(x => x.hasChannelIdentity) &&
                first.dispatched.some(x => x.transcriptCount >= (LIVE ? 1 : 3)),
                JSON.stringify(first.dispatched.map(x => ({ id: x.hasChannelIdentity, tr: x.transcriptCount }))));
            check('transcripts-ready', a.transcripts.length >= (LIVE ? 1 : 3) &&
                a.transcripts.every(t => t.status === 'ready' && t.chars > 200),
                JSON.stringify(a.transcripts));
            check('research-ai-synthesis', LIVE
                ? a.researchBrief.length > 40 && !/Serve viewers interested in/i.test(a.researchBrief)
                : /AI synthesis/i.test(a.researchBrief), a.researchBrief.slice(0, 120));
            check('ideas-are-generated-not-copied', a.ideas.length === 6 && !ideasAreCopied &&
                a.ideas.every(i => /antigravity/i.test(String(i.source || ''))),
                JSON.stringify(a.ideas.slice(0, 2)));
            check('script-template-generated', a.template.prompt.length > 40 && a.template.script.length > 50,
                'prompt=' + a.template.prompt.slice(0, 60));
            check('metadata-generated', a.metadata.title.length > 10 && a.metadata.tags.length >= 5,
                a.metadata.title);
            check('thumbnail-template-generated', a.thumbnails.prompt.length > 40 && !!a.thumbnails.headline,
                a.thumbnails.headline);
            check('channel-plan-generated', !!a.channelPlan && String(a.channelPlan.name || '').length >= 3,
                JSON.stringify(a.channelPlan && a.channelPlan.name));
            check('one-channel-row', first.channelRows === 2, 'rows=' + first.channelRows);
            check('all-stages-complete', a.stageStatus === 'complete', a.stageStatus + ' ' + JSON.stringify(a.stages));

            const selectedBefore = await js(win, 'window.AutopilotUI2 && window.AutopilotUI2.selectedId ? window.AutopilotUI2.selectedId() : "unsupported"');
            await click(win, '[data-ap2-action="home-open-legacy"][data-key="research"]');
            await sleep(150);
            const selectedAfter = await js(win, 'window.AutopilotUI2 && window.AutopilotUI2.selectedId ? window.AutopilotUI2.selectedId() : "unsupported"');
            check('open-research-targets-analyzed-channel', selectedAfter === a.id,
                selectedBefore + ' -> ' + selectedAfter + ' expected=' + a.id);
            await js(win, 'window.AutopilotUI2 && window.AutopilotUI2.showHome ? window.AutopilotUI2.showHome() : true');
        }

        await js(win, 'window.AutopilotUI2 && window.AutopilotUI2.showHome ? window.AutopilotUI2.showHome() : true');
        await js(win, '(async function(){if(window.AutopilotUI2)await window.AutopilotUI2.load();return true;})()');
        await click(win, '[data-ap2-action="home-tab"][data-key="analyze"]');
        check('second-analyze-view-ready', await waitFor(win,
            '!!document.getElementById("ap2-home-source") && !!document.getElementById("ap2-home-run-controls")'));
        const second = await runAnalyze(TARGET_URL, 'second');
        await shot(win, 'after-second-analysis', timings.screenshots);
        if (!LEGACY) {
            check('repeat-analyze-dedupes', second.channelRows === first.channelRows,
                first.channelRows + ' -> ' + second.channelRows);
            check('repeat-runs-ai-again', second.aiCalls.length >= 6, 'calls=' + second.aiCalls.length);
        }

        const evidence = { round: 49, mode: timings.mode, targetUrl: TARGET_URL,
            apiDelayMs: API_DELAY_MS, aiDelayMs: AI_DELAY_MS, identity: IDENTITY,
            timings, keyCalls, apiCalls, aiCalls, transcriptCalls, contextCalls, qaActions,
            consoleErrors: consoleMessages.filter(m => /error|uncaught|exception/i.test(m)) };
        const name = LEGACY ? 'evidence-legacy.json' : 'evidence.json';
        fs.writeFileSync(path.join(OUT, name), JSON.stringify(evidence, null, 2));
        console.log('EVIDENCE ' + path.join(OUT, name));
        restoreStubs();
    } catch (e) {
        fail++;
        console.log('FAIL harness-error — ' + String(e && e.stack ? e.stack : e));
    }
    try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (_) {}
    try { if (server) server.close(); } catch (_) {}
    console.log('---');
    console.log('REPRO CHECKS pass=' + pass + ' fail=' + fail);
    app.exit(fail ? 1 : 0);
}).catch((e) => { console.error('HARNESS ERROR ' + (e && e.stack || e)); app.exit(1); });
