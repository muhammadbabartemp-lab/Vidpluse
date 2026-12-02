'use strict';

// Executes the REAL autopilotEnrichResearch() source from main.js with stubbed
// dependencies. The previous harnesses stubbed the autopilot-action IPC handler,
// so they could not see an undefined identifier inside this main-process function.

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const mainSource = fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8');
const start = mainSource.indexOf('async function autopilotEnrichResearch');
const end = mainSource.indexOf("ipcMain.handle('autopilot-state'", start);
if (start < 0 || end < 0) throw new Error('Could not locate autopilotEnrichResearch in main.js');
const functionSource = mainSource.slice(start, end);
// Execute the REAL stage helpers too. Stubbing them hides exactly the kind of
// undefined-identifier bug this harness was written to catch (clampInt, etc.).
const helpersStart = mainSource.indexOf('const AUTOPILOT_STAGES = [');
if (helpersStart < 0 || helpersStart > start) throw new Error('Could not locate autopilot stage helpers in main.js');
const helpersSource = mainSource.slice(helpersStart, start);
const actionStart = mainSource.indexOf("ipcMain.handle('autopilot-action'");
const actionEnd = mainSource.indexOf("ipcMain.handle('youtube-status'", actionStart);
if (actionStart < 0 || actionEnd < 0) throw new Error('Could not locate autopilot-action handler in main.js');
const handlerSource = mainSource.slice(actionStart, actionEnd);

let failures = 0;
function check(name, ok, detail) {
    console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail ? ' — ' + detail : ''));
    if (!ok) failures++;
}

async function loadFunction(stubs) {
    const sandbox = Object.assign({
        console,
        crypto: { randomBytes: () => ({ toString: () => 'testid' }) },
        sendRound9Event: () => {},
        r9Call: async () => ({ channels: [] }),
        getAutopilotEngine: () => ({}),
        ensureAutopilotJobQueue: () => {},
        ipcMain: { handle: (channel, fn) => { if (channel === 'autopilot-action') sandbox.__handler = fn; } },
        youtubeDataApi: {
            // Current main.js owns both bridge steps: Data API research (which
            // now enriches videos.list stats) and yt-dlp public captions.
            fetchResearchContext: async () => ({
                ok: true,
                channelIdentity: { id: 'UCtest', title: 'Test channel' },
                recentVideos: [{ id: 'vid1', title: 'Video 1' }]
            }),
            fetchTranscriptsWithYtDlp: async () => ({
                ok: true,
                transcripts: [{ videoId: 'vid1', text: 'real caption' }],
                skipped: []
            }),
            fetchResearchContextWithTranscripts: async () => ({
                ok: true, channelIdentity: { id: 'UCtest' }, recentVideos: []
            })
        },
        youtubeDataApiKey: { getKey: () => 'FAKE_LOCAL_KEY' },
        autopilotAiWorkspace: {
            generateAiWorkspace: async () => ({ ok: true, workspace: { marker: 'ai' } })
        }
    }, stubs);
    vm.createContext(sandbox);
    vm.runInContext(helpersSource + '\n' + functionSource + '\n' + handlerSource +
        '\nthis.__fn = autopilotEnrichResearch;', sandbox);
    return sandbox;
}

(async () => {
    let aiCalls = 0;
    const sandbox = await loadFunction({
        autopilotAiWorkspace: {
            generateAiWorkspace: async () => { aiCalls++; return { ok: true, workspace: { marker: 'ai' } }; }
        }
    });
    const fn = sandbox.__fn;

    let threw = null;
    let full = null;
    try {
        full = await fn('channel-research-start', { source: 'https://www.youtube.com/@alex_lastclimb/' });
    } catch (err) {
        threw = err;
    }
    check('full-analyze-does-not-throw', !threw, threw && String(threw.message));
    check('full-analyze-returns-context', !!(full && full.ok && full.context), JSON.stringify(full));
    check('full-analyze-runs-ai', aiCalls === 1, 'aiCalls=' + aiCalls);

    const before = aiCalls;
    let refresh = null;
    try {
        refresh = await fn('channels-research', { source: 'https://www.youtube.com/@alex_lastclimb/' });
    } catch (err) {
        threw = err;
    }
    check('refresh-does-not-throw', !threw, threw && String(threw.message));
    check('refresh-returns-context-only', !!(refresh && refresh.ok && refresh.context && !refresh.aiWorkspace),
        JSON.stringify(refresh));
    check('refresh-does-not-run-ai', aiCalls === before, 'aiCalls=' + aiCalls);

    // Execute the real IPC handler source too: this is the boundary that
    // converted the ReferenceError into research-enrichment-failed.
    let dispatched = null;
    sandbox.r9Call = async (_getter, method, ...args) => {
        dispatched = { method, action: args[0], payload: args[1] };
        return { ok: true };
    };
    let handlerError = null;
    try {
        await sandbox.__handler({}, 'channel-research-start', {
            source: 'https://www.youtube.com/@alex_lastclimb/'
        });
    } catch (err) {
        handlerError = err;
    }
    check('real-ipc-handler-does-not-throw', !handlerError, handlerError && String(handlerError.message));
    check('real-ipc-handler-dispatches-research', !!(dispatched && dispatched.payload &&
        dispatched.payload.channelIdentity && dispatched.payload.aiWorkspace), JSON.stringify(dispatched));
    check('real-ipc-handler-not-enrichment-failed', !(dispatched && dispatched.payload &&
        dispatched.payload.lookupFailure && dispatched.payload.lookupFailure.code === 'research-enrichment-failed'),
        JSON.stringify(dispatched && dispatched.payload && dispatched.payload.lookupFailure));

    console.log('---');
    console.log(failures === 0 ? 'ENRICH SCOPE CHECKS pass' : 'ENRICH SCOPE CHECKS fail=' + failures);
    process.exitCode = failures === 0 ? 0 : 1;
})().catch(err => {
    console.error('HARNESS ERROR ' + (err && err.stack || err));
    process.exitCode = 1;
});
