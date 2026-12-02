/**
 * VidPulse desktop - multi-Gmail YouTube channel manager (main process only).
 *
 * Two auth modes, kept deliberately separate:
 *  - OAuth (youtubePublishEngine): official Data API channel info + video uploads.
 *  - Session (this file): in-app Google sign-in used ONLY for channel creation,
 *    because YouTube Data API has no channels.insert. No Playwright, no cookie
 *    file import, no third-party automation library.
 *
 * Session cookies are encrypted with Electron safeStorage and never returned to
 * the renderer. All network calls use HTTPS to an allowlisted Google host.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const https = require('https');
const config = require('../../config');
const publisher = require('./youtubePublishEngine');

const SCHEMA_VERSION = 1;
const ORIGIN = 'https://www.youtube.com';
const STUDIO_ORIGIN = 'https://studio.youtube.com';
const UPLOAD_ORIGIN = 'https://upload.youtube.com';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
// All three hosts are first-party YouTube. No Google APIs, first-party
// VidPulse services, cookie files or browser automation are involved.
const ALLOWED_HOSTS = new Set(['www.youtube.com', 'studio.youtube.com', 'upload.youtube.com']);
const REQUEST_TIMEOUT_MS = 30000;
const SIGNIN_TIMEOUT_MS = 5 * 60 * 1000;
// Reauth proofs are short-lived; the reference discards them after six hours.
const REAUTH_TOKEN_TTL_MS = 6 * 60 * 60 * 1000;
const GMAIL_IDENTITY_TIMEOUT_MS = 15 * 1000;
const SOURCE_SWITCHER = 'CHANNEL_SWITCHER_CHANNEL_CREATION_SOURCE';
const CREATION_TYPE_SECONDARY = 'CHANNEL_CREATION_TYPE_SECONDARY';
// Values recovered from the live web dialog in the reference implementation.
const TAG_NAME_CUSTOM = 'IDENTITY_FOR_ALL_CHANNEL_CREATION_NAME_TAG_CUSTOM';
const TAG_HANDLE_CUSTOM = 'IDENTITY_FOR_ALL_CHANNEL_CREATION_HANDLE_TAG_CUSTOM';
const TAG_AVATAR_MONOGRAM = 'IDENTITY_FOR_ALL_CHANNEL_CREATION_AVATAR_TAG_GOOGLE_DEFAULT_MONOGRAM';
// Web-client headers recovered from the live YouTube/Studio page. Values come
// from ytcfg in the current session; nothing is hardcoded or user-supplied.
const WEB_HEADER_MAP = {
    'x-goog-eom-visitor-id': 'EOM_VISITOR_DATA',
    'x-goog-visitor-id': 'SANDBOXED_VISITOR_ID',
    'x-youtube-domain-admin-state': 'DOMAIN_ADMIN_STATE',
    'x-youtube-chrome-connected': 'CHROME_CONNECTED_HEADER',
    'x-youtube-client-name': 'INNERTUBE_CONTEXT_CLIENT_NAME',
    'x-youtube-client-version': 'INNERTUBE_CONTEXT_CLIENT_VERSION',
    'x-youtube-delegation-context': 'INNERTUBE_CONTEXT_SERIALIZED_DELEGATION_CONTEXT',
    'x-youtube-device': 'DEVICE',
    'x-youtube-identity-token': 'ID_TOKEN',
    'x-youtube-page-cl': 'PAGE_CL',
    'x-youtube-page-label': 'PAGE_BUILD_LABEL',
    'x-goog-authuser': 'SESSION_INDEX',
    'x-goog-guest': 'GUEST_INFO',
    'x-goog-pageid': 'DELEGATED_SESSION_ID'
};
const FILES = { registry: 'ytc-channels.json', sessions: 'ytc-sessions.enc' };

let emitter = null;
let networkConnectInFlight = false;
let networkUploadInFlight = false;
let sessionStorageIssue = null;

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

function text(value, max, keepNewlines) {
    if (value === null || value === undefined) return '';
    let out = String(value);
    out = keepNewlines
        ? out.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ' ')
        : out.replace(/[\u0000-\u001f\u007f]/g, ' ');
    return out.trim().slice(0, max || 200);
}

function fail(error, code) {
    return { ok: false, error: text(error, 400) || 'YouTube channel operation failed.', code: code || 'error' };
}

function electronModule() {
    try {
        const electron = require('electron');
        return electron && typeof electron === 'object' ? electron : null;
    } catch (e) {
        return null;
    }
}

function safeStorage() {
    const electron = electronModule();
    if (!electron || !electron.safeStorage || typeof electron.safeStorage.encryptString !== 'function') return null;
    try {
        if (typeof electron.safeStorage.isEncryptionAvailable === 'function' &&
            !electron.safeStorage.isEncryptionAvailable()) return null;
    } catch (e) {
        return null;
    }
    return electron.safeStorage;
}

function storageDir() {
    const override = process.env.VIDPULSE_YOUTUBE_DIR || process.env.VIDPULSE_SETTINGS_DIR;
    if (override) return path.resolve(override);
    const electron = electronModule();
    if (electron && electron.app && typeof electron.app.getPath === 'function') {
        try { return electron.app.getPath('userData'); } catch (e) { /* fall through */ }
    }
    return config.paths.userData;
}

function filePath(name) {
    return path.join(storageDir(), FILES[name]);
}

function atomicWrite(file, contents) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const temp = `${file}.${process.pid}.${crypto.randomBytes(3).toString('hex')}.tmp`;
    fs.writeFileSync(temp, contents, 'utf8');
    fs.renameSync(temp, file);
}

function readJson(name, fallback) {
    try {
        const raw = fs.readFileSync(filePath(name), 'utf8');
        return raw ? JSON.parse(raw) : fallback;
    } catch (e) {
        return fallback;
    }
}

function readEncryptedJson(name, fallback) {
    const storage = safeStorage();
    if (!storage || typeof storage.decryptString !== 'function') return fallback;
    try {
        const raw = fs.readFileSync(filePath(name));
        if (!raw.length) return fallback;
        return JSON.parse(storage.decryptString(raw));
    } catch (e) {
        // Never log cookie/token values. A corrupt or key-mismatched file must
        // produce an explicit, non-secret diagnostic instead of looking like
        // a Gmail that simply has no session.
        console.warn('[YouTube Channels] Saved session could not be read. Reconnect Gmail to refresh.');
        return fallback;
    }
}

function writeEncryptedJson(name, value) {
    const storage = safeStorage();
    if (!storage) throw new Error('Secure storage is unavailable.');
    atomicWrite(filePath(name), storage.encryptString(JSON.stringify(value || {})));
}

function emit(name, detail) {
    try { if (emitter) emitter(name, detail || {}); } catch (e) { /* events are optional */ }
}

function normalizeEmail(value) {
    return text(value, 200).toLowerCase();
}

function sessionKey(email) {
    return crypto.createHash('sha256').update(normalizeEmail(email)).digest('hex').slice(0, 20);
}

// Network-only Gmail sessions are isolated from the legacy creator-session key
// so disconnecting a network account cannot destroy an OAuth account's session.
function networkSessionKey(email) {
    return `network:${sessionKey(email)}`;
}

function partitionFor(email) {
    return `persist:ytc-${sessionKey(email)}`;
}

function loadSessions() {
    const raw = readEncryptedJson('sessions', {});
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
}

function saveSessions(sessions) {
    writeEncryptedJson('sessions', sessions || {});
}

function loadRegistry() {
    const raw = readJson('registry', null);
    const out = { schemaVersion: SCHEMA_VERSION, accounts: {} };
    if (!raw || typeof raw !== 'object' || !raw.accounts || typeof raw.accounts !== 'object') return out;
    Object.keys(raw.accounts).forEach((key) => {
        const id = text(key, 96);
        const item = raw.accounts[key];
        if (!id || !item || typeof item !== 'object') return;
        out.accounts[id] = {
            email: text(item.email, 200) || null,
            name: text(item.name, 200) || null,
            authMode: text(item.authMode, 40) || 'oauth',
            channels: Array.isArray(item.channels) ? item.channels.slice(0, 100).map(publicChannel).filter(Boolean) : [],
            info: item.info && typeof item.info === 'object' ? item.info : null,
            uploads: Array.isArray(item.uploads) ? item.uploads.slice(0, 50) : [],
            forgottenChannelIds: Array.isArray(item.forgottenChannelIds)
                ? item.forgottenChannelIds.slice(0, 500).map((id) => text(id, 200)).filter(Boolean) : [],
            updatedAt: text(item.updatedAt, 40) || null
        };
    });
    return out;
}

function saveRegistry(registry) {
    atomicWrite(filePath('registry'), JSON.stringify({
        schemaVersion: SCHEMA_VERSION,
        accounts: (registry && registry.accounts) || {}
    }, null, 2) + '\n');
}

function publicChannel(value) {
    const src = value && typeof value === 'object' ? value : {};
    const id = text(src.id, 200);
    if (!id) return null;
    return {
        id,
        name: text(src.name || src.title, 200) || 'YouTube channel',
        handle: text(src.handle, 200) || null,
        url: `https://www.youtube.com/channel/${id}`,
        thumbnail: src.thumbnail ? text(src.thumbnail, 600) : null,
        source: text(src.source, 40) || 'oauth',
        createdAt: text(src.createdAt, 40) || null
    };
}

function publicInfo(value) {
    if (!value || typeof value !== 'object') return null;
    return {
        channel: value.channel && typeof value.channel === 'object' ? value.channel : null,
        channels: Array.isArray(value.channels) ? value.channels.slice(0, 50) : [],
        analytics: value.analytics && typeof value.analytics === 'object' ? value.analytics : null,
        warning: text(value.warning, 400) || null,
        updatedAt: text(value.updatedAt, 40) || null
    };
}

function findFirst(node, key) {
    if (!node || typeof node !== 'object') return null;
    if (Array.isArray(node)) {
        for (const item of node) {
            const found = findFirst(item, key);
            if (found !== null && found !== undefined) return found;
        }
        return null;
    }
    if (Object.prototype.hasOwnProperty.call(node, key)) return node[key];
    for (const value of Object.values(node)) {
        const found = findFirst(value, key);
        if (found !== null && found !== undefined) return found;
    }
    return null;
}

function collectByKey(node, key, out) {
    const found = out || [];
    if (!node || typeof node !== 'object') return found;
    if (Array.isArray(node)) {
        node.forEach((item) => collectByKey(item, key, found));
        return found;
    }
    if (Object.prototype.hasOwnProperty.call(node, key) && node[key] && typeof node[key] === 'object') {
        found.push(node[key]);
    }
    Object.values(node).forEach((value) => collectByKey(value, key, found));
    return found;
}

function textNode(node) {
    if (node && typeof node === 'object') {
        if (typeof node.simpleText === 'string') return node.simpleText;
        if (Array.isArray(node.runs)) return node.runs.map((r) => (r && r.text) || '').join('');
    }
    return typeof node === 'string' ? node : '';
}

function extractChannelId(value) {
    const blob = JSON.stringify(value || {});
    const cid = 'UC[A-Za-z0-9_-]{22}';
    const patterns = [
        new RegExp(`youtube\\.com%2Fchannel%2F(${cid})(?![A-Za-z0-9_-])`),
        new RegExp(`youtube\\.com/channel/(${cid})(?![A-Za-z0-9_-])`),
        new RegExp(`["']\\\\?(${cid})\\\\?["']`)
    ];
    for (const pattern of patterns) {
        const match = pattern.exec(blob);
        if (match) return match[1];
    }
    return '';
}

// Duplicate same-name cookies (for example a host-only and a domain-wide SID)
// must not both reach a request: Google treats the repeated value as invalid.
// Pick one deterministic winner; a single cookie keeps its original value.
function preferredCookie(cookies, name) {
    const list = Array.isArray(cookies) ? cookies : [];
    let best = null;
    let bestRank = Infinity;
    let bestPath = -1;
    let bestIndex = Infinity;
    for (let i = 0; i < list.length; i += 1) {
        const cookie = list[i];
        if (!cookie || cookie.name !== name || cookie.value === undefined) continue;
        const domain = text(cookie.domain, 200).toLowerCase();
        const host = domain.replace(/^\./, '');
        const wildcard = domain.startsWith('.');
        let rank;
        if (!wildcard && host === 'www.youtube.com') rank = 0;
        else if (!wildcard) rank = 1;
        else if (host === 'youtube.com') rank = 2;
        else rank = 3;
        const pathLength = text(cookie.path, 300).length;
        if (rank < bestRank || (rank === bestRank &&
            (pathLength > bestPath || (pathLength === bestPath && i < bestIndex)))) {
            best = cookie;
            bestRank = rank;
            bestPath = pathLength;
            bestIndex = i;
        }
    }
    return best;
}

function sapisidHash(cookies, nowSeconds, origin) {
    const list = Array.isArray(cookies) ? cookies : [];
    const sidCookie = preferredCookie(list, 'SAPISID') || preferredCookie(list, '__Secure-3PAPISID');
    if (!sidCookie || !sidCookie.value) return null;
    const stamp = String(nowSeconds || Math.floor(Date.now() / 1000));
    const target = origin || ORIGIN;
    const digest = crypto.createHash('sha1').update(`${stamp} ${sidCookie.value} ${target}`).digest('hex');
    return `SAPISIDHASH ${stamp}_${digest}`;
}

function cookieHeader(cookies) {
    const list = Array.isArray(cookies) ? cookies : [];
    const names = [];
    const seen = new Set();
    list.forEach((c) => {
        if (!c || !c.name || c.value === undefined || seen.has(c.name)) return;
        seen.add(c.name);
        names.push(c.name);
    });
    return names.map((name) => `${name}=${preferredCookie(list, name).value}`).join('; ');
}

function isYouTubeDomain(domain) {
    const host = text(domain, 200).toLowerCase().replace(/^\./, '');
    return host === 'youtube.com' || host.endsWith('.youtube.com');
}

