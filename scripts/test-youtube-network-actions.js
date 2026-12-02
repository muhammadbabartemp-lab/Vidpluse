'use strict';
/**
 * Plain-Node regression harness for network-only channel actions.
 *   node scripts/test-youtube-network-actions.js
 *
 * Stubs Electron and YouTube HTTPS only. No real account, browser, cookie file
 * or reference workspace is used.
 */
const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { EventEmitter } = require('events');

const ROOT = path.resolve(__dirname, '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-network-actions-'));
process.env.VIDPULSE_YOUTUBE_DIR = TMP;
process.env.VIDPULSE_SETTINGS_DIR = TMP;
process.env.VIDPULSE_UPLOAD_TEST_FAST = '1';

const EMAIL = 'qa-actions@gmail.com';
const CHANNEL_ID = 'UCabcdefghijklmnopqrstuv';
const IMPORTED_ID = 'UC' + 'z'.repeat(22);
const CREATION_TOKEN = 'qa-creation-token-' + 'x'.repeat(1800);
const WEB_KEY = 'YOUTUBE_WEB_CLIENT_KEY_FROM_PAGE';
const SESSION_KEY = crypto.createHash('sha256').update(EMAIL).digest('hex').slice(0, 20);
const NETWORK_KEY = `network:${SESSION_KEY}`;
const VIDEO = path.join(TMP, 'sample video.mp4');
// Auth-challenge test needs a distinct file: the global SHA-256 upload ledger
// blocks reuse of VIDEO's exact bytes after the first upload commits.
const VIDEO_CHALLENGE = path.join(TMP, 'challenge sample video.mp4');

let pass = 0;
let fail = 0;
function check(name, fn) {
    try { fn(); pass++; console.log('PASS ' + name); }
    catch (e) { fail++; console.log(`FAIL ${name} — ${String(e && e.message ? e.message : e)}`); }
}
function read(rel) { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); }
function xor(buf) { return Buffer.from(buf).map((byte) => byte ^ 0x5a); }
function findJson(obj, key) {
    if (!obj || typeof obj !== 'object') return null;
    if (Array.isArray(obj)) { for (const v of obj) { const r = findJson(v, key); if (r) return r; } return null; }
    if (Object.prototype.hasOwnProperty.call(obj, key)) return obj[key];
    for (const v of Object.values(obj)) { const r = findJson(v, key); if (r) return r; }
    return null;
}

const html = `ytcfg.set({"INNERTUBE_API_KEY":"${WEB_KEY}","INNERTUBE_CLIENT_VERSION":"1.20261130.00.00","INNERTUBE_CONTEXT":{"client":{"clientName":1}},"VISITOR_DATA":"qa-visitor","SESSION_INDEX":0,"LOGGED_IN":true});`;
const handlePageHtml = `ytcfg.set({"INNERTUBE_API_KEY":"${WEB_KEY}","INNERTUBE_CLIENT_VERSION":"1.20261130.00.00","INNERTUBE_CONTEXT":{"client":{"clientName":1}},"VISITOR_DATA":"qa-visitor","SESSION_INDEX":0,"LOGGED_IN":true,"CHANNEL_ID":"${IMPORTED_ID}"});<title>QA Existing Channel - YouTube</title>`;
let creationForm = { actions: [{ openPopupAction: { popup: { channelCreationDialogRenderer: {
    channelCreationToken: CREATION_TOKEN,
    channelHandleInputRenderer: { channelHandleEntityKey: 'qa-entity', handle: 'default-handle' },
    name: { simpleText: 'Default name' }
} } } }] };
const handleOk = { actions: [{ channelHandleValidationResultRenderer: {
    handle: 'qa-channel', result: 'CHANNEL_HANDLE_VALIDATION_RESULT_OK', errorMessage: { simpleText: '' }
} }] };
const created = { navigationEndpoint: { commandMetadata: { webCommandMetadata: { url: `https://www.youtube.com/channel/${CHANNEL_ID}` } } } };
const accountMenu = { actions: [{ openPopupAction: { popup: { multiPageMenuRenderer: {
    header: { activeAccountHeaderRenderer: { accountName: { simpleText: 'QA Actions' }, email: { simpleText: EMAIL } } },
    contents: [{ multiPageMenuSectionRenderer: { items: [{ channelSwitcherItemRenderer: {
        channelId: CHANNEL_ID, title: { simpleText: 'QA Channel' }, canonicalChannelHandle: '@qa-actions',
        thumbnail: { thumbnails: [{ url: 'https://yt3.ggpht.com/qa' }] }
    } }] } }]
} } } }] };

