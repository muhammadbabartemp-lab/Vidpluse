/**
 * VidPulse AI Desktop - Anti-detect browser engine (ROUND 17).
 * =============================================================
 * Main-process singleton. Owns a user-chosen storage root, deterministic
 * per-profile fingerprints, atomic local JSON, and real Google Chrome windows
 * whose user-data-dir lives under that root. Chrome owns the tabs, the New Tab
 * page, the profile storage and chrome://extensions; VidPulse only starts it.
 *
 * LOCAL-ONLY: no first-party network call. The only navigation allowed in a
 * profile window is user-chosen http(s) with the legacy VidPulse host refused
 * via ./localOnly. No cookie value, proxy credential or fingerprint secret is
 * ever logged. Authenticated proxies are bridged through a loop-only forwarder
 * so credentials never appear in Chrome's command line. CDP is loop-only and
 * enabled solely on the launched profile's ephemeral debugging port.
 *
 * Fingerprint model ported from D:/Downloads/Local Antidetect Browser
 * (app/core/fingerprint.py): mulberry32 PRNG, coherent GPU/RAM/screen pools,
 * real-GPU vendor/renderer table, protected/disabled WebRTC only.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const config = require('../../config');
const { isLegacySiteUrl } = require('./localOnly');
const chromeLauncher = require('./chromeLauncher');

const SCHEMA_VERSION = 1;
const CONFIG_FILE = 'antidetect.json';
const DEFAULT_DIR_NAME = 'anti-detect-browser';
const ID_RE = /^adp_\d+_[0-9a-f]{8,}$/;
const HTTP_RE = /^https?:\/\//i;
const DEFAULT_TEMPLATE = 'windows11';
const DEFAULT_LOCALE = 'en-US';
const DEFAULT_TIMEZONE = 'UTC';

/** Run opens exactly one real Chrome tab: the browserleaks IP check page. */
const DEFAULT_PROFILE_URLS = Object.freeze([
    'https://browserleaks.com/ip'
]);

// Local Chrome-style New Tab page (shipped by the UI builder). It is the ONLY
// file:// target a profile view may navigate to; its sibling css/js assets are
// allowed as well. Every other file:// or non-http URL stays blocked.
const NEW_TAB_HTML = path.join(__dirname, '..', 'app', 'assets', 'antidetect-newtab.html');
const NEW_TAB_ASSETS_DIR = path.join(__dirname, '..', 'app', 'assets');

/** Build a canonical file:// URL ('file://' + slash-normalised absolute path). */
function fileUrlFor(target) {
    let p = path.resolve(target).split(path.sep).join('/');
    if (/^[A-Za-z]:/.test(p)) p = '/' + p; // Windows drive: /D:/...
    return 'file://' + p;
}
const NEW_TAB_URL = fileUrlFor(NEW_TAB_HTML);

