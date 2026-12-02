/* Real-Electron QA for the left-sidebar Analytics view only.
 * Boots the real renderer/preload, seeds state + jobs + upload queue, opens
 * Analytics, drives Refresh and the error/retry path, captures 1440/768/375.
 *
 * env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron scripts/qa-channel-analytics.js
 */
'use strict';
const { app, BrowserWindow, ipcMain } = require('electron');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-analytics-qa-'));
fs.mkdirSync(path.join(TMP, 'settings'), { recursive: true });
process.env.VIDPULSE_SETTINGS_DIR = path.join(TMP, 'settings');
app.setPath('userData', path.join(TMP, 'userdata'));
const OUT = process.env.ANALYTICS_QA_DIR || path.join(ROOT, 'screenshots', 'after', 'analytics-r63');
fs.mkdirSync(OUT, { recursive: true });

const mk = require(path.join(ROOT, 'ota', 'master-keys.js'));
mk.hook(app);

const now = new Date();
const iso = (offsetDays) => new Date(now.getTime() - offsetDays * 86400000).toISOString();
const seededState = {
  schemaVersion: 1,
  channels: [{
    id: 'ch-parent', name: 'Analytics QA', handle: '@analyticsqa', status: 'complete',
    research: [{ videos: [{ id: 'v1' }, { id: 'v2' }, { id: 'v3' }] }],
    ideas: [{ id: 'i1' }, { id: 'i2' }],
    children: [{ id: 'ch-child', name: 'Analytics QA Kids', status: 'complete', research: [], ideas: [] }]
  }],
  history: [{
    id: 'run-1', status: 'done', startedAt: iso(1), finishedAt: iso(1),
    jobs: 7, finished: 6, queued: 1, channelIds: ['ch-parent', 'ch-child']
  }, {
    id: 'run-2', status: 'done', startedAt: iso(3), finishedAt: iso(3),
    jobs: 99, finished: 99, queued: 0, channelIds: ['ch-parent']
  }],
  daily: [
    { date: iso(1).slice(0, 10), status: 'done', jobs: 5, finished: 4, queued: 2, at: iso(1) },
    { date: iso(3).slice(0, 10), status: 'done', jobs: 88, finished: 88, queued: 0, at: iso(3) }
  ],
  // Real autopilot job records carry channelId; jobQueue summaries do not.
  jobs: [
    { id: 'j1', channelId: 'ch-parent', title: 'Today done' },
    { id: 'j2', channelId: 'ch-child', title: 'Today running' },
    { id: 'j3', channelId: 'ch-parent', title: 'Today failed' },
    { id: 'j4', channelId: 'ch-parent', title: 'Older done' }
  ]
};
fs.writeFileSync(path.join(TMP, 'settings', 'autopilot-state.json'), JSON.stringify(seededState));

const jobs = [
  { id: 'j1', title: 'Today done', status: 'completed', createdAt: iso(0), updatedAt: iso(0) },
  { id: 'j2', title: 'Today running', status: 'running', createdAt: iso(0), updatedAt: iso(0) },
  { id: 'j3', title: 'Today failed', status: 'failed', createdAt: iso(0), updatedAt: iso(0) },
  { id: 'j4', title: 'Older done', status: 'completed', createdAt: iso(4), updatedAt: iso(4) }
];
const queueRows = [
  { id: 'q1', title: 'Public upload', channelId: 'ch-parent', state: 'done', metadata: { visibility: 'public' }, createdAt: iso(0), error: null },
  { id: 'q2', title: 'Private upload', channelId: 'ch-parent', state: 'done', metadata: { visibility: 'private' }, createdAt: iso(0), error: null },
  { id: 'q3', title: 'Unlisted upload', channelId: 'ch-child', state: 'done', metadata: { visibility: 'unlisted' }, createdAt: iso(0), error: null },
  { id: 'q4', title: 'Scheduled upload', channelId: 'ch-parent', state: 'scheduled', scheduledAt: iso(-1), metadata: { visibility: 'public' }, createdAt: iso(0), error: null },
  { id: 'q5', title: 'Waiting upload', channelId: 'ch-parent', state: 'queued', metadata: { visibility: 'private' }, createdAt: iso(0), error: null },
  { id: 'q6', title: 'Uploading now', channelId: 'ch-child', state: 'uploading', metadata: { visibility: 'private' }, createdAt: iso(0), error: null },
  { id: 'q7', title: 'Broken upload', channelId: 'ch-parent', state: 'failed', metadata: { visibility: 'private' }, createdAt: iso(0), error: 'HTTP 500' },
  { id: 'q8', title: 'Cancelled upload', channelId: 'ch-parent', state: 'cancelled', metadata: { visibility: 'private' }, createdAt: iso(0), error: null }
];

