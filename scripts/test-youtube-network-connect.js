'use strict';
/**
 * Plain-Node regression harness for ROUND 33 network-only Gmail connection.
 *   node scripts/test-youtube-network-connect.js
 *
 * Stubs Electron and YouTube HTTPS only. No real account, browser or cookie file
 * is used, and nothing under E:\MAIN\YT Automate Work is touched.
 */
const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { EventEmitter } = require('events');

const ROOT = path.resolve(__dirname, '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-network-connect-'));
process.env.VIDPULSE_YOUTUBE_DIR = TMP;
process.env.VIDPULSE_SETTINGS_DIR = TMP;

const EMAIL = 'qa-network@gmail.com';
const NAME = 'QA Network';
const CHANNEL_ID = 'UCabcdefghijklmnopqrstuv';
const COOKIE_VALUE = 'QA_SESSION_COOKIE_VALUE_7733';
const WEB_KEY = 'YOUTUBE_WEB_CLIENT_KEY_FROM_PAGE';
const CREATOR_KEY = crypto.createHash('sha256').update(EMAIL).digest('hex').slice(0, 20);
const NETWORK_KEY = `network:${CREATOR_KEY}`;
const OAUTH_ROW_ID = 'oauth-row-qa';
const accountMenu = {
    actions: [{
        openPopupAction: { popup: { multiPageMenuRenderer: {
            header: { activeAccountHeaderRenderer: {
                accountName: { simpleText: NAME },
                email: { simpleText: EMAIL }
            } },
            contents: [{ multiPageMenuSectionRenderer: { items: [{
                channelSwitcherItemRenderer: {
                    channelId: CHANNEL_ID,
                    title: { simpleText: 'QA Channel' },
                    canonicalChannelHandle: '@qa-network',
                    thumbnail: { thumbnails: [{ url: 'https://yt3.ggpht.com/qa-channel' }] }
                }
            }] } }]
        } } }
    }]
};
const studioHtml = `ytcfg.set({"INNERTUBE_API_KEY":"${WEB_KEY}","INNERTUBE_CLIENT_VERSION":"1.20261130.00.00","INNERTUBE_CONTEXT":{"client":{"clientName":1}},"VISITOR_DATA":"qa-visitor","SESSION_INDEX":0,"LOGGED_IN":true});`;

let pass = 0;
let fail = 0;
function check(name, fn) {
    try { fn(); pass++; console.log('PASS ' + name); }
    catch (e) { fail++; console.log(`FAIL ${name} — ${String(e && e.message ? e.message : e)}`); }
}
function read(rel) { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); }
function xor(buf) { return Buffer.from(buf).map((byte) => byte ^ 0x5a); }

const requests = [];
const clearCalls = [];
class FakeRequest extends EventEmitter {
    constructor(target, options, cb) {
        super();
        this.target = target;
        this.options = options;
        this.destroyed = false;
        const url = new URL(target);
        setImmediate(() => {
            const res = new EventEmitter();
            res.statusCode = 200;
            res.headers = { 'content-type': 'application/json' };
            const body = url.pathname === '/'
                ? studioHtml
                : JSON.stringify(accountMenu);
            requests.push({ path: url.pathname, method: options.method, host: url.hostname });
            cb(res);
            res.emit('data', Buffer.from(body, 'utf8'));
            res.emit('end');
        });
    }
    write() { /* captured by caller only */ }
    end() { /* response is emitted in constructor */ }
    destroy() { this.destroyed = true; }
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
        this.loaded = null;
        this.closed = false;
        windows.push(this);
    }
    loadURL(url) {
        this.loaded = url;
        setImmediate(() => this.emit('closed'));
        return Promise.resolve();
    }
    isDestroyed() { return this.closed; }
    close() { this.closed = true; this.emit('closed'); }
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
        },
        BrowserWindow: FakeWindow,
        session: {
            fromPartition: (partition) => ({
                clearStorageData: async () => { clearCalls.push(partition); },
                cookies: {
                    get: async () => [
                        { name: 'SID', value: COOKIE_VALUE, domain: '.youtube.com', path: '/' },
                        { name: 'SAPISID', value: 'qa-sapisid', domain: '.youtube.com', path: '/' },
                        { name: 'HSID', value: 'qa-hsid', domain: 'youtube.com', path: '/' },
                        { name: 'SID', value: 'WRONG_GOOGLE_SID', domain: '.google.com', path: '/' }
                    ]
                }
            })
        }
    }
};
const jobQueuePath = require.resolve(path.join(ROOT, 'src', 'engine', 'jobQueue.js'));
require.cache[jobQueuePath] = {
    id: jobQueuePath, filename: jobQueuePath, loaded: true, children: [], paths: [],
    exports: { get: () => null }
};

