'use strict';
/**
 * Plain-Node regression harness for ROUND 9 YouTube publishing.
 *   node scripts/test-youtube-publish.js
 *
 * No real Google/YouTube traffic and no Electron runtime are used: https,
 * fetch and the Electron module are stubbed before the engine is required.
 * All state lives in a fresh temp directory selected by VIDPULSE_YOUTUBE_DIR.
 */

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const EventEmitter = require('events');

const ROOT = path.resolve(__dirname, '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-youtube-harness-'));
process.env.VIDPULSE_YOUTUBE_DIR = TMP;

const CLIENT_ID = 'harness-client.apps.googleusercontent.com';
const CLIENT_SECRET = 'HARNESS_CLIENT_SECRET_7391';
const REFRESH_TOKEN = 'HARNESS_REFRESH_TOKEN_5528';
const REFRESH_TOKEN_B = 'HARNESS_REFRESH_TOKEN_9002';
const ACCESS_TOKEN = 'harness-access-token-2026';
const VIDEO_ID = 'HARNESSVIDEO1';
const DEST_ID = 'dest-1';
const DEST_B = 'dest-b';
const AUTH_PATH = '/o/oauth2/v2/auth';
const ALLOWED_HOSTS = new Set([
    'accounts.google.com', 'oauth2.googleapis.com', 'www.googleapis.com',
    'youtube.googleapis.com', 'upload.youtube.com'
]);
const FIRST_PARTY_HOST = /vidpulse|vidrush/i;
const ROW_KEYS = [
    'channelId', 'createdAt', 'destinationId', 'error', 'id', 'jobId', 'metadata',
    'progress', 'scheduledAt', 'state', 'title', 'youtubeUrl', 'youtubeVideoId'
].sort();
const META_KEYS = [
    'categoryId', 'channelId', 'description', 'embeddable', 'tags',
    'thumbnailPath', 'title', 'visibility'
].sort();

const networkCalls = [];
const consoleLines = [];
const engineTimers = [];
const events = [];
let failures = 0;
let rejectRefreshOnce = false;
let nextRefreshToken = REFRESH_TOKEN;

function shortError(err) {
    return String(err && err.message ? err.message : err).split('\n').slice(0, 4).join(' | ');
}

/* Capture every console write so secret leakage can be asserted at the end. */
for (const level of ['log', 'info', 'warn', 'error', 'debug']) {
    const original = console[level].bind(console);
    console[level] = (...args) => {
        consoleLines.push(args.map((a) => String(a)).join(' '));
        original(...args);
    };
}

/* Track timer handles created after this point; stopScheduler must clear them. */
const realSetTimeout = global.setTimeout.bind(global);
const realClearTimeout = global.clearTimeout.bind(global);
const realSetInterval = global.setInterval.bind(global);
const realClearInterval = global.clearInterval.bind(global);
global.setTimeout = function (fn, ms, ...args) {
    const handle = realSetTimeout(fn, ms, ...args);
    engineTimers.push({ kind: 'timeout', handle, cleared: false });
    return handle;
};
global.clearTimeout = function (handle) {
    const rec = engineTimers.find((t) => t.handle === handle);
    if (rec) rec.cleared = true;
    return realClearTimeout(handle);
};
global.setInterval = function (fn, ms, ...args) {
    const handle = realSetInterval(fn, ms, ...args);
    engineTimers.push({ kind: 'interval', handle, cleared: false });
    return handle;
};
global.clearInterval = function (handle) {
    const rec = engineTimers.find((t) => t.handle === handle);
    if (rec) rec.cleared = true;
    return realClearInterval(handle);
};

function hostOf(input) {
    try {
        if (input instanceof URL) return input.hostname.toLowerCase();
        const raw = String(input);
        return /^https?:\/\//i.test(raw) ? new URL(raw).hostname.toLowerCase() : '';
    } catch (e) {
        return '';
    }
}

/* The engine never uses fetch; record and block it anyway. */
global.fetch = async function (...args) {
    networkCalls.push({ url: String(args[0]), host: hostOf(args[0]), method: 'FETCH', headers: {}, via: 'fetch' });
    throw new Error('fetch is blocked in this harness');
};

