'use strict';
/* Read-only diagnostic: try Studio channel URLs with the saved network session.
 * No mutation, no upload, no UI automation. Prints status/redirect/ytcfg flags only.
 */
const { app, safeStorage, net, session } = require('electron');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..');
const USER_DATA = path.join(process.env.APPDATA || '', 'vidpulse-ai-studio');
const EMAIL = (process.env.REA_EMAIL || 'babar2004122523@gmail.com').toLowerCase();
const CHANNEL_ID = process.env.REA_CHANNEL_ID || 'UCQBxsV__MXDKE_eomp0dbtQ';
app.setPath('userData', USER_DATA);

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const ORIGIN = 'https://studio.youtube.com';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function cookieHeader(cookies) {
    const seen = new Set();
    return cookies.filter((c) => c && c.name && c.value !== undefined && !seen.has(c.name) && seen.add(c.name))
        .map((c) => `${c.name}=${c.value}`).join('; ');
}

function loadNetworkCookies() {
    const key = `network:${crypto.createHash('sha256').update(EMAIL).digest('hex').slice(0, 20)}`;
    const raw = fs.readFileSync(path.join(USER_DATA, 'ytc-sessions.enc'));
    const sessions = JSON.parse(safeStorage.decryptString(raw));
    const row = sessions[key];
    if (!row || !Array.isArray(row.cookies)) throw new Error('No saved network cookies for ' + EMAIL);
    return row.cookies;
}

function get(url, cookie, secFetchSite) {
    return new Promise((resolve) => {
        const netSession = session.fromPartition('persist:ytc-network-connect');
        const useSessionCookies = process.env.DIAG_SESSION !== '0';
        const headers = {
            'user-agent': UA,
            accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
            'accept-language': 'en-US,en;q=0.9',
            ...(process.env.DIAG_COOKIE === '0' || !useSessionCookies ? {} : { cookie }),
            referer: ORIGIN + '/',
            'sec-fetch-dest': 'document',
            'sec-fetch-mode': 'navigate',
            'sec-fetch-site': secFetchSite
        };
        const req = net.request(useSessionCookies
            ? { url, method: 'GET', session: netSession, useSessionCookies: true, credentials: 'include', headers }
            : { url, method: 'GET', headers });
        const chunks = [];
        let settled = false;
        const finish = (value) => { if (!settled) { settled = true; resolve(value); } };
        req.on('response', (res) => {
            res.on('data', (c) => { if (chunks.length < 64) chunks.push(c); });
            res.on('end', () => finish({
                status: res.statusCode,
                location: res.headers.location || '',
                html: Buffer.concat(chunks).toString('utf8')
            }));
            res.on('error', () => finish({ status: 0, location: '', html: '' }));
        });
        req.on('error', () => finish({ status: 0, location: '', html: '' }));
        if (typeof req.setTimeout === 'function') {
            req.setTimeout(30000, () => { try { req.abort(); } catch (e) {} finish({ status: 0, location: '', html: '' }); });
        }
        req.end();
    });
}

let engine = null;
function cfgFlags(html) {
    const cfg = engine.parseYtcfg(html || '');
    if (!cfg) return { hasCfg: false };
    try {
        return {
            hasCfg: true,
            loggedIn: cfg.LOGGED_IN === true || cfg.LOGGED_IN === 'true',
            apiKey: !!cfg.INNERTUBE_API_KEY,
            channelId: cfg.CHANNEL_ID || '',
            delegatedLen: cfg.DELEGATED_SESSION_ID ? String(cfg.DELEGATED_SESSION_ID).length : 0,
            userSessionLen: cfg.USER_SESSION_ID ? String(cfg.USER_SESSION_ID).length : 0,
            requestKeys: cfg.INNERTUBE_CONTEXT && cfg.INNERTUBE_CONTEXT.request
                ? Object.keys(cfg.INNERTUBE_CONTEXT.request) : []
        };
    } catch (e) { return { hasCfg: true, parseError: true }; }
}

app.whenReady().then(async () => {
    engine = require(path.join(ROOT, 'src', 'engine', 'youtubeChannelManager.js'));
    const cookie = cookieHeader(loadNetworkCookies());
    const base = `${ORIGIN}/channel/${encodeURIComponent(CHANNEL_ID)}/videos`;
    const variants = [
        ['root', ORIGIN + '/', 'none'],
        ['channel-none', base, 'none'],
        ['channel-same', base, 'same-origin'],
        ['channel-authuser', base + '?authuser=0', 'none'],
        ['channel-u0', base + '/u/0', 'none'],
        ['channel-upload', base + '/upload', 'none']
    ];
    for (const [name, url, site] of variants) {
        const res = await get(url, cookie, site);
        console.log(JSON.stringify({
            variant: name,
            url,
            status: res.status,
            location: res.location,
            bytes: res.html.length,
            cfg: cfgFlags(res.html)
        }));
        await sleep(300);
    }
    app.exit(0);
}).catch((e) => { console.error('DIAG_ERROR ' + (e && e.stack || e)); app.exit(1); });
