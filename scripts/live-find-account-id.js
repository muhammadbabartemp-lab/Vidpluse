'use strict';
/* Read-only: discover the signed-in account id for delegated context. */
const { app, safeStorage } = require('electron');
const https = require('https');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const USER_DATA = path.join(process.env.APPDATA || '', 'vidpulse-ai-studio');
app.setPath('userData', USER_DATA);

function req(url, method, headers, body) {
    return new Promise((resolve) => {
        const r = https.request(url, { method, headers, timeout: 30000 }, (res) => {
            const parts = [];
            res.on('data', (c) => parts.push(c));
            res.on('end', () => resolve({ status: res.statusCode || 0, raw: Buffer.concat(parts) }));
        });
        r.on('timeout', () => r.destroy());
        r.on('error', () => resolve({ status: 0, raw: Buffer.alloc(0) }));
        if (body) r.write(body);
        r.end();
    });
}
function cookieHeader(cookies) {
    const seen = new Set();
    return cookies.filter((c) => c && c.name && !seen.has(c.name) && seen.add(c.name))
        .map((c) => `${c.name}=${c.value}`).join('; ');
}
function sap(cookies) {
    const c = cookies.find((x) => x.name === 'SAPISID') || cookies.find((x) => x.name === '__Secure-3PAPISID');
    const ts = String(Math.floor(Date.now() / 1000));
    const h = crypto.createHash('sha1').update(`${ts} ${c.value} https://www.youtube.com`).digest('hex');
    return `SAPISIDHASH ${ts}_${h}`;
}
function findKeys(obj, keys, out = [], depth = 0) {
    if (!obj || typeof obj !== 'object' || depth > 12) return out;
    if (Array.isArray(obj)) { obj.forEach((v) => findKeys(v, keys, out, depth + 1)); return out; }
    Object.keys(obj).forEach((k) => {
        if (keys.some((x) => k.toLowerCase().includes(x))) out.push([k, String(obj[k]).slice(0, 120)]);
        findKeys(obj[k], keys, out, depth + 1);
    });
    return out;
}

app.whenReady().then(async () => {
    const engine = require(path.join(ROOT, 'src', 'engine', 'youtubeChannelManager.js'));
    const sessions = JSON.parse(safeStorage.decryptString(fs.readFileSync(path.join(USER_DATA, 'ytc-sessions.enc'))));
    const key = Object.keys(sessions).find((k) => k.startsWith('network:'));
    const cookies = sessions[key].cookies;
    const header = cookieHeader(cookies);
    const home = await req('https://www.youtube.com/', 'GET', { 'user-agent': 'Mozilla/5.0', cookie: header, accept: 'text/html' });
    const cfg = engine.parseYtcfg(home.raw.toString('utf8'));
    const body = JSON.stringify({ context: cfg.INNERTUBE_CONTEXT });
    const url = `https://www.youtube.com/youtubei/v1/account/account_menu?prettyPrint=false&key=${encodeURIComponent(cfg.INNERTUBE_API_KEY)}`;
    const menu = await req(url, 'POST', {
        'user-agent': 'Mozilla/5.0', cookie: header, 'content-type': 'application/json',
        origin: 'https://www.youtube.com', referer: 'https://www.youtube.com/',
        'x-youtube-client-name': '1', 'x-youtube-client-version': cfg.INNERTUBE_CLIENT_VERSION || '',
        'x-goog-visitor-id': cfg.VISITOR_DATA || '', 'x-goog-authuser': String(cfg.SESSION_INDEX || 0),
        authorization: sap(cookies)
    }, body);
    let json = null;
    try { json = JSON.parse(menu.raw.toString('utf8')); } catch (e) { /* ignore */ }
    console.log('MENU_STATUS ' + menu.status);
    const accountHeader = engine.findFirst(json, 'activeAccountHeaderRenderer') || {};
    const nodeText = (v) => {
        if (!v || typeof v !== 'object') return String(v || '');
        if (typeof v.simpleText === 'string') return v.simpleText;
        if (Array.isArray(v.runs)) return v.runs.map((x) => x.text || '').join('');
        return JSON.stringify(v).slice(0, 200);
    };
    console.log('EMAIL ' + nodeText(accountHeader.email));
    console.log('NAME ' + nodeText(accountHeader.accountName));
    console.log('HEADER_KEYS ' + JSON.stringify(Object.keys(accountHeader)));
    findKeys(json, ['accountid', 'onbehalfofuser', 'externalid', 'channelid'], [], 0)
        .forEach(([k, v]) => console.log('KEY ' + k + ' = ' + v));
    app.exit(0);
}).catch((e) => { console.error('ERROR ' + (e && e.stack || e)); app.exit(1); });
