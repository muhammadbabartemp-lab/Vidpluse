'use strict';
/**
 * ROUND 48 live, read-only verification of the user-supplied channel URL with
 * the real saved YouTube Data API key. No state is mutated and no key is
 * printed or written. Run with real Electron:
 *   env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron scripts/live-autopilot-channel-lookup-r48.js
 */
const { app } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');

const APPDATA = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
// Same app name/profile as the product, so safeStorage can decrypt the key
// saved by Connect Accounts (BUG-612: the bare "Electron" profile is wrong).
app.setName('vidpulse-ai-studio');
app.setPath('userData', path.join(APPDATA, 'vidpulse-ai-studio'));
const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'screenshots', 'after', 'round48-live-http-alex-lastclimb');
fs.mkdirSync(OUT, { recursive: true });
const SOURCE = 'https://www.youtube.com/@alex_lastclimb/';
const keyStore = require(path.join(ROOT, 'src', 'engine', 'youtubeDataApiKey.js'));
const api = require(path.join(ROOT, 'src', 'engine', 'youtubeDataApi.js'));

let pass = 0, fail = 0;
function check(name, ok, detail) {
    if (ok) { pass++; console.log('PASS ' + name + (detail ? ' — ' + detail : '')); }
    else { fail++; console.log('FAIL ' + name + (detail ? ' — ' + detail : '')); }
}

app.whenReady().then(async () => {
    const evidence = { at: new Date().toISOString(), source: SOURCE, note: 'read-only live lookup' };
    try {
        const key = keyStore.getKey();
        check('saved-key-available', !!key, key ? 'configured' : 'none');
        if (!key) throw new Error('No saved YouTube Data API key in the real profile.');
        const started = Date.now();
        const context = await api.fetchResearchContext(SOURCE, key);
        const elapsed = Date.now() - started;
        check('live-lookup-ok', context.ok === true,
            context.ok ? 'elapsed=' + elapsed + 'ms' : context.code + ': ' + context.error);
        if (!context.ok) throw new Error(context.error || 'Live lookup failed.');
        const identity = context.channelIdentity || {};
        const videos = context.recentVideos || [];
        // YouTube resolves @alex_lastclimb to its current canonical handle;
        // the API's canonical identity is authoritative, not the pasted alias.
        check('identity-canonical', /^UC[A-Za-z0-9_-]{22}$/.test(String(identity.id)) &&
            !!identity.title && !!identity.handle,
            JSON.stringify({ id: identity.id, title: identity.title, handle: identity.handle }));
        check('recent-videos-available', videos.length > 0, 'count=' + videos.length);
        check('video-titles-real', videos.every((v) => !!v.title && v.title.length > 5),
            JSON.stringify(videos.slice(0, 3).map((v) => v.title)));
        check('titles-are-display-ready', videos.every((v) => !/&#\d+;|&(?:amp|quot|lt|gt);/i.test(v.title)),
            JSON.stringify(videos.slice(0, 2).map((v) => v.title)));
        evidence.elapsedMs = elapsed;
        evidence.channelIdentity = identity;
        evidence.recentVideos = videos.map((v) => ({ id: v.id, title: v.title,
            publishedAt: v.publishedAt, thumbnail: v.thumbnail }));
    } catch (err) {
        fail++;
        evidence.error = (err && err.message) || String(err);
        console.log('FAIL live-error — ' + evidence.error);
    }
    fs.writeFileSync(path.join(OUT, 'evidence.json'), JSON.stringify(evidence, null, 2));
    console.log('EVIDENCE ' + path.join(OUT, 'evidence.json'));
    console.log('---');
    console.log('PASS ' + pass + ' / FAIL ' + fail);
    app.exit(fail ? 1 : 0);
}).catch((err) => { console.error('LIVE ERROR ' + (err && err.stack || err)); app.exit(1); });