function fakeRes(status, json, headers) {
    const res = new EventEmitter();
    res.statusCode = status;
    res.headers = headers || {};
    res.resume = () => {};
    process.nextTick(() => {
        if (json !== null && json !== undefined) res.emit('data', Buffer.from(JSON.stringify(json), 'utf8'));
        res.emit('end');
    });
    return res;
}

function respond(url, method, body, cb) {
    let status = 200;
    let json = null;
    const headers = {};
    const params = new URLSearchParams(body.toString('utf8'));
    if (url.hostname === 'oauth2.googleapis.com' && url.pathname === '/token') {
        const grant = params.get('grant_type');
        if (grant === 'authorization_code') {
            if (params.get('code') === 'REJECT_ME') {
                status = 400;
                json = {
                    error: 'invalid_grant',
                    error_description: 'Token exchange refused; leaked secret ' + CLIENT_SECRET
                };
            } else {
                json = {
                    refresh_token: nextRefreshToken,
                    access_token: ACCESS_TOKEN,
                    scope: 'https://www.googleapis.com/auth/youtube.upload',
                    expires_in: 3600
                };
            }
        } else if (grant === 'refresh_token') {
            if (rejectRefreshOnce) {
                rejectRefreshOnce = false;
                status = 400;
                json = {
                    error: 'invalid_request',
                    error_description: 'Refresh refused; leaked ' + REFRESH_TOKEN + ' and ' + CLIENT_SECRET
                };
            } else {
                json = { access_token: ACCESS_TOKEN, expires_in: 3600 };
            }
        } else {
            status = 400;
            json = { error: 'invalid_request' };
        }
    } else if (url.hostname === 'www.googleapis.com' && url.pathname.includes('/videos')) {
        if (method === 'POST') headers.location = 'https://www.googleapis.com/upload/youtube/v3/videos?upload_id=harness';
        else if (method === 'PUT') json = { id: VIDEO_ID };
    } else if (url.hostname === 'www.googleapis.com' && url.pathname.includes('/thumbnails')) {
        json = { id: VIDEO_ID };
    }
    cb(fakeRes(status, json, headers));
}

const http = require('http');
const https = require('https');
for (const mod of [http, https]) {
    mod.request = function (target, options, cb) {
        const url = target instanceof URL ? target : new URL(String(target));
        const method = String((options && options.method) || 'GET').toUpperCase();
        const requestHeaders = (options && options.headers) || {};
        networkCalls.push({ url: url.href, host: url.hostname.toLowerCase(), method, headers: requestHeaders });
        const req = new EventEmitter();
        let body = Buffer.alloc(0);
        req.write = (chunk) => {
            body = Buffer.concat([body, Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk))]);
        };
        req.end = () => {
            const record = networkCalls[networkCalls.length - 1];
            if (record) record.body = body.toString('utf8');
            process.nextTick(() => respond(url, method, body, cb));
        };
        req.destroy = () => {};
        return req;
    };
    mod.get = function (target, options, cb) {
        const req = mod.request(target, options, cb);
        req.end();
        return req;
    };
}

/* Reversible XOR keeps secrets out of the on-disk files (no plaintext). */
function xor(buf) {
    return Buffer.from(buf).map((byte) => byte ^ 0x5a);
}
const electronPath = require.resolve('electron', { paths: [ROOT] });
require.cache[electronPath] = {
    id: electronPath, filename: electronPath, loaded: true, children: [], paths: [],
    exports: {
        app: {
            getPath(name) {
                return name === 'userData' ? TMP : path.join(TMP, String(name));
            }
        },
        safeStorage: {
            isEncryptionAvailable: () => true,
            encryptString: (value) => xor(Buffer.from(String(value), 'utf8')),
            decryptString: (buf) => xor(buf).toString('utf8')
        }
    }
};