// Distinct timestamps so newest-first ordering is actually exercised.
queueRows.forEach((r, i) => { r.createdAt = iso(-i * 0.01); });

let queueFails = false;
const stubs = {
  'get-license': async () => null, 'get-auth': async () => null,
  'save-auth': async () => true, 'clear-auth': async () => true,
  'save-license': async () => true, 'clear-license': async () => true,
  'get-device-id': async () => 'analytics-qa-device',
  'local-license-activate': async () => ({ success: false, message: 'qa' }),
  'local-license-check': async () => ({ success: false, valid: false, message: 'qa' }),
  'local-offline-session': async () => mk.offlineSession('analytics-qa-device'),
  'ota-status': async () => ({ base: '1.1.52', running: '1.1.52', pending: null, ready: null, bad: [], localOnly: true }),
  'ota-check': async () => ({ status: 'local-only' }), 'ota-restart': async () => ({ ok: false, localOnly: true }),
  'get-install-info': async () => ({}), 'get-app-version': async () => '1.1.52',
  'get-config': async () => ({}), 'set-config': async () => ({}), 'get-system-info': async () => ({}),
  'list-edge-voices': async () => ({ voices: [] }), 'edge-voices': async () => [],
  'tiktok-voices': async () => ({ voices: [] }), 'gvids-voices': async () => ({ voices: [] }),
  'image-presets-list': async () => ({ ok: true, presets: [] }),
  'caption-style': async () => null, 'caption-style-previews': async () => [],
  'flow-status': async () => ({ connected: false, message: 'qa' }), 'flow-accounts-list': async () => [],
  'antigravity-status': async () => ({ accounts: [] }), 'antigravity-accounts': async () => [],
  'tiktok-accounts-list': async () => [], 'gvids-accounts-list': async () => [],
  'avatars-list': async () => [], 'niches-list': async () => [],
  'media-search': async () => ({ results: [] }), 'open-external': async () => true,
  'character-lock-image-get': async () => ({ ok: false }),
  'video-settings-get': async () => ({ ok: true, settings: {} }),
  'visual-provider-prefs-get': async () => ({ ok: true, schemaVersion: 2, bing: true, google: true }),
  'jobs-list': async () => jobs,
  'autopilot-state': async () => ({ ok: true, state: seededState }),
  'youtube-status': async () => ({
    ok: true, enabled: true, ready: true, destinations: [],
    // Deliberately distinct from queueRows.length so a product that reads
    // queue.length instead of the authoritative total cannot pass.
    queueCounts: { queued: 1, scheduled: 1, uploading: 1, done: 3, failed: 1, cancelled: 1, total: 11 }
  }),
  'youtube-queue': async () => {
    if (queueFails) return { ok: false, error: 'queue service unavailable' };
    return { ok: true, items: queueRows };
  }
};
Object.entries(stubs).forEach(([key, fn]) => ipcMain.handle(key, fn));

const RUN_STARTED = new Date().toISOString();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function bounded(promise, ms, label) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(label + ' timed out')), ms); })
  ]).finally(() => clearTimeout(timer));
}
// Disable motion so screenshots and hit tests see the settled DOM. Do not force
// opacity/visibility: that would hide real rendering defects from the gate.
const ANIM_OFF = `(function(){var s=document.createElement('style');s.textContent='*,*::before,*::after{animation:none!important;transition:none!important;scroll-behavior:auto!important}';document.head.appendChild(s);return true;})()`;
let pass = 0, fail = 0;
const failures = [], consoleErrors = [];
function check(name, cond, detail) {
  if (cond) { pass++; return; }
  fail++; failures.push(name); console.log('FAIL ' + name + (detail ? ' :: ' + detail : ''));
}

async function boot(width, height) {
  const win = new BrowserWindow({
    width, height, show: true, skipTaskbar: true,
    webPreferences: {
      preload: path.join(ROOT, 'preload.js'), nodeIntegration: false,
      contextIsolation: true, sandbox: true, webSecurity: true
    }
  });
  await win.setContentSize(width, height);
  win.webContents.on('console-message', (e, level, message) => {
    const m = String(message);
    if (level >= 3 && !/\[Avatars\]/.test(m)) consoleErrors.push(m);
  });
  await win.loadFile(path.join(ROOT, 'src', 'app', 'index.html'), { hash: 'analytics' });
  for (let i = 0; i < 80; i++) {
    const ready = await win.webContents.executeJavaScript(
      '!!(window.ChannelAnalytics && document.querySelector("#analytics-root .an-root"))', true).catch(() => false);
    if (ready) break;
    await sleep(120);
  }
  await win.webContents.executeJavaScript(ANIM_OFF, true);
  await sleep(200);
  return win;
}

