'use strict';
/* Read-only: probe which Studio URLs expose a full delegated context. */
const { app, BrowserWindow } = require('electron');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const USER_DATA = path.join(process.env.APPDATA || '', 'vidpulse-ai-studio');
app.setPath('userData', USER_DATA);
const CID = 'UCbtBmFxtcWGXM5zYM1EecKQ';
const URLS = [
    'https://studio.youtube.com/',
    'https://studio.youtube.com/channel/' + CID + '/',
    'https://studio.youtube.com/channel/' + CID + '/videos',
    'https://studio.youtube.com/channel/' + CID + '/analytics',
    'https://studio.youtube.com/channel/' + CID + '/edit',
    'https://www.youtube.com/channel/' + CID + '/videos'
];

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

app.whenReady().then(async () => {
    const engine = require(path.join(ROOT, 'src', 'engine', 'youtubeChannelManager.js'));
    const keepAlive = new BrowserWindow({ width: 1, height: 1, show: false, webPreferences: { sandbox: true } });
    const win = new BrowserWindow({ width: 1, height: 1, show: false, webPreferences: { partition: 'persist:ytc-network-connect', sandbox: true } });
    for (const url of URLS) {
        try {
            await win.webContents.loadURL(url);
            await sleep(3500);
            const html = await win.webContents.executeJavaScript('document.documentElement.outerHTML', true);
            const cfg = engine.parseYtcfg(html);
            const ctx = cfg && cfg.INNERTUBE_CONTEXT;
            console.log('PROBE ' + JSON.stringify({
                requested: url,
                final: win.webContents.getURL(),
                title: '',
                loggedIn: cfg && cfg.LOGGED_IN,
                key: !!(cfg && cfg.INNERTUBE_API_KEY),
                cfgChannel: cfg && cfg.CHANNEL_ID || '',
                requestKeys: ctx && ctx.request ? Object.keys(ctx.request) : [],
                delegation: ctx && ctx.user && ctx.user.delegationContext ? ctx.user.delegationContext.externalChannelId : ''
            }));
        } catch (e) {
            console.log('PROBE_ERROR ' + url + ' ' + e.message);
        }
    }
    if (!win.isDestroyed()) win.destroy();
    if (!keepAlive.isDestroyed()) keepAlive.destroy();
    setTimeout(() => app.exit(0), 500);
}).catch((e) => { console.error('SCRIPT_ERROR ' + (e && e.stack || e)); setTimeout(() => app.exit(1), 500); });
