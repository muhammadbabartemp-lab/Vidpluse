/**
 * VidPulse AI Desktop - Master License Keys (main process)
 * ========================================================
 * LOCAL-ONLY build: every request to the legacy site host is answered locally
 * (or blocked), never forwarded. Other hosts (Google, TikTok, Speechma, CDNs,
 * localhost) still pass through untouched.
 *
 *  - https license.php activate/check for a signed master key -> local token
 *    + unlimited lease in the exact JSON shape the renderer already expects.
 *  - Any other request to the legacy host -> local JSON 503, no network call.
 *  - Main-process http/https calls to the legacy host -> local response via
 *    the patched request(); desktop_job/desktop_log get a fabricated success.
 *  - Offline helpers (localActivate/localCheck/offlineSession) let the renderer
 *    keep a working unlimited session with no key and no server at all.
 *
 * This file lives in ota/ + is loaded by bootstrap.js: both ship inside the
 * installer and are NEVER replaced by quick updates.
 *
 * Keep SECRET identical to scripts/license-secret.json (keygen side).
 */
'use strict';

const { session, net } = require('electron');
const crypto = require('crypto');

const SECRET = 'b086c7fbf025f1873521c5fe65eb67ae5bbc2063d2383d8865ac0305f0bb52ea';
const LICENSE_PATH = '/api/license.php';
const LEGACY_HOST = 'vidpulseai.site';
const LOCAL_ONLY_ERROR = 'Local-only mode: online services are disabled';

/** The one host this build refuses to contact; subdomains count too. */
function isLegacySite(url) {
    try {
        const host = String(new URL(url).hostname || '').toLowerCase();
        return host === LEGACY_HOST || host.endsWith('.' + LEGACY_HOST);
    } catch (e) { return false; }
}

const TYPE_LABEL = { ADMIN: 'Admin', UNLTD: 'Unlimited', LIFE: 'Lifetime' };

// Synthetic unlimited offline session (no key was ever entered). The signature is
// computed from SECRET so it looks like a regular master key to other code paths,
// but localCheck intentionally trusts the is_local_offline flag first.
const OFFLINE_SERIAL = 'LOCAL0000';
const OFFLINE_EXPIRY = '00000000';
const OFFLINE_KEY = `VP-UNLTD-${OFFLINE_SERIAL}-${OFFLINE_EXPIRY}-${crypto.createHmac('sha256', SECRET).update(`UNLTD|${OFFLINE_SERIAL}|${OFFLINE_EXPIRY}`).digest('hex').slice(0, 10).toUpperCase()}`;
function offlineInfo() {
    return { key: OFFLINE_KEY, type: 'UNLTD', serial: OFFLINE_SERIAL, expiry: OFFLINE_EXPIRY, expiresAt: null };
}

/** Verify a master key: format + HMAC signature + expiry. Returns info or null. */
function verifyKey(keyCode) {
    const norm = String(keyCode || '').trim().toUpperCase().replace(/\s+/g, '');
    const m = norm.match(/^VP-(ADMIN|UNLTD|LIFE)-([0-9A-F]{8})-([0-9]{8}|00000000)-([0-9A-F]{10})$/);
    if (!m) return null;
    const [, type, serial, expiry, sig] = m;
    const expected = crypto.createHmac('sha256', SECRET)
        .update(`${type}|${serial}|${expiry}`)
        .digest('hex').slice(0, 10).toUpperCase();
    if (sig !== expected) return null;
    let expiresAt = null;
    if (expiry !== '00000000') {
        const ts = Date.parse(`${expiry.slice(0, 4)}-${expiry.slice(4, 6)}-${expiry.slice(6, 8)}T23:59:59Z`);
        if (!isFinite(ts) || ts < Date.now()) return null; // expired -> local activation refuses it
        expiresAt = new Date(ts).toISOString();
    }
    return { key: norm, type, serial, expiry, expiresAt };
}

