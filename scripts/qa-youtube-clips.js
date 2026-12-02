'use strict';
/**
 * ROUND 66 / R66-7 — real Electron UI harness for the YouTube source-clips
 * workflow. Every window.electronAPI method is stubbed in an isolated,
 * runtime-generated preload (no real IPC, no app data, no network).
 *
 * Run: env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron scripts/qa-youtube-clips.js
 */
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-r66-clips-ui-'));
const OUT = path.join(ROOT, 'screenshots', 'after', 'youtube-clips');
const PRELOAD = path.join(TMP, 'qa-preload.js');
fs.mkdirSync(path.join(TMP, 'userdata'), { recursive: true });
fs.mkdirSync(path.join(TMP, 'settings'), { recursive: true });
fs.mkdirSync(OUT, { recursive: true });
process.env.VIDPULSE_SETTINGS_DIR = path.join(TMP, 'settings');
app.setPath('userData', path.join(TMP, 'userdata'));

const CLIP_TITLE = 'Seven Secret Signals Found Beneath The Frozen Arctic Ocean Tonight';
const CLIP_DESCRIPTION = 'A research team mapped an unexpected ridge under the ice.\nDivers recovered samples that change the accepted timeline.';
const CLIP_PATH = path.join(TMP, 'clip-store', 'clip-001.mp4');
const STORAGE = path.join(TMP, 'clip-store');
const SOURCE_URL = 'https://www.youtube.com/@phdotnet888/videos';

