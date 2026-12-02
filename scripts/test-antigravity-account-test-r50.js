'use strict';
/**
 * ROUND 50 regression harness for the per-account Antigravity Test action.
 * Plain Node: node scripts/test-antigravity-account-test-r50.js
 *
 * Proves that Test pins one credential, sends a tiny live prompt, restores the
 * other credential, and never echoes token/key material into its result.
 */
const http = require('http');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const AG_PATH = path.join(ROOT, 'src', 'engine', 'antigravityManager.js');

let failures = 0;
function check(name, ok, detail) {
    if (ok) { console.log('PASS ' + name + (detail ? ' — ' + detail : '')); }
    else { failures++; console.error('FAIL ' + name + (detail ? ': ' + detail : '')); process.exitCode = 1; }
}
function patch(obj, name, fn) {
    const prev = obj[name];
    obj[name] = fn;
    return () => { obj[name] = prev; };
}
function closeServer(server) {
    return new Promise(resolve => {
        try { if (typeof server.closeAllConnections === 'function') server.closeAllConnections(); } catch (_) {}
        server.close(() => resolve());
    });
}
function readJson(req) {
    return new Promise(resolve => {
        const chunks = [];
        req.on('data', c => chunks.push(c));
        req.on('end', () => {
            try { resolve(JSON.parse(Buffer.concat(chunks).toString())); }
            catch (_) { resolve({}); }
        });
    });
}

async function main() {
    const AG = require(AG_PATH);
    const state = {
        disabled: { 'a-index': false, 'b-index': false },
        patches: [],
        completions: []
    };
    const server = http.createServer(async (req, res) => {
        const url = String(req.url || '');
        if (url.indexOf('/v0/management/auth-files') === 0 && req.method === 'GET') {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ files: [
                { id: 'a-index', name: 'antigravity-a@gmail.com.json', email: 'a@gmail.com', provider: 'antigravity', status: 'ready', disabled: false },
                { id: 'b-index', name: 'antigravity-b@gmail.com.json', email: 'b@gmail.com', provider: 'antigravity', status: 'ready', disabled: false }
            ] }));
            return;
        }
        if (url.indexOf('/v0/management/auth-files/status') === 0 && req.method === 'PATCH') {
            const body = await readJson(req);
            state.patches.push({ name: body.name, disabled: body.disabled });
            if (body.name in state.disabled) state.disabled[body.name] = !!body.disabled;
            else if (body.name === 'antigravity-b@gmail.com.json') state.disabled['b-index'] = !!body.disabled;
            else if (body.name === 'antigravity-a@gmail.com.json') state.disabled['a-index'] = !!body.disabled;
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ status: 'ok', disabled: !!body.disabled }));
            return;
        }
        if (url.indexOf('/v1/models') === 0) {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ data: [{ id: 'gemini-3-flash' }] }));
            return;
        }
        if (url.indexOf('/v1/chat/completions') === 0) {
            const body = await readJson(req);
            state.completions.push({ model: body.model, prompt: body.messages && body.messages[0] && body.messages[0].content });
            const bDisabled = !!state.disabled['b-index'];
            if (!bDisabled) {
                res.writeHead(503, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ error: { message: 'no auth available: token=SUPER_SECRET_HARNESS_TOKEN' } }));
                return;
            }
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ choices: [{ message: { content: 'OK' }, finish_reason: 'stop' }] }));
            return;
        }
        res.writeHead(404);
        res.end();
    });
    await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(0, '127.0.0.1', resolve);
    });
    const port = server.address().port;
    const restores = [
        patch(AG, 'ensureProxyRunning', async () => true),
        patch(AG, 'getSettings', () => ({
            enabled: true, port, apiKey: 'harness-key',
            primaryModel: 'gemini-3-flash', fallbackModel: 'gemini-3-flash',
            scriptModel: 'gemini-3-flash', imagePromptModel: 'gemini-3-flash'
        })),
        patch(AG, 'getEffectiveApiKey', () => 'harness-key')
    ];

    let result = null;
    const prevWarn = console.warn;
    const warnings = [];
    console.warn = function () {
        warnings.push(Array.prototype.map.call(arguments, a => String(a)).join(' '));
    };
    try {
        result = await AG.testAccount({ file: 'antigravity-a@gmail.com.json', email: 'a@gmail.com' });
    } finally {
        console.warn = prevWarn;
        restores.forEach(r => r());
        await closeServer(server);
    }

    check('test-account-connected', !!(result && result.connected), JSON.stringify(result));
    check('test-account-model', !!(result && result.model === 'gemini-3-flash'), String(result && result.model));
    check('test-account-pinned-other-credential',
        state.patches.some(p => (p.name === 'b-index' || p.name === 'antigravity-b@gmail.com.json') && p.disabled === true),
        JSON.stringify(state.patches));
    check('test-account-restored-other-credential',
        state.patches.some(p => (p.name === 'b-index' || p.name === 'antigravity-b@gmail.com.json') && p.disabled === false) &&
        state.disabled['b-index'] === false,
        JSON.stringify(state.patches));
    check('test-account-did-not-toggle-target',
        !state.patches.some(p => p.name === 'a-index' || p.name === 'antigravity-a@gmail.com.json'),
        JSON.stringify(state.patches));
    check('test-account-tiny-prompt',
        state.completions.length > 0 && /Reply with exactly: OK/.test(String(state.completions[0].prompt)),
        JSON.stringify(state.completions));
    check('test-account-no-token-leak',
        !JSON.stringify(result).includes('SUPER_SECRET_HARNESS_TOKEN') &&
        !warnings.join('\n').includes('SUPER_SECRET_HARNESS_TOKEN'),
        'result and warnings clean');

    console.log(failures === 0 ? 'PASS all' : 'FAIL count=' + failures);
}

main().catch(err => {
    failures++;
    console.error('FAIL harness ' + (err && err.stack ? err.stack : String(err)));
    console.log('FAIL count=' + failures);
    process.exitCode = 1;
});