/* Stub jobQueue so no heavy renderer/worker modules are loaded. */
const jobs = new Map();
const jobQueuePath = require.resolve(path.join(ROOT, 'src', 'engine', 'jobQueue.js'));
require.cache[jobQueuePath] = {
    id: jobQueuePath, filename: jobQueuePath, loaded: true, children: [], paths: [],
    exports: { get: (id) => jobs.get(id) || null }
};

const videoDir = path.join(TMP, 'videos');
fs.mkdirSync(videoDir, { recursive: true });
const videoPath = path.join(videoDir, 'job-1.mp4');
fs.writeFileSync(videoPath, Buffer.from('plain node harness video bytes'));
jobs.set('job-completed', { id: 'job-completed', status: 'completed', videoPath, title: 'Harness Video' });
jobs.set('job-ready', { id: 'job-ready', status: 'ready', videoPath });
jobs.set('job-outside', { id: 'job-outside', status: 'completed', videoPath: path.join(os.tmpdir(), 'vp-outside-video.mp4') });
jobs.set('job-missing-file', { id: 'job-missing-file', status: 'completed', videoPath: path.join(videoDir, 'gone.mp4') });

const engine = require(path.join(ROOT, 'src', 'engine', 'youtubePublishEngine.js'));
engine.setEmitter((type, payload) => events.push({ type, payload }));

let queuedId = '';
let scheduledId = '';
let pendingState = '';

function okResult(result, label) {
    assert.ok(result && result.ok === true, label + ': expected ok:true, got ' + JSON.stringify(result));
    return result;
}

function badResult(result, code, label) {
    assert.ok(result && result.ok === false, label + ': expected ok:false, got ' + JSON.stringify(result));
    assert.strictEqual(result.code, code, label + ': expected code ' + code);
    assert.ok(typeof result.error === 'string' && result.error.length > 0, label + ': error must be a string');
    return result;
}

async function connect(destId) {
    const started = okResult(engine.startOAuth({ destinationId: destId }), 'connect/startOAuth');
    return okResult(await engine.completeOAuth({ code: 'EXCHANGE_OK', state: started.state }), 'connect/completeOAuth');
}

async function check(name, fn) {
    try {
        await fn();
        console.log('PASS ' + name);
    } catch (err) {
        failures++;
        console.log('FAIL ' + name + ': ' + shortError(err));
    }
}

