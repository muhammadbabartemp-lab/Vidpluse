'use strict';
/* Read-only diagnostics for the saved network-sign-in partition. */
const { app, BrowserWindow, session } = require('electron');
const path = require('path');
const crypto = require('crypto');
const ROOT = path.resolve(__dirname, '..');
const USER_DATA = path.join(process.env.APPDATA || '', 'vidpulse-ai-studio');
app.setPath('userData', USER_DATA);

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }
function shortHash(v) { return crypto.createHash('sha256').update(String(v || '')).digest('hex').slice(0, 12); }

app.whenReady().then(async () => {
    const engine = require(path.join(ROOT, 'src', 'engine', 'youtubeChannelManager.js'));
    const keepAlive = new BrowserWindow({ width: 1, height: 1, show: false, webPreferences: { sandbox: true } });
    const win = new BrowserWindow({ width: 1, height: 1, show: false, webPreferences: { partition: 'persist:ytc-network-connect', sandbox: true } });
    try {
        await win.webContents.loadURL('https://www.youtube.com/');
        await sleep(3000);
        const html = await win.webContents.executeJavaScript('document.documentElement.outerHTML', true);
        const cfg = engine.parseYtcfg(html);
        console.log('CFG ' + JSON.stringify({
            loggedIn: cfg && cfg.LOGGED_IN,
            hasKey: !!(cfg && cfg.INNERTUBE_API_KEY),
            channelId: cfg && cfg.CHANNEL_ID || '',
            visitorLen: String(cfg && cfg.VISITOR_DATA || '').length
        }));
        const title = await win.webContents.executeJavaScript('document.title', true);
        console.log('TITLE ' + title);
        const body = String(await win.webContents.executeJavaScript('document.body.innerText', true) || '');
        console.log('SIGN_IN_HINT ' + /sign in|choose an account/i.test(body));
    } catch (e) {
        console.log('PAGE_ERROR ' + e.message);
    }
    try { if (!win.isDestroyed()) win.destroy(); } catch (e) { /* noop */ }

    const cookies = await session.fromPartition('persist:ytc-network-connect').cookies.get({});
    cookies.filter((c) => /youtube\.com$/.test(String(c.domain || '').replace(/^\./, '')))
        .sort((a, b) => a.name.localeCompare(b.name))
        .forEach((c) => console.log('YT_COOKIE ' + c.name + ' domain=' + c.domain +
            ' len=' + String(c.value || '').length + ' hash=' + shortHash(c.value) +
            ' expires=' + (c.expirationDate ? new Date(c.expirationDate * 1000).toISOString() : 'session')));

    const result = await engine.recoverNetworkAccount();
    console.log('RECOVER ' + JSON.stringify({ ok: result.ok, email: result.email, error: result.error, code: result.code }));
    if (!keepAlive.isDestroyed()) keepAlive.destroy();
    setTimeout(() => app.exit(0), 500);
}).catch((e) => { console.error('DIAG_ERROR ' + (e && e.stack || e)); setTimeout(() => app.exit(1), 500); });
