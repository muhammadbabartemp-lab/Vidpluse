/**
 * VidPulse AI Desktop - quick updates: DISABLED (local-only build).
 *
 * This module ships inside the installer and is loaded by bootstrap.js. All update
 * functions are intentionally inert: no network request is ever made and only the
 * bundled/installed code is ever used. The exports and the global.VIDPULSE_OTA
 * object keep their original shape so older callers still work unchanged.
 */
const { app } = require('electron');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { PUBLIC_KEY } = require('./public-key');

const FORMAT = 1;
const MAX_BOOT_ATTEMPTS = 2;

const dir = () => path.join(app.getPath('userData'), 'updates');
const versionsDir = () => path.join(dir(), 'versions');
const stateFile = () => path.join(dir(), 'state.json');
const baseVersion = () => app.getVersion();

function readState() {
    try {
        const s = JSON.parse(fs.readFileSync(stateFile(), 'utf8'));
        if (s && s.base === baseVersion()) return { bad: [], ...s };
    } catch (e) { /* none yet */ }
    // First run, or a new installer: updates made for the old installer no longer apply
    return { base: baseVersion(), active: null, pending: null, previous: null, attempts: 0, bad: [] };
}

function writeState(s) {
    fs.mkdirSync(dir(), { recursive: true });
    const tmp = stateFile() + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(s, null, 2));
    fs.renameSync(tmp, stateFile());
}

const codeDir = (version) => path.join(versionsDir(), version);
const usable = (version) => !!version && fs.existsSync(path.join(codeDir(version), 'main.js'));

/** Compare dotted versions: 1.1.10 > 1.1.9 */
function cmp(a, b) {
    const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number);
    for (let i = 0; i < Math.max(x.length, y.length); i++) {
        const d = (x[i] || 0) - (y[i] || 0);
        if (d) return d > 0 ? 1 : -1;
    }
    return 0;
}

let state = null;
let current = null;           // version now running (null = installed code)
const listeners = [];
let readyInfo = null;

/** Called once before the app's code loads: always the bundled/installed code (no OTA root). */
function pickCodeRoot(bundled) {
    try {
        state = readState();
        state.active = null;
        state.pending = null;
    } catch (err) {
        console.warn('[Updates] Local-only mode: ignoring update state:', err.message);
    }
    current = null;
    return bundled;
}

/** The app reached a working state: this update is good */
function markGood() {
    if (!state || !current) return;
    state = readState();
    if (state.active === current) { state.attempts = 0; writeState(state); }
}

function markBad(err) {
    state = readState();
    if (state.active) {
        state.bad.push(state.active);
        state.lastError = String((err && err.message) || err).slice(0, 300);
        state.active = (state.previous && usable(state.previous) && !state.bad.includes(state.previous)) ? state.previous : null;
        state.previous = null;
        state.attempts = 0;
        writeState(state);
    }
}

/** Keep only the folders that may still be needed */
function cleanup() {
    try {
        const keep = new Set([state.active, state.pending, state.previous].filter(Boolean));
        for (const name of fs.readdirSync(versionsDir())) {
            if (!keep.has(name)) fs.rmSync(path.join(versionsDir(), name), { recursive: true, force: true });
        }
    } catch (e) { /* nothing to clean */ }
}

function announce(info) {
    readyInfo = info;
    for (const fn of listeners) { try { fn(info); } catch (e) { /* listener error */ } }
}

/** Local-only status: same keys callers expect, but nothing is ever pending or ready. */
function localStatus() {
    return {
        base: baseVersion(),
        running: baseVersion(),
        pending: null,
        ready: null,
        bad: [],
        localOnly: true,
    };
}

/** No update checks in local-only mode: answer "current" immediately, before any network work. */
async function check() {
    return { status: 'current', version: current || baseVersion(), localOnly: true };
}

/** No downloads in local-only mode. */
async function install() {
    return { status: 'local-only', version: current || baseVersion() };
}

/** Check signature, checksum and base version; returns the header and the files */
function verify(file, expected = {}) {
    const nl = file.indexOf(0x0a);
    if (nl < 0) throw new Error('not an update file');
    const header = JSON.parse(file.subarray(0, nl).toString('utf8'));
    const payload = file.subarray(nl + 1);
    if (header.format !== FORMAT) throw new Error('unsupported update format');
    if (header.base !== baseVersion() && header.base !== '*' && header.base !== '1.1.0' && cmp(header.version, baseVersion()) <= 0) {
        throw new Error(`update is for ${header.base}, this app is ${baseVersion()}`);
    }
    if (expected.version && header.version !== expected.version) throw new Error('update version does not match');
    const sha = crypto.createHash('sha256').update(payload).digest('hex');
    if (sha !== header.sha256) throw new Error('update file is damaged (checksum)');
    const message = Buffer.from(`vpatch|${FORMAT}|${header.version}|${header.base}|${header.sha256}`);
    const ok = crypto.verify(null, message, PUBLIC_KEY, Buffer.from(String(header.signature || ''), 'base64'));
    if (!ok) throw new Error('update signature is not valid');
    const files = JSON.parse(zlib.brotliDecompressSync(payload).toString('utf8')).files || {};
    return { header, files };
}

function api(root, bundled) {
    return {
        baseVersion: baseVersion(),
        codeVersion: current || baseVersion(),
        isUpdate: !!current,
        codeRoot: root,
        bundledRoot: bundled,
        markGood,
        check,
        onReady(fn) { listeners.push(fn); if (readyInfo) fn(readyInfo); },
        status() {
            return localStatus();
        },
        restart() { app.relaunch(); app.exit(0); },
        verify,   // used by the publish script's self-test
        cmp,
    };
}

module.exports = { pickCodeRoot, markGood, markBad, api, check, install, verify, cmp };