function probe() {
  return `(() => {
    const qa=s=>[...document.querySelectorAll(s)];
    const stat=n=>{const e=qa('.an-stat').find(x=>x.querySelector('span')&&x.querySelector('span').textContent.trim()===n);return e?e.querySelector('strong').textContent.trim():null;};
    const tables=qa('.an-table').map(t=>({heads:[...t.querySelectorAll('th')].map(h=>h.textContent.trim()),rows:[...t.querySelectorAll('tbody tr')].map(r=>[...r.querySelectorAll('td')].map(c=>c.textContent.trim()))}));
    return {stats:{channels:stat('Channels added'),today:stat('Videos today'),completed:stat('Completed today'),published:stat('Published'),unlisted:stat('Unlisted'),private:stat('Private'),waiting:stat('Waiting'),failed:stat('Failed')},
      tables, svgCount:document.querySelectorAll('#analytics-root svg').length,
      scrollers:qa('.an-table-wrap[tabindex="0"]').length,
      hit:(()=>{const out={};for(const action of ['refresh','open-autopilot']){const b=qa('[data-analytics-action='+action+']')[0];
        if(!b){out[action]=false;continue;}const r=b.getBoundingClientRect();
        const t=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
        out[action]=!!(t&&(t===b||b.contains(t)));}return out;})(),
      refreshTop:(()=>{const b=qa('[data-analytics-action=refresh]')[0];return b?Math.round(b.getBoundingClientRect().top):-1;})(),
      titleTop:(()=>{const e=qa('#analytics-root .an-title')[0];return e?Math.round(e.getBoundingClientRect().top):-1;})(),
      overflow:(document.documentElement.scrollWidth-document.documentElement.clientWidth),
      view:getComputedStyle(document.getElementById('view-analytics')).display};
  })()`;
}

async function shot(win, name) {
  await win.webContents.executeJavaScript(`(function(){document.body.dataset.anFrame='${Date.now()}-${name}';return true;})()`, true);
  // Motion is already disabled; never wait on requestAnimationFrame here —
  // an unfocused Electron window can throttle it forever.
  await sleep(250);
  let buf = null;
  try {
    const dbg = win.webContents.debugger;
    if (!dbg.isAttached()) dbg.attach('1.3');
    await bounded(dbg.sendCommand('Page.enable'), 10000, 'Page.enable');
    const s = await bounded(dbg.sendCommand('Page.captureScreenshot', {
      format: 'png', fromSurface: true, captureBeyondViewport: false
    }), 15000, 'Page.captureScreenshot');
    buf = Buffer.from(s.data, 'base64');
  } catch (_) { /* fall back */ }
  if (!buf) buf = (await bounded(win.webContents.capturePage(), 15000, 'capturePage')).toPNG();
  fs.writeFileSync(path.join(OUT, name + '.png'), buf);
  return {
    name,
    hash: crypto.createHash('sha256').update(buf).digest('hex'),
    width: buf.readUInt32BE(16), height: buf.readUInt32BE(20)
  };
}

