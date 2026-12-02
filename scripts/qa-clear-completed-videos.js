'use strict';
/**
 * Clear-completed QA harness (offline, real Electron).
 *
 * Run from anywhere:
 *   env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron scripts/qa-clear-completed-videos.js
 *
 * Covers: the job queue bulk removal + jobs.json persistence, the My Videos
 * button in the real renderer (only completed cards disappear), cancel path,
 * and the browser-only localStorage history fallback.
 */
if (process.env.ELECTRON_RUN_AS_NODE) delete process.env.ELECTRON_RUN_AS_NODE;

const { app, BrowserWindow, ipcMain, session } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-clear-completed-'));
app.setPath('userData', path.join(TMP, 'userdata'));

let pass = 0, fail = 0;
const checks = [];
const consoleErrors = [];
function check(label, ok, detail) {
    checks.push({ label, ok: !!ok, detail: detail === undefined ? null : detail });
    if (ok) { pass++; console.log('PASS ' + label); }
    else { fail++; console.log('FAIL ' + label + (detail !== undefined ? ' :: ' + JSON.stringify(detail).slice(0, 400) : '')); }
}

// ---------------------------------------------------------------- queue level
const queue = require(path.join(ROOT, 'src', 'engine', 'jobQueue'));
const config = require(path.join(ROOT, 'config'));
const originalJobs = queue.jobs;
const originalStorePath = queue.storePath;
const originalTemp = config.paths.temp;
// Point the real deleteWorkDir() at an isolated temp tree so the QA exercises
// the production cleanup path without ever touching a real job work folder.
const qaTemp = path.join(TMP, 'temp');
const qaWorkDir = path.join(qaTemp, 'qa-done-1');
fs.mkdirSync(qaWorkDir, { recursive: true });
fs.writeFileSync(path.join(qaWorkDir, 'voice.wav'), 'scratch audio');
config.paths.temp = qaTemp;
queue.storePath = path.join(TMP, 'jobs.json');
fs.writeFileSync(path.join(TMP, 'done1.mp4'), 'rendered video 1');
fs.writeFileSync(path.join(TMP, 'done2.mp4'), 'rendered video 2');
queue.jobs = [
    { id: 'qa-done-1', title: 'Done one', status: 'completed', task: 'render', videoPath: path.join(TMP, 'done1.mp4') },
    { id: 'qa-ready', title: 'Ready', status: 'ready', task: 'prepare' },
    { id: 'qa-done-2', title: 'Done two', status: 'completed', task: 'dub', videoPath: path.join(TMP, 'done2.mp4') },
    { id: 'qa-failed', title: 'Failed', status: 'failed', task: 'render' },
    { id: 'qa-running', title: 'Running', status: 'running', task: 'prepare' }
];
const removedIds = queue.removeCompleted();
check('queue reports both completed ids', removedIds.length === 2 && removedIds.includes('qa-done-1') && removedIds.includes('qa-done-2'), removedIds);
check('queue keeps ready/failed/running jobs', queue.jobs.map(j => j.id).join(',') === 'qa-ready,qa-failed,qa-running', queue.jobs.map(j => j.id));
check('completed video files are kept on disk', fs.existsSync(path.join(TMP, 'done1.mp4')) && fs.existsSync(path.join(TMP, 'done2.mp4')), null);
let persisted = [];
try { persisted = JSON.parse(fs.readFileSync(queue.storePath, 'utf8')).map(j => j.id); } catch (e) {}
check('jobs.json persisted without completed jobs', persisted.join(',') === 'qa-ready,qa-failed,qa-running', persisted);
check('second clear is a no-op', queue.removeCompleted().length === 0 && queue.jobs.length === 3, queue.jobs.length);
queue.jobs = originalJobs;
queue.storePath = originalStorePath;
config.paths.temp = originalTemp;

