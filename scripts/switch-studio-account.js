'use strict';
/* Repair Studio channel context by using YouTube's own Switch account dialog.
 * This script only navigates/clicks account switching. It never uploads.
 */
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const USER_DATA = path.join(process.env.APPDATA || '', 'vidpulse-ai-studio');
const CHANNEL_ID = process.env.REA_CHANNEL_ID || 'UCQBxsV__MXDKE_eomp0dbtQ';
const TARGET_TEXT = process.env.REA_TARGET_TEXT || 'Emma Wright';
const AUTHUSER = process.env.REA_AUTHUSER === undefined ? '0' : process.env.REA_AUTHUSER;
const OUT = path.join(ROOT, 'screenshots', 'after', 'studio-switch-probe');
const URL = AUTHUSER && AUTHUSER !== 'none'
    ? `https://studio.youtube.com/channel/${encodeURIComponent(CHANNEL_ID)}/videos?authuser=${encodeURIComponent(AUTHUSER)}`
    : `https://studio.youtube.com/channel/${encodeURIComponent(CHANNEL_ID)}/videos`;
fs.mkdirSync(OUT, { recursive: true });
app.setPath('userData', USER_DATA);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function js(win, expression) {
    return win.webContents.executeJavaScript(expression, true);
}

async function dumpCandidates(win) {
    return js(win, `(() => {
        const nodes = Array.from(document.querySelectorAll('button,[role="button"],a,yt-formatted-string,span,div'));
        const seen = new Set();
        const out = [];
        for (const n of nodes) {
            const text = (n.innerText || n.textContent || '').trim().replace(/\\s+/g, ' ').slice(0, 160);
            if (!text || seen.has(text)) continue;
            seen.add(text);
            if (/switch account| Emma |wright|babar|moneymatrix|gmail|channel|account/i.test(text)) {
                out.push({ tag: n.tagName, text });
            }
            if (out.length >= 60) break;
        }
        return out;
    })()`);
}

app.whenReady().then(async () => {
    let win = null;
    try {
        win = new BrowserWindow({
            title: 'Studio account switch',
            width: 1280,
            height: 900,
            show: true,
            webPreferences: {
                partition: 'persist:ytc-network-connect',
                nodeIntegration: false,
                contextIsolation: true,
                sandbox: true
            }
        });
        await win.webContents.loadURL(URL);
        await sleep(9000);
        let body = await js(win, `document.body.innerText || ''`);
        console.log('BEFORE ' + JSON.stringify({
            url: win.webContents.getURL(),
            title: await win.getTitle(),
            oops: /don't have permission|Oops/i.test(body)
        }));
        fs.writeFileSync(path.join(OUT, '01-before.png'), (await win.webContents.capturePage()).toPNG());

        const beforeIds = new Set(BrowserWindow.getAllWindows().map((w) => w.id));
        const clicked = await js(win, `(() => {
            const nodes = Array.from(document.querySelectorAll('button,[role="button"],a,div,span'));
            const target = nodes.find((n) => /^switch account$/i.test((n.innerText || n.textContent || '').trim()));
            if (!target) return false;
            target.click();
            return true;
        })()`);
        console.log('SWITCH_CLICKED ' + clicked);
        await sleep(4000);
        const windows = BrowserWindow.getAllWindows();
        const popup = windows.find((w) => !beforeIds.has(w.id)) || win;
        console.log('WINDOWS ' + JSON.stringify(windows.map((w) => ({ id: w.id, title: w.getTitle(), url: w.webContents.getURL().slice(0, 160) }))));
        body = await js(popup, `document.body.innerText || ''`);
        fs.writeFileSync(path.join(OUT, '02-after-switch-click.png'), (await popup.webContents.capturePage()).toPNG());
        console.log('AFTER ' + JSON.stringify({
            windowId: popup.id,
            url: popup.webContents.getURL(),
            title: await popup.getTitle(),
            oops: /don't have permission|Oops/i.test(body),
            hasTarget: body.includes(TARGET_TEXT)
        }));

        const candidates = await dumpCandidates(popup);
        console.log('CANDIDATES ' + JSON.stringify(candidates, null, 2));

        const selected = await js(popup, `(() => {
            const target = ${JSON.stringify(TARGET_TEXT)};
            const nodes = Array.from(document.querySelectorAll('yt-formatted-string,a,button,[role="button"]'));
            const hit = nodes.find((n) => (n.innerText || n.textContent || '').trim() === target);
            if (!hit) return false;
            const chain = [];
            let clickable = hit;
            for (let i = 0; i < 6 && clickable; i += 1) {
                chain.push(clickable.tagName);
                if (clickable.tagName === 'A' || clickable.tagName === 'BUTTON' || clickable.tagName === 'YTD-ACCOUNT-ITEM-RENDERER') break;
                clickable = clickable.parentElement;
            }
            if (!clickable || clickable.tagName === 'YTD-APP') clickable = hit;
            clickable.click();
            return { tag: clickable.tagName, chain, text: (clickable.innerText || clickable.textContent || '').trim().slice(0, 120) };
        })()`);
        console.log('TARGET_CLICKED ' + JSON.stringify(selected));
        await sleep(9000);
        const afterSelect = BrowserWindow.getAllWindows();
        console.log('WINDOWS_AFTER_SELECT ' + JSON.stringify(afterSelect.map((w) => ({ id: w.id, title: w.getTitle(), url: w.webContents.getURL().slice(0, 180) }))));
        const studioWin = afterSelect.find((w) => /studio\.youtube\.com/.test(w.webContents.getURL())) || popup;
        body = await js(studioWin, `document.body.innerText || ''`);
        const finalUrl = studioWin.webContents.getURL();
        fs.writeFileSync(path.join(OUT, '03-after-target.png'), (await studioWin.webContents.capturePage()).toPNG());
        console.log('FINAL ' + JSON.stringify({
            windowId: studioWin.id,
            url: finalUrl,
            title: await studioWin.getTitle(),
            oops: /don't have permission|Oops/i.test(body),
            hasTarget: body.includes(TARGET_TEXT)
        }));
        if (!win.isDestroyed()) win.close();
        app.exit(0);
    } catch (e) {
        console.error('SWITCH_ERROR ' + (e && e.stack || e));
        try { if (win && !win.isDestroyed()) win.destroy(); } catch (ignore) {}
        app.exit(1);
    }
}).catch((e) => { console.error('APP_READY_ERROR ' + (e && e.stack || e)); app.exit(1); });
