'use strict';
/* Local Electron-JS probe: run the downloaded BotGuard interpreter in a hidden,
 * non-navigating renderer. No clicks, no CDP, no upload, no network mutation.
 */
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const CHALLENGE_FILE = path.join(ROOT, 'screenshots', 'after', 'refresh-cookie-attestation-probe', 'botguard-challenge.json');
const INTERPRETER_FILE = path.join(ROOT, 'scripts', 'vendor', 'botguard-interpreter.js');

app.whenReady().then(async () => {
    const keepAlive = new BrowserWindow({ width: 1, height: 1, show: false, webPreferences: { sandbox: true } });
    const win = new BrowserWindow({
        width: 1,
        height: 1,
        show: false,
        webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true, offscreen: true }
    });
    try {
        const challenge = JSON.parse(fs.readFileSync(CHALLENGE_FILE, 'utf8'));
        const interpreter = fs.readFileSync(INTERPRETER_FILE, 'utf8');
        const result = await win.webContents.executeJavaScript(`(async () => {
            ${interpreter}
            const challenge = ${JSON.stringify(challenge.challenge)};
            const program = ${JSON.stringify(challenge.program)};
            let ready = null;
            const pair = window.trayride.a(program, (...args) => { ready = args; }, true,
                undefined, () => {}, [[], []], '1', false,
                [() => {}, () => {}, () => {}, () => {}], undefined);
            for (let i = 0; i < 100 && !ready; i += 1) await new Promise(r => setTimeout(r, 100));
            const invoke = pair && pair[0];
            const out = ready ? invoke({ challenge }) : null;
            const value = out && typeof out.then === 'function' ? await out : out;
            return {
                api: Object.keys(window.trayride || {}),
                ready: ready ? ready.map(v => ({ type: typeof v, len: v && typeof v.length === 'number' ? v.length : 0 })) : null,
                responseType: typeof value,
                responseLength: value && value.length || 0
            };
        })()`, true);
        console.log('ELECTRON_BOTGUARD ' + JSON.stringify(result));
        if (!win.isDestroyed()) win.destroy();
        if (!keepAlive.isDestroyed()) keepAlive.destroy();
        app.exit(result.responseLength ? 0 : 2);
    } catch (e) {
        console.error('PROBE_ERROR ' + (e && e.stack || e));
        if (!win.isDestroyed()) win.destroy();
        if (!keepAlive.isDestroyed()) keepAlive.destroy();
        app.exit(1);
    }
}).catch((e) => { console.error('APP_READY_ERROR ' + (e && e.stack || e)); app.exit(1); });