const b64u = (buf) => Buffer.from(buf).toString('base64')
    .replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');

/** Local HS256 JWT the renderer accepts (Auth.tokenExpired only checks exp) */
function makeToken(info) {
    const header = b64u(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
    const exp = info.expiresAt ? Math.floor(Date.parse(info.expiresAt) / 1000) : 4102444800; // 2100-01-01
    const payload = b64u(JSON.stringify({
        sub: 'master-' + info.serial.toLowerCase(),
        role: info.type === 'ADMIN' ? 'admin' : 'user',
        email: `master_${info.serial.toLowerCase()}@master.local`,
        iat: Math.floor(Date.now() / 1000),
        exp,
    }));
    const sig = b64u(crypto.createHmac('sha256', SECRET).update(`${header}.${payload}`).digest());
    return `${header}.${payload}.${sig}`;
}

/** Lease + user in the same JSON shape the normal server activation returns */
function buildSession(info, deviceId) {
    const lease = {
        key_code: info.key,
        is_master: true,
        master_type: info.type,
        is_unlimited: true,
        lifetime: info.type === 'LIFE',
        plan: {
            name: TYPE_LABEL[info.type] || 'Unlimited',
            daily_video_limit: 0,   // 0 = unlimited
            daily_hours: 0,         // 0 = unlimited
            max_video_mins: 0,      // 0 = unlimited
        },
        device_id: String(deviceId || ''),
        expires_at: info.expiresAt, // null = never
        activated_at: new Date().toISOString(),
    };
    const user = {
        id: 0,
        name: `Master ${info.serial}`,
        email: `master_${info.serial.toLowerCase()}@master.local`,
        role: info.type === 'ADMIN' ? 'admin' : 'user',
        license_active: true,
        license_expires_at: info.expiresAt,
        is_unlimited: true,
    };
    return { token: makeToken(info), user, lease };
}

/** Activate a signed master key locally (no server, no lease file required). */
function localActivate(keyCode, deviceId) {
    const norm = String(keyCode || '').trim().toUpperCase().replace(/\s+/g, '');
    if (norm === OFFLINE_KEY) {
        return { success: true, message: 'Local offline session is active.', ...offlineSession(deviceId) };
    }
    const info = verifyKey(norm);
    if (!info) return { success: false, error: 'Invalid or expired master key.' };
    const made = buildSession(info, deviceId);
    console.log(`[MasterKeys] local activate: ${info.type} key ${info.serial}`);
    return { success: true, message: `Master license activated — ${TYPE_LABEL[info.type] || 'Unlimited'} access.`, ...made };
}

/** Validate a saved lease locally. Offline leases stay valid forever without any network. */
function localCheck(lease, deviceId) {
    // No saved lease (fresh install, no key ever entered) is a valid local-only
    // session too — never lock the renderer out waiting for a server that is gone.
    if (!lease || lease.is_local_offline === true) {
        const offlineLease = (lease && lease.is_local_offline === true) ? lease : null;
        const made = buildSession(offlineInfo(), deviceId || (offlineLease && offlineLease.device_id));
        made.lease.is_local_offline = true;
        made.lease.is_unlimited = true;
        made.lease.key_code = (offlineLease && offlineLease.key_code) || OFFLINE_KEY;
        return { success: true, valid: true, message: 'Local offline session is active.', ...made };
    }
    const keyCode = lease && (lease.key_code || (typeof lease === 'string' ? lease : ''));
    const info = verifyKey(keyCode);
    if (!info) return { success: false, valid: false, message: 'No valid local license.' };
    const made = buildSession(info, deviceId || lease.device_id);
    return { success: true, valid: true, message: 'Master license is active.', ...made };
}

/** Unlimited session for a fresh install: no key, no server, no network. */
function offlineSession(deviceId) {
    const made = buildSession(offlineInfo(), deviceId);
    made.lease.is_local_offline = true;
    made.lease.is_unlimited = true;
    return made;
}

/** JSON response for the renderer's fetch() */
function jsonResponse(obj, status = 200) {
    return new Response(JSON.stringify(obj), {
        status,
        headers: { 'Content-Type': 'application/json' },
    });
}

/** True when the URL is one of the two license endpoints we handle locally */
function matchLicenseAction(url) {
    let u;
    try { u = new URL(url); } catch (e) { return null; }
    if (!u.pathname.endsWith(LICENSE_PATH)) return null;
    const action = u.searchParams.get('action');
    return (action === 'activate' || action === 'check') ? action : null;
}

/**
 * Install the interceptor. The legacy host is answered locally (or blocked);
 * every unrelated host passes through untouched via net.fetch.
 */
function install() {
    const s = session.defaultSession;
    if (s.__vpMasterKeysInstalled) return;
    s.__vpMasterKeysInstalled = true;

    s.protocol.handle('https', async (request) => {
        if (!isLegacySite(request.url)) {
            // Google, TikTok, Speechma, CDNs, localhost... exact passthrough.
            // bypassCustomProtocolHandlers avoids recursion into this handler.
            return net.fetch(request, { bypassCustomProtocolHandlers: true });
        }

        const action = matchLicenseAction(request.url);
        if (action) {
            let body = {};
            try { body = JSON.parse(await request.text()); } catch (e) {}
            const info = verifyKey(body && body.key_code);

            if (info) {
                // Signed master key: answer locally, no server involved (works offline too)
                const made = buildSession(info, body.device_id);
                const message = action === 'activate'
                    ? `Master license activated — ${TYPE_LABEL[info.type]} access.`
                    : 'Master license is active.';
                console.log(`[MasterKeys] ${action}: ${info.type} key ${info.serial} accepted locally`);
                if (action === 'activate') return jsonResponse({ success: true, message, ...made });
                return jsonResponse({ success: true, valid: true, message, ...made });
            }
        }

        // Any other request to the legacy host is blocked locally, never forwarded.
        return jsonResponse({ success: false, error: LOCAL_ONLY_ERROR }, 503);
    });

    console.log('[MasterKeys] Local-only network guard active (legacy host blocked, other hosts pass through)');
}

// ---------------------------------------------------------------------------
// Main-process network patch (video pipeline)
// ---------------------------------------------------------------------------
// The local render pipeline (jobQueue/localPipelineWorker -> apiClient/axios)
// runs in the MAIN process over node http/https, which the session-level
// protocol handler cannot see. Every main-process request to the legacy host is
// intercepted here:
//   desktop_job.php?action=start      -> success + video_id + unlimited plan
//   desktop_job.php (other actions)   -> success (fire-and-forget reporting)
//   desktop_log.php                   -> success
//   anything else on that host       -> local 503 JSON, never forwarded
// All other hosts keep using the real Node http/https implementation.
// Patched in bootstrap.js before main.js loads -> survives every quick update.

const DESKTOP_JOB_RE = /\/api\/desktop_job\.php/;
const DESKTOP_LOG_RE = /\/api\/desktop_log\.php/;

/**
 * Build a fake http.ClientRequest that answers once with local JSON and never
 * touches the network. Mirrors the shape axios/follow-redirects rely on.
 */
function fabricateResponse(args, options, urlStr, statusCode, payload) {
    const EventEmitter = require('events');
    // Full fake socket: follow-redirects calls socket.setTimeout(),
    // axios calls socket.setKeepAlive()/socket.on('error') on it
    const socket = new EventEmitter();
    socket.setTimeout = () => {};
    socket.setNoDelay = () => {};
    socket.setKeepAlive = () => {};
    socket.destroy = () => {};
    socket.address = () => ({ address: '127.0.0.1', port: 443 });
    socket.ref = () => {};
    socket.unref = () => {};
    socket.remoteAddress = '127.0.0.1';
    socket.remotePort = 443;
    socket.writable = true;
    socket.readable = true;

    const req = new EventEmitter();
    req.socket = socket;
    req.connection = socket;
    req.aborted = false;
    req._ended = false;
    req._timeoutTimer = null;
    req.write = () => true;
    req.abort = () => { if (req.aborted) return; req.aborted = true; if (req._timeoutTimer) { clearTimeout(req._timeoutTimer); req._timeoutTimer = null; } req.emit('close'); };
    req.destroy = (err) => {
        if (req.aborted) return;
        req.aborted = true;
        if (req._timeoutTimer) { clearTimeout(req._timeoutTimer); req._timeoutTimer = null; }
        if (err && req.listenerCount('error') > 0) req.emit('error', err);
        req.emit('close');
    };
    req.end = () => {
        if (req._ended) return req; // real Node throws on write-after-end; just ignore
        req._ended = true;
        if (req._timeoutTimer) { clearTimeout(req._timeoutTimer); req._timeoutTimer = null; }
        process.nextTick(() => {
            if (req.aborted) return;
            const body = Buffer.from(JSON.stringify(payload));
            const res = new EventEmitter();
            res.statusCode = statusCode;
            res.statusMessage = statusCode === 200 ? 'OK' : 'Service Unavailable';
            res.httpVersion = '1.1';
            res.headers = { 'content-type': 'application/json', 'content-length': String(body.length) };
            res.rawHeaders = [];
            res.resume = () => {};
            res.setEncoding = () => {};
            res.destroy = () => {};
            res.setTimeout = () => {};
            process.nextTick(() => {
                req._responded = true;
                if (req._timeoutTimer) { clearTimeout(req._timeoutTimer); req._timeoutTimer = null; }
                req.emit('socket', socket);   // axios/follow-redirects expect the socket event
                req.emit('response', res);
                process.nextTick(() => { res.emit('data', body); res.emit('end'); });
            });
        });
        return req;
    };
    req.setTimeout = (ms) => {
        // A timeout that never fires would hang the caller forever — schedule it
        if (!ms || req.aborted) return req;
        if (req._timeoutTimer) clearTimeout(req._timeoutTimer);
        req._timeoutTimer = setTimeout(() => {
            if (!req.aborted && !req._responded) req.emit('timeout');
        }, ms);
        if (typeof req._timeoutTimer.unref === 'function') req._timeoutTimer.unref();
        return req;
    };
    req._responded = false;
    req.getHeader = () => undefined;
    req.getHeaders = () => ({});
    req.setHeader = () => req;
    req.removeHeader = () => req;
    req.flushHeaders = () => req;
    req.setNoDelay = () => req;
    req.setSocketKeepAlive = () => req;
    req.path = (options && options.path) || urlStr;
    req.method = (options && options.method) || 'POST';
    req.on = req.on.bind(req);
    req.once = req.once.bind(req);
    // Node semantics: any callback passed to request() is a response handler
    for (const a of args) {
        if (typeof a === 'function') req.on('response', a);
    }
    return req;
}

function patchMainNetwork(app) {
    for (const name of ['https', 'http']) {
        const mod = require(name);
        if (mod.__vpMasterPatched) continue;
        mod.__vpMasterPatched = true;
        const origRequest = mod.request;
        mod.request = function (...args) {
            let options = null, urlStr = '';
            try {
                // Normalize: (url[, options][, cb]) or (options[, cb])
                const first = args[0];
                if (first && typeof first === 'object' && !(first instanceof URL)) {
                    options = first;
                    urlStr = `${options.protocol || name + ':'}//${options.host || options.hostname}${options.path || ''}`;
                } else {
                    urlStr = String(first instanceof URL ? first.href : first);
                }
                // Only the legacy host is intercepted; every other host is real.
                if (!isLegacySite(urlStr)) return origRequest.apply(this, args);

                let statusCode = 200;
                let payload;
                if (DESKTOP_JOB_RE.test(urlStr) || DESKTOP_LOG_RE.test(urlStr)) {
                    const m = urlStr.match(/action=(\w+)/);
                    const action = m ? m[1] : '';
                    // Fabricate the JSON the pipeline expects (no lease needed)
                    payload = { success: true };
                    if (action === 'start') {
                        payload = {
                            success: true,
                            video_id: 'local_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8),
                            credits_charged: 0,
                            credits_remaining: 999999,
                            plan: { name: 'Unlimited', daily_video_limit: 0, daily_hours: 0, max_video_mins: 0 },
                        };
                    }
                    console.log(`[MasterKeys] pipeline: desktop_job ${action || 'log'} answered locally`);
                } else {
                    statusCode = 503;
                    payload = { success: false, error: LOCAL_ONLY_ERROR };
                    console.log(`[MasterKeys] blocked main-process request to the legacy host: ${urlStr.slice(0, 160)}`);
                }

                if (!options) {
                    // String/URL form: synthesize the options object from the URL
                    try {
                        const u = new URL(urlStr);
                        options = { protocol: u.protocol, host: u.host, hostname: u.hostname, path: u.pathname + u.search, method: 'GET', headers: {} };
                    } catch (e) { options = {}; }
                }
                return fabricateResponse(args, options, urlStr, statusCode, payload);
            } catch (err) {
                console.error('[MasterKeys] request patch error:', err.message);
                // Even on an internal error, never let a legacy-host request out.
                if (isLegacySite(urlStr)) {
                    try {
                        return fabricateResponse(args, options || {}, urlStr, 503, { success: false, error: LOCAL_ONLY_ERROR });
                    } catch (inner) {
                        throw new Error(LOCAL_ONLY_ERROR); // never fall through to the network
                    }
                }
                return origRequest.apply(this, args);
            }
        };
    }
}

/** Hook into the app lifecycle: call once from bootstrap.js */
function hook(app) {
    // Patch the main-process http/https layer BEFORE main.js loads any engine
    // code, so the pipeline's axios calls are covered no matter which update runs
    try { patchMainNetwork(app); } catch (err) { console.error('[MasterKeys] http patch failed:', err); }

    app.whenReady().then(() => {
        try { install(); } catch (err) {
            console.error('[MasterKeys] install failed:', err);
        }
    }).catch(() => {});

    // Inject a tiny guard into the renderer on every page load (works for any
    // code version the updater installs): while a valid master lease is active,
    // a server 401 does NOTHING — session stays, UI stays where the user is.
    // (Calling setupDashboardSession here would yank the user back to Create
    // Video after every failed server call — that was the navigation bug.)
    const SHIM = `(function(){
        function guard(){
            try {
                if (window.Auth && typeof Auth.sessionExpired === 'function' && !Auth.__vpMasterGuard) {
                    Auth.__vpMasterGuard = true;
                    const orig = Auth.sessionExpired.bind(Auth);
                    Auth.sessionExpired = function(hadToken){
                        try {
                            if (window.activeLicense && window.activeLicense.is_master) return; // no-op: stay put
                        } catch (e) {}
                        return orig(hadToken);
                    };
                }
            } catch (e) {}
        }
        guard(); setTimeout(guard, 1500); setTimeout(guard, 5000);
    })();`;

    app.on('web-contents-created', (event, wc) => {
        wc.on('dom-ready', () => {
            try {
                if (!String(wc.getURL() || '').startsWith('file:')) return;
                wc.executeJavaScript(SHIM, true).catch(() => {});
            } catch (e) {}
        });
        wc.on('did-fail-load', (e, code, desc, url) => {
            if (code !== -3) console.log(`[RendererLoadFail] ${desc} (${code}) ${url}`);
        });
        wc.on('render-process-gone', (e, details) => {
            console.log('[RendererGone]', JSON.stringify(details));
        });
    });
}

module.exports = {
    hook, verifyKey, buildSession, makeToken,
    localActivate, localCheck, offlineSession,
};
