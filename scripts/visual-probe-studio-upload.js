'use strict';
/* Screenshot-first probe for YouTube Studio upload state. Every action is
   captured before and after. No account data or secrets are logged. */
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const USER_DATA = path.join(process.env.APPDATA || '', 'vidpulse-ai-studio');
app.setPath('userData', USER_DATA);
const OUT = path.join(__dirname, '..', 'screenshots', 'after', 'incident-studio-upload');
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
    fs.mkdirSync(OUT, { recursive: true });
    const win = new BrowserWindow({ title: 'Studio visual probe', width: 1440, height: 1000, show: true,
        webPreferences: { partition: 'persist:ytc-network-connect', nodeIntegration: false, contextIsolation: true, sandbox: true } });
    const capture = async (name) => {
        await sleep(600);
        const png = await win.webContents.capturePage();
        const file = path.join(OUT, name + '.png');
        fs.writeFileSync(file, png.toPNG());
        console.log('SHOT ' + name + ' ' + file);
    };
    const state = async (label) => {
        const value = await win.webContents.executeJavaScript(`(() => {
            const out = [];
            function walk(root) {
                const nodes = Array.from(root.querySelectorAll('*') || []);
                for (const el of nodes) {
                    const text = ((el.textContent || '') + ' ' + (el.getAttribute('aria-label') || '')).trim();
                    if (text && text.length < 100 && /upload|discard|remove|cancel|delete|resume|next|done|private/i.test(text) &&
                        (el.tagName === 'BUTTON' || el.tagName === 'YTCP-BUTTON' || el.getAttribute('role') === 'button')) {
                        out.push({ tag: el.tagName, role: el.getAttribute('role') || '', text });
                    }
                }
                for (const el of nodes) if (el.shadowRoot) walk(el.shadowRoot);
            }
            walk(document);
            const seen = new Set();
            return { title: document.title, url: location.href,
                body: (document.body.innerText || '').slice(0, 1200),
                actions: out.filter(n => { const k = n.tag + n.role + n.text; if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, 24) };
        })()`, true);
        console.log('STATE_' + label + ' ' + JSON.stringify(value));
    };
    const listMatching = async (pattern) => win.webContents.executeJavaScript(`(() => {
        const re = new RegExp(${JSON.stringify(pattern)}, 'i');
        const found = [];
        function walk(root) {
            const nodes = Array.from(root.querySelectorAll('*') || []);
            for (const el of nodes) {
                const text = ((el.textContent || '') + ' ' + (el.getAttribute('aria-label') || '')).trim();
                if ((el.tagName === 'BUTTON' || el.tagName === 'YTCP-BUTTON') && re.test(text)) {
                    const r = el.getBoundingClientRect();
                    found.push({ tag: el.tagName, text, cls: String(el.className || '').slice(0, 80),
                        rect: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) } });
                }
            }
            for (const el of nodes) if (el.shadowRoot) walk(el.shadowRoot);
        }
        walk(document);
        return found;
    })()`, true);
    const clickMatching = async (pattern, index = 0) => win.webContents.executeJavaScript(`(() => {
        const re = new RegExp(${JSON.stringify(pattern)}, 'i');
        const found = [];
        function walk(root) {
            const nodes = Array.from(root.querySelectorAll('*') || []);
            for (const el of nodes) {
                const text = ((el.textContent || '') + ' ' + (el.getAttribute('aria-label') || '')).trim();
                if ((el.tagName === 'BUTTON' || el.tagName === 'YTCP-BUTTON') && re.test(text)) found.push(el);
            }
            for (const el of nodes) if (el.shadowRoot) walk(el.shadowRoot);
        }
        walk(document);
        const button = found[${index} < 0 ? found.length + ${index} : ${index}];
        if (!button) return false;
        button.click(); return true;
    })()`, true);

    await win.loadURL(`https://studio.youtube.com/channel/${CHANNEL_ID}/videos`);
    await sleep(9000);
    await capture('01-page-loaded');
    await state('page_loaded');

    const resume = await clickMatching('Resume upload');
    console.log('ACTION_resume_clicked ' + resume);
    await capture('02-after-resume-click');
    await sleep(6000);
    await capture('03-after-resume-wait');
    await state('after_resume');

    const cancel = await clickMatching('Cancel upload');
    console.log('ACTION_cancel_clicked ' + cancel);
    await capture('04-after-cancel-click');
    await sleep(3000);
    const cancelCandidates = await listMatching('Cancel upload');
    console.log('CANCEL_CANDIDATES ' + JSON.stringify(cancelCandidates));
    const confirm = await clickMatching('Cancel upload', -1);
    console.log('ACTION_modal_confirm_clicked ' + confirm);
    await capture('05-after-cancel-confirm');
    await sleep(3500);
    await capture('06-after-cancel-settled');
    await state('after_cancel');

    const upload = await clickMatching('Upload videos');
    console.log('ACTION_upload_videos_clicked ' + upload);
    await capture('07-after-upload-videos-click');
    await sleep(2500);
    await state('after_upload_click');
    app.exit(0);
}).catch((e) => { console.error('VISUAL_PROBE_ERROR ' + (e && e.stack || e)); app.exit(2); });
