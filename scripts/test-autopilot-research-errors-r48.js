'use strict';
/**
 * ROUND 48 failure-path gate. Ensures a failed YouTube Data API lookup can
 * never be converted into a fake-successful Autopilot analysis.
 *   node scripts/test-autopilot-research-errors-r48.js
 */
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-r48-errors-'));
process.env.VIDPULSE_SETTINGS_DIR = TMP;

let mode = 'ok';
let server = null;
let api = null;
const engine = require(path.join(ROOT, 'src', 'engine', 'autopilotEngine.js'));

let pass = 0, fail = 0;
function check(name, ok, detail) {
    if (ok) { pass++; console.log('PASS ' + name + (detail ? ' — ' + detail : '')); }
    else { fail++; console.log('FAIL ' + name + (detail ? ' — ' + detail : '')); }
}
function respond(res, status, body) {
    res.setHeader('content-type', 'application/json');
    res.writeHead(status); res.end(JSON.stringify(body));
}
function startServer() {
    return new Promise((resolve) => {
        server = http.createServer((req, res) => {
            const url = new URL(req.url, 'http://127.0.0.1');
            if (mode === 'quota') return respond(res, 403, { error: { message: 'quota' } });
            if (mode === 'auth') return respond(res, 400, { error: { message: 'bad key' } });
            if (mode === 'notfound') return respond(res, 200, { items: [] });
            if (mode === 'network') { res.destroy(); return; }
            if (url.pathname === '/channels') {
                return respond(res, 200, { items: [{ id: 'UCerrorTest1234567890',
                    snippet: { title: 'Error Test Channel', customUrl: 'errortest', description: '',
                        thumbnails: {}, publishedAt: '2020-01-01T00:00:00Z' },
                    statistics: { subscriberCount: '1', videoCount: '2' } }] });
            }
            return respond(res, 200, { items: [{ id: { videoId: 'abc' },
                snippet: { title: 'Real upload', publishedAt: '2026-11-01', thumbnails: {} } }] });
        });
        server.listen(0, '127.0.0.1', resolve);
    });
}

(async () => {
    await startServer();
    const base = 'http://127.0.0.1:' + server.address().port;
    process.env.VIDPULSE_YT_DATA_ENDPOINT = base + '/channels';
    process.env.VIDPULSE_YT_DATA_SEARCH_ENDPOINT = base + '/search';
    api = require(path.join(ROOT, 'src', 'engine', 'youtubeDataApi.js'));

    const cases = [
        ['ok', 'https://www.youtube.com/@errortest', 'AIzaTEST', true, ''],
        ['quota', 'https://www.youtube.com/@errortest', 'AIzaTEST', false, 'quota'],
        ['auth', 'https://www.youtube.com/@errortest', 'AIzaTEST', false, 'auth'],
        ['notfound', 'https://www.youtube.com/@errortest', 'AIzaTEST', false, 'not-found'],
        ['network', 'https://www.youtube.com/@errortest', 'AIzaTEST', false, 'network'],
        ['missing-key', 'https://www.youtube.com/@errortest', '', false, 'missing'],
        ['bad-source', 'not-a-channel', 'AIzaTEST', false, 'invalid-source'],
    ];
    for (const [name, source, key, expectedOk, expectedCode] of cases) {
        mode = name;
        const result = await api.fetchResearchContext(source, key);
        check(name + '-context-result', result.ok === expectedOk && (!expectedCode || result.code === expectedCode),
            JSON.stringify({ ok: result.ok, code: result.code }));
    }

    // A failed lookup passed into the engine must fail the research stage and
    // must not leave a saved channel or six fake ideas behind.
    const before = engine.getState().channels.length;
    const failed = await engine.dispatch('channel-research-start', {
        source: 'https://www.youtube.com/@errortest',
        lookupFailure: { code: 'quota', error: 'YouTube API quota or access was denied (HTTP 403).' },
    });
    check('engine-fails-on-lookup-error', failed && failed.ok === false && failed.code === 'quota',
        JSON.stringify({ ok: failed && failed.ok, code: failed && failed.code }));
    check('no-fake-channel-saved', engine.getState().channels.length === before,
        'before=' + before + ' after=' + engine.getState().channels.length);
    check('no-fake-ideas', Array.isArray(engine.getState().ideas) && engine.getState().ideas.length === 0);

    const noKey = await engine.dispatch('channel-research-start', {
        source: 'https://www.youtube.com/@errortest',
        lookupFailure: { code: 'missing', error: 'No YouTube Data API key is saved.' },
    });
    check('engine-fails-on-missing-key', noKey && noKey.ok === false && noKey.code === 'missing');

    console.log('---');
    console.log('PASS ' + pass + ' / FAIL ' + fail);
    try { server.close(); } catch (_) { /* best effort */ }
    try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (_) { /* best effort */ }
    process.exit(fail ? 1 : 0);
})().catch((err) => { console.error('GATE ERROR ' + (err && err.stack || err)); process.exit(1); });
