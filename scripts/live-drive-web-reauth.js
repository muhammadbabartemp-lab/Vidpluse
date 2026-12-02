'use strict';
/* Diagnose/drive Studio's one-time web reauth in the saved session. */
const { app, BrowserWindow } = require('electron');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const USER_DATA = path.join(process.env.APPDATA || '', 'vidpulse-ai-studio');
app.setPath('userData', USER_DATA);
const EMAIL = 'moneymatrix2004@gmail.com';

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

app.whenReady().then(async () => {
    const engine = require(path.join(ROOT, 'src', 'engine', 'youtubeChannelManager.js'));
    const keepAlive = new BrowserWindow({ width: 1, height: 1, show: false, webPreferences: { sandbox: true } });
    const boot = await engine.bootstrapNetworkStudio(EMAIL);
    console.log('BOOT ' + JSON.stringify({ ok: boot.ok, code: boot.code }));
    const reauth = await engine.ensureStudioReauth(boot);
    console.log('MINT ' + JSON.stringify({ ok: reauth.ok, hasUrl: !!reauth.webReauthUrl, rapt: !!reauth.rapt }));
    if (!reauth.webReauthUrl) { app.exit(1); return; }
    const parsed = new URL(reauth.webReauthUrl);
    console.log('URL_HOST ' + parsed.host + ' LEN ' + reauth.webReauthUrl.length);

    const win = new BrowserWindow({ width: 1000, height: 720, show: true, webPreferences: { partition: 'persist:ytc-network-connect', sandbox: true } });
    try {
        await win.webContents.loadURL(reauth.webReauthUrl);
        await sleep(30000);
        console.log('FINAL_URL ' + win.webContents.getURL());
        const title = await win.webContents.executeJavaScript('document.title', true);
        console.log('TITLE ' + title);
        const text = await win.webContents.executeJavaScript('document.body.innerText', true);
        console.log('BODY ' + JSON.stringify(String(text || '').slice(0, 800)));
        const nums = String(text || '').match(/\b\d{2,6}\b/g) || [];
        console.log('NUMBERS ' + JSON.stringify([...new Set(nums)].slice(0, 20)));
        const items = await win.webContents.executeJavaScript(`(() => {
            const out = [];
            for (const store of [localStorage, sessionStorage]) {
                for (let i = 0; i < store.length; i += 1) {
                    const name = store.key(i);
                    out.push({ store: store === localStorage ? 'local' : 'session', name, len: (store.getItem(name) || '').length });
                }
            }
            return out;
        })()`, true);
        items.forEach((it) => console.log('STORAGE ' + it.store + ' ' + it.name + ' len=' + it.len));
    } catch (e) {
        console.log('DRIVE_ERROR ' + e.message);
    }
    if (!win.isDestroyed()) win.destroy();
    if (!keepAlive.isDestroyed()) keepAlive.destroy();
    setTimeout(() => app.exit(0), 500);
}).catch((e) => { console.error('SCRIPT_ERROR ' + (e && e.stack || e)); setTimeout(() => app.exit(1), 500); });