/** Normalise a navigation target to the same canonical file:// form. */
function normalizeFileUrl(value) {
    if (typeof value !== 'string') return '';
    let v = value.trim().split('#')[0].split('?')[0];
    if (!/^file:\/\//i.test(v)) return '';
    let p = v.slice(7).replace(/\\/g, '/');
    try { p = decodeURIComponent(p); } catch (err) { /* keep raw form */ }
    return 'file://' + p;
}

/** Turn a canonical file:// URL back into an absolute filesystem path. */
function filePathFromFileUrl(value) {
    const norm = normalizeFileUrl(value);
    if (!norm) return '';
    let p = norm.slice(7);
    if (/^\/[A-Za-z]:/.test(p)) p = p.slice(1); // Windows: /D:/... -> D:/...
    return path.resolve(p.split('/').join(path.sep));
}

/** Windows paths are case-insensitive; Electron may uppercase the drive letter. */
function sameLocalPath(a, b) {
    if (process.platform !== 'win32') return a === b;
    return String(a).toLowerCase() === String(b).toLowerCase();
}

/** True only for the local new-tab page or a css/js asset beside it. */
function isAllowedLocalUrl(value) {
    const norm = normalizeFileUrl(value);
    if (!norm) return false;
    const fp = filePathFromFileUrl(value);
    if (!fp) return false;
    // Compare resolved paths, not raw URL strings: Windows drive-letter case
    // varies between loadURL('file://...') and Chromium's reported details.url.
    if (sameLocalPath(path.resolve(fp), path.resolve(NEW_TAB_HTML))) return true;
    if (!/\.(?:css|js)$/i.test(norm)) return false;
    const rel = path.relative(NEW_TAB_ASSETS_DIR, path.resolve(fp));
    return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

const LIMITS = Object.freeze({
    maxProfiles: 100,
    maxNameLength: 120,
    proxyTypes: ['http', 'https', 'socks5'],
    cookieFormats: ['json', 'netscape'],
    proxyCredentials: true,
    webWorkersMasked: false,
    tlsJa3Masked: false
});

const KNOWN_CODES = new Set([
    'E_INVALID_INPUT', 'E_NOT_FOUND', 'E_PROFILE_CORRUPT', 'E_SCHEMA_UNKNOWN',
    'E_PATH_ESCAPE', 'E_NO_SAFE_STORAGE', 'E_PARSE_FAILED', 'E_OPEN_FAILED',
    'E_NOT_OPEN', 'E_INTERNAL'
]);

// Windows-only templates, exactly as in the reference model. Both present the
// same UA platform; only UA-CH platformVersion differs.
const TEMPLATES = {
    windows11: { platform: 'Win32', uaPlatform: 'Windows NT 10.0; Win64; x64', platformVersion: '15.0.0' },
    windows10: { platform: 'Win32', uaPlatform: 'Windows NT 10.0; Win64; x64', platformVersion: '10.0.0' }
};

// Real, coherent (vendor, renderer) ANGLE/D3D11 pairs as shipped by Chrome.
// The vendor is the GPU company name (NVIDIA / AMD / Intel), always matching the
// company named inside the paired ANGLE renderer. Renderer strings are exact.
const GPU_TABLE = [
    { vendor: 'NVIDIA', renderer: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11 vs_5_0 ps_5_0, D3D11)' },
    { vendor: 'NVIDIA', renderer: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 4070 Direct3D11 vs_5_0 ps_5_0, D3D11)' },
    { vendor: 'NVIDIA', renderer: 'ANGLE (NVIDIA, NVIDIA GeForce GTX 1660 Direct3D11 vs_5_0 ps_5_0, D3D11)' },
    { vendor: 'AMD', renderer: 'ANGLE (AMD, AMD Radeon RX 6600 Direct3D11 vs_5_0 ps_5_0, D3D11)' },
    { vendor: 'AMD', renderer: 'ANGLE (AMD, AMD Radeon RX 580 Direct3D11 vs_5_0 ps_5_0, D3D11)' },
    { vendor: 'Intel', renderer: 'ANGLE (Intel, Intel(R) UHD Graphics 630 Direct3D11 vs_5_0 ps_5_0, D3D11)' },
    { vendor: 'Intel', renderer: 'ANGLE (Intel, Intel(R) Iris(R) Xe Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)' },
    { vendor: 'Intel', renderer: 'ANGLE (Intel, Intel(R) UHD Graphics 770 Direct3D11 vs_5_0 ps_5_0, D3D11)' },
    { vendor: 'NVIDIA', renderer: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 2060 Direct3D11 vs_5_0 ps_5_0, D3D11)' },
    { vendor: 'AMD', renderer: 'ANGLE (AMD, AMD Radeon (TM) Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)' }
];

/** Resolve the GPU company from a vendor or an ANGLE renderer string.
 *  Handles new plain vendors (NVIDIA/AMD/Intel), legacy "Google Inc. (X)"
 *  vendors, and "ANGLE (X, ...)" renderers. Returns null when unknown. */
function gpuCompany(value) {
    const s = String(value || '');
    let m = /^ANGLE\s*\(\s*([A-Za-z]+)/i.exec(s) ||
        /Google Inc\.\s*\(\s*([A-Za-z]+)/i.exec(s) ||
        /^(NVIDIA|AMD|Intel)\b/i.exec(s);
    if (!m) return null;
    const name = m[1].toLowerCase();
    if (name === 'nvidia') return 'NVIDIA';
    if (name === 'amd') return 'AMD';
    if (name === 'intel') return 'Intel';
    return null;
}

/** Migrate a saved fingerprint's GPU identity to a coherent GPU_TABLE pair.
 *  Maps a legacy "Google Inc. (X)" vendor to X, then verifies/repairs the
 *  renderer against the exact table pair for that company. The seed is never
 *  touched. When the document changed and a file path is supplied, it is
 *  persisted atomically; persistence failure leaves the in-memory fix in place. */
function migrateFingerprintGpu(fp, file, root) {
    if (!fp || !fp.webgl || typeof fp.webgl !== 'object') return fp;
    const webgl = fp.webgl;
    const vendor = String(webgl.vendor || '');
    const renderer = String(webgl.renderer || '');
    const legacyVendor = /^Google Inc\./i.test(vendor);
    const company = gpuCompany(vendor) || gpuCompany(renderer);
    let outVendor = vendor;
    let outRenderer = renderer;
    let changed = false;
    if (legacyVendor && company) {
        outVendor = company;
        changed = true;
    }
    if (company) {
        const exact = GPU_TABLE.some((g) => g.vendor === outVendor && g.renderer === outRenderer);
        if (!exact) {
            const repaired = GPU_TABLE.find((g) =>
                g.renderer === outRenderer && gpuCompany(g.renderer) === company) ||
                GPU_TABLE.find((g) => g.vendor === outVendor);
            if (repaired) {
                outVendor = repaired.vendor;
                outRenderer = repaired.renderer;
                changed = true;
            }
        }
    }
    if (changed) {
        webgl.vendor = outVendor;
        webgl.renderer = outRenderer;
        if (file && root) {
            try { writeJsonAtomic(file, fp, root); } catch (err) { /* keep in-memory fix */ }
        }
    }
    return fp;
}

const FONT_POOL = ['Arial', 'Calibri', 'Cambria', 'Candara', 'Consolas', 'Constantia',
    'Corbel', 'Segoe UI', 'Tahoma', 'Times New Roman', 'Verdana', 'Microsoft YaHei'];

let mainWindowRef = null;                 // WeakRef to the main studio window
const openWindows = new Map();            // profileId -> chrome shell BrowserWindow (memory only)
const pendingOpens = new Set();           // profileId reserved synchronously before the first await in openProfile
const openingWindows = pendingOpens;      // alias used by the active-profile check
const chromeRecords = new Map();          // windowId -> { win, tabs, activeTabId, ... } (memory only)
let chromeHooks = null;                   // supplied by main.js through init(); no new module exports
let statusesReconciled = false;           // clear stale persisted live statuses once per process
const guardedSessions = new WeakSet();    // sessions that already carry webRequest guards
const proxyCredentials = new Map();       // host:port -> decrypted credentials, memory only
const loadedExtensions = new Map();       // profileId -> Map<extensionId, { id, dir, profileId }>, memory only
const extensionManagerSpecs = new Map();  // owner windowId -> { windowId, profileId, profileName, extensionRoot }
let proxyLoginInstalled = false;
const recoveredBackups = new Set();       // files whose .bak recovered an invalid primary (BUG-318)

/* ------------------------------------------------------------------ helpers */

function electronModule() {
    try {
        const e = require('electron');
        return (e && typeof e === 'object') ? e : null;
    } catch (e) { return null; }
}

/** BrowserView has no isDestroyed() in some Electron builds; webContents does. */
function viewIsDestroyed(view) {
    const wc = view && view.webContents;
    return !wc || (typeof wc.isDestroyed === 'function' && wc.isDestroyed());
}

// Proxy credentials are encrypted with Electron safeStorage (DPAPI on Windows).
// Plaintext never reaches disk, logs or IPC responses; only base64 ciphertext is
// stored in proxy.json. Missing/unavailable safeStorage fails closed.
function safeStorageModule() {
    const e = electronModule();
    if (!e || !e.safeStorage) return null;
    const ss = e.safeStorage;
    if (typeof ss.encryptString !== 'function' || typeof ss.decryptString !== 'function') return null;
    if (typeof ss.isEncryptionAvailable === 'function') {
        try { if (!ss.isEncryptionAvailable()) return null; } catch (err) { return null; }
    }
    return ss;
}

// In-memory only: a picked proxy file is never copied into the storage root.
// Entries hold plaintext just long enough for one updateProfile call, then the
// token is consumed. No token or credential is ever persisted or logged.
const PROXY_FILE_TOKENS = new Map();
const MAX_PROXY_FILE_TOKENS = 10;

/** VIDPULSE_ANTIDETECT_DIR lets plain-Node harnesses use a temporary root. */
function userDataDir() {
    if (process.env.VIDPULSE_ANTIDETECT_DIR) return path.resolve(process.env.VIDPULSE_ANTIDETECT_DIR);
    const e = electronModule();
    if (e && e.app && typeof e.app.getPath === 'function') {
        try { return e.app.getPath('userData'); } catch (err) { /* fall through */ }
    }
    return config.paths.userData;
}

function defaultRoot() {
    return path.join(userDataDir(), DEFAULT_DIR_NAME);
}

function configFile() {
    return path.join(userDataDir(), CONFIG_FILE);
}

/** Opt-in, loopback-only CDP port. Mirrors main.js; null means no debug port. */
function cdpPortFromEnv() {
    const raw = process.env.VIDPULSE_ANTIDETECT_DEBUG_PORT;
    if (raw === undefined || raw === null || !/^\d+$/.test(String(raw))) return null;
    const port = Number(raw);
    if (!Number.isInteger(port) || port < 1024 || port > 65535) return null;
    return port;
}

function adError(code, message) {
    const err = new Error(message);
    err.code = code;
    err.__adSafe = true; // authored by this module: no paths, OS codes or secrets
    return err;
}

function fail(code, message) {
    // `error` mirrors `message` so a direct-invoke caller (and the extension
    // manager UI) can always render a safe failure without parsing `code`.
    return { ok: false, code, message, error: message };
}

const SAFE_MESSAGES = Object.freeze({
    E_INVALID_INPUT: 'The request is invalid.',
    E_NOT_FOUND: 'The requested item was not found.',
    E_PROFILE_CORRUPT: 'A profile file is corrupt and cannot be used.',
    E_SCHEMA_UNKNOWN: 'A profile file uses an unsupported schema version.',
    E_PATH_ESCAPE: 'A path escapes the selected storage folder.',
    E_NO_SAFE_STORAGE: 'Secure storage is unavailable on this device.',
    E_PARSE_FAILED: 'The file could not be parsed.',
    E_OPEN_FAILED: 'The browser window could not be opened.',
    E_NOT_OPEN: 'Open this Chrome profile before using this action.',
    E_INTERNAL: 'An unexpected anti-detect engine error occurred.'
});

/** Never return a raw native message: it may contain absolute paths, OS codes or proxy data. */
function toFailure(err) {
    let code = err && err.code;
    if (!KNOWN_CODES.has(code)) code = code === 'ENOENT' ? 'E_NOT_FOUND' : 'E_INTERNAL';
    const authored = !!(err && err.__adSafe && typeof err.message === 'string' && err.message);
    const message = authored ? err.message : (SAFE_MESSAGES[code] || SAFE_MESSAGES.E_INTERNAL);
    return fail(code, message);
}

/** tmp -> fsync -> rename, keeping exactly one previous generation as .bak. */
function writeJsonAtomic(file, data, root) {
    if (root) {
        assertSafeChild(root, file, { allowMissing: true });
        assertSafeChild(root, `${file}.bak`, { allowMissing: true });
    }
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    let fd = null;
    try {
        fd = fs.openSync(tmp, 'w');
        fs.writeFileSync(fd, JSON.stringify(data, null, 2) + '\n', 'utf8');
        fs.fsyncSync(fd);
        fs.closeSync(fd);
        fd = null;
        // Keep exactly one previous generation as .bak, but never overwrite a
        // good backup with an invalid current file (BUG-318 / AD-R17-06).
        // A read that recovered from .bak marks the file so the next write
        // preserves that backup instead of copying the bad primary over it.
        const preserveBackup = recoveredBackups.delete(path.resolve(file));
        if (!preserveBackup) {
            let previousValid = false;
            try {
                JSON.parse(fs.readFileSync(file, 'utf8'));
                previousValid = true;
            } catch (err) { /* missing or corrupt current file: leave .bak alone */ }
            if (previousValid) {
                try { fs.copyFileSync(file, `${file}.bak`); }
                catch (err) { if (err.code !== 'ENOENT') throw err; }
            } else if (!fs.existsSync(`${file}.bak`)) {
                // No usable previous generation and no backup yet: keep the
                // one-.bak invariant from the new bytes, never from corrupt bytes.
                try { fs.copyFileSync(tmp, `${file}.bak`); } catch (err) { /* ignore */ }
            }
        }
        fs.renameSync(tmp, file);
    } finally {
        if (fd !== null) { try { fs.closeSync(fd); } catch (err) { /* ignore */ } }
        try { fs.unlinkSync(tmp); } catch (err) { /* ignore */ }
    }
}

/* Semantic validators: a syntactically valid but semantically broken document
 * must take the .bak fallback instead of reaching the UI as a blank card. */
function validProfileDoc(d) {
    return typeof d.id === 'string' && ID_RE.test(d.id) &&
        typeof d.name === 'string' && d.name.trim().length > 0 &&
        (d.note === undefined || typeof d.note === 'string') &&
        (d.tags === undefined || Array.isArray(d.tags)) &&
        typeof d.createdAt === 'string' &&
        (d.lastUsedAt === undefined || d.lastUsedAt === null || typeof d.lastUsedAt === 'string') &&
        (d.status === undefined || d.status === 'closed' || d.status === 'opening' ||
            d.status === 'open' || d.status === 'running') &&
        typeof d.template === 'string' && Object.prototype.hasOwnProperty.call(TEMPLATES, d.template) &&
        typeof d.locale === 'string' && typeof d.timezone === 'string';
}

function validFingerprintDoc(d) {
    const obj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
    return d.fingerprintVersion === 1 &&
        Number.isFinite(Number(d.seed)) &&
        typeof d.template === 'string' && Object.prototype.hasOwnProperty.call(TEMPLATES, d.template) &&
        obj(d.ua) && typeof d.ua.os === 'string' && typeof d.ua.platform === 'string' &&
        obj(d.language) && typeof d.language.tag === 'string' && Array.isArray(d.language.languages) &&
        obj(d.timezone) && typeof d.timezone.iana === 'string' &&
        obj(d.screen) && Number.isFinite(Number(d.screen.width)) && Number.isFinite(Number(d.screen.height)) &&
        obj(d.hardware) && Number.isFinite(Number(d.hardware.concurrency)) &&
        obj(d.webgl) && typeof d.webgl.vendor === 'string' && typeof d.webgl.renderer === 'string' &&
        obj(d.noise) && Array.isArray(d.fonts) && obj(d.webrtc) &&
        typeof d.dnt === 'boolean';
}

function validProxyDoc(d) {
    const type = String(d.type || 'http').toLowerCase();
    if (typeof d.enabled !== 'boolean' || LIMITS.proxyTypes.indexOf(type) === -1) return false;
    if (typeof d.host !== 'string' || !Number.isFinite(Number(d.port))) return false;
    if (d.enabled && (!d.host.trim() || Number(d.port) < 1 || Number(d.port) > 65535)) return false;
    if (d.usernameEncrypted !== undefined && d.usernameEncrypted !== null && typeof d.usernameEncrypted !== 'string') return false;
    if (d.passwordEncrypted !== undefined && d.passwordEncrypted !== null && typeof d.passwordEncrypted !== 'string') return false;
    return true;
}

const DOC_VALIDATORS = Object.freeze({
    Profile: validProfileDoc,
    Fingerprint: validFingerprintDoc,
    Proxy: validProxyDoc,
    'Anti-detect configuration': (d) => typeof d.root === 'string' && d.root.trim().length > 0
});

function decodeJsonStrict(raw, label) {
    let data;
    try { data = JSON.parse(raw); }
    catch (err) { return null; }
    if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
    const version = Number(data.schemaVersion);
    if (version > SCHEMA_VERSION) {
        throw adError('E_SCHEMA_UNKNOWN', `${label} uses schema ${version}; supported schema is ${SCHEMA_VERSION}.`);
    }
    if (version !== SCHEMA_VERSION) return null;
    const validate = DOC_VALIDATORS[label];
    return (validate && !validate(data)) ? null : data;
}

/** Reads JSON with a single .bak fallback; unknown newer schema is refused.
 *  When opts.root is given, both the document and its backup are realpath-
 *  contained and rejected if either is a symlink before any byte is read. */
function readJsonStrict(file, label, options) {
    const opts = options || {};
    if (opts.root) {
        assertSafeChild(opts.root, file, { allowMissing: true });
        assertSafeChild(opts.root, `${file}.bak`, { allowMissing: true });
    }
    let primary = null;
    let missing = false;
    try { primary = fs.readFileSync(file, 'utf8'); }
    catch (err) {
        if (err.code !== 'ENOENT') throw err;
        missing = true;
    }
    if (missing && opts.missingOk) return null;
    if (primary !== null) {
        const decoded = decodeJsonStrict(primary, label);
        if (decoded) return decoded;
    }
    let backup = null;
    try { backup = fs.readFileSync(`${file}.bak`, 'utf8'); }
    catch (err) {
        if (missing && err.code === 'ENOENT') throw adError('E_NOT_FOUND', `${label} was not found.`);
        throw adError('E_PROFILE_CORRUPT', `${label} is corrupt and its backup is unreadable.`);
    }
    const recovered = decodeJsonStrict(backup, label);
    if (!recovered) throw adError('E_PROFILE_CORRUPT', `${label} is corrupt and its backup is unreadable.`);
    // Remember that the good bytes live in .bak so the next atomic write does
    // not destroy them by copying the still-invalid primary over the backup.
    recoveredBackups.add(path.resolve(file));
    return recovered;
}

function loadConfig() {
    let cfg = readJsonStrict(configFile(), 'Anti-detect configuration', { missingOk: true });
    if (!cfg) {
        cfg = { schemaVersion: SCHEMA_VERSION, root: defaultRoot() };
        writeJsonAtomic(configFile(), cfg);
    }
    if (typeof cfg.root !== 'string' || !cfg.root.trim()) {
        throw adError('E_PROFILE_CORRUPT', 'The stored storage folder is invalid.');
    }
    cfg.root = canonicalStorageRoot(cfg.root);
    return cfg;
}

function ensureRoot() {
    const cfg = loadConfig();
    fs.mkdirSync(path.join(cfg.root, 'profiles'), { recursive: true });
    fs.mkdirSync(path.join(cfg.root, '_trash'), { recursive: true });
    return cfg;
}

function nearestExisting(target) {
    try { return fs.realpathSync(target); }
    catch (err) {
        const parent = path.dirname(target);
        if (parent === target) return target;
        if (!fs.existsSync(parent)) return nearestExisting(parent);
        return path.join(fs.realpathSync(parent), path.basename(target));
    }
}

/** Realpath containment: rejects symlinks that resolve outside the root. */
function assertInside(root, target) {
    const realRoot = fs.realpathSync(root);
    const rel = path.relative(realRoot, nearestExisting(target));
    if (rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))) return target;
    throw adError('E_PATH_ESCAPE', 'That path escapes the selected storage folder.');
}

/**
 * Validate a child path BEFORE any read/write/delete/open: it must stay inside
 * root (realpath) and must not be a symlink itself, even when its target would
 * happen to be inside the root.
 */
function assertSafeChild(root, child, options) {
    const opts = options || {};
    assertInside(root, child);
    let stat;
    try { stat = fs.lstatSync(child); }
    catch (err) {
        if (err.code === 'ENOENT') {
            if (opts.allowMissing) return child;
            throw adError('E_NOT_FOUND', 'A required profile file is missing.');
        }
        throw err;
    }
    if (stat.isSymbolicLink()) {
        throw adError('E_PATH_ESCAPE', 'A profile path is a symlink.');
    }
    assertInside(root, child); // re-check after canonicalising this entry
    return child;
}

/** Simple lexical containment (caller has already rejected symlinks). */
function isWithin(parent, child) {
    const rel = path.relative(path.resolve(parent), path.resolve(child));
    return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

/** Opaque, deterministic id for an extension that Electron has not loaded. */
function safeDirectoryId(dirName) {
    return 'dir_' + crypto.createHash('sha256').update(String(dirName), 'utf8').digest('hex').slice(0, 16);
}

/** Directories an extension source must never be copied out of. */
function appBundleRoots() {
    const roots = [];
    try { roots.push(path.resolve(__dirname, '..', '..')); } catch (err) { /* ignore */ }
    try { if (process.resourcesPath) roots.push(path.resolve(process.resourcesPath)); } catch (err) { /* ignore */ }
    try { if (process.execPath) roots.push(path.dirname(path.resolve(process.execPath))); } catch (err) { /* ignore */ }
    return roots;
}

/** Canonicalise a storage root once; reject roots that resolve elsewhere. */
function canonicalStorageRoot(chosen) {
    const resolved = path.resolve(chosen);
    let canonical;
    try {
        const stat = fs.lstatSync(resolved);
        if (!stat.isDirectory() || stat.isSymbolicLink()) {
            throw adError('E_PATH_ESCAPE', 'The storage folder must be a real directory.');
        }
        canonical = fs.realpathSync(resolved);
    } catch (err) {
        if (err && err.code === 'E_PATH_ESCAPE') throw err;
        if (!err || err.code !== 'ENOENT') throw err;
        canonical = nearestExisting(resolved); // path not created yet
    }
    canonical = path.resolve(canonical);
    if (canonical.toLowerCase() !== resolved.toLowerCase()) {
        throw adError('E_PATH_ESCAPE', 'The storage folder resolves outside the chosen location.');
    }
    return canonical;
}

const PROFILE_CHILDREN = Object.freeze(['browser-data', 'extensions', 'cookies', 'logs']);
const PROFILE_DOCS = Object.freeze(['profile.json', 'fingerprint.json', 'proxy.json']);

/** Validate every per-profile child path; missing files are fine (created on demand). */
function assertProfileChildren(root, dir) {
    for (const name of PROFILE_CHILDREN.concat(PROFILE_DOCS)) {
        assertSafeChild(root, path.join(dir, name), { allowMissing: true });
    }
}

function profilePaths(id) {
    if (typeof id !== 'string' || !ID_RE.test(id)) {
        throw adError('E_INVALID_INPUT', 'Invalid profile id.');
    }
    const cfg = ensureRoot();
    const dir = path.join(cfg.root, 'profiles', id);
    assertInside(cfg.root, dir);
    if (!fs.existsSync(dir)) throw adError('E_NOT_FOUND', 'Profile not found.');
    const stat = fs.lstatSync(dir);
    if (!stat.isDirectory() || stat.isSymbolicLink()) {
        throw adError('E_PATH_ESCAPE', 'Profile path is not a real directory.');
    }
    if (fs.realpathSync(dir).toLowerCase() !== path.resolve(dir).toLowerCase()) {
        throw adError('E_PATH_ESCAPE', 'Profile path is a symlink.');
    }
    assertProfileChildren(cfg.root, dir);
    return {
        cfg, dir,
        browserData: path.join(dir, 'browser-data'),
        extensions: path.join(dir, 'extensions'),
        profileFile: path.join(dir, 'profile.json'),
        fingerprintFile: path.join(dir, 'fingerprint.json'),
        proxyFile: path.join(dir, 'proxy.json'),
        cookies: path.join(dir, 'cookies'),
        logs: path.join(dir, 'logs')
    };
}

/** True when any tracked or persisted profile is opening/running. */
function hasActiveProfile(root) {
    if (openWindows.size > 0 || openingWindows.size > 0) return true;
    const base = path.join(root, 'profiles');
    let entries;
    try { entries = fs.readdirSync(base, { withFileTypes: true }); }
    catch (err) { return false; }
    for (const entry of entries) {
        if (!entry.isDirectory() || !ID_RE.test(entry.name)) continue;
        const file = path.join(base, entry.name, 'profile.json');
        try {
            assertSafeChild(root, file, { allowMissing: true });
            if (!fs.existsSync(file)) continue;
            const raw = fs.readFileSync(file, 'utf8');
            const doc = JSON.parse(raw);
            if (doc && (doc.status === 'opening' || doc.status === 'open' || doc.status === 'running')) return true;
        } catch (err) { /* one bad profile must not block the check */ }
    }
    return false;
}

function emit(type, profileId, message) {
    try {
        const win = mainWindowRef && typeof mainWindowRef.deref === 'function' ? mainWindowRef.deref() : null;
        if (!win || (typeof win.isDestroyed === 'function' && win.isDestroyed()) || !win.webContents) return;
        const payload = { type, profileId };
        if (message) payload.message = String(message).slice(0, 300);
        win.webContents.send('antidetect-profile-event', payload);
    } catch (err) { /* push events are best-effort */ }
}

/* --------------------------------------------------------- fingerprint model */

function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
        a = (a + 0x6D2B79F5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function pick(rng, list) { return list[Math.floor(rng() * list.length)]; }
function between(rng, min, max) { return min + Math.floor(rng() * (max - min + 1)); }
function noiseSeed(rng) { return 1 + Math.floor(rng() * 999999999); }

/** Same seed => byte-identical fingerprint. GPU class drives RAM/CPU/screen. */
function generateFingerprint(options) {
    const o = options || {};
    const template = Object.prototype.hasOwnProperty.call(TEMPLATES, o.template) ? o.template : 'windows11';
    const tpl = TEMPLATES[template];
    const seed = (o.seed === undefined || o.seed === null || o.seed === '')
        ? crypto.randomBytes(4).readUInt32BE(0)
        : (Number.isFinite(Number(o.seed)) ? Number(o.seed) >>> 0 : 0);
    const rng = mulberry32(seed);

    const gpu = pick(rng, GPU_TABLE);
    // Company-based classification works for plain vendors (NVIDIA/AMD/Intel)
    // and still recognises legacy "Google Inc. (X)" vendor strings.
    const gpuCompanyName = gpuCompany(gpu.vendor) || gpuCompany(gpu.renderer);
    const discrete = gpuCompanyName === 'NVIDIA' ||
        (gpuCompanyName === 'AMD' && gpu.renderer.indexOf('Radeon (TM) Graphics') === -1);
    let memory, concurrency, screen;
    if (discrete) {
        memory = pick(rng, [8, 8, 16]);
        concurrency = pick(rng, [6, 8, 8, 12, 16]);
        screen = pick(rng, [[1920, 1080], [1920, 1080], [2560, 1440], [1920, 1200]]);
    } else {
        memory = pick(rng, [4, 8, 8]);
        concurrency = pick(rng, [4, 6, 8]);
        screen = pick(rng, [[1366, 768], [1536, 864], [1920, 1080], [1600, 900]]);
    }

    const tag = (typeof o.locale === 'string' && o.locale.trim()) ? o.locale.trim() : 'en-US';
    const base = tag.split('-')[0];
    const languages = base && base.toLowerCase() !== tag.toLowerCase() ? [tag, base] : [tag];
    const iana = (typeof o.timezone === 'string' && o.timezone.trim()) ? o.timezone.trim() : 'UTC';

    const shuffled = FONT_POOL.slice();
    for (let i = shuffled.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        const tmp = shuffled[i]; shuffled[i] = shuffled[j]; shuffled[j] = tmp;
    }
    const fonts = shuffled.slice(0, between(rng, 6, FONT_POOL.length)).sort();

    const browserMajor = (process.versions && process.versions.chrome)
        ? parseInt(process.versions.chrome, 10) : 130;

    return {
        schemaVersion: SCHEMA_VERSION,
        fingerprintVersion: 1,
        template,
        seed,
        ua: { os: tpl.uaPlatform, platform: tpl.platform, platformVersion: tpl.platformVersion, browserMajor },
        language: { tag, languages, source: 'user' },
        timezone: { iana, source: 'user' },
        geolocation: { latitude: null, longitude: null, accuracyM: null, permission: 'ask' },
        screen: { width: screen[0], height: screen[1], mode: 'custom' },
        hardware: { concurrency, deviceMemoryGb: memory },
        webgl: { vendor: gpu.vendor, renderer: gpu.renderer, imageNoise: true },
        noise: {
            canvasSeed: noiseSeed(rng), audioSeed: noiseSeed(rng),
            clientRectsSeed: noiseSeed(rng), webglSeed: noiseSeed(rng)
        },
        mediaDevices: {
            mode: 'masked', audioinput: between(rng, 1, 3),
            videoinput: between(rng, 0, 2), audiooutput: between(rng, 1, 4)
        },
        // 'real' is deliberately never generated: behind a proxy it leaks exit IP.
        webrtc: { mode: pick(rng, ['protected', 'protected', 'disabled']) },
        fonts,
        dnt: rng() < 0.15,
        speechVoicesMasked: true,
        portScan: { protect: true, allow: [] }
    };
}

function userAgentFor(fp) {
    const major = (fp.ua && fp.ua.browserMajor) || 130;
    const os = (fp.ua && fp.ua.os) || 'Windows NT 10.0; Win64; x64';
    return `Mozilla/5.0 (${os}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Safari/537.36`;
}

/* ------------------------------------------------------------------ profiles */

function makeId(root) {
    const base = path.join(root, 'profiles');
    for (let i = 0; i < 20; i++) {
        const id = `adp_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
        if (!fs.existsSync(path.join(base, id))) return id;
    }
    throw adError('E_INTERNAL', 'Could not allocate a unique profile id.');
}

function validateProxy(input, options) {
    const opts = options || {};
    const empty = {
        schemaVersion: SCHEMA_VERSION, enabled: false, type: 'http', host: '', port: 0,
        username: '', password: '', usernameEncrypted: null, passwordEncrypted: null, check: null
    };
    if (input === undefined || input === null || input === false) return empty;
    if (typeof input !== 'object' || Array.isArray(input)) throw adError('E_INVALID_INPUT', 'Proxy must be an object.');
    const enabled = !!input.enabled;
    const type = String(input.type || 'http').toLowerCase();
    if (LIMITS.proxyTypes.indexOf(type) === -1) {
        throw adError('E_INVALID_INPUT', 'Proxy type must be http, https or socks5.');
    }
    const host = typeof input.host === 'string' ? input.host.trim() : '';
    const port = Number(input.port);
    if (enabled) {
        // Chrome builds --proxy-server=<type>://<host>:<port>. A pasted URL,
        // userinfo, path or whitespace would produce a malformed argument that
        // fails silently inside Chrome; accept only a host or bracketed IPv6.
        const looksLikeUrl = /:\/\/|[\s/\\?#@]/.test(host)
            || (host.includes(':') && !/^\[[0-9A-Fa-f:.]+\]$/.test(host));
        if (looksLikeUrl) {
            throw adError('E_INVALID_INPUT', 'Proxy host must be a hostname or IP address, not a URL.');
        }
        if (!host || !/^\d+$/.test(String(input.port)) || port < 1 || port > 65535) {
            throw adError('E_INVALID_INPUT', 'Proxy host and a valid port are required.');
        }
    }
    // Plaintext credentials are accepted only in memory: encrypt immediately
    // with safeStorage and persist base64 ciphertext. Stored username/password
    // fields stay empty. Ciphertext supplied by a caller is never trusted; only
    // opts.existing (an internal read of proxy.json) can preserve it.
    const suppliedUsername = typeof input.username === 'string' ? input.username.trim() : '';
    const suppliedPassword = typeof input.password === 'string' ? input.password : '';
    let usernameEncrypted = null;
    let passwordEncrypted = null;
    if (suppliedUsername || suppliedPassword) {
        const ss = safeStorageModule();
        if (!ss) throw adError('E_NO_SAFE_STORAGE', SAFE_MESSAGES.E_NO_SAFE_STORAGE);
        try {
            usernameEncrypted = Buffer.from(ss.encryptString(suppliedUsername)).toString('base64');
            passwordEncrypted = Buffer.from(ss.encryptString(suppliedPassword)).toString('base64');
        } catch (err) {
            throw adError('E_NO_SAFE_STORAGE', SAFE_MESSAGES.E_NO_SAFE_STORAGE);
        }
    } else if (opts.existing) {
        usernameEncrypted = typeof opts.existing.usernameEncrypted === 'string' ? opts.existing.usernameEncrypted : null;
        passwordEncrypted = typeof opts.existing.passwordEncrypted === 'string' ? opts.existing.passwordEncrypted : null;
    }
    const check = (typeof input.check === 'string' && input.check.length <= 80) ? input.check : null;
    return {
        schemaVersion: SCHEMA_VERSION, enabled, type, host,
        port: enabled ? port : 0,
        username: '', password: '', usernameEncrypted, passwordEncrypted, check
    };
}

/** Decrypt stored credentials for session use only; never returned to the renderer. */
function decryptProxyCredentials(proxy) {
    const ss = safeStorageModule();
    if (!ss) throw adError('E_OPEN_FAILED', 'The proxy credentials could not be decrypted.');
    const decode = (value) => {
        if (typeof value !== 'string' || !value) return '';
        try { return String(ss.decryptString(Buffer.from(value, 'base64'))); }
        catch (err) { throw adError('E_OPEN_FAILED', 'The proxy credentials could not be decrypted.'); }
    };
    return {
        username: decode(proxy.usernameEncrypted),
        password: decode(proxy.passwordEncrypted)
    };
}

/** Electron proxyRules cannot carry userinfo. Proxy credentials are supplied
 *  through the app-level 'login' event; the session-level event is not emitted
 *  for Chromium CONNECT proxy challenges. Only host:port keys registered by an
 *  anti-detect open are answered, so other login flows are untouched. */
function installProxyLoginHandler() {
    if (proxyLoginInstalled) return;
    const e = electronModule();
    if (!e || !e.app || typeof e.app.on !== 'function') return;
    e.app.on('login', (event, browserWindow, details, authInfo, callback) => {
        if (!authInfo || !authInfo.isProxy) return;
        const key = `${String(authInfo.host || '').toLowerCase().trim()}:${Number(authInfo.port) || 0}`;
        const credentials = proxyCredentials.get(key);
        if (!credentials) return;
        if (event && typeof event.preventDefault === 'function') event.preventDefault();
        if (typeof callback === 'function') callback(credentials.username, credentials.password);
    });
    proxyLoginInstalled = true;
}

function maskUsername(username) {
    const value = String(username || '');
    return value ? `${value.charAt(0)}***` : '';
}

function parseProxyLine(rawLine) {
    let line = String(rawLine || '').trim();
    if (!line) return null;
    let type = 'http';
    const prefix = line.match(/^(https?|socks5):\/\//i);
    if (prefix) {
        type = prefix[1].toLowerCase();
        line = line.slice(prefix[0].length).trim();
    }
    let username = '';
    let password = '';
    let userinfo = false;
    const at = line.lastIndexOf('@');
    if (at !== -1) {
        const creds = line.slice(0, at);
        const colon = creds.indexOf(':');
        username = colon === -1 ? creds : creds.slice(0, colon);
        password = colon === -1 ? '' : creds.slice(colon + 1);
        line = line.slice(at + 1).trim();
        userinfo = true;
    }
    const parts = line.split(':');
    if (parts.length < 2) return null;
    let host = parts[0].trim();
    let portRaw = parts[1].trim();
    if (!userinfo && parts.length >= 4) {
        username = parts[2];
        password = parts.slice(3).join(':');
    }
    if (!host || !/^\d+$/.test(portRaw)) return null;
    const port = Number(portRaw);
    if (port < 1 || port > 65535) return null;
    if (LIMITS.proxyTypes.indexOf(type) === -1) return null;
    return { type, host, port, username, password };
}

function proxyFileRecord(token, index) {
    const entry = PROXY_FILE_TOKENS.get(String(token || ''));
    if (!entry) throw adError('E_INVALID_INPUT', 'The selected proxy list is no longer available. Pick the file again.');
    const record = entry.records[index];
    if (!record) throw adError('E_INVALID_INPUT', 'The selected proxy entry is invalid.');
    return { token: String(token), record };
}

function extensionCount(dir) {
    try {
        const base = path.join(dir, 'extensions');
        return fs.readdirSync(base, { withFileTypes: true })
            .filter(entry => entry.isDirectory() && fs.existsSync(path.join(base, entry.name, 'manifest.json'))).length;
    } catch (err) { return 0; }
}

/** ProfileSummary shape: ROUND 17 fields plus the new editable identity/proxy fields. */
function summarize(profile, proxy, dir, fp) {
    const seed = (profile.identitySeed !== undefined && profile.identitySeed !== null)
        ? profile.identitySeed
        : ((fp && fp.seed !== undefined) ? fp.seed : 0);
    return {
        id: profile.id,
        name: profile.name,
        note: profile.note || '',
        template: profile.template,
        locale: profile.locale,
        timezone: profile.timezone,
        identitySeed: seed,
        country: profile.country || '',
        city: profile.city || '',
        languageMode: profile.languageMode || 'auto',
        timezoneMode: profile.timezoneMode || 'auto',
        countryMode: profile.countryMode || 'auto',
        proxyEnabled: !!(proxy && proxy.enabled),
        proxyHost: (proxy && proxy.host) || '',
        proxyPort: (proxy && Number(proxy.port)) || 0,
        status: openWindows.has(profile.id) ? 'open' : (profile.status || 'closed'),
        // Compatibility flag for the shipped renderer, which still checks p.running === true.
        running: openWindows.has(profile.id),
        extensionCount: extensionCount(dir),
        createdAt: profile.createdAt,
        lastUsedAt: profile.lastUsedAt || null
    };
}

function listProfiles(root) {
    const out = [];
    const base = path.join(root, 'profiles');
    let entries;
    try { entries = fs.readdirSync(base, { withFileTypes: true }); }
    catch (err) { return out; }
    for (const entry of entries) {
        if (!entry.isDirectory() || !ID_RE.test(entry.name)) continue;
        const dir = path.join(base, entry.name);
        try { assertSafeChild(root, dir, { allowMissing: true }); } catch (err) { continue; }
        try {
            const profile = readJsonStrict(path.join(dir, 'profile.json'), 'Profile', { root });
            const proxy = readJsonStrict(path.join(dir, 'proxy.json'), 'Proxy', { root, missingOk: true });
            const fp = readJsonStrict(path.join(dir, 'fingerprint.json'), 'Fingerprint', { root, missingOk: true });
            if (fp) migrateFingerprintGpu(fp, path.join(dir, 'fingerprint.json'), root);
            out.push(summarize(profile, proxy, dir, fp));
        } catch (err) { /* one bad profile must not blank the whole dashboard */ }
    }
    out.sort((a, b) => String(b.lastUsedAt || b.createdAt).localeCompare(String(a.lastUsedAt || a.createdAt)));
    return out;
}

function copyTree(src, dst) {
    if (!fs.existsSync(src)) return 0;
    let copied = 0;
    fs.mkdirSync(dst, { recursive: true });
    for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
        const from = path.join(src, entry.name);
        const to = path.join(dst, entry.name);
        if (entry.isDirectory()) copied += copyTree(from, to);
        else if (entry.isFile()) { fs.copyFileSync(from, to); copied++; }
        // symlinks are intentionally not followed/copied
    }
    return copied;
}

/* ------------------------------------------------------------------- cookie IO */

function normalizeCookie(c) {
    return {
        name: String(c.name || ''),
        value: String(c.value === undefined || c.value === null ? '' : c.value),
        domain: String(c.domain || ''),
        path: String(c.path || '/'),
        expires: Number(c.expires) || 0,
        httpOnly: !!c.httpOnly,
        secure: !!c.secure,
        sameSite: c.sameSite || 'unspecified'
    };
}

function toNetscape(list) {
    const lines = ['# Netscape HTTP Cookie File', '# Generated by VidPulse Anti-detect browser',
        '# This is a generated file! Do not edit.', ''];
    for (const c of list) {
        const domain = String(c.domain || '');
        const prefix = c.httpOnly ? '#HttpOnly_' : '';
        const subdomains = domain.charAt(0) === '.' ? 'TRUE' : 'FALSE';
        const expires = Number.isFinite(Number(c.expires)) ? Math.floor(Number(c.expires)) : 0;
        lines.push([
            `${prefix}${domain}`, subdomains, String(c.path || '/'),
            c.secure ? 'TRUE' : 'FALSE', String(expires),
            String(c.name || ''), String(c.value === undefined || c.value === null ? '' : c.value)
        ].join('\t'));
    }
    return lines.join('\r\n') + '\r\n';
}

function validateCookie(c) {
    if (!c || typeof c !== 'object' || Array.isArray(c)) throw new Error('A cookie entry is invalid.');
    const name = String(c.name || '').trim();
    const value = c.value === undefined || c.value === null ? '' : String(c.value);
    const domain = String(c.domain || '').trim();
    let cookiePath = String(c.path || '/').trim() || '/';
    if (!name || !domain || /\s/.test(domain)) throw new Error('A cookie has an invalid name or domain.');
    if (cookiePath.charAt(0) !== '/') cookiePath = '/' + cookiePath;
    const sameSiteRaw = String(c.sameSite || 'unspecified').toLowerCase();
    const sameSite = ['unspecified', 'none', 'lax', 'strict'].indexOf(sameSiteRaw) === -1 ? 'unspecified' : sameSiteRaw;
    return {
        name, value, domain, path: cookiePath, sameSite,
        secure: !!c.secure, httpOnly: !!c.httpOnly, expires: Number(c.expires) || 0
    };
}

function parseCookies(raw) {
    const text = String(raw || '').replace(/^\uFEFF/, '');
    if (!text.trim()) throw new Error('The cookie file is empty.');
    let arr;
    if (text.trim().charAt(0) === '[' || text.trim().charAt(0) === '{') {
        let parsed;
        try { parsed = JSON.parse(text); }
        catch (err) { throw new Error('Invalid JSON cookie file.'); }
        if (Array.isArray(parsed)) arr = parsed;
        else if (parsed && Array.isArray(parsed.cookies)) arr = parsed.cookies;
        else throw new Error('JSON must contain an array of cookies.');
    } else {
        arr = [];
        for (const line of text.split(/\r?\n/)) {
            if (!line.trim()) continue;
            let httpOnly = false;
            let body = line;
            if (body.indexOf('#HttpOnly_') === 0) { httpOnly = true; body = body.slice('#HttpOnly_'.length); }
            else if (body.charAt(0) === '#') continue;
            const parts = body.split('\t');
            if (parts.length < 7) continue;
            const domain = parts[0];
            const cookiePath = parts[2] || '/';
            const secure = /^TRUE$/i.test(parts[3]);
            const expires = Number(parts[4]) || 0;
            const name = parts[5];
            const value = parts.slice(6).join('\t');
            if (!name || !domain) continue;
            arr.push({ name, value, domain, path: cookiePath, secure, httpOnly, expires, sameSite: 'unspecified' });
        }
        if (!arr.length) throw new Error('No cookies found in the Netscape file.');
    }
    return arr.map(validateCookie);
}

/* ---------------------------------------------------------------- public API */

/**
 * No browser window survives an app restart. Once per process, rewrite any
 * persisted live status to `closed` so the dashboard stops claiming a profile
 * is running when nothing was actually launched. lastUsedAt is preserved.
 * Best-effort and local-only: one bad profile never blocks startup.
 */
function reconcilePersistedStatuses() {
    if (statusesReconciled) return;
    statusesReconciled = true;
    try {
        const cfg = loadConfig();
        const base = path.join(cfg.root, 'profiles');
        let entries;
        try { entries = fs.readdirSync(base, { withFileTypes: true }); }
        catch (err) { return; }
        for (const entry of entries) {
            if (!entry.isDirectory() || !ID_RE.test(entry.name)) continue;
            const file = path.join(base, entry.name, 'profile.json');
            try {
                assertSafeChild(cfg.root, file, { allowMissing: true });
                if (!fs.existsSync(file)) continue;
                const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
                const stale = doc.status === 'opening' || doc.status === 'running' ||
                    doc.status === 'open' || doc.running === true;
                if (!stale) continue;
                doc.status = 'closed';
                delete doc.running;
                writeJsonAtomic(file, doc, cfg.root);
            } catch (err) { /* one bad profile must not block startup */ }
        }
    } catch (err) { /* reconciliation is best-effort */ }
}

function init(mainWindow, hooks) {
    if (mainWindow && typeof WeakRef === 'function') mainWindowRef = new WeakRef(mainWindow);
    else if (mainWindow) mainWindowRef = { deref: () => mainWindow };
    if (hooks && typeof hooks === 'object') chromeHooks = hooks;
    reconcilePersistedStatuses();
    installProxyLoginHandler();
    // The command dispatcher stays engine-owned; main.js only holds the window
    // registry and the single non-antidetect IPC channel. No new module exports.
    try {
        if (chromeHooks && typeof chromeHooks.setChromeDispatcher === 'function') {
            chromeHooks.setChromeDispatcher(dispatchChromeCommand);
        }
        if (chromeHooks && typeof chromeHooks.setExtensionDispatcher === 'function') {
            chromeHooks.setExtensionDispatcher(dispatchExtensionCommand);
        }
    } catch (err) { /* hook setup is best-effort */ }
    return true;
}

function state() {
    try {
        const cfg = ensureRoot();
        const cdpPort = cdpPortFromEnv();
        return {
            ok: true,
            root: cfg.root,
            defaultRoot: defaultRoot(),
            profiles: listProfiles(cfg.root),
            limits: LIMITS,
            automation: {
                cdpEnabled: cdpPort !== null,
                cdpPort,
                cdpUrl: cdpPort === null ? null : `http://127.0.0.1:${cdpPort}`
            }
        };
    } catch (err) { return toFailure(err); }
}

function profileDirsAt(root) {
    const out = [];
    const base = path.join(root, 'profiles');
    let entries = [];
    try { entries = fs.readdirSync(base, { withFileTypes: true }); }
    catch (err) { return out; }
    for (const entry of entries) {
        if (!entry.isDirectory()) continue;
        const dir = path.join(base, entry.name);
        if (fs.existsSync(path.join(dir, 'profile.json'))) out.push(dir);
    }
    return out;
}

function countProfilesAt(root) { return profileDirsAt(root).length; }

/** A picked folder may be the root itself or may contain the legacy root name. */
function findStorageRoot(chosen) {
    const direct = path.resolve(chosen);
    if (countProfilesAt(direct)) return direct;
    const nested = path.join(direct, DEFAULT_DIR_NAME);
    if (countProfilesAt(nested)) return nested;
    return direct;
}

/** Copy without overwriting: existing saved data always wins on a merge. */
function mergeTree(src, dst) {
    if (!fs.existsSync(src)) return 0;
    let copied = 0;
    fs.mkdirSync(dst, { recursive: true });
    for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
        const from = path.join(src, entry.name);
        const to = path.join(dst, entry.name);
        if (entry.isDirectory()) copied += mergeTree(from, to);
        else if (entry.isFile() && !fs.existsSync(to)) {
            fs.copyFileSync(from, to);
            copied++;
        }
        // symlinks are intentionally not followed/copied
    }
    return copied;
}

async function importProfilesFrom(sourcePath) {
    const cfg = ensureRoot();
    const picked = path.resolve(sourcePath);
    const isZip = /\.zip$/i.test(picked);
    let source = picked;
    let tempDir = null;
    if (isZip) {
        tempDir = fs.mkdtempSync(path.join(cfg.root, '_trash', 'profile-import-'));
        try { assertSafeChild(cfg.root, tempDir); }
        catch (err) {
            try { fs.rmSync(tempDir, { force: true, recursive: true }); } catch (_) {}
            throw err;
        }
        await extractProfileZip(picked, tempDir, cfg.root);
        source = tempDir;
    }
    try {
    const candidates = [];
    const add = (dir) => {
        const resolved = path.resolve(dir);
        if (candidates.indexOf(resolved) < 0) candidates.push(resolved);
    };
    if (fs.existsSync(path.join(source, 'profile.json'))) add(source);
    for (const base of [source, path.join(source, DEFAULT_DIR_NAME)]) {
        for (const dir of profileDirsAt(base)) add(dir);
    }
    if (!candidates.length) {
        throw adError('E_NOT_FOUND', 'Choose a profile folder or a storage folder that contains profiles.');
    }
    const imported = [];
    for (const srcDir of candidates) {
        const doc = readJsonStrict(path.join(srcDir, 'profile.json'), 'Profile');
        let id = typeof doc.id === 'string' && ID_RE.test(doc.id) ? doc.id : makeId(cfg.root);
        let target = path.join(cfg.root, 'profiles', id);
        assertInside(cfg.root, target);
        assertProfileChildren(cfg.root, target);
        if (fs.existsSync(target)) {
            id = makeId(cfg.root);
            target = path.join(cfg.root, 'profiles', id);
            assertInside(cfg.root, target);
            assertProfileChildren(cfg.root, target);
        }
        fs.mkdirSync(target, { recursive: true });
        copyTree(srcDir, target);

        const originalName = typeof doc.name === 'string' && doc.name.trim() ? doc.name.trim() : 'Imported profile';
        if (id !== doc.id) doc.name = originalName + ' (imported)';
        doc.id = id;
        doc.status = 'closed';
        doc.lastUsedAt = null;

        let fp = null;
        try { fp = readJsonStrict(path.join(target, 'fingerprint.json'), 'Fingerprint', { root: cfg.root }); }
        catch (err) { fp = null; }
        if (fp) migrateFingerprintGpu(fp, path.join(target, 'fingerprint.json'), cfg.root);
        if (!fp || typeof fp !== 'object') {
            fp = generateFingerprint({
                template: doc.template || DEFAULT_TEMPLATE,
                locale: doc.locale || DEFAULT_LOCALE,
                timezone: doc.timezone || DEFAULT_TIMEZONE,
                seed: allocUniqueSeed(cfg.root, [target])
            });
        }
        const usedSeeds = collectProfileSeeds(cfg.root, [target]);
        if (!Number.isFinite(Number(fp.seed)) || usedSeeds.has(Number(fp.seed) >>> 0)) {
            fp.seed = allocUniqueSeed(cfg.root, [target]);
        }
        doc.identitySeed = Number(fp.seed) >>> 0;
        writeJsonAtomic(path.join(target, 'fingerprint.json'), fp, cfg.root);
        writeJsonAtomic(path.join(target, 'profile.json'), doc, cfg.root);
        // Re-validate imported proxy data through the same gate used by the
        // create/edit forms; a saved URL-style host must not bypass it and
        // reach Chrome as --proxy-server=http://https://host:port.
        const proxyPath = path.join(target, 'proxy.json');
        let importedProxy;
        try { importedProxy = readJsonStrict(proxyPath, 'Proxy', { root: cfg.root, missingOk: true }); }
        catch (err) { importedProxy = null; }
        if (!importedProxy || typeof importedProxy !== 'object') importedProxy = validateProxy({});
        else if (typeof importedProxy.host === 'string') {
            const scheme = importedProxy.host.match(/^(https?|socks5):\/\//i);
            if (scheme) {
                importedProxy = {
                    ...importedProxy,
                    type: scheme[1].toLowerCase(),
                    host: importedProxy.host.slice(scheme[0].length).trim()
                };
            }
        }
        writeJsonAtomic(proxyPath, validateProxy(importedProxy, { existing: importedProxy }), cfg.root);
        imported.push({ id, name: doc.name, source: srcDir, identitySeed: doc.identitySeed });
    }
    return { ok: true, imported, importedCount: imported.length, root: cfg.root };
    } finally {
        if (tempDir) {
            try { fs.rmSync(tempDir, { force: true, recursive: true }); } catch (err) {}
        }
    }
}

/** Export one closed profile as a portable ZIP with all of its saved data. */
async function exportProfile(input) {
    const req = (input && typeof input === 'object' && !Array.isArray(input)) ? input : {};
    const cfg = ensureRoot();
    const p = profilePaths(req.id);
    readJsonStrict(p.profileFile, 'Profile', { root: cfg.root });
    if (openWindows.has(req.id) || openingWindows.has(req.id)) {
        throw adError('E_INVALID_INPUT', 'Close the Chrome profile before exporting it.');
    }
    const destDir = path.resolve(req.path || '');
    if (!destDir || !fs.existsSync(destDir) || !fs.statSync(destDir).isDirectory()) {
        throw adError('E_NOT_FOUND', 'The export folder could not be found.');
    }
    const profile = readJsonStrict(p.profileFile, 'Profile', { root: cfg.root });
    const safeName = String(profile.name || req.id).replace(/[^A-Za-z0-9._-]+/g, '_').slice(0, 80) || 'profile';
    let outFile = path.join(destDir, safeName + '.zip');
    let suffix = 2;
    while (fs.existsSync(outFile)) outFile = path.join(destDir, safeName + '-' + suffix++ + '.zip');
    await writeProfileZip(p.dir, outFile, cfg.root);
    return {
        ok: true,
        exportedPath: outFile,
        profileId: req.id,
        name: profile.name,
        size: fs.statSync(outFile).size
    };
}

async function pickChFolder(e, cfg, mode) {
    const options = {
        title: 'Choose anti-detect browser storage folder',
        defaultPath: cfg.root,
        properties: ['openDirectory', 'createDirectory']
    };
    if (mode === 'import-profile') {
        options.title = 'Choose a saved profile folder or profile ZIP';
        options.properties = ['openFile', 'openDirectory'];
        options.filters = [{ name: 'VidPulse profile ZIP', extensions: ['zip'] }];
    } else if (mode === 'export-profile') {
        options.title = 'Choose where to export this Chrome profile';
    }
    const result = await e.dialog.showOpenDialog(options);
    if (result.canceled || !result.filePaths || !result.filePaths.length) {
        return { ok: true, canceled: true, cancelled: true };
    }
    return { path: path.resolve(result.filePaths[0]) };
}

async function pickStorage(input) {
    try {
        const req = (input && typeof input === 'object' && !Array.isArray(input)) ? input : {};
        const mode = req.mode === 'import-profile' || req.mode === 'export-profile' ? req.mode : 'root';
        const cfg = loadConfig();
        // A storage-root copy or profile import must never race a live Chrome
        // window: Windows session files are locked and the copy would be partial.
        if (openWindows.size > 0 || openingWindows.size > 0 || hasActiveProfile(cfg.root)) {
            throw adError('E_INVALID_INPUT', 'Close all browser windows before changing the storage folder.');
        }
        const e = electronModule();
        if (!e || !e.dialog || typeof e.dialog.showOpenDialog !== 'function') {
            throw adError('E_INTERNAL', 'The native folder picker is unavailable.');
        }
        const picked = await pickChFolder(e, cfg, mode);
        if (picked.canceled) return picked;
        if (mode === 'import-profile') return await importProfilesFrom(picked.path);
        if (mode === 'export-profile') return await exportProfile({ id: req.id, path: picked.path });

        const detectedRoot = findStorageRoot(picked.path);
        fs.mkdirSync(detectedRoot, { recursive: true });
        const newRoot = canonicalStorageRoot(detectedRoot);
        const detected = countProfilesAt(newRoot);
        if (newRoot.toLowerCase() === cfg.root.toLowerCase()) {
            return { ok: true, root: cfg.root, copied: 0, detected };
        }
        // Copy only; the old root stays as a complete backup. Files already
        // present in the chosen root are kept so a restored profile is not
        // overwritten by an older copy.
        let copied = mergeTree(path.join(cfg.root, 'profiles'), path.join(newRoot, 'profiles'));
        copied += mergeTree(path.join(cfg.root, '_trash'), path.join(newRoot, '_trash'));
        cfg.root = newRoot;
        writeJsonAtomic(configFile(), cfg);
        fs.mkdirSync(path.join(cfg.root, 'profiles'), { recursive: true });
        fs.mkdirSync(path.join(cfg.root, '_trash'), { recursive: true });
        return { ok: true, root: newRoot, copied, detected, adopted: detected > 0 };
    } catch (err) { return toFailure(err); }
}

async function revealStorage() {
    try {
        const cfg = ensureRoot();
        const e = electronModule();
        if (!e || !e.shell || typeof e.shell.openPath !== 'function') {
            throw adError('E_INTERNAL', 'File Explorer is unavailable.');
        }
        // shell.openPath resolves to '' on success and to an error string on
        // failure; it can also reject. Neither case may be reported as success.
        const result = await e.shell.openPath(cfg.root);
        if (result) throw adError('E_OPEN_FAILED', 'The storage folder could not be opened in File Explorer.');
        return { ok: true, path: cfg.root };
    } catch (err) { return toFailure(err); }
}

/* ------------------------------------------------- identity seed allocation */

function collectProfileSeeds(root, excludeDirs) {
    const excludes = Array.isArray(excludeDirs) ? excludeDirs : (excludeDirs ? [excludeDirs] : []);
    const seeds = new Set();
    let entries = [];
    try { entries = fs.readdirSync(path.join(root, 'profiles'), { withFileTypes: true }); }
    catch (err) { return seeds; }
    for (const entry of entries) {
        if (!entry.isDirectory() || !ID_RE.test(entry.name)) continue;
        const dir = path.join(root, 'profiles', entry.name);
        if (excludes.some((skip) => path.resolve(skip) === path.resolve(dir))) continue;
        try {
            assertSafeChild(root, dir, { allowMissing: true });
            const fp = readJsonStrict(path.join(dir, 'fingerprint.json'), 'Fingerprint', { root, missingOk: true });
            if (fp && Number.isFinite(Number(fp.seed))) seeds.add(Number(fp.seed) >>> 0);
        } catch (err) { /* an unreadable neighbour cannot block this profile */ }
    }
    return seeds;
}

function assertSeedUnique(root, seed, excludeDir) {
    if (collectProfileSeeds(root, excludeDir).has(seed >>> 0)) {
        throw adError('E_INVALID_INPUT', 'That identity seed is already used by another profile.');
    }
}

function allocUniqueSeed(root, excludeDirs) {
    const used = collectProfileSeeds(root, excludeDirs);
    for (let attempt = 0; attempt < 100; attempt++) {
        const seed = crypto.randomBytes(4).readUInt32LE(0);
        if (!used.has(seed)) { used.add(seed); return seed; }
    }
    throw adError('E_INTERNAL', 'No unique identity seed could be allocated.');
}

function createProfile(input) {
    try {
        const req = (input && typeof input === 'object' && !Array.isArray(input)) ? input : {};
        const name = typeof req.name === 'string' ? req.name.trim() : '';
        if (!name || name.length > 120) throw adError('E_INVALID_INPUT', 'Give the profile a name (1-120 characters).');
        if (req.template !== undefined && !Object.prototype.hasOwnProperty.call(TEMPLATES, req.template)) {
            throw adError('E_INVALID_INPUT', 'Template must be windows11 or windows10.');
        }
        const template = req.template || 'windows11';
        const note = typeof req.note === 'string' ? req.note.slice(0, 2000) : '';
        const locale = (typeof req.locale === 'string' && req.locale.trim()) ? req.locale.trim() : 'en-US';
        const timezone = (typeof req.timezone === 'string' && req.timezone.trim()) ? req.timezone.trim() : 'UTC';
        const country = hasOwn(req, 'country') ? textField(req.country, 80, 'Country', true) : '';
        const city = hasOwn(req, 'city') ? textField(req.city, 80, 'City', true) : '';
        const languageMode = hasOwn(req, 'languageMode') ? String(req.languageMode || '').toLowerCase() : 'auto';
        if (languageMode !== 'auto' && languageMode !== 'manual') {
            throw adError('E_INVALID_INPUT', 'Language mode must be auto or manual.');
        }
        const timezoneMode = hasOwn(req, 'timezoneMode') ? String(req.timezoneMode || '').toLowerCase() : 'auto';
        if (timezoneMode !== 'auto' && timezoneMode !== 'manual') {
            throw adError('E_INVALID_INPUT', 'Timezone mode must be auto or manual.');
        }
        const countryMode = hasOwn(req, 'countryMode') ? String(req.countryMode || '').toLowerCase() : 'auto';
        if (countryMode !== 'auto' && countryMode !== 'manual') {
            throw adError('E_INVALID_INPUT', 'Country mode must be auto or manual.');
        }
        const hasExplicitSeed = req.seed !== undefined && req.seed !== null && req.seed !== '';
        if (hasExplicitSeed && !Number.isFinite(Number(req.seed))) {
            throw adError('E_INVALID_INPUT', 'Fingerprint seed must be a number.');
        }
        const proxyDoc = validateProxy(req.proxy);

        const cfg = ensureRoot();
        const seed = hasExplicitSeed ? uint32Field(req.seed, 'Fingerprint seed') : allocUniqueSeed(cfg.root);
        if (hasExplicitSeed) assertSeedUnique(cfg.root, seed);
        const id = makeId(cfg.root);
        const dir = path.join(cfg.root, 'profiles', id);
        assertInside(cfg.root, dir);
        assertProfileChildren(cfg.root, dir);
        for (const sub of PROFILE_CHILDREN) {
            fs.mkdirSync(path.join(dir, sub), { recursive: true });
        }
        const now = new Date().toISOString();
        const fingerprint = generateFingerprint({ template, locale, timezone, seed });
        fingerprint.country = country;
        fingerprint.city = city;
        const profile = {
            schemaVersion: SCHEMA_VERSION, id, name, note, tags: [],
            createdAt: now, lastUsedAt: null, status: 'closed',
            template, locale, timezone,
            identitySeed: fingerprint.seed,
            country, city, languageMode, timezoneMode, countryMode
        };
        writeJsonAtomic(path.join(dir, 'profile.json'), profile, cfg.root);
        writeJsonAtomic(path.join(dir, 'fingerprint.json'), fingerprint, cfg.root);
        writeJsonAtomic(path.join(dir, 'proxy.json'), proxyDoc, cfg.root);
        return { ok: true, profile: summarize(profile, proxyDoc, dir) };
    } catch (err) { return toFailure(err); }
}

/* ---------------------------------------------- profile detail / editing */

function hasOwn(obj, key) { return Object.prototype.hasOwnProperty.call(obj, key); }

function uint32Field(value, label) {
    const n = Number(value);
    if (!Number.isFinite(n) || !Number.isInteger(n) || n < 0 || n > 0xFFFFFFFF) {
        throw adError('E_INVALID_INPUT', `${label} must be a whole number from 0 to 4294967295.`);
    }
    return n >>> 0;
}

function intField(value, min, max, label) {
    const n = Number(value);
    if (!Number.isFinite(n) || !Number.isInteger(n) || n < min || n > max) {
        throw adError('E_INVALID_INPUT', `${label} must be a whole number from ${min} to ${max}.`);
    }
    return n;
}

function textField(value, max, label, allowEmpty) {
    if (typeof value !== 'string') throw adError('E_INVALID_INPUT', `${label} must be text.`);
    const text = value.trim();
    if (!allowEmpty && !text) throw adError('E_INVALID_INPUT', `${label} cannot be empty.`);
    if (text.length > max) throw adError('E_INVALID_INPUT', `${label} must be at most ${max} characters.`);
    return text;
}

function languagesFor(tag) {
    const base = String(tag || '').split('-')[0];
    return base && base.toLowerCase() !== String(tag).toLowerCase() ? [tag, base] : [tag];
}

/** Apply validated explicit overrides on top of a (possibly regenerated) fingerprint. */
function applyFingerprintOverrides(fp, req) {
    if (hasOwn(req, 'template')) fp.template = req.template;
    if (hasOwn(req, 'locale')) {
        fp.language.tag = req.locale;
        fp.language.languages = languagesFor(req.locale);
    }
    if (hasOwn(req, 'language')) {
        fp.language.tag = req.language;
        fp.language.languages = languagesFor(req.language);
    }
    if (hasOwn(req, 'timezone')) fp.timezone.iana = req.timezone;
    if (hasOwn(req, 'identitySeed')) fp.seed = uint32Field(req.identitySeed, 'Identity seed');
    if (hasOwn(req, 'country')) fp.country = req.country;
    if (hasOwn(req, 'city')) fp.city = req.city;
    if (hasOwn(req, 'cpuThreads')) fp.hardware.concurrency = intField(req.cpuThreads, 1, 64, 'CPU threads');
    if (hasOwn(req, 'ramGb')) fp.hardware.deviceMemoryGb = intField(req.ramGb, 1, 256, 'RAM');
    // The GPU identity must always be a real (vendor, renderer) pair from GPU_TABLE.
    if (hasOwn(req, 'gpuVendor') || hasOwn(req, 'gpuRenderer')) {
        const askedVendor = hasOwn(req, 'gpuVendor') ? textField(req.gpuVendor, 200, 'GPU vendor', false) : null;
        const askedRenderer = hasOwn(req, 'gpuRenderer') ? textField(req.gpuRenderer, 300, 'GPU renderer', false) : null;
        const same = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
        let pair;
        if (askedVendor && askedRenderer) {
            pair = GPU_TABLE.find((g) => same(g.vendor, askedVendor) && same(g.renderer, askedRenderer));
            if (!pair) throw adError('E_INVALID_INPUT', 'GPU vendor and renderer must be a supported real pair.');
        } else if (askedVendor) {
            // Prefer the seed's coherent renderer; otherwise fill from the table.
            pair = GPU_TABLE.find((g) => same(g.vendor, askedVendor) && same(g.renderer, fp.webgl.renderer)) ||
                GPU_TABLE.find((g) => same(g.vendor, askedVendor));
            if (!pair) throw adError('E_INVALID_INPUT', 'GPU vendor is not supported.');
        } else {
            pair = GPU_TABLE.find((g) => same(g.renderer, askedRenderer) && same(g.vendor, fp.webgl.vendor)) ||
                GPU_TABLE.find((g) => same(g.renderer, askedRenderer));
            if (!pair) throw adError('E_INVALID_INPUT', 'GPU renderer is not supported.');
        }
        // Explicit same-company guard: a cross-company pair is never accepted,
        // even if a future GPU_TABLE entry is malformed or mixed up.
        if (gpuCompany(pair.vendor) !== gpuCompany(pair.renderer)) {
            throw adError('E_INVALID_INPUT', 'GPU vendor and renderer must belong to the same company.');
        }
        fp.webgl.vendor = pair.vendor;
        fp.webgl.renderer = pair.renderer;
    }
    if (hasOwn(req, 'screenWidth')) fp.screen.width = intField(req.screenWidth, 320, 7680, 'Screen width');
    if (hasOwn(req, 'screenHeight')) fp.screen.height = intField(req.screenHeight, 320, 7680, 'Screen height');
    if (hasOwn(req, 'cameraNoiseSeed')) {
        const seed = uint32Field(req.cameraNoiseSeed, 'Camera noise seed');
        fp.noise.cameraSeed = seed;
        fp.noise.canvasSeed = seed;
    }
    if (hasOwn(req, 'audioNoiseSeed')) fp.noise.audioSeed = uint32Field(req.audioNoiseSeed, 'Audio noise seed');
    if (hasOwn(req, 'clientRectsSeed')) fp.noise.clientRectsSeed = uint32Field(req.clientRectsSeed, 'Client-rects noise seed');
    if (hasOwn(req, 'webglNoiseSeed')) fp.noise.webglSeed = uint32Field(req.webglNoiseSeed, 'WebGL noise seed');
    if (hasOwn(req, 'cameraCount')) fp.mediaDevices.videoinput = intField(req.cameraCount, 0, 16, 'Camera count');
    if (hasOwn(req, 'micCount')) fp.mediaDevices.audioinput = intField(req.micCount, 0, 16, 'Microphone count');
    if (hasOwn(req, 'speakerCount')) fp.mediaDevices.audiooutput = intField(req.speakerCount, 0, 16, 'Speaker count');
    if (hasOwn(req, 'fonts')) {
        if (!Array.isArray(req.fonts) || req.fonts.length > 200) {
            throw adError('E_INVALID_INPUT', 'Fonts must be a list of at most 200 names.');
        }
        fp.fonts = req.fonts.map((font, i) => textField(font, 80, `Font ${i + 1}`, false));
    }
    if (hasOwn(req, 'webrtcMode')) {
        const mode = String(req.webrtcMode || '').toLowerCase();
        if (mode !== 'protected' && mode !== 'disabled') {
            throw adError('E_INVALID_INPUT', 'WebRTC mode must be protected or disabled.');
        }
        fp.webrtc.mode = mode;
    }
    if (hasOwn(req, 'dnt')) {
        if (typeof req.dnt !== 'boolean') throw adError('E_INVALID_INPUT', 'DNT must be true or false.');
        fp.dnt = req.dnt;
    }
    if (hasOwn(req, 'geolocation')) {
        const geo = req.geolocation;
        if (geo === null) {
            fp.geolocation = { latitude: null, longitude: null, accuracyM: null, permission: 'ask' };
        } else if (geo && typeof geo === 'object' && !Array.isArray(geo)) {
            const out = Object.assign({}, fp.geolocation || {});
            const ranges = { latitude: [-90, 90], longitude: [-180, 180], accuracyM: [0, Infinity] };
            for (const key of ['latitude', 'longitude', 'accuracyM']) {
                if (!hasOwn(geo, key)) continue;
                const value = geo[key];
                // Null/empty clears the coordinate and stays valid.
                if (value === null || value === '') { out[key] = null; continue; }
                const n = Number(value);
                if (!Number.isFinite(n)) {
                    throw adError('E_INVALID_INPUT', 'Geolocation coordinates must be numbers.');
                }
                const range = ranges[key];
                if (n < range[0] || n > range[1]) {
                    const label = key === 'accuracyM' ? 'Geolocation accuracy' : `Geolocation ${key}`;
                    throw adError('E_INVALID_INPUT', `${label} is out of range.`);
                }
                out[key] = n;
            }
            if (hasOwn(geo, 'permission')) {
                const permission = String(geo.permission || '').toLowerCase();
                if (['ask', 'granted', 'denied'].indexOf(permission) === -1) {
                    throw adError('E_INVALID_INPUT', 'Geolocation permission is invalid.');
                }
                out.permission = permission;
            }
            fp.geolocation = out;
        } else {
            throw adError('E_INVALID_INPUT', 'Geolocation must be an object.');
        }
    }
}

/** Safe, secret-free view of one profile for the Edit dialog. */
function profileDetail(input) {
    try {
        const req = (input && typeof input === 'object' && !Array.isArray(input)) ? input : {};
        const p = profilePaths(req.id);
        const profile = readJsonStrict(p.profileFile, 'Profile', { root: p.cfg.root });
        const fp = readJsonStrict(p.fingerprintFile, 'Fingerprint', { root: p.cfg.root });
        migrateFingerprintGpu(fp, p.fingerprintFile, p.cfg.root);
        const proxy = readJsonStrict(p.proxyFile, 'Proxy', { root: p.cfg.root, missingOk: true }) ||
            { enabled: false, type: 'http', host: '', port: 0, check: null };
        const hasCredentials = !!(proxy.usernameEncrypted || proxy.passwordEncrypted);
        let usernameMasked = '';
        if (hasCredentials) {
            try { usernameMasked = maskUsername(decryptProxyCredentials(proxy).username); }
            catch (err) { usernameMasked = ''; }
        }
        const noise = fp.noise || {};
        return {
            ok: true,
            root: p.cfg.root,
            profileDir: p.dir,
            profile: {
                id: profile.id,
                name: profile.name,
                note: profile.note || '',
                status: openWindows.has(profile.id) ? 'open' : (profile.status || 'closed'),
                running: openWindows.has(profile.id),
                template: profile.template,
                locale: profile.locale,
                timezone: profile.timezone,
                identitySeed: (profile.identitySeed !== undefined && profile.identitySeed !== null)
                    ? Number(profile.identitySeed) : Number(fp.seed),
                country: profile.country || '',
                city: profile.city || '',
                languageMode: profile.languageMode || 'auto',
                timezoneMode: profile.timezoneMode || 'auto',
                countryMode: profile.countryMode || 'auto',
                createdAt: profile.createdAt,
                lastUsedAt: profile.lastUsedAt || null
            },
            fingerprint: {
                seed: fp.seed,
                template: fp.template,
                cpuThreads: fp.hardware.concurrency,
                ramGb: fp.hardware.deviceMemoryGb,
                gpuVendor: fp.webgl.vendor,
                gpuRenderer: fp.webgl.renderer,
                screenWidth: fp.screen.width,
                screenHeight: fp.screen.height,
                cameraNoiseSeed: noise.cameraSeed !== undefined ? noise.cameraSeed : noise.canvasSeed,
                audioNoiseSeed: noise.audioSeed,
                clientRectsSeed: noise.clientRectsSeed,
                webglNoiseSeed: noise.webglSeed,
                cameraCount: fp.mediaDevices.videoinput,
                micCount: fp.mediaDevices.audioinput,
                speakerCount: fp.mediaDevices.audiooutput,
                fonts: Array.isArray(fp.fonts) ? fp.fonts.slice() : [],
                country: fp.country || profile.country || '',
                city: fp.city || profile.city || '',
                timezone: (fp.timezone && fp.timezone.iana) || profile.timezone || 'UTC',
                language: (fp.language && fp.language.tag) || profile.locale || 'en-US',
                webrtcMode: fp.webrtc && fp.webrtc.mode,
                geolocation: fp.geolocation || { latitude: null, longitude: null, accuracyM: null, permission: 'ask' },
                dnt: !!fp.dnt
            },
            proxy: {
                enabled: !!proxy.enabled,
                type: proxy.type || 'http',
                host: proxy.host || '',
                port: Number(proxy.port) || 0,
                hasCredentials,
                usernameMasked,
                check: proxy.check || null
            }
        };
    } catch (err) { return toFailure(err); }
}

/** Validate and atomically persist any subset of a profile's editable settings. */
function updateProfile(payload) {
    try {
        const req = (payload && typeof payload === 'object' && !Array.isArray(payload)) ? payload : {};
        const p = profilePaths(req.id);
        const profile = readJsonStrict(p.profileFile, 'Profile', { root: p.cfg.root });
        const fp = readJsonStrict(p.fingerprintFile, 'Fingerprint', { root: p.cfg.root });
        migrateFingerprintGpu(fp, p.fingerprintFile, p.cfg.root);
        const existingProxy = readJsonStrict(p.proxyFile, 'Proxy', { root: p.cfg.root, missingOk: true }) ||
            { enabled: false, type: 'http', host: '', port: 0, check: null };
        if (openWindows.has(req.id) || openingWindows.has(req.id) ||
            profile.status === 'opening' || profile.status === 'open' || profile.status === 'running') {
            throw adError('E_INVALID_INPUT', 'Close the browser before editing this profile.');
        }

        const outProfile = Object.assign({}, profile);
        if (hasOwn(req, 'name')) outProfile.name = textField(req.name, 120, 'Name', false);
        if (hasOwn(req, 'note')) {
            if (typeof req.note !== 'string' || req.note.length > 2000) {
                throw adError('E_INVALID_INPUT', 'Note must be text of at most 2000 characters.');
            }
            outProfile.note = req.note;
        }
        if (hasOwn(req, 'template')) {
            if (!hasOwn(TEMPLATES, req.template)) throw adError('E_INVALID_INPUT', 'Template must be windows11 or windows10.');
            outProfile.template = req.template;
        }
        if (hasOwn(req, 'locale')) outProfile.locale = textField(req.locale, 100, 'Locale', false);
        if (hasOwn(req, 'timezone')) outProfile.timezone = textField(req.timezone, 100, 'Timezone', false);
        if (hasOwn(req, 'country')) outProfile.country = textField(req.country, 80, 'Country', true);
        if (hasOwn(req, 'city')) outProfile.city = textField(req.city, 80, 'City', true);
        if (hasOwn(req, 'languageMode')) {
            const mode = String(req.languageMode || '').toLowerCase();
            if (mode !== 'auto' && mode !== 'manual') throw adError('E_INVALID_INPUT', 'Language mode must be auto or manual.');
            outProfile.languageMode = mode;
        }
        if (hasOwn(req, 'timezoneMode')) {
            const mode = String(req.timezoneMode || '').toLowerCase();
            if (mode !== 'auto' && mode !== 'manual') throw adError('E_INVALID_INPUT', 'Timezone mode must be auto or manual.');
            outProfile.timezoneMode = mode;
        }
        if (hasOwn(req, 'countryMode')) {
            const mode = String(req.countryMode || '').toLowerCase();
            if (mode !== 'auto' && mode !== 'manual') throw adError('E_INVALID_INPUT', 'Country mode must be auto or manual.');
            outProfile.countryMode = mode;
        }
        if (!outProfile.countryMode) outProfile.countryMode = 'auto';

        // A changed identity seed regenerates the deterministic base; explicit
        // overrides are then applied on top. Otherwise mutate the current doc.
        const seedChanged = hasOwn(req, 'identitySeed') &&
            uint32Field(req.identitySeed, 'Identity seed') !== (Number(fp.seed) >>> 0);
        let outFp;
        if (seedChanged) {
            const newSeed = uint32Field(req.identitySeed, 'Identity seed');
            assertSeedUnique(p.cfg.root, newSeed, p.dir);
            outFp = generateFingerprint({
                template: outProfile.template,
                locale: outProfile.locale,
                timezone: outProfile.timezone,
                seed: newSeed
            });
            outFp.country = outProfile.country;
            outFp.city = outProfile.city;
        } else {
            outFp = JSON.parse(JSON.stringify(fp));
        }
        applyFingerprintOverrides(outFp, req);
        if (outFp.noise.cameraSeed === undefined) outFp.noise.cameraSeed = outFp.noise.canvasSeed;
        if (outFp.country === undefined) outFp.country = outProfile.country;
        if (outFp.city === undefined) outFp.city = outProfile.city;
        outProfile.identitySeed = outFp.seed;
        // Keep the profile-level identity fields in sync with the fingerprint.
        outProfile.template = outFp.template;
        outProfile.locale = outFp.language.tag;
        outProfile.timezone = outFp.timezone.iana;
        // status / lastUsedAt / createdAt deliberately preserved from `profile`.

        // Proxy fields may be nested under `proxy` or sent flat as proxy*.
        const psrc = (req.proxy && typeof req.proxy === 'object' && !Array.isArray(req.proxy)) ? req.proxy : {};
        const field = (name) => {
            const flat = `proxy${name.charAt(0).toUpperCase()}${name.slice(1)}`;
            if (hasOwn(req, name)) return req[name];
            if (hasOwn(psrc, name)) return psrc[name];
            if (hasOwn(req, flat)) return req[flat];
            return undefined;
        };
        const proxyInput = {
            enabled: field('enabled') !== undefined ? !!field('enabled') : existingProxy.enabled,
            type: field('type') !== undefined ? field('type') : existingProxy.type,
            host: field('host') !== undefined ? field('host') : existingProxy.host,
            port: field('port') !== undefined ? field('port') : existingProxy.port,
            check: existingProxy.check || null
        };
        if (field('username') !== undefined) proxyInput.username = field('username');
        if (field('password') !== undefined) proxyInput.password = field('password');

        let consumedToken = null;
        if (hasOwn(req, 'proxyFileToken') || hasOwn(req, 'proxyFileIndex')) {
            const index = Number(req.proxyFileIndex);
            if (!Number.isInteger(index) || index < 0) {
                throw adError('E_INVALID_INPUT', 'The selected proxy entry is invalid.');
            }
            const selected = proxyFileRecord(req.proxyFileToken, index);
            consumedToken = selected.token;
            proxyInput.type = selected.record.type;
            proxyInput.host = selected.record.host;
            proxyInput.port = selected.record.port;
            proxyInput.username = selected.record.username;
            proxyInput.password = selected.record.password;
            proxyInput.enabled = true;
        }
        const outProxy = validateProxy(proxyInput, { existing: existingProxy });

        // All validation is complete: only now touch the three files.
        const profileFile = path.join(p.dir, 'profile.json');
        assertSafeChild(p.cfg.root, profileFile, { allowMissing: true });
        assertSafeChild(p.cfg.root, p.fingerprintFile, { allowMissing: true });
        assertSafeChild(p.cfg.root, p.proxyFile, { allowMissing: true });
        writeJsonAtomic(profileFile, outProfile, p.cfg.root);
        writeJsonAtomic(p.fingerprintFile, outFp, p.cfg.root);
        writeJsonAtomic(p.proxyFile, outProxy, p.cfg.root);
        if (consumedToken) PROXY_FILE_TOKENS.delete(consumedToken);
        return { ok: true, profile: summarize(outProfile, outProxy, p.dir, outFp) };
    } catch (err) { return toFailure(err); }
}

/** Copy a closed profile to a new id, keeping its fingerprint and encrypted proxy. */
function cloneProfile(input) {
    try {
        const req = (input && typeof input === 'object' && !Array.isArray(input)) ? input : {};
        const p = profilePaths(req.id);
        const source = readJsonStrict(p.profileFile, 'Profile', { root: p.cfg.root });
        if (openWindows.has(req.id) || openingWindows.has(req.id) ||
            source.status === 'opening' || source.status === 'open' || source.status === 'running') {
            throw adError('E_INVALID_INPUT', 'Close the source browser before cloning this profile.');
        }
        const name = req.name !== undefined ? textField(req.name, 120, 'Name', false) : `${source.name} copy`;
        const id = makeId(p.cfg.root);
        const dst = path.join(p.cfg.root, 'profiles', id);
        assertInside(p.cfg.root, dst);
        assertProfileChildren(p.cfg.root, dst);
        assertSafeChild(p.cfg.root, p.dir, { allowMissing: true });
        copyTree(p.dir, dst); // skips symlinks; proxy.json keeps its encrypted credentials
        // A clone must never inherit the source identity: allocate a fresh, unused
        // uint32 seed so CPU/RAM/GPU and all four noise seeds are regenerated.
        const seed = allocUniqueSeed(p.cfg.root, [p.dir, dst]);
        const fp = generateFingerprint({
            template: source.template, locale: source.locale, timezone: source.timezone, seed
        });
        // The clone gets a fresh table-derived identity; run the same migration
        // guard so no legacy vendor can ever survive into the new fingerprint.
        migrateFingerprintGpu(fp);
        fp.country = source.country || '';
        fp.city = source.city || '';
        if (fp.noise.cameraSeed === undefined) fp.noise.cameraSeed = fp.noise.canvasSeed;
        const cloneOverrides = Object.assign({}, req);
        delete cloneOverrides.identitySeed; // clone always gets the fresh seed above
        applyFingerprintOverrides(fp, cloneOverrides);
        const clone = Object.assign({}, source, {
            id, name, createdAt: new Date().toISOString(), lastUsedAt: null, status: 'closed',
            identitySeed: fp.seed,
            template: fp.template,
            locale: fp.language.tag,
            timezone: fp.timezone.iana
        });
        const proxy = readJsonStrict(path.join(dst, 'proxy.json'), 'Proxy', { root: p.cfg.root, missingOk: true });
        assertSafeChild(p.cfg.root, path.join(dst, 'fingerprint.json'), { allowMissing: true });
        assertSafeChild(p.cfg.root, path.join(dst, 'profile.json'), { allowMissing: true });
        writeJsonAtomic(path.join(dst, 'fingerprint.json'), fp, p.cfg.root);
        writeJsonAtomic(path.join(dst, 'profile.json'), clone, p.cfg.root);
        return { ok: true, profile: summarize(clone, proxy, dst, fp) };
    } catch (err) { return toFailure(err); }
}

/** Pick a WebShare-style proxy .txt; keep parsed records only in an in-memory token store. */
async function pickProxyFile() {
    try {
        const e = electronModule();
        if (!e || !e.dialog || typeof e.dialog.showOpenDialog !== 'function') {
            throw adError('E_INTERNAL', 'The native file picker is unavailable.');
        }
        const picked = await e.dialog.showOpenDialog({
            title: 'Import proxy list (.txt)',
            properties: ['openFile'],
            filters: [
                { name: 'Proxy list', extensions: ['txt'] },
                { name: 'All files', extensions: ['*'] }
            ]
        });
        if (picked.canceled || !picked.filePaths || !picked.filePaths.length) {
            return { ok: true, canceled: true, cancelled: true };
        }
        let raw;
        try { raw = fs.readFileSync(picked.filePaths[0], 'utf8'); }
        catch (err) { throw adError('E_PARSE_FAILED', 'The proxy file could not be read.'); }
        const records = [];
        let considered = 0;
        for (const line of String(raw || '').replace(/^\uFEFF/, '').split(/\r?\n/)) {
            if (!line.trim()) continue;
            if (considered >= 100) break;
            considered++;
            const item = parseProxyLine(line);
            if (!item) continue;
            records.push({
                index: records.length, type: item.type, host: item.host, port: item.port,
                username: item.username, password: item.password
            });
        }
        if (!records.length) throw adError('E_PARSE_FAILED', 'No proxy entries were found in the file.');
        const token = crypto.randomBytes(24).toString('hex');
        while (PROXY_FILE_TOKENS.size >= MAX_PROXY_FILE_TOKENS) {
            const oldest = PROXY_FILE_TOKENS.keys().next().value;
            if (oldest === undefined) break;
            PROXY_FILE_TOKENS.delete(oldest);
        }
        PROXY_FILE_TOKENS.set(token, { records });
        return {
            ok: true,
            token,
            entries: records.map((r) => ({
                index: r.index, type: r.type, host: r.host, port: r.port,
                usernameMasked: maskUsername(r.username)
            }))
        };
    } catch (err) { return toFailure(err); }
}

function removeProfile(input) {
    try {
        const id = input && input.id;
        const p = profilePaths(id);
        readJsonStrict(p.profileFile, 'Profile', { root: p.cfg.root });
        if (openWindows.has(id) || openingWindows.has(id)) {
            throw adError('E_INVALID_INPUT', 'Close the browser before removing this profile.');
        }
        const trashRoot = path.join(p.cfg.root, '_trash');
        fs.mkdirSync(trashRoot, { recursive: true });
        const target = path.join(trashRoot, `${id}-${Date.now()}`);
        assertSafeChild(p.cfg.root, target, { allowMissing: true });
        fs.renameSync(p.dir, target);
        // Files remain under the chosen root; users can recover them from _trash.
        return { ok: true, trashedTo: target };
    } catch (err) { return toFailure(err); }
}

/** Install the legacy-host / non-http(s) resource guard once per profile session. */
function installSessionGuards(ses, profileId) {
    if (!ses || !ses.webRequest || typeof ses.webRequest.onBeforeRequest !== 'function') return;
    if (guardedSessions.has(ses)) return;
    guardedSessions.add(ses);
    try {
        ses.webRequest.onBeforeRequest({ urls: ['<all_urls>'] }, (details, callback) => {
            const url = String((details && details.url) || '');
            // The local new-tab page (and its css/js assets) lives in the
            // profile session; exempt it or '+' would fail with a blocked
            // request. Every other file:// or non-http URL stays blocked.
            if (url === 'about:blank' || isAllowedLocalUrl(url)) {
                callback({ cancel: false });
                return;
            }
            const blocked = !HTTP_RE.test(url) || isLegacySiteUrl(url);
            if (blocked) emit('error', profileId, 'Navigation blocked by the local-only policy.');
            callback({ cancel: blocked });
        });
    } catch (err) { /* webRequest is best-effort; the window guards still apply */ }
}

/** Shared webPreferences for the profile BrowserView (and every extra tab). */
function viewWebPreferences(ses, fp) {
    return {
        session: ses,
        nodeIntegration: false,
        contextIsolation: false,
        sandbox: false,
        webSecurity: true,
        preload: path.join(__dirname, 'antidetectPreload.js'),
        additionalArguments: [
            `--antidetect-profile=${Buffer.from(JSON.stringify(fp), 'utf8').toString('base64')}`
        ]
    };
}

/** Persist the visible row state without trusting an in-memory value alone. */
function markProfileStatus(profileId, status) {
    try {
        const p = profilePaths(profileId);
        const current = readJsonStrict(p.profileFile, 'Profile', { root: p.cfg.root });
        if (current.id !== profileId) return;
        current.status = status;
        current.running = status === 'open';
        if (status === 'open') current.lastUsedAt = new Date().toISOString();
        writeJsonAtomic(p.profileFile, current, p.cfg.root);
    } catch (err) { /* status persistence is best-effort */ }
}

/** One cleanup path for explicit Close and for Chrome exiting on its own. */
async function handleChromeExit(profileId, record) {
    if (!record || record.closedHandled) return;
    record.closedHandled = true;
    record.exited = true;
    if (openWindows.get(profileId) === record) openWindows.delete(profileId);
    try { if (record.forwarder) record.forwarder.close(); } catch (err) {}
    try { if (record.cdp) record.cdp.close(); } catch (err) {}
    loadedExtensions.delete(profileId);
    markProfileStatus(profileId, 'closed');
    emit('closed', profileId);
}

/** Focus/close helpers shared by the openProfile action and the chrome UI bridge. */
async function focusOpenProfile(id) {
    const record = openWindows.get(id);
    if (!record || record.exited) return fail('E_NOT_OPEN', 'Profile is not open.');
    const focused = await chromeLauncher.focusProfile(record);
    if (!focused) return fail('E_NOT_OPEN', 'The Chrome window is no longer available.');
    return { ok: true, pid: record.pid, focused: true };
}

async function closeOpenProfile(id) {
    const record = openWindows.get(id);
    if (!record || record.exited) {
        openWindows.delete(id);
        markProfileStatus(id, 'closed');
        return { ok: true, closed: false };
    }
    await chromeLauncher.closeProfile(record);
    await handleChromeExit(id, record);
    return { ok: true, closed: true };
}

/** Commands from a chrome shell, scoped to a windowId held in main.js's registry. */
/**
 * Legacy shell bridge. Real Chrome owns tabs, the address bar and the native
 * extensions page now, so only the profile-level actions remain meaningful.
 * The frozen antidetect channels are untouched; this non-antidetect channel is
 * kept so older callers get a safe, explicit answer instead of a stuck window.
 */
function dispatchChromeCommand(windowId, action, payload) {
    let record = null;
    for (const candidate of openWindows.values()) {
        if (Number(candidate.windowId) === Number(windowId)) { record = candidate; break; }
    }
    if (!record || record.exited) return fail('E_NOT_OPEN', 'Chrome profile is not open.');
    const req = (payload && typeof payload === 'object' && !Array.isArray(payload)) ? payload : {};
    switch (String(action || '')) {
        case 'focus-profile': return focusOpenProfile(record.profileId);
        case 'close-profile': return closeOpenProfile(record.profileId);
        case 'manage-extensions': {
            const spec = {
                windowId: Number(windowId),
                profileId: record.profileId,
                profileName: String(record.profileName || record.profileId),
                extensionRoot: path.join(profilePaths(record.profileId).dir, 'extensions')
            };
            extensionManagerSpecs.set(Number(windowId), spec);
            return openExtensions({ id: record.profileId });
        }
        case 'navigate': {
            const target = String(req.url || '').trim();
            if (!HTTP_RE.test(target) || isLegacySiteUrl(target)) {
                return fail('E_INVALID_INPUT', 'Only http and https addresses can be opened.');
            }
            return chromeLauncher.navigate(record, target);
        }
        default:
            return fail('E_INVALID_INPUT', 'Chrome owns this browser control; use the native Chrome UI.');
    }
}

/* ------------------------------------------------- extension manager backend */

/** Resolve the live Chrome CDP connection for a profile, or null when closed. */
function cdpForProfile(profileId) {
    const record = openWindows.get(profileId);
    if (!record || record.exited || !record.cdp) return null;
    return record.cdp;
}

/** Load an unpacked extension into the real Chrome profile over CDP. */
async function cdpLoadExtension(cdp, dir) {
    if (!cdp) return { id: safeDirectoryId(dir), offline: true };
    const response = await cdp.call('Extensions.loadUnpacked', { path: dir });
    if (!response || response.error) {
        throw adError('E_OPEN_FAILED', 'Chrome could not load the extension.');
    }
    return { id: String((response.result && response.result.id) || safeDirectoryId(path.basename(dir))) };
}

/** Unload an extension from the real Chrome profile over CDP. */
async function cdpUnloadExtension(cdp, id) {
    if (!cdp || !id) return;
    try { await cdp.call('Extensions.uninstall', { id: String(id) }); }
    catch (err) { /* already unloaded */ }
}

function extensionMapFor(profileId, create) {
    let map = loadedExtensions.get(profileId);
    if (!map && create) { map = new Map(); loadedExtensions.set(profileId, map); }
    return map || new Map();
}

/** List every manifest-bearing extension directory with safe, credential-free fields. */
function readExtensionList(profileId) {
    const p = profilePaths(profileId);
    fs.mkdirSync(p.extensions, { recursive: true });
    const tracked = extensionMapFor(profileId, false);
    const extensions = [];
    for (const entry of fs.readdirSync(p.extensions, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue;
        const dir = path.join(p.extensions, entry.name);
        try { assertSafeChild(p.cfg.root, dir, { allowMissing: true }); }
        catch (err) { continue; }
        const manifestPath = path.join(dir, 'manifest.json');
        if (!fs.existsSync(manifestPath)) continue;
        try {
            const mst = fs.lstatSync(manifestPath);
            if (!mst.isFile() || mst.isSymbolicLink()) continue;
        } catch (err) { continue; }
        let manifest = {};
        try {
            const parsed = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) manifest = parsed;
        } catch (err) { /* list a malformed manifest with safe defaults only */ }
        let trackedId = null;
        for (const [key, value] of tracked.entries()) {
            if (value && value.dir === dir) { trackedId = key; break; }
        }
        extensions.push({
            id: trackedId || safeDirectoryId(entry.name),
            name: String(manifest.name || entry.name).slice(0, 120),
            version: String(manifest.version || '').slice(0, 40),
            path: dir,
            loaded: !!trackedId
        });
    }
    return { ok: true, extensions, root: p.extensions };
}

/** Copy only real files/directories; symlinks are never followed or copied. */
function copyExtensionSource(src, dest) {
    if (typeof fs.cpSync === 'function') {
        fs.cpSync(src, dest, {
            recursive: true,
            dereference: false,
            filter: (source) => {
                try { return !fs.lstatSync(source).isSymbolicLink(); }
                catch (err) { return false; }
            }
        });
    } else {
        copyTree(src, dest);
    }
}

const ZIP_MAX_ENTRIES = 2000;
const ZIP_MAX_BYTES = 200 * 1024 * 1024;
// Chrome profile folders are much larger than an unpacked extension: keep the
// whole history/cookies/bookmarks/browser-data tree intact on export/import.
const PROFILE_ZIP_MAX_ENTRIES = 20000;
const PROFILE_ZIP_MAX_BYTES = 2 * 1024 * 1024 * 1024;

/** Compact, path-free token used for folder names and export filenames. */
function safeNamePart(value, fallback, max) {
    const out = String(value === undefined || value === null ? '' : value)
        .replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, max);
    return out || fallback;
}

/** Read only the safe fields of an extension manifest (never credentials). */
function readExtensionManifest(dir) {
    const manifestPath = path.join(dir, 'manifest.json');
    let st;
    try { st = fs.lstatSync(manifestPath); }
    catch (err) { throw adError('E_INVALID_INPUT', 'That folder does not contain a manifest.json.'); }
    if (!st.isFile() || st.isSymbolicLink()) {
        throw adError('E_INVALID_INPUT', 'The extension manifest is invalid.');
    }
    let manifest;
    try { manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')); }
    catch (err) { throw adError('E_INVALID_INPUT', 'The extension manifest is invalid.'); }
    if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) {
        throw adError('E_INVALID_INPUT', 'The extension manifest is invalid.');
    }
    const displayName = String(manifest.name || path.basename(dir)).slice(0, 120);
    return {
        name: displayName,
        safeName: safeNamePart(displayName, 'extension', 48),
        version: safeNamePart(manifest.version || '0', '0', 40)
    };
}

/**
 * Extract a .zip extension package into a fresh (already created) temp dir.
 * Entries are validated one by one: no zip-slip, no absolute or backslash
 * paths, no symlink entries and hard caps on entry count/uncompressed size.
 */
function extractExtensionZip(zipFile, tempDir) {
    let yauzl;
    try { yauzl = require('yauzl'); }
    catch (err) { throw adError('E_INTERNAL', 'ZIP support is unavailable in this build.'); }
    return new Promise((resolve, reject) => {
        yauzl.open(zipFile, { lazyEntries: true, autoClose: true }, (openErr, archive) => {
            if (openErr) return reject(adError('E_INVALID_INPUT', 'The extension ZIP could not be opened.'));
            let entries = 0;
            let totalBytes = 0;
            let finished = false;
            const finish = (err) => {
                if (finished) return;
                finished = true;
                try { archive.close(); } catch (_) {}
                if (err) reject(err); else resolve();
            };
            archive.on('error', (err) => {
                const detail = String((err && err.message) || '');
                if (/invalid relative path|absolute path|backslash/i.test(detail)) {
                    return finish(adError('E_PATH_ESCAPE', 'The extension ZIP contains an unsafe path.'));
                }
                finish(adError('E_INVALID_INPUT', 'The extension ZIP is corrupt.'));
            });
            archive.on('end', () => finish());
            archive.on('entry', (entry) => {
                if (finished) return;
                entries++;
                if (entries > ZIP_MAX_ENTRIES) {
                    return finish(adError('E_INVALID_INPUT', 'The extension ZIP has too many files.'));
                }
                const name = String(entry.fileName || '');
                // Reject '..', absolute paths, drive letters, backslash
                // traversal and NUL bytes before a single byte is written.
                if (!name || name.indexOf('\0') >= 0 || name.indexOf('\\') >= 0 ||
                    path.isAbsolute(name) || /^[A-Za-z]:/.test(name) ||
                    name.split('/').some((part) => part === '..')) {
                    return finish(adError('E_PATH_ESCAPE', 'The extension ZIP contains an unsafe path.'));
                }
                const mode = (Number(entry.externalFileAttributes) >>> 16) & 0xffff;
                if ((mode & 0xf000) === 0xa000) { // S_IFLNK
                    return finish(adError('E_PATH_ESCAPE', 'The extension ZIP contains a shortcut.'));
                }
                totalBytes += Number(entry.uncompressedSize) || 0;
                if (totalBytes > ZIP_MAX_BYTES) {
                    return finish(adError('E_INVALID_INPUT', 'The extension ZIP is too large.'));
                }
                const parts = name.split('/').filter((part) => part && part !== '.');
                if (!parts.length) { archive.readEntry(); return; }
                const target = path.resolve(tempDir, ...parts);
                if (!isWithin(tempDir, target) || target === path.resolve(tempDir)) {
                    return finish(adError('E_PATH_ESCAPE', 'The extension ZIP contains an unsafe path.'));
                }
                if (entry.fileName.endsWith('/')) {
                    try { fs.mkdirSync(target, { recursive: true }); archive.readEntry(); }
                    catch (err) { finish(adError('E_OPEN_FAILED', 'The extension ZIP could not be extracted.')); }
                    return;
                }
                archive.openReadStream(entry, (streamErr, stream) => {
                    if (finished) return;
                    if (streamErr) return finish(adError('E_INVALID_INPUT', 'The extension ZIP is corrupt.'));
                    try {
                        assertSafeChild(path.resolve(tempDir, '..'), target, { allowMissing: true });
                        fs.mkdirSync(path.dirname(target), { recursive: true });
                    } catch (err) {
                        stream.resume();
                        return finish(adError('E_PATH_ESCAPE', 'The extension ZIP contains an unsafe path.'));
                    }
                    const output = fs.createWriteStream(target, { flags: 'wx' });
                    let written = 0;
                    stream.on('error', () => finish(adError('E_INVALID_INPUT', 'The extension ZIP is corrupt.')));
                    output.on('error', () => finish(adError('E_OPEN_FAILED', 'The extension ZIP could not be extracted.')));
                    output.on('close', () => { if (!finished) archive.readEntry(); });
                    stream.on('data', (chunk) => {
                        written += chunk.length;
                        if (written > ZIP_MAX_BYTES) {
                            stream.unpipe(output);
                            stream.resume();
                            output.destroy();
                            try { fs.unlinkSync(target); } catch (_) {}
                            finish(adError('E_INVALID_INPUT', 'The extension ZIP is too large.'));
                        }
                    });
                    stream.pipe(output);
                });
            });
            archive.readEntry();
        });
    });
}

/** Extract a full profile ZIP into a fresh temp directory under the storage root. */
function extractProfileZip(zipFile, tempDir, root) {
    let yauzl;
    try { yauzl = require('yauzl'); }
    catch (err) { throw adError('E_INTERNAL', 'ZIP support is unavailable in this build.'); }
    return new Promise((resolve, reject) => {
        yauzl.open(zipFile, { lazyEntries: true, autoClose: true }, (openErr, archive) => {
            if (openErr) return reject(adError('E_INVALID_INPUT', 'The profile ZIP could not be opened.'));
            let entries = 0;
            let totalBytes = 0;
            let finished = false;
            const finish = (err) => {
                if (finished) return;
                finished = true;
                try { archive.close(); } catch (_) {}
                if (err) reject(err); else resolve();
            };
            archive.on('error', (err) => {
                const detail = String((err && err.message) || '');
                if (/invalid relative path|absolute path|backslash/i.test(detail)) {
                    return finish(adError('E_PATH_ESCAPE', 'The profile ZIP contains an unsafe path.'));
                }
                finish(adError('E_INVALID_INPUT', 'The profile ZIP is corrupt.'));
            });
            archive.on('end', () => finish());
            archive.on('entry', (entry) => {
                if (finished) return;
                entries++;
                if (entries > PROFILE_ZIP_MAX_ENTRIES) {
                    return finish(adError('E_INVALID_INPUT', 'The profile ZIP has too many files.'));
                }
                const name = String(entry.fileName || '');
                if (!name || name.indexOf('\0') >= 0 || name.indexOf('\\') >= 0 ||
                    path.isAbsolute(name) || /^[A-Za-z]:/.test(name) ||
                    name.split('/').some((part) => part === '..')) {
                    return finish(adError('E_PATH_ESCAPE', 'The profile ZIP contains an unsafe path.'));
                }
                const mode = (Number(entry.externalFileAttributes) >>> 16) & 0xffff;
                if ((mode & 0xf000) === 0xa000) {
                    return finish(adError('E_PATH_ESCAPE', 'The profile ZIP contains a shortcut.'));
                }
                totalBytes += Number(entry.uncompressedSize) || 0;
                if (totalBytes > PROFILE_ZIP_MAX_BYTES) {
                    return finish(adError('E_INVALID_INPUT', 'The profile ZIP is too large.'));
                }
                const parts = name.split('/').filter((part) => part && part !== '.');
                if (!parts.length) { archive.readEntry(); return; }
                const target = path.resolve(tempDir, ...parts);
                if (!isWithin(tempDir, target) || target === path.resolve(tempDir)) {
                    return finish(adError('E_PATH_ESCAPE', 'The profile ZIP contains an unsafe path.'));
                }
                if (entry.fileName.endsWith('/')) {
                    try { fs.mkdirSync(target, { recursive: true }); archive.readEntry(); }
                    catch (err) { finish(adError('E_OPEN_FAILED', 'The profile ZIP could not be extracted.')); }
                    return;
                }
                archive.openReadStream(entry, (streamErr, stream) => {
                    if (finished) return;
                    if (streamErr) return finish(adError('E_INVALID_INPUT', 'The profile ZIP is corrupt.'));
                    try {
                        assertSafeChild(root, target, { allowMissing: true });
                        fs.mkdirSync(path.dirname(target), { recursive: true });
                    } catch (err) {
                        stream.resume();
                        return finish(adError('E_PATH_ESCAPE', 'The profile ZIP contains an unsafe path.'));
                    }
                    const output = fs.createWriteStream(target, { flags: 'wx' });
                    let written = 0;
                    stream.on('error', () => finish(adError('E_INVALID_INPUT', 'The profile ZIP is corrupt.')));
                    output.on('error', () => finish(adError('E_OPEN_FAILED', 'The profile ZIP could not be extracted.')));
                    output.on('close', () => { if (!finished) archive.readEntry(); });
                    stream.on('data', (chunk) => {
                        written += chunk.length;
                        if (written > PROFILE_ZIP_MAX_BYTES) {
                            stream.unpipe(output);
                            stream.resume();
                            output.destroy();
                            try { fs.unlinkSync(target); } catch (_) {}
                            finish(adError('E_INVALID_INPUT', 'The profile ZIP is too large.'));
                        }
                    });
                    stream.pipe(output);
                });
            });
            archive.readEntry();
        });
    });
}

/** Write a real-files-only .zip archive of a complete Chrome profile directory. */
async function writeProfileZip(sourceDir, outFile, root) {
    let archiver;
    try { archiver = require('archiver'); }
    catch (err) { throw adError('E_INTERNAL', 'ZIP support is unavailable in this build.'); }
    const archive = archiver('zip', { zlib: { level: 6 } });
    let entries = 0;
    let totalBytes = 0;
    const addFiles = (dir, prefix) => {
        for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
            if (item.isSymbolicLink()) continue;
            const full = path.join(dir, item.name);
            assertSafeChild(root, full);
            const rel = prefix ? prefix + '/' + item.name : item.name;
            if (item.isDirectory()) addFiles(full, rel);
            else if (item.isFile()) {
                entries++;
                if (entries > PROFILE_ZIP_MAX_ENTRIES) {
                    throw adError('E_INVALID_INPUT', 'The profile has too many files to export.');
                }
                totalBytes += fs.statSync(full).size;
                if (totalBytes > PROFILE_ZIP_MAX_BYTES) {
                    throw adError('E_INVALID_INPUT', 'The profile is too large to export.');
                }
                archive.file(full, { name: rel });
            }
        }
    };
    addFiles(sourceDir, '');
    if (!entries) throw adError('E_INVALID_INPUT', 'The profile has no files to export.');
    return new Promise((resolve, reject) => {
        const output = fs.createWriteStream(outFile, { flags: 'wx' });
        let settled = false;
        const done = (err) => {
            if (settled) return;
            settled = true;
            if (err) {
                try { fs.unlinkSync(outFile); } catch (_) {}
                reject(err);
            } else resolve();
        };
        output.on('close', () => done());
        output.on('error', () => done(adError('E_OPEN_FAILED', 'The profile ZIP could not be written.')));
        archive.on('error', () => done(adError('E_OPEN_FAILED', 'The profile ZIP could not be written.')));
        archive.on('warning', () => done(adError('E_OPEN_FAILED', 'The profile ZIP could not be written.')));
        archive.pipe(output);
        archive.finalize();
    });
}

