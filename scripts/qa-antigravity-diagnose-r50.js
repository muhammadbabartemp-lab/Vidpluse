'use strict';
/** ROUND 50 read-only Antigravity diagnostics. Never prints tokens or keys. */
if (process.env.ELECTRON_RUN_AS_NODE) {
    console.error('FAIL harness requires real Electron: unset ELECTRON_RUN_AS_NODE first.');
    process.exit(1);
}
const { app } = require('electron');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');

app.whenReady().then(async () => {
    const AG = require(path.join(ROOT, 'src', 'engine', 'antigravityManager.js'));
    const status = await AG.checkProxyStatus();
    const settings = status.settings || AG.getSettings();
    console.log('STATUS online=' + status.online + ' accounts=' + status.accountsCount +
        ' reasonCode=' + String(status.reasonCode || 'none') +
        ' port=' + status.port);
    console.log('MODELS ' + JSON.stringify((status.models || []).slice(0, 40)));
    console.log('SETTINGS ' + JSON.stringify({
        enabled: settings.enabled,
        primaryModel: settings.primaryModel,
        fallbackModel: settings.fallbackModel,
        scriptModel: settings.scriptModel,
        imagePromptModel: settings.imagePromptModel,
        autoRotate: settings.autoRotate,
    }));
    console.log('ACCOUNTS ' + JSON.stringify((status.accounts || []).map(a => ({
        file: a.file, email: a.email, type: a.type, disabled: a.disabled, expired: a.expired,
        projectConfigured: !!a.project_id,
    }))));
    if (status.reason) console.log('REASON ' + String(status.reason).slice(0, 300));
    const logTail = AG.readProxyLogTail ? AG.readProxyLogTail(12) : [];
    if (logTail.length) console.log('LOG_TAIL ' + JSON.stringify(logTail));

    for (const model of [settings.scriptModel, 'gemini-3.5-flash-low', 'gemini-3.1-pro-low', 'claude-sonnet-5-5']) {
        if (!model) continue;
        const started = Date.now();
        try {
            const reply = await AG.chatCompletion({
                messages: [{ role: 'user', content: 'Reply with exactly: OK' }],
                model, temperature: 0, max_tokens: 16,
            });
            console.log('CHAT ' + model + ' ok ' + (Date.now() - started) + 'ms content=' +
                JSON.stringify(String(reply.content || '').slice(0, 40)));
        } catch (err) {
            console.log('CHAT ' + model + ' fail ' + (Date.now() - started) + 'ms code=' +
                String(err && err.code || 'ERR') + ' message=' + String(err && err.message || '').slice(0, 180));
        }
    }
    app.exit(0);
}).catch((e) => { console.error('DIAG ERROR ' + (e && e.stack || e)); app.exit(1); });
