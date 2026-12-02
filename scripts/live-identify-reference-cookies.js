'use strict';
/* Read-only diagnostic: identify the Gmail attached to saved reference cookies. */
const fs = require('fs');
const https = require('https');
const crypto = require('crypto');
const FILE = 'E:/MAIN/YT Automate Work/channel_branding/research/cookies_youtube_only.json';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function req(url, method, headers, body) {
    return new Promise((resolve) => {
        const r = https.request(url, { method, headers, timeout: 30000 }, (res) => {
            const parts = [];
            res.on('data', (c) => { if (parts.length < 64) parts.push(c); });
            res.on('end', () => resolve({ status: res.statusCode || 0, headers: res.headers, raw: Buffer.concat(parts) }));
        });
        r.on('timeout', () => r.destroy());
        r.on('error', () => resolve({ status: 0, headers: {}, raw: Buffer.alloc(0) }));
        if (body) r.write(body);
        r.end();
    });
}
function find(obj, key) {
    if (!obj || typeof obj !== 'object') return null;
    if (Array.isArray(obj)) { for (const v of obj) { const r = find(v, key); if (r) return r; } return null; }
    if (Object.prototype.hasOwnProperty.call(obj, key)) return obj[key];
    for (const v of Object.values(obj)) { const r = find(v, key); if (r) return r; }
    return null;
}
function nodeText(v) {
    if (!v || typeof v !== 'object') return String(v || '');
    if (typeof v.simpleText === 'string') return v.simpleText;
    if (Array.isArray(v.runs)) return v.runs.map((x) => x.text || '').join('');
    return '';
}

(async () => {
    const data = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    const list = Array.isArray(data) ? data : data.cookies || [];
    const winner = new Map();
    list.forEach((c) => {
        if (!c || !c.name || !/youtube\.com$/.test(String(c.domain || ''))) return;
        const old = winner.get(c.name);
        if (!old || String(c.domain).length > String(old.domain).length) winner.set(c.name, c);
    });
    const cookie = [...winner.values()].map((c) => `${c.name}=${c.value}`).join('; ');
    const sap = winner.get('SAPISID') || winner.get('__Secure-3PAPISID');
    const stamp = String(Math.floor(Date.now() / 1000));
    const digest = crypto.createHash('sha1').update(`${stamp} ${sap.value} https://www.youtube.com`).digest('hex');
    const home = await req('https://www.youtube.com/', 'GET', { 'user-agent': UA, cookie, accept: 'text/html' });
    const html = home.raw.toString('utf8');
    let cfg = null;
    const re = /ytcfg\.set\((\{.*?\})\);/gs;
    let m;
    while ((m = re.exec(html)) !== null) {
        try { const c = JSON.parse(m[1]); if (c.INNERTUBE_API_KEY) { cfg = c; break; } } catch (e) { /* skip */ }
    }
    console.log('HOME_STATUS ' + home.status);
    console.log('LOGGED_IN ' + (cfg && (cfg.LOGGED_IN === true || cfg.LOGGED_IN === 'true')));
    if (!cfg) { console.log('NO_CFG'); return; }
    const headers = {
        'user-agent': UA, cookie, accept: '*/*', 'content-type': 'application/json',
        origin: 'https://www.youtube.com', referer: 'https://www.youtube.com/',
        'x-youtube-client-name': '1', 'x-youtube-client-version': cfg.INNERTUBE_CLIENT_VERSION || '',
        'x-goog-visitor-id': cfg.VISITOR_DATA || '', 'x-goog-authuser': String(cfg.SESSION_INDEX || 0),
        authorization: `SAPISIDHASH ${stamp}_${digest}`
    };
    const body = JSON.stringify({ context: cfg.INNERTUBE_CONTEXT || {} });
    const menu = await req(`https://www.youtube.com/youtubei/v1/account/account_menu?prettyPrint=false&key=${encodeURIComponent(cfg.INNERTUBE_API_KEY)}`, 'POST', headers, body);
    let json = null;
    try { json = JSON.parse(menu.raw.toString('utf8')); } catch (e) { /* no json */ }
    const header = find(json, 'activeAccountHeaderRenderer') || {};
    console.log('MENU_STATUS ' + menu.status);
    console.log('EMAIL ' + (nodeText(header.email) || 'NONE'));
    console.log('NAME ' + (nodeText(header.accountName) || 'NONE'));
})();