/** Write a real-files-only .zip archive of an installed extension directory. */
async function writeExtensionZip(sourceDir, outFile, root) {
    let archiver;
    try { archiver = require('archiver'); }
    catch (err) { throw adError('E_INTERNAL', 'ZIP support is unavailable in this build.'); }
    const archive = archiver('zip', { zlib: { level: 6 } });
    let entries = 0;
    let totalBytes = 0;
    const addFiles = (dir, prefix) => {
        for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
            if (item.isSymbolicLink()) continue;
            const full = path.join(dir, item.name);
            assertSafeChild(root, full);
            const rel = prefix ? prefix + '/' + item.name : item.name;
            if (item.isDirectory()) addFiles(full, rel);
            else if (item.isFile()) {
                entries++;
                if (entries > ZIP_MAX_ENTRIES) {
                    throw adError('E_INVALID_INPUT', 'The extension has too many files to export.');
                }
                totalBytes += fs.statSync(full).size;
                if (totalBytes > ZIP_MAX_BYTES) {
                    throw adError('E_INVALID_INPUT', 'The extension is too large to export.');
                }
                archive.file(full, { name: rel });
            }
        }
    };
    addFiles(sourceDir, '');
    if (!entries) throw adError('E_INVALID_INPUT', 'The extension has no files to export.');
    return new Promise((resolve, reject) => {
        const output = fs.createWriteStream(outFile, { flags: 'wx' });
        let settled = false;
        const done = (err) => {
            if (settled) return;
            settled = true;
            if (err) {
                try { fs.unlinkSync(outFile); } catch (_) {}
                reject(err);
            } else resolve();
        };
        output.on('close', () => done());
        output.on('error', () => done(adError('E_OPEN_FAILED', 'The extension ZIP could not be written.')));
        archive.on('error', () => done(adError('E_OPEN_FAILED', 'The extension ZIP could not be written.')));
        archive.on('warning', () => done(adError('E_OPEN_FAILED', 'The extension ZIP could not be written.')));
        archive.pipe(output);
        archive.finalize();
    });
}

