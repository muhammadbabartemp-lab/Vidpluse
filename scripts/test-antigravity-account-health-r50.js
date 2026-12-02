/**
 * ROUND 52 regression gate: provider-level account rejection (403
 * UNSUPPORTED_LOCATION / quota cooldown) must be surfaced with its real reason
 * and must fail fast instead of exhausting every model.
 *
 * Plain Node: node scripts/test-antigravity-account-health-r50.js
 * No live proxy, credentials or tokens are used.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const ROOT = 'D:/Downloads/Vidpluse';
const AG = require(path.join(ROOT, 'src', 'engine', 'antigravityManager.js'));

let failures = 0;
function pass(label, detail) { console.log('PASS ' + label + (detail ? ' — ' + detail : '')); }
function fail(label, detail) { failures++; console.error('FAIL ' + label + (detail ? ' — ' + detail : '')); process.exitCode = 1; }
function ok(cond, msg) { if (!cond) throw new Error(msg); }
function patch(obj, name, fn) {
    const prev = obj[name];
    obj[name] = fn;
    return () => { obj[name] = prev; };
}
function restoreAll(list) { list.forEach(fn => { try { fn(); } catch (_) {} }); }

const LOCATION_BODY = JSON.stringify({
    error: {
        code: 403,
        message: 'Your current account is not eligible for Gemini Code Assist for individuals because it is not currently available in your location.',
        status: 'PERMISSION_DENIED',
        details: [{ reason: 'UNSUPPORTED_LOCATION', domain: 'cloudaicompanion.googleapis.com' }]
    }
});

async function check(label, fn) {
    try { const detail = await fn(); pass(label, detail); }
    catch (err) { fail(label, err && err.message ? err.message : String(err)); }
}

(async () => {
    await check('credential-status-message-classified', async () => {
        const restore = patch(AG, 'managementRequest', async () => ({
            files: [{
                name: 'antigravity-test-account.json',
                email: 'test@example.com',
                status: 'error',
                status_message: LOCATION_BODY,
                unavailable: true,
                disabled: false
            }]
        }));
        try {
            const entries = await AG.listManagedCredentials();
            ok(entries.length === 1, 'expected one credential');
            ok(entries[0].reasonCode === 'AG_LOCATION', 'reasonCode=' + entries[0].reasonCode);
            ok(/location/i.test(entries[0].friendlyReason), 'reason lacked actionable location text');
            ok(entries[0].statusMessage.indexOf('UNSUPPORTED_LOCATION') >= 0, 'status message lost');
            return 'code=' + entries[0].reasonCode;
        } finally { restore(); }
    });

    await check('quota-cooldown-classified', async () => {
        const restore = patch(AG, 'managementRequest', async () => ({
            files: [{
                name: 'antigravity-cooldown.json',
                email: 'cool@example.com',
                status: 'error',
                status_message: 'auth unavailable: 1 of 2 candidate(s) are in cooldown: reason=quota, remaining=165h17m5s',
                unavailable: true,
                disabled: false
            }]
        }));
        try {
            const entries = await AG.listManagedCredentials();
            ok(entries[0].reasonCode === 'AG_COOLDOWN', 'reasonCode=' + entries[0].reasonCode);
            ok(/165h17m5s/.test(entries[0].friendlyReason), 'remaining time missing');
            return 'code=' + entries[0].reasonCode;
        } finally { restore(); }
    });

    await check('all-unavailable-detected', async () => {
        const entries = [
            { email: 'a@example.com', status: 'error', unavailable: true, disabled: false, reasonCode: 'AG_AUTH', friendlyReason: 'a' },
            { email: 'b@example.com', status: 'error', unavailable: true, disabled: false, reasonCode: 'AG_LOCATION', friendlyReason: 'location reason' }
        ];
        const restore = patch(AG, 'listManagedCredentials', async () => entries);
        try {
            const result = await AG.getUnavailableReason();
            ok(result.ok === false, 'expected unavailable result');
            ok(result.code === 'AG_LOCATION', 'code=' + result.code);
            ok(/location reason/.test(result.message), 'wrong chosen message');
            return 'code=' + result.code + ' accounts=' + result.accounts.join(',');
        } finally { restore(); }
    });

    await check('healthy-account-does-not-block', async () => {
        const entries = [
            { email: 'a@example.com', status: 'error', unavailable: true, disabled: false, reasonCode: 'AG_LOCATION', friendlyReason: 'a' },
            { email: 'b@example.com', status: 'active', unavailable: false, disabled: false, reasonCode: 'AG_AUTH', friendlyReason: 'b' }
        ];
        const restore = patch(AG, 'listManagedCredentials', async () => entries);
        try {
            const result = await AG.getUnavailableReason();
            ok(result.ok === true, 'healthy account was blocked');
            return 'ok=true';
        } finally { restore(); }
    });

    await check('chat-completion-fails-fast', async () => {
        AG.resetAccountBlockCache();
        let implCalls = 0;
        const restores = [
            patch(AG, 'getUnavailableReason', async () => ({
                ok: false, code: 'AG_LOCATION', message: 'location blocked', accounts: ['a@example.com']
            })),
            patch(AG, '_chatCompletionImpl', async () => { implCalls++; return { content: 'OK' }; })
        ];
        try {
            let thrown = null;
            try { await AG.chatCompletion({ messages: [] }); } catch (e) { thrown = e; }
            ok(thrown && thrown.code === 'AG_LOCATION', 'code=' + (thrown && thrown.code));
            ok(/location blocked/.test(String(thrown && thrown.message)), 'message=' + (thrown && thrown.message));
            ok(implCalls === 0, 'model cascade ran ' + implCalls + ' times');
            return 'cascadeCalls=0 code=' + thrown.code;
        } finally { restoreAll(restores); }
    });

    await check('test-account-surfaces-real-reason', async () => {
        const restores = [
            patch(AG, 'ensureProxyRunning', async () => true),
            patch(AG, 'listManagedCredentials', async () => [{
                file: 'antigravity-test-account.json',
                name: 'antigravity-test-account.json',
                email: 'test@example.com',
                status: 'error',
                statusMessage: LOCATION_BODY,
                unavailable: true,
                disabled: false
            }])
        ];
        try {
            const result = await AG.testAccount({ email: 'test@example.com' });
            ok(result.connected === false, 'connected=' + result.connected);
            ok(result.code === 'AG_LOCATION', 'code=' + result.code);
            ok(/location/i.test(result.error), 'error=' + result.error);
            return 'code=' + result.code;
        } finally { restoreAll(restores); }
    });

    await check('block-reason-found-even-when-active', async () => {
        const restore = patch(AG, 'listManagedCredentials', async () => [{
            email: 'flip@example.com',
            status: 'active',
            unavailable: false,
            disabled: false,
            reasonCode: 'AG_LOCATION',
            friendlyReason: 'not available in your location'
        }]);
        try {
            const block = await AG.getCredentialBlockReason();
            ok(block && block.code === 'AG_LOCATION', 'block=' + JSON.stringify(block));
            return 'code=' + block.code;
        } finally { restore(); }
    });

    await check('cascade-failure-reports-location-not-onboarding', async () => {
        // Reproduces the live shape: every request is a 503 "auth_unavailable"
        // (classified AG_ONBOARDING), while the credential carries a 403
        // UNSUPPORTED_LOCATION message. The thrown error must be AG_LOCATION.
        const originalFetch = global.fetch;
        const restores = [
            patch(AG, 'ensureProxyRunning', async () => true),
            patch(AG, 'getSettings', () => ({
                enabled: true, port: 8317, apiKey: 'test', primaryModel: 'gemini-3-flash',
                fallbackModel: 'gemini-3.5-flash-lite', scriptModel: 'gemini-3-flash'
            })),
            patch(AG, 'getEffectiveApiKey', () => 'test'),
            patch(AG, 'fetchModelIds', async () => ['gemini-3-flash', 'gemini-3.5-flash-lite']),
            patch(AG, 'getCredentialBlockReason', async () => ({
                code: 'AG_LOCATION', message: 'Gemini Code Assist is not available in this location.', accounts: ['x@example.com']
            }))
        ];
        global.fetch = async () => ({
            ok: false,
            status: 503,
            text: async () => '{"error":{"message":"auth_unavailable: no auth available (providers=antigravity, model=gemini-3-flash; last upstream error: PERMISSION_DENIED)"}}'
        });
        try {
            let thrown = null;
            try { await AG._chatCompletionImpl({ messages: [], model: 'gemini-3-flash', max_tokens: 16 }); }
            catch (e) { thrown = e; }
            ok(thrown && thrown.code === 'AG_LOCATION', 'code=' + (thrown && thrown.code));
            ok(/location/i.test(String(thrown && thrown.message)), 'message=' + (thrown && thrown.message));
            return 'code=' + thrown.code;
        } finally {
            global.fetch = originalFetch;
            restoreAll(restores);
        }
    });

    await check('three-accounts-one-healthy-does-not-block', async () => {
        const entries = [
            { email: 'blocked1@example.com', status: 'error', unavailable: true, disabled: false, reasonCode: 'AG_LOCATION', friendlyReason: 'loc' },
            { email: 'blocked2@example.com', status: 'error', unavailable: true, disabled: false, reasonCode: 'AG_COOLDOWN', friendlyReason: 'cool' },
            { email: 'good@example.com', status: 'active', unavailable: false, disabled: false, reasonCode: 'AG_AUTH', friendlyReason: 'ok' }
        ];
        const restore = patch(AG, 'listManagedCredentials', async () => entries);
        try {
            const result = await AG.getUnavailableReason();
            ok(result.ok === true, 'one healthy account among three was blocked');
            return 'ok=true (2 blocked + 1 healthy)';
        } finally { restore(); }
    });

    await check('chat-completion-proceeds-with-healthy-account', async () => {
        AG.resetAccountBlockCache();
        let implCalls = 0;
        const restores = [
            patch(AG, 'getUnavailableReason', async () => ({ ok: true })),
            patch(AG, '_chatCompletionImpl', async () => { implCalls++; return { content: 'OK' }; })
        ];
        try {
            const reply = await AG.chatCompletion({ messages: [] });
            ok(reply && reply.content === 'OK', 'reply=' + JSON.stringify(reply));
            ok(implCalls === 1, 'cascade calls=' + implCalls);
            return 'cascadeCalls=1';
        } finally { restoreAll(restores); }
    });

    await check('block-reason-prefers-location-over-cooldown', async () => {
        const entries = [
            { email: 'cool@example.com', status: 'error', unavailable: true, disabled: false, reasonCode: 'AG_COOLDOWN', friendlyReason: 'cooldown msg' },
            { email: 'loc@example.com', status: 'error', unavailable: true, disabled: false, reasonCode: 'AG_LOCATION', friendlyReason: 'location msg' }
        ];
        const restore = patch(AG, 'listManagedCredentials', async () => entries);
        try {
            const block = await AG.getCredentialBlockReason();
            ok(block && block.code === 'AG_LOCATION', 'code=' + (block && block.code));
            ok(/location/.test(block.message), 'message=' + block.message);
            return 'code=' + block.code + ' accounts=' + block.accounts.join(',');
        } finally { restore(); }
    });

    await check('fresh-block-skips-later-cascades', async () => {
        AG.resetAccountBlockCache();
        let implCalls = 0;
        const restores = [
            patch(AG, 'getUnavailableReason', async () => ({ ok: false, code: 'AG_LOCATION', message: 'blocked', accounts: ['a'] })),
            patch(AG, '_chatCompletionImpl', async () => { implCalls++; return { content: 'OK' }; })
        ];
        try {
            try { await AG.chatCompletion({ messages: [] }); } catch (_) {}
            const before = implCalls;
            const t0 = Date.now();
            let second = null;
            try { await AG.chatCompletion({ messages: [] }); } catch (e) { second = e; }
            ok(second && second.code === 'AG_LOCATION', 'second code=' + (second && second.code));
            ok(implCalls === before, 'cascade ran again: ' + implCalls);
            ok(Date.now() - t0 < 500, 'second call was slow: ' + (Date.now() - t0) + 'ms');
            return 'secondCalls=0 in ' + (Date.now() - t0) + 'ms';
        } finally { AG.resetAccountBlockCache(); restoreAll(restores); }
    });

    await check('planner-recognizes-location-and-cooldown', async () => {
        const source = fs.readFileSync(path.join(ROOT, 'src', 'engine', 'localPipelineWorker.js'), 'utf8');
        ok(/err\.code === 'AG_LOCATION'/.test(source), 'AG_LOCATION not treated as account error');
        ok(/err\.code === 'AG_COOLDOWN'/.test(source), 'AG_COOLDOWN not treated as account error');
        ok(/if \(!agLiveUsable\) return false;/.test(source), 'connected check ignores live credential health');
        ok(/await refreshAgLiveHealth\(\);/.test(source), 'live health is never refreshed');
        ok(/hasConnectedAntigravityAccount\(\) \|\| agBlocked/.test(source), 'blocked account can still leak to cloud AI');
        ok(/agBlocked = agBlocked \|\| agErr/.test(source), 'blocked reason is not retained');
        ok(/Antigravity account unavailable/.test(source), 'blocked-account message missing');
        return 'planner wiring present';
    });

    console.log('---');
    if (failures) console.log('ACCOUNT HEALTH CHECKS fail=' + failures);
    else console.log('ACCOUNT HEALTH CHECKS pass=13 fail=0');
})();
