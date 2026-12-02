'use strict';
/* One-shot finalization of an already-created pure-HTTP upload draft. */
const { app, BrowserWindow } = require('electron');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const USER_DATA = path.join(process.env.APPDATA || '', 'vidpulse-ai-studio');
process.env.VIDPULSE_YOUTUBE_DIR = USER_DATA;
process.env.VIDPULSE_SETTINGS_DIR = USER_DATA;
app.setPath('userData', USER_DATA);

const EMAIL = process.env.FINALIZE_EMAIL || 'moneymatrix2004@gmail.com';
const CHANNEL_ID = process.env.FINALIZE_CHANNEL_ID || 'UCbtBmFxtcWGXM5zYM1EecKQ';
const VIDEO_ID = process.env.FINALIZE_VIDEO_ID || 'oXhCmaDQHZQ';

app.whenReady().then(async () => {
    const keepAlive = new BrowserWindow({ width: 1, height: 1, show: false, webPreferences: { sandbox: true } });
    try {
        const engine = require(path.join(ROOT, 'src', 'engine', 'youtubeChannelManager.js'));
        const result = await engine.finalizeNetworkDraft({ email: EMAIL, channelId: CHANNEL_ID, videoId: VIDEO_ID });
        console.log('FINALIZE_RESULT ' + JSON.stringify(result, null, 2));
        if (!keepAlive.isDestroyed()) keepAlive.destroy();
        app.exit(result && result.ok ? 0 : 1);
    } catch (e) {
        console.error('FINALIZE_ERROR ' + (e && e.stack || e));
        if (!keepAlive.isDestroyed()) keepAlive.destroy();
        app.exit(1);
    }
}).catch((e) => { console.error('APP_READY_ERROR ' + (e && e.stack || e)); app.exit(1); });