const requests = [];
let createChallenge = false;
class FakeRequest extends EventEmitter {
    constructor(target, options, cb) {
        super();
        this.body = [];
        const url = new URL(target);
        const route = `${url.hostname}${url.pathname}`;
        const entry = { host: url.hostname, path: url.pathname, method: options.method, headers: options.headers || {}, url: target, body: this.body };
        requests.push(entry);
        const res = new EventEmitter();
        res.statusCode = 200;
        res.headers = { 'content-type': 'application/json' };
        let body = '';
        if (url.pathname === '/' || url.pathname.startsWith('/channel/')) body = html;
        else if (url.pathname.startsWith('/@')) body = handlePageHtml;
        else if (url.pathname.includes('get_channel_creation_form')) body = JSON.stringify(creationForm);
        else if (url.pathname.includes('validate_channel_handle')) body = JSON.stringify(handleOk);
        else if (url.pathname.includes('create_channel')) body = JSON.stringify(created);
        else if (url.pathname.includes('account/account_menu')) body = JSON.stringify(accountMenu);
        else if (url.pathname.includes('security/get_web_reauth_url')) {
            body = JSON.stringify({ encodedReauthProofToken: 'qa-rapt', sessionRiskCtx: 'qa-risk' });
        }
        else if (url.pathname === '/upload/studio') {
            res.headers['x-goog-upload-url'] = 'https://upload.youtube.com/upload/session/qa-upload';
            body = '{}';
        } else if (url.pathname === '/upload/session/qa-upload') {
            body = JSON.stringify({ status: 'STATUS_SUCCESS', scottyResourceId: 'ABUX-QA-RESOURCE' });
        }         else if (url.pathname.includes('upload/createvideo')) {
            body = createChallenge
                ? JSON.stringify({ challenge: 'CHALLENGE_PROMPT_TYPE_AUTHENTICATE' })
                : JSON.stringify({ videoId: 'WdIL5qwaqjY' });
        } else if (url.pathname.includes('metadata_update')) {
            body = JSON.stringify({ privacy: { success: true }, draftState: { success: true } });
        } else if (url.pathname.includes('creator/list_creator_videos')) {
            body = JSON.stringify({ videos: [{ videoId: 'WdIL5qwaqjY', visibilitySetting: 'UNLISTED' }] });
        } else if (url.pathname === '/watch') body = html;
        else body = '{}';
        this.response = body;
        this.callback = cb;
        this.result = res;
    }
    write(chunk) { this.body.push(Buffer.from(chunk)); }
    // Respond only after end(), so streamed upload bytes are already in `body`
    // when the harness asserts them. setImmediate raced with fs.createReadStream.
    end() {
        if (this.ended) return;
        this.ended = true;
        this.callback(this.result);
        this.result.emit('data', Buffer.from(this.response, 'utf8'));
        this.result.emit('end');
    }
    destroy() { /* no-op */ }
}
const httpsPath = require.resolve('https');
require.cache[httpsPath] = {
    id: httpsPath, filename: httpsPath, loaded: true, children: [], paths: [],
    exports: Object.assign({}, require('https'), { request: (target, options, cb) => new FakeRequest(target, options, cb) })
};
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
        BrowserWindow: class FakeBrowserWindow {
            constructor() {
                const dbg = new EventEmitter();
                let attached = false;
                dbg.attach = () => { attached = true; };
                dbg.isAttached = () => attached;
                dbg.detach = () => { attached = false; };
                dbg.sendCommand = async (method, params) => {
                    if (method === 'Runtime.evaluate') {
                        if (params && params.returnByValue === false) return { result: { objectId: 'qa-file-input' } };
                        const expression = String(params && params.expression || '');
                        if (/hasSavedPrivate/i.test(expression)) return { result: { value: { hasSavedPrivate: true, uploading: false, pending: false } } };
                        if (/Resume upload|Cancel upload|ytcp-confirmation-dialog/i.test(expression)) return { result: { value: false } };
                        return { result: { value: true } };
                    }
                    if (method === 'DOM.describeNode') return { node: { backendNodeId: 42 } };
                    if (method === 'DOM.setFileInputFiles') {
                        dbg.emit('message', null, 'Network.requestWillBeSent', {
                            requestId: 'qa-create', request: { url: 'https://studio.youtube.com/youtubei/v1/upload/createvideo' }
                        });
                        dbg.emit('message', null, 'Network.responseReceived', {
                            requestId: 'qa-create', response: { status: 200 }
                        });
                        dbg.emit('message', null, 'Network.loadingFinished', { requestId: 'qa-create' });
                        return {};
                    }
                    if (method === 'Network.getResponseBody') {
                        return { base64Encoded: false, body: JSON.stringify({ videoId: 'WdIL5qwaqjY' }) };
                    }
                    return {};
                };
                this.loadURL = async () => {};
                this.webContents = {
                    debugger: dbg,
                    getURL: () => `https://studio.youtube.com/channel/${CHANNEL_ID}/videos`,
                    loadURL: async () => {}
                };
            }
            isDestroyed() { return false; }
            close() {}
        },
        session: { fromPartition: () => ({ clearStorageData: async () => {} }) }
    }
};

