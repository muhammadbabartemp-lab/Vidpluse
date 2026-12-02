/**
 * VidPulse desktop - YouTube publishing engine (main process only).
 *
 * No first-party VidPulse server calls and no cookies: the only network hosts
 * used here are Google's OAuth / YouTube Data API endpoints. OAuth client
 * secrets and refresh tokens are encrypted with Electron safeStorage and are
 * never returned to the renderer or written to logs.
 */
'use strict';

const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');
const https = require('https');
const config = require('../../config');
const jobQueue = require('./jobQueue');

const SCHEMA_VERSION = 1;
const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const VIDEOS_URL = 'https://www.googleapis.com/upload/youtube/v3/videos';
const THUMBNAILS_URL = 'https://www.googleapis.com/upload/youtube/v3/thumbnails/set';
const CHANNELS_URL = 'https://www.googleapis.com/youtube/v3/channels';
const ANALYTICS_URL = 'https://youtubeanalytics.googleapis.com/v2/reports';
const USERINFO_URL = 'https://www.googleapis.com/oauth2/v2/userinfo';
const WATCH_URL = 'https://www.youtube.com/watch?v=';
const SCOPE = [
    'https://www.googleapis.com/auth/youtube.upload',
    'https://www.googleapis.com/auth/youtube.readonly',
    'https://www.googleapis.com/auth/yt-analytics.readonly'
].join(' ');
const ALLOWED_HOSTS = new Set([
    'accounts.google.com', 'oauth2.googleapis.com', 'www.googleapis.com',
    'youtube.googleapis.com', 'youtubeanalytics.googleapis.com', 'upload.youtube.com'
]);
const DEFAULT_REDIRECT_URI = 'http://localhost';
const DEFAULT_CATEGORY = '22';
const CHUNK_SIZE = 4 * 1024 * 1024;
const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
const MAX_THUMBNAIL_BYTES = 2 * 1024 * 1024;
const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;
const SCHEDULER_MS = 30000;
const REQUEST_TIMEOUT_MS = 20000;
const KICK_DELAY_MS = 600;

const FILES = {
    client: 'youtube-oauth-client.enc',
    accounts: 'youtube-accounts.enc',
    destinations: 'youtube-destinations.json',
    queue: 'youtube-queue.json'
};
const QUEUE_STATES = ['queued', 'scheduled', 'uploading', 'done', 'failed', 'cancelled'];
const VISIBILITIES = ['private', 'unlisted', 'public'];
const DESTINATION_KEYS = ['name', 'visibility', 'categoryId', 'defaultTags', 'language', 'channelId'];

let emitter = null;
let scheduler = null;
let kickTimer = null;
let processing = false;
const pendingStates = new Map();
const cancelledStates = new Set();
const accessTokens = new Map();

/* ------------------------------------------------------------------ */
/* Small helpers                                                        */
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
    return { ok: false, error: text(error, 400) || 'YouTube publishing failed.', code: code || 'error' };
}

function asError(result) {
    const err = new Error((result && result.error) || 'YouTube publishing failed.');
    err.code = (result && result.code) || 'error';
    return err;
}

