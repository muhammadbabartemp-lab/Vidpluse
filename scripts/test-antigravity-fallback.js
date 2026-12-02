/**
 * ROUND 5 regression harness: Antigravity 503 capacity + cloud-token fallbacks.
 * Plain Node, no framework:  node scripts/test-antigravity-fallback.js
 *
 * A) a 503 MODEL_CAPACITY_EXHAUSTED is classified AG_CAPACITY and the model
 *    cascade stops after one request (raw JSON is not dumped into warnings).
 * B) with a connected Antigravity account the real planner never calls cloud AI
 *    and every input sentence survives via the local sentence split.
 * C) with no account, repeated "Invalid or expired token" failures stop after
 *    the first cloud request and the narration is still complete.
 *
 * Engine modules are required at runtime and only their static/instance methods
 * are monkey-patched; no engine, state or .md file is modified.
 */
'use strict';

const http = require('http');
const path = require('path');

const ROOT = 'D:/Downloads/Vidpluse';
const AG_PATH = path.join(ROOT, 'src', 'engine', 'antigravityManager.js');
const API_PATH = path.join(ROOT, 'src', 'engine', 'apiClient.js');
const WORKER_PATH = path.join(ROOT, 'src', 'engine', 'localPipelineWorker.js');

let failures = 0;
function pass(check, details) { console.log('PASS ' + check + (details ? ' (' + details + ')' : '')); }
function fail(check, details) { failures++; console.error('FAIL ' + check + (details ? ' ' + details : '')); process.exitCode = 1; }
function ok(cond, msg) { if (!cond) throw new Error(msg); }

/** Replace one method, returning a restore function. */
function patch(obj, name, fn) {
    const prev = obj[name];
    obj[name] = fn;
    return function restore() { obj[name] = prev; };
}
function restoreAll(restores) { restores.forEach(r => { try { r(); } catch (_) {} }); }

/** Collect console.warn text for the duration of a check. */
function captureWarnings() {
    const prev = console.warn;
    const lines = [];
    console.warn = function () {
        lines.push(Array.prototype.map.call(arguments, a => String(a && a.message ? a.message : a)).join(' '));
    };
    return {
        lines,
        restore() { console.warn = prev; }
    };
}

function closeServer(server) {
    return new Promise(resolve => {
        try { if (typeof server.closeAllConnections === 'function') server.closeAllConnections(); } catch (_) {}
        server.close(() => resolve());
    });
}

const B_SENTENCES = [
    'Antigravity capacity was exhausted across every model in the local proxy cascade today.',
    'The planner therefore split the narration locally and kept every spoken sentence intact.',
    'Cloud servers were never contacted because a connected account was present in settings.',
    'Each sentence became its own scene with a concise visual direction and a matching search term.',
    'The editor still received complete narration for the voiceover and the subtitle timeline.',
    'Viewers will hear the full story regardless of temporary provider capacity limits today.'
];

const C_SENTENCES = (() => {
    const out = [];
    for (let i = 1; i <= 60; i++) {
        out.push(`Narration sentence number ${i} explains another important detail about the subject in plain language today.`);
    }
    return out;
})();

function missingSentences(sentences, scenes) {
    const narration = (scenes || []).map(s => String((s && (s.narration || s.text)) || '')).join(' \n ');
    return sentences.filter(s => !narration.includes(s));
}

