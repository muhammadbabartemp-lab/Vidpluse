'use strict';
/* Local DOM/JS probe: can the downloaded BotGuard interpreter mint a response? */
const fs = require('fs');
const path = require('path');
const { JSDOM, VirtualConsole } = require('jsdom');

const ROOT = path.resolve(__dirname, '..');
const challenge = JSON.parse(fs.readFileSync(path.join(ROOT, 'screenshots', 'after', 'refresh-cookie-attestation-probe', 'botguard-challenge.json'), 'utf8'));
const interpreter = fs.readFileSync(path.join(ROOT, 'scripts', 'vendor', 'botguard-interpreter.js'), 'utf8');

const virtualConsole = new VirtualConsole();
virtualConsole.forwardTo(console);
const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>', {
    url: 'https://studio.youtube.com/',
    runScripts: 'dangerously',
    pretendToBeVisual: true,
    virtualConsole
});
const win = dom.window;
Object.defineProperty(win.navigator, 'userAgent', {
    configurable: true,
    value: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
});
win.eval(interpreter);
console.log('API ' + JSON.stringify({ trayride: Object.keys(win.trayride || {}), m: win.trayride && win.trayride.m }));

let settled = false;
const timeout = setTimeout(() => { console.log('VM_TIMEOUT'); process.exit(2); }, 30000);
try {
    const result = win.trayride.a(
        challenge.program,
        (...args) => {
            settled = true;
            clearTimeout(timeout);
            console.log('CALLBACK ' + JSON.stringify(args.map((v) => ({ type: typeof v, len: v && typeof v.length === 'number' ? v.length : 0, keys: v && typeof v === 'object' ? Object.keys(v).slice(0, 10) : [] }))));
            if (typeof args[0] === 'function') {
                args[0]((value) => {
                    console.log('SNAPSHOT ' + JSON.stringify({ type: typeof value, len: value && value.length }));
                }, { challenge: challenge.challenge });
            }
        },
        true,
        undefined,
        () => {},
        [[], []],
        '1',
        false,
        [() => {}, () => {}, () => {}, () => {}],
        undefined
    );
    console.log('CALL_RESULT ' + JSON.stringify({
        type: typeof result,
        isArray: Array.isArray(result),
        len: result && result.length,
        items: result && result.map ? result.map((v) => ({ type: typeof v, then: !!(v && v.then), keys: v && typeof v === 'object' ? Object.keys(v).slice(0, 10) : [] })) : []
    }));
    if (result && typeof result[1] === 'function') {
        result[1]((ready) => {
            console.log('READY_CB ' + JSON.stringify({ type: typeof ready, keys: ready && typeof ready === 'object' ? Object.keys(ready).slice(0, 10) : [] }));
            if (typeof result[0] === 'function') {
                let out;
                try { out = result[0]({ challenge: challenge.challenge }); }
                catch (e) { console.error('INVOKE_ERROR ' + e.message); process.exit(1); }
                console.log('INVOKE ' + JSON.stringify({ type: typeof out, then: !!(out && out.then), len: out && typeof out.length === 'number' ? out.length : 0 }));
                Promise.resolve(out).then((value) => {
                    console.log('BOTGUARD_RESPONSE ' + JSON.stringify({ type: typeof value, len: value && value.length }));
                    clearTimeout(timeout);
                    process.exit(value ? 0 : 3);
                });
            }
        });
    }
    if (!settled) setTimeout(() => { console.log('NO_CALLBACK'); process.exit(3); }, 10000);
} catch (e) {
    clearTimeout(timeout);
    console.error('VM_ERROR ' + (e && e.stack || e));
    process.exit(1);
}
