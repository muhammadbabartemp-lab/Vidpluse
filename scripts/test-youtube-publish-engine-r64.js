'use strict';
/**
 * ROUND 64 — YouTube Publishing engine reproduction harness.
 *
 *   node scripts/test-youtube-publish-engine-r64.js
 *
 * Plain Node, no Electron runtime and no network. The real engine is required
 * with stubbed safeStorage/jobQueue/https. Each check is a falsifiable user
 * symptom from the left-side YouTube Publishing pane.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const EventEmitter = require('events');

const ROOT = path.resolve(__dirname, '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-yt-publish-r64-'));
process.env.VIDPULSE_YOUTUBE_DIR = TMP;

let passCount = 0;
let failCount = 0;
function pass(name, detail) { passCount++; console.log('PASS ' + name + (detail ? ' — ' + detail : '')); }
function fail(name, detail) { failCount++; console.log('FAIL ' + name + ' — ' + detail); }
function check(name, ok, detail) { if (ok) pass(name, detail); else fail(name, detail); }

const networkCalls = [];
let putHook = null;
let tokenExpiresIn = 3600;
let overflowOnce = false;
let tokenNetworkFailOnce = false;
let authDelayHook = null;

function xor(buf) {
    return Buffer.from(buf).map((byte) => byte ^ 0x5a);
}
const electronPath = require.resolve('electron', { paths: [ROOT] });
require.cache[electronPath] = {
    id: electronPath, filename: electronPath, loaded: true, children: [], paths: [],
    exports: {
        app: { getPath: (name) => (name === 'userData' ? TMP : path.join(TMP, String(name))) },
        safeStorage: {
            isEncryptionAvailable: () => true,
            encryptString: (value) => xor(Buffer.from(String(value), 'utf8')),
            decryptString: (buf) => xor(buf).toString('utf8')
        }
    }
};

const jobs = new Map();
const jobQueuePath = require.resolve(path.join(ROOT, 'src', 'engine', 'jobQueue.js'));
require.cache[jobQueuePath] = {
    id: jobQueuePath, filename: jobQueuePath, loaded: true, children: [], paths: [],
    exports: { get: (id) => jobs.get(id) || null }
};
const videoDir = path.join(TMP, 'videos');
fs.mkdirSync(videoDir, { recursive: true });
const videoPath = path.join(videoDir, 'video.mp4');
fs.writeFileSync(videoPath, Buffer.from('round63 harness video'));
jobs.set('job-1', { id: 'job-1', status: 'completed', videoPath, title: 'Harness video' });

function response(status, json, headers) {
    const res = new EventEmitter();
    res.statusCode = status;
    res.headers = headers || {};
    res.resume = () => {};
    process.nextTick(() => {
        if (json !== undefined && json !== null) res.emit('data', Buffer.from(JSON.stringify(json)));
        res.emit('end');
    });
    return res;
}

const https = require('https');
https.request = function (target, options, cb) {
    const url = target instanceof URL ? target : new URL(String(target));
    const method = String((options && options.method) || 'GET').toUpperCase();
    const headers = (options && options.headers) || {};
    const record = { url: url.href, path: url.pathname, method, headers, body: '' };
    networkCalls.push(record);
    const req = new EventEmitter();
    req.write = (chunk) => { record.body += Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk); };
    req.end = () => {
        let status = 200;
        let json = null;
        const resHeaders = {};
        if (url.hostname === 'oauth2.googleapis.com' && url.pathname === '/token') {
            const params = new URLSearchParams(record.body);
            const grant = params.get('grant_type');
            if (grant === 'authorization_code') {
                if (params.get('code') === 'BAD') {
                    status = 400;
                    json = { error: 'invalid_request', error_description: 'code rejected' };
                } else {
                    json = { refresh_token: 'r64-refresh', access_token: 'r64-access', expires_in: 3600 };
                }
            } else if (grant === 'refresh_token') {
                json = { access_token: 'r64-access', expires_in: tokenExpiresIn };
            }
        } else if (url.pathname.includes('/videos')) {
            if (method === 'POST') {
                resHeaders.location = 'https://www.googleapis.com/upload/youtube/v3/videos?upload_id=r64';
            } else if (method === 'PUT' && putHook) {
                const hook = putHook;
                putHook = null;
                Promise.resolve(hook()).then(() => {
                    cb(response(200, { id: 'R64VIDEO1' }, resHeaders));
                }, (err) => {
                    status = 500;
                    json = { error: { message: String(err && err.message || err) } };
                    cb(response(status, json, resHeaders));
                });
                return;
            } else if (method === 'PUT') {
                json = { id: 'R64VIDEO1' };
            }
        } else if (url.pathname.includes('/channels')) {
            if (overflowOnce) {
                overflowOnce = false;
                const oversized = new EventEmitter();
                oversized.statusCode = 200;
                oversized.headers = {};
                oversized.resume = () => {};
                oversized.destroy = () => oversized.emit('close');
                process.nextTick(() => {
                    oversized.emit('data', Buffer.alloc(3 * 1024 * 1024, 120));
                    oversized.emit('close');
                });
                cb(oversized);
                return;
            }
            json = { items: [{ id: 'UC_R64', snippet: { title: 'R64 channel' } }] };
        } else if (url.pathname.includes('/thumbnails')) {
            json = { id: 'R64VIDEO1' };
        }
        if (url.pathname === '/token' && tokenNetworkFailOnce) {
            tokenNetworkFailOnce = false;
            status = 0;
            json = null;
        }
        if (url.pathname === '/token' && authDelayHook) {
            const hook = authDelayHook;
            authDelayHook = null;
            Promise.resolve(hook()).then(() => cb(response(status, json, resHeaders)));
            return;
        }
        cb(response(status, json, resHeaders));
    };
    return req;
};

const engine = require(path.join(ROOT, 'src', 'engine', 'youtubePublishEngine.js'));
const events = [];
engine.setEmitter((type, payload) => events.push({ type, payload }));

function initBody() {
    for (let i = networkCalls.length - 1; i >= 0; i--) {
        const call = networkCalls[i];
        if (call.method === 'POST' && call.path.includes('/videos') && call.body) {
            try { return JSON.parse(call.body); } catch (e) { return null; }
        }
    }
    return null;
}
function queueFile() {
    return path.join(TMP, 'youtube-queue.json');
}
function readQueue() {
    try { return JSON.parse(fs.readFileSync(queueFile(), 'utf8')).items || []; } catch (e) { return []; }
}
function writeQueue(items) {
    fs.writeFileSync(queueFile(), JSON.stringify({ schemaVersion: 1, items }, null, 2));
}
function lastInitPrivacy() {
    const body = initBody();
    return body && body.status && body.status.privacyStatus;
}

async function run() {
    console.log('--- R64 YouTube Publishing engine repro ---');
    const client = engine.saveOAuthClient({ clientJson: JSON.stringify({ installed: { client_id: 'r64-client', client_secret: 'r64-secret', redirect_uris: ['http://localhost'] } }) });
    check('setup-client-saved', client.ok === true, JSON.stringify(client));

    // Need a connected account for upload paths.
    const started = engine.startOAuth({ destinationId: 'default' });
    const connected = await engine.completeOAuth({ code: 'GOOD', state: started.state });
    check('setup-account-connected', connected.ok === true, JSON.stringify(connected));

    // 1. Test upload must be private even if the form says public.
    {
        networkCalls.length = 0;
        const result = await engine.testUpload({
            jobId: 'job-1', destinationId: 'default',
            metadata: { title: 'Public test', visibility: 'public' }
        });
        check('engine-test-upload-forces-private', result.ok === true && lastInitPrivacy() === 'private',
            'result=' + JSON.stringify(result) + ' initPrivacy=' + lastInitPrivacy());
    }

    // 2. A missed scheduled item retried later must not send a past publishAt.
    {
        networkCalls.length = 0;
        const queued = engine.publish({
            jobId: 'job-1', destinationId: 'default',
            scheduledAt: new Date(Date.now() - 60 * 1000).toISOString(),
            metadata: { title: 'Late schedule', visibility: 'public' }
        });
        // publish() rejects a past schedule, so seed a row that aged past its slot.
        const row = {
            id: 'r64-sched', jobId: 'job-1', destinationId: 'default', title: 'Late schedule',
            metadata: { title: 'Late schedule', visibility: 'public', tags: [], categoryId: '22', description: '', thumbnailPath: null, embeddable: true },
            state: 'scheduled', progress: 0, scheduledAt: new Date(Date.now() - 60 * 1000).toISOString(),
            youtubeUrl: null, youtubeVideoId: null, error: null, createdAt: new Date().toISOString(),
            updatedAt: null, cancelRequested: false
        };
        writeQueue([row]);
        const retried = engine.queueAction({ id: row.id, action: 'retry' });
        const processed = await engine.processQueue();
        const body = initBody();
        const publishAt = body && body.status && body.status.publishAt;
        check('expired-schedule-retry-has-no-past-publishAt', retried.ok === true && processed.ok === true && !publishAt,
            'queue=' + JSON.stringify(queued) + ' publishAt=' + publishAt + ' body=' + JSON.stringify(body && body.status));
    }

    // 3. A row left uploading by a crash must be recovered and retried.
    {
        writeQueue([{
            id: 'r64-stuck', jobId: 'job-1', destinationId: 'default', title: 'Stuck upload',
            metadata: { title: 'Stuck upload', visibility: 'private', tags: [], categoryId: '22', description: '', thumbnailPath: null, embeddable: true },
            state: 'uploading', progress: 30, scheduledAt: null, youtubeUrl: null, youtubeVideoId: null,
            error: null, createdAt: new Date().toISOString(), updatedAt: null, cancelRequested: false
        }]);
        engine.startScheduler();
        const before = readQueue()[0];
        await engine.processQueue();
        const after = readQueue()[0];
        check('crashed-upload-is-recovered', before.state !== 'uploading' && !!after && after.state !== 'uploading',
            'before=' + before.state + ' after=' + (after && after.state));
    }

    // 4. A cancel landing on the final PUT must win over the success write.
    {
        const row = {
            id: 'r64-cancel', jobId: 'job-1', destinationId: 'default', title: 'Cancel race',
            metadata: { title: 'Cancel race', visibility: 'private', tags: [], categoryId: '22', description: '', thumbnailPath: null, embeddable: true },
            state: 'queued', progress: 0, scheduledAt: null, youtubeUrl: null, youtubeVideoId: null,
            error: null, createdAt: new Date().toISOString(), updatedAt: null, cancelRequested: false
        };
        writeQueue([row]);
        putHook = async () => { engine.queueAction({ id: row.id, action: 'cancel' }); };
        await engine.processQueue();
        const after = readQueue()[0];
        check('cancel-wins-over-final-PUT', !!after && after.state === 'cancelled' && !after.youtubeUrl,
            'after=' + JSON.stringify({ state: after && after.state, youtubeUrl: after && after.youtubeUrl }));
    }

    // 5. Disconnecting a destination with no account must clear its pending OAuth state.
    {
        const pending = engine.startOAuth({ destinationId: 'pending-dest' });
        const disc = engine.disconnect({ destinationId: 'pending-dest' });
        const completed = await engine.completeOAuth({ code: 'GOOD', state: pending.state });
        check('disconnect-clears-pending-oauth', disc.ok === true && completed.ok === false && completed.code === 'invalid-state',
            'disconnect=' + JSON.stringify(disc) + ' complete=' + JSON.stringify(completed));
    }

    // 6. A failed OAuth attempt must consume the state so it cannot be replayed.
    {
        const pending = engine.startOAuth({ destinationId: 'replay-dest' });
        const bad = await engine.completeOAuth({ code: 'BAD', state: pending.state });
        const replay = await engine.completeOAuth({ code: 'GOOD', state: pending.state });
        check('oauth-state-single-use', bad.ok === false && replay.ok === false && replay.code === 'invalid-state',
            'bad=' + JSON.stringify(bad) + ' replay=' + JSON.stringify(replay));
    }

    // 7. A valid but rejected thumbnail must be reported, not silently ignored.
    {
        networkCalls.length = 0;
        const outside = path.join(os.tmpdir(), 'r64-outside-thumb.png');
        fs.writeFileSync(outside, Buffer.from('fake png'));
        const result = await engine.testUpload({
            jobId: 'job-1', destinationId: 'default',
            metadata: { title: 'Thumbnail warning', visibility: 'private', thumbnailPath: outside }
        });
        check('thumbnail-failure-is-reported', result.ok === true && !!result.upload.warning,
            JSON.stringify(result));
        fs.unlinkSync(outside);
    }

    // 8. An oversized Google response must settle instead of hanging forever.
    {
        overflowOnce = true;
        const result = await Promise.race([
            engine.getChannelInfo({ destinationId: 'default' }),
            new Promise((resolve) => setTimeout(() => resolve({ ok: false, error: 'TIMEOUT' }), 1500))
        ]);
        check('oversized-response-does-not-hang', result.ok === false && result.error !== 'TIMEOUT',
            JSON.stringify(result));
    }

    // 9. A token shorter than the cache safety margin must be fetched again.
    {
        tokenExpiresIn = 30;
        engine.disconnect({ destinationId: 'default' });
        const fresh = engine.startOAuth({ destinationId: 'default' });
        await engine.completeOAuth({ code: 'GOOD', state: fresh.state });
        const count = () => networkCalls.filter((call) =>
            call.path === '/token' && new URLSearchParams(call.body).get('grant_type') === 'refresh_token'
        ).length;
        const before = count();
        await engine.getChannelInfo({ destinationId: 'default' });
        await engine.getChannelInfo({ destinationId: 'default' });
        check('short-token-is-not-cached-past-expiry', count() - before >= 2,
            'refresh requests=' + (count() - before));
    }

    // 10. Disconnect during an in-flight token exchange must prevent reconnect.
    {
        const pending = engine.startOAuth({ destinationId: 'inflight-dest' });
        authDelayHook = async () => { engine.disconnect({ destinationId: 'inflight-dest' }); };
        const completed = await engine.completeOAuth({ code: 'GOOD', state: pending.state });
        const status = engine.getStatus();
        const dest = status.destinations.find((item) => item.id === 'inflight-dest');
        check('disconnect-cancels-inflight-signin', completed.ok === false && completed.code === 'oauth-cancelled' && !(dest && dest.connected),
            'complete=' + JSON.stringify(completed) + ' dest=' + JSON.stringify(dest));
    }

    // 11. A transient token-network failure must leave the code retryable.
    {
        const pending = engine.startOAuth({ destinationId: 'retry-dest' });
        tokenNetworkFailOnce = true;
        const first = await engine.completeOAuth({ code: 'GOOD', state: pending.state });
        const second = await engine.completeOAuth({ code: 'GOOD', state: pending.state });
        check('transient-token-failure-is-retryable', first.ok === false && second.ok === true,
            'first=' + JSON.stringify(first) + ' second=' + JSON.stringify(second));
    }

    // 12. Queue rows must carry the thumbnail warning emitted by the engine.
    {
        const row = {
            id: 'r64-warn', jobId: 'job-1', destinationId: 'default', title: 'Warn row',
            metadata: { title: 'Warn row', visibility: 'private', tags: [], categoryId: '22', description: '', thumbnailPath: null, embeddable: true },
            state: 'queued', progress: 0, scheduledAt: null, youtubeUrl: null, youtubeVideoId: null,
            error: null, createdAt: new Date().toISOString(), updatedAt: null, cancelRequested: false
        };
        writeQueue([row]);
        const outside = path.join(os.tmpdir(), 'r64-queue-thumb.png');
        fs.writeFileSync(outside, Buffer.from('fake png'));
        const updated = engine.queueAction({ id: row.id, action: 'start', patch: { metadata: { title: 'Warn row', thumbnailPath: outside } } });
        await engine.processQueue();
        const stored = readQueue()[0];
        check('queue-row-keeps-thumbnail-warning', !!stored && !!stored.warning,
            'updated=' + JSON.stringify(updated) + ' stored=' + JSON.stringify(stored && stored.warning));
        fs.unlinkSync(outside);
    }

    engine.stopScheduler();
    console.log('--- R64 engine repro summary: PASS ' + passCount + ' / FAIL ' + failCount + ' ---');
    process.exitCode = failCount ? 1 : 0;
}

run().catch((err) => {
    console.error('HARNESS ERROR', err && err.stack ? err.stack : err);
    process.exitCode = 2;
});