/* ------------------------------- (A) ---------------------------------- */
async function checkA(AG) {
    const label = 'A-503-capacity-failover';
    let server = null;
    const restores = [];
    const cap = captureWarnings();
    try {
        // Deliberately long: the complete raw JSON must never reach a warning line.
        const body = JSON.stringify({
            error: {
                code: 'auth_unavailable',
                message: 'no auth available (providers=antigravity) - No capacity available for model: MODEL_CAPACITY_EXHAUSTED',
                details: 'provider_context=' + 'abcdef0123456789'.repeat(45)
            }
        });
        const hits = { completions: 0, models: [] };
        server = http.createServer((req, res) => {
            const url = String(req.url || '');
            if (url.indexOf('/v1/models') === 0) {
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ data: [
                    { id: 'gemini-3-flash' }, { id: 'gemini-3.1-flash-image' }
                ] }));
                return;
            }
            if (url.indexOf('/v1/chat/completions') === 0) {
                const chunks = [];
                req.on('data', c => chunks.push(c));
                req.on('end', () => {
                    let model = '(unknown)';
                    try { model = String(JSON.parse(Buffer.concat(chunks).toString()).model || model); } catch (_) {}
                    hits.completions++;
                    hits.models.push(model);
                    if (model === 'gemini-3-flash') {
                        res.writeHead(503, { 'Content-Type': 'application/json', 'Connection': 'close' });
                        res.end(body);
                    } else {
                        res.writeHead(200, { 'Content-Type': 'application/json' });
                        res.end(JSON.stringify({ choices: [{ message: { content: 'OK' }, finish_reason: 'stop' }] }));
                    }
                });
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

        restores.push(patch(AG, 'ensureProxyRunning', async () => true));
        restores.push(patch(AG, 'getSettings', () => ({
            enabled: true, port, apiKey: 'harness-key',
            primaryModel: 'gemini-3-flash', fallbackModel: 'gemini-3.1-flash-image',
            scriptModel: 'gemini-3-flash', imagePromptModel: 'gemini-3-flash'
        })));
        restores.push(patch(AG, 'getEffectiveApiKey', () => 'harness-key'));

        let reply = null, thrown = null;
        try {
            reply = await AG.chatCompletion({ messages: [{ role: 'user', content: 'ping' }], model: 'gemini-3-flash', max_tokens: 120 });
        } catch (err) {
            thrown = err;
        }
        cap.restore();
        restoreAll(restores);
        await closeServer(server);
        server = null;

        ok(!thrown, `capacity should fail over to another model, got ${thrown && thrown.code}: ${thrown && thrown.message}`);
        ok(reply && String(reply.content).trim() === 'OK', `reply content was ${JSON.stringify(reply && reply.content)}`);
        ok(hits.completions >= 2, `model requests reached server: ${hits.completions}, expected failover after capacity error`);
        ok(hits.models.indexOf('gemini-3.1-flash-image') >= 0, `fallback model was not tried: ${hits.models.join(',')}`);
        const joined = cap.lines.join('\n');
        ok(!joined.includes(body), `full raw JSON leaked into ${cap.lines.length} warning line(s)`);
        pass(label, `reply=OK requests=${hits.completions} models=${hits.models.join('>')} warnings=${cap.lines.length} rawJsonLeaked=no`);
    } catch (err) {
        cap.restore();
        restoreAll(restores);
        if (server) { try { await closeServer(server); } catch (_) {} }
        fail(label, err && err.stack ? err.stack : String(err));
    }
}

/* ---------------------------- shared setup ---------------------------- */
function plannerStubs(AG, apiClient, accounts, chatImpl, cloudPlanImpl) {
    const calls = { planScenes: 0, imagePrompts: 0, cloudHttp: 0 };
    const restores = [
        patch(AG, 'listAccounts', () => accounts.map(a => Object.assign({}, a))),
        patch(AG, 'checkProxyStatus', async () => ({
            online: accounts.length > 0,
            accountsCount: accounts.length,
            accounts: accounts.map(a => Object.assign({}, a)),
            models: accounts.length ? ['ag-test-model'] : [],
            settings: { enabled: true, primaryModel: 'ag-test-model' }
        })),
        patch(AG, 'ensureProxyRunning', async () => true),
        patch(AG, 'chatCompletion', chatImpl),
        patch(apiClient, 'planScenes', async function () {
            calls.planScenes++;
            return cloudPlanImpl();
        }),
        patch(apiClient, 'imagePrompts', async function () {
            calls.imagePrompts++;
            return [];
        }),
        patch(apiClient, 'postJson', async function (endpoint) {
            if (/desktop_plan|desktop_image_prompts/i.test(String(endpoint))) calls.cloudHttp++;
            throw new Error('harness: unexpected cloud HTTP ' + String(endpoint));
        })
    ];
    return { calls, restores };
}

