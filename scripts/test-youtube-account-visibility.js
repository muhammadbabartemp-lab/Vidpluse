'use strict';
/**
 * Plain-Node regression harness for ROUND 38 account visibility fixes.
 *   node scripts/test-youtube-account-visibility.js
 *
 * Stubs Electron + HTTPS transport only; the real youtubeChannelManager runs.
 * Covers: same-email OAuth/network dedup, duplicate-cookie header/hash,
 * disconnect persistence, Forge-after-info, uploads aggregation,
 * rename, and recovery from an already signed-in partition.
 */
const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { EventEmitter } = require('events');

const ROOT = path.resolve(__dirname, '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-account-visibility-'));
process.env.VIDPULSE_YOUTUBE_DIR = TMP;
process.env.VIDPULSE_SETTINGS_DIR = TMP;

const EMAIL = 'visibility-qa@gmail.com';
const NAME = 'Visibility QA';
const CID = 'UCvisibility0123456789ab';
const WEB_KEY = 'WEB_KEY_FROM_PAGE';
const xor = (buf) => Buffer.from(buf).map((b) => b ^ 0x5a);
let pass = 0, fail = 0;
function check(name, fn) {
    try { fn(); pass++; console.log('PASS ' + name); }
    catch (e) { fail++; console.log('FAIL ' + name + ' — ' + (e && e.message || e)); }
}
function read(rel) { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); }

const channelSwitch = { channelSwitcherItemRenderer: {
    channelId: CID, title: { simpleText: 'QA Channel' }, canonicalChannelHandle: '@visibility-qa'
}};
const menuWith = (channels) => ({ actions: [{ openPopupAction: { popup: { multiPageMenuRenderer: {
    header: { activeAccountHeaderRenderer: {
        accountName: { simpleText: NAME }, email: { simpleText: EMAIL }
    } },
    contents: [{ multiPageMenuSectionRenderer: { items: channels.map((c) => Object.assign({}, channelSwitch, {
        channelSwitcherItemRenderer: Object.assign({}, channelSwitch.channelSwitcherItemRenderer, c)
    })) } }]
} } } }] });
let menuChannels = [{ channelId: CID }];
const studioHtml = `ytcfg.set({"INNERTUBE_API_KEY":"${WEB_KEY}","INNERTUBE_CLIENT_VERSION":"1.20261130.00.00","INNERTUBE_CONTEXT":{"client":{"clientName":1}},"VISITOR_DATA":"qa","SESSION_INDEX":0,"LOGGED_IN":true});`;