function normalizeCookie(cookie) {
    if (!cookie || !cookie.name) return null;
    if (!isYouTubeDomain(cookie.domain)) return null;
    const out = {
        name: text(cookie.name, 200),
        value: String(cookie.value === undefined || cookie.value === null ? '' : cookie.value).slice(0, 2000),
        domain: text(cookie.domain, 200),
        path: text(cookie.path, 300) || '/'
    };
    // Preserve first-party cookie attributes so a visible, account-bound
    // browser can restore the exact saved session without importing a file.
    if (typeof cookie.secure === 'boolean') out.secure = cookie.secure;
    if (typeof cookie.httpOnly === 'boolean') out.httpOnly = cookie.httpOnly;
    if (typeof cookie.sameSite === 'string') out.sameSite = text(cookie.sameSite, 40);
    if (Number.isFinite(cookie.expirationDate)) out.expirationDate = cookie.expirationDate;
    return out;
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;

function emailCandidates(value) {
    return String(value || '').match(EMAIL_RE) || [];
}

// Read-only first-party identity extraction. Gmail's own page title is
// `Inbox - <email> - Gmail`; its account chip aria-label is
// `Google Account: <name>\n(<email>)`. Sender addresses in the body are
// deliberately rejected because they do not carry the Google Account prefix.
function gmailIdentityFromTexts(input) {
    const source = input || {};
    const title = text(source.title, 500, true);
    const hints = Array.isArray(source.hints) ? source.hints.slice(0, 12).map((h) => text(h, 300, true)) : [];
    const titleEmails = emailCandidates(title);
    const titleEmail = /-\s*Gmail\s*$/i.test(title) && titleEmails.length
        ? normalizeEmail(titleEmails[titleEmails.length - 1]) : '';
    let ariaEmail = '';
    let ariaName = '';
    hints.forEach((hint) => {
        if (!/Google Account:/i.test(hint) || ariaEmail) return;
        const emails = emailCandidates(hint);
        if (!emails.length) return;
        ariaEmail = normalizeEmail(emails[0]);
        const match = hint.match(/Google Account:\s*([\s\S]{0,80}?)\s*\(/i);
        ariaName = match ? text(match[1].replace(/\s+/g, ' '), 80) : '';
    });
    const unique = Array.from(new Set([titleEmail, ariaEmail].filter(Boolean)));
    if (unique.length > 1) {
        return { ok: false, code: 'identity-conflict', emails: unique };
    }
    if (!unique.length) return { ok: false, code: 'no-email' };
    return {
        ok: true,
        email: unique[0],
        name: ariaName || '',
        source: ariaEmail ? 'aria-label' : 'title'
    };
}

async function readGmailIdentity(win) {
    if (!win || !win.webContents) return { ok: false, code: 'no-browser-window' };
    const wc = win.webContents;
    let title = '';
    let hints = [];
    try { title = typeof wc.getTitle === 'function' ? wc.getTitle() : ''; } catch (e) { /* unavailable */ }
    try {
        if (typeof wc.executeJavaScript === 'function') {
            hints = await wc.executeJavaScript(`(() => {
                return Array.from(document.querySelectorAll('[aria-label],[title]'))
                    .map(function(el){ return el.getAttribute('aria-label') || el.getAttribute('title') || ''; })
                    .filter(function(value){ return value && value.length < 180 && /Google Account:/i.test(value); })
                    .slice(0, 12);
            })()`, true);
        }
    } catch (e) { /* title alone is still a valid source */ }
    const identity = gmailIdentityFromTexts({ title, hints: Array.isArray(hints) ? hints : [] });
    if (!identity.ok && identity.code === 'no-email' && title && /-\s*Gmail\s*$/i.test(title)) {
        // A Gmail page can be present before its account chip has rendered.
        // Never downgrade a real identity conflict to pending.
        return { ok: false, code: 'pending', title };
    }
    return identity;
}

async function readSignedInGmailFromPartition(partition, visible = false) {
    const electron = electronModule();
    if (!electron || !electron.BrowserWindow) return { ok: false, code: 'no-browser-window' };
    return new Promise(async (resolve) => {
        let done = false;
        let win = null;
        let timer = null;
        const finish = (value) => {
            if (done) return;
            done = true;
            clearTimeout(timer);
            try { if (win && !win.isDestroyed()) win.close(); } catch (e) { /* already gone */ }
            resolve(value || { ok: false, code: 'no-email' });
        };
        try {
            win = new electron.BrowserWindow({
                title: 'Verify Gmail', width: 800, height: 600, show: !!visible,
                webPreferences: { partition, nodeIntegration: false, contextIsolation: true, sandbox: true }
            });
            timer = setTimeout(() => finish({ ok: false, code: 'identity-timeout' }), GMAIL_IDENTITY_TIMEOUT_MS);
            await win.loadURL('https://gmail.com/');
            for (let i = 0; i < 40; i += 1) {
                const identity = await readGmailIdentity(win);
                if (identity.ok || identity.code === 'identity-conflict') { finish(identity); return; }
                if (!['pending', 'no-email'].includes(identity.code)) break;
                await wait(300);
            }
            finish({ ok: false, code: 'no-email' });
        } catch (e) {
            finish({ ok: false, code: 'identity-read-failed', error: text(e && e.message || e, 200) });
        }
    });
}

function openPartitionFor(email) {
    return `persist:ytc-open-${sessionKey(email)}`;
}

async function restoreCookiesIntoPartition(electron, partition, cookies) {
    try {
        const store = electron.session.fromPartition(partition);
        await store.clearStorageData({ storages: ['cookies', 'localstorage', 'indexeddb', 'serviceworkers'] });
        const now = Math.floor(Date.now() / 1000);
        let restored = 0;
        for (const cookie of (Array.isArray(cookies) ? cookies : [])) {
            if (!cookie || !cookie.name || cookie.value === undefined || cookie.value === null) continue;
            if (Number.isFinite(cookie.expirationDate) && cookie.expirationDate <= now) continue;
            const spec = {
                url: 'https://www.youtube.com/',
                name: text(cookie.name, 200),
                value: String(cookie.value).slice(0, 2000),
                domain: text(cookie.domain, 200),
                path: text(cookie.path, 300) || '/',
                secure: true
            };
            if (spec.name.startsWith('__Host-')) {
                spec.domain = spec.domain.replace(/^\./, '');
                spec.path = '/';
            }
            if (typeof cookie.httpOnly === 'boolean') spec.httpOnly = cookie.httpOnly;
            if (['unspecified', 'no_restriction', 'lax', 'strict'].includes(String(cookie.sameSite))) {
                spec.sameSite = String(cookie.sameSite);
            }
            if (Number.isFinite(cookie.expirationDate)) spec.expirationDate = cookie.expirationDate;
            await store.cookies.set(spec);
            restored += 1;
        }
        const current = await store.cookies.get({});
        if (!current.some((c) => c && c.name === 'SID')) {
            return fail('The saved Gmail session could not be restored into the browser.', 'cookie-restore-failed');
        }
        return { ok: true, restored, verified: current.length, partition };
    } catch (e) {
        return fail(`The Gmail browser session could not be prepared: ${(e && e.message) || 'unknown error'}`,
            'cookie-restore-failed');
    }
}

function resolveNetworkTarget(payload) {
    const input = payload || {};
    const id = text(input.destinationId, 96);
    const registry = loadRegistry();
    let record = id ? registry.accounts[id] : null;
    if (record && record.authMode !== 'network') {
        return fail('Use a saved Gmail network account.', 'not-network-account');
    }
    const callerEmail = normalizeEmail(input.email);
    if (!record && callerEmail) {
        const key = Object.keys(registry.accounts).find((candidateId) => {
            const candidate = registry.accounts[candidateId];
            return candidate && candidate.authMode === 'network' &&
                normalizeEmail(candidate.email) === callerEmail;
        });
        record = key ? registry.accounts[key] : null;
    }
    if (!record) return fail('Choose a saved Gmail account first.', 'missing-network-account');
    const email = normalizeEmail(record.email);
    if (!email || !email.includes('@')) return fail('This Gmail has no saved address.', 'missing-email');
    if (callerEmail && callerEmail !== email) {
        return fail('The selected Gmail does not match this account.', 'identity-mismatch');
    }
    return { ok: true, id: id || null, record, email };
}

// Use Chromium's network stack when running inside Electron. This keeps the
// upload path pure HTTPS while matching the browser's HTTP/2 and TLS
// fingerprint, which the reference uploader must impersonate explicitly.
function electronNetRequest(url, method, headers, body, maxBytes, options = {}) {
    return new Promise((resolve) => {
        const electron = electronModule();
        if (!electron || !electron.net || typeof electron.net.request !== 'function') {
            return resolve(null);
        }
        const empty = { status: 0, headers: {}, json: null, raw: Buffer.alloc(0) };
        let done = false;
        const finish = (value) => { if (!done) { done = true; resolve(value); } };
        try {
            const session = electron.session && typeof electron.session.fromPartition === 'function'
                ? electron.session.fromPartition('persist:ytc-network-connect') : undefined;
            const netHeaders = Object.assign({}, headers);
            delete netHeaders['content-length'];
            // Channel bootstrap supplies the saved YouTube cookie set itself.
            // Adding partition cookies on top can produce a 403 on channel
            // routes, so those GETs opt out of session-cookie merging.
            const useSessionCookies = !!session && !options.noSessionCookies;
            const req = electron.net.request(useSessionCookies
                ? { url, method, headers: netHeaders, session, useSessionCookies: true, credentials: 'include' }
                : { url, method, headers: netHeaders });
            const chunks = [];
            let size = 0;
            req.on('response', (res) => {
                res.on('data', (chunk) => {
                    size += chunk.length;
                    if (size <= (maxBytes || 2 * 1024 * 1024)) chunks.push(chunk);
                });
                res.on('end', () => {
                    const raw = Buffer.concat(chunks);
                    let json = null;
                    if (raw.length) { try { json = JSON.parse(raw.toString('utf8')); } catch (e) { /* not JSON */ } }
                    finish({ status: res.statusCode || 0, headers: res.headers || {}, json, raw });
                });
                res.on('error', () => finish(empty));
            });
            req.on('error', () => finish(empty));
            if (typeof req.setTimeout === 'function') {
                req.setTimeout(REQUEST_TIMEOUT_MS, () => { try { req.abort(); } catch (e) { /* already closed */ } finish(empty); });
            }
            if (body && body.length) req.write(body);
            req.end();
        } catch (e) {
            finish(empty);
        }
    });
}

function request(url, method, headers, body, options = {}) {
    return new Promise((resolve) => {
        let target;
        try { target = new URL(url); } catch (e) {
            return resolve({ status: 0, json: null, raw: Buffer.alloc(0) });
        }
        if (target.protocol !== 'https:' || !ALLOWED_HOSTS.has(target.hostname.toLowerCase())) {
            return resolve({ status: 0, json: null, raw: Buffer.alloc(0) });
        }
        electronNetRequest(url, method, headers, body, undefined, options).then((netResult) => {
            if (netResult) resolve(netResult);
            else resolve(resolveNodeRequest(url, method, headers, body));
        });
    });
}

function resolveNodeRequest(url, method, headers, body) {
    return new Promise((resolve) => {
        const target = new URL(url);
        const req = https.request(target, { method, headers, timeout: REQUEST_TIMEOUT_MS }, (res) => {
            const chunks = [];
            let size = 0;
            // YouTube's signed-in homepage can exceed 2 MB. Keep the first
            // 2 MB (ytcfg is emitted near the top) but keep draining the
            // response and resolve normally; destroying here left callers
            // waiting forever on pages just over the cap.
            res.on('data', (chunk) => {
                size += chunk.length;
                if (size <= 2 * 1024 * 1024) chunks.push(chunk);
            });
            res.on('end', () => {
                const raw = Buffer.concat(chunks);
                let json = null;
                if (raw.length) { try { json = JSON.parse(raw.toString('utf8')); } catch (e) { /* not JSON */ } }
                resolve({ status: res.statusCode || 0, headers: res.headers || {}, json, raw });
            });
            res.on('error', () => resolve({ status: 0, json: null, raw: Buffer.alloc(0) }));
        });
        req.on('timeout', () => req.destroy());
        req.on('error', () => resolve({ status: 0, json: null, raw: Buffer.alloc(0) }));
        if (body && body.length) req.write(body);
        req.end();
    });
}

// Follow first-party redirects for page bootstraps. curl_cffi follows them in
// the reference; Node's https.request does not. Never follow off the YouTube
// allowlist, so a Google reauth redirect still fails safe.
async function requestFollow(url, method, headers, body, hops = 3, options = {}) {
    let current = url;
    let currentMethod = method;
    let currentBody = body;
    for (let i = 0; i <= hops; i += 1) {
        const res = await request(current, currentMethod, headers, currentBody, options);
        const location = res.headers && res.headers.location;
        if (!location || ![301, 302, 303, 307, 308].includes(res.status)) return res;
        let next;
        try { next = new URL(location, current); } catch (e) { return res; }
        if (next.protocol !== 'https:' || !ALLOWED_HOSTS.has(next.hostname.toLowerCase())) {
            if (process.env.VIDPULSE_YTC_DEBUG && process.env.VIDPULSE_YTC_DEBUG !== '0') {
                console.error('[ytc-debug] redirect blocked to ' + next.protocol + '//' + next.hostname);
            }
            return res;
        }
        current = next.toString();
        if (res.status === 303) {
            currentMethod = 'GET';
            currentBody = null;
        }
    }
    return request(current, currentMethod, headers, currentBody, options);
}

// Stream a local video to a first-party YouTube upload endpoint. The response
// is small; the request body is never buffered in memory.
function requestUpload(url, headers, filePath) {
    return new Promise((resolve) => {
        let target;
        try { target = new URL(url); } catch (e) {
            return resolve({ status: 0, headers: {}, json: null, raw: Buffer.alloc(0) });
        }
        if (target.protocol !== 'https:' || !ALLOWED_HOSTS.has(target.hostname.toLowerCase())) {
            return resolve({ status: 0, headers: {}, json: null, raw: Buffer.alloc(0) });
        }
        const electron = electronModule();
        if (electron && electron.net && typeof electron.net.request === 'function') {
            const empty = { status: 0, headers: {}, json: null, raw: Buffer.alloc(0) };
            let done = false;
            const finish = (value) => { if (!done) { done = true; resolve(value); } };
            try {
                const session = electron.session && typeof electron.session.fromPartition === 'function'
                    ? electron.session.fromPartition('persist:ytc-network-connect') : undefined;
                const netHeaders = Object.assign({}, headers);
                delete netHeaders['content-length'];
                const req = electron.net.request(session
                    ? { url, method: 'POST', headers: netHeaders, session, useSessionCookies: true, credentials: 'include' }
                    : { url, method: 'POST', headers: netHeaders });
                const chunks = [];
                req.on('response', (res) => {
                    res.on('data', (chunk) => { if (chunks.length < 128) chunks.push(chunk); });
                    res.on('end', () => {
                        const raw = Buffer.concat(chunks);
                        let json = null;
                        if (raw.length) { try { json = JSON.parse(raw.toString('utf8')); } catch (e) { /* not JSON */ } }
                        finish({ status: res.statusCode || 0, headers: res.headers || {}, json, raw });
                    });
                    res.on('error', () => finish(empty));
                });
                req.on('error', () => finish(empty));
                if (typeof req.setTimeout === 'function') {
                    req.setTimeout(REQUEST_TIMEOUT_MS, () => { try { req.abort(); } catch (e) { /* closed */ } finish(empty); });
                }
                const stream = fs.createReadStream(filePath);
                stream.on('error', () => { try { req.abort(); } catch (e) { /* closed */ } finish(empty); });
                stream.pipe(req);
            } catch (e) {
                finish(empty);
            }
            return;
        }
        const req = https.request(target, { method: 'POST', headers, timeout: REQUEST_TIMEOUT_MS }, (res) => {
            const chunks = [];
            res.on('data', (chunk) => { if (chunks.length < 128) chunks.push(chunk); });
            res.on('end', () => {
                const raw = Buffer.concat(chunks);
                let json = null;
                if (raw.length) { try { json = JSON.parse(raw.toString('utf8')); } catch (e) { /* not JSON */ } }
                resolve({ status: res.statusCode || 0, headers: res.headers || {}, json, raw });
            });
            res.on('error', () => resolve({ status: 0, headers: {}, json: null, raw: Buffer.alloc(0) }));
        });
        req.on('timeout', () => req.destroy());
        req.on('error', () => resolve({ status: 0, headers: {}, json: null, raw: Buffer.alloc(0) }));
        const stream = fs.createReadStream(filePath);
        stream.on('error', () => { req.destroy(); });
        stream.pipe(req);
    });
}

function parseYtcfg(html) {
    const blocks = [];
    const re = /ytcfg\.set\((\{.*?\})\);/gs;
    let match;
    while ((match = re.exec(html || '')) !== null) {
        try { blocks.push(JSON.parse(match[1])); } catch (e) { /* skip partial block */ }
    }
    if (!blocks.length) return null;
    // The reference web flows read the first ytcfg block that carries the
    // Innertube key. Merging later blocks can mix WEB and WEB_CREATOR contexts.
    const primary = blocks.find((block) => block && block.INNERTUBE_API_KEY);
    if (primary) return Object.assign({}, primary);
    let cfg = {};
    blocks.forEach((block) => { cfg = Object.assign(cfg, block); });
    return cfg;
}

/* ------------------------------------------------------------------ */
/* OAuth-owned accounts, channels and uploads                           */
/* ------------------------------------------------------------------ */

function listAccounts() {
    const status = publisher.getStatus();
    const registry = loadRegistry();
    const sessions = loadSessions();
    const destinations = Array.isArray(status.destinations) ? status.destinations : [];
    const accounts = [];
    const byEmail = new Map();
    const addAccount = (row) => {
        const normalized = normalizeEmail(row.email);
        if (!normalized) {
            accounts.push(row);
            return;
        }
        const index = byEmail.get(normalized);
        if (index === undefined) {
            byEmail.set(normalized, accounts.length);
            accounts.push(row);
            return;
        }
        const current = accounts[index];
        const currentIsNetwork = current.authMode === 'network';
        const incomingIsNetwork = row.authMode === 'network';
        // A saved network Gmail outranks an OAuth row with the same address,
        // even when its session is absent: it stays visible as "needs
        // reconnect" instead of silently disappearing. Between two network
        // rows, prefer the connected one. Replace in place to preserve order.
        if (!incomingIsNetwork || (currentIsNetwork && !!current.connected && !row.connected)) return;
        accounts[index] = { ...current, ...row };
    };
    destinations.forEach((destination) => {
        const record = registry.accounts[destination.id] || {};
        const email = destination.email || null;
        addAccount({
            id: destination.id,
            name: destination.name,
            email,
            connected: !!destination.connected,
            channelCount: Array.isArray(record.channels) ? record.channels.length : 0,
            sessionConnected: !!(email && sessions[sessionKey(email)]),
            authMode: record.authMode || 'oauth',
            info: publicInfo(record.info)
        });
    });
    Object.keys(registry.accounts).forEach((id) => {
        const record = registry.accounts[id];
        if (!record || record.authMode !== 'network') return;
        const email = record.email || null;
        const sessionConnected = !!(email && sessions[networkSessionKey(email)]);
        addAccount({
            id,
            name: record.name || email || 'YouTube account',
            email,
            connected: sessionConnected,
            channelCount: Array.isArray(record.channels) ? record.channels.length : 0,
            sessionConnected,
            authMode: 'network',
            info: publicInfo(record.info)
        });
    });
    return { ok: true, accounts };
}

function resolveDestination(email) {
    const normalized = normalizeEmail(email);
    const status = publisher.getStatus();
    const destinations = Array.isArray(status.destinations) ? status.destinations : [];
    if (normalized) {
        const match = destinations.find((d) => normalizeEmail(d.email) === normalized);
        if (match) return match.id;
        const registry = loadRegistry();
        const network = Object.keys(registry.accounts).find((id) =>
            normalizeEmail(registry.accounts[id] && registry.accounts[id].email) === normalized);
        if (network) return network;
    }
    const connected = destinations.find((d) => d.connected);
    return connected ? connected.id : 'default';
}

function getChannels(payload) {
    const input = payload || {};
    const registry = loadRegistry();
    const destinationId = text(input.destinationId, 96) || resolveDestination(input.email);
    const record = registry.accounts[destinationId] || {};
    return {
        ok: true,
        destinationId,
        channels: Array.isArray(record.channels) ? record.channels : [],
        info: publicInfo(record.info)
    };
}

async function getInfo(payload) {
    const input = payload || {};
    const registry = loadRegistry();
    const destinationId = text(input.destinationId, 96) || resolveDestination(input.email);
    const record = registry.accounts[destinationId] || {};
    if (record.authMode === 'network') return getNetworkInfo(input, destinationId, record);
    const result = await publisher.getChannelInfo(payload || {});
    if (!result.ok) return result;
    const oauthDestinationId = text(result.destinationId, 96) || destinationId;
    const oauthRegistry = loadRegistry();
    const oauthRecord = oauthRegistry.accounts[oauthDestinationId] || { channels: [] };
    const oauthForgotten = Array.isArray(oauthRecord.forgottenChannelIds) ? oauthRecord.forgottenChannelIds : [];
    oauthRecord.channels = (Array.isArray(oauthRecord.channels) ? oauthRecord.channels : [])
        .filter((c) => c && c.id && !oauthForgotten.includes(c.id));
    const updated = {
        ...result,
        updatedAt: new Date().toISOString()
    };
    oauthRecord.info = updated;
    const primary = publicChannel({
        id: result.channel && result.channel.id,
        name: result.channel && result.channel.title,
        handle: result.channel && result.channel.handle,
        thumbnail: result.channel && result.channel.thumbnail,
        source: 'oauth'
    });
    if (primary) {
        oauthRecord.channels = oauthRecord.channels.filter((c) => c.id !== primary.id);
        oauthRecord.channels.unshift(primary);
    }
    oauthRecord.updatedAt = updated.updatedAt;
    oauthRegistry.accounts[oauthDestinationId] = oauthRecord;
    saveRegistry(oauthRegistry);
    emit('ytc-event', { type: 'info', destinationId: oauthDestinationId, channelId: primary && primary.id });
    return { ...updated, channels: oauthRecord.channels };
}

async function getNetworkInfo(input, destinationId, record) {
    const email = normalizeEmail(input.email || record.email);
    if (!email) return fail('Choose a Gmail account first.', 'missing-email');
    const boot = await bootstrap(email, null, networkSessionKey);
    if (!boot.ok) return boot;
    const menu = await innertube(boot, 'account/account_menu', { context: boot.context });
    if (!menu.ok) return menu;
    const channels = [];
    const seen = new Set();
    collectByKey(menu.json, 'channelSwitcherItemRenderer').forEach((item) => {
        const id = text(item && item.channelId, 200);
        if (!id || seen.has(id)) return;
        seen.add(id);
        const rawHandle = textNode(item.canonicalChannelHandle);
        const handle = rawHandle ? (rawHandle.startsWith('@') ? text(rawHandle, 200) : `@${text(rawHandle, 200)}`) : null;
        const thumbs = item.thumbnail && item.thumbnail.thumbnails;
        const thumbnail = Array.isArray(thumbs) && thumbs.length && thumbs[thumbs.length - 1].url
            ? text(thumbs[thumbs.length - 1].url, 600) : null;
        channels.push({
            id,
            name: textNode(item.title) || 'YouTube channel',
            handle,
            thumbnail,
            source: 'network'
        });
    });

    const saved = Array.isArray(record.channels) ? record.channels : [];
    const channelId = text(input.channelId, 200) || text(saved[0] && saved[0].id, 200) || (channels[0] && channels[0].id) || '';
    const notes = [];
    let detail = null;
    let settings = null;
    let videos = [];
    let publicInfoResult = null;
    if (channelId) {
        const studio = await bootstrapNetworkStudio(email, channelId);
        if (studio.ok) {
            const ask = async (endpoint, body) => {
                try { const res = await innertube(studio, endpoint, body); return res.ok ? res.json : null; }
                catch (e) { return null; }
            };
            const creator = await ask('creator/get_creator_channels', {
                context: studio.context,
                channelIds: [channelId],
                mask: {
                    channelId: true, title: true,
                    thumbnailDetails: { all: true },
                    metric: { subscriberCount: true, viewCount: true, videoCount: true },
                    channelHandle: true
                }
            });
            const rawChannel = creator && Array.isArray(creator.channels) ? creator.channels[0] : null;
            if (rawChannel) {
                const thumbs = rawChannel.thumbnailDetails && rawChannel.thumbnailDetails.thumbnails;
                detail = {
                    id: text(rawChannel.channelId, 200) || channelId,
                    title: textNode(rawChannel.title) || null,
                    handle: text(rawChannel.channelHandle, 200) || null,
                    thumbnail: Array.isArray(thumbs) && thumbs.length && thumbs[thumbs.length - 1].url
                        ? text(thumbs[thumbs.length - 1].url, 600) : null,
                    subscribers: (rawChannel.metric && rawChannel.metric.subscriberCount) || null,
                    views: (rawChannel.metric && rawChannel.metric.viewCount) || null,
                    videoCount: (rawChannel.metric && rawChannel.metric.videoCount) || null
                };
            }
            const page = await ask('channel_edit/get_channel_page_settings', { context: studio.context, externalChannelId: channelId });
            const pageData = page && page.channelPageSettingsData;
            if (pageData) {
                settings = {
                    description: textNode(pageData.description) || null,
                    keywords: textNode(pageData.keywords) || null,
                    banner: pageData.banner && pageData.banner.fifeUrl ? text(pageData.banner.fifeUrl, 600) : null
                };
            }
            const list = await ask('creator/list_creator_videos', {
                context: studio.context,
                filter: { channelIdIs: { value: channelId } },
                pageSize: 100,
                mask: {
                    videoId: true, title: true, lengthSeconds: true, watchUrl: true,
                    visibilitySetting: true, scheduledPublishingDetails: { all: true },
                    thumbnailDetails: { all: true }
                }
            });
            videos = (list && Array.isArray(list.videos) ? list.videos : []).slice(0, 100).map((v) => {
                const thumbs = v.thumbnailDetails && v.thumbnailDetails.thumbnails;
                return {
                    id: text(v.videoId, 200),
                    title: textNode(v.title) || '',
                    lengthSeconds: Number(v.lengthSeconds || 0) || 0,
                    visibility: v.visibilitySetting || null,
                    url: text(v.watchUrl, 600) || (v.videoId ? `${ORIGIN}/watch?v=${v.videoId}` : null),
                    thumbnail: Array.isArray(thumbs) && thumbs.length && thumbs[thumbs.length - 1].url
                        ? text(thumbs[thumbs.length - 1].url, 600) : null
                };
            }).filter((v) => v.id);
            if (!creator) notes.push('Creator channel details were unavailable.');
            if (!pageData) notes.push('Channel settings were unavailable.');
            if (!list) notes.push('Video list was unavailable.');
        } else {
            notes.push('Studio session could not be opened for extended info.');
        }
        const pub = await innertube(boot, 'browse', { context: boot.context, browseId: channelId });
        if (pub.ok) {
            const meta = pub.json && pub.json.metadata && pub.json.metadata.channelMetadataRenderer;
            if (meta) publicInfoResult = { title: textNode(meta.title) || null, description: textNode(meta.description) || null };
        }
    }
    const primary = channels.find((c) => c.id === channelId) || channels[0] || null;
    const channel = {
        ...(primary || {}),
        id: (detail && detail.id) || (primary && primary.id) || channelId,
        title: (detail && detail.title) || (publicInfoResult && publicInfoResult.title) || (primary && primary.name) || null,
        name: (primary && primary.name) || (detail && detail.title) || null,
        handle: (detail && detail.handle) || (primary && primary.handle) || null,
        thumbnail: (detail && detail.thumbnail) || (primary && primary.thumbnail) || null,
        subscribers: detail && detail.subscribers,
        views: detail && detail.views,
        videoCount: detail && detail.videoCount,
        description: (settings && settings.description) || (publicInfoResult && publicInfoResult.description) || null
    };
    const warning = channels.length
        ? `Network-only read from YouTube's account menu and Studio endpoints.${notes.length ? ' ' + notes.join(' ') : ''}`
        : 'YouTube returned no channels in the account menu. Reconnect this Gmail account or check its YouTube access.';
    const result = {
        ok: true,
        email,
        destinationId,
        channel,
        channels,
        analytics: null,
        settings,
        videos,
        warning,
        updatedAt: new Date().toISOString()
    };
    const updatedRegistry = loadRegistry();
    const target = updatedRegistry.accounts[destinationId] || {};
    const forgotten = Array.isArray(target.forgottenChannelIds) ? target.forgottenChannelIds : [];
    target.channels = channels.filter((c) => c && c.id && !forgotten.includes(c.id));
    target.info = result;
    target.updatedAt = result.updatedAt;
    updatedRegistry.accounts[destinationId] = target;
    saveRegistry(updatedRegistry);
    emit('ytc-event', { type: 'info', destinationId, channelId: channel.id });
    return result;
}

function getUploads(payload) {
    const input = payload || {};
    const queue = publisher.getQueue();
    const items = Array.isArray(queue.items) ? queue.items : [];
    const destinationId = text(input.destinationId, 96);
    const registry = loadRegistry();
    // Without an explicit account, show every saved network upload so history
    // survives reloads and an active-account change.
    const records = destinationId
        ? [registry.accounts[destinationId]]
        : Object.keys(registry.accounts).map((id) => registry.accounts[id]);
    const network = [];
    records.forEach((record) => {
        if (!record || !Array.isArray(record.uploads)) return;
        record.uploads.forEach((u) => {
            if (!u) return;
            network.push({
                id: u.id,
                videoId: u.videoId,
                title: u.title,
                description: u.description,
                privacy: u.privacy,
                channelId: u.channelId,
                url: u.url,
                state: u.state,
                source: u.source,
                warning: u.warning || null,
                verified: !!u.verified,
                createdAt: u.createdAt
            });
        });
    });
    return {
        ok: true,
        uploads: [
            ...network,
            ...items.filter((item) => !destinationId || item.destinationId === destinationId)
        ]
    };
}

function queueUpload(payload) {
    const input = payload || {};
    const metadata = input.metadata && typeof input.metadata === 'object' ? input.metadata : {};
    if (!text(input.jobId, 200)) return fail('Choose a finished video to upload.', 'missing-job');
    if (!text(input.destinationId, 96)) return fail('Choose the Gmail account that owns this channel.', 'missing-account');
    const result = publisher.publish({
        jobId: input.jobId,
        destinationId: input.destinationId,
        scheduledAt: input.scheduledAt || null,
        metadata: {
            ...metadata,
            channelId: text(input.channelId || metadata.channelId, 200) || null
        }
    });
    if (!result.ok) return result;
    emit('ytc-event', {
        type: 'upload',
        destinationId: input.destinationId,
        channelId: input.channelId || metadata.channelId || null,
        queueId: result.queueItem && result.queueItem.id
    });
    return result;
}

function forgetChannel(payload) {
    const input = payload || {};
    const registry = loadRegistry();
    const destinationId = text(input.destinationId, 96);
    const id = text(input.channelId, 200);
    const record = registry.accounts[destinationId];
    if (!record || !id) return { ok: true, removed: false };
    const before = record.channels.length;
    record.channels = record.channels.filter((c) => c.id !== id);
    // getInfo() rebuilds channels from YouTube; remember the removal so a
    // refresh cannot silently restore the channel the user forgot.
    record.forgottenChannelIds = Array.isArray(record.forgottenChannelIds) ? record.forgottenChannelIds : [];
    if (!record.forgottenChannelIds.includes(id)) record.forgottenChannelIds.push(id);
    record.updatedAt = new Date().toISOString();
    registry.accounts[destinationId] = record;
    saveRegistry(registry);
    emit('ytc-event', { type: 'channel-removed', destinationId, channelId: id });
    return { ok: true, removed: record.channels.length !== before };
}

/* ------------------------------------------------------------------ */
/* Session sign-in and channel creation                                 */
/* ------------------------------------------------------------------ */

function sessionStatus(payload) {
    const input = payload || {};
    let email = normalizeEmail(input.email);
    if (!email && input.destinationId) {
        const stored = loadRegistry().accounts[text(input.destinationId, 96)];
        email = normalizeEmail(stored && stored.email);
    }
    if (!email) return fail('Choose a Gmail account first.', 'missing-email');
    const sessions = loadSessions();
    // A network-only Gmail uses the session saved by Connect Gmail. No second
    // creator-session sign-in is needed for channel creation or info.
    const network = sessions[networkSessionKey(email)];
    const record = network || sessions[sessionKey(email)];
    return {
        ok: true,
        email,
        authMode: network ? 'network' : 'session',
        connected: !!(record && Array.isArray(record.cookies) && record.cookies.length),
        connectedAt: record ? text(record.connectedAt, 40) || null : null
    };
}

async function connectSession(payload) {
    const email = normalizeEmail(payload && payload.email);
    if (!email) return fail('Choose a Gmail account first.', 'missing-email');
    if (!safeStorage()) return fail('Secure storage is unavailable, so the session cannot be saved.', 'no-safe-storage');
    const electron = electronModule();
    if (!electron || !electron.BrowserWindow || !electron.session) {
        return fail('Sign-in requires the desktop app.', 'no-browser-window');
    }

    const partition = partitionFor(email);
    await new Promise((resolve) => {
        let done = false;
        const finish = () => { if (!done) { done = true; resolve(); } };
        const win = new electron.BrowserWindow({
            title: 'Sign in to YouTube',
            width: 1100,
            height: 760,
            show: true,
            webPreferences: {
                partition,
                nodeIntegration: false,
                contextIsolation: true,
                sandbox: true
            }
        });
        const timer = setTimeout(() => {
            try { if (!win.isDestroyed()) win.close(); } catch (e) { /* already gone */ }
            finish();
        }, SIGNIN_TIMEOUT_MS);
        win.on('closed', () => { clearTimeout(timer); finish(); });
        // Connect-only sign-in: never continue to Studio, which immediately
        // opens the "create a channel" flow for accounts without a channel.
        const signinUrl = 'https://accounts.google.com/ServiceLogin?service=youtube&continue=' +
            encodeURIComponent('https://www.youtube.com/');
        win.loadURL(signinUrl).catch(() => {
            clearTimeout(timer);
            try { if (!win.isDestroyed()) win.close(); } catch (e) { /* already gone */ }
            finish();
        });
    });

    let cookies;
    try {
        cookies = await electron.session.fromPartition(partition).cookies.get({});
    } catch (e) {
        return fail('The YouTube session could not be read.', 'session-read-failed');
    }
    // Keep the complete YouTube-domain cookie set. The reference workspace
    // proved that SID/SAPISID alone are not enough: SIDCC, LOGIN_INFO,
    // VISITOR_INFO1_LIVE and the __Secure-*-SIDTS cookies are part of the
    // same signed-in session and their absence makes raw Innertube calls
    // report LOGGED_IN=false / session-expired even while the browser is in.
    const youtubeCookies = cookies.map(normalizeCookie).filter(Boolean);
    if (!youtubeCookies.some((c) => c.name === 'SID') ||
        !youtubeCookies.some((c) => c.name === 'SAPISID' || c.name === '__Secure-3PAPISID')) {
        return fail('Sign-in was not completed. A YouTube SID and SAPISID are required.', 'session-incomplete');
    }
    const sessions = loadSessions();
    sessions[sessionKey(email)] = { cookies: youtubeCookies, connectedAt: new Date().toISOString() };
    try {
        saveSessions(sessions);
    } catch (e) {
        return fail('The session could not be saved securely.', 'storage-failed');
    }
    emit('ytc-event', { type: 'session', email, connected: true });
    return { ok: true, email, connected: true };
}

async function disconnectSession(payload) {
    const email = normalizeEmail(payload && payload.email);
    if (!email) return fail('Choose a Gmail account first.', 'missing-email');
    const sessions = loadSessions();
    delete sessions[sessionKey(email)];
    try { saveSessions(sessions); } catch (e) {
        return fail('The session could not be removed from secure storage.', 'storage-failed');
    }
    const electron = electronModule();
    try {
        if (electron && electron.session) {
            await electron.session.fromPartition(partitionFor(email)).clearStorageData();
        }
    } catch (e) { /* best effort */ }
    emit('ytc-event', { type: 'session', email, connected: false });
    return { ok: true, email, connected: false };
}

async function connectNetworkAccount() {
    if (networkConnectInFlight) return fail('A YouTube sign-in window is already open.', 'connect-in-progress');
    networkConnectInFlight = true;
    try { return await connectNetworkAccountInner(); }
    finally { networkConnectInFlight = false; }
}

// Shared by the interactive Connect Gmail flow and the saved-cookie recovery
// flow: persist one verified YouTube identity and its registry row.
async function persistNetworkIdentity(youtubeCookies, options = {}) {
    // Legacy callers passed a plain expected-email string. New callers pass
    // { expectedEmail, discovered } so identity can come from Gmail's own page.
    const opts = typeof options === 'string' ? { expectedEmail: options } : (options || {});
    const boot = await bootstrapFromCookies(youtubeCookies);
    if (!boot.ok) return boot;
    const menu = await innertube(boot, 'account/account_menu', { context: boot.context });
    if (!menu.ok) return menu;
    const header = findFirst(menu.json, 'activeAccountHeaderRenderer') || {};
    const menuEmail = normalizeEmail(textNode(header.email));
    // A conflict between two first-party identity sources is fatal even when
    // the caller supplied a target. Otherwise a targeted refresh could save
    // the shared browser's cookies under the wrong Gmail's session key.
    if (opts.discovered && opts.discovered.ok === false && opts.discovered.code === 'identity-conflict') {
        return fail('Gmail reported conflicting signed-in addresses. Nothing was saved.', 'identity-conflict');
    }
    const discovered = opts.discovered && opts.discovered.ok && opts.discovered.email
        ? normalizeEmail(opts.discovered.email) : '';
    const expected = normalizeEmail(opts.expectedEmail);
    // Never rank these sources or guess from registry row count. If two
    // independent sources disagree, fail closed before any storage write.
    const candidates = Array.from(new Set([menuEmail, discovered, expected].filter(Boolean)));
    if (candidates.length > 1) {
        return fail(`The signed-in Gmail identity is ambiguous (${candidates.join(', ')}). Nothing was saved.`,
            'identity-conflict');
    }
    const email = candidates[0] || '';
    if (!email || !email.includes('@')) {
        return fail('YouTube did not disclose the signed-in Gmail address.', 'no-account-email');
    }

    // Verify both storage writes before reporting success. A saved browser
    // sign-in with no registry row was the original "added but not showing"
    // failure; this makes any partial write an explicit error the UI reports.
    const sessions = loadSessions();
    sessions[networkSessionKey(email)] = { cookies: youtubeCookies, connectedAt: new Date().toISOString() };
    try {
        saveSessions(sessions);
    } catch (e) {
        return fail('The session could not be saved securely.', 'storage-failed');
    }

    const id = `gmail-${sessionKey(email)}`;
    const registry = loadRegistry();
    const record = registry.accounts[id] || {};
    const discoveredName = opts.discovered && opts.discovered.name ? text(opts.discovered.name, 200) : '';
    const name = textNode(header.accountName) || text(record.name, 200) || discoveredName || email;
    registry.accounts[id] = {
        ...record,
        email,
        name,
        authMode: 'network',
        channels: Array.isArray(record.channels) ? record.channels : [],
        info: record.info || null,
        uploads: Array.isArray(record.uploads) ? record.uploads : [],
        forgottenChannelIds: Array.isArray(record.forgottenChannelIds) ? record.forgottenChannelIds : [],
        updatedAt: new Date().toISOString()
    };
    try { saveRegistry(registry); }
    catch (e) { return fail('The Gmail account could not be saved locally.', 'storage-failed'); }
    emit('ytc-event', { type: 'account', destinationId: id, email });
    return { ok: true, email, name, destinationId: id, connected: true };
}

async function connectNetworkAccountInner() {
    if (!safeStorage()) return fail('Secure storage is unavailable, so the session cannot be saved.', 'no-safe-storage');
    const electron = electronModule();
    if (!electron || !electron.BrowserWindow || !electron.session) {
        return fail('Sign-in requires the desktop app.', 'no-browser-window');
    }

    const partition = 'persist:ytc-network-connect';
    // Clear the shared interactive partition so each call starts at the account chooser,
    // preventing a stale login from silently adding the previous Gmail again.
    try { await electron.session.fromPartition(partition).clearStorageData(); }
    catch (e) { /* best effort: the sign-in window still uses this partition */ }
    await new Promise((resolve) => {
        let done = false;
        const finish = () => { if (!done) { done = true; resolve(); } };
        const win = new electron.BrowserWindow({
            title: 'Sign in to YouTube',
            width: 1100,
            height: 760,
            show: true,
            webPreferences: {
                partition,
                nodeIntegration: false,
                contextIsolation: true,
                sandbox: true
            }
        });
        const timer = setTimeout(() => {
            try { if (!win.isDestroyed()) win.close(); } catch (e) { /* already gone */ }
            finish();
        }, SIGNIN_TIMEOUT_MS);
        win.on('closed', () => { clearTimeout(timer); finish(); });
        // Connect-only sign-in: never continue to Studio, which immediately
        // opens the "create a channel" flow for accounts without a channel.
        const signinUrl = 'https://accounts.google.com/ServiceLogin?service=youtube&continue=' +
            encodeURIComponent('https://www.youtube.com/');
        win.loadURL(signinUrl).catch(() => {
            clearTimeout(timer);
            try { if (!win.isDestroyed()) win.close(); } catch (e) { /* already gone */ }
            finish();
        });
    });

    let cookies;
    try {
        cookies = await electron.session.fromPartition(partition).cookies.get({});
    } catch (e) {
        return fail('The YouTube session could not be read.', 'session-read-failed');
    }
    // Keep the complete YouTube-domain cookie set. The reference workspace
    // proved that SID/SAPISID alone are not enough: SIDCC, LOGIN_INFO,
    // VISITOR_INFO1_LIVE and the __Secure-*-SIDTS cookies are part of the
    // same signed-in session and their absence makes raw Innertube calls
    // report LOGGED_IN=false / session-expired even while the browser is in.
    const youtubeCookies = cookies.map(normalizeCookie).filter(Boolean);
    if (!youtubeCookies.some((c) => c.name === 'SID') ||
        !youtubeCookies.some((c) => c.name === 'SAPISID' || c.name === '__Secure-3PAPISID')) {
        return fail('Sign-in was not completed. A YouTube SID and SAPISID are required.', 'session-incomplete');
    }

    // YouTube's account menu no longer discloses the signed-in address. Read
    // it from Gmail's own first-party page before saving, so every added Gmail
    // gets its own registry row even when several Gmails are already saved.
    const discovered = await readSignedInGmailFromPartition(partition);
    return persistNetworkIdentity(youtubeCookies, { discovered });
}

// Open Gmail in the SAME partition used by network-only YouTube calls. This
// is the app's equivalent of the reference's visible profile sign-in: it
// refreshes the full browser session (not just cookies) before capturing the
// reauth proof used by the upload mutation.
async function openNetworkGmail(payload = {}) {
    if (networkConnectInFlight) return fail('A Google sign-in window is already open.', 'connect-in-progress');
    if (!safeStorage()) return fail('Secure storage is unavailable, so the session cannot be saved.', 'no-safe-storage');
    const electron = electronModule();
    if (!electron || !electron.BrowserWindow || !electron.session) {
        return fail('Opening Gmail requires the desktop app.', 'no-browser-window');
    }
    // An explicit target lets the UI refresh one Gmail row while several are
    // saved. With no target (legacy harnesses), identity comes from the Gmail
    // window itself; no row-count guess is allowed.
    const explicitTarget = resolveNetworkTarget(payload);
    if (payload && (payload.destinationId || payload.email) && !explicitTarget.ok) return explicitTarget;
    networkConnectInFlight = true;
    try {
        const partition = 'persist:ytc-network-connect';
        const discovered = await new Promise(async (resolve) => {
            let done = false;
            let found = { ok: false, code: 'no-email' };
            const finish = async () => {
                if (done) return;
                done = true;
                clearTimeout(timer);
                // The window can close between passive polls. Take one final
                // identity read here so a fast close cannot erase a conflict.
                if (!found.ok || found.code === 'no-email') {
                    try {
                        const identity = await readGmailIdentity(win);
                        if (identity.ok || identity.code === 'identity-conflict') found = identity;
                    } catch (e) { /* keep the last observed identity */ }
                }
                try { if (win && !win.isDestroyed()) win.close(); } catch (e) { /* already gone */ }
                resolve(found);
            };
            let win = null;
            const timer = setTimeout(() => finish(), SIGNIN_TIMEOUT_MS);
            try {
                win = new electron.BrowserWindow({
                    title: 'Refresh Gmail',
                    width: 1100,
                    height: 760,
                    show: true,
                    webPreferences: { partition, nodeIntegration: false, contextIsolation: true, sandbox: true }
                });
                if (win.webContents && typeof win.webContents.on === 'function') {
                    win.webContents.on('did-finish-load', async () => {
                        const identity = await readGmailIdentity(win);
                        if (identity.ok || identity.code === 'identity-conflict') found = identity;
                    });
                }
                win.on('closed', () => { clearTimeout(timer); finish(); });
                await win.loadURL('https://gmail.com/');
                // A visible Gmail window is closed by the user after refresh.
                // Poll passively so a fast close still captures its identity.
                for (let i = 0; i < 40 && !done; i += 1) {
                    const identity = await readGmailIdentity(win);
                    if (identity.ok || identity.code === 'identity-conflict') found = identity;
                    if (!['pending', 'no-email'].includes(identity.code)) break;
                    await wait(300);
                }
            } catch (e) {
                found = { ok: false, code: 'browser-open-failed', error: text(e && e.message || e, 200) };
                finish();
            }
        });

        let cookies;
        try { cookies = await electron.session.fromPartition(partition).cookies.get({}); }
        catch (e) { return fail('The Gmail session could not be read.', 'session-read-failed'); }
        const youtubeCookies = cookies.map(normalizeCookie).filter(Boolean);
        if (!youtubeCookies.some((c) => c.name === 'SID') ||
            !youtubeCookies.some((c) => c.name === 'SAPISID' || c.name === '__Secure-3PAPISID')) {
            return fail('Gmail sign-in was not completed. A SID and SAPISID are required.', 'session-incomplete');
        }
        const result = await persistNetworkIdentity(youtubeCookies, {
            expectedEmail: explicitTarget.ok ? explicitTarget.email : '',
            discovered
        });
        if (result.ok === false) return result;
        const proof = await captureNetworkProof();
        if (proof.ok) {
            const sessions = loadSessions();
            const key = networkSessionKey(result.email);
            sessions[key] = { ...(sessions[key] || {}), ...proof, capturedAt: new Date().toISOString() };
            try { saveSessions(sessions); } catch (e) { /* proof still usable in memory */ }
        }
        return result;
    } finally {
        networkConnectInFlight = false;
    }
}

// Open YouTube for one saved Gmail in a dedicated first-party partition. This
// prevents the shared refresh partition's last signed-in Gmail from leaking
// into an older Gmail's browser window. Saved cookies are app-owned state,
// not an external cookie file, and no browser automation is used.
async function openNetworkYouTube(payload) {
    const target = resolveNetworkTarget(payload);
    if (!target.ok) return target;
    const electron = electronModule();
    if (!electron || !electron.BrowserWindow || !electron.session) {
        return fail('Opening YouTube requires the desktop app.', 'no-browser-window');
    }
    const sessions = loadSessions();
    const saved = sessions[networkSessionKey(target.email)];
    const cookies = saved && Array.isArray(saved.cookies) ? saved.cookies : [];
    if (!cookies.some((c) => c && c.name === 'SID') ||
        !cookies.some((c) => c && (c.name === 'SAPISID' || c.name === '__Secure-3PAPISID'))) {
        return fail('This Gmail has no saved YouTube session. Reconnect it first.', 'no-saved-session');
    }
    const partition = openPartitionFor(target.email);
    const restored = await restoreCookiesIntoPartition(electron, partition, cookies);
    if (!restored.ok) return restored;
    const url = 'https://www.youtube.com/';
    try {
        const win = new electron.BrowserWindow({
            title: `YouTube — ${text(target.record.name || target.email, 120)}`,
            width: 1280,
            height: 900,
            show: true,
            webPreferences: { partition, nodeIntegration: false, contextIsolation: true, sandbox: true }
        });
        win.loadURL(url).catch(() => {});
    } catch (e) {
        return fail(`The YouTube browser could not be opened: ${(e && e.message) || 'unknown error'}`,
            'browser-open-failed');
    }
    emit('ytc-event', { type: 'network-youtube-open', destinationId: target.id, email: target.email });
    return { ok: true, url, email: target.email, destinationId: target.id, partition, cookieCount: restored.restored };
}

// Open the live Studio session for one saved channel in that Gmail's own
// first-party partition. Channel-level Open must never fall back to the
// unrelated Google Flow/Gemini profile or to another Gmail's browser session.
async function openNetworkChannel(payload) {
    const input = payload || {};
    const target = resolveNetworkTarget(input);
    if (!target.ok) return target;
    const channels = Array.isArray(target.record.channels) ? target.record.channels : [];
    const wanted = text(input.channelId, 200);
    const channel = (wanted && channels.find((c) => c && c.id === wanted)) ||
        channels.find((c) => c && c.id && c.source === 'network') || channels.find((c) => c && c.id);
    if (!channel || !channel.id) return fail('This Gmail has no saved channel to open.', 'missing-channel');
    const electron = electronModule();
    if (!electron || !electron.BrowserWindow || !electron.session) {
        return fail('Opening a channel requires the desktop app.', 'no-browser-window');
    }
    const sessions = loadSessions();
    const saved = sessions[networkSessionKey(target.email)];
    const cookies = saved && Array.isArray(saved.cookies) ? saved.cookies : [];
    if (!cookies.some((c) => c && c.name === 'SID') ||
        !cookies.some((c) => c && (c.name === 'SAPISID' || c.name === '__Secure-3PAPISID'))) {
        return fail('This Gmail has no saved YouTube session. Reconnect it first.', 'no-saved-session');
    }
    const partition = openPartitionFor(target.email);
    const restored = await restoreCookiesIntoPartition(electron, partition, cookies);
    if (!restored.ok) return restored;
    const url = `${STUDIO_ORIGIN}/channel/${encodeURIComponent(channel.id)}/videos`;
    try {
        const win = new electron.BrowserWindow({
            title: `YouTube Studio — ${text(channel.name || channel.title || channel.id, 120)}`,
            width: 1280,
            height: 900,
            show: true,
            webPreferences: { partition, nodeIntegration: false, contextIsolation: true, sandbox: true }
        });
        win.loadURL(url).catch(() => {});
    } catch (e) {
        return fail(`The channel browser could not be opened: ${(e && e.message) || 'unknown error'}`, 'browser-open-failed');
    }
    emit('ytc-event', { type: 'network-channel-open', destinationId: target.id, email: target.email, channelId: channel.id });
    return { ok: true, url, email: target.email, channelId: channel.id, channelName: channel.name || channel.title || '' };
}

async function disconnectNetworkAccount(payload) {
    const input = payload || {};
    const id = text(input.destinationId, 96);
    const registry = loadRegistry();
    const record = id ? registry.accounts[id] : null;
    // OAuth destinations own a different disconnect flow. Never let a network
    // disconnect remove their registry row even when the emails match.
    if (record && record.authMode !== 'network') {
        return fail('Use the OAuth disconnect flow for this account.', 'not-network-account');
    }
    // The stored network row is authoritative for its own session key; a
    // caller-supplied email must never redirect deletion to another account.
    const email = normalizeEmail((record && record.email) || input.email);
    let actualId = id || null;
    if (!actualId && email) {
        actualId = Object.keys(registry.accounts).find((key) => {
            const candidate = registry.accounts[key];
            return candidate && candidate.authMode === 'network' &&
                normalizeEmail(candidate.email) === email;
        }) || null;
    }
    if (!actualId && !email) return fail('Choose a Gmail account first.', 'missing-account');
    if (actualId && (!registry.accounts[actualId] || registry.accounts[actualId].authMode !== 'network')) {
        return fail('Use the OAuth disconnect flow for this account.', 'not-network-account');
    }
    // Disconnect revokes only the session. Keep the saved Gmail row (and its
    // channels/uploads/info) so reconnecting restores the user's history.
    if (actualId && registry.accounts[actualId]) {
        const kept = registry.accounts[actualId];
        kept.authMode = 'network';
        kept.updatedAt = new Date().toISOString();
        registry.accounts[actualId] = kept;
    }
    try { saveRegistry(registry); }
    catch (e) { return fail('The Gmail account could not be removed from local storage.', 'storage-failed'); }
    if (email) {
        const sessions = loadSessions();
        // Only remove the network-only session. The creator session uses the
        // unsuffixed key and must survive for channel creation / info calls.
        delete sessions[networkSessionKey(email)];
        try { saveSessions(sessions); }
        catch (e) { return fail('The YouTube session could not be removed from secure storage.', 'storage-failed'); }
        const electron = electronModule();
        try {
            if (electron && electron.session) {
                await electron.session.fromPartition('persist:ytc-network-connect').clearStorageData();
            }
        } catch (e) { /* best effort */ }
    }
    emit('ytc-event', { type: 'account', destinationId: actualId || null, email, connected: false });
    return { ok: true, destinationId: actualId || null, email, connected: false };
}

// Recover the common case where a YouTube sign-in exists in the shared network
// partition but the Connect Gmail call was interrupted before the registry row
// and encrypted session were written.
async function recoverNetworkAccount() {
    if (!safeStorage()) return fail('Secure storage is unavailable, so the session cannot be saved.', 'no-safe-storage');
    const electron = electronModule();
    if (!electron || !electron.session) return fail('Sign-in requires the desktop app.', 'no-browser-window');
    let cookies;
    try {
        cookies = await electron.session.fromPartition('persist:ytc-network-connect').cookies.get({});
    } catch (e) {
        return fail('The YouTube session could not be read.', 'session-read-failed');
    }
    // Keep the complete YouTube-domain cookie set. The reference workspace
    // proved that SID/SAPISID alone are not enough: SIDCC, LOGIN_INFO,
    // VISITOR_INFO1_LIVE and the __Secure-*-SIDTS cookies are part of the
    // same signed-in session and their absence makes raw Innertube calls
    // report LOGGED_IN=false / session-expired even while the browser is in.
    const youtubeCookies = cookies.map(normalizeCookie).filter(Boolean);
    if (!youtubeCookies.some((c) => c.name === 'SID') ||
        !youtubeCookies.some((c) => c.name === 'SAPISID' || c.name === '__Secure-3PAPISID')) {
        return fail('No saved YouTube sign-in was found. Connect Gmail first.', 'no-saved-session');
    }
    const discovered = await readSignedInGmailFromPartition('persist:ytc-network-connect');
    return persistNetworkIdentity(youtubeCookies, { discovered });
}

function renameNetworkAccount(payload) {
    const input = payload || {};
    const id = text(input.destinationId, 96);
    const rawName = input.name === undefined || input.name === null ? '' : String(input.name);
    const name = text(rawName, 80);
    if (!id) return fail('Choose a Gmail account first.', 'missing-account');
    if (!name || rawName.trim().length > 80) return fail('Enter a name between 1 and 80 characters.', 'invalid-name');
    const registry = loadRegistry();
    const record = id ? registry.accounts[id] : null;
    if (!record || record.authMode !== 'network') {
        return fail('Only a saved Gmail account can be renamed here.', 'not-network-account');
    }
    record.name = name;
    record.updatedAt = new Date().toISOString();
    saveRegistry(registry);
    emit('ytc-event', { type: 'account', destinationId: id, email: record.email, name });
    return { ok: true, destinationId: id, name, email: record.email };
}

function bootFromCfg(email, cookies, base, cfg) {
    const authorization = sapisidHash(cookies, undefined, base);
    if (!authorization) return fail('The saved session has no SAPISID. Reconnect this Gmail.', 'session-invalid');
    if (!cfg || !cfg.INNERTUBE_API_KEY) return fail('YouTube did not expose its API key. Try again later.', 'no-api-key');
    const loggedIn = cfg.LOGGED_IN === true || cfg.LOGGED_IN === 'true';
    if (!loggedIn) return fail('The YouTube session expired. Reconnect this Gmail.', 'session-expired');
    const globalHeaders = {};
    Object.keys(WEB_HEADER_MAP).forEach((header) => {
        const value = cfg[WEB_HEADER_MAP[header]];
        if (value !== undefined && value !== null && value !== '') globalHeaders[header] = String(value);
    });
    return {
        ok: true,
        email: normalizeEmail(email),
        cookies,
        authorization,
        origin: base,
        globalHeaders,
        channelId: text(cfg.CHANNEL_ID, 200) || null,
        delegatedSessionId: text(cfg.DELEGATED_SESSION_ID, 200) || text(cfg.USER_SESSION_ID, 200) || '',
        apiKey: text(cfg.INNERTUBE_API_KEY, 200),
        version: text(cfg.INNERTUBE_CLIENT_VERSION, 100) || '2.20260101.00.00',
        context: cfg.INNERTUBE_CONTEXT && typeof cfg.INNERTUBE_CONTEXT === 'object' ? cfg.INNERTUBE_CONTEXT : {},
        visitor: text(cfg.VISITOR_DATA, 200) || '',
        authuser: String(cfg.SESSION_INDEX === undefined || cfg.SESSION_INDEX === null ? 0 : cfg.SESSION_INDEX)
    };
}

function bootFromHtml(email, cookies, base, html) {
    return bootFromCfg(email, cookies, base, parseYtcfg(html || ''));
}

async function bootstrap(email, cookieOverride, keyFor = sessionKey, origin = ORIGIN, channelId = '') {
    const normalized = normalizeEmail(email);
    const base = origin || ORIGIN;
    // A Studio root page can omit CHANNEL_ID / DELEGATED_SESSION_ID for a
    // newly created brand account. Upload mutations are channel-scoped, so
    // bootstrap from the target channel page whenever an id is available.
    // Studio channel routes require an explicit session index; without it
    // YouTube returns HTTP 403 for a valid signed-in session.
    const target = channelId
        ? `${base}/channel/${encodeURIComponent(text(channelId, 200))}/videos?authuser=0`
        : `${base}/`;
    let cookies = cookieOverride;
    if (!Array.isArray(cookies) || !cookies.length) {
        const sessions = loadSessions();
        const record = sessions[keyFor(normalized)];
        if (!record || !Array.isArray(record.cookies) || !record.cookies.length) {
            return fail('Connect this Gmail to YouTube first.', 'session-required');
        }
        cookies = record.cookies;
    }
    const res = await requestFollow(target, 'GET', {
        'user-agent': UA,
        accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'accept-language': 'en-US,en;q=0.9',
        cookie: cookieHeader(cookies),
        'sec-fetch-dest': 'document',
        'sec-fetch-mode': 'navigate',
        'sec-fetch-site': 'none'
    });
    if (!res.status || res.status !== 200) return fail(`YouTube returned HTTP ${res.status || 0}.`, 'bootstrap-failed');
    return bootFromHtml(normalized, cookies, base, res.raw.toString('utf8'));
}

async function bootstrapFromCookies(cookies) {
    return bootstrap('', cookies);
}

// Network-only Gmail accounts are signed in once by Connect Gmail and stored
// under the network session key. Channel creation/handle validation must reuse
// that same session instead of opening a second "creator session" sign-in.
// The legacy unsuffixed key stays as a fallback for pre-existing accounts.
async function bootstrapForNetworkAccount(email) {
    const normalized = normalizeEmail(email);
    const primary = await bootstrap(normalized, null, networkSessionKey);
    if (primary.ok) return primary;
    return bootstrap(normalized);
}

// Studio exposes the Innertube key, delegation context and channel id needed
// by upload/createvideo. It uses the same YouTube-only network session.
async function bootstrapNetworkStudio(email, channelId = '') {
    const normalized = normalizeEmail(email);
    // Prefer the channel page because it exposes the correct channel-scoped
    // delegation for brand accounts. Some channels still reject that raw
    // route, so fall back to the Studio root before using the legacy key.
    const attempts = [
        [networkSessionKey, channelId, 'network', 'channel'],
        [networkSessionKey, '', 'network', 'root'],
        [sessionKey, channelId, 'legacy', 'channel'],
        [sessionKey, '', 'legacy', 'root']
    ];
    let primary = null;
    const bootAttempts = [];
    for (const [keyFor, targetChannel, source, target] of attempts) {
        const result = await bootstrap(normalized, null, keyFor, STUDIO_ORIGIN, targetChannel);
        bootAttempts.push({
            source,
            target,
            ok: !!result.ok,
            status: result.status || 0,
            code: result.code || '',
            error: result.error || ''
        });
        if (result.ok) {
            return { ...result, bootSource: source, bootTarget: target, bootAttempts };
        }
        if (!primary) primary = result;
    }
    // Preserve the first real network-session error instead of masking it
    // with a legacy key's generic "session-required".
    return primary
        ? { ...primary, bootAttempts }
        : { ...fail('Studio bootstrap failed.', 'bootstrap-failed'), bootAttempts };
}

function sessionHeaders(boot, referer) {
    return Object.assign({}, boot.globalHeaders || {}, {
        accept: '*/*',
        'accept-language': 'en-US,en;q=0.9',
        'content-type': 'application/json',
        cookie: cookieHeader(boot.cookies),
        origin: boot.origin || ORIGIN,
        referer: referer || `${boot.origin || ORIGIN}/`,
        'user-agent': UA,
        'x-youtube-client-name': (boot.globalHeaders && boot.globalHeaders['x-youtube-client-name']) || '1',
        'x-youtube-client-version': (boot.globalHeaders && boot.globalHeaders['x-youtube-client-version']) || boot.version,
        'x-goog-visitor-id': (boot.globalHeaders && boot.globalHeaders['x-goog-visitor-id']) || boot.visitor,
        'x-goog-authuser': (boot.globalHeaders && boot.globalHeaders['x-goog-authuser']) || boot.authuser,
        'x-origin': boot.origin || ORIGIN,
        authorization: boot.authorization,
        'sec-fetch-dest': 'empty',
        'sec-fetch-mode': 'cors',
        'sec-fetch-site': 'same-origin'
    });
}

// Channel creation follows the reference web dialog's header shape. In
// particular it does NOT send Studio delegation/page headers, which can alter
// the authenticated context for a one-time channelCreationToken.
function creationHeaders(boot) {
    const base = boot.origin || ORIGIN;
    return {
        accept: '*/*',
        'accept-language': 'en-US,en;q=0.9',
        'content-type': 'application/json',
        cookie: cookieHeader(boot.cookies),
        origin: base,
        referer: `${base}/`,
        'user-agent': UA,
        'x-youtube-client-name': '1',
        'x-youtube-client-version': boot.version || '',
        'x-goog-visitor-id': boot.visitor || '',
        'x-goog-authuser': boot.authuser || '0',
        'x-origin': base,
        authorization: sapisidHash(boot.cookies, undefined, base) || boot.authorization,
        'sec-fetch-dest': 'empty',
        'sec-fetch-mode': 'cors',
        'sec-fetch-site': 'same-origin'
    };
}

async function innertube(boot, endpoint, payload, headers = null) {
    const url = `${boot.origin || ORIGIN}/youtubei/v1/${endpoint}?prettyPrint=false&key=${encodeURIComponent(boot.apiKey)}`;
    const res = await request(url, 'POST', headers || sessionHeaders(boot), Buffer.from(JSON.stringify(payload), 'utf8'));
    if (!res.status) return fail('YouTube did not answer. Check your connection.', 'network-failed');
    if (res.status === 401 || res.status === 403) {
        if (process.env.VIDPULSE_DEBUG) {
            const raw = res.raw ? res.raw.toString('utf8').slice(0, 600) : '';
            console.log('INNERTUBE_REJECT ' + JSON.stringify({ endpoint, status: res.status, raw }));
        }
        return fail('YouTube rejected this session. Reconnect this Gmail.', 'session-rejected');
    }
    if (res.status === 404) return fail('YouTube changed this endpoint. Try again later.', 'endpoint-missing');
    if (res.status === 429) return fail('YouTube rate-limited this request. Wait before retrying.', 'rate-limited');
    if (res.status >= 500) return fail('YouTube had a server error. Try again later.', 'server-error');
    return { ok: true, status: res.status, json: res.json && typeof res.json === 'object' ? res.json : {} };
}

function creationFormBody(context) {
    return { context, source: SOURCE_SWITCHER };
}

function validateHandleBody(context, handle, entityKey) {
    return {
        context,
        externalChannelId: '',
        channelHandleEntityKey: text(entityKey, 300) || null,
        handle: normalizeHandle(handle),
        handleEditSource: 'HANDLE_EDIT_SOURCE_WEB_CHANNEL_CREATION'
    };
}

function createChannelBody(context, token, name, handle) {
    return {
        context,
        channelCreationToken: text(token, 8000),
        source: SOURCE_SWITCHER,
        channelCreationType: CREATION_TYPE_SECONDARY,
        overrideChannelCreationParams: {
            name: text(name, 100),
            handle: text(handle, 60),
            identityForAllChannelCreationNameTag: TAG_NAME_CUSTOM,
            identityForAllChannelCreationHandleTag: TAG_HANDLE_CUSTOM,
            identityForAllChannelCreationAvatarTag: TAG_AVATAR_MONOGRAM
        }
    };
}

function normalizeHandle(value) {
    return text(value, 60).replace(/^@+/, '').toLowerCase().replace(/[^a-z0-9._-]/g, '');
}

// The reference web flow bootstraps once and keeps that exact Innertube
// context for the whole form -> handle -> create sequence. Allow callers to
// pass the already bootstrapped session so the one-time creation token stays
// bound to the same visitor/auth context.
async function getCreationForm(payload, suppliedBoot = null) {
    const boot = suppliedBoot && suppliedBoot.ok ? suppliedBoot : await bootstrapForNetworkAccount(payload && payload.email);
    if (!boot.ok) return boot;
    const result = await innertube(boot, 'channel/get_channel_creation_form', creationFormBody(boot.context), creationHeaders(boot));
    if (!result.ok) return result;
    const token = findFirst(result.json, 'channelCreationToken');
    const handleInput = findFirst(result.json, 'channelHandleInputRenderer') || {};
    const dialog = findFirst(result.json, 'channelCreationDialogRenderer') || {};
    if (!token) return fail('YouTube did not return a channel creation token.', 'no-token');
    return {
        ok: true,
        email: boot.email,
        token: text(token, 8000),
        entityKey: text(handleInput.channelHandleEntityKey, 300) || null,
        defaultHandle: text(handleInput.handle, 60) || null,
        defaultName: textNode(dialog.name) || null
    };
}

// Read-only support diagnostic. It performs the same form request but returns
// only response shape/messages; tokens, cookies, keys and authorization values
// are never included in the result.
function summarizeFormResponse(json) {
    const out = {
        topLevelKeys: [], keyPaths: [], rendererPaths: [], messages: [],
        texts: [], tokenPaths: [], hasToken: false
    };
    function walk(node, path, depth) {
        if (!node || typeof node !== 'object' || depth > 9 || out.keyPaths.length >= 240) return;
        if (Array.isArray(node)) {
            node.forEach((value, i) => walk(value, `${path}[${i}]`, depth + 1));
            return;
        }
        Object.keys(node).forEach((key) => {
            const nextPath = path ? `${path}.${key}` : key;
            const lower = key.toLowerCase();
            if (lower.includes('token')) {
                if (key === 'channelCreationToken' && typeof node[key] === 'string' && node[key].length) out.hasToken = true;
                out.tokenPaths.push(`${nextPath}:${typeof node[key] === 'string' ? 'len=' + node[key].length : typeof node[key]}`);
                return;
            }
            if (lower.includes('cookie') || lower.includes('authorization') || lower.includes('key')) return;
            out.keyPaths.push(nextPath);
            if (/renderer$/i.test(key)) out.rendererPaths.push(nextPath);
            if (/message|text|error|reason|title|status/i.test(key) && depth <= 7) {
                const message = textNode(node[key]) || (typeof node[key] === 'string' ? node[key] : '');
                if (message) out.messages.push(`${nextPath}=${text(message, 240)}`);
            }
            if ((key === 'simpleText' || key === 'runs') && depth <= 9) {
                const value = textNode(node);
                if (value) out.texts.push(`${path}=${text(value, 160)}`);
            }
            walk(node[key], nextPath, depth + 1);
        });
    }
    out.topLevelKeys = json && typeof json === 'object' && !Array.isArray(json) ? Object.keys(json).slice(0, 60) : [];
    walk(json, '', 0);
    out.keyPaths = out.keyPaths.slice(0, 240);
    out.rendererPaths = Array.from(new Set(out.rendererPaths)).slice(0, 100);
    out.messages = Array.from(new Set(out.messages)).slice(0, 50);
    out.texts = Array.from(new Set(out.texts)).slice(0, 100);
    out.tokenPaths = out.tokenPaths.slice(0, 40);
    return out;
}

async function diagnoseCreationForm(payload) {
    const email = normalizeEmail((payload || {}).email);
    const boot = await bootstrapForNetworkAccount(email);
    if (!boot.ok) return Object.assign({ ok: false, stage: 'bootstrap' }, boot);
    const url = `${boot.origin || ORIGIN}/youtubei/v1/channel/get_channel_creation_form?prettyPrint=false&key=${encodeURIComponent(boot.apiKey)}`;
    const res = await request(url, 'POST', creationHeaders(boot),
        Buffer.from(JSON.stringify(creationFormBody(boot.context)), 'utf8'));
    const json = res.json && typeof res.json === 'object' ? res.json : {};
    const client = (boot.context && boot.context.client) || {};
    const menu = await innertube(boot, 'account/account_menu', { context: boot.context }, creationHeaders(boot));
    const creator = await innertube(boot, 'creator/get_creator_channels', { context: boot.context }, creationHeaders(boot));
    const menuJson = menu.json && typeof menu.json === 'object' ? menu.json : {};
    const creatorJson = creator.json && typeof creator.json === 'object' ? creator.json : {};
    const menuBlob = JSON.stringify(menuJson);
    const creatorBlob = JSON.stringify(creatorJson);
    const channelIds = Array.from(new Set((menuBlob + creatorBlob).match(/UC[A-Za-z0-9_-]{22}/g) || [])).slice(0, 20);
    return {
        ok: true,
        stage: 'form',
        status: res.status,
        rawBytes: res.raw ? res.raw.length : 0,
        isJson: !!(res.json && typeof res.json === 'object'),
        contentType: text((res.headers || {})['content-type'], 120),
        email: boot.email,
        authuser: boot.authuser,
        visitorPresent: !!boot.visitor,
        version: boot.version,
        origin: boot.origin || ORIGIN,
        channelId: boot.channelId || '',
        delegatedSessionIdPresent: !!boot.delegatedSessionId,
        contextClient: text(client.clientName, 80),
        contextClientVersion: text(client.clientVersion, 80),
        menuStatus: menu.status,
        menuTopLevelKeys: Object.keys(menuJson).slice(0, 30),
        menuSummary: summarizeFormResponse(menuJson),
        creatorStatus: creator.status,
        creatorTopLevelKeys: Object.keys(creatorJson).slice(0, 30),
        creatorSummary: summarizeFormResponse(creatorJson),
        observedChannelIds: channelIds,
        summary: summarizeFormResponse(json)
    };
}

async function validateHandle(payload, suppliedBoot = null) {
    const input = payload || {};
    const handle = normalizeHandle(input.handle);
    if (handle.length < 3 || handle.length > 30) return fail('Use a handle between 3 and 30 characters.', 'invalid-handle');
    const boot = suppliedBoot && suppliedBoot.ok ? suppliedBoot : await bootstrapForNetworkAccount(input.email);
    if (!boot.ok) return boot;
    const result = await innertube(boot, 'channel_edit/validate_channel_handle',
        validateHandleBody(boot.context, handle, input.entityKey), creationHeaders(boot));
    if (!result.ok) return result;
    const renderer = findFirst(result.json, 'channelHandleValidationResultRenderer') || {};
    return {
        ok: true,
        handle: text(renderer.handle, 60) || handle,
        result: text(renderer.result, 80) || null,
        variations: Array.isArray(renderer.availableVariations)
            ? renderer.availableVariations.map((v) => textNode(v)).filter(Boolean).slice(0, 6) : [],
        message: textNode(renderer.errorMessage) || ''
    };
}

async function createChannel(payload, suppliedBoot = null) {
    const input = payload || {};
    const name = text(input.name, 100);
    const handle = normalizeHandle(input.handle);
    const token = text(input.token, 8000);
    if (name.length < 2) return fail('Give the new channel a name.', 'invalid-name');
    if (handle.length < 3 || handle.length > 30) return fail('Use a handle between 3 and 30 characters.', 'invalid-handle');
    if (!token) return fail('Open the creation form again before creating a channel.', 'missing-token');
    const boot = suppliedBoot && suppliedBoot.ok ? suppliedBoot : await bootstrapForNetworkAccount(input.email);
    if (!boot.ok) return boot;
    const result = await innertube(boot, 'channel/create_channel',
        createChannelBody(boot.context, token, name, handle), creationHeaders(boot));
    if (!result.ok) return result;
    const error = result.json.createChannelError || result.json.error;
    if (error) {
        const message = textNode(error.errorMessage || error.message) || 'YouTube did not create the channel.';
        return fail(message, text(error.errorType, 80) || 'create-failed');
    }
    const id = extractChannelId(result.json);
    if (!id) return fail('YouTube did not confirm a channel ID.', 'no-channel-id');

    let verifiedTitle = null;
    const page = await request(`${ORIGIN}/channel/${encodeURIComponent(id)}`, 'GET', {
        'user-agent': UA,
        accept: 'text/html',
        cookie: cookieHeader(boot.cookies)
    });
    if (page.status === 200) {
        const match = /<title>([^<]*)<\/title>/i.exec(page.raw.toString('utf8'));
        verifiedTitle = match ? text(match[1].replace(/\s*-\s*YouTube\s*$/i, ''), 200) : null;
    }

    const destinationId = resolveDestination(boot.email);
    const registry = loadRegistry();
    const record = registry.accounts[destinationId] || { channels: [] };
    const channel = {
        id,
        name: verifiedTitle || name,
        handle: `@${handle}`,
        url: `https://www.youtube.com/channel/${id}`,
        thumbnail: null,
        source: 'session',
        createdAt: new Date().toISOString()
    };
    record.channels = record.channels.filter((c) => c.id !== id);
    record.channels.unshift(channel);
    record.updatedAt = channel.createdAt;
    registry.accounts[destinationId] = record;
    saveRegistry(registry);
    emit('ytc-event', { type: 'channel-created', destinationId, email: boot.email, channelId: id });
    return { ok: true, channel, destinationId, verifiedTitle };
}

// Resolve a handle the same way the reference web dialog does: validate the
// preferred handle, try YouTube's own suggestions, then fall back to a short
// random suffix. Never send an unchecked handle to create_channel.
async function resolveNetworkHandle(email, entityKey, preferred, suppliedBoot = null) {
    const candidates = [];
    const base = normalizeHandle(preferred || '') || normalizeHandle('channel');
    candidates.push(base);
    let checked;
    try {
        checked = await validateHandle({ email, handle: base, entityKey }, suppliedBoot);
    } catch (e) {
        return fail((e && e.message) || String(e), 'handle-check-failed');
    }
    if (checked.ok === false) return checked;
    if (checked.result === 'CHANNEL_HANDLE_VALIDATION_RESULT_OK') return { ok: true, handle: checked.handle || base };
    if (Array.isArray(checked.variations)) {
        candidates.push(...checked.variations.map((v) => normalizeHandle(v)).filter(Boolean));
    }
    for (let i = 0; i < 6; i += 1) {
        const candidate = candidates[i + 1];
        if (!candidate) break;
        const result = await validateHandle({ email, handle: candidate, entityKey }, suppliedBoot);
        if (result.ok === false) return result;
        if (result.result === 'CHANNEL_HANDLE_VALIDATION_RESULT_OK') return { ok: true, handle: result.handle || candidate };
    }
    for (let i = 0; i < 6; i += 1) {
        const candidate = `${base.slice(0, 20)}${crypto.randomBytes(3).toString('hex')}`;
        const result = await validateHandle({ email, handle: candidate, entityKey }, suppliedBoot);
        if (result.ok === false) return result;
        if (result.result === 'CHANNEL_HANDLE_VALIDATION_RESULT_OK') return { ok: true, handle: result.handle || candidate };
    }
    return fail('YouTube could not suggest an available handle. Try a different name.', 'handle-unavailable');
}

// YouTube omits the creation form when the signed-in Google identity already
// owns a channel. Read the active channel from the same first-party account
// menu and resolve its public handle page, without opening a browser or
// creating anything. This turns a confusing `no-token` into a real saved row.
async function discoverExistingNetworkChannel(email, suppliedBoot = null) {
    const boot = suppliedBoot && suppliedBoot.ok ? suppliedBoot : await bootstrapForNetworkAccount(email);
    if (!boot.ok) return boot;
    const menu = await innertube(boot, 'account/account_menu', { context: boot.context }, creationHeaders(boot));
    if (!menu.ok) return menu;
    const header = findFirst(menu.json, 'activeAccountHeaderRenderer') || {};
    const rawHandle = textNode(header.channelHandle) || '';
    const handle = normalizeHandle(rawHandle);
    let name = textNode(header.accountName) || '';
    let channelId = boot.channelId || '';
    let url = channelId ? `${ORIGIN}/channel/${channelId}` : '';
    if (handle) {
        const page = await requestFollow(`${ORIGIN}/@${encodeURIComponent(handle)}`, 'GET', {
            'user-agent': UA,
            accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
            'accept-language': 'en-US,en;q=0.9',
            cookie: cookieHeader(boot.cookies),
            'sec-fetch-dest': 'document',
            'sec-fetch-mode': 'navigate',
            'sec-fetch-site': 'none'
        });
        if (page.status === 200) {
            const html = page.raw.toString('utf8');
            const cfg = parseYtcfg(html) || {};
            channelId = text(cfg.CHANNEL_ID, 200) || channelId || extractChannelId(cfg) || extractChannelId(html);
            const match = /<title>([^<]*)<\/title>/i.exec(html);
            if (match) name = text(match[1].replace(/\s*-\s*YouTube\s*$/i, ''), 200) || name;
            url = `${ORIGIN}/@${handle}`;
        }
    }
    if (!channelId) return fail('YouTube did not expose an existing channel ID for this Gmail.', 'no-existing-channel');
    return {
        ok: true,
        channel: {
            id: channelId,
            name: name || 'YouTube channel',
            handle: handle ? `@${handle}` : '',
            url: url || `${ORIGIN}/channel/${channelId}`,
            thumbnail: null,
            source: 'session',
            discoveredAt: new Date().toISOString()
        }
    };
}

function rememberDiscoveredChannel(destinationId, email, discovered) {
    const id = text(destinationId, 96) || resolveDestination(email);
    const registry = loadRegistry();
    const record = registry.accounts[id] || {};
    if (record.authMode && record.authMode !== 'network') {
        return fail('Only a saved Gmail network account can be refreshed here.', 'not-network-account');
    }
    if (email && record.email && normalizeEmail(record.email) !== normalizeEmail(email)) {
        return fail('The selected Gmail does not match this account.', 'identity-mismatch');
    }
    const channelList = Array.isArray(record.channels) ? record.channels : [];
    const alreadySaved = channelList.some((c) => c && c.id === discovered.id);
    const channel = alreadySaved
        ? Object.assign({}, discovered, channelList.find((c) => c.id === discovered.id))
        : Object.assign({}, discovered, { createdAt: new Date().toISOString() });
    record.channels = channelList.filter((c) => !c || c.id !== discovered.id);
    record.channels.unshift(channel);
    record.updatedAt = new Date().toISOString();
    registry.accounts[id] = record;
    try { saveRegistry(registry); }
    catch (e) { return fail('The discovered channel could not be saved locally.', 'storage-failed'); }
    emit('ytc-event', { type: 'channel-imported', destinationId: id, email, channelId: discovered.id });
    return { ok: true, channel, destinationId: id, alreadySaved };
}

// Batch channel creation over the saved Gmail network sessions. Each item is
// { destinationId, email, name, handle }. One failed item never discards the
// channels that were already created; a quota/feature gate stops the batch.
async function createNetworkChannels(payload) {
    const input = payload || {};
    const items = Array.isArray(input.items) ? input.items.filter(Boolean).slice(0, 20) : [];
    if (!items.length) return fail('Add at least one channel to create.', 'no-items');
    const registry = loadRegistry();
    const results = [];
    let created = 0;
    let imported = 0;
    let failed = 0;
    for (let i = 0; i < items.length; i += 1) {
        const item = items[i];
        const destinationId = text(item.destinationId, 96);
        const record = registry.accounts[destinationId] || {};
        const email = normalizeEmail(item.email || record.email);
        const name = text(item.name, 100);
        if (!email || !name) {
            results.push({ ok: false, email, name, error: 'Choose a Gmail and enter a channel name.', errorType: 'invalid-item' });
            failed += 1;
            continue;
        }
        try {
            // One bootstrap per item, reused by form/handle/create. Rebooting
            // between calls changes VISITOR_DATA/context and can invalidate the
            // one-time channelCreationToken.
            const boot = await bootstrapForNetworkAccount(email);
            if (boot.ok === false) {
                results.push({ ok: false, email, name, error: boot.error, errorType: boot.code });
                failed += 1;
                continue;
            }
            const form = await getCreationForm({ email }, boot);
            if (form.ok === false) {
                if (form.code === 'no-token') {
                    const existing = await discoverExistingNetworkChannel(email, boot);
                    if (existing.ok) {
                        const remembered = rememberDiscoveredChannel(destinationId, email, existing.channel);
                        if (remembered.ok === false) {
                            results.push({ ok: false, email, name, error: remembered.error, errorType: remembered.code });
                            failed += 1;
                            continue;
                        }
                        results.push({
                            ok: true, imported: 1, created: 0, alreadyExists: true, email, name,
                            handle: remembered.channel.handle || '', channel: remembered.channel,
                            destinationId: remembered.destinationId
                        });
                        imported += 1;
                        continue;
                    }
                    results.push({
                        ok: false, email, name, error: form.error,
                        errorType: form.code, detail: existing.error || '', detailCode: existing.code || '',
                        errorHint: 'This Gmail already has a YouTube channel or is not eligible to create another. Open Channel info to refresh it.'
                    });
                    failed += 1;
                    continue;
                }
                results.push({ ok: false, email, name, error: form.error, errorType: form.code });
                failed += 1;
                continue;
            }
            const handleResult = await resolveNetworkHandle(email, form.entityKey, item.handle || form.defaultHandle, boot);
            if (handleResult.ok === false) {
                results.push({ ok: false, email, name, error: handleResult.error, errorType: handleResult.code });
                failed += 1;
                continue;
            }
            const made = await createChannel({ email, name, handle: handleResult.handle, token: form.token }, boot);
            if (made.ok === false) {
                results.push({ ok: false, email, name, handle: handleResult.handle, error: made.error, errorType: made.code });
                failed += 1;
                const message = String(made.error || '').toLowerCase();
                if (/freebie_quota|channel_creation_quota|unlock advanced features|feature is unavailable/.test(message)) break;
                continue;
            }
            results.push({ ok: true, email, name, handle: handleResult.handle, channel: made.channel, destinationId: made.destinationId });
            created += 1;
        } catch (e) {
            results.push({ ok: false, email, name, error: (e && e.message) || String(e), errorType: 'unexpected' });
            failed += 1;
        }
    }
    emit('ytc-event', { type: 'channels-created', created, imported, failed });
    return { ok: true, created, imported, failed, results };
}

function mimeForVideo(filePath) {
    const ext = path.extname(filePath || '').toLowerCase();
    const map = {
        '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mov': 'video/quicktime',
        '.webm': 'video/webm', '.mkv': 'video/x-matroska', '.avi': 'video/x-msvideo'
    };
    return map[ext] || null;
}

// Studio headers follow yt_common.StudioSession._headers() in the reference:
// WEB_CREATOR client, dynamic SAPISIDHASH for studio.youtube.com, and the
// delegated page id when Studio exposes one. Upload hosts reuse this shape
// with protocol-specific X-Goog-Upload-* headers overriding content type.
// upload.youtube.com accepts the minimal header set used by the reference
// uploader. Sending the full Innertube/Studio header map here causes 401.
function uploadHostHeaders(boot, channelId, extras = {}) {
    return Object.assign({
        'user-agent': UA,
        cookie: cookieHeader(boot.cookies),
        accept: '*/*',
        origin: STUDIO_ORIGIN,
        referer: `${STUDIO_ORIGIN}/`,
        'x-goog-upload-file-name': 'video.mp4',
        'x-goog-upload-header-content-type': 'video/mp4',
        'x-youtube-channelid': text(channelId, 200)
    }, extras || {});
}

function studioHeaders(boot, extras = {}, contentType = 'application/json') {
    const globals = boot.globalHeaders || {};
    const headers = {};
    // Preserve every header the real Studio client exposes in ytcfg. The
    // reference uploader failed until the full HEADER_MAP was restored.
    Object.keys(globals).forEach((key) => {
        if (key.toLowerCase() !== 'content-type') headers[key] = globals[key];
    });
    Object.assign(headers, {
        accept: '*/*',
        'accept-language': 'en-US,en;q=0.9',
        'content-type': contentType,
        cookie: cookieHeader(boot.cookies),
        origin: STUDIO_ORIGIN,
        referer: `${STUDIO_ORIGIN}/`,
        'user-agent': UA,
        // createvideo is a Studio WEB_CREATOR call. The page bootstrap can
        // fall back to www.youtube.com after a brand-account redirect, so
        // force the Studio client identity instead of inheriting client 1.
        'x-youtube-client-name': '62',
        'x-youtube-client-version': '1.20261123.01.01',
        'x-goog-visitor-id': globals['x-goog-visitor-id'] || boot.visitor || '',
        'x-goog-authuser': globals['x-goog-authuser'] || boot.authuser || '0',
        'x-origin': STUDIO_ORIGIN,
        authorization: sapisidHash(boot.cookies, undefined, STUDIO_ORIGIN) || boot.authorization,
        'sec-fetch-dest': 'empty',
        'sec-fetch-mode': 'cors',
        'sec-fetch-site': 'same-origin'
    });
    return Object.assign(headers, extras || {});
}

// Mint a same-session reauth proof. The reference captures this from the
// profile; with a live saved session Studio can often issue it directly.
async function ensureStudioReauth(boot) {
    const result = await innertube(boot, 'security/get_web_reauth_url', {
        context: boot.context,
        continueUrl: `${STUDIO_ORIGIN}/reauth`,
        flow: 'REAUTH_FLOW_YT_CHANNEL_SETTINGS'
    }, studioHeaders(boot));
    if (!result.ok) {
        if (process.env.VIDPULSE_DEBUG) console.log('REAUTH_DEBUG_FAIL ' + JSON.stringify({ error: result.error, code: result.code, status: result.status }));
        return { ok: false, error: result.error, code: result.code };
    }
    if (process.env.VIDPULSE_DEBUG) console.log('REAUTH_DEBUG_OK ' + JSON.stringify({ status: result.status, keys: Object.keys(result.json || {}).slice(0, 20) }));
    const rapt = text(result.json && (
        result.json.encodedReauthProofToken || result.json.reauthProofToken || result.json.rapt), 12000);
    const sessionRiskCtx = text(result.json && (
        result.json.sessionRiskCtx || result.json.session_risk_ctx), 12000);
    const webReauthUrl = text(result.json && result.json.webReauthUrl, 4000);
    return { ok: true, rapt, sessionRiskCtx, webReauthUrl };
}

// Open Google's one-time reauth URL in the saved sign-in partition and wait
// for the user to approve the phone prompt. The proof lands in this same
// browser context, so it can be read back and reused by the network-only
// mutation. This is the app equivalent of the reference profile's visible
// sign-in step; no OAuth key, Data API key or third-party automation is used.
function waitForReauthProof(electron, url, timeoutMs) {
    return new Promise((resolve) => {
        const partition = 'persist:ytc-network-connect';
        let done = false;
        let win = null;
        let timer = null;
        let poll = null;

        let lastContext = null;
        const finish = async (items, reason) => {
            if (done) return;
            done = true;
            if (timer) clearTimeout(timer);
            if (poll) clearInterval(poll);
            let context = null;
            try {
                if (win && !win.isDestroyed()) {
                    const html = await win.webContents.executeJavaScript('document.documentElement.outerHTML', true);
                    context = parseYtcfg(String(html || ''));
                }
            } catch (e) { context = null; }
            try { if (win && !win.isDestroyed()) win.destroy(); } catch (e) { /* already gone */ }
            resolve({ items: Array.isArray(items) ? items : [], reason, context: context || lastContext });
        };
        const read = async () => {
            try {
                if (!win || win.isDestroyed()) return [];
                return await win.webContents.executeJavaScript(`(() => {
                    const out = [];
                    for (const store of [localStorage, sessionStorage]) {
                        for (let i = 0; i < store.length; i += 1) {
                            const name = store.key(i);
                            const value = store.getItem(name);
                            if (name && value) out.push({ name, value });
                        }
                    }
                    return out;
                })()`, true);
            } catch (e) { return []; }
        };
        const currentPage = () => {
            try {
                const raw = win && !win.isDestroyed() ? win.webContents.getURL() || '' : '';
                if (!raw) return { host: '', rapt: '', sessionRiskCtx: '' };
                const parsed = new URL(raw);
                return {
                    host: parsed.hostname.toLowerCase(),
                    rapt: parsed.searchParams.get('rapt') || '',
                    sessionRiskCtx: parsed.searchParams.get('sessionRiskCtx') || parsed.searchParams.get('session_risk_ctx') || ''
                };
            } catch (e) { return { host: '', rapt: '', sessionRiskCtx: '' }; }
        };

        try {
            win = new electron.BrowserWindow({
                title: 'Verify it is you',
                width: 1000,
                height: 760,
                show: true,
                webPreferences: { partition, nodeIntegration: false, contextIsolation: true, sandbox: true }
            });
        } catch (e) {
            return resolve({ items: [], reason: 'window-failed' });
        }

        win.on('closed', async () => { finish(await read(), 'closed'); });

        timer = setTimeout(async () => { finish(await read(), 'timeout'); }, timeoutMs);

        poll = setInterval(async () => {
            const items = await read();
            const page = currentPage();
            if (page.rapt) items.push({ name: 'rapt', value: page.rapt });
            if (page.sessionRiskCtx) items.push({ name: 'sessionRiskCtx', value: page.sessionRiskCtx });
            const proof = extractNetworkProof(items);
            if (proof.ok) {
                try {
                    const html = await win.webContents.executeJavaScript('document.documentElement.outerHTML', true);
                    lastContext = parseYtcfg(String(html || ''));
                } catch (e) { /* ignore */ }
                finish(items, 'proof');
                return;
            }
            if (page.host === 'studio.youtube.com') { finish(items, 'studio'); return; }
        }, 2000);

        try {
            win.webContents.on('did-finish-load', async () => {
                // Read-only proof capture: never click Google's verification UI.
                // The user approves the phone prompt outside the app.
                const items = await read();
                const page = currentPage();
                if (page.rapt) items.push({ name: 'rapt', value: page.rapt });
                if (page.sessionRiskCtx) items.push({ name: 'sessionRiskCtx', value: page.sessionRiskCtx });
                const proof = extractNetworkProof(items);
                if (proof.ok) finish(items, 'proof');
            });
            win.loadURL(url).catch(() => finish([], 'load-failed'));
        } catch (e) {
            finish([], 'load-failed');
        }
    });
}

// A saved Google session can often clear Studio's own "Verify it's you"
// challenge. If it needs the phone prompt, open the one-time URL visibly and
// wait for the same-session proof instead of failing immediately.
async function completeStudioReauth(boot, reauthUrl) {
    const electron = electronModule();
    if (!electron || !reauthUrl) return { ok: false, rapt: '', sessionRiskCtx: '' };
    let parsed;
    try { parsed = new URL(reauthUrl); } catch (e) { return { ok: false, rapt: '', sessionRiskCtx: '' }; }
    const allowed = ['accounts.google.com', 'studio.youtube.com', 'www.youtube.com', 'youtube.com'];
    if (parsed.protocol !== 'https:' || !allowed.includes(parsed.hostname.toLowerCase())) {
        return { ok: false, rapt: '', sessionRiskCtx: '' };
    }
    const waited = await waitForReauthProof(electron, reauthUrl, 120000);
    const proof = extractNetworkProof(waited.items);
    if (process.env.VIDPULSE_DEBUG) console.log('WEB_REAUTH_DEBUG ' + JSON.stringify({
        ok: proof.ok,
        reason: waited.reason,
        items: waited.items.map((it) => ({ name: String(it.name || ''), len: String(it.value || '').length })).slice(0, 10)
    }));
    return {
        ...proof,
        reason: waited.reason,
        context: waited.context,
        returnedToStudio: waited.reason === 'studio' || /studio\.youtube\.com/.test(waited.reason || '')
    };
}

// Read-only browser-state capture from the existing sign-in partition. This
// is the app equivalent of the reference profile's storage_state.json: it
// collects the short-lived reauth proof without using a browser for the
// upload mutation itself.
function readHiddenStorage(electron, partition, url) {
    return new Promise((resolve) => {
        let done = false;
        const finish = (items) => {
            if (done) return;
            done = true;
            try { if (win && !win.isDestroyed()) win.destroy(); } catch (e) { /* already gone */ }
            resolve(Array.isArray(items) ? items : []);
        };
        let win = null;
        try {
            win = new electron.BrowserWindow({
                title: 'Refreshing YouTube session',
                width: 1,
                height: 1,
                show: false,
                webPreferences: { partition, nodeIntegration: false, contextIsolation: true, sandbox: true }
            });
        } catch (e) {
            return resolve([]);
        }
        const timer = setTimeout(() => finish([]), 15000);
        const read = async () => {
            try {
                const items = await win.webContents.executeJavaScript(`(() => {
                    const out = [];
                    for (const store of [localStorage, sessionStorage]) {
                        for (let i = 0; i < store.length; i += 1) {
                            const name = store.key(i);
                            const value = store.getItem(name);
                            if (name && value) out.push({ name, value });
                        }
                    }
                    return out;
                })()`, true);
                clearTimeout(timer);
                finish(items);
            } catch (e) {
                clearTimeout(timer);
                finish([]);
            }
        };
        try { win.webContents.on('did-finish-load', read); } catch (e) { /* stub window */ }
        try {
            win.loadURL(url).catch(() => { clearTimeout(timer); finish([]); });
        } catch (e) {
            clearTimeout(timer);
            finish([]);
        }
    });
}

function extractNetworkProof(items) {
    let rapt = '';
    let sessionRiskCtx = '';
    (Array.isArray(items) ? items : []).forEach((item) => {
        if (!item) return;
        const name = String(item.name || '');
        const value = String(item.value || '');
        if (value.length < 16) return;
        if (!rapt && (/rapt/i.test(name) || /reauth/i.test(name) ||
            /rapt/i.test(value) || /encodedreauthproof/i.test(value))) rapt = value;
        if (!sessionRiskCtx && (/sessionrisk/i.test(name) || /session_risk/i.test(name) ||
            /sessionrisk/i.test(value) || /session_risk/i.test(value))) sessionRiskCtx = value;
    });
    const cleanedRapt = text(rapt, 12000);
    const cleanedSessionRiskCtx = text(sessionRiskCtx, 12000);
    return { ok: !!(cleanedRapt || cleanedSessionRiskCtx), rapt: cleanedRapt, sessionRiskCtx: cleanedSessionRiskCtx };
}

async function captureNetworkProof() {
    const electron = electronModule();
    if (!electron || !electron.BrowserWindow) return { ok: false, rapt: '', sessionRiskCtx: '' };
    const partition = 'persist:ytc-network-connect';
    const items = [];
    items.push(...await readHiddenStorage(electron, partition, `${ORIGIN}/`));
    items.push(...await readHiddenStorage(electron, partition, `${STUDIO_ORIGIN}/`));
    const proof = extractNetworkProof(items);
    return { ok: !!(proof.rapt || proof.sessionRiskCtx), ...proof };
}

async function ensureNetworkReauth(boot, email) {
    const sessions = loadSessions();
    const key = networkSessionKey(email);
    const saved = sessions[key] || {};
    const age = Date.now() - Date.parse(saved.capturedAt || 0);
    if (saved.rapt && Number.isFinite(age) && age >= 0 && age < REAUTH_TOKEN_TTL_MS) {
        return { ok: true, rapt: saved.rapt, sessionRiskCtx: saved.sessionRiskCtx || '', source: 'saved' };
    }
    const captured = await captureNetworkProof();
    if (captured.ok) {
        sessions[key] = { ...saved, ...captured, capturedAt: new Date().toISOString() };
        try { saveSessions(sessions); } catch (e) { /* proof still usable in memory */ }
        return { ok: true, rapt: captured.rapt, sessionRiskCtx: captured.sessionRiskCtx, source: 'profile-storage' };
    }
    let minted = await ensureStudioReauth(boot);
    if (minted.ok && minted.webReauthUrl && !minted.rapt) {
        const completed = await completeStudioReauth(boot, minted.webReauthUrl);
        if (completed.ok) {
            sessions[key] = { ...saved, ...completed, capturedAt: new Date().toISOString() };
            try { saveSessions(sessions); } catch (e) { /* proof still usable in memory */ }
            return { ...completed, source: 'web-reauth' };
        }
        // The phone approval may only refresh the browser session without
        // leaving a readable proof key. Re-mint after that same-session
        // approval: Studio can now issue encodedReauthProofToken directly.
        if (completed.returnedToStudio || completed.reason === 'proof') {
            minted = await ensureStudioReauth(boot);
            if (minted.ok && minted.rapt) {
                sessions[key] = {
                    ...saved,
                    rapt: minted.rapt,
                    sessionRiskCtx: minted.sessionRiskCtx || '',
                    capturedAt: new Date().toISOString()
                };
                try { saveSessions(sessions); } catch (e) { /* proof still usable in memory */ }
                return { ...minted, source: 'web-reauth-mint' };
            }
        }
    }
    return minted.ok ? { ...minted, source: 'studio-endpoint' } : minted;
}

// Build the same brand-account delegation block Studio puts in its own
// Innertube context. The protobuf payload is field 2 = channel id and
// field 5 = owner role, which is all createvideo needs to authorize the
// channel-scoped mutation.
function studioDelegationContext(channelId) {
    const id = text(channelId, 200);
    if (!id) return null;
    const prefix = Buffer.from([0x12, id.length]);
    const suffix = Buffer.from([0x2a, 0x02, 0x08, 0x08]);
    return {
        externalChannelId: id,
        roleType: { channelRoleType: 'CREATOR_CHANNEL_ROLE_TYPE_OWNER' },
        serializedContext: Buffer.concat([prefix, Buffer.from(id, 'utf8'), suffix]).toString('base64url')
    };
}

function studioUploadContext(boot, reauth, channelId) {
    // Build the slim WEB_CREATOR context captured from a real Studio upload.
    // The full page ytcfg context contains browser-only fields that the
    // synthesized createvideo mutation does not send; replaying those fields
    // produced HTTP 200 with no videoId.
    const bootClient = boot.context && boot.context.client && typeof boot.context.client === 'object'
        ? boot.context.client : {};
    const context = {
        client: {
            clientName: 62,
            clientVersion: '1.20261123.01.01',
            hl: text(bootClient.hl, 20) || 'en',
            gl: text(bootClient.gl, 20) || 'PK',
            experimentsToken: '',
            utcOffsetMinutes: 0,
            userInterfaceTheme: 'USER_INTERFACE_THEME_LIGHT',
            screenWidthPoints: 1366,
            screenHeightPoints: 900,
            screenPixelDensity: 1,
            screenDensityFloat: 1
        },
        request: {
            returnLogEntry: true,
            internalExperimentFlags: []
        },
        user: {},
        clickTracking: {
            visualElement: { veType: 31402 }
        },
        clientScreenNonce: crypto.randomBytes(12).toString('base64url').slice(0, 16)
    };
    const bootRequest = boot.context && boot.context.request && typeof boot.context.request === 'object'
        ? boot.context.request : {};
    if (Array.isArray(bootRequest.consistencyTokenJars) && bootRequest.consistencyTokenJars.length) {
        context.request.consistencyTokenJars = JSON.parse(JSON.stringify(bootRequest.consistencyTokenJars));
    }
    if (boot.delegatedSessionId) context.user.onBehalfOfUser = boot.delegatedSessionId;
    const delegation = studioDelegationContext(channelId || boot.channelId);
    if (delegation) {
        context.user.delegationContext = {
            externalChannelId: delegation.externalChannelId,
            roleType: delegation.roleType
        };
        context.user.serializedDelegationContext = delegation.serializedContext;
    }
    if (reauth && (reauth.rapt || reauth.sessionRiskCtx)) {
        const info = {};
        if (reauth.rapt) info.encodedReauthProofToken = reauth.rapt;
        if (reauth.sessionRiskCtx) info.sessionRiskCtx = reauth.sessionRiskCtx;
        context.request.reauthRequestInfo = info;
    }
    return context;
}

// Compute the BotGuard response locally in a hidden, non-interactive renderer
// on the real Studio origin. This is JavaScript computation only: no clicks,
// no file input, no CDP, and no upload mutation happens in this window. The
// actual video upload still uses HTTPS requests below.
async function computeBotguardResponse(channelId, challenge, program) {
    const electron = electronModule();
    if (!electron || !electron.BrowserWindow) return '';
    let interpreter = '';
    try {
        interpreter = fs.readFileSync(path.join(__dirname, 'vendor', 'botguard-interpreter.js'), 'utf8');
    } catch (e) {
        interpreter = '';
    }
    return new Promise((resolve) => {
        let win = null;
        let timer = null;
        let done = false;
        const finish = (value) => {
            if (done) return;
            done = true;
            if (timer) clearTimeout(timer);
            try { if (win && !win.isDestroyed()) win.destroy(); } catch (e) { /* already gone */ }
            resolve(value && typeof value === 'object' ? value : { response: text(value, 12000), eats: '' });
        };
        timer = setTimeout(() => finish({ response: '', eats: '' }), 45000);
        try {
            win = new electron.BrowserWindow({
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
            win.webContents.on('did-finish-load', async () => {
                try {
                    const response = await win.webContents.executeJavaScript(`(async () => {
                        const challenge = ${JSON.stringify(challenge)};
                        const program = ${JSON.stringify(program)};
                        if (!window.trayride || typeof window.trayride.a !== 'function') {
                            ${interpreter}
                        }
                        if (!window.trayride || typeof window.trayride.a !== 'function') return { response: '', eats: '' };
                        let args = null;
                        window.trayride.a(program, (...values) => { args = values; },
                            true, undefined, () => {}, [[], []], '1', false,
                            [() => {}, () => {}, () => {}, () => {}], undefined);
                        for (let i = 0; i < 80 && !args; i += 1) {
                            await new Promise((r) => setTimeout(r, 100));
                        }
                        if (!args || typeof args[0] !== 'function') return { response: '', eats: '' };
                        const cfg = (window.ytcfg && ytcfg.data_) ? ytcfg.data_ : null;
                        const eats = cfg && cfg.EATS ? String(cfg.EATS) : '';
                        const response = await new Promise((done) => {
                            const timer = setTimeout(() => done(''), 15000);
                            try {
                                args[0]((value) => { clearTimeout(timer); done(value || ''); },
                                    { atr_challenge: challenge });
                            } catch (e) { clearTimeout(timer); done(''); }
                        });
                        return { response, eats };
                    })()`, true);
                    finish(response);
                } catch (e) {
                    finish({ response: '', eats: '' });
                }
            });
            win.loadURL(`${STUDIO_ORIGIN}/channel/${encodeURIComponent(channelId)}/videos`).catch(() => finish({ response: '', eats: '' }));
        } catch (e) {
            finish({ response: '', eats: '' });
        }
    });
}

// Try to mint the Studio request-bound attestation fields over HTTPS only.
// The real client obtains `eats` from att/get and a session token from
// att/esr. A synthesized createvideo body does not need the body-bound BotGuard
// blob, but it does need these two context fields plus the RAPT proof.
async function mintStudioAttestation(boot, channelId, suppliedContext = null, proof = null) {
    // BotGuard proofs are request-bound. Reuse the exact context object that
    // createvideo will send so its clientScreenNonce and reauth fields match.
    const context = suppliedContext || studioUploadContext(boot, null, channelId);
    const savedProof = loadSessions()[networkSessionKey(boot.email)] || {};
    const proofToken = text(proof && proof.rapt, 4000) || text(savedProof.rapt, 4000);
    const variants = [
        { engagementType: 'ENGAGEMENT_TYPE_CREATOR_STUDIO_ACTION', ids: [{ externalChannelId: text(channelId, 200) }] },
        { engagementType: 'ENGAGEMENT_TYPE_UNBOUND' },
        { engagementType: 'ENGAGEMENT_TYPE_VIDEO_UPLOAD', ids: [{ externalChannelId: text(channelId, 200) }] }
    ];
    const found = {};
    let eats = '';
    let consistencyTokenJars = null;
    for (const variant of variants) {
        const getBody = { context, ...variant };
        const attempt = await innertube(boot, 'att/get', getBody, studioHeaders(boot));
        if (!attempt.ok) continue;
        const attemptEats = text(attempt.json && attempt.json.eats, 2000);
        if (attemptEats) eats = attemptEats;
        const jar = findFirst(attempt.json, 'consistencyTokenJar');
        const jarToken = text(jar && jar.encryptedTokenJarContents, 4000);
        if (jarToken) consistencyTokenJars = [{ encryptedTokenJarContents: jarToken }];
        const attemptChallenge = text(attempt.json && (attempt.json.challenge || attempt.json.botguardChallenge), 12000);
        if (!attemptChallenge) continue;
        const botguard = attempt.json && (attempt.json.botguardData || attempt.json.bgChallenge) || {};
        const safeUrl = botguard.interpreterSafeUrl || botguard.interpreterUrl || {};
        found[variant.engagementType] = {
            challenge: attemptChallenge,
            program: text(botguard.program, 200000),
            interpreterUrl: text(safeUrl.privateDoNotAccessOrElseTrustedResourceUrlWrappedValue ||
                (typeof safeUrl === 'string' ? safeUrl : ''), 2000),
            status: attempt.status
        };
    }
    const esrVariant = found.ENGAGEMENT_TYPE_CREATOR_STUDIO_ACTION ||
        found.ENGAGEMENT_TYPE_UNBOUND || found.ENGAGEMENT_TYPE_VIDEO_UPLOAD;
    if (!esrVariant) {
        return {
            ok: false,
            stage: 'att/get-shape',
            status: 200,
            keys: [],
            error: 'att/get did not return a challenge'
        };
    }
    const esrContext = JSON.parse(JSON.stringify(context));
    if (!esrContext.request || typeof esrContext.request !== 'object') esrContext.request = {};
    if (eats) esrContext.request.eats = eats;
    if (consistencyTokenJars) esrContext.request.consistencyTokenJars = consistencyTokenJars;
    const esrComputed = esrVariant.program
        ? await computeBotguardResponse(channelId, esrVariant.challenge, esrVariant.program)
        : { response: '', eats: '' };
    const botguardResponse = esrComputed.response || '';
    if (esrComputed.eats && !eats) eats = esrComputed.eats;
    if (!botguardResponse) {
        return {
            ok: false,
            stage: 'botguard-response',
            status: esrVariant.status,
            challenge: esrVariant.challenge,
            interpreterUrl: esrVariant.interpreterUrl
        };
    }
    const esr = await innertube(boot, 'att/esr', {
        context: esrContext,
        challenge: esrVariant.challenge,
        botguardResponse,
        xguardClientStatus: 0
    }, studioHeaders(boot));
    if (!esr.ok) return { ok: false, stage: 'att/esr', error: esr.error, code: esr.code, status: esr.status };
    const ctx = text(esr.json && (esr.json.ctx || esr.json.sessionInfoToken), 4000);
    const needsGrst = !!(esr.json && esr.json.shouldFetchReauthSessionToken);
    let sessionToken = needsGrst ? '' : (text(esr.json && esr.json.sessionToken, 4000) || ctx);
    if (needsGrst && ctx) {
        // YouTube's own bundle calls get_web_reauth_url with the cold-load
        // flow before ars/grst. That produces the RAPT and sessionRiskCtx
        // required by the reauth-bound session token.
        const reauth = await innertube(boot, 'security/get_web_reauth_url', {
            context: esrContext,
            continueUrl: `${STUDIO_ORIGIN}/reauth`,
            flow: 'REAUTH_FLOW_YT_STUDIO_COLD_LOAD',
            ivctx: ctx,
            challenge: esrVariant.challenge,
            botguardResponse
        }, studioHeaders(boot));
        if (reauth.ok) {
            let rapt = text(reauth.json && reauth.json.encodedReauthProofToken, 4000) || proofToken;
            const riskCtx = text(reauth.json && reauth.json.sessionRiskCtx, 4000);
            const callGrst = async (token) => {
                const grstContext = JSON.parse(JSON.stringify(esrContext));
                if (!grstContext.request || typeof grstContext.request !== 'object') grstContext.request = {};
                if (token) {
                    if (!grstContext.request.reauthRequestInfo || typeof grstContext.request.reauthRequestInfo !== 'object') {
                        grstContext.request.reauthRequestInfo = {};
                    }
                    grstContext.request.reauthRequestInfo.encodedReauthProofToken = token;
                }
                return innertube(boot, 'ars/grst', {
                    context: grstContext,
                    ctx: riskCtx || ctx
                }, studioHeaders(boot));
            };
            let grst = await callGrst(rapt);
            if (!grst.ok) {
                const webReauthUrl = text(reauth.json && reauth.json.webReauthUrl, 4000);
                if (webReauthUrl) {
                    const completed = await completeStudioReauth(boot, webReauthUrl);
                    if (completed.ok) {
                        rapt = text(completed.rapt, 4000) || rapt;
                        const sessions = loadSessions();
                        const key = networkSessionKey(boot.email);
                        sessions[key] = { ...(sessions[key] || {}), ...completed, capturedAt: new Date().toISOString() };
                        try { saveSessions(sessions); } catch (e) { /* proof still usable in memory */ }
                        grst = await callGrst(rapt);
                    }
                }
            }
            if (grst.ok) sessionToken = text(grst.json && grst.json.sessionToken, 4000);
        }
    }
    if (!sessionToken) {
        return {
            ok: false,
            stage: needsGrst ? 'ars/grst' : 'att/esr-shape',
            status: esr.status,
            keys: Object.keys(esr.json || {}).slice(0, 20),
            error: text(esr.json && esr.json.error && (esr.json.error.message || esr.json.error.code), 400),
            challenge: esrVariant.challenge,
            botguardProgram: esrVariant.program,
            interpreterUrl: esrVariant.interpreterUrl
        };
    }
    // createvideo carries its own request-bound BotGuard proof in
    // context.request.attestationResponseData. Reference capture shows this
    // comes from the UNBOUND challenge (a2=10), not from the att/esr challenge
    // (a2=3) used to mint sessionInfo.token.
    const uploadVariant = found.ENGAGEMENT_TYPE_UNBOUND ||
        found.ENGAGEMENT_TYPE_VIDEO_UPLOAD || esrVariant;
    let uploadResponse = '';
    if (uploadVariant === esrVariant) {
        uploadResponse = botguardResponse;
    } else if (uploadVariant.program) {
        const uploadComputed = await computeBotguardResponse(channelId, uploadVariant.challenge, uploadVariant.program);
        uploadResponse = uploadComputed.response || '';
        if (uploadComputed.eats && !eats) eats = uploadComputed.eats;
    }
    if (!uploadResponse) {
        return {
            ok: false,
            stage: 'upload-botguard-response',
            status: uploadVariant.status,
            challenge: uploadVariant.challenge,
            interpreterUrl: uploadVariant.interpreterUrl
        };
    }
    return {
        ok: true,
        eats,
        sessionToken,
        consistencyTokenJars,
        attestationResponseData: {
            challenge: uploadVariant.challenge,
            webResponse: uploadResponse
        },
        status: esr.status,
        botguardResponseLength: botguardResponse.length,
        challenge: esrVariant.challenge,
        botguardProgram: esrVariant.program,
        interpreterUrl: esrVariant.interpreterUrl
    };
}

// Resumable upload metadata is returned in headers by upload.youtube.com.
function uploadCredentialToken(result) {
    const headers = result.headers || {};
    const body = result.json && typeof result.json === 'object' ? result.json : {};
    const resource = body.scottyResourceId;
    // Reference uploader reads scottyResourceId/encryptedBlobId from the
    // finalize JSON body. Header blobs are shorter session tokens and must
    // not be used as createvideo's resourceId.
    const candidates = [
        typeof resource === 'string' ? resource : resource && resource.id,
        body.encryptedBlobId,
        body.encryptedScottyResourceId,
        headers['x-goog-upload-token'],
        headers['x-goog-upload-header-scotty-resource-id'],
        body.token,
        body.upload_token
    ];
    for (const value of candidates) {
        const cleaned = text(value, 4000);
        if (cleaned && cleaned !== '[object Object]') return cleaned;
    }
    return '';
}

// Pure HTTPS upload path. No browser UI, debugger, DOM/file-input drive, or
// click automation is used. The only network operations are the first-party
// resumable upload, Innertube createvideo/metadata_update and a read-back.
function responseChallenge(json) {
    const candidates = [
        json && json.challenge,
        json && json.authChallenge,
        json && json.error && json.error.challenge,
        json && json.webResponseContextExtensionData && json.webResponseContextExtensionData.challenge
    ];
    for (const value of candidates) {
        if (!value) continue;
        const label = typeof value === 'string'
            ? text(value, 80)
            : text(value.challengePromptType || value.promptType || value.type, 80);
        if (label) return label;
    }
    return '';
}

function validVideoId(value) {
    return /^[A-Za-z0-9_-]{11}$/.test(text(value, 20)) ? text(value, 20) : '';
}

async function pureHttpUpload(email, channelId, videoPath, title, description, privacy) {
    if (networkUploadInFlight) return fail('Another network upload is already running.', 'upload-in-progress');
    networkUploadInFlight = true;
    try {
        const boot = await bootstrapNetworkStudio(email, channelId);
        if (!boot.ok) return boot;
        const reauth = await ensureNetworkReauth(boot, email);
        if (!reauth || !reauth.ok) {
            return fail('Google requires a one-time reauth before this Gmail can upload. Open Gmail once, then retry.', 'reauth-required');
        }
        // The request-bound context is the missing piece that caused
        // CHALLENGE_PROMPT_TYPE_AUTHENTICATE when only cookies were sent.
        // mintStudioAttestation is pure HTTPS; when Google declines it the
        // createvideo challenge is reported explicitly instead of hidden.
        // The proof refreshes the browser session, but the verified replay
        // body does not carry reauthRequestInfo. Keep it out of the
        // synthesized mutation context so the body matches the captured
        // createvideo request exactly.
        const context = studioUploadContext(boot, null, channelId);
        const attestation = await mintStudioAttestation(boot, channelId, context, reauth);
        if (attestation.ok && context.request && typeof context.request === 'object') {
            if (attestation.eats) context.request.eats = attestation.eats;
            if (attestation.sessionToken) {
                context.request.sessionInfo = { token: attestation.sessionToken };
            }
            if (attestation.consistencyTokenJars) {
                context.request.consistencyTokenJars = attestation.consistencyTokenJars;
            }
            if (attestation.attestationResponseData) {
                context.request.attestationResponseData = attestation.attestationResponseData;
            }
        }
        if (process.env.VIDPULSE_DEBUG) {
            console.log('UPLOAD_CONTEXT_DEBUG ' + JSON.stringify({
                attestationOk: attestation.ok,
                attestationStage: attestation.stage,
                requestKeys: context.request ? Object.keys(context.request) : [],
                hasEats: !!(context.request && context.request.eats),
                hasSessionToken: !!(context.request && context.request.sessionInfo && context.request.sessionInfo.token),
                hasAttestationResponseData: !!(context.request && context.request.attestationResponseData),
                hasReauth: !!(context.request && context.request.reauthRequestInfo),
                delegation: context.user && context.user.delegationContext
                    ? context.user.delegationContext.externalChannelId : ''
            }));
        }

        const mime = mimeForVideo(videoPath);
        const size = fs.statSync(videoPath).size;
        const start = await request(`${UPLOAD_ORIGIN}/upload/studio?authuser=${encodeURIComponent(boot.authuser || '0')}`,
            'POST', uploadHostHeaders(boot, channelId, {
                'x-goog-upload-protocol': 'resumable',
                'x-goog-upload-command': 'start',
                'content-type': 'application/json',
                'content-length': '2'
            }), Buffer.from('{}', 'utf8'));
        if (!start.status) return fail('YouTube upload did not answer. Check your connection.', 'network-failed');
        if (start.status !== 200) {
            if (process.env.VIDPULSE_DEBUG) {
                console.log('UPLOAD_START_DEBUG ' + JSON.stringify({
                    status: start.status,
                    headers: start.headers || {},
                    raw: start.raw ? start.raw.toString('utf8').slice(0, 800) : ''
                }));
            }
            return fail(`YouTube upload start returned HTTP ${start.status}.`, 'upload-start-failed');
        }
        const sessionUrl = text(start.headers && start.headers['x-goog-upload-url'], 4000);
        if (!sessionUrl) return fail('YouTube did not return an upload session URL.', 'upload-session-missing');

        const finalize = await requestUpload(sessionUrl, uploadHostHeaders(boot, channelId, {
            'x-goog-upload-protocol': 'resumable',
            'x-goog-upload-command': 'upload, finalize',
            'x-goog-upload-offset': '0',
            'content-type': mime,
            'content-length': String(size)
        }), videoPath);
        if (!finalize.status) return fail('YouTube did not answer the upload finalize request.', 'network-failed');
        if (finalize.status !== 200) return fail(`YouTube upload finalize returned HTTP ${finalize.status}.`, 'upload-finalize-failed');
        if (finalize.json && finalize.json.status && finalize.json.status !== 'STATUS_SUCCESS') {
            return fail(`YouTube rejected the video: ${text(finalize.json.status, 120)}.`, 'upload-finalize-failed');
        }
        const resourceId = uploadCredentialToken(finalize);
        if (!resourceId) return fail('YouTube did not return a resource id for the uploaded video.', 'upload-token-missing');

        const frontendUploadId = `innertube_studio:${(crypto.randomUUID ? crypto.randomUUID() : crypto.randomBytes(16).toString('hex')).toUpperCase()}:0`;
        const delegationHeader = text(context.user && context.user.serializedDelegationContext, 4000);
        const createHeaders = studioHeaders(boot, delegationHeader
            ? { 'x-youtube-delegation-context': delegationHeader } : {});
        const createBody = {
            channelId,
            resourceId: { scottyResourceId: { id: resourceId } },
            frontendUploadId,
            initialMetadata: {
                title: { newTitle: title },
                privacy: { newPrivacy: privacy },
                draftState: { isDraft: privacy === 'PRIVATE' }
            },
            contentLevelProtection: { enableRequiresContentLevelProtection: false },
            presumedShort: false,
            context
        };
        if (process.env.VIDPULSE_DEBUG) {
            try {
                const out = path.join(storageDir(), 'pure-http-create-body.json');
                fs.writeFileSync(out, JSON.stringify(createBody, null, 2));
            } catch (e) { /* diagnostic only */ }
        }
        const created = await innertube(boot, 'upload/createvideo', createBody, createHeaders);
        if (!created.ok) return created;
        const challenge = responseChallenge(created.json);
        if (challenge) {
            return fail(`Google asked for a one-time "Verify it's you" challenge (${challenge}). No video was recorded.`, 'auth-challenge');
        }
        const videoId = validVideoId(created.json && created.json.videoId);
        if (!videoId) {
            if (process.env.VIDPULSE_DEBUG) {
                console.log('CREATEVIDEO_DEBUG ' + JSON.stringify({
                    status: created.status,
                    keys: Object.keys(created.json || {}).slice(0, 20),
                    error: text(created.json && created.json.error && (created.json.error.message || created.json.error.code), 300),
                    challenge
                }));
            }
            return fail(text(created.json && created.json.error && (created.json.error.message || created.json.error.code), 300) ||
                'YouTube did not return a video id. Nothing was recorded.', 'createvideo-failed');
        }

        let metadataWarning = '';
        {
            // PRIVATE createvideo leaves a Draft row unless the draft state is
            // explicitly removed. Always finalize so the saved video is a
            // real Private video, not an unfinished draft.
            const metadata = {
                context,
                encryptedVideoId: videoId,
                draftState: { operation: 'MDE_DRAFT_STATE_UPDATE_OPERATION_REMOVE_DRAFT_STATE' }
            };
            metadata.privacyState = { newPrivacy: privacy };
            if (description) metadata.description = { newDescription: description };
            const updated = await innertube(boot, 'video_manager/metadata_update', metadata, studioHeaders(boot));
            if (!updated.ok || (updated.json && updated.json.error)) {
                metadataWarning = 'The video was created, but YouTube did not apply all metadata changes.';
            }
        }

        const listed = await innertube(boot, 'creator/list_creator_videos', {
            context,
            filter: { channelIdIs: { value: channelId } },
            pageSize: 100,
            mask: { videoId: true, visibilitySetting: true }
        }, studioHeaders(boot));
        const row = listed.ok && Array.isArray(listed.json && listed.json.videos)
            ? listed.json.videos.find((v) => v && text(v.videoId, 20) === videoId)
            : null;
        return {
            ok: true,
            videoId,
            source: 'http-network',
            privacy,
            channelId,
            verified: !!row,
            readbackPrivacy: row ? text(row.visibilitySetting, 40) || null : null,
            warning: metadataWarning || null
        };
    } catch (e) {
        return fail(`Network upload failed: ${(e && e.message) || 'unknown error'}`, 'http-upload-failed');
    } finally {
        networkUploadInFlight = false;
    }
}

async function networkUploadVideo(payload) {
    const input = payload || {};
    const registry = loadRegistry();
    const destinationId = text(input.destinationId, 96);
    const record = registry.accounts[destinationId] || {};
    const email = normalizeEmail(input.email || record.email);
    if (!email || !record || record.authMode !== 'network') {
        return fail('Choose a connected Gmail network account first.', 'missing-network-account');
    }
    const videoPath = text(input.videoPath, 1000);
    if (!videoPath || !fs.existsSync(videoPath) || !fs.statSync(videoPath).isFile()) {
        return fail('Choose a video file from your PC first.', 'missing-video');
    }
    if (!mimeForVideo(videoPath)) return fail('Use an MP4, MOV, WebM, MKV or AVI video file.', 'unsupported-video');
    if (!fs.statSync(videoPath).size) return fail('The video file is empty.', 'empty-video');
    let channelId = text(input.channelId, 200);
    if (!channelId) {
        const saved = Array.isArray(record.channels) ? record.channels : [];
        channelId = text(saved[0] && saved[0].id, 200);
    }
    if (!channelId) return fail('Fetch channel info first so the upload knows which channel to use.', 'missing-channel');
    const title = text(input.title, 100) || path.basename(videoPath, path.extname(videoPath));
    const description = text(input.description, 5000);
    // Legacy normalization is intentionally unchanged: public/unlisted must be
    // explicitly requested; the separate UI "public" pref lives in the engine.
    const privacy = ['PRIVATE', 'UNLISTED', 'PUBLIC'].includes(String(input.privacy || '').toUpperCase())
        ? String(input.privacy).toUpperCase() : 'PRIVATE';

    const clipId = text(input.clipId, 120) || '';
    // Lazy require avoids a module-load cycle: both engines are wired into the
    // same main-process bridge. Manual PC-file uploads have no clipId; the
    // engine still checks them by global file hash.
    let clip = null;
    try {
        clip = require('./youtubeClipEngine');
    } catch (e) {
        clip = null;
    }
    const releaseClip = async () => {
        if (!clip || typeof clip.releaseUpload !== 'function') return;
        try {
            // videoPath lets the engine clear a hash-keyed manual-upload slot
            // when this upload has no clipId.
            await clip.releaseUpload({ clipId, videoPath });
        } catch (e) {
            console.warn('[YouTube Channels] Clip release failed: ' + text(e && e.message, 160));
        }
    };

    if (clip && typeof clip.authorizeUpload === 'function') {
        let authorization;
        try {
            authorization = await clip.authorizeUpload({ clipId, videoPath });
        } catch (e) {
            await releaseClip();
            return fail(`Network upload failed: ${(e && e.message) || 'unknown error'}`, 'http-upload-failed');
        }
        if (authorization && authorization.ok === false) {
            // Return the engine result verbatim: { ok:false, code:'duplicate-upload',
            // error } must reach the renderer before any network request. No
            // reservation was created for this call, so nothing to release.
            return authorization;
        }
    }

    let uploaded;
    try {
        uploaded = await pureHttpUpload(email, channelId, videoPath, title, description, privacy);
    } catch (e) {
        await releaseClip();
        throw e;
    }
    if (!uploaded.ok) {
        await releaseClip();
        return uploaded;
    }

    const videoId = uploaded.videoId;
    let commitWarning = null;
    if (clip && typeof clip.commitUpload === 'function') {
        try {
            const committed = await clip.commitUpload({
                clipId,
                videoPath,
                videoId,
                url: `https://www.youtube.com/watch?v=${videoId}`,
                title,
                description,
                channelId,
                destinationId,
                privacy
            });
            if (!committed || committed.ok !== true) {
                commitWarning = 'The video uploaded, but its source-clip record could not be saved.';
                console.warn('[YouTube Channels] Clip commit failed: ' + text(committed && committed.error, 160));
            }
        } catch (e) {
            commitWarning = 'The video uploaded, but its source-clip record could not be saved.';
            console.warn('[YouTube Channels] Clip commit failed: ' + text(e && e.message, 160));
        }
    }
    const upload = {
        id: `network-${videoId}`,
        videoId,
        title,
        description,
        privacy,
        channelId,
        url: `${ORIGIN}/watch?v=${videoId}`,
        filePath: videoPath,
        state: 'done',
        source: 'network',
        uploadSource: uploaded.source,
        warning: text([uploaded.warning, commitWarning].filter(Boolean).join(' '), 400) || null,
        verified: !!uploaded.verified,
        readbackPrivacy: uploaded.readbackPrivacy || null,
        createdAt: new Date().toISOString()
    };
    const current = loadRegistry();
    const target = current.accounts[destinationId] || {};
    target.uploads = Array.isArray(target.uploads) ? target.uploads : [];
    target.uploads.unshift(upload);
    target.uploads = target.uploads.slice(0, 50);
    target.updatedAt = upload.createdAt;
    current.accounts[destinationId] = target;
    saveRegistry(current);
    emit('ytc-event', { type: 'network-upload', destinationId, channelId, videoId });
    return { ok: true, upload, destinationId, videoId, warning: upload.warning };
}

// Finalize an already-created upload row. Used when createvideo succeeded but
// the video was intentionally left in Draft state (PRIVATE initialMetadata).
async function finalizeNetworkDraft(payload) {
    const input = payload || {};
    const email = normalizeEmail(input.email);
    const channelId = text(input.channelId, 200);
    const videoId = validVideoId(input.videoId);
    if (!email || !channelId || !videoId) return fail('Missing email, channel, or video id.', 'missing-arguments');
    const boot = await bootstrapNetworkStudio(email, channelId);
    if (!boot.ok) return boot;
    const reauth = await ensureNetworkReauth(boot, email);
    if (!reauth || !reauth.ok) return fail('Google requires a one-time reauth before this Gmail can finalize uploads.', 'reauth-required');
    const context = studioUploadContext(boot, null, channelId);
    const attestation = await mintStudioAttestation(boot, channelId, context, reauth);
    if (!attestation.ok) return { ok: false, stage: attestation.stage, error: attestation.error, code: 'attestation-failed' };
    if (!context.request || typeof context.request !== 'object') context.request = {};
    if (attestation.eats) context.request.eats = attestation.eats;
    if (attestation.sessionToken) context.request.sessionInfo = { token: attestation.sessionToken };
    if (attestation.consistencyTokenJars) context.request.consistencyTokenJars = attestation.consistencyTokenJars;
    if (attestation.attestationResponseData) context.request.attestationResponseData = attestation.attestationResponseData;
    const metadata = {
        context,
        encryptedVideoId: videoId,
        draftState: { operation: 'MDE_DRAFT_STATE_UPDATE_OPERATION_REMOVE_DRAFT_STATE' },
        privacyState: { newPrivacy: 'PRIVATE' }
    };
    const updated = await innertube(boot, 'video_manager/metadata_update', metadata, studioHeaders(boot));
    if (!updated.ok) return updated;
    return { ok: true, videoId, status: updated.status, keys: Object.keys(updated.json || {}).slice(0, 20) };
}

function setEmitter(fn) {
    emitter = typeof fn === 'function' ? fn : null;
}

module.exports = {
    setEmitter,
    listAccounts,
    getChannels,
    getInfo,
    getUploads,
    queueUpload,
    forgetChannel,
    sessionStatus,
    connectSession,
    connectNetworkAccount,
    openNetworkGmail,
    openNetworkYouTube,
    openNetworkChannel,
    recoverNetworkAccount,
    renameNetworkAccount,
    disconnectNetworkAccount,
    disconnectSession,
    getCreationForm,
    diagnoseCreationForm,
    validateHandle,
    createChannel,
    createNetworkChannels,
    discoverExistingNetworkChannel,
    networkUploadVideo,
    finalizeNetworkDraft,
    // exported for deterministic tests and live diagnostics; these contain no secrets
    bootstrapNetworkStudio,
    ensureStudioReauth,
    mintStudioAttestation,
    studioUploadContext,
    innertube,
    sapisidHash,
    buildCreationFormBody: creationFormBody,
    buildValidateHandleBody: validateHandleBody,
    buildCreateChannelBody: createChannelBody,
    normalizeCookie,
    normalizeHandle,
    extractChannelId,
    findFirst,
    parseYtcfg,
    // ROUND 47 identity helpers exported for deterministic regression tests.
    gmailIdentityFromTexts,
    resolveNetworkTarget,
    openPartitionFor,
    restoreCookiesIntoPartition
};