/* ------------------------------- (B) ---------------------------------- */
async function checkB(AG, Worker, apiClient) {
    const label = 'B-connected-account-no-cloud';
    const accounts = [{ file: 'antigravity-test.json', email: 'test@example.com', type: 'antigravity', disabled: false, expired: null }];
    const st = plannerStubs(AG, apiClient, accounts,
        async () => {
            const e = new Error(' capacity ');
            e.code = 'AG_CAPACITY';
            throw e;
        },
        () => [{ narration: 'CLOUD SCENE MUST NOT APPEAR', search_terms: ['cloud'], image_prompt: 'cloud' }]);
    const cap = captureWarnings();
    try {
        if (typeof Worker.planWithAi !== 'function') throw new Error('LocalPipelineWorker.planWithAi is missing');
        const sources = [];
        const scenes = await Worker.planWithAi('har-video-b', B_SENTENCES.join(' '), 'Harness Topic', '16:9',
            'search', null, [], s => { try { sources.push(String(s)); } catch (_) {} });
        cap.restore();
        restoreAll(st.restores);
        const counts = `planScenes=${st.calls.planScenes} imagePrompts=${st.calls.imagePrompts} cloudHttp=${st.calls.cloudHttp}`;
        ok(st.calls.planScenes === 0 && st.calls.imagePrompts === 0 && st.calls.cloudHttp === 0,
            `cloud AI was called (${counts})`);
        const missing = missingSentences(B_SENTENCES, scenes);
        ok(missing.length === 0, `${missing.length}/${B_SENTENCES.length} sentences dropped: ${missing.join(' | ')}`);
        pass(label, `${counts} scenes=${(scenes || []).length} sentences=${B_SENTENCES.length}/${B_SENTENCES.length} sources=${sources.length}`);
    } catch (err) {
        cap.restore();
        restoreAll(st.restores);
        fail(label, err && err.stack ? err.stack : String(err));
    }
}

/* ------------------------------- (C) ---------------------------------- */
async function checkC(AG, Worker, apiClient) {
    const label = 'C-token-error-called-once';
    const st = plannerStubs(AG, apiClient, [],
        async () => { const e = new Error('no account'); e.code = 'AG_AUTH'; throw e; },
        () => { throw new Error('Invalid or expired token'); });
    // A previous check must not leave an auth-dead flag behind.
    if ('authDead' in apiClient) apiClient.authDead = false;
    if ('cloudAuthDead' in apiClient) apiClient.cloudAuthDead = false;
    const cap = captureWarnings();
    try {
        if (typeof Worker.planWithAi !== 'function') throw new Error('LocalPipelineWorker.planWithAi is missing');
        const scenes = await Worker.planWithAi('har-video-c', C_SENTENCES.join(' '), 'Harness Topic', '16:9',
            'search', null, [], () => {});
        cap.restore();
        restoreAll(st.restores);
        const counts = `planScenes=${st.calls.planScenes} imagePrompts=${st.calls.imagePrompts} cloudHttp=${st.calls.cloudHttp}`;
        ok(st.calls.planScenes === 1, `cloud plan API called ${st.calls.planScenes} times, expected exactly 1 (${counts})`);
        const missing = missingSentences(C_SENTENCES, scenes);
        ok(missing.length === 0, `${missing.length}/${C_SENTENCES.length} sentences dropped: ${missing.slice(0, 3).join(' | ')}`);
        pass(label, `${counts} scenes=${(scenes || []).length} sentences=${C_SENTENCES.length}/${C_SENTENCES.length}`);
    } catch (err) {
        cap.restore();
        restoreAll(st.restores);
        fail(label, err && err.stack ? err.stack : String(err));
    }
}

async function main() {
    let AG, Worker, apiClient;
    try {
        AG = require(AG_PATH);
        Worker = require(WORKER_PATH);
        apiClient = require(API_PATH);
    } catch (err) {
        fail('load', err && err.stack ? err.stack : String(err));
        console.log('FAIL count=' + failures);
        return;
    }
    await checkA(AG);
    await checkB(AG, Worker, apiClient);
    await checkC(AG, Worker, apiClient);
    console.log(failures === 0 ? 'PASS all' : 'FAIL count=' + failures);
}

main().catch(err => {
    fail('unexpected', err && err.stack ? err.stack : String(err));
    console.log('FAIL count=' + failures);
});
