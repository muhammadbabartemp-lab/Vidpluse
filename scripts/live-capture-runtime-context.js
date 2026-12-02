'use strict';
/* Read-only: inspect live runtime ytcfg context after JS has run. */
const { app, BrowserWindow } = require('electron');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const USER_DATA = path.join(process.env.APPDATA || '', 'vidpulse-ai-studio');
app.setPath('userData', USER_DATA);
const URLS = [
    'https://www.youtube.com/',
    'https://www.youtube.com/feed/you',
    'https://studio.youtube.com/',
    'https://studio.youtube.com/channel/UCbtBmFxtcWGXM5zYM1EecKQ/videos/upload'
];
function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }
app.whenReady().then(async () => {
    const keepAlive = new BrowserWindow({ width: 1, height: 1, show: false, webPreferences: { sandbox: true } });
    const win = new BrowserWindow({ width: 1, height: 1, show: false, webPreferences: { partition: 'persist:ytc-network-connect', sandbox: true } });
    for (const url of URLS) {
        try {
            await win.webContents.loadURL(url);
            await sleep(5000);
            const shape = await win.webContents.executeJavaScript(`(() => {
                try {
                    const cfg = (window.ytcfg && ytcfg.data_) ? ytcfg.data_ : null;
                    const ctx = (window.ytcfg && typeof ytcfg.get === 'function') ? ytcfg.get('INNERTUBE_CONTEXT') : null;
                    const req = ctx && ctx.request ? ctx.request : {};
                    return {
                        final: location.href,
                        title: document.title,
                        loggedIn: cfg ? cfg.LOGGED_IN : null,
                        hasCfg: !!cfg,
                        cfgKeys: cfg ? Object.keys(cfg).slice(0, 20) : [],
                        hasCtx: !!ctx,
                        ctxKeys: ctx ? Object.keys(ctx) : [],
                        clientName: ctx && ctx.client ? ctx.client.clientName : null,
                        requestKeys: Object.keys(req),
                        hasAttestation: !!req.attestationResponseData,
                        hasEats: !!req.eats,
                        hasSessionToken: !!(req.sessionInfo && req.sessionInfo.token),
                        userKeys: ctx && ctx.user ? Object.keys(ctx.user) : [],
                        delegation: ctx && ctx.user && ctx.user.delegationContext ? ctx.user.delegationContext.externalChannelId : ''
                    };
                } catch (e) { return { error: String(e) }; }
            })()`, true);
            console.log('RUNTIME ' + JSON.stringify(shape));
        } catch (e) { console.log('RUNTIME_ERROR ' + url + ' ' + e.message); }
    }
    if (!win.isDestroyed()) win.destroy();
    if (!keepAlive.isDestroyed()) keepAlive.destroy();
    setTimeout(() => app.exit(0), 500);
}).catch((e) => { console.error('SCRIPT_ERROR ' + (e && e.stack || e)); setTimeout(() => app.exit(1), 500); });