/**
 * Install an unpacked extension directory by staging it inside the profile,
 * validating the load, then swapping it into place. A failed re-import keeps
 * the previously installed copy intact and restores it in the session.
 */
async function installExtensionDirectory(spec, p, src, sourceKey, cdp, manifest) {
    const dirName = 'ext_' + crypto.createHash('sha256').update(sourceKey, 'utf8')
        .digest('hex').slice(0, 10) + '_' + (manifest.safeName || 'extension');
    const dest = path.join(p.extensions, dirName);
    try { assertSafeChild(p.cfg.root, dest, { allowMissing: true }); }
    catch (err) { return fail('E_PATH_ESCAPE', 'The extension destination is outside the profile.'); }

    const tracked = extensionMapFor(spec.profileId, true);
    let oldId = null;
    for (const [key, value] of tracked.entries()) {
        if (value && sameLocalPath(value.dir, dest)) { oldId = key; break; }
    }
    const hadDest = fs.existsSync(dest);
    const restoreOld = async () => {
        if (!hadDest) return;
        try {
            const restored = await cdpLoadExtension(cdp, dest);
            if (restored.id && oldId && restored.id !== oldId) {
                tracked.delete(oldId);
                tracked.set(restored.id, { id: restored.id, dir: dest, profileId: spec.profileId });
            }
        } catch (err) { /* files are intact even if Chrome is closed */ }
    };
    if (oldId) await cdpUnloadExtension(cdp, oldId);

    const stageRoot = path.join(p.dir, '_ext_stage');
    fs.mkdirSync(stageRoot, { recursive: true });
    const staging = fs.mkdtempSync(path.join(stageRoot, 'install-'));
    const stageExt = path.join(staging, 'extension');
    let backup = null;

    try {
        // 1. Copy into staging; a partial copy is never left behind.
        try { copyExtensionSource(src, stageExt); }
        catch (err) { return fail('E_OPEN_FAILED', 'The extension folder could not be copied.'); }

        // 2. Chrome validates the staged package before any installed copy moves.
        let stagedExt;
        try { stagedExt = await cdpLoadExtension(cdp, stageExt); }
        catch (err) {
            await restoreOld();
            return fail('E_OPEN_FAILED', 'Chrome could not load the extension.');
        }
        const stagedId = stagedExt.id;
        await cdpUnloadExtension(cdp, stagedId);

        // 3. Swap only after staged validation succeeded.
        if (hadDest) {
            backup = path.join(stageRoot, 'backup-' + crypto.randomBytes(6).toString('hex'));
            try { fs.renameSync(dest, backup); }
            catch (err) {
                await restoreOld();
                return fail('E_OPEN_FAILED', 'The previous extension could not be replaced.');
            }
        }
        try { fs.renameSync(stageExt, dest); }
        catch (err) {
            if (backup) { try { fs.renameSync(backup, dest); } catch (ignore) {} }
            await restoreOld();
            return fail('E_OPEN_FAILED', 'The extension could not be installed.');
        }

        // 4. Load from the final destination in the real Chrome profile.
        let finalExt;
        try { finalExt = await cdpLoadExtension(cdp, dest); }
        catch (err) {
            try { fs.rmSync(dest, { force: true, recursive: true }); } catch (ignore) {}
            if (backup) {
                try { fs.renameSync(backup, dest); backup = null; } catch (ignore) {}
                await restoreOld();
            }
            return fail('E_OPEN_FAILED', 'Chrome could not load the extension.');
        }

        const id = finalExt.id || stagedId;
        if (oldId && oldId !== id) tracked.delete(oldId);
        tracked.set(id, { id, dir: dest, profileId: spec.profileId });
        const list = readExtensionList(spec.profileId);
        return { ...list, id, name: manifest.name, version: manifest.version };
    } finally {
        try { fs.rmSync(staging, { force: true, recursive: true }); } catch (err) {}
        if (backup) { try { fs.rmSync(backup, { force: true, recursive: true }); } catch (err) {} }
    }
}