// Every method exposed by the real preload gets a deterministic stub; the
// YouTube Channels, clip and job methods below are then overridden explicitly.
const preloadSource = fs.readFileSync(path.join(ROOT, 'preload.js'), 'utf8');
const methodNames = [];
const methodRe = /^\s{4}([A-Za-z_$][\w$]*)\s*(?::|\()/gm;
let match;
while ((match = methodRe.exec(preloadSource))) methodNames.push(match[1]);

const generatedPreload = `'use strict';
const { contextBridge } = require('electron');
const names = ${JSON.stringify(methodNames)};
const calls = {};
const payloads = {};
const state = {
  sourceUrl: '', storagePath: '', remaining: 3, total: 3, privacy: 'public',
  currentVideo: null, picks: 0, duplicate: false
};
const record = (name, payload) => {
  calls[name] = (calls[name] || 0) + 1;
  payloads[name] = payload === undefined ? null : payload;
};
const ok = (extra) => Object.assign({ ok: true }, extra || {});
const fail = (code, error) => ({ ok: false, code, error });
const api = {};
names.forEach((name) => { api[name] = async () => ok({}); });
Object.assign(api, {
  getAppVersion: async () => '1.1.54',
  getInstallInfo: async () => ok({ version: '1.1.54' }),
  getSystemInfo: async () => ok({}),
  getConfig: async () => ok({}),
  getAuth: async () => null,
  getLicense: async () => null,
  getDeviceId: async () => 'qa-device',
  localOfflineSession: async () => ({ token: 'qa-token', user: { email: 'creator@gmail.com' } }),
  localLicenseCheck: async () => ok({}),
  otaStatus: async () => ok({}),
  otaCheck: async () => ok({}),
  antigravityStatus: async () => ok({ online: false, accounts: [], models: [], settings: {} }),
  flowAccountsList: async () => ok({ accounts: [] }),
  tiktokAccountsList: async () => ok({ accounts: [] }),
  gvidsAccountsList: async () => ok({ accounts: [] }),
  // Non-clip startup code reads these before the channels view renders. The
  // generic ok({}) stub omits the arrays their callers spread/map, which
  // produced two "Cannot read properties of undefined (reading 'map')" errors.
  avatarsList: async () => ok({ avatars: [] }),
  listEdgeVoices: async () => [],
  tiktokVoices: async () => ok({ voices: [] }),
  gvidsVoices: async () => ok({ voices: [] }),
  imagePresetsList: async () => ok({ presets: [] }),
  videoSettingsGet: async () => ok({ settings: { resolution: '1080p', fps: '30', kbps: 6000 } }),
  visualProviderPrefsGet: async () => ok({ bing: true, google: true }),
  listJobs: async () => [
    { id: 'vp_done', title: 'Finished video', status: 'completed', videoPath: 'C:/tmp/video.mp4' }
  ],
  autopilotState: async () => ok({ state: { channels: [], jobs: [], history: [], daily: [] } }),
  youtubeQueue: async () => ok({ items: [] }),
  youtubeStatus: async () => ok({ destinations: [] }),
  ytcAccounts: async () => ok({ accounts: [{
    id: 'gmail-1', name: 'Gmail 1', email: 'creator@gmail.com', connected: true,
    authMode: 'network', channelCount: 1, sessionConnected: true
  }] }),
  ytcChannels: async () => ok({ channels: [{
    id: 'UCabcdefghijklmnopqrstuv', name: 'Northstar Studio', handle: '@northstar', source: 'network'
  }], info: null }),
  ytcUploads: async () => ok({ uploads: [] }),
  ytcSessionStatus: async () => ok({ email: 'creator@gmail.com', connected: true, authMode: 'network' }),
  ytcInfo: async () => ok({ channel: { id: 'UCabcdefghijklmnopqrstuv', title: 'Northstar Studio' } }),
  ytcClipsState: async () => ok({
    sourceUrl: state.sourceUrl, storagePath: state.storagePath,
    remaining: state.remaining, total: state.total, privacy: state.privacy,
    currentVideo: state.currentVideo, lastError: null
  }),
  ytcClipsSourceSave: async (payload) => {
    const url = String((payload && payload.url) || '').trim();
    if (!/^https:\\/\\/www\\.youtube\\.com\\/(@[A-Za-z0-9._-]{3,30}|channel\\/UC[A-Za-z0-9_-]{22})\\/videos\\/?$/.test(url)) {
      return fail('invalid-source-url', 'Use a YouTube channel videos URL.');
    }
    state.sourceUrl = url;
    state.storagePath = ${JSON.stringify(STORAGE)};
    return ok({ sourceUrl: state.sourceUrl, storagePath: state.storagePath });
  },
  ytcClipsPick: async () => {
    if (!state.sourceUrl) return fail('no-source-url', 'Save a source URL first.');
    state.picks += 1;
    state.remaining = Math.max(0, state.remaining - 1);
    // BUG-1616: each pick must return distinct metadata so a post-upload
    // stale-title regression can be observed by the harness.
    var n = state.picks;
    var title = n === 1 ? ${JSON.stringify(CLIP_TITLE)}
      : ('QA Generated Clip ' + n + ' With A Distinct High CTR Headline');
    var description = n === 1 ? ${JSON.stringify(CLIP_DESCRIPTION)}
      : ('Context line for clip ' + n + '.\\nOutcome line for clip ' + n + '.');
    var videoPath = n === 1 ? ${JSON.stringify(CLIP_PATH)}
      : (${JSON.stringify(path.join(STORAGE, 'clip-'))} + String(n).padStart(3, '0') + '.mp4');
    return ok({
      clipId: 'clip-' + String(n).padStart(3, '0'),
      videoPath: videoPath, duration: 210,
      sourceVideoId: 'vid-qa', sourceTitle: 'Ocean Robotics Field Notes',
      title: title, description: description,
      remaining: state.remaining
    });
  },
  ytcClipsPrefsSave: async (payload) => {
    const privacy = String((payload && payload.privacy) || '');
    if (!['public', 'unlisted', 'private'].includes(privacy)) return fail('invalid-privacy', 'Invalid privacy value.');
    state.privacy = privacy;
    return ok({ privacy });
  },
  ytcNetworkUpload: async () => {
    if (state.duplicate) return fail('duplicate-upload', 'This exact file was already uploaded from another clip, Gmail or channel.');
    return ok({ videoId: 'qa-video-id', upload: { url: 'https://www.youtube.com/watch?v=qa-video-id' } });
  },
  openFolder: async () => ok({ opened: true })
});
const wrapped = {};
Object.keys(api).forEach((name) => {
  wrapped[name] = (...args) => {
    record(name, args[0]);
    return api[name](...args);
  };
});
contextBridge.exposeInMainWorld('electronAPI', wrapped);
contextBridge.exposeInMainWorld('__qa', {
  calls: () => JSON.parse(JSON.stringify(calls)),
  payloads: () => JSON.parse(JSON.stringify(payloads)),
  state: () => JSON.parse(JSON.stringify(state)),
  setDuplicate: (value) => { state.duplicate = !!value; }
});
`;
fs.writeFileSync(PRELOAD, generatedPreload, 'utf8');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let pass = 0;
let fail = 0;
const consoleErrors = [];
function check(name, ok, detail) {
    if (ok) { pass++; console.log('PASS ' + name); }
    else { fail++; console.log('FAIL ' + name + (detail ? ' — ' + detail : '')); }
}
async function js(win, code) { return win.webContents.executeJavaScript(code, true); }
async function click(win, selector) {
    return js(win, `(function(){var e=document.querySelector(${JSON.stringify(selector)});if(!e)return false;e.click();return true;})()`);
}
async function waitFor(win, expression, tries) {
    for (let i = 0; i < (tries || 50); i++) {
        if (await js(win, expression)) return true;
        await sleep(120);
    }
    return false;
}
async function shot(win, name) {
    await sleep(400);
    const file = path.join(OUT, `${name}.png`);
    fs.writeFileSync(file, (await win.webContents.capturePage()).toPNG());
    console.log('SHOT ' + file);
    return file;
}
async function overflow(win) {
    // Scope to the view under test: the global top-bar license CTA has a
    // pre-existing 23px overflow at 375px and is outside R66's file ownership.
    return js(win, `(function(){
      var v=document.getElementById('view-ytchannels');
      var d=document.documentElement,b=document.body;
      return {
        view: v ? v.scrollWidth - v.clientWidth : -1,
        doc: d.scrollWidth - d.clientWidth,
        body: b.scrollWidth - b.clientWidth
      };
    })()`);
}

app.whenReady().then(async () => {
    const win = new BrowserWindow({
        width: 1440, height: 1000, show: false,
        webPreferences: {
            preload: PRELOAD, nodeIntegration: false, contextIsolation: true, sandbox: true
        }
    });
    win.webContents.on('console-message', (event, level, message) => {
        if (level === 3) {
            const text = String(message).slice(0, 240);
            consoleErrors.push(text);
            console.log('CONSOLE_ERROR ' + text);
        }
    });
    await win.loadFile(path.join(ROOT, 'src', 'app', 'index.html'), { hash: 'ytchannels' });
    const ready = await waitFor(win, `!!(window.__qa && window.YouTubeChannelsUI && document.querySelector('#ytc-root'))`);
    check('electron-ui-ready', ready);
    await js(win, `window.showView('ytchannels'); true`);
    const viewReady = await waitFor(win, `!!document.querySelector('#view-ytchannels #ytc-root .ytc-tabs')`);
    check('show-view-ytchannels', viewReady);
    check('sidebar-active', await js(win, `!!document.querySelector('.sidebar-item.active[onclick*="ytchannels"]')`));

    check('count-only-ui', await js(win, `!!document.getElementById('ytc-clips-remaining') &&
        !document.querySelector('[class*="clip-list"], [id*="clip-list"], [data-ytc-clip-id]')`));
    check('remaining-count-visible', await js(win,
        `document.getElementById('ytc-clips-remaining').textContent.includes('3')`));
    check('source-url-input-present', await js(win, `!!document.getElementById('ytc-clips-source-url')`));
    const callsBefore = await js(win, `__qa.calls()`);
    check('listjobs-stubbed', await js(win, `typeof window.electronAPI.listJobs === 'function'`) && !!callsBefore.listJobs,
        JSON.stringify(Object.keys(callsBefore)));

    await js(win, `(function(){var i=document.getElementById('ytc-clips-source-url');i.value=${JSON.stringify(SOURCE_URL)};i.dispatchEvent(new Event('input',{bubbles:true}));return true;})()`);
    await click(win, '[data-ytc-action="clips-source-save"]');
    const saved = await waitFor(win, `__qa.calls().ytcClipsSourceSave === 1`);
    check('source-save-called', saved);
    const sourcePayload = await js(win, `__qa.payloads().ytcClipsSourceSave`);
    check('source-save-payload', !!sourcePayload && sourcePayload.url === SOURCE_URL, JSON.stringify(sourcePayload));
    check('source-save-reflected-in-ui', await js(win,
        `document.getElementById('ytc-clips-source-url').value === ${JSON.stringify(SOURCE_URL)}`));
    check('source-save-metadata', await js(win, `document.body.innerText.includes(${JSON.stringify(STORAGE)})`), STORAGE);

    await click(win, '[data-ytc-action="clips-storage-reveal"]');
    await waitFor(win, `__qa.calls().openFolder === 1`);
    const folderPayload = await js(win, `__qa.payloads().openFolder`);
    check('storage-reveal-clicked', await js(win, `__qa.calls().openFolder`) === 1, String(folderPayload));
    check('storage-reveal-path', folderPayload === STORAGE, String(folderPayload));

    await click(win, '[data-ytc-tab="upload"]');
    await waitFor(win, `__qa.calls().ytcClipsPick === 1`);
    check('auto-pick-on-upload-tab', await js(win, `__qa.calls().ytcClipsPick`) === 1);
    check('upload-is-network-panel', await js(win, `!!document.getElementById('ytc-network-video') && !!document.getElementById('ytc-network-upload-title')`));
    check('auto-pick-fills-path', await js(win,
        `document.getElementById('ytc-network-video').value === ${JSON.stringify(CLIP_PATH)}`),
        await js(win, `document.getElementById('ytc-network-video').value`));
    check('auto-pick-fills-title', await js(win,
        `document.getElementById('ytc-network-upload-title').value === ${JSON.stringify(CLIP_TITLE)}`),
        await js(win, `document.getElementById('ytc-network-upload-title').value`));
    check('auto-pick-fills-description', await js(win,
        `document.getElementById('ytc-network-upload-description').value.indexOf('research team') >= 0`));
    check('auto-pick-count-decrements', await js(win,
        `document.getElementById('ytc-clips-remaining').textContent.includes('2')`),
        await js(win, `document.getElementById('ytc-clips-remaining').textContent`));
    check('privacy-default-public', await js(win,
        `document.getElementById('ytc-network-upload-privacy').value === 'public'`));

    await js(win, `(function(){var t=document.getElementById('ytc-network-upload-title');t.value='QA Edited Title';t.dispatchEvent(new Event('input',{bubbles:true}));return true;})()`);
    await click(win, '[data-ytc-tab="info"]');
    await sleep(150);
    await click(win, '[data-ytc-tab="upload"]');
    await sleep(200);
    check('edited-title-retained-across-rerender', await js(win,
        `document.getElementById('ytc-network-upload-title').value === 'QA Edited Title'`),
        await js(win, `document.getElementById('ytc-network-upload-title').value`));
    check('no-extra-auto-pick-after-rerender', await js(win, `__qa.calls().ytcClipsPick`) === 1);

    await js(win, `__qa.setDuplicate(true); true`);
    await click(win, '[data-ytc-action="network-upload"]');
    await waitFor(win, `__qa.calls().ytcNetworkUpload === 1`);
    await waitFor(win, `!!document.querySelector('.ytc-alert.ytc-error') &&
        /already uploaded|duplicate/i.test(document.querySelector('.ytc-alert.ytc-error').textContent)`);
    check('duplicate-error-displayed', await js(win, `!!document.querySelector('.ytc-alert.ytc-error') &&
        /already uploaded|duplicate/i.test(document.querySelector('.ytc-alert.ytc-error').textContent)`),
        await js(win, `document.querySelector('.ytc-alert') ? document.querySelector('.ytc-alert').textContent : 'no-alert'`));
    await js(win, `__qa.setDuplicate(false); true`);
    await click(win, '[data-ytc-action="network-upload"]');
    await waitFor(win, `__qa.calls().ytcNetworkUpload === 2`);
    const uploadPayload = await js(win, `__qa.payloads().ytcNetworkUpload`);
    check('upload-payload-includes-clip-id', !!uploadPayload && uploadPayload.clipId === 'clip-001', JSON.stringify(uploadPayload));
    check('upload-payload-includes-title', !!uploadPayload && uploadPayload.title === 'QA Edited Title', JSON.stringify(uploadPayload && uploadPayload.title));

    // BUG-1616: the next auto-pick must receive clip #2's own metadata, not
    // the edited title/description left behind by clip #1.
    await waitFor(win, `__qa.calls().ytcClipsPick === 2`);
    const secondTitle = 'QA Generated Clip 2 With A Distinct High CTR Headline';
    const nextFields = await js(win, `({
      title: document.getElementById('ytc-network-upload-title').value,
      description: document.getElementById('ytc-network-upload-description').value,
      path: document.getElementById('ytc-network-video').value,
      remaining: document.getElementById('ytc-clips-remaining').textContent
    })`);
    check('post-upload-next-clip-uses-new-metadata',
        !!nextFields && nextFields.title === secondTitle &&
        /Outcome line for clip 2/.test(nextFields.description || '') &&
        /clip-002/.test(nextFields.path || ''),
        JSON.stringify(nextFields));
    check('post-upload-remaining-decremented', !!nextFields && /1/.test(nextFields.remaining || ''), JSON.stringify(nextFields && nextFields.remaining));

    for (const width of [1440, 768, 375]) {
        await win.setBounds({ x: 0, y: 0, width, height: width === 375 ? 900 : 1000 });
        await js(win, `window.showView('ytchannels'); true`);
        await sleep(350);
        const dims = await overflow(win);
        check(`no-horizontal-overflow-${width}`, dims.view <= 2, JSON.stringify(dims));
        if (dims.view > 2) {
            const offenders = await js(win, `(function(){
              var w=document.documentElement.clientWidth;
              return Array.from(document.querySelectorAll('body *')).filter(function(e){
                var s=getComputedStyle(e); if(s.display==='none'||s.visibility==='hidden') return false;
                var r=e.getBoundingClientRect(); return r.width>0 && r.right>w+2;
              }).slice(0,8).map(function(e){var r=e.getBoundingClientRect();return (e.tagName+'#'+e.id+'.'+String(e.className).slice(0,60)+'@'+Math.round(r.right));});
            })()`);
            console.log('OVERFLOW_OFFENDERS ' + JSON.stringify(offenders));
        }
        await shot(win, `youtube-clips-${width}`);
    }
    const shotFiles = fs.readdirSync(OUT).filter((f) => /^youtube-clips-(1440|768|375)\.png$/.test(f));
    check('screenshots-captured', shotFiles.length === 3, shotFiles.join(','));
    check('no-console-errors', consoleErrors.length === 0, consoleErrors.join(' | '));

    console.log('---');
    console.log(`PASS ${pass} / FAIL ${fail}`);
    win.destroy();
    app.exit(fail ? 1 : 0);
}).catch((e) => {
    console.error('QA ERROR ' + (e && e.stack || e));
    app.exit(1);
});
