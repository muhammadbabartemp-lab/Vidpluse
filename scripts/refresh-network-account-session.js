'use strict';
/* Targeted network-session refresh for one saved Gmail.
 * Opens gmail.com in the shared network partition, waits for the signed-in
 * state, then saves the full YouTube-domain cookie set under that Gmail's
 * networkSessionKey. No clicks, no debugger, no upload mutation.
 */
const { app, BrowserWindow, safeStorage, session } = require('electron');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..');
const USER_DATA = path.join(process.env.APPDATA || '', 'vidpulse-ai-studio');
const EMAIL = (process.env.REA_EMAIL || '').toLowerCase();
const SETTLE_MS = Number(process.env.REA_SETTLE_MS || 12000);
const PROOF_ONLY = process.env.REA_PROOF_ONLY === '1';
const OUT = process.env.REA_OUT
    ? path.resolve(ROOT, process.env.REA_OUT)
    : path.join(ROOT, 'screenshots', 'after', 'gmail-proof');
app.setPath('userData', USER_DATA);

function sessionKey(email) {
    return crypto.createHash('sha256').update(email).digest('hex').slice(0, 20);
}
function networkKey(email) {
    return `network:${sessionKey(email)}`;
}
function isYouTubeDomain(domain) {
    const host = String(domain || '').toLowerCase().replace(/^\./, '');
    return host === 'youtube.com' || host.endsWith('.youtube.com');
}
function normalizeCookie(cookie) {
    if (!cookie || !cookie.name || !isYouTubeDomain(cookie.domain)) return null;
    return {
        name: String(cookie.name).slice(0, 200),
        value: String(cookie.value === undefined || cookie.value === null ? '' : cookie.value).slice(0, 2000),
        domain: String(cookie.domain).slice(0, 200),
        path: String(cookie.path || '/').slice(0, 300)
    };
}
function loadSessions() {
    const file = path.join(USER_DATA, 'ytc-sessions.enc');
    try {
        const raw = fs.readFileSync(file);
        return raw.length ? JSON.parse(safeStorage.decryptString(raw)) : {};
    } catch (e) { return {}; }
}
function saveSessions(value) {
    const file = path.join(USER_DATA, 'ytc-sessions.enc');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, safeStorage.encryptString(JSON.stringify(value || {})));
}

if (!EMAIL.includes('@')) {
    console.error('SET REA_EMAIL FIRST');
    app.exit(1);
}

app.whenReady().then(async () => {
    let win = null;
    try {
        win = new BrowserWindow({
            title: 'Refresh Gmail session',
            width: 1100,
            height: 760,
            show: true,
            webPreferences: {
                partition: 'persist:ytc-network-connect',
                nodeIntegration: false,
                contextIsolation: true,
                sandbox: true
            }
        });
        await win.loadURL('https://gmail.com/');
        await new Promise((r) => setTimeout(r, SETTLE_MS));
        const url = win.webContents.getURL();
        const runtime = await win.webContents.executeJavaScript(`(() => {
            try {
                const hints = Array.from(document.querySelectorAll('[aria-label],[title]'))
                    .map((el) => el.getAttribute('aria-label') || el.getAttribute('title') || '')
                    .filter((text) => text.includes('@'))
                    .slice(0, 10);
                return {
                    url: location.href,
                    title: document.title,
                    accountHints: hints,
                    bodyStart: (document.body.innerText || '').replace(/\\s+/g, ' ').trim().slice(0, 300)
                };
            } catch (e) { return { error: String(e) }; }
        })()`, true);
        const png = (await win.webContents.capturePage()).toPNG();
        fs.mkdirSync(OUT, { recursive: true });
        fs.writeFileSync(path.join(OUT, '01-gmail.png'), png);
        fs.writeFileSync(path.join(OUT, 'evidence.json'), JSON.stringify({
            checkedAt: new Date().toISOString(),
            expectedEmail: EMAIL,
            proofOnly: PROOF_ONLY,
            screenshot: '01-gmail.png',
            screenshotBytes: png.length,
            runtime
        }, null, 2));
        console.log('GMAIL_RUNTIME ' + JSON.stringify(runtime));
        console.log('GMAIL_SCREENSHOT_BYTES ' + png.length);
        if (PROOF_ONLY) {
            console.log('GMAIL_PROOF_RESULT ' + JSON.stringify({ ok: true, email: EMAIL, out: OUT, cookiesSaved: false }));
            if (!win.isDestroyed()) win.close();
            app.exit(0);
            return;
        }
        if (!win.isDestroyed()) win.close();
        const all = await session.fromPartition('persist:ytc-network-connect').cookies.get({});
        const cookies = [];
        const seen = new Set();
        all.forEach((c) => {
            const n = normalizeCookie(c);
            if (n && !seen.has(n.name)) { seen.add(n.name); cookies.push(n); }
        });
        const ok = cookies.some((c) => c.name === 'SID') &&
            cookies.some((c) => c.name === 'SAPISID' || c.name === '__Secure-3PAPISID');
        if (!ok) {
            console.log('REFRESH_RESULT ' + JSON.stringify({ ok: false, email: EMAIL, code: 'session-incomplete', url }));
            app.exit(1);
            return;
        }
        const sessions = loadSessions();
        sessions[networkKey(EMAIL)] = {
            ...(sessions[networkKey(EMAIL)] || {}),
            cookies,
            connectedAt: new Date().toISOString()
        };
        saveSessions(sessions);
        console.log('REFRESH_RESULT ' + JSON.stringify({
            ok: true,
            email: EMAIL,
            url,
            cookieCount: cookies.length,
            hasSID: true,
            hasSAPISID: true
        }));
        app.exit(0);
    } catch (e) {
        console.error('REFRESH_ERROR ' + (e && e.stack || e));
        try { if (win && !win.isDestroyed()) win.destroy(); } catch (ignore) {}
        app.exit(1);
    }
}).catch((e) => { console.error('APP_READY_ERROR ' + (e && e.stack || e)); app.exit(1); });