/**
 * Internal extension-manager dispatcher. Installed on the chromeHooks object
 * by init(); never exported. All paths are validated before any filesystem
 * operation and only manifest name/version are read (never credentials).
 */
async function dispatchExtensionCommand(windowId, action, payload) {
    const spec = extensionManagerSpecs.get(Number(windowId));
    if (!spec || !spec.profileId) return fail('E_NOT_OPEN', 'Extension manager is not open.');
    const req = (payload && typeof payload === 'object' && !Array.isArray(payload)) ? payload : {};
    try {
        if (action === 'list') return readExtensionList(spec.profileId);
        const p = profilePaths(spec.profileId);
        const cdp = cdpForProfile(spec.profileId);
        fs.mkdirSync(p.extensions, { recursive: true });

        if (action === 'add') {
            const source = String(req.path || '').trim();
            if (!source) return fail('E_INVALID_INPUT', 'Choose an extension folder.');
            if (source.split(/[\\/]/).indexOf('..') >= 0) {
                return fail('E_PATH_ESCAPE', 'Select a real extension folder.');
            }
            const src = path.resolve(source);
            let st;
            try { st = fs.lstatSync(src); }
            catch (err) { return fail('E_NOT_FOUND', 'The folder could not be found.'); }
            if (!st.isDirectory() || st.isSymbolicLink()) {
                return fail('E_PATH_ESCAPE', 'Select a real extension folder, not a shortcut.');
            }
            if (appBundleRoots().some((root) => isWithin(root, src))) {
                return fail('E_PATH_ESCAPE', 'Extensions cannot be copied from the application folder.');
            }
            if (isWithin(p.extensions, src)) {
                return fail('E_INVALID_INPUT', 'This extension is already installed in this profile.');
            }
            let manifest;
            try { manifest = readExtensionManifest(src); }
            catch (err) { return toFailure(err); }
            return await installExtensionDirectory(spec, p, src, src, cdp, manifest);
        }

        if (action === 'import-zip') {
            const source = String(req.path || '').trim();
            if (!source) return fail('E_INVALID_INPUT', 'Choose a .zip extension package.');
            if (source.split(/[\\/]/).indexOf('..') >= 0) {
                return fail('E_PATH_ESCAPE', 'Select a real .zip extension package.');
            }
            const zipPath = path.resolve(source);
            let st;
            try { st = fs.lstatSync(zipPath); }
            catch (err) { return fail('E_NOT_FOUND', 'The ZIP package could not be found.'); }
            if (!st.isFile() || st.isSymbolicLink()) {
                return fail('E_PATH_ESCAPE', 'Select a real ZIP file, not a shortcut.');
            }
            if (!/\.zip$/i.test(zipPath)) {
                return fail('E_INVALID_INPUT', 'Select a .zip extension package.');
            }
            if (appBundleRoots().some((root) => isWithin(root, zipPath))) {
                return fail('E_PATH_ESCAPE', 'Extensions cannot be imported from the application folder.');
            }
            if (st.size > ZIP_MAX_BYTES) {
                return fail('E_INVALID_INPUT', 'The extension ZIP is too large.');
            }
            const tempRoot = path.join(p.cfg.root, '_trash');
            fs.mkdirSync(tempRoot, { recursive: true });
            let tempDir = null;
            try {
                tempDir = fs.mkdtempSync(path.join(tempRoot, 'zipimport-'));
                try { assertSafeChild(p.cfg.root, tempDir); }
                catch (err) { return fail('E_PATH_ESCAPE', 'The ZIP extraction folder is not safe.'); }
                try { await extractExtensionZip(zipPath, tempDir); }
                catch (err) { return toFailure(err); }
                let extDir = tempDir;
                if (!fs.existsSync(path.join(tempDir, 'manifest.json'))) {
                    const dirs = fs.readdirSync(tempDir, { withFileTypes: true })
                        .filter((entry) => entry.isDirectory() && !entry.isSymbolicLink())
                        .map((entry) => path.join(tempDir, entry.name))
                        .filter((dir) => fs.existsSync(path.join(dir, 'manifest.json')));
                    if (dirs.length !== 1) {
                        return fail('E_INVALID_INPUT', 'The ZIP must contain one extension folder with a manifest.json.');
                    }
                    extDir = dirs[0];
                }
                try { assertSafeChild(p.cfg.root, extDir); }
                catch (err) { return fail('E_PATH_ESCAPE', 'The extension ZIP contains an unsafe path.'); }
                let manifest;
                try { manifest = readExtensionManifest(extDir); }
                catch (err) { return toFailure(err); }
                return await installExtensionDirectory(spec, p, extDir, zipPath, cdp, manifest);
            } finally {
                if (tempDir) {
                    try { fs.rmSync(tempDir, { force: true, recursive: true }); } catch (_) {}
                }
            }
        }

        if (action === 'export') {
            const id = String(req.id || '').trim();
            if (!id) return fail('E_INVALID_INPUT', 'Choose an extension to export.');
            const tracked = extensionMapFor(spec.profileId, false);
            let sourceDir = tracked.has(id) ? tracked.get(id).dir : null;
            if (!sourceDir) {
                for (const entry of fs.readdirSync(p.extensions, { withFileTypes: true })) {
                    if (!entry.isDirectory() || entry.isSymbolicLink()) continue;
                    if (safeDirectoryId(entry.name) === id || entry.name === id) {
                        sourceDir = path.join(p.extensions, entry.name);
                        break;
                    }
                }
            }
            if (!sourceDir) return fail('E_NOT_FOUND', 'Extension not found.');
            try {
                assertSafeChild(p.cfg.root, sourceDir);
                if (!isWithin(p.extensions, sourceDir)) {
                    throw adError('E_PATH_ESCAPE', 'Only installed extensions can be exported.');
                }
            } catch (err) { return toFailure(err); }
            if (!fs.existsSync(path.join(sourceDir, 'manifest.json'))) {
                return fail('E_INVALID_INPUT', 'That extension has no manifest.json.');
            }
            let manifest;
            try { manifest = readExtensionManifest(sourceDir); }
            catch (err) { return toFailure(err); }
            const destRaw = String(req.path || '').trim();
            if (!destRaw) return fail('E_INVALID_INPUT', 'Choose a destination folder.');
            const destDir = path.resolve(destRaw);
            let ds;
            try { ds = fs.lstatSync(destDir); }
            catch (err) { return fail('E_NOT_FOUND', 'The destination folder could not be found.'); }
            if (!ds.isDirectory() || ds.isSymbolicLink()) {
                return fail('E_PATH_ESCAPE', 'Choose a real destination folder, not a shortcut.');
            }
            try {
                if (fs.realpathSync(destDir).toLowerCase() !== destDir.toLowerCase()) throw new Error('symlink');
            } catch (err) {
                return fail('E_PATH_ESCAPE', 'The destination folder is not safe.');
            }
            const base = (manifest.safeName || 'extension') + '-' + manifest.version;
            let outFile = path.join(destDir, base + '.zip');
            if (!isWithin(destDir, outFile)) {
                return fail('E_PATH_ESCAPE', 'The export destination is not safe.');
            }
            let counter = 2;
            while (fs.existsSync(outFile)) {
                outFile = path.join(destDir, base + '-' + counter + '.zip');
                counter++;
                if (counter > 10000) return fail('E_OPEN_FAILED', 'The extension ZIP could not be written.');
            }
            try { await writeExtensionZip(sourceDir, outFile, p.cfg.root); }
            catch (err) { return toFailure(err); }
            try { assertSafeChild(destDir, outFile); }
            catch (err) {
                try { fs.rmSync(outFile, { force: true }); } catch (_) {}
                return fail('E_PATH_ESCAPE', 'The export destination is not safe.');
            }
            const list = readExtensionList(spec.profileId);
            return { ...list, id, exportedPath: outFile, name: manifest.name, version: manifest.version };
        }

        if (action === 'remove') {
            const id = String(req.id || '').trim();
            const byPath = String(req.path || '').trim();
            const tracked = extensionMapFor(spec.profileId, false);
            let dir = null;
            let removeId = null;
            if (id && tracked.has(id)) { dir = tracked.get(id).dir; removeId = id; }
            if (!dir && id) {
                for (const entry of fs.readdirSync(p.extensions, { withFileTypes: true })) {
                    if (!entry.isDirectory()) continue;
                    if (safeDirectoryId(entry.name) === id) { dir = path.join(p.extensions, entry.name); break; }
                }
            }
            if (!dir && byPath) {
                const candidate = path.resolve(byPath);
                if (!isWithin(p.extensions, candidate)) {
                    return fail('E_PATH_ESCAPE', 'Only extensions inside this profile can be removed.');
                }
                dir = candidate;
            }
            if (!dir) return fail('E_NOT_FOUND', 'Extension not found.');
            try { assertSafeChild(p.cfg.root, dir); }
            catch (err) { return fail('E_PATH_ESCAPE', 'The extension path is not safe.'); }
            if (!isWithin(p.extensions, dir)) {
                return fail('E_PATH_ESCAPE', 'Only extensions inside this profile can be removed.');
            }
            if (!removeId) {
                for (const [key, value] of tracked.entries()) {
                    if (value && value.dir === dir) { removeId = key; break; }
                }
            }
            if (removeId) {
                await cdpUnloadExtension(cdp, removeId);
                tracked.delete(removeId);
            }
            fs.rmSync(dir, { force: true, recursive: true });
            return readExtensionList(spec.profileId);
        }

        return fail('E_INVALID_INPUT', 'Unknown extension action.');
    } catch (err) { return toFailure(err); }
}

