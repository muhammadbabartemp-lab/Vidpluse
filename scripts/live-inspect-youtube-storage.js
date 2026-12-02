'use strict';
/* Read-only: list storage item names and value sizes in saved partition. */
const { app, BrowserWindow } = require('electron');
const path = require('path');
const USER_DATA = path.join(process.env.APPDATA || '', 'vidpulse-ai-studio');
app.setPath('userData', USER_DATA);
const PAGES = ['https://www.youtube.com/', 'https://studio.youtube.com/'];

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

app.whenReady().then(async () => {
    const keepAlive = new BrowserWindow({ width: 1, height: 1, show: false, webPreferences: { sandbox: true } });
    for (const page of PAGES) {
        const win = new BrowserWindow({ width: 1, height: 1, show: false, webPreferences: { partition: 'persist:ytc-network-connect', sandbox: true } });
        try {
            await win.webContents.loadURL(page);
            await sleep(3000);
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
            console.log('PAGE ' + page + ' FINAL ' + win.webContents.getURL() + ' ITEMS ' + items.length);
            items.forEach((it) => console.log('  ' + it.store + ' ' + it.name + ' len=' + it.len));
        } catch (e) {
            console.log('PAGE_ERROR ' + page + ' ' + e.message);
        }
        if (!win.isDestroyed()) win.destroy();
    }
    if (!keepAlive.isDestroyed()) keepAlive.destroy();
    setTimeout(() => app.exit(0), 500);
}).catch((e) => { console.error('SCRIPT_ERROR ' + (e && e.stack || e)); setTimeout(() => app.exit(1), 500); });