async function main() {
    await check('temp-dir-and-status-secrecy', () => {
        const clientJson = JSON.stringify({
            installed: { client_id: CLIENT_ID, client_secret: CLIENT_SECRET, redirect_uris: ['http://localhost'] }
        });
        okResult(engine.saveOAuthClient({ clientJson }), 'saveOAuthClient');
        assert.ok(fs.existsSync(path.join(TMP, 'youtube-oauth-client.enc')), 'client file must be in VIDPULSE_YOUTUBE_DIR');
        const status = okResult(engine.getStatus(), 'getStatus');
        assert.strictEqual(status.enabled, true);
        assert.strictEqual(status.ready, false);
        assert.ok(Array.isArray(status.destinations));
        assert.ok(status.queueCounts && typeof status.queueCounts.total === 'number');
        const dump = JSON.stringify(status);
        assert.ok(!dump.includes(CLIENT_SECRET) && !dump.includes(REFRESH_TOKEN));
        assert.ok(!dump.includes('clientSecret') && !dump.includes('refreshToken'));
    });

    await check('oauth-client-invalid-json', () => {
        badResult(engine.saveOAuthClient({ clientJson: '{not json' }), 'invalid-client-json', 'malformed JSON');
        badResult(engine.saveOAuthClient({ clientJson: JSON.stringify({ installed: { client_id: 'x' } }) }),
            'invalid-client-json', 'missing client_secret');
        badResult(engine.saveOAuthClient({}), 'invalid-client-json', 'missing payload');
        assert.strictEqual(engine.getStatus().enabled, true, 'rejected input must not erase a valid client');
    });

    await check('oauth-start-url', () => {
        const started = okResult(engine.startOAuth({ destinationId: DEST_ID }), 'startOAuth');
        const url = new URL(started.authUrl);
        assert.strictEqual(url.protocol + '//' + url.host + url.pathname, 'https://accounts.google.com' + AUTH_PATH);
        assert.strictEqual(url.searchParams.get('client_id'), CLIENT_ID);
        assert.strictEqual(url.searchParams.get('state'), started.state);
        assert.ok(/^[0-9a-f]{48}$/.test(started.state), 'state must be 24 random bytes in hex');
        assert.strictEqual(url.searchParams.get('access_type'), 'offline');
        assert.ok(url.searchParams.get('scope').includes('youtube.upload'));
        assert.ok(!started.authUrl.includes(CLIENT_SECRET), 'auth URL must not contain the client secret');
        pendingState = started.state;
    });

    await check('oauth-exchange-rejected', async () => {
        const result = await engine.completeOAuth({ code: 'REJECT_ME', state: pendingState });
        assert.ok(result && result.ok === false, 'a rejected exchange must not throw and must return ok:false');
        assert.strictEqual(result.code, 'oauth-exchange-failed');
        assert.ok(typeof result.error === 'string' && result.error.length > 0);
        assert.ok(!result.error.includes(CLIENT_SECRET), 'error must redact the client secret');
        assert.ok(!result.error.includes(REFRESH_TOKEN), 'error must redact refresh tokens');
    });

    await check('oauth-connect-status-disconnect', async () => {
        okResult(engine.saveDestination({ destinationId: DEST_ID, settings: { name: 'Harness Channel' } }),
            'saveDestination initial');
        const connected = await connect(DEST_ID);
        assert.strictEqual(connected.account.destinationId, DEST_ID);
        assert.strictEqual(connected.account.connected, true);
        const accountsFile = path.join(TMP, 'youtube-accounts.enc');
        assert.ok(fs.existsSync(accountsFile), 'accounts must be stored in the temp dir');
        assert.ok(!fs.readFileSync(accountsFile).includes(REFRESH_TOKEN), 'refresh token must be encrypted on disk');
        badResult(await engine.completeOAuth({ code: 'x', state: 'not-a-state' }), 'invalid-state', 'unknown state');
        const status = okResult(engine.getStatus(), 'getStatus');
        assert.strictEqual(status.ready, true);
        const destination = status.destinations.find((d) => d.id === DEST_ID);
        assert.ok(destination && destination.connected === true);
        assert.ok(!JSON.stringify(status).includes(REFRESH_TOKEN));
        assert.strictEqual(okResult(engine.disconnect({ destinationId: DEST_ID }), 'disconnect').disconnected, true);
        assert.strictEqual(engine.getStatus().ready, false);
        assert.strictEqual(okResult(engine.disconnect({ destinationId: DEST_ID }), 'disconnect twice').disconnected, false);
        await connect(DEST_ID); // restore connection for publish tests
    });

    await check('refresh-token-error-redacted', async () => {
        rejectRefreshOnce = true;
        const result = await engine.testUpload({ jobId: 'job-completed' });
        assert.ok(result && result.ok === false, 'a rejected refresh must return ok:false without throwing');
        assert.strictEqual(result.code, 'token-refresh-failed');
        assert.ok(!result.error.includes(REFRESH_TOKEN), 'error must redact the stored refresh token');
        assert.ok(!result.error.includes(CLIENT_SECRET), 'error must redact the stored client secret');
    });

    await check('oauth-default-connect-creates-destination', async () => {
        const before = okResult(engine.getStatus(), 'status before default connect');
        assert.ok(!before.destinations.some((d) => d.id === 'default'), 'default destination must not pre-exist');
        const connected = await connect('default');
        assert.strictEqual(connected.account.destinationId, 'default');
        const after = okResult(engine.getStatus(), 'status after default connect');
        const def = after.destinations.find((d) => d.id === 'default');
        assert.ok(def, 'OAuth completion for default must create a destination row');
        assert.strictEqual(def.connected, true);
        assert.strictEqual(after.ready, true);
        okResult(engine.saveDestination({
            destinationId: 'default', settings: { name: 'Default Channel', visibility: 'unlisted' }
        }), 'save default settings');
        await connect('default');
        const again = okResult(engine.getStatus(), 'status after reconnect');
        const rows = again.destinations.filter((d) => d.id === 'default');
        assert.strictEqual(rows.length, 1, 'reconnect must not duplicate the destination');
        assert.strictEqual(rows[0].connected, true);
        assert.strictEqual(rows[0].settings.visibility, 'unlisted', 'reconnect must preserve saved settings');
        okResult(engine.disconnect({ destinationId: 'default' }), 'disconnect default');
    });

    await check('test-upload-uses-selected-destination', async () => {
        nextRefreshToken = REFRESH_TOKEN_B;
        await connect(DEST_B);
        nextRefreshToken = REFRESH_TOKEN;
        const beforeCalls = networkCalls.length;
        const result = okResult(await engine.testUpload({
            jobId: 'job-completed', destinationId: DEST_B, metadata: { title: 'Selected B' }
        }), 'testUpload selected destination');
        assert.strictEqual(result.upload.destinationId, DEST_B);
        const refreshCalls = networkCalls.slice(beforeCalls).filter((c) => /grant_type=refresh_token/.test(c.body || ''));
        assert.ok(refreshCalls.length > 0, 'a refresh-token request must be recorded');
        assert.ok(refreshCalls.some((c) => c.body.includes('refresh_token=' + encodeURIComponent(REFRESH_TOKEN_B))),
            'the selected destination refresh token must be used');
        assert.ok(!refreshCalls.some((c) => c.body.includes('refresh_token=' + encodeURIComponent(REFRESH_TOKEN))),
            'the first connected account must not be used');
        badResult(await engine.testUpload({
            jobId: 'job-completed', destinationId: 'dest-missing', metadata: { title: 'Nope' }
        }), 'not-connected', 'unknown destination must be rejected');
    });

    await check('destination-persist-and-validation', () => {
        const saved = okResult(engine.saveDestination({
            destinationId: DEST_ID,
            settings: {
                name: 'Harness Channel', visibility: 'public', categoryId: '22',
                defaultTags: 'one,two', channelId: 'UC-HARNESS', clientSecret: CLIENT_SECRET
            }
        }), 'saveDestination');
        assert.deepStrictEqual(Object.keys(saved.destination).sort(), ['connected', 'id', 'name', 'settings']);
        assert.ok(!JSON.stringify(saved.destination).includes(CLIENT_SECRET));
        const file = path.join(TMP, 'youtube-destinations.json');
        const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
        assert.strictEqual(parsed.schemaVersion, 1);
        assert.strictEqual(parsed.destinations[0].settings.visibility, 'public');
        assert.ok(!JSON.stringify(parsed).includes(CLIENT_SECRET));
        assert.ok(!JSON.stringify(parsed).includes('clientSecret'));
        badResult(engine.saveDestination({}), 'invalid-destination-id', 'empty destination');
        engine.saveDestination({ destinationId: DEST_ID, settings: { visibility: 'weird', categoryId: 'abc' } });
        const repaired = JSON.parse(fs.readFileSync(file, 'utf8')).destinations[0].settings;
        assert.strictEqual(repaired.visibility, 'private');
        assert.strictEqual(repaired.categoryId, '22');
        assert.deepStrictEqual(fs.readdirSync(TMP).filter((name) => name.includes('.tmp-')), []);
    });

    await check('public-destination-includes-safe-settings', () => {
        const saved = okResult(engine.saveDestination({
            destinationId: DEST_ID,
            settings: {
                name: 'Harness Channel', visibility: 'public', categoryId: '10',
                defaultTags: 'alpha,beta', language: 'en', channelId: 'UC-HARNESS',
                clientSecret: CLIENT_SECRET, refreshToken: REFRESH_TOKEN, accessToken: ACCESS_TOKEN
            }
        }), 'saveDestination with settings');
        assert.deepStrictEqual(Object.keys(saved.destination).sort(), ['connected', 'id', 'name', 'settings']);
        assert.strictEqual(saved.destination.settings.visibility, 'public');
        assert.strictEqual(saved.destination.settings.categoryId, '10');
        assert.strictEqual(saved.destination.settings.defaultTags, 'alpha,beta');
        assert.strictEqual(saved.destination.settings.channelId, 'UC-HARNESS');
        assert.strictEqual(saved.destination.settings.language, 'en');
        const fromStatus = okResult(engine.getStatus(), 'getStatus').destinations.find((d) => d.id === DEST_ID);
        assert.ok(fromStatus && fromStatus.settings, 'getStatus must expose destination settings');
        assert.strictEqual(fromStatus.settings.visibility, 'public');
        assert.strictEqual(fromStatus.settings.categoryId, '10');
        assert.strictEqual(fromStatus.settings.defaultTags, 'alpha,beta');
        const dump = JSON.stringify(fromStatus) + JSON.stringify(saved.destination);
        for (const secret of [CLIENT_SECRET, REFRESH_TOKEN, ACCESS_TOKEN]) assert.ok(!dump.includes(secret));
        for (const key of ['clientSecret', 'refreshToken', 'accessToken']) assert.ok(!dump.includes(key));
    });

    await check('publish-job-validation', () => {
        badResult(engine.publish({ jobId: 'missing', destinationId: DEST_ID }), 'job-not-found', 'unknown job');
        badResult(engine.publish({ jobId: 'job-ready', destinationId: DEST_ID }), 'job-not-completed', 'unfinished job');
        badResult(engine.publish({ jobId: 'job-outside', destinationId: DEST_ID }), 'video-path-not-allowed', 'outside path');
        badResult(engine.publish({ jobId: 'job-missing-file', destinationId: DEST_ID }), 'video-missing', 'missing file');
        badResult(engine.publish({ jobId: 'job-completed', destinationId: DEST_ID, scheduledAt: '2000-01-01T00:00:00Z' }),
            'invalid-scheduled-at', 'past schedule');
        const queued = okResult(engine.publish({
            jobId: 'job-completed', destinationId: DEST_ID, metadata: { title: 'Queued Test', visibility: 'unlisted' }
        }), 'publish queued');
        engine.stopScheduler();
        assert.strictEqual(queued.queueItem.state, 'queued');
        assert.strictEqual(queued.queueItem.progress, 0);
        assert.deepStrictEqual(Object.keys(queued.queueItem).sort(), ROW_KEYS);
        assert.ok(!JSON.stringify(queued.queueItem).includes(CLIENT_SECRET));
        queuedId = queued.queueItem.id;
        const future = new Date(Date.now() + 3600000).toISOString();
        const scheduled = okResult(engine.publish({
            jobId: 'job-completed', destinationId: DEST_ID, scheduledAt: future, metadata: { title: 'Scheduled Test' }
        }), 'publish scheduled');
        engine.stopScheduler();
        assert.strictEqual(scheduled.queueItem.state, 'scheduled');
        assert.strictEqual(scheduled.queueItem.scheduledAt, future);
        scheduledId = scheduled.queueItem.id;
    });

    await check('queue-row-shape', () => {
        const queue = okResult(engine.getQueue(), 'getQueue');
        assert.ok(queue.items.length >= 2, 'both published rows must be present');
        for (const row of queue.items) {
            assert.deepStrictEqual(Object.keys(row).sort(), ROW_KEYS);
            assert.deepStrictEqual(Object.keys(row.metadata).sort(), META_KEYS);
            assert.ok(['queued', 'scheduled', 'uploading', 'done', 'failed', 'cancelled'].includes(row.state));
            assert.strictEqual(typeof row.progress, 'number');
        }
        assert.ok(!JSON.stringify(queue).includes(REFRESH_TOKEN));
    });

    await check('queue-action-transitions', () => {
        const started = okResult(engine.queueAction({ id: queuedId, action: 'start' }), 'start');
        engine.stopScheduler();
        assert.strictEqual(started.queueItem.state, 'queued');
        const rescheduled = okResult(engine.queueAction({ id: scheduledId, action: 'start', patch: { scheduledAt: '' } }), 'start scheduled');
        engine.stopScheduler();
        assert.strictEqual(rescheduled.queueItem.state, 'queued');
        assert.strictEqual(okResult(engine.queueAction({ id: queuedId, action: 'cancel' }), 'cancel').queueItem.state, 'cancelled');
        const retried = okResult(engine.queueAction({ id: queuedId, action: 'retry' }), 'retry');
        engine.stopScheduler();
        assert.strictEqual(retried.queueItem.state, 'queued');
        assert.strictEqual(retried.queueItem.youtubeUrl, null);
        const released = okResult(engine.queueAction({ id: scheduledId, action: 'release' }), 'release');
        assert.strictEqual(released.queueItem.state, 'released');
        assert.ok(!engine.getQueue().items.some((row) => row.id === scheduledId), 'released row must be removed');
        badResult(engine.queueAction({}), 'invalid-id', 'missing id');
        badResult(engine.queueAction({ id: 'nope', action: 'start' }), 'not-found', 'unknown id');
        badResult(engine.queueAction({ id: queuedId, action: 'bogus' }), 'unknown-action', 'unknown action');
        badResult(engine.queueAction({ id: queuedId, action: 'start', patch: { scheduledAt: 'yesterday' } }),
            'invalid-scheduled-at', 'invalid patch');
        assert.strictEqual(engine.getQueue().items.find((row) => row.id === queuedId).state, 'queued',
            'an illegal patch must not mutate the row');
    });

    await check('emitter-progress-events', () => {
        assert.ok(events.length > 0, 'setEmitter must receive events');
        assert.ok(events.every((e) => e.type === 'youtube-progress'), 'only youtube-progress events expected');
        const states = events.map((e) => e.payload && e.payload.state);
        assert.ok(states.includes('queued') && states.includes('scheduled') && states.includes('cancelled'));
    });

    await check('scheduler-lifecycle', () => {
        const first = okResult(engine.startScheduler(), 'startScheduler');
        assert.strictEqual(first.running, true);
        assert.strictEqual(first.intervalMs, 30000);
        assert.strictEqual(okResult(engine.startScheduler(), 'startScheduler twice').running, true);
        assert.strictEqual(engine.stopScheduler().running, false);
        assert.ok(engineTimers.length > 0, 'timers should have been observed');
        assert.ok(engineTimers.every((t) => t.cleared), 'stopScheduler must clear every timer it created');
    });

    await check('process-queue-upload', async () => {
        const beforeCalls = networkCalls.length;
        const beforeEvents = events.length;
        const result = okResult(await engine.processQueue(), 'processQueue');
        assert.strictEqual(result.queueItem.state, 'done');
        assert.strictEqual(result.queueItem.progress, 100);
        assert.strictEqual(result.queueItem.youtubeVideoId, VIDEO_ID);
        assert.ok(result.queueItem.youtubeUrl.includes(VIDEO_ID));
        const fresh = events.slice(beforeEvents).map((e) => e.payload);
        assert.ok(fresh.some((p) => p.state === 'uploading'), 'uploading progress event expected');
        assert.ok(fresh.some((p) => p.state === 'done' && p.youtubeUrl), 'done event with youtubeUrl expected');
        assert.ok(networkCalls.length > beforeCalls, 'the upload must use the stubbed https path');
        assert.ok(networkCalls.some((c) => c.host === 'oauth2.googleapis.com'));
        assert.ok(networkCalls.some((c) => c.host === 'www.googleapis.com'));
        const idle = okResult(await engine.processQueue(), 'processQueue idle');
        assert.strictEqual(idle.idle, true);
    });

    await check('emitter-null-clears', () => {
        engine.setEmitter(null);
        const count = events.length;
        okResult(engine.queueAction({ id: queuedId, action: 'release' }), 'release after upload');
        assert.strictEqual(events.length, count, 'no events should be emitted after setEmitter(null)');
        engine.setEmitter((type, payload) => events.push({ type, payload }));
    });

    await check('resave-identical-client-preserves-auth', async () => {
        const clientJson = JSON.stringify({
            installed: { client_id: CLIENT_ID, client_secret: CLIENT_SECRET, redirect_uris: ['http://localhost'] }
        });
        const started = okResult(engine.startOAuth({ destinationId: DEST_ID }), 'start before identical resave');
        okResult(engine.saveOAuthClient({ clientJson }), 'resave identical client');
        const completed = okResult(await engine.completeOAuth({ code: 'EXCHANGE_OK', state: started.state }),
            'complete with state created before resave');
        assert.strictEqual(completed.account.destinationId, DEST_ID);
        const status = okResult(engine.getStatus(), 'status after identical resave');
        const dest = status.destinations.find((d) => d.id === DEST_ID);
        assert.ok(dest && dest.connected, 'accounts must survive an identical client re-save');
        assert.strictEqual(status.ready, true);
    });

    await check('resave-changed-client-resets-auth', async () => {
        const stale = okResult(engine.startOAuth({ destinationId: DEST_ID }), 'start before client change');
        const changed = JSON.stringify({
            installed: {
                client_id: 'different.apps.googleusercontent.com',
                client_secret: 'DIFFERENT_CLIENT_SECRET_4481',
                redirect_uris: ['http://localhost']
            }
        });
        okResult(engine.saveOAuthClient({ clientJson: changed }), 'save changed client');
        const status = okResult(engine.getStatus(), 'status after client change');
        assert.strictEqual(status.ready, false, 'changing the client must disconnect accounts');
        const dest = status.destinations.find((d) => d.id === DEST_ID);
        assert.ok(dest && dest.connected === false, 'stale account must be removed');
        badResult(await engine.completeOAuth({ code: 'EXCHANGE_OK', state: stale.state }), 'invalid-state',
            'pending states must be cleared on client change');
        // Restore the harness client and connection for the final hygiene checks.
        okResult(engine.saveOAuthClient({
            clientJson: JSON.stringify({
                installed: { client_id: CLIENT_ID, client_secret: CLIENT_SECRET, redirect_uris: ['http://localhost'] }
            })
        }), 'restore harness client');
        await connect(DEST_ID);
        assert.strictEqual(okResult(engine.getStatus(), 'restored status').ready, true);
    });

    await check('network-and-secret-hygiene', () => {
        assert.ok(networkCalls.length > 0, 'expected at least one stubbed network call');
        for (const call of networkCalls) {
            assert.ok(ALLOWED_HOSTS.has(call.host), 'unexpected host contacted: ' + call.host);
            assert.ok(!FIRST_PARTY_HOST.test(call.host), 'first-party VidPulse host contacted: ' + call.host);
            const keys = Object.keys(call.headers || {}).map((k) => k.toLowerCase());
            assert.ok(!keys.includes('cookie') && !keys.includes('set-cookie'), 'cookie header used for ' + call.host);
        }
        const files = [];
        (function walk(dir) {
            for (const name of fs.readdirSync(dir)) {
                const file = path.join(dir, name);
                if (fs.statSync(file).isDirectory()) walk(file);
                else files.push(file);
            }
        })(TMP);
        const output = consoleLines.join('\n');
        for (const secret of [CLIENT_SECRET, REFRESH_TOKEN, ACCESS_TOKEN]) {
            assert.ok(!output.includes(secret), 'a secret appeared in console output');
            for (const file of files) {
                assert.ok(!fs.readFileSync(file).includes(secret), 'plaintext secret in ' + path.basename(file));
            }
        }
    });

    await check('clean-exit-state', () => {
        engine.stopScheduler();
        assert.strictEqual(engine.tick, engine.processQueue, 'tick must alias processQueue');
        assert.ok(engineTimers.every((t) => t.cleared), 'no timer may be left active');
    });

    if (failures === 0) console.log('PASS all');
    else process.exitCode = 1;
}

main().catch((err) => {
    failures++;
    console.log('FAIL harness-setup: ' + shortError(err));
    process.exitCode = 1;
}).finally(() => {
    try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) { /* best effort */ }
});