/** Normalize the URL a Run action opens. Explicit harness URLs stay authoritative. */
function normalizeOpenUrls(req) {
    const raw = Array.isArray(req.urls) && req.urls.length
        ? req.urls
        : (typeof req.url === 'string' && req.url.trim() ? [req.url.trim()] : null);
    if (!raw) return DEFAULT_PROFILE_URLS.slice();
    const urls = [];
    for (const item of raw) {
        const value = typeof item === 'string' ? item.trim() : '';
        if (!value) continue;
        if (HTTP_RE.test(value)) {
            if (isLegacySiteUrl(value)) throw adError('E_INVALID_INPUT', 'That website is blocked in local-only mode.');
        } else if (value !== 'about:blank') {
            throw adError('E_INVALID_INPUT', 'Only http and https addresses can be opened.');
        }
        if (urls.indexOf(value) < 0) urls.push(value);
    }
    return urls.length ? urls : DEFAULT_PROFILE_URLS.slice();
}

async function openProfile(input) {
    let reservedId = null;
    try {
        const req = (input && typeof input === 'object' && !Array.isArray(input)) ? input : {};
        const action = typeof req.action === 'string' ? req.action.trim().toLowerCase() : '';
        if (action === 'focus') return focusOpenProfile(req.id);
        if (action === 'close') return closeOpenProfile(req.id);
        const urls = normalizeOpenUrls(req);
        const p = profilePaths(req.id);
        // Reserve synchronously: the awaits below must not admit a second opener.
        if (openWindows.has(req.id) || openingWindows.has(req.id)) {
            throw adError('E_INVALID_INPUT', 'This profile is already open.');
        }
        openingWindows.add(req.id);
        reservedId = req.id;

        const profile = readJsonStrict(p.profileFile, 'Profile', { root: p.cfg.root });
        const fp = readJsonStrict(p.fingerprintFile, 'Fingerprint', { root: p.cfg.root });
        migrateFingerprintGpu(fp, p.fingerprintFile, p.cfg.root);
        const proxy = readJsonStrict(p.proxyFile, 'Proxy', { root: p.cfg.root, missingOk: true }) || { enabled: false };
        fs.mkdirSync(p.browserData, { recursive: true });
        fs.mkdirSync(p.extensions, { recursive: true });

        // Persist the pending state before the first await so the row can show
        // "Opening" during a slow Chrome launch; every failure path resets it.
        markProfileStatus(req.id, 'opening');
        emit('opening', req.id);
        let credentials = { username: '', password: '' };
        try {
            if (proxy.usernameEncrypted || proxy.passwordEncrypted) {
                // Fail closed: an undecryptable credential must never become an
                // unauthenticated proxy connection.
                credentials = decryptProxyCredentials(proxy);
            }
        } catch (err) {
            emit('error', req.id, 'The proxy credentials could not be read.');
            throw adError('E_OPEN_FAILED', 'The proxy credentials could not be read.');
        }

        let record;
        try {
            record = await chromeLauncher.launchProfile({
                userDataDir: p.browserData,
                url: urls[0],
                urls,
                proxy,
                credentials
            });
        } catch (err) {
            emit('error', req.id, 'Google Chrome could not be opened.');
            throw adError('E_OPEN_FAILED', 'Google Chrome could not be opened for this profile.');
        }
        record.profileId = req.id;
        record.windowId = Number(record.pid) || 0;
        record.profileName = String(profile.name || req.id);
        record.fingerprint = fp;
        openWindows.set(req.id, record);
        record.child.once('exit', () => { handleChromeExit(req.id, record); });

        // Chrome groups every window under one taskbar button unless each
        // window carries its own AppUserModelID. Retry briefly because the
        // main window handle can appear a moment after CDP is ready.
        const safeId = String(req.id).replace(/[^A-Za-z0-9_-]/g, '');
        const appId = 'VidPulse.ChromeProfile.' + safeId;
        for (let attempt = 0; attempt < 12; attempt++) {
            const assigned = await chromeLauncher.setWindowAppUserModelId(record, appId);
            if (assigned) break;
            await new Promise((resolve) => setTimeout(resolve, 250));
        }

        let extensionsLoaded = 0;
        const tracked = extensionMapFor(req.id, true);
        try {
            for (const entry of fs.readdirSync(p.extensions, { withFileTypes: true })) {
                if (!entry.isDirectory()) continue;
                const extPath = path.join(p.extensions, entry.name);
                try { assertSafeChild(p.cfg.root, extPath, { allowMissing: true }); }
                catch (err) { continue; }
                if (!fs.existsSync(path.join(extPath, 'manifest.json'))) continue;
                try {
                    const loaded = await record.cdp.call('Extensions.loadUnpacked', { path: extPath });
                    const id = (loaded.result && loaded.result.id)
                        ? String(loaded.result.id) : safeDirectoryId(entry.name);
                    tracked.set(id, { id, dir: extPath, profileId: req.id });
                    extensionsLoaded++;
                } catch (err) { /* one bad extension must not block the profile */ }
            }
        } catch (err) { /* extension discovery is best-effort */ }

        // Chrome can exit during the AUMID/extension setup. Its exit handler
        // already removed the record and persisted 'closed'; never overwrite
        // that with a success result for a window that no longer exists.
        if (record.exited || openWindows.get(req.id) !== record) {
            throw adError('E_OPEN_FAILED', 'Chrome closed before the profile was ready.');
        }
        markProfileStatus(req.id, 'open');
        emit('opened', req.id);
        return { ok: true, windowId: record.windowId, pid: record.pid, urls, extensionCount: extensionsLoaded, action: 'opened', chrome: true };
    } catch (err) {
        if (reservedId) markProfileStatus(reservedId, 'closed');
        return toFailure(err);
    }
    finally {
        if (reservedId) openingWindows.delete(reservedId);
    }
}