// Seed an existing OAuth row and creator session for the same Gmail. The
// network flow must not delete either one when connecting or disconnecting.
fs.writeFileSync(path.join(TMP, 'ytc-channels.json'), JSON.stringify({
    schemaVersion: 1,
    accounts: {
        [OAUTH_ROW_ID]: {
            email: EMAIL,
            name: 'OAuth QA',
            authMode: 'oauth',
            channels: [],
            info: null,
            updatedAt: 'qa-oauth-row'
        }
    }
}, null, 2));
fs.writeFileSync(path.join(TMP, 'ytc-sessions.enc'), xor(Buffer.from(JSON.stringify({
    [CREATOR_KEY]: {
        cookies: [{ name: 'SID', value: 'QA_CREATOR_SESSION', domain: '.youtube.com', path: '/' }],
        connectedAt: 'qa-creator-session'
    }
}), 'utf8')));

const preload = read('preload.js');
const main = read('main.js');
const accountsUi = read('src/app/assets/js/antigravity.js');
const contract = read('CONTRACT.md');
const engine = require(path.join(ROOT, 'src', 'engine', 'youtubeChannelManager.js'));

check('bridge-and-ipc-exposed', () => {
    assert(preload.includes("ytcNetworkConnect: () => ipcRenderer.invoke('ytc-network-connect')"));
    assert(preload.includes("ytcNetworkOpenGmail: (payload) => ipcRenderer.invoke('ytc-network-open-gmail', payload || {})"));
    assert(preload.includes("ytcNetworkOpenYouTube: (payload) => ipcRenderer.invoke('ytc-network-open-youtube', payload || {})"));
    assert(main.includes("ipcMain.handle('ytc-network-connect'"));
    assert(main.includes("ipcMain.handle('ytc-network-open-gmail', async (event, payload)"));
    assert(main.includes("ipcMain.handle('ytc-network-open-youtube'"));
    assert(main.includes("'connectNetworkAccount', {}"));
    assert(contract.includes('`ytc-network-connect`'));
});
check('ui-has-one-click-no-oauth-json', () => {
    assert(accountsUi.includes('api.ytcNetworkConnect()'));
    assert(accountsUi.includes('AntigravityUI.openYouTube('));
    assert(accountsUi.includes('ytcNetworkOpenYouTube'));
    assert(!/onclick="AntigravityUI\.openGmail\(\)"/.test(accountsUi));
    assert(accountsUi.includes('https://gmail.com/'));
    assert(!accountsUi.includes('ag-ytc-client-json'));
    assert(!accountsUi.includes('ag-ytc-code'));
    assert(!accountsUi.includes('youtubeOAuthStart'));
    assert(!accountsUi.includes('youtubeSaveClient'));
    assert(!accountsUi.includes('completeYouTubeAccount'));
});
check('channel-actions-reuse-network-session', () => {
    const src = read('src/engine/youtubeChannelManager.js');
    assert(src.includes('async function bootstrapForNetworkAccount(email)'));
    assert(src.includes('const boot = await bootstrapForNetworkAccount(email);'));
    assert(src.includes('const form = await getCreationForm({ email }, boot);'));
    assert(src.includes('const handleResult = await resolveNetworkHandle(email, form.entityKey, item.handle || form.defaultHandle, boot);'));
    assert(src.includes("const made = await createChannel({ email, name, handle: handleResult.handle, token: form.token }, boot);"));
    assert(src.includes('channelCreationToken: text(token, 8000)'));
    assert(!src.includes("const signinUrl = 'https://accounts.google.com/ServiceLogin?service=youtube&continue=' +\n            encodeURIComponent('https://studio.youtube.com/');"));
});
check('no-forbidden-network-helpers', () => {
    const src = read('src/engine/youtubeChannelManager.js');
    assert(/ALLOWED_HOSTS\s*=\s*new Set\(\['www\.youtube\.com', 'studio\.youtube\.com', 'upload\.youtube\.com'\]\)/.test(src));
    assert(!/require\(['"]playwright/i.test(src));
    assert(!/cookies-fresh\.json|captured_session_cookies/i.test(src));
    assert(!/vidpulseai\.site/i.test(src));
});

(async () => {
    const result = await engine.connectNetworkAccount();
    check('connect-result-shape', () => {
        assert.strictEqual(result.ok, true);
        assert.strictEqual(result.email, EMAIL);
        assert.strictEqual(result.name, NAME);
        assert(result.destinationId.startsWith('gmail-'));
        assert.strictEqual(result.connected, true);
    });
    check('visible-fresh-google-sign-in-window', () => {
        assert.strictEqual(windows.length, 2);
        assert.strictEqual(windows[0].options.show, true);
        assert(windows[0].loaded.startsWith('https://accounts.google.com/ServiceLogin'));
        // Connect only signs in. Studio's continue URL opens the channel
        // creation prompt for accounts without a channel, so it is forbidden.
        assert(windows[0].loaded.includes(encodeURIComponent('https://www.youtube.com/')));
        assert(!windows[0].loaded.includes('studio.youtube.com'));
        // The second, passive window reads Gmail's own first-party identity.
        assert.strictEqual(windows[1].loaded, 'https://gmail.com/');
        assert(clearCalls.includes('persist:ytc-network-connect'));
    });
    check('youtube-page-key-not-user-api-key', () => {
        assert(studioHtml.includes(WEB_KEY));
        assert(requests.some((r) => r.host === 'www.youtube.com' && r.path === '/'));
        assert(requests.some((r) => r.host === 'www.youtube.com' && r.path.includes('account/account_menu')));
    });

    const registry = JSON.parse(fs.readFileSync(path.join(TMP, 'ytc-channels.json'), 'utf8'));
    const record = registry.accounts[result.destinationId];
    check('registry-has-network-account', () => {
        assert(record);
        assert.strictEqual(record.email, EMAIL);
        assert.strictEqual(record.name, NAME);
        assert.strictEqual(record.authMode, 'network');
        assert(record.updatedAt);
    });

    const sessionsRaw = fs.readFileSync(path.join(TMP, 'ytc-sessions.enc'));
    const sessions = JSON.parse(xor(sessionsRaw).toString('utf8'));
    check('session-encrypted-and-youtube-only', () => {
        assert(!sessionsRaw.includes(Buffer.from(COOKIE_VALUE, 'utf8')));
        const saved = sessions[NETWORK_KEY];
        assert(saved && Array.isArray(saved.cookies));
        assert(saved.cookies.some((c) => c.name === 'SID'));
        assert(saved.cookies.every((c) => /^(?:\.)?(?:[a-z0-9-]+\.)?youtube\.com$/i.test(c.domain)));
        assert(!saved.cookies.some((c) => c.value === 'WRONG_GOOGLE_SID'));
    });

    const listed = engine.listAccounts();
    check('network-session-namespaced-and-creator-preserved', () => {
        const sessionsNow = JSON.parse(xor(fs.readFileSync(path.join(TMP, 'ytc-sessions.enc'))).toString('utf8'));
        assert(sessionsNow[NETWORK_KEY] && Array.isArray(sessionsNow[NETWORK_KEY].cookies));
        assert.strictEqual(sessionsNow[CREATOR_KEY].connectedAt, 'qa-creator-session');
    });

    check('account-listed-without-oauth', () => {
        const row = listed.accounts.find((a) => a.email === EMAIL);
        assert(row);
        assert.strictEqual(row.id, result.destinationId);
        assert.strictEqual(row.authMode, 'network');
        assert.strictEqual(row.connected, true);
        assert.strictEqual(row.sessionConnected, true);
    });
    check('destination-resolves-oauth-first-for-shared-email', () => {
        // CONTRACT.md: OAuth destinations win for the same normalized email;
        // the network account remains addressable by its explicit id.
        const byEmail = engine.getChannels({ email: EMAIL });
        assert.strictEqual(byEmail.destinationId, OAUTH_ROW_ID);
        const byId = engine.getChannels({ destinationId: result.destinationId });
        assert.strictEqual(byId.destinationId, result.destinationId);
    });

    const info = await engine.getInfo({ destinationId: result.destinationId });
    check('network-info-lists-channel', () => {
        assert.strictEqual(info.ok, true);
        assert(info.channel && info.channel.id === CHANNEL_ID);
        assert(info.channels.some((c) => c.id === CHANNEL_ID && c.source === 'network'));
        assert.strictEqual(info.analytics, null);
    });
    const channels = engine.getChannels({ destinationId: result.destinationId });
    check('channels-saved-to-registry', () => {
        assert(channels.channels.some((c) => c.id === CHANNEL_ID));
    });

    const concurrent = await Promise.all([
        engine.connectNetworkAccount(),
        engine.connectNetworkAccount()
    ]);
    check('single-in-flight-sign-in', () => {
        assert.strictEqual(concurrent[0].ok, true);
        assert.strictEqual(concurrent[1].ok, false);
        assert.strictEqual(concurrent[1].code, 'connect-in-progress');
    });

    const refused = await engine.disconnectNetworkAccount({ destinationId: OAUTH_ROW_ID });
    check('network-disconnect-refuses-oauth-row', () => {
        assert.strictEqual(refused.ok, false);
        assert.strictEqual(refused.code, 'not-network-account');
        const registryNow = JSON.parse(fs.readFileSync(path.join(TMP, 'ytc-channels.json'), 'utf8'));
        assert(registryNow.accounts[OAUTH_ROW_ID]);
        assert.strictEqual(registryNow.accounts[OAUTH_ROW_ID].authMode, 'oauth');
    });

    const disconnected = await engine.disconnectNetworkAccount({ destinationId: result.destinationId });
    check('network-account-disconnect', () => {
        assert.strictEqual(disconnected.ok, true);
        assert.strictEqual(disconnected.connected, false);
        // BUG-718: a saved Gmail stays listed after disconnect so its saved
        // channels/uploads remain visible and it can be reconnected.
        const listed = engine.listAccounts().accounts.find((a) => a.email === EMAIL);
        assert(listed, 'saved Gmail should remain listed after disconnect');
        assert.strictEqual(listed.connected, false);
        assert.strictEqual(listed.authMode, 'network');
    });
    check('network-disconnect-preserves-oauth-row-and-creator-session', () => {
        const registryAfter = JSON.parse(fs.readFileSync(path.join(TMP, 'ytc-channels.json'), 'utf8'));
        assert(registryAfter.accounts[OAUTH_ROW_ID]);
        assert.strictEqual(registryAfter.accounts[OAUTH_ROW_ID].authMode, 'oauth');
        const sessionsAfter = JSON.parse(xor(fs.readFileSync(path.join(TMP, 'ytc-sessions.enc'))).toString('utf8'));
        assert.strictEqual(sessionsAfter[CREATOR_KEY].connectedAt, 'qa-creator-session');
        assert(!sessionsAfter[NETWORK_KEY]);
    });

    console.log('---');
    console.log(`PASS ${pass}`);
    console.log(`FAIL ${fail}`);
    process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('HARNESS ERROR ' + (e && e.stack || e)); process.exit(1); });
