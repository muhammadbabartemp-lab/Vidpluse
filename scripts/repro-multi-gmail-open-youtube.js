'use strict';
/**
 * ROUND 47 before-fix reproduction for the multi-Gmail identity bug.
 *   node scripts/repro-multi-gmail-open-youtube.js
 *
 * Uses the real youtubeChannelManager with stubbed Electron/YouTube transport.
 * It proves the global Open Gmail path loses the target Gmail and fails with
 * `no-account-email` when YouTube's account menu omits the signed-in address.
 * No real account, browser, cookie file or network request is used.
 */
const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { EventEmitter } = require('events');

const ROOT = path.resolve(__dirname, '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-multi-gmail-repro-'));
process.env.VIDPULSE_YOUTUBE_DIR = TMP;
process.env.VIDPULSE_SETTINGS_DIR = TMP;

const A = 'account-a@gmail.com';
const B = 'account-b@gmail.com';
const ID_A = 'gmail-' + crypto.createHash('sha256').update(A).digest('hex').slice(0, 20);
const ID_B = 'gmail-' + crypto.createHash('sha256').update(B).digest('hex').slice(0, 20);
const WEB_KEY = 'QA_WEB_KEY';
let pass = 0, fail = 0;
function check(name, fn) {
    try { fn(); pass++; console.log('PASS ' + name); }
    catch (e) { fail++; console.log('FAIL ' + name + ' — ' + (e && e.message || e)); }
}
function read(rel) { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); }
function xor(buf) { return Buffer.from(buf).map((byte) => byte ^ 0x5a); }

// YouTube now returns no activeAccountHeaderRenderer at all.
const accountMenu = { actions: [{ openPopupAction: { popup: { multiPageMenuRenderer: {
    contents: [{ multiPageMenuSectionRenderer: { items: [] } }]
} } } }] };
const homeHtml = `ytcfg.set({"INNERTUBE_API_KEY":"${WEB_KEY}","INNERTUBE_CLIENT_VERSION":"1.20261130.00.00","INNERTUBE_CONTEXT":{"client":{"clientName":1}},"VISITOR_DATA":"qa","SESSION_INDEX":0,"LOGGED_IN":true});`;
const requests = [];
class FakeRequest extends EventEmitter {
    constructor(target, options, cb) {
        super();
        const url = new URL(target);
        setImmediate(() => {
            const res = new EventEmitter();
            res.statusCode = 200;
            res.headers = { 'content-type': 'application/json' };
            requests.push({ host: url.hostname, path: url.pathname, headers: options.headers || {} });
            const body = url.pathname === '/' ? homeHtml
                : url.pathname.includes('account_menu') ? JSON.stringify(accountMenu)
                : '{}';
            cb(res);
            res.emit('data', Buffer.from(body, 'utf8'));
            res.emit('end');
        });
    }
    write() {} end() {} destroy() {}
}
const httpsPath = require.resolve('https');
require.cache[httpsPath] = {
    id: httpsPath, filename: httpsPath, loaded: true, children: [], paths: [],
    exports: Object.assign({}, require('https'), { request: (target, options, cb) => new FakeRequest(target, options, cb) })
};

const windows = [];
class FakeWindow extends EventEmitter {
    constructor(options) {
        super();
        this.options = options;
        this.loaded = [];
        this.webContents = {
            getURL: () => this.loaded[this.loaded.length - 1] || '',
            getTitle: () => process.env.REPRO_GMAIL_TITLE || '',
            executeJavaScript: async () => '',
            capturePage: async () => Buffer.alloc(0)
        };
        windows.push(this);
    }
    loadURL(url) { this.loaded.push(url); setImmediate(() => this.emit('closed')); return Promise.resolve(); }
    isDestroyed() { return false; }
    close() { this.emit('closed'); }
}
const cookieWrites = [];
const electronPath = require.resolve('electron', { paths: [ROOT] });
require.cache[electronPath] = {
    id: electronPath, filename: electronPath, loaded: true, children: [], paths: [],
    exports: {
        app: { getPath: (name) => (name === 'userData' ? TMP : path.join(TMP, String(n))) },
        safeStorage: {
            isEncryptionAvailable: () => true,
            encryptString: (value) => xor(Buffer.from(String(value), 'utf8')),
            decryptString: (buf) => xor(buf).toString('utf8')
        },
        BrowserWindow: FakeWindow,
        session: { fromPartition: (partition) => ({
            clearStorageData: async () => {},
            cookies: {
                get: async () => [
                    { name: 'SID', value: 'QA_SHARED_SID', domain: '.youtube.com', path: '/' },
                    { name: 'SAPISID', value: 'QA_SHARED_SAPISID', domain: '.youtube.com', path: '/' }
                ],
                set: async (cookie) => { cookieWrites.push(Object.assign({ partition }, cookie)); }
            }
        }) }
    }
};
const jobQueuePath = require.resolve(path.join(ROOT, 'src', 'engine', 'jobQueue.js'));
require.cache[jobQueuePath] = {
    id: jobQueuePath, filename: jobQueuePath, loaded: true, children: [], paths: [],
    exports: { get: () => null }
};

