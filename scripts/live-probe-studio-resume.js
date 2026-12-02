'use strict';
/* Probe whether the pending Studio draft can finish and mint createvideo. */
const { app, BrowserWindow } = require('electron');
const path = require('path');
const USER_DATA = path.join(process.env.APPDATA || '', 'vidpulse-ai-studio');
app.setPath('userData', USER_DATA);
const CHANNEL_ID = 'UCbtBmFxtcWGXM5zYM1EecKQ';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
app.whenReady().then(async () => {
    const win = new BrowserWindow({ title: 'Studio resume probe', width: 1280, height: 900, show: true,
        webPreferences: { partition: 'persist:ytc-network-connect', nodeIntegration: false, contextIsolation: true, sandbox: true } });
    const dbg = win.webContents.debugger;
    dbg.attach('1.3');
    let seen = 0;
    const ids = new Set();
    dbg.on('message', async (_e, method, params) => {
        if (method === 'Network.requestWillBeSent' && /youtubei\/v1\/upload\/createvideo/i.test((params.request && params.request.url) || '')) {
            seen += 1; ids.add(params.requestId); console.log('CREATE_SEEN');
        }
        if (method === 'Network.loadingFinished' && ids.has(params.requestId)) {
            try { const r = await dbg.sendCommand('Network.getResponseBody', { requestId: params.requestId }); console.log('CREATE_BODY ' + (r.body || '').slice(0, 500)); }
            catch (e) { console.log('CREATE_BODY_ERROR ' + e.message); }
        }
    });
    await win.loadURL(`https://studio.youtube.com/channel/${CHANNEL_ID}/videos`);
    await sleep(8000);
    await dbg.sendCommand('Network.enable');
    const clicked = await win.webContents.executeJavaScript(`(() => {
        function walk(root) {
            const items = Array.from(root.querySelectorAll('*') || []);
            for (const el of items) {
                const text = ((el.textContent || '') + ' ' + (el.getAttribute('aria-label') || '')).trim();
                if (el.tagName === 'BUTTON' && /Resume upload/i.test(text)) { el.click(); return true; }
            }
            for (const el of items) if (el.shadowRoot && walk(el.shadowRoot)) return true;
            return false;
        }
        return walk(document);
    })()`, true);
    console.log('RESUME_CLICKED ' + clicked);
    const deadline = Date.now() + 120000;
    while (Date.now() < deadline && !seen) await sleep(2000);
    console.log('CREATE_COUNT ' + seen);
    await sleep(5000);
    app.exit(0);
}).catch((e) => { console.error('PROBE_ERROR ' + (e && e.stack || e)); app.exit(2); });
