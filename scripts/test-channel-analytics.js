/* Regression contract for the left-sidebar Analytics view only.
 * Boots channel-analytics.js in jsdom with controlled IPC responses.
 *
 *   node scripts/test-channel-analytics.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const ROOT = path.resolve(__dirname, '..');
const SOURCE = fs.readFileSync(path.join(ROOT, 'src/app/assets/js/channel-analytics.js'), 'utf8');
const CSS = fs.readFileSync(path.join(ROOT, 'src/app/assets/css/autopilot-home.css'), 'utf8');
const HTML = fs.readFileSync(path.join(ROOT, 'src/app/index.html'), 'utf8');

let pass = 0;
let fail = 0;
function ok(name, cond, detail) {
  if (cond) { pass += 1; return; }
  fail += 1;
  console.log('FAIL ' + name + (detail === undefined ? '' : ' :: ' + detail));
}
function tick() { return new Promise((r) => setImmediate(r)); }
function deferred() {
  let resolve, reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

function state(name) {
  return {
    channels: [{
      id: 'ch-1', name, status: 'complete',
      research: [{ videos: [{ id: 'v1', title: 'One' }, { id: 'v2', title: 'Two' }] }],
      ideas: [{ id: 'i1' }, { id: 'i2' }, { id: 'i3' }]
    }],
    history: [{ status: 'done', startedAt: '2026-11-01T10:00:00.000Z', finishedAt: '2026-11-01T11:00:00.000Z', jobs: 7, channelIds: ['ch-1', 'ch-2'] }],
    daily: [{ date: '2026-11-01', status: 'done', jobs: 5, queued: 2, finished: 3, at: '2026-11-01T11:00:00.000Z' }]
  };
}
function queue(rows) { return { ok: true, items: rows }; }
function row(id, st, visibility, extra) {
  return Object.assign({
    id, title: id, channelId: 'ch-1', state: st,
    metadata: visibility === undefined ? {} : { visibility },
    createdAt: '2026-12-01T10:00:00.000Z', error: null
  }, extra || {});
}
function normalApi(overrides) {
  const base = {
    autopilotState: async () => ({ ok: true, state: state('Alpha') }),
    // jobQueue.summary() does not add channelId; per-channel job attribution
    // comes from autopilot state.jobs, which does carry it.
    listJobs: async () => [{
      id: 'j1', title: 'Job one', status: 'completed',
      createdAt: new Date().toISOString(), updatedAt: new Date().toISOString()
    }],
    // The table caps 25 rows while the header must show the authoritative total.
    youtubeStatus: async () => ({ ok: true, queueCounts: { total: 26, queued: 1, uploading: 0, done: 2, failed: 0 } }),
    youtubeQueue: async () => queue([
      row('a', 'done', 'public'), row('b', 'done', 'private'),
      row('c', 'done', 'unlisted'), row('d', 'queued', 'private')
    ])
  };
  return Object.assign(base, overrides || {});
}
function boot(api) {
  const dom = new JSDOM('<!doctype html><html><body><div id="view-analytics"><div id="analytics-root"></div></div></body></html>',
    { runScripts: 'outside-only', url: 'http://localhost/' });
  const { window } = dom;
  window.electronAPI = api;
  window.lucide = { createIcons() { this.calls = (this.calls || 0) + 1; } };
  window.showView = function (view) { window.lastView = view; };
  window.eval(SOURCE);
  return { window, host: window.document.getElementById('analytics-root') };
}
function statValue(html, label) {
  const re = new RegExp('<span>' + label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '</span></div><strong>([^<]*)</strong>');
  const m = html.match(re);
  return m ? m[1] : null;
}
async function rendered(api) {
  const b = boot(api);
  await b.window.ChannelAnalytics.load();
  return b;
}

(async () => {
  const unhandled = [];
  process.on('unhandledRejection', (e) => unhandled.push(String(e && e.message || e)));

  // 1. Real history/daily counts are numbers, not arrays.
  {
    const b = await rendered(normalApi());
    const host = b.host;
    const html = host.innerHTML;
    const tables = [...host.querySelectorAll('.an-table')];
    const cells = (i) => [...tables[i].querySelectorAll('tbody tr td')].map((td) => td.textContent.trim());
    ok('run history shows real numeric job count', cells(1)[2] === '7', cells(1).join('|'));
    ok('daily history shows real numeric job count', cells(2)[3] === '5', cells(2).join('|'));
    ok('daily history shows real numeric queued count', cells(2)[4] === '2', cells(2).join('|'));
    ok('private done uploads are counted', statValue(html, 'Private') === '1',
      'got ' + statValue(html, 'Private'));
    ok('daily history admits multiple runs per date', /latest 20 runs/.test(html),
      (html.match(/latest 20 [^<]+/) || ['none'])[0]);
  }

  // 1b. Terminal job stats use the day the terminal state was written.
  {
    const yesterday = new Date(Date.now() - 86400000).toISOString();
    const todayIso = new Date().toISOString();
    const api = normalApi({ listJobs: async () => [
      { id: 'old-created-done', title: 'Done today', status: 'completed', createdAt: yesterday, updatedAt: todayIso },
      { id: 'new-created-running', title: 'Still running', status: 'running', createdAt: todayIso, updatedAt: todayIso },
      { id: 'old-created-failed', title: 'Failed today', status: 'failed', createdAt: yesterday, updatedAt: todayIso }
    ] });
    const { host } = await rendered(api);
    const html = host.innerHTML;
    ok('completed today uses completion time, not creation time',
      statValue(html, 'Videos today') === '1' && statValue(html, 'Completed today') === '1',
      'today=' + statValue(html, 'Videos today') + ' completed=' + statValue(html, 'Completed today'));
    ok('failed today uses failure time, not creation time', statValue(html, 'Failed') === '1',
      'failed=' + statValue(html, 'Failed'));
  }

  // 2. Published means public only; missing visibility must not mean public.
  {
    const { host } = await rendered(normalApi());
    ok('published counts only public done rows', statValue(host.innerHTML, 'Published') === '1',
      'got ' + statValue(host.innerHTML, 'Published'));
    ok('unlisted still counted separately', statValue(host.innerHTML, 'Unlisted') === '1');
  }
  {
    const api = normalApi({ youtubeQueue: async () => queue([row('n', 'done', undefined)]) });
    const { host } = await rendered(api);
    ok('missing visibility is not counted as public', statValue(host.innerHTML, 'Published') === '0',
      'got ' + statValue(host.innerHTML, 'Published'));
    ok('missing visibility is counted as private', statValue(host.innerHTML, 'Private') === '1');
  }
  {
    const api = normalApi({ youtubeQueue: async () => queue([
      row('s', 'done', 'public', { scheduledAt: new Date(Date.now() + 86400000).toISOString() })
    ]) });
    const { host } = await rendered(api);
    ok('future scheduled upload is forced private',
      statValue(host.innerHTML, 'Published') === '0' && statValue(host.innerHTML, 'Private') === '1',
      'pub=' + statValue(host.innerHTML, 'Published') + ' private=' + statValue(host.innerHTML, 'Private'));
  }
  {
    const api = normalApi({ youtubeQueue: async () => queue([
      row('p', 'done', 'public', { scheduledAt: '2026-11-01T00:00:00.000Z' })
    ]) });
    const { host } = await rendered(api);
    ok('past scheduled upload keeps saved public visibility',
      statValue(host.innerHTML, 'Published') === '1' && statValue(host.innerHTML, 'Private') === '0',
      'pub=' + statValue(host.innerHTML, 'Published') + ' private=' + statValue(host.innerHTML, 'Private'));
  }

  // 3. Failed IPC / ok:false must surface an error instead of zeroed success.
  {
    const api = normalApi({ youtubeQueue: async () => { throw new Error('queue unavailable'); } });
    const b = boot(api);
    let threw = false;
    try { await b.window.ChannelAnalytics.load(); } catch (e) { threw = true; }
    await tick();
    ok('rejected IPC does not throw out of load()', !threw);
    ok('rejected IPC has no unhandled rejection', unhandled.length === 0, unhandled.join('|'));
    ok('rejected IPC renders the real reason',
      /an-error/.test(b.host.innerHTML) && /queue unavailable/.test(b.host.innerHTML),
      b.host.innerHTML.slice(0, 160));
    ok('rejected IPC does not leave the spinner', !/an-loading/.test(b.host.innerHTML));
  }
  {
    const api = normalApi({ autopilotState: async () => ({ ok: false, error: 'state unavailable' }) });
    const { host } = await rendered(api);
    ok('ok:false renders the real error', /state unavailable/i.test(host.innerHTML), host.innerHTML.slice(0, 160));
  }
  {
    const api = normalApi({ youtubeQueue: async () => ({ ok: false, error: 'queue unavailable' }) });
    const { host } = await rendered(api);
    ok('youtubeQueue ok:false renders the real error', /queue unavailable/.test(host.innerHTML),
      host.innerHTML.slice(0, 160));
  }

  // 4. Out-of-order loads must not overwrite fresher data.
  {
    const first = deferred();
    let call = 0;
    const api = normalApi({
      autopilotState: () => { call += 1; return call === 1 ? first.promise : Promise.resolve({ ok: true, state: state('Fresh') }); }
    });
    const b = boot(api);
    const slow = b.window.ChannelAnalytics.load();
    const fast = b.window.ChannelAnalytics.load();
    await fast;
    await tick();
    first.resolve({ ok: true, state: state('Stale') });
    await slow;
    await tick();
    ok('late stale response does not overwrite fresh render', /Fresh/.test(b.host.innerHTML) && !/Stale/.test(b.host.innerHTML),
      b.host.innerHTML.slice(0, 160));
  }
  {
    const first = deferred();
    let call = 0;
    const api = normalApi({
      youtubeQueue: () => {
        call += 1;
        return call === 1 ? first.promise : queue([row('fresh', 'done', 'public')]);
      }
    });
    const b = boot(api);
    const slow = b.window.ChannelAnalytics.load();
    const fast = b.window.ChannelAnalytics.load();
    await fast;
    await tick();
    first.resolve({ ok: false, error: 'stale queue failure' });
    await slow;
    await tick();
    ok('late stale error does not overwrite fresh render',
      /fresh/.test(b.host.innerHTML) && !/stale queue failure/.test(b.host.innerHTML) && !/an-error/.test(b.host.innerHTML),
      b.host.innerHTML.slice(0, 160));
  }

  // 5. Refresh must re-create its icon and expose a retry affordance.
  {
    const b = await rendered(normalApi());
    const before = b.window.lucide.calls || 0;
    const btn = b.host.querySelector('[data-analytics-action="refresh"]');
    ok('refresh button exists', !!btn);
    btn.click();
    await tick();
    ok('refresh renders loading icons', (b.window.lucide.calls || 0) > before,
      'before=' + before + ' after=' + (b.window.lucide.calls || 0));
    for (let i = 0; i < 10 && !/an-root/.test(b.host.innerHTML); i++) await tick();
    ok('refresh restores real data', statValue(b.host.innerHTML, 'Published') === '1',
      b.host.innerHTML.slice(0, 120));
  }

  // 6. Queue count comes from the canonical status field.
  {
    const { host } = await rendered(normalApi());
    ok('queue rows use authoritative queueCounts.total even when the table caps rows',
      />26 rows</.test(host.innerHTML),
      (host.innerHTML.match(/\d+ rows/) || ['none'])[0]);
  }

  // 7. Accessibility / CSS contracts.
  {
    const { host } = await rendered(normalApi());
    const heads = [...host.querySelectorAll('th')];
    ok('table headers exist and all have column scope',
      heads.length >= 12 && heads.every((h) => h.getAttribute('scope') === 'col'),
      'count=' + heads.length);
    const pending = deferred();
    const loading = boot(normalApi({ youtubeQueue: () => pending.promise }));
    const loadingPromise = loading.window.ChannelAnalytics.load();
    await tick();
    ok('loading region is announced', /class="an-loading"[^>]*role="status"/.test(loading.host.innerHTML),
      loading.host.innerHTML.slice(0, 120));
    pending.resolve(queue([]));
    await loadingPromise;
    const labels = [...loading.host.querySelectorAll('.an-table-wrap')].map((e) => e.getAttribute('aria-label'));
    ok('table regions have unique names', new Set(labels).size === labels.length && labels.length === 4,
      JSON.stringify(labels));
  }
  ok('analytics view clears the sticky header at every width',
    /#view-analytics\s*\{[^}]*padding:\s*72px 24px 24px/.test(CSS),
    (CSS.match(/#view-analytics\s*\{[^}]*\}/) || ['none'])[0]);
  ok('an-subhead has a CSS rule', /\n\.an-subhead[\s,{]/.test(CSS));
  ok('an-btn has a hover rule', /\.an-btn:hover/.test(CSS));
  ok('analytics module missing shows a fallback in index.html',
    /if \(name === 'analytics'\)[\s\S]{0,800}an-error[\s\S]{0,400}ChannelAnalytics/.test(HTML));
  const start = HTML.indexOf("if (name === 'analytics') {");
  let branch = null;
  if (start >= 0) {
    let depth = 0;
    for (let i = start; i < HTML.length; i++) {
      if (HTML[i] === '{') depth += 1;
      else if (HTML[i] === '}' && --depth === 0) { branch = HTML.slice(start, i + 1); break; }
    }
  }
  const fallbackDom = new JSDOM('<div id="analytics-root"></div>', { runScripts: 'outside-only' });
  fallbackDom.window.eval('var name="analytics"; ' + (branch || ''));
  ok('executed missing-module fallback renders a visible error',
    /an-error/.test(fallbackDom.window.document.getElementById('analytics-root').innerHTML));

  // 8. Per-channel attribution must use real sources and admit unknowns.
  {
    const seeded = state('Alpha');
    seeded.channels[0].children = [{ id: 'ch-2', name: 'Child' }];
    seeded.jobs = [
      { id: 'aj1', channelId: 'ch-1', title: 'A', createdAt: '2026-12-01T10:00:00.000Z' },
      { id: 'aj2', channelId: 'ch-1', title: 'B', createdAt: '2026-12-01T10:00:00.000Z' },
      { id: 'aj2', channelId: 'ch-1', title: 'B duplicate', createdAt: '2026-12-01T10:00:00.000Z' },
      { id: 'aj3', channelId: 'ch-1', title: 'C', createdAt: '2026-12-01T10:00:00.000Z' }
    ];
    const qrows = [
      Object.assign(row('u1', 'done', 'public'), { channelId: '', metadata: { visibility: 'public', channelId: 'ch-1' } }),
      Object.assign(row('u2', 'done', 'public'), { channelId: 'ch-1' }),
      Object.assign(row('u3', 'done', 'public'), { channelId: '', metadata: { visibility: 'public' }, destinationId: 'd1' })
    ];
    const api = normalApi({
      autopilotState: async () => ({ ok: true, state: seeded }),
      youtubeQueue: async () => queue(qrows),
      youtubeStatus: async () => ({
        ok: true, destinations: [{ id: 'd1', settings: { channelId: 'ch-2' } }], queueCounts: { total: 3 }
      })
    });
    const b = await rendered(api);
    const rows = [...b.host.querySelectorAll('.an-table')[0].querySelectorAll('tbody tr')]
      .map((tr) => [...tr.querySelectorAll('td')].map((td) => td.textContent.trim()));
    ok('per-channel jobs count both sources and dedupe by id', rows[0][4] === '3', JSON.stringify(rows[0]));
    ok('per-channel uploads accept metadata.channelId', rows[0][5] === '2', JSON.stringify(rows[0]));
    ok('per-channel uploads accept destination settings channelId', rows[1][5] === '1', JSON.stringify(rows[1]));
  }
  {
    const api = normalApi({ youtubeQueue: async () => queue([
      Object.assign(row('x', 'done', 'public'), { channelId: '' })
    ]) });
    const { host } = await rendered(api);
    const subhead = host.querySelector('.an-subhead span').textContent;
    ok('unattributed uploads are admitted, not shown as zero', /1 unattributed uploads/.test(subhead), subhead);
  }
  {
    const api = normalApi({ youtubeQueue: async () => queue([
      Object.assign(row('gone', 'done', 'public'), { channelId: 'deleted-or-unknown' })
    ]) });
    const { host } = await rendered(api);
    const subhead = host.querySelector('.an-subhead span').textContent;
    ok('done uploads linked to deleted/unknown channels are not silently dropped',
      /1 unattributed uploads/.test(subhead), subhead);
  }
  {
    const api = normalApi({ youtubeStatus: async () => ({ ok: false, error: 'status unavailable' }) });
    const { host } = await rendered(api);
    ok('youtubeStatus ok:false surfaces the real error', /status unavailable/.test(host.innerHTML), host.innerHTML.slice(0, 120));
  }
  {
    const api = normalApi();
    delete api.youtubeQueue;
    const { host } = await rendered(api);
    ok('missing IPC handler surfaces an error', /YouTube queue is unavailable/.test(host.innerHTML), host.innerHTML.slice(0, 120));
  }
  ok('no unhandled rejections across the whole suite', unhandled.length === 0, unhandled.join('|'));

  console.log('Analytics gate: pass=' + pass + ' fail=' + fail);
  process.exitCode = fail ? 1 : 0;
})().catch((e) => { console.error('Analytics harness crashed:', e); process.exitCode = 1; });
