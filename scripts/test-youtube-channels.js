'use strict';
/**
 * Static contract harness for the multi-Gmail YouTube Channels workstream.
 * Plain Node only: no Electron, no network, no filesystem writes.
 */
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const REL = {
    main: 'main.js',
    preload: 'preload.js',
    html: 'src/app/index.html',
    manager: 'src/engine/youtubeChannelManager.js',
    publisher: 'src/engine/youtubePublishEngine.js',
    ui: 'src/app/assets/js/youtube-channels.js',
    accounts: 'src/app/assets/js/antigravity.js',
    css: 'src/app/assets/css/youtube-channels.css'
};
let pass = 0, fail = 0;
function check(name, ok, detail) {
    if (ok) { pass++; console.log('PASS ' + name); }
    else { fail++; console.log(`FAIL ${name}${detail ? ' — ' + detail : ''}`); }
}
function read(rel) {
    try { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); } catch (e) { return ''; }
}
const src = Object.fromEntries(Object.entries(REL).map(([k, v]) => [k, read(v)]));
const manager = require(path.join(ROOT, REL.manager));

Object.entries(REL).forEach(([key, rel]) => check(`file-${key}`, !!src[key], rel));

// No Playwright, no cookie-file import, no first-party host in the session engine.
const forbidden = [/require\(['"]playwright/i, /playwright\.(chromium|firefox|webkit)/i, /puppeteer/i, /cookies-fresh\.json/i, /captured_session_cookies/i, /vidpulseai\.site/i];
forbidden.forEach((re, i) => check(`manager-no-forbidden-${i}`, !re.test(src.manager), re.source));
check('manager-allowlist-only-youtube', /ALLOWED_HOSTS\s*=\s*new Set\(\['www\.youtube\.com', 'studio\.youtube\.com', 'upload\.youtube\.com'\]\)/.test(src.manager));
check('manager-safe-storage', /safeStorage\(\)/.test(src.manager) && /writeEncryptedJson\('sessions'/.test(src.manager));
check('manager-session-scope-explained', /channel creation/.test(src.manager) && /No Playwright/.test(src.manager));

// Deterministic pure helpers used by the creator request builders.
const cookies = [{ name: 'SID', value: 'sid', domain: '.youtube.com' }, { name: 'SAPISID', value: 'sapisid', domain: '.youtube.com' }];
const hashA = manager.sapisidHash(cookies, 1000);
const hashB = manager.sapisidHash(cookies, 1000);
check('sapisid-hash-deterministic', hashA === hashB && /^SAPISIDHASH 1000_[0-9a-f]{40}$/.test(hashA), hashA);
check('sapisid-hash-uses-origin', hashA !== manager.sapisidHash(cookies, 1001));
check('normalize-handle', manager.normalizeHandle('@My Channel!') === 'mychannel', manager.normalizeHandle('@My Channel!'));
check('extract-channel-id', manager.extractChannelId({ url: 'https://www.youtube.com/channel/UCabcdefghijklmnopqrstuv' }) === 'UCabcdefghijklmnopqrstuv');
const formBody = manager.buildCreationFormBody({ client: { clientName: 1 } });
check('form-body-contract', formBody.source === 'CHANNEL_SWITCHER_CHANNEL_CREATION_SOURCE' && !!formBody.context);
const validateBody = manager.buildValidateHandleBody({ client: {} }, '@Test_Handle', 'entity-1');
check('validate-body-contract', validateBody.handle === 'test_handle' && validateBody.channelHandleEntityKey === 'entity-1');
const createBody = manager.buildCreateChannelBody({ client: {} }, 'token-1', 'My Channel', 'mychannel');
check('create-body-contract', createBody.channelCreationToken === 'token-1' &&
    createBody.overrideChannelCreationParams.name === 'My Channel' &&
    createBody.overrideChannelCreationParams.handle === 'mychannel');
check('ytcfg-multi-block', !!manager.parseYtcfg('ytcfg.set({"A":1});ytcfg.set({"INNERTUBE_API_KEY":"k","LOGGED_IN":true});'));

// OAuth engine keeps official API for info + uploads.
check('publisher-scopes', /yt-analytics\.readonly/.test(src.publisher) && /youtube\.readonly/.test(src.publisher) && /youtube\.upload/.test(src.publisher));
check('publisher-analytics-host', /youtubeanalytics\.googleapis\.com/.test(src.publisher));
check('publisher-channel-info-export', /getChannelInfo,/.test(src.publisher) && /refreshIdentity,/.test(src.publisher));
check('publisher-userinfo', /oauth2\/v2\/userinfo/.test(src.publisher));

// IPC and preload bridge.
['ytc-accounts-get', 'ytc-info-get', 'ytc-channels-get', 'ytc-uploads-get', 'ytc-upload',
    'ytc-session-connect', 'ytc-creation-form', 'ytc-handle-validate', 'ytc-channel-create'
].forEach((channel) => check(`ipc-${channel}`, src.main.includes(`'${channel}'`)));
['ytcAccounts', 'ytcInfo', 'ytcChannels', 'ytcUploads', 'ytcUpload', 'ytcSessionConnect',
    'ytcCreationForm', 'ytcValidateHandle', 'ytcCreateChannel', 'onYtcEvent'
].forEach((method) => check(`bridge-${method}`, src.preload.includes(`${method}:`)));

// Renderer wiring.
check('html-sidebar', /showView\('ytchannels'\)/.test(src.html) && /YouTube Channels/.test(src.html));
check('html-view', /id="view-ytchannels"/.test(src.html) && /id="ytc-root"/.test(src.html));
check('html-assets', /youtube-channels\.css/.test(src.html) && /youtube-channels\.js/.test(src.html));
const initialViewWhitelist = (src.html.match(/\[[^\]]*\]\.includes\(initialView\)/) || [''])[0];
check('html-showview', /ytchannels:\s*['"]YouTube Channels['"]/.test(src.html) &&
    /YouTubeChannelsUI\.load\(\)/.test(src.html) && /['"]ytchannels['"]/.test(initialViewWhitelist));
check('ui-global', /window\.YouTubeChannelsUI/.test(src.ui));
check('ui-three-tabs', /\['info',/.test(src.ui) && /\['upload',/.test(src.ui) && /\['create',/.test(src.ui) &&
    /'Channel info'/.test(src.ui) && /'Upload video'/.test(src.ui) && /'Create network'/.test(src.ui));
check('ui-no-direct-electron-api', !/require\(['"]electron['"]\)/.test(src.ui));
// The card title is now rendered as "Gmail / YouTube" followed by its own
// account-count badge, so matching the whole literal phrase is stale.
check('accounts-ui-card', /Gmail\s*\/\s*YouTube/i.test(src.accounts) &&
    /connectYouTubeAccount/.test(src.accounts) && /disconnectYouTubeAccount/.test(src.accounts));
check('css-scoped', /#view-ytchannels/.test(src.css) && /@media \(max-width: 720px\)/.test(src.css));

console.log('---');
console.log(`PASS ${pass}`);
console.log(`FAIL ${fail}`);
process.exit(fail ? 1 : 0);