async function openExtensions(input) {
    try {
        const id = input && input.id;
        const p = profilePaths(id);
        readJsonStrict(p.profileFile, 'Profile', { root: p.cfg.root });
        fs.mkdirSync(p.extensions, { recursive: true });
        let record = openWindows.get(id);
        if (!record || record.exited) {
            const opened = await openProfile({ id });
            if (!opened || opened.ok === false) return opened || fail('E_OPEN_FAILED', 'Chrome could not be opened.');
            record = openWindows.get(id);
        }
        if (!record || !record.cdp) throw adError('E_OPEN_FAILED', 'Chrome is not reachable.');
        const opened = await chromeLauncher.openExtensionPage(record);
        if (!opened || opened.ok === false) {
            throw adError('E_OPEN_FAILED', 'The Chrome Extensions page could not be opened.');
        }
        return { ok: true, native: true, path: p.extensions };
    } catch (err) { return toFailure(err); }
}

async function exportCookies(input) {
    try {
        const req = (input && typeof input === 'object' && !Array.isArray(input)) ? input : {};
        const format = String(req.format || 'json').toLowerCase();
        if (format !== 'json' && format !== 'netscape') {
            throw adError('E_INVALID_INPUT', 'Cookie format must be json or netscape.');
        }
        const p = profilePaths(req.id);
        readJsonStrict(p.profileFile, 'Profile', { root: p.cfg.root });
        const record = openWindows.get(req.id);
        if (!record || !record.cdp || record.exited) {
            throw adError('E_NOT_OPEN', 'Open the Chrome profile before exporting cookies.');
        }
        const response = await record.cdp.call('Storage.getCookies');
        if (!response || response.error) throw adError('E_OPEN_FAILED', 'Chrome cookies could not be read.');
        const list = ((response.result && response.result.cookies) || []).map(normalizeCookie);
        const stamp = new Date().toISOString().replace(/[:.]/g, '-');
        const content = format === 'netscape'
            ? toNetscape(list)
            : JSON.stringify({
                format: 'vidpulse-cookies',
                version: 2,
                source: 'google-chrome',
                exportedAt: new Date().toISOString(),
                profileId: req.id,
                cookies: list
            }, null, 2) + '\n';
        return {
            ok: true,
            content,
            count: list.length,
            filename: `cookies-${req.id}-${stamp}.${format === 'netscape' ? 'txt' : 'json'}`
        };
    } catch (err) { return toFailure(err); }
}

