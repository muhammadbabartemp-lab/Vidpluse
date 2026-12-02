'use strict';
/**
 * Live Groq key verification using the REAL saved key in this app's userData.
 * Main process only. Never prints the raw key.
 *
 *   env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron scripts/test-groq-key-live.js
 */
const { app, safeStorage } = require('electron');
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const store = require(path.join(ROOT, 'src', 'engine', 'groqKeyStore'));
const probe = require(path.join(ROOT, 'src', 'engine', 'groqKeyProbe'));

// Match the installed app's identity; Electron safeStorage entropy is app-scoped.
app.setName('vidpulse-ai-studio');

const watchdog = setTimeout(() => {
    console.log('FAIL groq-key-live timeout');
    app.exit(1);
}, 60000);

app.whenReady().then(async () => {
    try {
        const dir = process.env.VIDPULSE_SETTINGS_DIR || app.getPath('userData');
        const keyFile = path.join(dir, 'groq-key.enc');
        console.log('LIVE_KEY_DIAG ' + JSON.stringify({
            userData: app.getPath('userData'),
            dir,
            exists: fs.existsSync(keyFile),
            bytes: fs.existsSync(keyFile) ? fs.statSync(keyFile).size : 0,
            safeStorage: typeof safeStorage.isEncryptionAvailable === 'function' ? safeStorage.isEncryptionAvailable() : false
        }));
        const status = store.status();
        console.log('LIVE_KEY_STATUS ' + JSON.stringify(status));
        if (!status.configured) {
            console.log('FAIL no Groq key is saved');
            clearTimeout(watchdog);
            app.exit(1);
            return;
        }
        const res = await probe.testKey(store.getKey());
        console.log('LIVE_KEY_TEST ' + JSON.stringify(res));
        console.log(res.ok ? 'PASS saved Groq key works for captions' : 'FAIL saved Groq key did not pass');
        clearTimeout(watchdog);
        app.exit(res.ok ? 0 : 1);
    } catch (err) {
        console.log('FAIL ' + ((err && err.message) || String(err)));
        clearTimeout(watchdog);
        app.exit(1);
    }
});
