'use strict';
/* ROUND 51 read-only reproducer: network-only channel creation token failure.
 * It runs the exact getCreationForm step used by createNetworkChannels, without
 * calling create_channel or writing the registry. */
console.log('R51_REPRO_START');
const { app, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');

const ROOT = path.resolve(__dirname, '..');
const USER_DATA = path.join(process.env.APPDATA || '', 'vidpulse-ai-studio');
process.env.VIDPULSE_YOUTUBE_DIR = USER_DATA;
process.env.VIDPULSE_SETTINGS_DIR = USER_DATA;
app.setPath('userData', USER_DATA);

const EMAIL = process.env.REA_EMAIL || 'babar200412254@gmail.com';
let pass = 0;
let fail = 0;
function check(name, ok, detail) {
    if (ok) { pass += 1; console.log('PASS ' + name); }
    else { fail += 1; console.log('FAIL ' + name + (detail ? ' — ' + detail : '')); }
}

app.whenReady().then(async () => {
    const keepAlive = new BrowserWindow({ width: 1, height: 1, show: false, webPreferences: { sandbox: true } });
    try {
        const engine = require(path.join(ROOT, 'src', 'engine', 'youtubeChannelManager.js'));
        const registryPath = path.join(USER_DATA, 'ytc-channels.json');
        const registry = JSON.parse(fs.readFileSync(registryPath, 'utf8'));
        const entry = Object.entries(registry.accounts || {}).find(([, row]) => row && row.email === EMAIL);
        check('saved-network-gmail', !!entry && entry[1].authMode === 'network', EMAIL);
        if (!entry) throw new Error('Saved Gmail not found: ' + EMAIL);
        const [destinationId, account] = entry;

        const status = await engine.sessionStatus({ destinationId, email: account.email });
        console.log('SESSION_STATUS ' + JSON.stringify(status));
        check('network-session-ready', status.ok === true && status.connected === true, JSON.stringify(status));

        const form = await engine.getCreationForm({ email: account.email });
        console.log('FORM_RESULT ' + JSON.stringify({
            ok: form.ok,
            code: form.code || '',
            error: form.error || '',
            tokenLen: form.token ? String(form.token).length : 0,
            entityKey: form.entityKey ? 'present' : 'missing',
            defaultHandle: form.defaultHandle || ''
        }));
        check('reproduces-no-token', form.ok === false && form.code === 'no-token', JSON.stringify(form));

        console.log('---');
        console.log('PASS ' + pass + ' / FAIL ' + fail);
        if (!keepAlive.isDestroyed()) keepAlive.destroy();
        app.exit(fail ? 1 : 0);
    } catch (e) {
        console.error('R51_REPRO_ERROR ' + (e && e.stack || e));
        if (!keepAlive.isDestroyed()) keepAlive.destroy();
        app.exit(1);
    }
}).catch((e) => { console.error('APP_READY_ERROR ' + (e && e.stack || e)); app.exit(1); });
