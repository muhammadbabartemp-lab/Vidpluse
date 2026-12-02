'use strict';
/* Read-only BotGuard JS runtime probe on the real Studio origin.
 * No clicks, no file input, no createvideo, no UI automation.
 */
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const USER_DATA = path.join(process.env.APPDATA || '', 'vidpulse-ai-studio');
const CHANNEL_ID = process.env.REA_CHANNEL_ID || 'UCbtBmFxtcWGXM5zYM1EecKQ';
const CHALLENGE_FILE = path.join(ROOT, 'screenshots', 'after', 'refresh-cookie-attestation-probe', 'botguard-challenge.json');
const INTERPRETER_FILE = path.join(ROOT, 'scripts', 'vendor', 'botguard-interpreter.js');
app.setPath('userData', USER_DATA);

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

app.whenReady().then(async () => {
    const keepAlive = new BrowserWindow({ width: 1, height: 1, show: false, webPreferences: { sandbox: true } });
    const win = new BrowserWindow({
        width: 1,
        height: 1,
        show: false,
        webPreferences: {
            partition: 'persist:ytc-network-connect',
            nodeIntegration: false,
            contextIsolation: true,
            sandbox: true
        }
    });
    win.webContents.on('console-message', (_e, level, message) => {
        console.log('RENDERER_CONSOLE ' + level + ' ' + String(message).slice(0, 300));
    });
    try {
        console.log('STEP load-studio');
        await win.webContents.loadURL(`https://studio.youtube.com/channel/${CHANNEL_ID}/videos`);
        await sleep(7000);
        console.log('STEP studio-ready ' + win.webContents.getURL());

        const challenge = JSON.parse(fs.readFileSync(CHALLENGE_FILE, 'utf8'));
        const interpreter = fs.readFileSync(INTERPRETER_FILE, 'utf8');

        console.log('STEP pre-api');
        const before = await win.webContents.executeJavaScript(`({
            hasTrayride: typeof window.trayride === 'object' && !!window.trayride,
            keys: window.trayride ? Object.keys(window.trayride) : [],
            userAgent: navigator.userAgent
        })`, true);
        console.log('PRE_API ' + JSON.stringify(before));
        const eatShape = await win.webContents.executeJavaScript(`(() => {
            const t = window.trayride || {};
            const cfg = (window.ytcfg && ytcfg.data_) ? ytcfg.data_ : null;
            const ctx = (window.ytcfg && typeof ytcfg.get === 'function') ? ytcfg.get('INNERTUBE_CONTEXT') : null;
            const req = ctx && ctx.request ? ctx.request : {};
            return {
                trayrideF: typeof t.f,
                trayrideFValue: typeof t.f === 'string' ? t.f.length : 0,
                trayrideM: typeof t.m,
                cfgEats: cfg && cfg.EATS ? String(cfg.EATS).length : 0,
                requestKeys: Object.keys(req),
                requestEats: req.eats ? String(req.eats).length : 0
            };
        })()`, true);
        console.log('EAT_SHAPE ' + JSON.stringify(eatShape));

        console.log('STEP inject');
        const injected = await win.webContents.executeJavaScript(`(() => {
            if (window.trayride && typeof window.trayride.a === 'function') return 'existing';
            ${interpreter}
            return window.trayride && typeof window.trayride.a === 'function' ? 'injected' : 'missing';
        })()`, true);
        console.log('INJECT ' + injected);

        console.log('STEP call-a');
        const result = await win.webContents.executeJavaScript(`(async () => {
            const challenge = ${JSON.stringify(challenge.challenge)};
            const program = ${JSON.stringify(challenge.program)};
            let callbackArgs = null;
            const pair = window.trayride.a(program, (...args) => { callbackArgs = args; },
                true, undefined, () => {}, [[], []], '1', false,
                [() => {}, () => {}, () => {}, () => {}], undefined);
            const shape = (v) => ({ type: typeof v, len: v && typeof v.length === 'number' ? v.length : 0 });
            for (let i = 0; i < 60 && !callbackArgs; i += 1) await new Promise(r => setTimeout(r, 100));
            let response = null;
            let invokeError = '';
            if (callbackArgs && typeof callbackArgs[0] === 'function') {
                try {
                    response = await new Promise((resolve, reject) => {
                        const timer = setTimeout(() => reject(new Error('botguard-timeout')), 15000);
                        try {
                            callbackArgs[0]((value) => { clearTimeout(timer); resolve(value); }, { atr_challenge: challenge });
                        } catch (e) { clearTimeout(timer); reject(e); }
                    });
                } catch (e) { invokeError = String(e); }
            }
            return {
                pair: Array.isArray(pair) ? pair.map(shape) : shape(pair),
                callbackArgs: callbackArgs ? callbackArgs.map(shape) : null,
                responseShape: shape(response),
                invokeError
            };
        })()`, true);
        console.log('CALL_A ' + JSON.stringify(result));
        if (!win.isDestroyed()) win.destroy();
        if (!keepAlive.isDestroyed()) keepAlive.destroy();
        app.exit(0);
    } catch (e) {
        console.error('PROBE_ERROR ' + (e && e.stack || e));
        if (!win.isDestroyed()) win.destroy();
        if (!keepAlive.isDestroyed()) keepAlive.destroy();
        app.exit(1);
    }
}).catch((e) => { console.error('APP_READY_ERROR ' + (e && e.stack || e)); app.exit(1); });
