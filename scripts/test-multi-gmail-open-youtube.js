'use strict';
/**
 * ROUND 47 after-fix regression gate for multi-Gmail identity and
 * account-bound Open YouTube.
 *   node scripts/test-multi-gmail-open-youtube.js
 *
 * Real youtubeChannelManager, stubbed Electron/YouTube transport. No real
 * account, sign-in, upload, cookie file or network request is used.
 */
const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { EventEmitter } = require('events');

const ROOT = path.resolve(__dirname, '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-multi-gmail-gate-'));
process.env.VIDPULSE_YOUTUBE_DIR = TMP;
process.env.VIDPULSE_SETTINGS_DIR = TMP;

const A = 'account-a@gmail.com';
const B = 'account-b@gmail.com';
const C = 'account-c@gmail.com';
const hash = (email) => crypto.createHash('sha256').update(email).digest('hex').slice(0, 20);
const ID_A = 'gmail-' + hash(A);
const ID_B = 'gmail-' + hash(B);
const ID_C = 'gmail-' + hash(C);
const WEB_KEY = 'QA_WEB_KEY';
let pass = 0, fail = 0;
function check(name, fn) {
    try { fn(); pass++; console.log('PASS ' + name); }
    catch (e) { fail++; console.log('FAIL ' + name + ' — ' + (e && e.message || e)); }
}
function read(rel) { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); }
function xor(buf) { return Buffer.from(buf).map((byte) => byte ^ 0x5a); }
function registry() { return JSON.parse(fs.readFileSync(path.join(TMP, 'ytc-channels.json'), 'utf8')); }
function sessions() { return JSON.parse(xor(fs.readFileSync(path.join(TMP, 'ytc-sessions.enc'))).toString('utf8')); }

