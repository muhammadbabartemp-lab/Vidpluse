'use strict';
/**
 * Plain-Node regression harness for YouTube OAuth client JSON.
 *   node scripts/test-youtube-oauth-client.js
 *
 * ROUND 33 note: the Connect Accounts UX was superseded by the network-only
 * one-click Connect Gmail flow. The save-client bridge/main/engine checks below
 * remain valid for YouTube Publishing's inline/legacy client path, while the
 * Connect Accounts checks now assert the network-only contract.
 * No Google network traffic and no user data are touched.
 */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-oauth-client-'));
process.env.VIDPULSE_YOUTUBE_DIR = TMP;
process.env.VIDPULSE_SETTINGS_DIR = TMP;

const CLIENT_ID = 'round32-client.apps.googleusercontent.com';
const CLIENT_SECRET = 'ROUND32_HARNESS_CLIENT_SECRET_4815';
const CLIENT_JSON = JSON.stringify({
    installed: {
        client_id: CLIENT_ID,
        client_secret: CLIENT_SECRET,
        auth_uri: 'https://accounts.google.com/o/oauth2/auth',
        token_uri: 'https://oauth2.googleapis.com/token',
        redirect_uris: ['http://localhost']
    }
});

let pass = 0;
let fail = 0;
function check(name, fn) {
    try {
        fn();
        pass++;
        console.log('PASS ' + name);
    } catch (e) {
        fail++;
        console.log(`FAIL ${name} — ${String(e && e.message ? e.message : e)}`);
    }
}
function read(rel) {
    return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

/* Reversible XOR only for the harness; the app uses Electron safeStorage. */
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
const jobQueuePath = require.resolve(path.join(ROOT, 'src', 'engine', 'jobQueue.js'));
require.cache[jobQueuePath] = {
    id: jobQueuePath, filename: jobQueuePath, loaded: true, children: [], paths: [],
    exports: { get: () => null }
};

const preload = read('preload.js');
const main = read('main.js');
const accounts = read('src/app/assets/js/antigravity.js');
const contract = read('CONTRACT.md');
const engine = require(path.join(ROOT, 'src', 'engine', 'youtubePublishEngine.js'));
const clientFile = path.join(TMP, 'youtube-oauth-client.enc');

check('bridge-youtube-save-client', () => {
    assert(preload.includes("youtubeSaveClient: (payload) => ipcRenderer.invoke('youtube-save-client', payload)"));
});
check('main-youtube-save-client-handler', () => {
    assert(main.includes("ipcMain.handle('youtube-save-client'"));
    assert(main.includes("'saveOAuthClient', payload || {}"));
});
check('contract-save-client-channel', () => {
    assert(contract.includes('`youtube-save-client`'));
    assert(contract.includes('`youtubeSaveClient(payload)`'));
});
function connectAccountsEntryPoint() {
    const start = accounts.indexOf('async connectYouTubeAccount()');
    const end = accounts.indexOf('async disconnectYouTubeAccount(', start);
    assert(start >= 0 && end > start, 'connectYouTubeAccount entry point not found');
    return accounts.slice(start, end);
}
check('ui-connect-accounts-network-only-bridge', () => {
    const entry = connectAccountsEntryPoint();
    assert(entry.includes('api.ytcNetworkConnect()'));
    /* The network bridge is invoked with no payload — no client JSON is passed. */
    assert(!/ytcNetworkConnect\([^)]/.test(entry), 'ytcNetworkConnect must be called with no arguments');
    assert(!entry.includes('clientJson'), 'Connect Accounts must not pass clientJson');
});
check('ui-connect-accounts-no-legacy-modal-hooks', () => {
    const entry = connectAccountsEntryPoint();
    const legacy = ['ag-ytc-client-json', 'ag-ytc-client-modal', 'ag-ytc-code',
        '_showYouTubeClientModal', '_showYouTubeCodeModal',
        'startYouTubeSignInFromClient', 'youtubeOAuthStart('];
    for (const token of legacy) {
        assert(!entry.includes(token), 'legacy client-JSON hook in Connect Accounts: ' + token);
    }
});
check('ui-connect-accounts-toast-and-refresh-feedback', () => {
    const entry = connectAccountsEntryPoint();
    assert(/Toast\.info\(/.test(entry), 'missing progress toast');
    assert(/Toast\.error\(/.test(entry), 'missing error toast');
    assert(/Toast\.success\(/.test(entry), 'missing success toast');
    assert(entry.includes('await this.refresh()'), 'missing refresh after success');
    assert(entry.indexOf('Toast.success(') < entry.indexOf('await this.refresh()'),
        'refresh must happen after the success toast');
});
check('no-other-profile-path-in-round32-code', () => {
    assert(!accounts.includes('E:\\MAIN\\YT Automate Work'));
    assert(!main.includes('E:\\MAIN\\YT Automate Work'));
});

check('engine-starts-without-client', () => {
    assert.strictEqual(engine.getStatus().enabled, false);
    const result = engine.startOAuth({ destinationId: 'gmail-harness' });
    assert.strictEqual(result.ok, false);
    assert.strictEqual(result.code, 'no-oauth-client');
});
check('invalid-client-json-rejected', () => {
    const result = engine.saveOAuthClient({ clientJson: 'not-json' });
    assert.strictEqual(result.ok, false);
    assert.strictEqual(result.code, 'invalid-client-json');
});
check('save-client-encrypted', () => {
    const result = engine.saveOAuthClient({ clientJson: CLIENT_JSON });
    assert.deepStrictEqual(result, { ok: true, configured: true });
    assert(fs.existsSync(clientFile));
    const raw = fs.readFileSync(clientFile);
    assert(!raw.includes(Buffer.from(CLIENT_SECRET, 'utf8')));
    assert(!raw.includes(Buffer.from(CLIENT_ID, 'utf8')));
});
check('status-enabled-after-save', () => {
    assert.strictEqual(engine.getStatus().enabled, true);
});
check('start-oauth-uses-saved-client', () => {
    const result = engine.startOAuth({ destinationId: 'gmail-harness' });
    assert.strictEqual(result.ok, true);
    assert(result.authUrl.startsWith('https://accounts.google.com/o/oauth2/v2/auth'));
    assert(result.authUrl.includes(encodeURIComponent(CLIENT_ID)));
    assert(result.authUrl.includes(encodeURIComponent(CLIENT_SECRET)) === false);
    assert(result.state && typeof result.state === 'string');
});
check('identical-resave-keeps-client-configured', () => {
    const result = engine.saveOAuthClient({ clientJson: CLIENT_JSON });
    assert.strictEqual(result.ok, true);
    assert.strictEqual(engine.getStatus().enabled, true);
});

console.log('---');
console.log(`PASS ${pass}`);
console.log(`FAIL ${fail}`);
process.exit(fail ? 1 : 0);