async function importCookies(input) {
    try {
        const req = (input && typeof input === 'object' && !Array.isArray(input)) ? input : {};
        const p = profilePaths(req.id);
        readJsonStrict(p.profileFile, 'Profile', { root: p.cfg.root });
        const record = openWindows.get(req.id);
        if (!record || !record.cdp || record.exited) {
            throw adError('E_NOT_OPEN', 'Open the Chrome profile before importing cookies.');
        }
        const e = electronModule();
        if (!e || !e.dialog) throw adError('E_INTERNAL', 'Native file picker is unavailable.');
        const picked = await e.dialog.showOpenDialog({
            title: 'Import cookies into Chrome profile',
            properties: ['openFile'],
            filters: [
                { name: 'Cookie files', extensions: ['txt', 'json', 'cookies'] },
                { name: 'All files', extensions: ['*'] }
            ]
        });
        if (picked.canceled || !picked.filePaths || !picked.filePaths.length) {
            return { ok: true, canceled: true, cancelled: true };
        }
        let raw;
        try { raw = fs.readFileSync(picked.filePaths[0], 'utf8'); }
        catch (err) { throw adError('E_PARSE_FAILED', 'The cookie file could not be read.'); }
        let cookies;
        try { cookies = parseCookies(raw); }
        catch (err) { throw adError('E_PARSE_FAILED', (err && err.message) ? err.message : 'The cookie file could not be parsed.'); }
        const cdpCookies = cookies.map((cookie) => {
            const item = {
                name: String(cookie.name || ''),
                value: String(cookie.value === undefined || cookie.value === null ? '' : cookie.value),
                domain: String(cookie.domain || ''),
                path: String(cookie.path || '/'),
                expires: Number(cookie.expires) || -1,
                httpOnly: !!cookie.httpOnly,
                secure: !!cookie.secure
            };
            const sameSite = String(cookie.sameSite || '').toLowerCase();
            if (sameSite === 'strict' || sameSite === 'lax' || sameSite === 'none') {
                item.sameSite = sameSite.charAt(0).toUpperCase() + sameSite.slice(1);
            }
            return item;
        }).filter((item) => item.name && item.domain);
        const response = await record.cdp.call('Storage.setCookies', { cookies: cdpCookies });
        if (!response || response.error) throw adError('E_OPEN_FAILED', 'Chrome cookies could not be imported.');
        return { ok: true, imported: cdpCookies.length, skipped: cookies.length - cdpCookies.length };
    } catch (err) { return toFailure(err); }
}

module.exports = Object.freeze({
    init,
    state,
    pickStorage,
    revealStorage,
    createProfile,
    removeProfile,
    openProfile,
    openExtensions,
    exportCookies,
    importCookies,
    profileDetail,
    updateProfile,
    cloneProfile,
    pickProxyFile,
    // Exposed for deterministic seed tests; not used by IPC.
    generateFingerprint
});