const publisherPath = require.resolve(path.join(ROOT, 'src', 'engine', 'youtubePublishEngine.js'));
require.cache[publisherPath] = {
    id: publisherPath, filename: publisherPath, loaded: true, children: [], paths: [],
    exports: { getStatus: () => ({ destinations: [] }), getQueue: () => ({ items: [] }) }
};

fs.writeFileSync(VIDEO, Buffer.from('QA VIDEO BYTES', 'utf8'));
fs.writeFileSync(VIDEO_CHALLENGE, Buffer.from('QA CHALLENGE VIDEO BYTES - DISTINCT', 'utf8'));
fs.writeFileSync(path.join(TMP, 'ytc-channels.json'), JSON.stringify({
    schemaVersion: 1,
    accounts: {
        [`gmail-${SESSION_KEY}`]: {
            email: EMAIL, name: 'QA Actions', authMode: 'network',
            channels: [{ id: CHANNEL_ID, name: 'QA Channel', handle: '@qa-actions', source: 'network' }],
            info: null, updatedAt: 'qa'
        }
    }
}, null, 2));
fs.writeFileSync(path.join(TMP, 'ytc-sessions.enc'), xor(Buffer.from(JSON.stringify({
    [NETWORK_KEY]: {
        cookies: [
            { name: 'SID', value: 'QA_NETWORK_SID', domain: '.youtube.com', path: '/' },
            { name: 'SAPISID', value: 'QA_NETWORK_SAPISID', domain: '.youtube.com', path: '/' }
        ],
        connectedAt: 'qa-network-session'
    },
    [SESSION_KEY]: {
        cookies: [{ name: 'SID', value: 'QA_LEGACY_SID', domain: '.youtube.com', path: '/' }],
        connectedAt: 'qa-legacy-session'
    }
}), 'utf8')));

const engine = require(path.join(ROOT, 'src', 'engine', 'youtubeChannelManager.js'));
// Isolate the clip engine's global SHA-256 ledger to the fresh temp dir.
// By default it persists to ~/.vidpulse-studio and leaks upload hashes across
// harness runs, contaminating later results.
const clipEngine = require(path.join(ROOT, 'src', 'engine', 'youtubeClipEngine.js'));
clipEngine.setTestHooks({ root: TMP });
const destinationId = `gmail-${SESSION_KEY}`;

