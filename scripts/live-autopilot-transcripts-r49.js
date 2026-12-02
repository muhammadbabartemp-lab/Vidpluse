'use strict';
/** ROUND 49 read-only live proof: saved YouTube Data API key + real captions. */
if (process.env.ELECTRON_RUN_AS_NODE) {
    console.error('FAIL harness requires real Electron: unset ELECTRON_RUN_AS_NODE first.');
    process.exit(1);
}
const { app } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const APPDATA = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-r49-live-research-'));
const OUT = path.join(ROOT, 'screenshots', 'after', 'round49-live-research-alex-lastclimb');
fs.mkdirSync(OUT, { recursive: true });
process.env.VIDPULSE_SETTINGS_DIR = TMP;
app.setName('vidpulse-ai-studio');
app.setPath('userData', path.join(APPDATA, 'vidpulse-ai-studio'));

const TARGET = 'https://www.youtube.com/@alex_lastclimb/';
let pass = 0, fail = 0;
function check(name, ok, detail) {
    if (ok) { pass++; console.log('PASS ' + name + (detail ? ' — ' + detail : '')); }
    else { fail++; console.log('FAIL ' + name + (detail ? ' — ' + detail : '')); }
}

app.whenReady().then(async () => {
    const keyStore = require(path.join(ROOT, 'src', 'engine', 'youtubeDataApiKey.js'));
    const api = require(path.join(ROOT, 'src', 'engine', 'youtubeDataApi.js'));
    const isolatedDir = process.env.VIDPULSE_SETTINGS_DIR;
    delete process.env.VIDPULSE_SETTINGS_DIR;
    const key = keyStore.getKey() || '';
    process.env.VIDPULSE_SETTINGS_DIR = isolatedDir;
    check('saved-data-api-key', !!key, key ? 'configured' : 'none');
    if (!key) throw new Error('No saved YouTube Data API key.');

    const started = Date.now();
    const context = await api.fetchResearchContextWithTranscripts(TARGET, key, 3);
    const elapsedMs = Date.now() - started;
    check('research-ok', context.ok, context.ok ? 'ok' : (context.code || '') + ' ' + (context.error || ''));
    if (context.ok) {
        const identity = context.channelIdentity || {};
        const videos = context.recentVideos || [];
        const transcripts = context.transcripts || [];
        check('canonical-channel-identity', /^UC[A-Za-z0-9_-]{22}$/.test(identity.id),
            JSON.stringify({ id: identity.id, title: identity.title, handle: identity.handle }));
        check('real-recent-videos', videos.length >= 5, 'count=' + videos.length);
        check('real-captions-ready', transcripts.length >= 1 &&
            transcripts.every(t => t.status === 'ready' && String(t.text).length > 200),
            JSON.stringify(transcripts.map(t => ({ id: t.videoId, chars: String(t.text).length, source: t.source }))));
        const evidence = {
            round: 49, target: TARGET, elapsedMs,
            channelIdentity: identity,
            recentVideos: videos,
            transcripts: transcripts.map(t => Object.assign({}, t, { text: String(t.text).slice(0, 400) + '…' })),
            transcriptTool: context.transcriptTool,
            transcriptsSkipped: context.transcriptsSkipped
        };
        fs.writeFileSync(path.join(OUT, 'evidence.json'), JSON.stringify(evidence, null, 2));
        console.log('ELAPSED ' + elapsedMs + 'ms identity=' + identity.title + ' videos=' + videos.length +
            ' transcripts=' + transcripts.length);
    } else {
        fs.writeFileSync(path.join(OUT, 'evidence.json'), JSON.stringify({ round: 49, target: TARGET,
            elapsedMs, code: context.code, error: context.error }, null, 2));
    }
    try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (_) {}
    console.log('---');
    console.log('LIVE RESEARCH CHECKS pass=' + pass + ' fail=' + fail);
    app.exit(fail ? 1 : 0);
}).catch((e) => { console.error('HARNESS ERROR ' + (e && e.stack || e)); app.exit(1); });
