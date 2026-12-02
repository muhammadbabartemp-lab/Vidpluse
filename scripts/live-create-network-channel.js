'use strict';
/* One-shot live network-only channel creation for the user-confirmed Gmail. */
console.log('LIVE_CREATE_START');
const { app, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');

const ROOT = path.resolve(__dirname, '..');
const USER_DATA = path.join(process.env.APPDATA || '', 'vidpulse-ai-studio');
process.env.VIDPULSE_YOUTUBE_DIR = USER_DATA;
process.env.VIDPULSE_SETTINGS_DIR = USER_DATA;
app.setPath('userData', USER_DATA);

let pass = 0;
let fail = 0;
function check(name, ok, detail) {
    if (ok) { pass += 1; console.log('PASS ' + name); }
    else { fail += 1; console.log('FAIL ' + name + (detail ? ' — ' + detail : '')); }
}

app.whenReady().then(async () => {
    // Keep the main process alive while the async network calls complete.
    const keepAlive = new BrowserWindow({ width: 1, height: 1, show: false, webPreferences: { sandbox: true } });
    try {
        const engine = require(path.join(ROOT, 'src', 'engine', 'youtubeChannelManager.js'));
        const registryPath = path.join(USER_DATA, 'ytc-channels.json');
        const before = JSON.parse(fs.readFileSync(registryPath, 'utf8'));
        const ids = Object.keys(before.accounts || {}).filter((id) => {
            const row = before.accounts[id];
            return row && row.authMode === 'network' && row.email;
        });
        check('saved-network-account', ids.length === 1, JSON.stringify(ids));
        if (ids.length !== 1) throw new Error('Expected exactly one saved network Gmail.');

        const destinationId = ids[0];
        const account = before.accounts[destinationId];
        check('saved-gmail', account.email === 'moneymatrix2004@gmail.com', account.email);
        const status = await engine.sessionStatus({ destinationId, email: account.email });
        check('network-session-connected', status.ok === true && status.connected === true, JSON.stringify(status));

        // Pick from the same bundled pool the app ships, without touching UI state.
        global.window = global.window || {};
        require(path.join(ROOT, 'src', 'app', 'assets', 'js', 'american-names.data.js'));
        const names = Array.isArray(global.window.AMERICAN_NAMES) ? global.window.AMERICAN_NAMES : [];
        check('bundled-name-pool', names.length >= 200 && names.length <= 300, String(names.length));
        const existing = new Set((account.channels || []).map((c) => c.name));
        const available = names.filter((n) => !existing.has(n));
        const name = available[Math.floor(Math.random() * available.length)];
        const handle = name.toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 24);
        console.log('CHOSEN_NAME ' + name);
        console.log('PREFERRED_HANDLE ' + handle);

        const result = await engine.createNetworkChannels({
            items: [{ destinationId, email: account.email, name, handle }]
        });
        console.log('CREATE_RESULT ' + JSON.stringify(result, null, 2));
        check('create-result-ok', result.ok === true && result.created === 1, JSON.stringify(result.results));

        const after = JSON.parse(fs.readFileSync(registryPath, 'utf8'));
        const channels = Array.isArray(after.accounts[destinationId].channels) ? after.accounts[destinationId].channels : [];
        const created = channels.find((c) => c.name === name || c.id === (result.results[0] && result.results[0].channel && result.results[0].channel.id));
        check('channel-persisted', !!created, JSON.stringify(channels));
        if (created) {
            console.log('CHANNEL_ID ' + created.id);
            console.log('CHANNEL_HANDLE ' + created.handle);
            console.log('CHANNEL_URL ' + created.url);
        }
        console.log('---');
        console.log('PASS ' + pass + ' / FAIL ' + fail);
        if (!keepAlive.isDestroyed()) keepAlive.destroy();
        app.exit(fail ? 1 : 0);
    } catch (e) {
        console.error('LIVE_CREATE_ERROR ' + (e && e.stack || e));
        if (!keepAlive.isDestroyed()) keepAlive.destroy();
        app.exit(1);
    }
}).catch((e) => { console.error('APP_READY_ERROR ' + (e && e.stack || e)); app.exit(1); });
