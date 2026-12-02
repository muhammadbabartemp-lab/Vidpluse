'use strict';
/* Read/click probe for a pending Studio upload draft. */
const { app, BrowserWindow } = require('electron');
const path = require('path');
const USER_DATA = path.join(process.env.APPDATA || '', 'vidpulse-ai-studio');
app.setPath('userData', USER_DATA);
const CHANNEL_ID = 'UCbtBmFxtcWGXM5zYM1EecKQ';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const DEEP_FIND = `(predicate) => {
  function walk(root) {
    const items = Array.from(root.querySelectorAll('*') || []);
    for (const el of items) { try { if (predicate(el)) return el; } catch (e) {} }
    for (const el of items) { if (el.shadowRoot) { const found = walk(el.shadowRoot); if (found) return found; } }
    return null;
  }
  return walk(document);
}`;
app.whenReady().then(async () => {
    const win = new BrowserWindow({ title: 'Studio draft probe', width: 1280, height: 900, show: true,
        webPreferences: { partition: 'persist:ytc-network-connect', nodeIntegration: false, contextIsolation: true, sandbox: true } });
    await win.loadURL(`https://studio.youtube.com/channel/${CHANNEL_ID}/videos`);
    await sleep(8000);
    const snap = async (label) => {
        const out = await win.webContents.executeJavaScript(`(() => {
            const findDeep = (${DEEP_FIND});
            const names = [];
            function walk(root) {
                const items = Array.from(root.querySelectorAll('*') || []);
                for (const el of items) {
                    const text = ((el.textContent || '') + ' ' + (el.getAttribute('aria-label') || '')).trim();
                    if (text && text.length < 100 && /upload|discard|remove|cancel|delete|resume/i.test(text) &&
                        (el.tagName === 'BUTTON' || el.tagName === 'YTCP-BUTTON')) names.push({ tag: el.tagName, text });
                }
                for (const el of items) if (el.shadowRoot) walk(el.shadowRoot);
            }
            walk(document);
            const seen = new Set();
            return { title: document.title, url: location.href,
                buttons: names.filter(n => { const k=n.tag+n.text; if(seen.has(k))return false; seen.add(k); return true; }).slice(0, 20) };
        })()`, true);
        console.log(label + ' ' + JSON.stringify(out));
    };
    await snap('BEFORE');
    const clicked = await win.webContents.executeJavaScript(`(() => {
        const findDeep = (${DEEP_FIND});
        const b = findDeep(el => el.tagName === 'BUTTON' && /Cancel upload/i.test((el.textContent||'')+' '+(el.getAttribute('aria-label')||'')));
        if (!b) return false; b.click(); return true;
    })()`, true);
    console.log('CANCEL_CLICKED ' + clicked);
    await sleep(3000);
    await snap('AFTER');
    app.exit(0);
}).catch((e) => { console.error('PROBE_ERROR ' + (e && e.stack || e)); app.exit(2); });
