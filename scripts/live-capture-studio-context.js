'use strict';
/* Read-only: capture the live Studio upload context from the saved partition. */
const { app, BrowserWindow } = require('electron');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const USER_DATA = path.join(process.env.APPDATA || '', 'vidpulse-ai-studio');
app.setPath('userData', USER_DATA);
const CHANNEL_ID = 'UCbtBmFxtcWGXM5zYM1EecKQ';
const URL = 'https://www.youtube.com/upload';

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

app.whenReady().then(async () => {
    const engine = require(path.join(ROOT, 'src', 'engine', 'youtubeChannelManager.js'));
    const keepAlive = new BrowserWindow({ width: 1, height: 1, show: false, webPreferences: { sandbox: true } });
    const win = new BrowserWindow({ width: 1, height: 1, show: false, webPreferences: { partition: 'persist:ytc-network-connect', sandbox: true } });
    try {
        await win.webContents.loadURL(URL);
        await sleep(5000);
        const finalUrl = win.webContents.getURL();
        const title = await win.webContents.executeJavaScript('document.title', true);
        const html = await win.webContents.executeJavaScript('document.documentElement.outerHTML', true);
        const cfg = engine.parseYtcfg(html);
        const ctx = cfg && cfg.INNERTUBE_CONTEXT;
        console.log('FINAL_URL ' + finalUrl);
        console.log('TITLE ' + title);
        console.log('CFG ' + JSON.stringify({
            loggedIn: cfg && cfg.LOGGED_IN,
            hasKey: !!(cfg && cfg.INNERTUBE_API_KEY),
            cfgChannelId: cfg && cfg.CHANNEL_ID || ''
        }));
        console.log('CONTEXT ' + JSON.stringify({
            keys: ctx ? Object.keys(ctx) : [],
            requestKeys: ctx && ctx.request ? Object.keys(ctx.request) : [],
            userKeys: ctx && ctx.user ? Object.keys(ctx.user) : [],
            hasAttestation: !!(ctx && ctx.request && ctx.request.attestationResponseData),
            hasEats: !!(ctx && ctx.request && ctx.request.eats),
            hasSessionToken: !!(ctx && ctx.request && ctx.request.sessionInfo && ctx.request.sessionInfo.token),
            delegationChannel: ctx && ctx.user && ctx.user.delegationContext ? ctx.user.delegationContext.externalChannelId : ''
        }));
    } catch (e) {
        console.log('CAPTURE_ERROR ' + e.message);
    }
    if (!win.isDestroyed()) win.destroy();
    if (!keepAlive.isDestroyed()) keepAlive.destroy();
    setTimeout(() => app.exit(0), 500);
}).catch((e) => { console.error('SCRIPT_ERROR ' + (e && e.stack || e)); setTimeout(() => app.exit(1), 500); });