function abortError() {
    const err = new Error('Upload cancelled.');
    err.code = 'UPLOAD_CANCELLED';
    return err;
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

/** Test harnesses may override the folder; the app itself uses Electron userData. */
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

function atomicWrite(file, data) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.tmp-${process.pid}-${crypto.randomBytes(5).toString('hex')}`;
    try {
        fs.writeFileSync(tmp, data);
        fs.renameSync(tmp, file);
    } catch (err) {
        try { fs.unlinkSync(tmp); } catch (ignored) { /* cleanup is best effort */ }
        throw err;
    }
}

function readJson(file, fallback) {
    try {
        if (!fs.existsSync(file)) return fallback;
        const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
        return (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) ? parsed : fallback;
    } catch (e) {
        return fallback;
    }
}

function readEncryptedJson(name, fallback) {
    try {
        const file = filePath(name);
        if (!fs.existsSync(file)) return fallback;
        const storage = safeStorage();
        if (!storage) return fallback;
        const parsed = JSON.parse(storage.decryptString(fs.readFileSync(file)));
        return (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) ? parsed : fallback;
    } catch (e) {
        return fallback;
    }
}

function writeEncryptedJson(name, value) {
    const storage = safeStorage();
    if (!storage) throw new Error('Secure storage is unavailable');
    atomicWrite(filePath(name), storage.encryptString(JSON.stringify(value)));
}

/** Last line of defence: never echo a secret even if Google repeats one in an error. */
function redact(message) {
    let out = text(message, 400);
    const secrets = [];
    try {
        const client = loadClient();
        if (client && client.clientSecret) secrets.push(client.clientSecret);
    } catch (e) { /* ignore */ }
    try {
        const accounts = loadAccounts();
        Object.keys(accounts).forEach((id) => {
            if (accounts[id] && accounts[id].refreshToken) secrets.push(accounts[id].refreshToken);
        });
    } catch (e) { /* ignore */ }
    secrets.forEach((secret) => {
        if (secret && secret.length >= 8) out = out.split(secret).join('[redacted]');
    });
    return out;
}

function emit(type, payload) {
    try { if (emitter) emitter(type, payload); } catch (e) { /* events are a bonus */ }
}

function newId() {
    if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
    return crypto.randomBytes(16).toString('hex');
}

/* ------------------------------------------------------------------ */
/* Persisted state (all corrupt/missing files load as safe defaults)    */
/* ------------------------------------------------------------------ */

function loadClient() {
    const raw = readEncryptedJson('client', null);
    if (!raw) return null;
    const clientId = text(raw.clientId, 300);
    const clientSecret = text(raw.clientSecret, 600);
    const redirectUri = text(raw.redirectUri, 500);
    if (!clientId || !clientSecret || !redirectUri) return null;
    return { clientId, clientSecret, redirectUri };
}

function loadAccounts() {
    const raw = readEncryptedJson('accounts', {});
    const out = {};
    if (!raw || Array.isArray(raw)) return out;
    Object.keys(raw).forEach((key) => {
        const account = raw[key];
        const id = text(key, 96);
        if (!id || !account || typeof account !== 'object' || !account.refreshToken) return;
        out[id] = {
            destinationId: id,
            refreshToken: text(account.refreshToken, 2000),
            email: text(account.email, 200) || null,
            scope: text(account.scope, 1000) || null,
            connectedAt: text(account.connectedAt, 40) || null
        };
    });
    return out;
}

function saveAccounts(accounts) {
    writeEncryptedJson('accounts', accounts || {});
}

/** Destination settings are public JSON: only whitelisted, non-secret keys are kept. */
function sanitizeSettings(input) {
    const src = (input && typeof input === 'object' && !Array.isArray(input)) ? input : {};
    const out = {};
    DESTINATION_KEYS.forEach((key) => {
        if (src[key] === undefined || src[key] === null) return;
        out[key] = text(src[key], key === 'defaultTags' ? 500 : 200);
    });
    if (out.visibility && !VISIBILITIES.includes(out.visibility)) out.visibility = 'private';
    if (out.categoryId && !/^\d{1,6}$/.test(out.categoryId)) out.categoryId = DEFAULT_CATEGORY;
    return out;
}

function loadDestinations() {
    const raw = readJson(filePath('destinations'), {});
    if (!Array.isArray(raw.destinations)) return [];
    return raw.destinations
        .filter((d) => d && typeof d === 'object' && text(d.id, 96))
        .slice(0, 50)
        .map((d) => ({
            id: text(d.id, 96),
            name: text(d.name, 120) || 'My YouTube channel',
            settings: sanitizeSettings(d.settings)
        }));
}

function saveDestinations(destinations) {
    atomicWrite(filePath('destinations'), JSON.stringify({ schemaVersion: SCHEMA_VERSION, destinations }, null, 2) + '\n');
}

/** A successful sign-in must yield a visible destination, even the default one. */
function ensureDestination(id) {
    const destinations = loadDestinations();
    if (destinations.some((item) => item.id === id)) return;
    destinations.push({ id, name: id === 'default' ? 'My YouTube channel' : id, settings: {} });
    saveDestinations(destinations);
}

function publicDestination(destination, accounts) {
    const account = accounts && accounts[destination.id];
    const out = {
        id: destination.id,
        name: destination.name,
        connected: !!(account && account.refreshToken),
        settings: sanitizeSettings(destination.settings)
    };
    if (out.connected && account.email) out.email = account.email;
    return out;
}

function normalizeMetadata(input, job) {
    const src = (input && typeof input === 'object' && !Array.isArray(input)) ? input : {};
    let tags = [];
    if (Array.isArray(src.tags)) tags = src.tags.map((tag) => text(tag, 120)).filter(Boolean).slice(0, 15);
    else if (src.tags) tags = String(src.tags).split(',').map((tag) => text(tag, 120)).filter(Boolean).slice(0, 15);
    const visibility = VISIBILITIES.includes(String(src.visibility)) ? String(src.visibility) : 'private';
    const categoryId = /^\d{1,6}$/.test(String(src.categoryId || '')) ? String(src.categoryId) : DEFAULT_CATEGORY;
    return {
        title: text(src.title, 100) || text(job && job.title, 100) || 'Untitled video',
        description: text(src.description, 5000, true),
        tags,
        visibility,
        categoryId,
        thumbnailPath: src.thumbnailPath ? text(src.thumbnailPath, 1000) : null,
        channelId: text(src.channelId || (job && job.channelId), 200) || null,
        embeddable: src.embeddable !== false
    };
}

function normalizeScheduledAt(value) {
    if (value === null || value === undefined || value === '') return { ok: true, value: null };
    const ms = Date.parse(String(value));
    if (!Number.isFinite(ms) || ms <= Date.now() + 1000) {
        return fail('Choose a scheduled date and time in the future.', 'invalid-scheduled-at');
    }
    return { ok: true, value: new Date(ms).toISOString() };
}

function sanitizeRow(row) {
    return {
        id: text(row.id, 200),
        jobId: text(row.jobId, 200),
        channelId: row.channelId ? text(row.channelId, 200) : null,
        destinationId: text(row.destinationId, 96) || 'default',
        title: text(row.title, 100) || 'Untitled video',
        metadata: normalizeMetadata(row.metadata, row),
        state: QUEUE_STATES.includes(row.state) ? row.state : 'queued',
        progress: Math.max(0, Math.min(100, Number(row.progress) || 0)),
        scheduledAt: row.scheduledAt ? text(row.scheduledAt, 40) : null,
        youtubeUrl: row.youtubeUrl ? text(row.youtubeUrl, 500) : null,
        youtubeVideoId: row.youtubeVideoId ? text(row.youtubeVideoId, 64) : null,
        error: row.error ? text(row.error, 400) : null,
        warning: row.warning ? text(row.warning, 300) : null,
        createdAt: text(row.createdAt, 40) || new Date().toISOString(),
        updatedAt: text(row.updatedAt, 40) || null,
        cancelRequested: !!row.cancelRequested
    };
}

function loadQueue() {
    const raw = readJson(filePath('queue'), {});
    if (!Array.isArray(raw.items)) return [];
    return raw.items.filter((item) => item && typeof item === 'object' && text(item.id, 200))
        .slice(0, 500).map(sanitizeRow);
}

function saveQueue(items) {
    atomicWrite(filePath('queue'), JSON.stringify({ schemaVersion: SCHEMA_VERSION, items }, null, 2) + '\n');
}

function publicRow(row) {
    return {
        id: row.id, jobId: row.jobId, channelId: row.channelId,
        destinationId: row.destinationId, title: row.title, metadata: row.metadata,
        state: row.state, progress: row.progress, scheduledAt: row.scheduledAt,
        youtubeUrl: row.youtubeUrl, youtubeVideoId: row.youtubeVideoId,
        error: row.error, warning: row.warning, createdAt: row.createdAt
    };
}

function updateQueueItem(id, patch) {
    const items = loadQueue();
    const index = items.findIndex((row) => row.id === id);
    if (index < 0) return null;
    const next = { ...items[index], ...patch, updatedAt: new Date().toISOString() };
    items[index] = next;
    saveQueue(items);
    const event = { id: next.id, state: next.state, progress: next.progress };
    if (next.youtubeUrl) event.youtubeUrl = next.youtubeUrl;
    if (next.error) event.error = next.error;
    if (next.warning) event.warning = next.warning;
    emit('youtube-progress', event);
    return next;
}

/* ------------------------------------------------------------------ */
/* Network (https only, allowlisted Google hosts, short timeouts)       */
/* ------------------------------------------------------------------ */

function httpsRequest(url, method, headers, body, redirects) {
    return new Promise((resolve) => {
        let settled = false;
        const finish = (value) => {
            if (settled) return;
            settled = true;
            resolve(value);
        };
        const empty = { status: 0, json: null, headers: {}, raw: Buffer.alloc(0) };
        let target;
        try { target = new URL(url); } catch (e) {
            return finish(empty);
        }
        if (target.protocol !== 'https:' || !ALLOWED_HOSTS.has(target.hostname.toLowerCase())) {
            return finish(empty);
        }
        const req = https.request(target, { method, headers, timeout: REQUEST_TIMEOUT_MS }, (res) => {
            const status = res.statusCode || 0;
            // PUT is a resumable-upload chunk: never follow a redirect with it,
            // the 308 Range response drives the next chunk instead.
            if (method !== 'PUT' && [301, 302, 303, 307, 308].includes(status) &&
                res.headers.location && (redirects || 0) < 3) {
                res.resume();
                let next;
                try { next = new URL(res.headers.location, target); } catch (e) {
                    return finish(empty);
                }
                return finish(httpsRequest(
                    next.toString(),
                    (method === 'POST' && status === 303) ? 'GET' : method,
                    headers, body, (redirects || 0) + 1
                ));
            }
            const chunks = [];
            let length = 0;
            let overflow = false;
            res.on('data', (chunk) => {
                length += chunk.length;
                if (length > MAX_RESPONSE_BYTES) { overflow = true; res.destroy(); return; }
                chunks.push(chunk);
            });
            res.on('end', () => {
                const raw = Buffer.concat(chunks);
                let json = null;
                if (raw.length && !overflow) {
                    try { json = JSON.parse(raw.toString('utf8')); } catch (e) { /* not JSON */ }
                }
                finish({ status, headers: res.headers || {}, json, raw, truncated: overflow });
            });
            // destroy() emits close, not end. Without this guard an oversized
            // Google response leaves the upload promise pending forever.
            res.on('close', () => finish({ status: 0, json: null, headers: {}, raw: Buffer.alloc(0), truncated: overflow }));
            res.on('error', () => finish(empty));
        });
        req.on('timeout', () => req.destroy());
        req.on('error', () => finish(empty));
        if (body && body.length) req.write(body);
        req.end();
    });
}
function postForm(url, params) {
    const body = Buffer.from(new URLSearchParams(params).toString(), 'utf8');
    return httpsRequest(url, 'POST', {
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        'Content-Length': String(body.length),
        'Accept': 'application/json'
    }, body, 0);
}

function googleError(res, fallback, code) {
    if (!res || !res.status) return fail(fallback, code);
    let message = fallback;
    const json = res.json;
    if (json && typeof json === 'object') {
        const detail = json.error && typeof json.error === 'object'
            ? (json.error.message || json.error_description)
            : (json.error_description || json.message);
        if (detail) message = text(detail, 300);
    }
    return fail(redact(message), code);
}

/* ------------------------------------------------------------------ */
/* OAuth installed-app flow                                             */
/* ------------------------------------------------------------------ */

function validateClientJson(clientJson) {
    let raw = clientJson;
    if (typeof raw === 'string') {
        try { raw = JSON.parse(raw); } catch (e) {
            return fail('The OAuth client JSON could not be parsed.', 'invalid-client-json');
        }
    }
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        return fail('Paste the installed-app OAuth client JSON from Google Cloud.', 'invalid-client-json');
    }
    const installed = raw.installed || raw.web || raw;
    const clientId = text(installed.client_id || installed.clientId, 300);
    const clientSecret = text(installed.client_secret || installed.clientSecret, 600);
    let redirectUri = DEFAULT_REDIRECT_URI;
    if (Array.isArray(installed.redirect_uris) && installed.redirect_uris.length) {
        redirectUri = text(installed.redirect_uris[0], 500);
    } else if (installed.redirect_uri) {
        redirectUri = text(installed.redirect_uri, 500);
    }
    if (!clientId || !clientSecret) {
        return fail('The OAuth client JSON needs client_id and client_secret.', 'invalid-client-json');
    }
    // Desktop clients use a loopback URL, oob, or a custom app scheme.
    if (!/^https?:\/\/[^\s]+$/i.test(redirectUri) && !/^urn:[^\s]+$/i.test(redirectUri) &&
        !/^[a-z][a-z0-9+.-]*:[^\s]+$/i.test(redirectUri)) {
        return fail('The OAuth client has an invalid redirect URI.', 'invalid-redirect-uri');
    }
    return { ok: true, value: { clientId, clientSecret, redirectUri } };
}

function saveOAuthClient(payload) {
    const parsed = validateClientJson(payload && payload.clientJson);
    if (!parsed.ok) return parsed;
    if (!safeStorage()) {
        return fail('Secure storage is unavailable. Save OAuth details in the desktop app.', 'no-safe-storage');
    }
    const previous = loadClient();
    const unchanged = !!previous &&
        previous.clientId === parsed.value.clientId &&
        previous.clientSecret === parsed.value.clientSecret &&
        previous.redirectUri === parsed.value.redirectUri;
    try {
        writeEncryptedJson('client', parsed.value);
        if (!unchanged) {
            // Refresh tokens are bound to a client: old credentials must be reconnected.
            try { fs.unlinkSync(filePath('accounts')); } catch (e) { /* may not exist */ }
            accessTokens.clear();
            pendingStates.clear();
        }
    } catch (e) {
        return fail('The OAuth client could not be saved securely.', 'storage-failed');
    }
    return { ok: true, configured: true };
}

function startOAuth(payload) {
    // Optional convenience for builds whose IPC bridge has no dedicated
    // save-client channel: the renderer may pass the JSON along with the
    // sign-in request. It is still stored only through safeStorage.
    if (payload && payload.clientJson) {
        const saved = saveOAuthClient({ clientJson: payload.clientJson });
        if (!saved.ok) return saved;
    }
    const client = loadClient();
    if (!client) return fail('Save an installed-app OAuth client JSON first.', 'no-oauth-client');
    if (!safeStorage()) return fail('Secure storage is unavailable in this environment.', 'no-safe-storage');
    const destinationId = text(payload && payload.destinationId, 96) || 'default';
    const state = crypto.randomBytes(24).toString('hex');
    pendingStates.set(state, { destinationId, createdAt: Date.now() });
    if (pendingStates.size > 20) {
        for (const [key, value] of pendingStates) {
            if (Date.now() - value.createdAt > OAUTH_STATE_TTL_MS) pendingStates.delete(key);
        }
    }
    const url = new URL(AUTH_URL);
    url.searchParams.set('client_id', client.clientId);
    url.searchParams.set('redirect_uri', client.redirectUri);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('scope', SCOPE);
    url.searchParams.set('access_type', 'offline');
    url.searchParams.set('prompt', 'consent');
    url.searchParams.set('include_granted_scopes', 'false');
    url.searchParams.set('state', state);
    return { ok: true, authUrl: url.toString(), state };
}

function parseRedirect(value) {
    const raw = text(value, 4000);
    if (!/^https?:\/\//i.test(raw)) return { code: raw, state: '' };
    try {
        const url = new URL(raw);
        return {
            code: url.searchParams.get('code') || '',
            state: url.searchParams.get('state') || '',
            error: url.searchParams.get('error') || ''
        };
    } catch (e) {
        return { code: raw, state: '' };
    }
}

async function completeOAuth(payload) {
    const input = payload || {};
    const parsed = parseRedirect(input.code);
    const code = text(parsed.code || input.code, 2000);
    const state = text(input.state || parsed.state, 200);
    const pending = pendingStates.get(state);
    if (!pending) return fail('The sign-in session expired. Start sign-in again.', 'invalid-state');
    if (Date.now() - pending.createdAt > OAUTH_STATE_TTL_MS) {
        pendingStates.delete(state);
        return fail('The sign-in session expired. Start sign-in again.', 'invalid-state');
    }
    // A definitive answer consumes the state; a transient network failure
    // leaves it usable so the user can retry the same authorization code.
    if (parsed.error) {
        pendingStates.delete(state);
        return fail('Google sign-in was denied or cancelled. Start sign-in again.', 'oauth-denied');
    }
    if (!code) return fail('Paste the authorization code from the browser.', 'invalid-code');
    const client = loadClient();
    if (!client) return fail('Save an installed-app OAuth client JSON first.', 'no-oauth-client');
    if (!safeStorage()) return fail('Secure storage is unavailable in this environment.', 'no-safe-storage');

    const res = await postForm(TOKEN_URL, {
        code,
        client_id: client.clientId,
        client_secret: client.clientSecret,
        redirect_uri: client.redirectUri,
        grant_type: 'authorization_code'
    });
    if (res.status) pendingStates.delete(state);
    if (cancelledStates.has(state)) {
        cancelledStates.delete(state);
        accessTokens.delete(pending.destinationId);
        return fail('The sign-in was cancelled. Start sign-in again.', 'oauth-cancelled');
    }
    if (!res.status || (res.status !== 200 && res.status !== 201)) {
        return googleError(res, 'Google could not complete sign-in.', 'oauth-exchange-failed');
    }
    const refreshToken = text(res.json && res.json.refresh_token, 2000);
    if (!refreshToken) {
        return fail('Google did not return a refresh token. Approve access again.', 'no-refresh-token');
    }
    const initialAccessToken = text(res.json && res.json.access_token, 2000);
    const identity = initialAccessToken ? await fetchIdentity(initialAccessToken) : { ok: false, email: null };
    const accounts = loadAccounts();
    accounts[pending.destinationId] = {
        destinationId: pending.destinationId,
        refreshToken,
        email: identity.ok ? identity.email : null,
        scope: text(res.json && res.json.scope, 1000) || null,
        connectedAt: new Date().toISOString()
    };
    try {
        ensureDestination(pending.destinationId);
    } catch (e) {
        return fail('The destination could not be saved.', 'storage-failed');
    }
    try {
        saveAccounts(accounts);
    } catch (e) {
        return fail('The account could not be saved securely.', 'storage-failed');
    }
    accessTokens.delete(pending.destinationId);
    pendingStates.delete(state);
    return {
        ok: true,
        account: { id: pending.destinationId, destinationId: pending.destinationId, connected: true }
    };
}

async function getAccessToken(destinationId) {
    const id = text(destinationId, 96) || 'default';
    const cached = accessTokens.get(id);
    if (cached && cached.expiresAt > Date.now() + 1000) return { ok: true, token: cached.token };
    const client = loadClient();
    if (!client) return fail('Save an installed-app OAuth client JSON first.', 'no-oauth-client');
    const accounts = loadAccounts();
    const account = accounts[id];
    if (!account || !account.refreshToken) return fail('Connect a YouTube account first.', 'not-connected');

    const res = await postForm(TOKEN_URL, {
        client_id: client.clientId,
        client_secret: client.clientSecret,
        refresh_token: account.refreshToken,
        grant_type: 'refresh_token'
    });
    if (!res.status || (res.status !== 200 && res.status !== 201)) {
        if (res.status === 400 && res.json && res.json.error === 'invalid_grant') {
            delete accounts[id];
            try { saveAccounts(accounts); } catch (e) { /* best effort */ }
            accessTokens.delete(id);
            return fail('Google sign-in expired. Connect the account again.', 'token-revoked');
        }
        return googleError(res, 'Could not refresh the Google sign-in.', 'token-refresh-failed');
    }
    const token = text(res.json && res.json.access_token, 2000);
    if (!token) return fail('Google did not return an access token.', 'token-refresh-failed');
    const seconds = Number(res.json && res.json.expires_in);
    const lifetime = (Number.isFinite(seconds) && seconds > 0) ? seconds : 3600;
    // Never cache a token past its own lifetime. A short-lived token is fetched
    // again rather than reused after it has already expired.
    if (lifetime > 60) {
        accessTokens.set(id, { token, expiresAt: Date.now() + Math.max(30, lifetime - 90) * 1000 });
    } else {
        accessTokens.delete(id);
    }
    return { ok: true, token };
}

function disconnect(payload) {
    const id = text(payload && payload.destinationId, 96) || 'default';
    const accounts = loadAccounts();
    // Even when no token is stored, an in-flight OAuth flow for this
    // destination must not be allowed to reconnect it after "disconnect".
    for (const [state, value] of pendingStates) {
        if (value.destinationId === id) {
            cancelledStates.add(state);
            pendingStates.delete(state);
        }
    }
    if (!accounts[id]) return { ok: true, disconnected: false };
    delete accounts[id];
    try {
        saveAccounts(accounts);
    } catch (e) {
        return fail('The account could not be removed from secure storage.', 'storage-failed');
    }
    accessTokens.delete(id);
    return { ok: true, disconnected: true };
}

function saveDestination(payload) {
    const input = payload || {};
    const id = text(input.destinationId, 96);
    if (!id) return fail('A destination ID is required.', 'invalid-destination-id');
    const settings = sanitizeSettings(input.settings);
    const destinations = loadDestinations();
    let destination = destinations.find((item) => item.id === id);
    if (!destination) {
        destination = { id, name: settings.name || 'My YouTube channel', settings: {} };
        destinations.push(destination);
    }
    destination.settings = { ...destination.settings, ...settings };
    if (settings.name) destination.name = settings.name;
    try {
        saveDestinations(destinations);
    } catch (e) {
        return fail('The destination could not be saved.', 'storage-failed');
    }
    return { ok: true, destination: publicDestination(destination, loadAccounts()) };
}

/* ------------------------------------------------------------------ */
/* Video resolution + real resumable uploads                            */
/* ------------------------------------------------------------------ */

function allowedRoots() {
    const roots = [config.paths.userData, config.paths.temp, config.paths.output, storageDir()];
    const electron = electronModule();
    if (electron && electron.app && typeof electron.app.getPath === 'function') {
        try { roots.push(electron.app.getPath('userData')); } catch (e) { /* ignore */ }
    }
    return roots.map((root) => {
        try { return path.resolve(String(root)).toLowerCase(); } catch (e) { return ''; }
    }).filter(Boolean);
}

function withinRoots(candidate) {
    let absolute;
    try { absolute = path.resolve(String(candidate)).toLowerCase(); } catch (e) { return false; }
    return allowedRoots().some((root) => absolute === root || absolute.startsWith(root + path.sep.toLowerCase()));
}

function resolveJob(jobId) {
    const id = text(jobId, 200);
    if (!id) return fail('Select a completed video first.', 'invalid-job-id');
    let job = null;
    try { job = jobQueue.get(id); } catch (e) { job = null; }
    if (!job) return fail('That job was not found in My Jobs.', 'job-not-found');
    if (String(job.status || '').toLowerCase() !== 'completed') {
        return fail('Only completed videos can be uploaded to YouTube.', 'job-not-completed');
    }
    const videoPath = job.videoPath ? text(job.videoPath, 1000) : '';
    if (!videoPath || !withinRoots(videoPath)) {
        return fail('The video file is outside the VidPulse job folders.', 'video-path-not-allowed');
    }
    try {
        const stat = fs.statSync(videoPath);
        if (!stat.isFile() || !stat.size) return fail('The completed video file is empty or missing.', 'video-missing');
    } catch (e) {
        return fail('The completed video file is missing.', 'video-missing');
    }
    return { ok: true, job, videoPath };
}

function mimeForVideo(file) {
    const ext = path.extname(String(file)).toLowerCase();
    if (ext === '.webm') return 'video/webm';
    if (ext === '.mov') return 'video/quicktime';
    if (ext === '.mkv') return 'video/x-matroska';
    return 'video/mp4';
}

async function tryThumbnail(accessToken, videoId, thumbnailPath, isCancelled) {
    if (!thumbnailPath) return null;
    try {
        if (isCancelled && isCancelled()) return 'Thumbnail upload skipped: the upload was cancelled.';
        if (!withinRoots(thumbnailPath)) return 'Thumbnail path is outside the VidPulse folders; video uploaded without a custom thumbnail.';
        const stat = await fsp.stat(thumbnailPath);
        if (!stat.isFile() || !stat.size || stat.size > MAX_THUMBNAIL_BYTES) {
            return 'Thumbnail file is empty or larger than 2 MB; video uploaded without a custom thumbnail.';
        }
        const ext = path.extname(thumbnailPath).toLowerCase();
        const mime = ext === '.png' ? 'image/png' : (ext === '.jpg' || ext === '.jpeg') ? 'image/jpeg' : null;
        if (!mime) return 'Thumbnail must be a PNG or JPG; video uploaded without a custom thumbnail.';
        const body = await fsp.readFile(thumbnailPath);
        const url = `${THUMBNAILS_URL}?videoId=${encodeURIComponent(videoId)}&uploadType=media`;
        const res = await httpsRequest(url, 'POST', {
            'Authorization': `Bearer ${accessToken}`,
            'Content-Type': mime,
            'Content-Length': String(body.length)
        }, body, 0);
        if (!res.status || res.status < 200 || res.status >= 300) {
            return 'YouTube did not accept the custom thumbnail; video uploaded without it.';
        }
        return null;
    } catch (e) {
        // Thumbnails are optional; the video itself is already uploaded.
        return 'Custom thumbnail could not be read; video uploaded without it.';
    }
}

async function uploadVideo(options) {
    const { accessToken, videoPath, metadata, item } = options;
    const isCancelled = options.isCancelled || (() => false);
    const stat = await fsp.stat(videoPath);
    const size = stat.size;
    const mime = mimeForVideo(videoPath);
    let effectivePrivacy = metadata.visibility;
    const status = { privacyStatus: effectivePrivacy, embeddable: metadata.embeddable !== false };
    const scheduleMs = item && item.scheduledAt ? Date.parse(item.scheduledAt) : NaN;
    if (Number.isFinite(scheduleMs) && scheduleMs > Date.now()) {
        // YouTube only accepts publishAt on private videos, and only in the future.
        effectivePrivacy = 'private';
        status.privacyStatus = 'private';
        status.publishAt = new Date(scheduleMs).toISOString();
    }
    const body = Buffer.from(JSON.stringify({
        snippet: {
            title: metadata.title,
            description: metadata.description,
            tags: metadata.tags,
            categoryId: metadata.categoryId
        },
        status
    }), 'utf8');
    const initUrl = `${VIDEOS_URL}?uploadType=resumable&part=snippet%2Cstatus`;
    const init = await httpsRequest(initUrl, 'POST', {
        'Authorization': `Bearer ${accessToken}`,
        'Content-Type': 'application/json; charset=UTF-8',
        'Content-Length': String(body.length),
        'X-Upload-Content-Type': mime,
        'X-Upload-Content-Length': String(size),
        'Accept': 'application/json'
    }, body, 0);
    if (init.status !== 200 && init.status !== 201) {
        return googleError(init, 'YouTube refused to start the upload.', 'upload-init-failed');
    }
    let sessionUrl;
    try {
        sessionUrl = new URL(init.headers.location || '', initUrl).toString();
    } catch (e) {
        return fail('YouTube did not provide an upload session.', 'upload-init-failed');
    }
    if (!ALLOWED_HOSTS.has(new URL(sessionUrl).hostname.toLowerCase())) {
        return fail('YouTube returned an unrecognised upload host.', 'upload-init-failed');
    }

    const handle = await fsp.open(videoPath, 'r');
    let offset = 0;
    let iterations = 0;
    const maxIterations = Math.ceil(size / CHUNK_SIZE) * 4 + 10;
    try {
        while (offset < size) {
            if (isCancelled()) throw abortError();
            if (++iterations > maxIterations) return fail('The upload did not make progress.', 'upload-stalled');
            const wanted = Math.min(CHUNK_SIZE, size - offset);
            const buffer = Buffer.allocUnsafe(wanted);
            const read = await handle.read(buffer, 0, wanted, offset);
            if (!read.bytesRead) return fail('The video file could not be read.', 'video-read-failed');
            const chunk = buffer.subarray(0, read.bytesRead);
            const res = await httpsRequest(sessionUrl, 'PUT', {
                'Authorization': `Bearer ${accessToken}`,
                'Content-Type': mime,
                'Content-Range': `bytes ${offset}-${offset + read.bytesRead - 1}/${size}`,
                'Content-Length': String(read.bytesRead)
            }, chunk, 0);

            if (res.status === 200 || res.status === 201) {
                // A cancel that lands while the final chunk is in flight must
                // not be overwritten by the success write in processQueue().
                if (isCancelled()) throw abortError();
                const videoId = res.json && res.json.id ? text(res.json.id, 64) : '';
                if (!videoId) return fail('YouTube did not return a video ID.', 'upload-failed');
                const result = {
                    ok: true,
                    videoId,
                    youtubeUrl: WATCH_URL + encodeURIComponent(videoId),
                    title: metadata.title,
                    privacyStatus: effectivePrivacy
                };
                if (status.publishAt) result.scheduledAt = status.publishAt;
                if (metadata.thumbnailPath) {
                    const warning = await tryThumbnail(accessToken, videoId, metadata.thumbnailPath, isCancelled);
                    if (warning) result.warning = warning;
                }
                return result;
            }
            if (res.status === 308) {
                let next = offset + read.bytesRead;
                const range = res.headers && res.headers.range;
                if (range) {
                    const match = /bytes\s*=\s*0-(\d+)/i.exec(String(range));
                    if (match) {
                        const reported = Number(match[1]) + 1;
                        if (reported > offset && reported <= size) next = reported;
                    }
                }
                offset = Math.min(next, size);
                if (item) {
                    emit('youtube-progress', {
                        id: item.id, state: 'uploading',
                        progress: Math.min(99, Math.round(offset / size * 100))
                    });
                }
                continue;
            }
            return googleError(res, 'The YouTube upload failed.', 'upload-failed');
        }
        return fail('The upload finished without a video ID.', 'upload-failed');
    } finally {
        try { await handle.close(); } catch (e) { /* ignore */ }
    }
}

/* ------------------------------------------------------------------ */
/* Public API                                                           */
/* ------------------------------------------------------------------ */

function firstConnected(accounts) {
    return Object.keys(accounts).find((id) => !!accounts[id].refreshToken) || '';
}

async function authorizedJson(url, token) {
    const res = await httpsRequest(url, 'GET', {
        accept: 'application/json',
        authorization: `Bearer ${token}`
    }, null);
    if (!res.status || res.status < 200 || res.status >= 300) {
        return fail(`Google returned HTTP ${res.status || 0} for this request.`, 'google-http-error');
    }
    if (!res.json || typeof res.json !== 'object') {
        return fail('Google returned an unreadable response.', 'google-response-invalid');
    }
    return { ok: true, json: res.json };
}

async function fetchIdentity(accessToken) {
    const res = await authorizedJson(USERINFO_URL, accessToken);
    if (!res.ok) return res;
    return { ok: true, email: text(res.json.email, 200) || null, name: text(res.json.name, 200) || null };
}

async function getChannelInfo(payload) {
    const input = payload || {};
    const accounts = loadAccounts();
    const destinationId = text(input.destinationId, 96) || firstConnected(accounts);
    if (!destinationId) return fail('Connect a YouTube account first.', 'not-connected');
    if (!accounts[destinationId]) return fail('The selected YouTube account is not connected.', 'not-connected');
    const token = await getAccessToken(destinationId);
    if (!token.ok) return token;

    const url = new URL(CHANNELS_URL);
    url.searchParams.set('part', 'snippet,statistics,brandingSettings');
    url.searchParams.set('mine', 'true');
    url.searchParams.set('maxResults', '50');
    const channels = await authorizedJson(url.toString(), token.token);
    if (!channels.ok) return channels;
    const own = Array.isArray(channels.json.items) ? channels.json.items : [];
    if (!own.length) return fail('No YouTube channel is linked to this Google account.', 'no-channel');

    const primary = own[0];
    const snippet = primary.snippet && typeof primary.snippet === 'object' ? primary.snippet : {};
    const statistics = primary.statistics && typeof primary.statistics === 'object' ? primary.statistics : {};
    const branding = primary.brandingSettings && typeof primary.brandingSettings === 'object'
        ? primary.brandingSettings : {};
    const channel = {
        id: text(primary.id, 200),
        title: text(snippet.title, 200) || 'My YouTube channel',
        handle: text(snippet.customUrl, 200) || null,
        description: text(snippet.description, 5000, true),
        publishedAt: text(snippet.publishedAt, 40) || null,
        thumbnail: text(snippet.thumbnails && snippet.thumbnails.high && snippet.thumbnails.high.url, 600) || null,
        subscribers: Number(statistics.subscriberCount) || 0,
        views: Number(statistics.viewCount) || 0,
        videoCount: Number(statistics.videoCount) || 0,
        keywords: text(branding.channel && branding.channel.keywords, 500) || null
    };

    let analytics = null;
    let warning = null;
    try {
        const end = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
        const start = new Date(Date.now() - 28 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
        const reportUrl = new URL(ANALYTICS_URL);
        reportUrl.searchParams.set('ids', `channel==${channel.id}`);
        reportUrl.searchParams.set('startDate', start);
        reportUrl.searchParams.set('endDate', end);
        reportUrl.searchParams.set('metrics', 'views,estimatedMinutesWatched,subscribersGained,subscribersLost');
        reportUrl.searchParams.set('dimensions', 'day');
        reportUrl.searchParams.set('sort', 'day');
        const report = await authorizedJson(reportUrl.toString(), token.token);
        if (report.ok) {
            analytics = { start, end, rows: Array.isArray(report.json.rows) ? report.json.rows.slice(0, 31) : [] };
        } else {
            warning = report.error || 'Analytics could not be read for this account.';
        }
    } catch (e) {
        warning = redact((e && e.message) || 'Analytics could not be read for this account.');
    }

    return {
        ok: true,
        destinationId,
        account: accountEmail(destinationId, accounts),
        channel,
        channels: own.slice(1, 50).map((item) => ({
            id: text(item.id, 200),
            title: text(item.snippet && item.snippet.title, 200) || 'YouTube channel',
            handle: text(item.snippet && item.snippet.customUrl, 200) || null,
            thumbnail: text(item.snippet && item.snippet.thumbnails && item.snippet.thumbnails.high &&
                item.snippet.thumbnails.high.url, 600) || null
        })),
        analytics,
        warning
    };
}

function accountEmail(destinationId, accounts) {
    const account = accounts && accounts[destinationId];
    return account && account.email ? account.email : null;
}

async function refreshIdentity(payload) {
    const input = payload || {};
    const accounts = loadAccounts();
    const destinationId = text(input.destinationId, 96) || firstConnected(accounts);
    if (!destinationId || !accounts[destinationId]) return fail('Connect a YouTube account first.', 'not-connected');
    const token = await getAccessToken(destinationId);
    if (!token.ok) return token;
    const identity = await fetchIdentity(token.token);
    if (!identity.ok) return identity;
    accounts[destinationId].email = identity.email;
    try { saveAccounts(accounts); } catch (e) { return fail('The account could not be saved securely.', 'storage-failed'); }
    return { ok: true, destinationId, email: identity.email, name: identity.name };
}

function getStatus() {
    const accounts = loadAccounts();
    const destinations = loadDestinations().map((destination) => publicDestination(destination, accounts));
    const queueCounts = {
        queued: 0, scheduled: 0, uploading: 0, done: 0, failed: 0, cancelled: 0, total: 0
    };
    loadQueue().forEach((row) => {
        if (Object.prototype.hasOwnProperty.call(queueCounts, row.state)) queueCounts[row.state] += 1;
        queueCounts.total += 1;
    });
    return {
        ok: true,
        enabled: !!loadClient(),
        ready: !!loadClient() && destinations.some((destination) => destination.connected),
        destinations,
        queueCounts
    };
}

function setEmitter(fn) {
    emitter = typeof fn === 'function' ? fn : null;
}

async function testUpload(payload) {
    const input = payload || {};
    const resolved = resolveJob(input.jobId);
    if (!resolved.ok) return resolved;
    const accounts = loadAccounts();
    const metaInput = (input.metadata && typeof input.metadata === 'object') ? input.metadata : {};
    const destinationId = text(input.destinationId, 96) || text(metaInput.destinationId, 96) || firstConnected(accounts);
    if (!destinationId) return fail('Connect a YouTube account before uploading.', 'no-connected-account');
    if (!accounts[destinationId]) return fail('The selected YouTube destination is not connected.', 'not-connected');
    const metadata = normalizeMetadata(metaInput, resolved.job);
    // A test upload must always be private, regardless of what the form sends.
    metadata.visibility = 'private';
    const token = await getAccessToken(destinationId);
    if (!token.ok) return token;
    try {
        const upload = await uploadVideo({
            accessToken: token.token,
            videoPath: resolved.videoPath,
            metadata,
            item: null,
            isCancelled: () => false
        });
        if (!upload.ok) return upload;
        return { ok: true, upload: { ...upload, destinationId } };
    } catch (err) {
        return fail(redact((err && err.message) || 'The upload failed.'), (err && err.code) || 'upload-failed');
    }
}

function publish(payload) {
    const input = payload || {};
    const resolved = resolveJob(input.jobId);
    if (!resolved.ok) return resolved;
    const accounts = loadAccounts();
    const destinationId = text(input.destinationId, 96) || firstConnected(accounts);
    if (!destinationId) return fail('Connect a YouTube account before publishing.', 'no-connected-account');
    const known = loadDestinations().some((destination) => destination.id === destinationId);
    if (!known && !accounts[destinationId]) return fail('That destination does not exist.', 'unknown-destination');
    if (!accounts[destinationId]) return fail('The selected YouTube destination is not connected.', 'not-connected');
    const scheduled = normalizeScheduledAt(input.scheduledAt);
    if (!scheduled.ok) return scheduled;
    const metadata = normalizeMetadata(input.metadata, resolved.job);
    const now = new Date().toISOString();
    const row = sanitizeRow({
        id: newId(),
        jobId: text(input.jobId, 200),
        channelId: metadata.channelId,
        destinationId,
        title: metadata.title,
        metadata,
        state: scheduled.value ? 'scheduled' : 'queued',
        progress: 0,
        scheduledAt: scheduled.value,
        youtubeUrl: null,
        youtubeVideoId: null,
        error: null,
        createdAt: now,
        updatedAt: now
    });
    const items = loadQueue();
    items.push(row);
    try {
        saveQueue(items);
    } catch (e) {
        return fail('The queue could not be saved.', 'storage-failed');
    }
    emit('youtube-progress', { id: row.id, state: row.state, progress: 0 });
    kickScheduler();
    return { ok: true, queueItem: publicRow(row) };
}

function applyPatch(row, patch) {
    const src = (patch && typeof patch === 'object' && !Array.isArray(patch)) ? patch : {};
    if (src.title !== undefined) row.title = text(src.title, 100) || row.title;
    if (src.destinationId !== undefined) {
        const id = text(src.destinationId, 96);
        if (id) row.destinationId = id;
    }
    if (src.scheduledAt !== undefined) {
        const scheduled = normalizeScheduledAt(src.scheduledAt);
        if (!scheduled.ok) return scheduled;
        row.scheduledAt = scheduled.value;
    }
    if (src.metadata && typeof src.metadata === 'object') {
        row.metadata = normalizeMetadata(src.metadata, { title: row.title, channelId: row.channelId });
    }
    return { ok: true };
}

function queueAction(payload) {
    const input = payload || {};
    const id = text(input.id, 200);
    if (!id) return fail('A queue item ID is required.', 'invalid-id');
    const items = loadQueue();
    const index = items.findIndex((row) => row.id === id);
    if (index < 0) return fail('Queue item not found.', 'not-found');
    const action = text(input.action, 40);
    const row = { ...items[index] };

    if (action === 'release') {
        items.splice(index, 1);
        try { saveQueue(items); } catch (e) { return fail('The queue could not be saved.', 'storage-failed'); }
        const released = { ...publicRow(row), state: 'released' };
        emit('youtube-progress', { id, state: 'cancelled', progress: row.progress });
        return { ok: true, queueItem: released };
    }
    if (!['start', 'retry', 'cancel'].includes(action)) {
        return fail('Unknown queue action.', 'unknown-action');
    }
    const patched = applyPatch(row, input.patch);
    if (!patched.ok) return patched;

    if (action === 'cancel') {
        row.state = 'cancelled';
        row.cancelRequested = true;
    } else {
        row.cancelRequested = false;
        row.progress = 0;
        row.error = null;
        if (action === 'retry') {
            row.youtubeUrl = null;
            row.youtubeVideoId = null;
        }
        row.state = (row.scheduledAt && Date.parse(row.scheduledAt) > Date.now() + 1000) ? 'scheduled' : 'queued';
    }
    items[index] = row;
    try {
        saveQueue(items);
    } catch (e) {
        return fail('The queue could not be saved.', 'storage-failed');
    }
    emit('youtube-progress', {
        id: row.id, state: row.state, progress: row.progress,
        ...(row.youtubeUrl ? { youtubeUrl: row.youtubeUrl } : {}),
        ...(row.error ? { error: row.error } : {})
    });
    if (action !== 'cancel') kickScheduler();
    return { ok: true, queueItem: publicRow(row) };
}

function getQueue() {
    return { ok: true, items: loadQueue().map(publicRow) };
}

function isCancelRequested(id) {
    const row = loadQueue().find((item) => item.id === id);
    return !row || !!row.cancelRequested || row.state === 'cancelled';
}

/** Process at most one eligible item; safe to call from several schedulers. */
async function processQueue() {
    if (processing) return { ok: true, busy: true };
    processing = true;
    try {
        const now = Date.now();
        const item = loadQueue().find((row) =>
            row.state === 'queued' || (row.state === 'scheduled' && row.scheduledAt && Date.parse(row.scheduledAt) <= now)
        );
        if (!item) return { ok: true, idle: true };
        updateQueueItem(item.id, { state: 'uploading', progress: 0, error: null, cancelRequested: false });
        try {
            const token = await getAccessToken(item.destinationId);
            if (!token.ok) throw asError(token);
            const resolved = resolveJob(item.jobId);
            if (!resolved.ok) throw asError(resolved);
            const upload = await uploadVideo({
                accessToken: token.token,
                videoPath: resolved.videoPath,
                metadata: item.metadata,
                item,
                isCancelled: () => isCancelRequested(item.id)
            });
            if (!upload.ok) throw asError(upload);
            const current = loadQueue().find((row) => row.id === item.id);
            if (!current) return { ok: true, released: true };
            if (current.state === 'cancelled' || current.cancelRequested) return { ok: true, cancelled: true };
            updateQueueItem(item.id, {
                state: 'done', progress: 100, error: null, cancelRequested: false,
                youtubeUrl: upload.youtubeUrl, youtubeVideoId: upload.videoId,
                warning: upload.warning || null
            });
            return { ok: true, queueItem: getQueue().items.find((row) => row.id === item.id) };
        } catch (err) {
            const cancelled = err && err.code === 'UPLOAD_CANCELLED';
            const current = loadQueue().find((row) => row.id === item.id);
            if (!current) return { ok: true, released: true };
            if (current.state === 'cancelled' || current.cancelRequested) return { ok: true, cancelled: true };
            updateQueueItem(item.id, {
                state: cancelled ? 'cancelled' : 'failed',
                error: cancelled ? null : redact((err && err.message) || 'The upload failed.'),
                cancelRequested: false
            });
            return { ok: !cancelled, error: cancelled ? undefined : redact((err && err.message) || 'The upload failed.') };
        }
    } finally {
        processing = false;
    }
}

function kickScheduler() {
    if (kickTimer) return;
    kickTimer = setTimeout(() => {
        kickTimer = null;
        processQueue().catch(() => { /* queue errors are reported as row failures */ });
    }, KICK_DELAY_MS);
    if (typeof kickTimer.unref === 'function') kickTimer.unref();
}

/** A crash between "uploading" and the final write must not strand a row forever. */
function recoverStuckUploads() {
    const items = loadQueue();
    let recovered = 0;
    items.forEach((row) => {
        if (row.state !== 'uploading') return;
        row.state = 'queued';
        row.progress = 0;
        row.error = null;
        row.cancelRequested = false;
        row.updatedAt = new Date().toISOString();
        recovered += 1;
    });
    if (recovered) saveQueue(items);
    return { ok: true, recovered };
}

function startScheduler() {
    recoverStuckUploads();
    if (!scheduler) {
        scheduler = setInterval(() => {
            processQueue().catch(() => { /* queue errors are reported as row failures */ });
        }, SCHEDULER_MS);
        if (typeof scheduler.unref === 'function') scheduler.unref();
    }
    return { ok: true, running: true, intervalMs: SCHEDULER_MS };
}

function stopScheduler() {
    if (scheduler) clearInterval(scheduler);
    if (kickTimer) clearTimeout(kickTimer);
    scheduler = null;
    kickTimer = null;
    return { ok: true, running: false };
}

module.exports = {
    getStatus,
    setEmitter,
    getChannelInfo,
    refreshIdentity,
    saveOAuthClient,
    startOAuth,
    completeOAuth,
    disconnect,
    saveDestination,
    testUpload,
    publish,
    queueAction,
    getQueue,
    startScheduler,
    stopScheduler,
    recoverStuckUploads,
    processQueue,
    tick: processQueue
};