fs.writeFileSync(path.join(TMP, 'ytc-channels.json'), JSON.stringify({
    schemaVersion: 1,
    accounts: {
        [ID_A]: { email: A, name: 'Account A', authMode: 'network', channels: [{ id: 'UCaaaaaaaaaaaaaaaaaaaaaa', name: 'Channel A', source: 'session' }], info: null, uploads: [] },
        [ID_B]: { email: B, name: 'Account B', authMode: 'network', channels: [{ id: 'UCbbbbbbbbbbbbbbbbbbbbbb', name: 'Channel B', source: 'session' }], info: null, uploads: [] }
    }
}, null, 2));
const keyFor = (email) => 'network:' + crypto.createHash('sha256').update(email).digest('hex').slice(0, 20);
fs.writeFileSync(path.join(TMP, 'ytc-sessions.enc'), xor(Buffer.from(JSON.stringify({
    [keyFor(A)]: { cookies: [{ name: 'SID', value: 'QA_A_SID', domain: '.youtube.com', path: '/' }], connectedAt: 'qa-a' },
    [keyFor(B)]: { cookies: [{ name: 'SID', value: 'QA_B_SID', domain: '.youtube.com', path: '/' }], connectedAt: 'qa-b' }
}), 'utf8')));

const engine = require(path.join(ROOT, 'src', 'engine', 'youtubeChannelManager.js'));

(async () => {
    check('two-network-accounts-seeded', () => {
        const rows = engine.listAccounts().accounts.filter((a) => a.authMode === 'network');
        assert.strictEqual(rows.length, 2);
        assert.deepStrictEqual(rows.map((a) => a.email).sort(), [A, B].sort());
    });

    const result = await engine.openNetworkGmail();
    let reproduced = false;
    check('global-open-gmail-has-no-target-and-fails', () => {
        reproduced = result && result.ok === false &&
            result.code === 'no-account-email' &&
            result.error === 'YouTube did not disclose the signed-in Gmail address.';
        assert(reproduced, JSON.stringify(result));
    });
    check('third-account-was-not-created', () => {
        const registry = JSON.parse(fs.readFileSync(path.join(TMP, 'ytc-channels.json'), 'utf8'));
        assert.strictEqual(Object.keys(registry.accounts).length, 2);
    });
    check('no-target-payload-in-bridge-and-ipc', () => {
        const preload = read('preload.js');
        const main = read('main.js');
        assert(preload.includes("ytcNetworkOpenGmail: () => ipcRenderer.invoke('ytc-network-open-gmail')"));
        assert(main.includes("ipcMain.handle('ytc-network-open-gmail', async () =>"));
        assert(!/ytc-network-open-gmail',\s*async\s*\(event,\s*payload/.test(main));
    });
    check('ui-still-has-global-open-gmail-and-no-per-account-open-youtube', () => {
        const ui = read('src/app/assets/js/antigravity.js');
        assert(ui.includes('AntigravityUI.openGmail()'));
        assert(!/<button[^>]*>\s*<i[^>]*><\/i>\s*Open YouTube\s*<\/button>/.test(ui));
        assert(!/AntigravityUI\.openYouTube\(/.test(ui));
    });

    console.log('---');
    console.log('REPRODUCED ' + (reproduced ? 'true' : 'false'));
    console.log('OPEN_RESULT ' + JSON.stringify(result));
    console.log('CHECKS pass=' + pass + ' fail=' + fail);
    console.log('TMP ' + TMP);
    process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('REPRO_ERROR ' + (e && e.stack || e)); process.exit(1); });