async function main() {
  await app.whenReady();
  const win = await boot(1440, 1000);
  const shots = [];
  const p = await win.webContents.executeJavaScript(probe(), true);
  console.log('ANALYTICS_STATS ' + JSON.stringify(p.stats));
  check('view is visible', p.view !== 'none', p.view);
  check('channels count', p.stats.channels === '2', p.stats.channels);
  check('videos today', p.stats.today === '3', p.stats.today);
  check('completed today', p.stats.completed === '1', p.stats.completed);
  check('published is public-only', p.stats.published === '1', p.stats.published);
  check('unlisted separate', p.stats.unlisted === '1', p.stats.unlisted);
  check('private done uploads counted', p.stats.private === '1', p.stats.private);
  check('waiting includes scheduled/queued/uploading', p.stats.waiting === '3', p.stats.waiting);
  check('failed includes cancelled and failed job', p.stats.failed === '3', p.stats.failed);
  check('run history numeric jobs', p.tables[1].rows[0][2] === '7', JSON.stringify(p.tables[1].rows[0]));
  check('daily numeric jobs', p.tables[2].rows[0][3] === '5', JSON.stringify(p.tables[2].rows[0]));
  check('daily numeric queued', p.tables[2].rows[0][4] === '2', JSON.stringify(p.tables[2].rows[0]));
  check('newest history first', p.tables[1].rows[0][2] === '7' && p.tables[1].rows[1][2] === '99');
  check('queue total from status, not row count', /^11 rows$/.test(await win.webContents.executeJavaScript(
    `(()=>{const h=[...document.querySelectorAll('.an-subhead')].find(e=>e.querySelector('h3')&&e.querySelector('h3').textContent.trim()==='YouTube queue');
      const s=h&&h.querySelector('span');return s?s.textContent.trim():'';})()`, true)));
  check('lucide icons rendered', p.svgCount === 10, String(p.svgCount));
  check('all four tables keyboard scrollable', p.scrollers === 4, String(p.scrollers));
  check('no horizontal overflow', p.overflow <= 0, String(p.overflow));
  check('refresh button is hit-testable', p.hit.refresh === true, JSON.stringify(p.hit));
  check('autopilot button is hit-testable', p.hit['open-autopilot'] === true, JSON.stringify(p.hit));
  check('desktop actions clear the sticky header', p.refreshTop >= 60, String(p.refreshTop));
  check('desktop title clears the sticky header', p.titleTop >= 60, String(p.titleTop));
  check('queue table is newest first', p.tables[3].rows[0][0] === 'Cancelled upload',
    JSON.stringify(p.tables[3].rows[0]));
  shots.push(await shot(win, 'analytics_desktop'));
  check('desktop screenshot is exactly 1440x1000',
    shots[0].width === 1440 && shots[0].height === 1000,
    shots[0].width + 'x' + shots[0].height);

  // Refresh keeps the same truthful data and re-renders icons.
  const before = p.svgCount;
  await win.webContents.executeJavaScript('(function(){document.querySelector("[data-analytics-action=refresh]").click();return true;})()', true);
  await sleep(500);
  const after = await win.webContents.executeJavaScript(probe(), true);
  check('refresh restores the dashboard with the same icon set',
    after.stats.published === '1' && after.stats.completed === '1' && after.svgCount === before,
    JSON.stringify({ stats: after.stats, before, after: after.svgCount }));

  // Rejected IPC shows a real error and Retry restores the dashboard.
  queueFails = true;
  await win.webContents.executeJavaScript('(function(){document.querySelector("[data-analytics-action=refresh]").click();return true;})()', true);
  await sleep(400);
  const errText = await win.webContents.executeJavaScript(
    '(()=>{var e=document.querySelector(".an-error");return e?e.textContent:"";})()', true);
  check('IPC failure shows error', /queue service unavailable/.test(errText), errText.slice(0, 120));
  check('IPC failure hides spinner', !(await win.webContents.executeJavaScript('!!document.querySelector(".an-loading")', true)));
  shots.push(await shot(win, 'analytics_error'));
  queueFails = false;
  await win.webContents.executeJavaScript('(function(){var b=document.querySelector(".an-error [data-analytics-action=refresh]");if(b)b.click();return true;})()', true);
  await sleep(400);
  const retried = await win.webContents.executeJavaScript(probe(), true);
  check('retry restores real dashboard data',
    !!(retried.stats.published === '1' && retried.stats.completed === '1' && retried.stats.failed === '3' && retried.svgCount === 10),
    JSON.stringify(retried.stats));

  check('no renderer console errors in full flow', consoleErrors.length === 0, consoleErrors.join(' | '));
  for (const vp of [{ name: 'tablet', width: 768, height: 1000 }, { name: 'mobile', width: 375, height: 900 }]) {
    const w = await boot(vp.width, vp.height);
    const mm = await w.webContents.executeJavaScript(probe(), true);
    check(vp.name + ' stats present', mm.stats.published === '1', JSON.stringify(mm.stats));
    check(vp.name + ' no horizontal overflow', mm.overflow <= 0, String(mm.overflow));
    check(vp.name + ' title clears the sticky header', mm.titleTop >= 60, String(mm.titleTop));
    const s = await shot(w, 'analytics_' + vp.name);
    shots.push(s);
    check(vp.name + ' screenshot is exactly ' + vp.width + 'x' + vp.height,
      s.width === vp.width && s.height === vp.height, s.width + 'x' + s.height);
    check(vp.name + ' no console errors', consoleErrors.length === 0, consoleErrors.join(' | '));
    w.close();
  }

  const evidence = {
    startedAt: RUN_STARTED, stats: p.stats, tables: p.tables,
    screenshots: shots,
    pass, fail, failures, consoleErrors, finishedAt: new Date().toISOString()
  };
  fs.writeFileSync(path.join(OUT, 'evidence.json'), JSON.stringify(evidence, null, 2));
  console.log('Analytics Electron gate: pass=' + pass + ' fail=' + fail);
  console.log('Evidence: ' + path.join(OUT, 'evidence.json'));
  win.close();
  process.exitCode = fail ? 1 : 0;
}

main().catch((e) => { console.error('Analytics Electron harness crashed:', e); process.exitCode = 1; });
