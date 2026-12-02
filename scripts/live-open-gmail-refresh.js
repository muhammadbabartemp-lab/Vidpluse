'use strict';
/* Automatically refresh the saved Gmail session with the app's own Open Gmail
 * path. Inspection only: no clicks, no file input, no Studio UI mutation. */
const { app, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');

const ROOT = path.resolve(__dirname, '..');
const USER_DATA = path.join(process.env.APPDATA || '', 'vidpulse-ai-studio');
const OUT = path.join(ROOT, 'screenshots', 'after', 'refresh-gmail-session');
app.setPath('userData', USER_DATA);
fs.mkdirSync(OUT, { recursive: true });

const SETTLE_MS = 12000;
const PAGE_SETTLE_MS = 6000;
function sleep(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); }

function findGmailWindow() {
    return BrowserWindow.getAllWindows().find((win) => {
        try {
            const url = win.webContents.getURL() || '';
            const title = win.getTitle() || '';
            return /gmail\.com|mail\.google\.com|accounts\.google\.com/.test(url) || title === 'Add Gmail';
        } catch (e) { return false; }
    }) || null;
}

app.whenReady().then(async () => {
    console.log('REFRESH_SCRIPT_START');
    const keepAlive = new BrowserWindow({ width: 1, height: 1, show: false, webPreferences: { sandbox: true } });
    const engine = require(path.join(ROOT, 'src', 'engine', 'youtubeChannelManager.js'));
    let result;
    try {
        const pending = engine.openNetworkGmail();
        await sleep(SETTLE_MS);
        const win = findGmailWindow();
        if (!win) {
            console.log('GMAIL_WINDOW_NOT_FOUND');
        } else {
            try {
                const png = (await win.webContents.capturePage()).toPNG();
                fs.writeFileSync(path.join(OUT, '00-gmail-before-close.png'), png);
                console.log('GMAIL_SCREENSHOT_BYTES ' + png.length);
                console.log('GMAIL_URL ' + win.webContents.getURL());
            } catch (e) {
                console.log('GMAIL_SCREENSHOT_ERROR ' + e.message);
            }
            // Gmail proves the session; YouTube/Studio mint the account and
            // reauth cookies that the raw HTTP upload path needs.
            for (const [name, url] of [
                ['01-youtube', 'https://www.youtube.com/'],
                ['02-studio', 'https://studio.youtube.com/']
            ]) {
                try {
                    await win.webContents.loadURL(url);
                    await sleep(PAGE_SETTLE_MS);
                    const png = (await win.webContents.capturePage()).toPNG();
                    fs.writeFileSync(path.join(OUT, name + '.png'), png);
                    console.log('REFRESH_NAV ' + url + ' -> ' + win.webContents.getURL() +
                        ' screenshot=' + png.length);
                } catch (e) {
                    console.log('REFRESH_NAV_ERROR ' + url + ' ' + e.message);
                }
            }
            if (!win.isDestroyed()) win.close();
        }
        result = await pending;
    } catch (e) {
        console.log('REFRESH_FATAL ' + (e && e.stack || e));
        result = { ok: false, error: e && e.message || String(e) };
    }

    console.log('OPEN_GMAIL_RESULT ' + JSON.stringify({
        ok: result && result.ok,
        email: result && result.email,
        name: result && result.name,
        destinationId: result && result.destinationId,
        error: result && result.error,
        code: result && result.code
    }));
    if (!keepAlive.isDestroyed()) keepAlive.destroy();
    setTimeout(() => app.exit(result && result.ok ? 0 : 1), 1000);
}).catch((e) => {
    console.error('REFRESH_ERROR ' + (e && e.stack || e));
    setTimeout(() => app.exit(1), 1000);
});
