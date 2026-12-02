'use strict';
/* ROUND 51 read-only form diagnostic. Returns sanitized response shape only. */
console.log('R51_FORM_DIAG_START');
const { app, BrowserWindow } = require('electron');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const USER_DATA = path.join(process.env.APPDATA || '', 'vidpulse-ai-studio');
process.env.VIDPULSE_YOUTUBE_DIR = USER_DATA;
process.env.VIDPULSE_SETTINGS_DIR = USER_DATA;
app.setPath('userData', USER_DATA);

const EMAILS = (process.env.REA_EMAILS ||
    'babar200412254@gmail.com,moneymatrix2004@gmail.com').split(',').map((s) => s.trim()).filter(Boolean);

app.whenReady().then(async () => {
    const keepAlive = new BrowserWindow({ width: 1, height: 1, show: false, webPreferences: { sandbox: true } });
    try {
        const engine = require(path.join(ROOT, 'src', 'engine', 'youtubeChannelManager.js'));
        for (const email of EMAILS) {
            const result = await engine.diagnoseCreationForm({ email });
            console.log('FORM_DIAG ' + email + ' ' + JSON.stringify(result));
        }
        console.log('R51_FORM_DIAG_DONE');
        if (!keepAlive.isDestroyed()) keepAlive.destroy();
        app.exit(0);
    } catch (e) {
        console.error('R51_FORM_DIAG_ERROR ' + (e && e.stack || e));
        if (!keepAlive.isDestroyed()) keepAlive.destroy();
        app.exit(1);
    }
}).catch((e) => { console.error('APP_READY_ERROR ' + (e && e.stack || e)); app.exit(1); });