const requests = [];
class FakeRequest extends EventEmitter {
    constructor(target, options, cb) {
        super();
        const url = new URL(target);
        setImmediate(() => {
            const res = new EventEmitter();
            res.statusCode = 200;
            res.headers = { 'content-type': 'application/json' };
            requests.push({ path: url.pathname, headers: options.headers || {}, body: options.body });
            const body = url.pathname === '/' ? studioHtml
                : url.pathname.includes('account_menu') ? JSON.stringify(menuWith(menuChannels))
                : JSON.stringify({ ok: true });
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
    exports: Object.assign({}, require('https'), { request: (t, o, cb) => new FakeRequest(t, o, cb) })
};

const partitionCookies = [
    { name: 'SID', value: 'SID_WILDCARD', domain: '.youtube.com', path: '/' },
    { name: 'SID', value: 'SID_EXACT_WIN', domain: 'www.youtube.com', path: '/' },
    { name: 'SAPISID', value: 'SAPISID_WILDCARD', domain: '.youtube.com', path: '/' },
    { name: 'SAPISID', value: 'SAPISID_EXACT_WIN', domain: 'www.youtube.com', path: '/' },
    { name: 'HSID', value: 'qa', domain: '.youtube.com', path: '/' }
];
const windows = [];
class FakeWindow extends EventEmitter {
    constructor(options) { super(); this.options = options; windows.push(this); }
    loadURL(url) { this.loaded = url; setImmediate(() => this.emit('closed')); return Promise.resolve(); }
    isDestroyed() { return false; } close() { this.emit('closed'); }
}
const electronPath = require.resolve('electron', { paths: [ROOT] });
require.cache[electronPath] = {
    id: electronPath, filename: electronPath, loaded: true, children: [], paths: [],
    exports: {
        app: { getPath: (n) => (n === 'userData' ? TMP : path.join(TMP, String(n))) },
        safeStorage: {
            isEncryptionAvailable: () => true,
            encryptString: (v) => xor(Buffer.from(String(v), 'utf8')),
            decryptString: (b) => xor(b).toString('utf8')
        },
        BrowserWindow: FakeWindow,
        session: { fromPartition: () => ({
            clearStorageData: async () => {},
            cookies: { get: async () => partitionCookies }
        }) }
    }
};
const jobQueuePath = require.resolve(path.join(ROOT, 'src', 'engine', 'jobQueue.js'));
require.cache[jobQueuePath] = {
    id: jobQueuePath, filename: jobQueuePath, loaded: true, children: [], paths: [],
    exports: { get: () => null }
};

// Seed a disconnected OAuth destination for the same Gmail. The connected
// network row must win the dedup so the Gmail is not hidden.
const OAUTH_ID = 'oauth-shared-email';
fs.writeFileSync(path.join(TMP, 'ytc-channels.json'), JSON.stringify({
    schemaVersion: 1,
    accounts: { [OAUTH_ID]: { email: EMAIL, name: 'Old OAuth', authMode: 'oauth', channels: [], info: null } }
}, null, 2));

const engine = require(path.join(ROOT, 'src', 'engine', 'youtubeChannelManager.js'));

check('dedup-and-shared-email-and-ipc-wiring', () => {
    const src = read('src/engine/youtubeChannelManager.js');
    const preload = read('preload.js');
    const main = read('main.js');
    assert(src.includes('async function recoverNetworkAccount()'));
    assert(src.includes('function renameNetworkAccount(payload)'));
    assert(src.includes('function preferredCookie(cookies, name)'));
    assert(preload.includes("ytcNetworkRecover: () => ipcRenderer.invoke('ytc-network-recover')"));
    assert(preload.includes('ytcRenameAccount: (payload) => ipcRenderer.invoke(\'ytc-rename-account\', payload || {})'));
    assert(main.includes("ipcMain.handle('ytc-network-recover'"));
    assert(main.includes("ipcMain.handle('ytc-rename-account'"));
});

check('duplicate-cookie-header-dedup-and-hash-match', () => {
    const cookies = partitionCookies.map(engine.normalizeCookie).filter(Boolean);
    const header = engine.sapisidHash ? 'checked-via-request' : '';
    assert(cookies.filter((c) => c.name === 'SID').length === 2);
    const auth = engine.sapisidHash(cookies, 1000, 'https://www.youtube.com');
    const expected = 'SAPISIDHASH 1000_' + crypto.createHash('sha1')
        .update('1000 SAPISID_EXACT_WIN https://www.youtube.com').digest('hex');
    assert.strictEqual(auth, expected);
});

(async () => {
    const result = await engine.connectNetworkAccount();
    check('connect-persists-real-session', () => {
        assert.strictEqual(result.ok, true, result.error);
        assert.strictEqual(result.email, EMAIL);
        assert(fs.existsSync(path.join(TMP, 'ytc-channels.json')));
        assert(fs.existsSync(path.join(TMP, 'ytc-sessions.enc')));
    });
    check('network-row-wins-shared-email-dedup', () => {
        const rows = engine.listAccounts().accounts.filter((a) => a.email === EMAIL);
        assert.strictEqual(rows.length, 1);
        assert.strictEqual(rows[0].authMode, 'network');
        assert.strictEqual(rows[0].connected, true);
    });
    check('duplicate-cookies-sent-once-in-header', () => {
        const menuRequest = requests.find((r) => r.path.includes('account_menu'));
        assert(menuRequest, 'account_menu request should exist');
        const header = menuRequest.headers.cookie || '';
        assert.strictEqual((header.match(/(?:^|; )SID=/g) || []).length, 1, header);
        assert(header.includes('SID=SID_EXACT_WIN'), header);
        assert(!header.includes('google.com'), header);
    });

    const id = result.destinationId;
    const seedRegistry = JSON.parse(fs.readFileSync(path.join(TMP, 'ytc-channels.json'), 'utf8'));
    seedRegistry.accounts[id].uploads = [{ title: 'Saved upload', videoId: 'vid', state: 'done', source: 'network' }];
    fs.writeFileSync(path.join(TMP, 'ytc-channels.json'), JSON.stringify(seedRegistry, null, 2));
    const renamed = engine.renameNetworkAccount({ destinationId: id, name: 'My Main Gmail' });
    check('rename-account', () => {
        assert.strictEqual(renamed.ok, true, renamed.error);
        const row = engine.listAccounts().accounts.find((a) => a.id === id);
        assert.strictEqual(row.name, 'My Main Gmail');
        // The address is still returned so the UI can always show it.
        assert.strictEqual(row.email, EMAIL);
    });
    check('rename-requires-network-row', () => {
        const bad = engine.renameNetworkAccount({ destinationId: OAUTH_ID, name: 'x' });
        assert.strictEqual(bad.ok, false);
    });

    await engine.getInfo({ destinationId: id, email: EMAIL });
    check('info-saves-channels', () => {
        const reg = JSON.parse(fs.readFileSync(path.join(TMP, 'ytc-channels.json'), 'utf8'));
        assert((reg.accounts[id].channels || []).some((c) => c.id === CID));
    });
    const forgot = engine.forgetChannel({ destinationId: id, channelId: CID });
    check('forget-channel', () => { assert.strictEqual(forgot.ok, true, forgot.error); });
    await engine.getInfo({ destinationId: id, email: EMAIL });
    check('forget-survives-next-info-fetch', () => {
        const reg = JSON.parse(fs.readFileSync(path.join(TMP, 'ytc-channels.json'), 'utf8'));
        assert(!(reg.accounts[id].channels || []).some((c) => c.id === CID));
    });

    check('getuploads-aggregates-without-destination', () => {
        const all = engine.getUploads({});
        assert(Array.isArray(all.uploads));
        assert(all.uploads.some((u) => u.title === 'Saved upload'));
    });

    const disc = await engine.disconnectNetworkAccount({ destinationId: id });
    check('disconnect-keeps-saved-gmail-and-data', () => {
        assert.strictEqual(disc.ok, true, disc.error);
        const rows = engine.listAccounts().accounts.filter((a) => a.email === EMAIL);
        assert.strictEqual(rows.length, 1);
        assert.strictEqual(rows[0].connected, false);
        const reg = JSON.parse(fs.readFileSync(path.join(TMP, 'ytc-channels.json'), 'utf8'));
        assert(reg.accounts[id], 'saved account row should survive');
        assert.strictEqual(reg.accounts[id].name, 'My Main Gmail');
    });

    check('disconnected-network-row-still-wins-shared-email-dedup', () => {
        // After disconnect the network row has connected:false. It must still
        // outrank a stale same-email OAuth row so the Gmail remains visible.
        const rows = engine.listAccounts().accounts.filter((a) => a.email === EMAIL);
        assert.strictEqual(rows.length, 1);
        assert.strictEqual(rows[0].authMode, 'network');
        assert.strictEqual(rows[0].connected, false);
    });

    const recovered = await engine.recoverNetworkAccount();
    check('recover-from-saved-partition-cookies', () => {
        assert.strictEqual(recovered.ok, true, recovered.error);
        assert.strictEqual(recovered.email, EMAIL);
        const rows = engine.listAccounts().accounts.filter((a) => a.email === EMAIL);
        assert.strictEqual(rows.length, 1);
        assert.strictEqual(rows[0].connected, true);
    });

    check('ui-event-refresh-and-resilient-account-load', () => {
        const ag = read('src/app/assets/js/antigravity.js');
        const ytc = read('src/app/assets/js/youtube-channels.js');
        const engineSrc = read('src/engine/youtubeChannelManager.js');
        assert(ag.includes("type === 'account' || type === 'session'"));
        assert(ag.includes("antigravityStatus().catch("));
        assert(ag.includes('Gmail accounts could not be refreshed'));
        assert(/if \(res && Array\.isArray\(res\.accounts\)\) this\.ytcAccounts = res\.accounts/.test(ag));
        assert(ytc.includes("type === 'account' || type === 'session'"));
        assert(/try \{ saveRegistry\(registry\); \}/.test(engineSrc));
    });

    check('ui-recover-and-rename-wiring', () => {
        const ag = read('src/app/assets/js/antigravity.js');
        const ytc = read('src/app/assets/js/youtube-channels.js');
        assert(ag.includes('ytcNetworkRecover()'));
        assert(ag.includes('ytcRenameAccount('));
        assert(ag.includes('Recover saved sign-in'));
        assert(ytc.includes('ytcNetworkRecover'));
        assert(ytc.includes('sidebar-ytchannels-badge'));
        assert(ytc.includes("S.accounts.length"));
        assert(/const count = S\.accounts\.length/.test(ytc));
    });

    console.log('---');
    console.log('PASS ' + pass);
    console.log('FAIL ' + fail);
    process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('HARNESS ERROR ' + (e && e.stack || e)); process.exit(1); });
