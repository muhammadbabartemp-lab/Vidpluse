'use strict';

// ROUND 50 model-catalog audit.
// Enumerates the live CLIProxyAPI /v1/models catalog and probes every advertised
// model against every saved Antigravity credential. Requests go straight to the
// local proxy so app-side model failover cannot mask an unavailable model.

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const AG = require(path.join(ROOT, 'src', 'engine', 'antigravityManager.js'));
const CATALOG = require(path.join(ROOT, 'src', 'engine', 'antigravityModelCatalog.js'));
const OUT = path.join(ROOT, 'screenshots', 'after', 'antigravity-model-audit-r50');
const PROMPT = 'Reply with exactly: OK';
const REQUEST_TIMEOUT_MS = 20000;

function sanitize(text) {
    return String(text || '')
        .replace(/(token|api[_-]?key|authorization|bearer)\s*[:=]\s*["']?[^,\s"'}]+/gi, '$1=[REDACTED]')
        .replace(/\bsk-[A-Za-z0-9_-]{8,}/g, '[REDACTED]')
        .replace(/\bAIza[A-Za-z0-9_-]{10,}/g, '[REDACTED]')
        .slice(0, 240);
}

function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

function credentialKey(entry) {
    return String(entry && (entry.name || entry.file || '') || '');
}

function failureFrom(text, status) {
    let code = '';
    let message = String(text || '');
    try {
        const parsed = JSON.parse(text);
        const error = parsed && parsed.error ? parsed.error : parsed;
        code = String((error && (error.code || error.type)) || '');
        message = String((error && error.message) || text || '');
    } catch (_) {}
    return { ok: false, status, code: code || 'HTTP_' + status, message: sanitize(message) };
}

async function probeModel(port, key, model) {
    const started = Date.now();
    for (let attempt = 1; attempt <= 2; attempt++) {
        let res;
        try {
            res = await fetch(`http://127.0.0.1:${port}/v1/chat/completions`, {
                method: 'POST',
                headers: { 'Authorization': 'Bearer ' + key, 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    model,
                    messages: [{ role: 'user', content: PROMPT }],
                    temperature: 0,
                    max_tokens: 16
                }),
                signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
            });
        } catch (err) {
            const timedOut = err && (err.name === 'TimeoutError' || err.name === 'AbortError');
            if (timedOut && attempt === 1) { await sleep(400); continue; }
            return {
                ok: false,
                code: timedOut ? 'AG_BUSY' : 'AG_OFFLINE',
                status: 0,
                message: sanitize((err && err.message) || 'proxy unreachable'),
                latencyMs: Date.now() - started
            };
        }

        if (!res.ok) {
            const result = failureFrom(await res.text().catch(() => ''), res.status);
            if ((res.status === 429 || res.status === 503 || res.status === 529) && attempt === 1) {
                await sleep(700);
                continue;
            }
            return Object.assign(result, { latencyMs: Date.now() - started });
        }

        const data = await res.json().catch(() => ({}));
        const choice = data && data.choices && data.choices[0];
        const reply = choice && choice.message ? String(choice.message.content || '') : '';
        return {
            ok: true,
            status: res.status,
            requestedModel: model,
            // Proxy may answer with an alias (e.g. gemini-3.8-flash-n for
            // gemini-3.8-flash-high). Classify by the advertised request ID.
            responseModel: String(data.model || model),
            reply: sanitize(reply.trim().slice(0, 80)),
            latencyMs: Date.now() - started
        };
    }
    return { ok: false, code: 'AG_BUSY', status: 0, message: 'no response after retries', latencyMs: Date.now() - started };
}

async function main() {
    fs.mkdirSync(OUT, { recursive: true });
    await AG.ensureProxyRunning();

    const settings = AG.getSettings();
    const port = parseInt(settings.port, 10) || 8317;
    const key = AG.getEffectiveApiKey();
    const currentAdvertised = await AG.fetchAdvertisedModelIds();
    // The proxy's advertised list changes between account refreshes. Keep every
    // previously cataloged ID in the probe set so a transient omission cannot
    // silently drop a model that has already answered OK.
    const advertised = Array.from(new Set([...currentAdvertised,
        ...CATALOG.WORKING_MODELS, ...CATALOG.UNAVAILABLE_MODELS]));
    const savedAccounts = AG.listAccounts().filter(a => a.type === 'antigravity');
    const entries = await AG.listManagedCredentials();
    const resultsByAccount = [];

    for (const account of savedAccounts) {
        const targetEmail = String(account.email || '').trim().toLowerCase();
        const target = entries.find(e => String(e.file || '') === String(account.file || '') ||
            String(e.email || '').trim().toLowerCase() === targetEmail);
        // Proxy status can flip to "error" after a single transient upstream failure.
        // A status word alone is not proof the credential is unusable; probe it.
        if (!target || target.disabled || target.unavailable) {
            resultsByAccount.push({ email: targetEmail || account.file, skipped: true,
                reason: target ? (target.status || 'disabled') : 'not loaded in proxy', results: [] });
            continue;
        }

        const targetKey = credentialKey(target);
        const others = entries.filter(e => credentialKey(e) !== targetKey && !e.disabled);
        const changed = [];
        const results = [];
        try {
            for (const entry of others) {
                const name = credentialKey(entry);
                await AG.setManagedCredentialDisabled(name, true);
                changed.push(name);
            }
            for (const model of advertised) {
                const result = await probeModel(port, key, model);
                results.push(Object.assign({ model, requestedModel: model }, result));
                console.log((result.ok ? 'PASS ' : 'FAIL ') + targetEmail + ' ' + model +
                    ' ' + JSON.stringify({ status: result.status, code: result.code, ms: result.latencyMs,
                        responseModel: result.responseModel, reply: result.reply, message: result.message }));
            }
        } finally {
            for (const name of changed) {
                try { await AG.setManagedCredentialDisabled(name, false); }
                catch (err) { console.warn('[audit] Could not restore credential ' + name + ': ' + sanitize(err && err.message)); }
            }
        }
        resultsByAccount.push({ email: targetEmail || target.file, file: target.file,
            status: target.status || 'active', results });
    }

    const observedWorking = advertised.filter(model => resultsByAccount.some(a =>
        (a.results || []).some(r => r.model === model && r.ok)));
    // Cumulative rule: a model that has ever answered OK stays working. An ID is
    // removed only when no audited account has ever produced a successful reply.
    const workingModels = Array.from(new Set([...CATALOG.WORKING_MODELS, ...observedWorking]));
    const unavailableModels = advertised.filter(model => !workingModels.includes(model));
    const flakyModels = workingModels.filter(model => resultsByAccount.some(a =>
        (a.results || []).some(r => r.model === model && !r.ok)));

    const evidence = {
        at: new Date().toISOString(),
        source: 'live CLIProxyAPI /v1/models + direct /v1/chat/completions probe',
        port,
        currentAdvertisedModels: currentAdvertised,
        advertisedModels: advertised,
        savedAccounts: savedAccounts.map(a => ({ email: a.email, file: a.file })),
        resultsByAccount,
        workingModels,
        unavailableModels,
        flakyModels
    };
    const file = path.join(OUT, 'evidence.json');
    fs.writeFileSync(file, JSON.stringify(evidence, null, 2));

    console.log('---');
    console.log('ADVERTISED ' + advertised.length + ': ' + advertised.join(','));
    console.log('WORKING ' + workingModels.length + ': ' + workingModels.join(','));
    console.log('UNAVAILABLE ' + unavailableModels.length + ': ' + unavailableModels.join(','));
    console.log('FLAKY ' + flakyModels.length + ': ' + flakyModels.join(','));
    console.log('EVIDENCE ' + file);
}

main().catch(err => {
    console.error('AUDIT FAILED ' + sanitize((err && err.stack) || err));
    process.exitCode = 1;
});