const accountMenu = { actions: [{ openPopupAction: { popup: { multiPageMenuRenderer: {
    contents: [{ multiPageMenuSectionRenderer: { items: [] } }]
} } } }] };
const homeHtml = `ytcfg.set({"INNERTUBE_API_KEY":"${WEB_KEY}","INNERTUBE_CLIENT_VERSION":"1.20261130.00.00","INNERTUBE_CONTEXT":{"client":{"clientName":1}},"VISITOR_DATA":"qa","SESSION_INDEX":0,"LOGGED_IN":true});`;
class FakeRequest extends EventEmitter {
    constructor(target, options, cb) {
        super();
        const url = new URL(target);
        setImmediate(() => {
            const res = new EventEmitter();
            res.statusCode = 200;
            res.headers = { 'content-type': 'application/json' };
            const body = url.pathname === '/' ? homeHtml
                : url.pathname.includes('account_menu') ? JSON.stringify(accountMenu) : '{}';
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
const clearCalls = [];
let gmailTitle = 'Inbox - ' + B + ' - Gmail';
let gmailHints = ['Google Account: Account B\n(' + B + ')'];
const cookieStores = new Map();
cookieStores.set('persist:ytc-network-connect', [
    { name: 'SID', value: 'QA_SHARED_SID', domain: '.youtube.com', path: '/' },
    { name: 'SAPISID', value: 'QA_SHARED_SAPISID', domain: '.youtube.com', path: '/' }
]);
class FakeWindow extends EventEmitter {
    constructor(options) {
        super();
        this.options = options;
        this.loaded = [];
        this.webContents = new EventEmitter();
        this.webContents.getTitle = () => gmailTitle;
        this.webContents.getURL = () => this.loaded[this.loaded.length - 1] || '';
        this.webContents.executeJavaScript = async () => gmailHints.slice();
        this.webContents.capturePage = async () => Buffer.alloc(0);
        windows.push(this);
    }
    loadURL(url) { this.loaded.push(url); setImmediate(() => this.emit('closed')); return Promise.resolve(); }
    isDestroyed() { return false; }
    close() { this.emit('closed'); }
}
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
        session: { fromPartition: (partition) => {
            if (!cookieStores.has(partition)) cookieStores.set(partition, []);
            return {
                clearStorageData: async (options) => { clearCalls.push({ partition, options }); cookieStores.set(partition, []); },
                cookies: {
                    get: async () => cookieStores.get(partition).slice(),
                    set: async (cookie) => {
                        const list = cookieStores.get(partition);
                        list.push({ name: cookie.name, value: cookie.value, domain: cookie.domain, path: cookie.path });
                        cookieStores.set(partition, list);
                    }
                }
            };
        } }
    }
};
const jobQueuePath = require.resolve(path.join(ROOT, 'src', 'engine', 'jobQueue.js'));
require.cache[jobQueuePath] = {
    id: jobQueuePath, filename: jobQueuePath, loaded: true, children: [], paths: [],
    exports: { get: () => null }
};

const channelsA = [{ id: 'UCaaaaaaaaaaaaaaaaaaaaaa', name: 'Channel A', source: 'session' }];
const uploadsA = [{ videoId: 'vid-a', state: 'done' }];
const channelsB = [{ id: 'UCbbbbbbbbbbbbbbbbbbbbbb', name: 'Channel B', source: 'session' }];
const uploadsB = [{ videoId: 'vid-b', state: 'done' }];
fs.writeFileSync(path.join(TMP, 'ytc-channels.json'), JSON.stringify({
    schemaVersion: 1,
    accounts: {
        [ID_A]: { email: A, name: 'Account A', authMode: 'network', channels: channelsA, uploads: uploadsA, info: null },
        [ID_B]: { email: B, name: 'Account B', authMode: 'network', channels: channelsB, uploads: uploadsB, info: null }
    }
}, null, 2));
const netKey = (email) => 'network:' + hash(email);
fs.writeFileSync(path.join(TMP, 'ytc-sessions.enc'), xor(Buffer.from(JSON.stringify({
    [netKey(A)]: { cookies: [
        { name: 'SID', value: 'QA_A_SID', domain: '.youtube.com', path: '/', secure: true },
        { name: 'SAPISID', value: 'QA_A_SAPISID', domain: '.youtube.com', path: '/', secure: true }
    ], connectedAt: 'qa-a' },
    [netKey(B)]: { cookies: [
        { name: 'SID', value: 'QA_B_SID', domain: '.youtube.com', path: '/', secure: true },
        { name: 'SAPISID', value: 'QA_B_SAPISID', domain: '.youtube.com', path: '/', secure: true }
    ], connectedAt: 'qa-b' }
}), 'utf8')));

const engine = require(path.join(ROOT, 'src', 'engine', 'youtubeChannelManager.js'));

(async () => {
    check('identity-helper-uses-gmail-anchored-email', () => {
        const title = engine.gmailIdentityFromTexts({ title: 'Search for decoy@example.com - ' + B + ' - Gmail', hints: [] });
        assert.strictEqual(title.ok, true);
        assert.strictEqual(title.email, B);
        const aria = engine.gmailIdentityFromTexts({ title: '', hints: ['Google Account: Account B\n(' + B + ')'] });
        assert.strictEqual(aria.ok, true);
        assert.strictEqual(aria.email, B);
        assert.strictEqual(aria.name, 'Account B');
        const conflict = engine.gmailIdentityFromTexts({ title: 'Inbox - ' + A + ' - Gmail', hints: ['Google Account: B\n(' + B + ')'] });
        assert.strictEqual(conflict.code, 'identity-conflict');
        const decoy = engine.gmailIdentityFromTexts({ title: '', hints: ['From: sender@example.com'] });
        assert.strictEqual(decoy.code, 'no-email');
    });

    const before = JSON.stringify(registry().accounts);
    const refreshed = await engine.openNetworkGmail();
    check('no-target-refresh-identifies-gmail-from-first-party-page', () => {
        assert.strictEqual(refreshed.ok, true, refreshed.error);
        assert.strictEqual(refreshed.email, B);
        assert.strictEqual(refreshed.destinationId, ID_B);
    });
    check('refresh-keeps-two-rows-and-preserves-data', () => {
        const after = registry().accounts;
        assert.strictEqual(Object.keys(after).length, 2);
        assert.strictEqual(after[ID_A].channels[0].id, channelsA[0].id);
        assert.strictEqual(after[ID_A].channels[0].name, channelsA[0].name);
        assert.deepStrictEqual(after[ID_A].uploads, uploadsA);
        assert.strictEqual(after[ID_B].channels[0].id, channelsB[0].id);
        assert.strictEqual(after[ID_B].channels[0].name, channelsB[0].name);
        assert.deepStrictEqual(after[ID_B].uploads, uploadsB);
        assert.strictEqual(after[ID_B].name, 'Account B');
        assert.notStrictEqual(JSON.stringify(after), before);
    });
    check('no-target-refresh-did-not-write-account-a-session', () => {
        const all = sessions();
        assert.strictEqual(all[netKey(A)].cookies[0].value, 'QA_A_SID');
        assert.strictEqual(all[netKey(B)].connectedAt !== 'qa-b', true);
    });
    // Restore the seeded per-account cookies so the browser-binding checks
    // prove isolation from known A/B markers rather than the refresh window.
    fs.writeFileSync(path.join(TMP, 'ytc-sessions.enc'), xor(Buffer.from(JSON.stringify({
        [netKey(A)]: { cookies: [
            { name: 'SID', value: 'QA_A_SID', domain: '.youtube.com', path: '/', secure: true },
            { name: 'SAPISID', value: 'QA_A_SAPISID', domain: '.youtube.com', path: '/', secure: true }
        ], connectedAt: 'qa-a' },
        [netKey(B)]: { cookies: [
            { name: 'SID', value: 'QA_B_SID', domain: '.youtube.com', path: '/', secure: true },
            { name: 'SAPISID', value: 'QA_B_SAPISID', domain: '.youtube.com', path: '/', secure: true }
        ], connectedAt: 'qa-b' }
    }), 'utf8')));

    const conflictSnapshot = JSON.stringify(registry().accounts) + '|' + JSON.stringify(sessions());
    const conflicted = await engine.openNetworkGmail({ destinationId: ID_A, email: A });
    check('target-mismatch-fails-closed-without-writes', () => {
        assert.strictEqual(conflicted.ok, false);
        assert.strictEqual(conflicted.code, 'identity-conflict');
        assert.strictEqual(JSON.stringify(registry().accounts) + '|' + JSON.stringify(sessions()), conflictSnapshot);
    });

    gmailTitle = 'Inbox - ' + A + ' - Gmail';
    gmailHints = ['Google Account: Account B\n(' + B + ')'];
    const firstPartyConflict = await engine.openNetworkGmail({ destinationId: ID_A, email: A });
    check('first-party-identity-conflict-fails-closed-with-target', () => {
        assert.strictEqual(firstPartyConflict.ok, false);
        assert.strictEqual(firstPartyConflict.code, 'identity-conflict');
        assert.strictEqual(JSON.stringify(registry().accounts) + '|' + JSON.stringify(sessions()), conflictSnapshot);
    });
    gmailTitle = 'Inbox - ' + B + ' - Gmail';
    gmailHints = ['Google Account: Account B\n(' + B + ')'];

    const openedA = await engine.openNetworkYouTube({ destinationId: ID_A, email: A });
    check('open-youtube-a-restores-only-a-cookies', () => {
        assert.strictEqual(openedA.ok, true, openedA.error);
        assert.strictEqual(openedA.email, A);
        assert.strictEqual(openedA.url, 'https://www.youtube.com/');
        const values = cookieStores.get(openedA.partition).map((c) => c.value);
        assert(values.includes('QA_A_SID'));
        assert(!values.includes('QA_B_SID'));
        assert(clearCalls.some((c) => c.partition === openedA.partition));
        assert.strictEqual(windows[windows.length - 1].loaded[0], 'https://www.youtube.com/');
    });
    const openedB = await engine.openNetworkYouTube({ destinationId: ID_B, email: B });
    check('open-youtube-b-restores-only-b-cookies', () => {
        assert.strictEqual(openedB.ok, true, openedB.error);
        assert.strictEqual(openedB.email, B);
        const values = cookieStores.get(openedB.partition).map((c) => c.value);
        assert(values.includes('QA_B_SID'));
        assert(!values.includes('QA_A_SID'));
    });
    check('shared-refresh-partition-untouched-by-open-youtube', () => {
        const shared = cookieStores.get('persist:ytc-network-connect');
        assert(shared.some((c) => c.value === 'QA_SHARED_SID'));
        assert(!clearCalls.some((c) => c.partition === 'persist:ytc-network-connect' &&
            openedA.partition === c.partition));
    });
    const spoofed = await engine.openNetworkYouTube({ destinationId: ID_A, email: B });
    check('spoofed-email-cannot-cross-account', () => {
        assert.strictEqual(spoofed.ok, false);
        assert.strictEqual(spoofed.code, 'identity-mismatch');
    });

    const withC = registry();
    withC.accounts[ID_C] = {
        email: C, name: 'Account C', authMode: 'network',
        channels: [{ id: 'UCcccccccccccccccccccccc', name: 'Channel C', source: 'session' }],
        uploads: [], info: null
    };
    fs.writeFileSync(path.join(TMP, 'ytc-channels.json'), JSON.stringify(withC, null, 2));
    const windowsBeforeNoSession = windows.length;
    const noSession = await engine.openNetworkChannel({ destinationId: ID_C, email: C, channelId: 'UCcccccccccccccccccccccc' });
    check('channel-open-fails-closed-without-saved-session', () => {
        assert.strictEqual(noSession.ok, false);
        assert.strictEqual(noSession.code, 'no-saved-session');
        assert.strictEqual(windows.length, windowsBeforeNoSession);
    });

    check('ui-removes-global-open-gmail-and-adds-labeled-per-card-button', () => {
        const ui = read('src/app/assets/js/antigravity.js');
        assert(!/onclick="AntigravityUI\.openGmail\(\)"/.test(ui));
        assert(ui.includes('AntigravityUI.openYouTube(${this.jsArg(acc.id)}'));
        assert(ui.includes('sa-open-youtube'));
        assert(ui.includes('sa-row-email'));
    });
    check('bridge-and-ipc-forward-target', () => {
        const preload = read('preload.js');
        const main = read('main.js');
        assert(preload.includes("ytcNetworkOpenYouTube: (payload) => ipcRenderer.invoke('ytc-network-open-youtube', payload || {})"));
        assert(main.includes("ipcMain.handle('ytc-network-open-youtube', async (event, payload)"));
        assert(main.includes("'openNetworkYouTube', payload || {}"));
    });

    console.log('---');
    console.log('PASS ' + pass + ' / FAIL ' + fail);
    process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('GATE_ERROR ' + (e && e.stack || e)); process.exit(1); });