// ------------------------------------------------------------------ renderer
const mainSrc = fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8');
const channels = [...new Set([...mainSrc.matchAll(/ipcMain\.handle\(['"]([^'"]+)['"]/g)].map(m => m[1]))];
const stubs = {};
for (const channel of channels) stubs[channel] = async () => ({ ok: true });
for (const channel of channels) {
    if (/(?:list|voices|accounts|previews|history|items|channels|search)$/.test(channel)) stubs[channel] = async () => [];
}
Object.assign(stubs, {
    'get-license': async () => null,
    'get-auth': async () => null,
    'local-offline-session': async () => ({ token: 'offline' }),
    'get-device-id': async () => 'qa-clear-device',
    'get-system-info': async () => ({ cpuCores: 8, cores: 8, tier: 'medium', ffmpegAvailable: true, availableEncoders: ['libx264'], bestEncoder: 'libx264' }),
    'video-settings-get': async () => ({ ok: true, settings: { resolution: '720p', fps: 24, kbps: 4000, gpuEnabled: false } }),
    'groq-key-status': async () => ({ ok: true, configured: false, masked: '' }),
    'visual-provider-prefs-get': async () => ({ ok: true, bing: true, google: true, web: { bing: true, google: true }, stock_images: {}, stock_videos: {} }),
    'antigravity-status': async () => ({ ok: true, online: false, port: 8765, reason: 'offline', models: [], accounts: [] }),
    'ytc-accounts-get': async () => ({ ok: true, accounts: [] }),
    'autopilot-state': async () => ({ ok: true, state: { channels: [], jobs: [], history: [], daily: [] } })
});

const fixture = () => [
    { id: 'done-a', title: 'Completed alpha', status: 'completed', task: 'render', createdAt: new Date().toISOString(), aspectRatio: '16:9', videoPath: path.join(TMP, 'a.mp4') },
    { id: 'done-b', title: 'Completed beta', status: 'completed', task: 'dub', createdAt: new Date().toISOString(), aspectRatio: '16:9', videoPath: path.join(TMP, 'b.mp4') },
    { id: 'ready-c', title: 'Ready gamma', status: 'ready', task: 'prepare', createdAt: new Date().toISOString(), aspectRatio: '16:9' },
    { id: 'failed-d', title: 'Failed delta', status: 'failed', task: 'render', createdAt: new Date().toISOString(), aspectRatio: '16:9' },
    { id: 'running-e', title: 'Running epsilon', status: 'running', task: 'prepare', createdAt: new Date().toISOString(), aspectRatio: '16:9' }
];
let jobs = fixture();
let removeCalls = 0;
let win = null;
stubs['jobs-list'] = async () => jobs.map(j => ({ ...j }));
stubs['jobs-remove-completed'] = async () => {
    // Small delay so the UI's busy state is observable in the harness.
    await new Promise(r => setTimeout(r, 250));
    removeCalls++;
    const ids = jobs.filter(j => j.status === 'completed').map(j => j.id);
    jobs = jobs.filter(j => j.status !== 'completed');
    if (win && !win.isDestroyed()) win.webContents.send('jobs-update', jobs.map(j => ({ ...j })));
    return ids;
};
for (const [channel, fn] of Object.entries(stubs)) ipcMain.handle(channel, fn);

const sleep = (ms) => new Promise(r => setTimeout(r, ms));
async function js(code) { return win.webContents.executeJavaScript(code, true); }
async function waitFor(expr, tries = 80) {
    for (let i = 0; i < tries; i++) {
        try { if (await js(expr)) return true; } catch (_) {}
        await sleep(100);
    }
    return false;
}

async function capture() {
    return js(`(function(){
      var btn=document.getElementById('history-clear-completed');
      return {
        button: !!btn,
        buttonText: btn ? btn.textContent.replace(/\\s+/g,' ').trim() : null,
        disabled: btn ? btn.disabled : null,
        cards: [].map.call(document.querySelectorAll('#history-grid .video-card .video-title'), function(e){return e.textContent.trim();}),
        emptyHidden: document.getElementById('history-empty') ? document.getElementById('history-empty').classList.contains('hidden') : null,
        statuses: DesktopAdapter.jobs.map(function(j){return j.id+':'+j.status;}),
        bridge: typeof Dashboard.clearCompletedVideos === 'function'
      };
    })()`);
}

app.whenReady().then(async () => {
    await session.defaultSession.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*'] }, (details, cb) => cb({ cancel: true }));
    win = new BrowserWindow({
        width: 1280, height: 900, show: true,
        webPreferences: { preload: path.join(ROOT, 'preload.js'), nodeIntegration: false, contextIsolation: true, sandbox: true }
    });
    win.webContents.on('console-message', (e, level, msg) => {
        if (level === 3) {
            const text = String(msg).slice(0, 200);
            consoleErrors.push(text);
            console.log('CONSOLE_ERROR ' + text);
        }
    });
    const watchdog = setTimeout(() => { console.log('FAIL harness timeout'); app.exit(1); }, 90000);

    await win.loadFile(path.join(ROOT, 'src', 'app', 'index.html'));
    const booted = await waitFor(`typeof DesktopAdapter !== 'undefined' && DesktopAdapter.jobs.length === 5`, 100);
    check('renderer boots with five jobs', booted, booted ? null : await js(`typeof DesktopAdapter !== 'undefined' ? DesktopAdapter.jobs.length : 'no adapter'`));
    await js(`(function(){var s=document.createElement('style');s.textContent='*,*::before,*::after{animation:none!important;transition:none!important;opacity:1!important;visibility:visible!important}';document.head.appendChild(s);window.confirm=function(){return true};return true;})()`);
    await js(`window.showView('history'); true`);
    await sleep(250);

    const before = await capture();
    check('My Videos has a Clear completed button', before.button && /Clear completed/.test(before.buttonText || ''), before.buttonText);
    check('button is wired to Dashboard.clearCompletedVideos', before.bridge === true, before.bridge);
    check('button enabled while completed videos exist', before.disabled === false, before.disabled);
    check('My Videos shows only the two completed cards', before.cards.length === 2 && before.cards.join('|') === 'Completed alpha|Completed beta', before.cards);

    await js(`document.getElementById('history-clear-completed').click(); true`);
    const busy = await js(`(document.getElementById('history-clear-completed').textContent || '').indexOf('Clearing') !== -1`);
    check('button shows a busy state while clearing', busy, busy);
    const cleared = await waitFor(`DesktopAdapter.jobs.length === 3 && document.querySelectorAll('#history-grid .video-card').length === 0`, 60);
    check('click clears completed cards from My Videos', cleared, await capture());
    const after = await capture();
    check('only completed jobs were removed from the queue', after.statuses.join(',') === 'ready-c:ready,failed-d:failed,running-e:running', after.statuses);
    check('bulk IPC called exactly once', removeCalls === 1, removeCalls);
    check('button disables when nothing is completed', after.disabled === true, after.disabled);
    check('empty state is visible after clear', after.emptyHidden === false, after.emptyHidden);

    // Cancel path: repopulate and decline the confirmation.
    jobs = fixture();
    win.webContents.send('jobs-update', jobs.map(j => ({ ...j })));
    await waitFor(`DesktopAdapter.jobs.length === 5 && document.getElementById('history-clear-completed').disabled === false`, 60);
    await js(`window.confirm=function(){return false}; document.getElementById('history-clear-completed').click(); true`);
    await sleep(250);
    const cancelled = await capture();
    check('cancelling confirmation keeps every video', removeCalls === 1 && cancelled.cards.length === 2, { removeCalls, cards: cancelled.cards });

    // Accept path again after cancellation.
    await js(`window.confirm=function(){return true}; document.getElementById('history-clear-completed').click(); true`);
    await waitFor(`DesktopAdapter.jobs.length === 3`, 60);
    check('clear works again after a cancelled attempt', removeCalls === 2, removeCalls);

    // Browser-only localStorage fallback used by Dashboard when the desktop bridge is absent.
    const fallback = await js(`(async function(){
      localStorage.setItem('vidpulse_local_history', JSON.stringify({videos:[
        {id:'x',status:'completed',title:'X'},{id:'y',status:'failed',title:'Y'},{id:'z',status:'completed',title:'Z'}
      ],folders:[]}));
      var res = await window.localApiResponse('/api/history.php?action=clear_completed', {method:'POST', body:'{}'});
      return {removed:res.removed, ids:(res.videos||[]).map(function(v){return v.id;}),
              stored:JSON.parse(localStorage.getItem('vidpulse_local_history')).videos.map(function(v){return v.id;})};
    })()`);
    check('local history fallback removes both completed entries', fallback.removed === 2 && fallback.ids.join(',') === 'y' && fallback.stored.join(',') === 'y', fallback);

    // deleteWorkDir() defers cleanup by 3s; wait and verify the real path only
    // removed scratch work files, never the rendered MP4s.
    await sleep(3600);
    check('real cleanup removes only the work folder', !fs.existsSync(qaWorkDir), qaWorkDir);
    check('rendered MP4s survive real cleanup', fs.existsSync(path.join(TMP, 'done1.mp4')) && fs.existsSync(path.join(TMP, 'done2.mp4')), null);
    check('no renderer console errors', consoleErrors.length === 0, consoleErrors);

    fs.writeFileSync(path.join(TMP, 'evidence.json'), JSON.stringify({ pass, fail, checks }, null, 2));
    clearTimeout(watchdog);
    console.log('SUMMARY clear-completed pass=' + pass + ' fail=' + fail);
    app.exit(fail ? 1 : 0);
}).catch((e) => {
    console.error(e && e.stack ? e.stack : String(e));
    console.log('SUMMARY clear-completed pass=' + pass + ' fail=' + (fail + 1));
    app.exit(1);
});
