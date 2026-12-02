'use strict';
/* ROUND 51 live verification: reconcile an already-existing YouTube channel
 * for a saved network Gmail without calling create_channel. */
console.log('R51_LIVE_VERIFY_START');
const { app, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');

const ROOT = path.resolve(__dirname, '..');
const USER_DATA = path.join(process.env.APPDATA || '', 'vidpulse-ai-studio');
process.env.VIDPULSE_YOUTUBE_DIR = USER_DATA;
process.env.VIDPULSE_SETTINGS_DIR = USER_DATA;
app.setPath('userData', USER_DATA);

const EMAIL = process.env.REA_EMAIL || 'babar200412254@gmail.com';
const NAME = process.env.REA_NAME || 'My new channel';
const HANDLE = process.env.REA_HANDLE || '@mynewchannel';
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
        const before = JSON.parse(fs.readFileSync(registryPath, 'utf8'));
        const entry = Object.entries(before.accounts || {}).find(([, row]) => row && row.email === EMAIL);
        check('saved-network-gmail', !!entry && entry[1].authMode === 'network', EMAIL);
        if (!entry) throw new Error('Saved Gmail not found: ' + EMAIL);
        const [destinationId, account] = entry;

        const status = await engine.sessionStatus({ destinationId, email: account.email });
        check('network-session-ready', status.ok === true && status.connected === true, JSON.stringify(status));

        const result = await engine.createNetworkChannels({
            items: [{ destinationId, email: account.email, name: NAME, handle: HANDLE }]
        });
        console.log('RECONCILE_RESULT ' + JSON.stringify({
            ok: result.ok, created: result.created, imported: result.imported, failed: result.failed,
            results: (result.results || []).map((r) => ({
                ok: r.ok, imported: r.imported || 0, alreadyExists: !!r.alreadyExists,
                channelId: r.channel && r.channel.id, channelName: r.channel && r.channel.name,
                handle: r.channel && r.channel.handle, error: r.error || ''
            }))
        }));
        check('reconciled-not-created', result.ok === true && result.created === 0 && result.imported === 1 && result.failed === 0,
            JSON.stringify(result.results));

        const after = JSON.parse(fs.readFileSync(registryPath, 'utf8'));
        const channels = Array.isArray(after.accounts[destinationId].channels) ? after.accounts[destinationId].channels : [];
        const imported = result.results[0] && result.results[0].channel;
        const otherChannelIds = new Set();
        Object.entries(before.accounts || {}).forEach(([id, row]) => {
            if (id === destinationId) return;
            (row.channels || []).forEach((c) => { if (c && c.id) otherChannelIds.add(c.id); });
        });
        check('channel-saved-once', !!imported && channels.filter((c) => c.id === imported.id).length === 1,
            JSON.stringify(channels.map((c) => c.id)));
        check('no-wrong-channel-imported', !!imported && !otherChannelIds.has(imported.id),
            JSON.stringify({ imported: imported && imported.id, others: Array.from(otherChannelIds) }));

        console.log('---');
        console.log('PASS ' + pass + ' / FAIL ' + fail);
        if (!keepAlive.isDestroyed()) keepAlive.destroy();
        app.exit(fail ? 1 : 0);
    } catch (e) {
        console.error('R51_LIVE_VERIFY_ERROR ' + (e && e.stack || e));
        if (!keepAlive.isDestroyed()) keepAlive.destroy();
        app.exit(1);
    }
}).catch((e) => { console.error('APP_READY_ERROR ' + (e && e.stack || e)); app.exit(1); });
