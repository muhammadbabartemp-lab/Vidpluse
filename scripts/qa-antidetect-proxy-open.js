'use strict';
/**
 * Real-Electron / real-Chrome harness for the Create profile → Open profile path.
 * Credentials are supplied only through environment variables; this file and
 * harness output never contain their values.
 */
const { app } = require('electron');
const http = require('http');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const PROFILE_NAME = process.env.VP_PROFILE_NAME || 'QA SOCKS5 Live Open';
const PROXY_TYPE = process.env.VP_PROXY_TYPE || 'socks5';
const PROXY_HOST = process.env.VP_PROXY_HOST || '';
const PROXY_PORT = process.env.VP_PROXY_PORT || '';
const PROXY_USER = process.env.VP_PROXY_USER || '';
const PROXY_PASS = process.env.VP_PROXY_PASS || '';
const APP_ROOT = process.env.VP_ROOT || path.join(os.homedir(), '.vidpulse-studio', 'anti-detect-browser');

process.env.VIDPULSE_ANTIDETECT_DIR = APP_ROOT;
const engine = require(path.join(ROOT, 'src', 'engine', 'antidetectEngine.js'));
const chromeLauncher = require(path.join(ROOT, 'src', 'engine', 'chromeLauncher.js'));

let pass = 0, fail = 0;
function check(name, ok, detail) {
    if (ok) { pass++; console.log('PASS ' + name + (detail ? ' ' + detail : '')); }
    else { fail++; console.log('FAIL ' + name + (detail ? ': ' + detail : '')); }
}
function httpJson(url, timeoutMs = 1200) {
    return new Promise((resolve, reject) => {
        const req = http.get(url, (res) => {
            let body = '';
            res.setEncoding('utf8');
            res.on('data', (chunk) => { body += chunk; });
            res.on('end', () => {
                try { resolve(JSON.parse(body)); }
                catch (err) { reject(new Error('invalid JSON')); }
            });
        });
        req.setTimeout(timeoutMs, () => req.destroy(new Error('timeout')));
        req.on('error', reject);
    });
}
function sleep(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); }

function findChromeDebugPort(userDataDir) {
    let output = '';
    try {
        output = execFileSync('powershell', [
            '-NoProfile', '-Command',
            "Get-CimInstance Win32_Process -Filter \"Name='chrome.exe'\" | ForEach-Object { $_.CommandLine }"
        ], { encoding: 'utf8', timeout: 10000 });
    } catch (err) { return null; }
    const lines = output.split(/\r?\n/).filter(Boolean);
    for (const line of lines) {
        if (line.indexOf(userDataDir) < 0) continue;
        const match = /--remote-debugging-port=(\d+)/.exec(line);
        if (match) return Number(match[1]);
    }
    return null;
}

async function waitForPage(port, wanted) {
    const deadline = Date.now() + 45000;
    let last = null;
    while (Date.now() < deadline) {
        try {
            const targets = await httpJson(`http://127.0.0.1:${port}/json/list`);
            const page = (targets || []).find((t) => t && t.type === 'page' &&
                String(t.url || '').indexOf(wanted) >= 0);
            if (page) return page;
            last = (targets || []).map((t) => String(t.url || '')).join(',');
        } catch (err) { last = err && err.message ? err.message : 'no CDP'; }
        await sleep(500);
    }
    throw new Error('page-not-found: ' + String(last || '').slice(0, 200));
}

async function inspectPage(page) {
    if (!page || !page.webSocketDebuggerUrl) return null;
    const cdp = await chromeLauncher.connectCdp(page.webSocketDebuggerUrl);
    let info = null;
    const deadline = Date.now() + 45000;
    try {
        while (Date.now() < deadline) {
            const evaluated = await cdp.call('Runtime.evaluate', {
                expression: 'JSON.stringify({title:document.title,text:(document.body&&document.body.innerText||"").slice(0,3000),url:location.href})',
                returnByValue: true
            });
            const raw = evaluated && evaluated.result && evaluated.result.result &&
                evaluated.result.result.value;
            try { info = raw ? JSON.parse(raw) : null; } catch (err) { info = null; }
            if (info && info.url && info.url.indexOf('browserleaks.com') >= 0 && info.text) return info;
            await sleep(500);
        }
        return info;
    } finally {
        cdp.close();
    }
}

app.whenReady().then(async () => {
    let created = null;
    let opened = null;
    try {
        check('proxy-env-complete', !!(PROXY_HOST && PROXY_PORT && PROXY_USER && PROXY_PASS),
            PROXY_TYPE + ' host/configured=' + !!PROXY_HOST + ' credentials/configured=' + !!(PROXY_USER && PROXY_PASS));

        const state = engine.state();
        check('engine-state', !!state && !!state.root, state && state.root ? 'root ready' : 'no root');
        engine.init();

        created = engine.createProfile({
            name: PROFILE_NAME,
            note: 'QA live SOCKS5 open test; credentials encrypted at rest.',
            template: 'windows11',
            locale: 'en-US',
            timezone: 'UTC',
            proxy: {
                enabled: true,
                type: PROXY_TYPE,
                host: PROXY_HOST,
                port: Number(PROXY_PORT),
                username: PROXY_USER,
                password: PROXY_PASS
            }
        });
        check('profile-created', !!created && created.ok !== false,
            created && created.ok === false ? created.code + ':' + created.message : 'id=' + (created && created.profile && created.profile.id));

        const profileId = created && created.profile && created.profile.id;
        if (!profileId) throw new Error('profile-create-failed');

        const browserData = path.join(state.root, 'profiles', profileId, 'browser-data');
        opened = await engine.openProfile({ id: profileId });
        check('profile-opened', !!opened && opened.ok !== false,
            opened && opened.ok === false ? opened.code + ':' + opened.message : 'pid=' + (opened && opened.pid));
        if (!opened || opened.ok === false) throw new Error('profile-open-failed');

        const port = findChromeDebugPort(browserData);
        check('chrome-debug-port-found', !!port, port ? 'port=' + port : 'not found');
        if (!port) throw new Error('debug-port-not-found');

        const page = await waitForPage(port, 'browserleaks.com');
        const info = await inspectPage(page);
        const text = String((info && info.text) || '');
        const errorPage = /This site can't be reached|ERR_PROXY|ERR_CONNECTION|ERR_NAME_NOT_RESOLVED|ERR_TUNNEL_CONNECTION_FAILED/i.test(text);
        const loaded = !!info && !errorPage && /browserleaks|IP address|Your IP|Client/i.test(text);
        check('browserleaks-page-loaded', loaded,
            'title=' + String((info && info.title) || '').slice(0, 80) + ' errorPage=' + errorPage);
    } catch (err) {
        fail++;
        console.log('FAIL harness-exception ' + (err && err.message ? err.message : String(err)));
    } finally {
        const profileId = created && created.profile && created.profile.id;
        if (profileId && opened && opened.ok !== false) {
            try { await engine.openProfile({ id: profileId, action: 'close' }); }
            catch (err) { /* best effort */ }
        }
        console.log('---');
        console.log('PASS ' + pass + ' / FAIL ' + fail);
        setTimeout(() => app.exit(fail ? 1 : 0), 150);
    }
}).catch((err) => {
    console.log('FAIL ready-exception ' + (err && err.message ? err.message : String(err)));
    setTimeout(() => app.exit(1), 150);
});