(async () => {
    const createdResult = await engine.createNetworkChannels({
        items: [
            { destinationId, email: EMAIL, name: 'First QA Channel', handle: 'qa-channel' },
            { destinationId, email: EMAIL, name: 'Second QA Channel', handle: '' }
        ]
    });
    check('batch-create-two-channels', () => {
        assert.strictEqual(createdResult.ok, true);
        assert.strictEqual(createdResult.created, 2);
        assert.strictEqual(createdResult.failed, 0);
        assert.strictEqual(createdResult.results.length, 2);
        assert.strictEqual(createdResult.results[0].channel.id, CHANNEL_ID);
    });
    check('batch-create-reuses-one-bootstrap-per-item', () => {
        const bootCalls = requests.filter((r) => r.path === '/' && r.method === 'GET');
        assert.strictEqual(bootCalls.length, 2);
    });
    check('batch-create-uses-network-session', () => {
        const creationCalls = requests.filter((r) => r.path.includes('create_channel') && r.method === 'POST');
        assert.strictEqual(creationCalls.length, 2);
        creationCalls.forEach((r) => assert(r.headers.cookie.includes('QA_NETWORK_SID')));
        const bodies = creationCalls.map((r) => JSON.parse(Buffer.concat(r.body).toString('utf8')));
        bodies.forEach((b) => {
            assert.strictEqual(b.channelCreationToken, CREATION_TOKEN);
            assert.strictEqual(b.source, 'CHANNEL_SWITCHER_CHANNEL_CREATION_SOURCE');
            assert.strictEqual(b.channelCreationType, 'CHANNEL_CREATION_TYPE_SECONDARY');
            assert.strictEqual(b.overrideChannelCreationParams.identityForAllChannelCreationNameTag, 'IDENTITY_FOR_ALL_CHANNEL_CREATION_NAME_TAG_CUSTOM');
            assert.strictEqual(b.overrideChannelCreationParams.identityForAllChannelCreationAvatarTag, 'IDENTITY_FOR_ALL_CHANNEL_CREATION_AVATAR_TAG_GOOGLE_DEFAULT_MONOGRAM');
        });
    });

    const uploaded = await engine.networkUploadVideo({
        destinationId, email: EMAIL, videoPath: VIDEO, channelId: CHANNEL_ID,
        title: 'Network upload QA', privacy: 'unlisted', description: 'qa description'
    });
    check('network-upload-result', () => {
        assert.strictEqual(uploaded.ok, true);
        assert.strictEqual(uploaded.videoId, 'WdIL5qwaqjY');
        assert.strictEqual(uploaded.upload.privacy, 'UNLISTED');
        assert.strictEqual(uploaded.upload.source, 'network');
        assert.strictEqual(uploaded.upload.uploadSource, 'http-network');
        assert.strictEqual(uploaded.upload.verified, true);
    });
    check('network-upload-uses-pure-http', () => {
        const src = read('src/engine/youtubeChannelManager.js');
        const fn = src.slice(src.indexOf('async function pureHttpUpload'), src.indexOf('async function networkUploadVideo'));
        assert(fn.includes('requestUpload(sessionUrl'));
        assert(fn.includes("innertube(boot, 'upload/createvideo'"));
        assert(fn.includes("innertube(boot, 'video_manager/metadata_update'"));
        assert(!fn.includes('debugger'));
        assert(!fn.includes('DOM.setFileInputFiles'));
        assert(!fn.includes('button.click'));
        assert(!fn.includes('BrowserWindow'));
        const hosts = requests.map((r) => `${r.host}${r.path}`);
        assert(hosts.some((h) => h.includes('upload/studio')));
        assert(hosts.some((h) => h.includes('upload/createvideo')));
        assert(!hosts.some((h) => h.includes('oauth2')));
    });
    check('network-upload-createvideo-body', () => {
        const call = requests.find((r) => r.path.includes('upload/createvideo'));
        assert(call, 'createvideo request missing');
        const body = JSON.parse(Buffer.concat(call.body).toString('utf8'));
        assert.strictEqual(body.channelId, CHANNEL_ID);
        assert.strictEqual(body.resourceId.scottyResourceId.id, 'ABUX-QA-RESOURCE');
        assert(/^innertube_studio:[A-F0-9-]+:0$/.test(body.frontendUploadId));
        assert.strictEqual(body.initialMetadata.title.newTitle, 'Network upload QA');
        assert.strictEqual(body.initialMetadata.privacy.newPrivacy, 'UNLISTED');
        assert.strictEqual(body.initialMetadata.draftState.isDraft, false);
        assert(body.context && body.context.client);
    });
    check('network-upload-description-body', () => {
        const call = requests.find((r) => r.path.includes('metadata_update'));
        assert(call, 'metadata_update request missing');
        const body = JSON.parse(Buffer.concat(call.body).toString('utf8'));
        assert.strictEqual(body.description.newDescription, 'qa description');
        assert.strictEqual(body.privacyState.newPrivacy, 'UNLISTED');
        assert.strictEqual(body.draftState.operation, 'MDE_DRAFT_STATE_UPDATE_OPERATION_REMOVE_DRAFT_STATE');
        assert.strictEqual(uploaded.upload.warning, null);
    });
    check('upload-recorded-in-registry', () => {
        const registry = JSON.parse(fs.readFileSync(path.join(TMP, 'ytc-channels.json'), 'utf8'));
        const uploads = registry.accounts[destinationId].uploads;
        assert.strictEqual(uploads.length, 1);
        assert.strictEqual(uploads[0].videoId, 'WdIL5qwaqjY');
        assert(uploads[0].url.startsWith('https://www.youtube.com/watch?v='));
        const listed = engine.getUploads({ destinationId });
        assert.strictEqual(listed.uploads.length, 1);
        assert(!Object.prototype.hasOwnProperty.call(listed.uploads[0], 'filePath'));
    });
    createChallenge = true;
    const challenged = await engine.networkUploadVideo({
        destinationId, email: EMAIL, videoPath: VIDEO_CHALLENGE, channelId: CHANNEL_ID,
        title: 'Challenge QA', privacy: 'PRIVATE'
    });
    createChallenge = false;
    check('upload-auth-challenge-reporting', () => {
        assert.strictEqual(challenged.ok, false);
        assert.strictEqual(challenged.code, 'auth-challenge');
        assert(/Verify it's you/i.test(challenged.error || ''));
        const registry = JSON.parse(fs.readFileSync(path.join(TMP, 'ytc-channels.json'), 'utf8'));
        assert.strictEqual(registry.accounts[destinationId].uploads.length, 1);
    });
    check('network-channel-open-uses-network-partition', () => {
        const src = read('src/engine/youtubeChannelManager.js');
        assert(src.includes("async function openNetworkChannel(payload)"));
        assert(src.includes("partition: 'persist:ytc-network-connect'"));
        assert(src.includes("STUDIO_ORIGIN}/channel/"));
        assert(!src.includes("flow-open-browser"));
        const main = read('main.js');
        const preload = read('preload.js');
        assert(main.includes("ipcMain.handle('ytc-network-open-channel'"));
        assert(preload.includes("ytcNetworkOpenChannel: (payload) => ipcRenderer.invoke('ytc-network-open-channel'"));
    });

    const info = await engine.getInfo({ destinationId, email: EMAIL });
    check('network-info-still-works', () => {
        assert.strictEqual(info.ok, true);
        assert.strictEqual(info.destinationId, destinationId);
        assert(Array.isArray(info.channels));
        assert(info.channels.some((c) => c.id === CHANNEL_ID));
    });

    const ui = read('src/app/assets/js/youtube-channels.js');
    const preload = read('preload.js');
    const main = read('main.js');
    check('ui-and-bridge-wired', () => {
        assert(preload.includes("ytcNetworkCreateChannels: (payload) => ipcRenderer.invoke('ytc-network-create-channels'"));
        assert(preload.includes("ytcNetworkUpload: (payload) => ipcRenderer.invoke('ytc-network-upload'"));
        assert(main.includes("ipcMain.handle('ytc-network-create-channels'"));
        assert(main.includes("ipcMain.handle('ytc-network-upload'"));
        assert(ui.includes("data-ytc-action=\"network-create\""));
        assert(ui.includes("data-ytc-action=\"network-video-pick\""));
        assert(ui.includes("data-ytc-action=\"network-upload\""));
        assert(ui.includes('ytcNetworkUpload'));
        assert(ui.includes('Channel info — network only'));
        assert(ui.includes('Upload video — network only'));
        assert(ui.includes('Create channel — network only'));
        assert(ui.includes('data-ytc-action="network-name-random"'));
        assert(ui.includes('data-ytc-action="network-names-random"'));
        assert(ui.includes('data-ytc-action="network-handle-check"'));
        const names = read('src/app/assets/js/american-names.data.js');
        assert(/window\.AMERICAN_NAMES\s*=/.test(names));
        const count = (names.match(/'[A-Z][a-z]+ [A-Z][a-z]+'/g) || []).length;
        assert(count >= 200 && count <= 300, 'bundled names=' + count);
        assert(read('src/app/index.html').includes('assets/js/american-names.data.js'));
    });

    creationForm = { responseContext: {} };
    const menuHeader = accountMenu.actions[0].openPopupAction.popup.multiPageMenuRenderer.header.activeAccountHeaderRenderer;
    menuHeader.channelHandle = { simpleText: '@qa-existing' };
    const createCallsBeforeImport = requests.filter((r) => r.path.includes('create_channel')).length;
    const reconciled = await engine.createNetworkChannels({
        items: [{ destinationId, email: EMAIL, name: 'Ignored name', handle: 'ignored-handle' }]
    });
    check('no-token-reconciles-existing-channel', () => {
        assert.strictEqual(reconciled.ok, true);
        assert.strictEqual(reconciled.created, 0);
        assert.strictEqual(reconciled.imported, 1);
        assert.strictEqual(reconciled.failed, 0);
        assert.strictEqual(reconciled.results[0].alreadyExists, true);
        assert.strictEqual(reconciled.results[0].channel.id, IMPORTED_ID);
        assert.strictEqual(reconciled.results[0].channel.handle, '@qa-existing');
        assert.strictEqual(reconciled.results[0].channel.name, 'QA Existing Channel');
    });
    check('reconciliation-does-not-create-channel', () => {
        const createCalls = requests.filter((r) => r.path.includes('create_channel')).length;
        assert.strictEqual(createCalls, createCallsBeforeImport);
        assert(requests.some((r) => r.path.startsWith('/@qa-existing')));
    });
    check('reconciled-channel-persisted-once', () => {
        const registry = JSON.parse(fs.readFileSync(path.join(TMP, 'ytc-channels.json'), 'utf8'));
        const record = registry.accounts[destinationId];
        const channels = record.channels;
        assert.strictEqual(channels.filter((c) => c.id === IMPORTED_ID).length, 1);
        assert.strictEqual(record.name, 'QA Actions');
        assert.strictEqual(record.uploads.length, 1);
        assert(Array.isArray(record.forgottenChannelIds));
    });
    const repeated = await engine.createNetworkChannels({
        items: [{ destinationId, email: EMAIL, name: 'Repeat', handle: '' }]
    });
    check('repeat-reconcile-is-idempotent', () => {
        assert.strictEqual(repeated.imported, 1);
        const registry = JSON.parse(fs.readFileSync(path.join(TMP, 'ytc-channels.json'), 'utf8'));
        assert.strictEqual(registry.accounts[destinationId].channels.filter((c) => c.id === IMPORTED_ID).length, 1);
    });
    delete menuHeader.channelHandle;
    const noExisting = await engine.discoverExistingNetworkChannel(EMAIL);
    check('no-existing-channel-fails-closed', () => {
        assert.strictEqual(noExisting.ok, false);
        assert.strictEqual(noExisting.code, 'no-existing-channel');
    });
    check('diagnostic-never-leaks-secrets', () => {
        const managerSrc = read('src/engine/youtubeChannelManager.js');
        assert(managerSrc.includes("lower.includes('cookie') || lower.includes('authorization') || lower.includes('key')"));
        assert(managerSrc.includes("'len=' + node[key].length"));
        assert(!/console\.log\(/.test(managerSrc.slice(managerSrc.indexOf('function summarizeFormResponse'), managerSrc.indexOf('async function validateHandle'))));
    });
    check('ui-reports-imported-channel', () => {
        assert(ui.includes('Imported existing channel'));
        assert(ui.includes('result.imported'));
        assert(ui.includes('form.code === \'no-token\''));
    });

    try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) { /* best effort */ }
    console.log('---');
    console.log(`PASS ${pass}`);
    console.log(`FAIL ${fail}`);
    process.exitCode = fail ? 1 : 0;
})();
