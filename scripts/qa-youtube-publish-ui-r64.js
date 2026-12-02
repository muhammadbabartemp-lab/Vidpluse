'use strict';
/**
 * ROUND 64 — YouTube Publishing renderer reproduction harness.
 *
 *   node scripts/qa-youtube-publish-ui-r64.js
 *
 * Loads the REAL src/app/assets/js/youtube-publishing.js in jsdom with stubbed
 * IPC. No Electron, no network, no credentials. Every check is a user-visible
 * behaviour of the left-side "YouTube Publishing" pane.
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { JSDOM } = require('jsdom');

const ROOT = path.resolve(__dirname, '..');
const SRC = fs.readFileSync(path.join(ROOT, 'src', 'app', 'assets', 'js', 'youtube-publishing.js'), 'utf8');

let passCount = 0;
let failCount = 0;
function pass(name, detail) { passCount++; console.log('PASS ' + name + (detail ? ' — ' + detail : '')); }
function fail(name, detail) { failCount++; console.log('FAIL ' + name + ' — ' + detail); }
function check(name, ok, detail) { if (ok) pass(name, detail); else fail(name, detail); }

const tick = async (n) => {
    for (let i = 0; i < (n || 6); i++) {
        await new Promise((resolve) => setImmediate(resolve));
    }
};

function makeFixture(options) {
    const opts = options || {};
    const dom = new JSDOM('<!doctype html><html><body><div id="view-youtube"><div id="yt-root"></div></div></body></html>', {
        url: 'https://local.test/',
        runScripts: 'outside-only',
        pretendToBeVisual: true
    });
    const w = dom.window;
    const d = w.document;
    const calls = [];
    const toasts = [];
    const progressCallbacks = [];
    const state = {
        destinations: opts.destinations || [
            { id: 'default', name: 'Main', connected: true, email: 'main@example.test', settings: { visibility: 'private', categoryId: '22', defaultTags: 'alpha' } },
            { id: 'dest-b', name: 'Second', connected: true, email: 'second@example.test', settings: { visibility: 'unlisted', categoryId: '10', defaultTags: 'bravo' } }
        ],
        queue: opts.queue || [],
        jobs: opts.jobs || [{ id: 'job-1', title: 'Finished video', status: 'completed', videoPath: 'C:/Videos/finished.mp4' }],
        failQueue: !!opts.failQueue,
        failJobs: !!opts.failJobs,
        failStatus: !!opts.failStatus,
        disconnected: opts.disconnected !== undefined ? opts.disconnected : true,
        testUploadResult: opts.testUploadResult || null,
        publishResult: opts.publishResult || null,
        clientError: opts.clientError || null
    };

    w.lucide = { createIcons() {} };
    w.Toast = {
        success: (m) => toasts.push(['success', String(m)]),
        error: (m) => toasts.push(['error', String(m)]),
        info: (m) => toasts.push(['info', String(m)]),
        warning: (m) => toasts.push(['warning', String(m)])
    };
    w.confirm = () => true;
    try {
        Object.defineProperty(w.navigator, 'clipboard', {
            configurable: true,
            value: { writeText: async () => {} }
        });
    } catch (e) { /* jsdom clipboard is already writable */ }

    const api = {
        youtubeStatus: async () => {
            calls.push(['youtubeStatus', {}]);
            if (state.failStatus) throw new Error('status IPC failed');
            return { ok: true, enabled: true, ready: true, destinations: state.destinations, queueCounts: { total: state.queue.length } };
        },
        youtubeQueue: async () => {
            calls.push(['youtubeQueue', {}]);
            if (state.failQueue) throw new Error('queue IPC failed');
            return { ok: true, items: state.queue };
        },
        listJobs: async () => {
            calls.push(['listJobs', {}]);
            if (state.failJobs) throw new Error('jobs IPC failed');
            return { ok: true, jobs: state.jobs };
        },
        youtubeSaveClient: async (payload) => {
            calls.push(['youtubeSaveClient', payload]);
            if (state.clientError) throw state.clientError;
            return { ok: true, configured: true };
        },
        youtubeOAuthStart: async (payload) => {
            calls.push(['youtubeOAuthStart', payload]);
            return { ok: true, authUrl: 'https://accounts.google.com/o/oauth2/v2/auth?state=old', state: 'old-state' };
        },
        youtubeOAuthComplete: async (payload) => {
            calls.push(['youtubeOAuthComplete', payload]);
            return { ok: true };
        },
        openExternal: async () => ({ ok: true }),
        youtubeSaveDestination: async (payload) => { calls.push(['youtubeSaveDestination', payload]); return { ok: true }; },
        youtubeDisconnect: async (payload) => {
            calls.push(['youtubeDisconnect', payload]);
            return { ok: true, disconnected: state.disconnected };
        },
        youtubeTestUpload: async (payload) => {
            calls.push(['youtubeTestUpload', payload]);
            return state.testUploadResult || {
                ok: true,
                upload: { youtubeUrl: 'https://www.youtube.com/watch?v=VIDEO123', privacyStatus: payload.metadata.visibility }
            };
        },
        youtubePublish: async (payload) => {
            calls.push(['youtubePublish', payload]);
            return state.publishResult || { ok: true, queueItem: { id: 'new-1', state: 'queued' } };
        },
        youtubeQueueAction: async (payload) => { calls.push(['youtubeQueueAction', payload]); return { ok: true }; },
        onYoutubeProgress: (cb) => { progressCallbacks.push(cb); return () => {}; }
    };
    w.electronAPI = api;

    w.eval(SRC);
    if (w.YouTubePublishUI && typeof w.YouTubePublishUI.init === 'function') w.YouTubePublishUI.init();

    const lastCall = (name) => {
        for (let i = calls.length - 1; i >= 0; i--) if (calls[i][0] === name) return calls[i][1];
        return null;
    };
    const click = (selector, root) => {
        const el = (root || d).querySelector(selector);
        if (!el) throw new Error('missing control: ' + selector);
        el.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
        return el;
    };
    return { dom, w, d, api, calls, toasts, progressCallbacks, state, lastCall, click };
}

async function run() {
    console.log('--- R64 YouTube Publishing renderer repro ---');

    // 1. "Test upload (private by default)" must never publish publicly.
    {
        const f = makeFixture();
        await f.w.YouTubePublishUI.load();
        await tick();
        f.d.getElementById('yt-job-id').value = 'job-1';
        f.d.getElementById('yt-title').value = 'Private test';
        f.d.getElementById('yt-visibility').value = 'public';
        f.click('[data-yt-action="test-upload"]');
        await tick();
        const payload = f.lastCall('youtubeTestUpload');
        check('test-upload-forces-private', !!payload && payload.metadata.visibility === 'private',
            payload ? 'sent visibility=' + payload.metadata.visibility : 'no upload call');
    }

    // 1b. Saved destination defaults must be applied when the pane opens.
    {
        const f = makeFixture({ destinations: [{ id: 'default', name: 'Main', connected: true, settings: { visibility: 'public', categoryId: '10', defaultTags: 'alpha' } }] });
        await f.w.YouTubePublishUI.load();
        await tick();
        check('saved-destination-defaults-applied',
            f.d.getElementById('yt-visibility').value === 'public' && f.d.getElementById('yt-category').value === '10',
            'visibility=' + f.d.getElementById('yt-visibility').value + ' category=' + f.d.getElementById('yt-category').value);
    }

    // 2. Failed queue rows must show the engine's error reason.
    {
        const f = makeFixture({ queue: [{ id: 'q1', jobId: 'job-1', title: 'Bad upload', destinationId: 'default', state: 'failed', progress: 42, error: 'Quota exceeded for this account', createdAt: new Date().toISOString() }] });
        await f.w.YouTubePublishUI.load();
        await tick();
        const text = f.d.getElementById('yt-queue').textContent;
        check('failed-row-shows-error', text.includes('Quota exceeded for this account'), 'queue row text: ' + text.slice(0, 220));
    }

    // 2b. A live progress event with an error must appear without a manual refresh.
    {
        const f = makeFixture({ queue: [{ id: 'q1', jobId: 'job-1', title: 'Live job', destinationId: 'default', state: 'queued', progress: 0, scheduledAt: null, createdAt: new Date().toISOString() }] });
        await f.w.YouTubePublishUI.load();
        await tick();
        f.progressCallbacks[0]({ id: 'q1', state: 'failed', error: 'Quota exceeded live' });
        const text = f.d.getElementById('yt-queue').textContent;
        check('live-progress-shows-error', text.includes('Quota exceeded live'), 'queue row text: ' + text.slice(0, 220));
    }

    // 3. "Start" on a scheduled row must actually run it now.
    {
        const future = new Date(Date.now() + 60 * 60 * 1000).toISOString();
        const f = makeFixture({ queue: [{ id: 'q1', jobId: 'job-1', title: 'Later', destinationId: 'default', state: 'scheduled', progress: 0, scheduledAt: future, createdAt: new Date().toISOString() }] });
        await f.w.YouTubePublishUI.load();
        await tick();
        f.click('[data-yt-action="q-start"][data-yt-id="q1"]');
        await tick();
        const payload = f.lastCall('youtubeQueueAction');
        check('scheduled-run-now-clears-schedule', !!payload && payload.patch && payload.patch.scheduledAt === null,
            payload ? JSON.stringify(payload) : 'no queue action');
    }

    // 4. Reload must respect the selected destination and preserve an explicit visibility choice.
    {
        const f = makeFixture();
        await f.w.YouTubePublishUI.load();
        await tick();
        const dest = f.d.getElementById('yt-publish-dest');
        dest.value = 'dest-b';
        dest.dispatchEvent(new f.w.Event('change', { bubbles: true }));
        f.d.getElementById('yt-visibility').value = 'public';
        f.d.getElementById('yt-tags').value = '';
        await f.w.YouTubePublishUI.load();
        await tick();
        check('visibility-survives-reload', f.d.getElementById('yt-visibility').value === 'public',
            'got ' + f.d.getElementById('yt-visibility').value);
        check('defaults-use-selected-destination', f.d.getElementById('yt-tags').value === 'bravo',
            'got ' + f.d.getElementById('yt-tags').value);
    }

    // 5. Job-list failure must not be reported as "no videos rendered".
    {
        const f = makeFixture({ failJobs: true });
        await f.w.YouTubePublishUI.load();
        await tick();
        const hint = f.d.getElementById('yt-job-hint').textContent;
        check('job-load-error-is-honest', /could not load/i.test(hint), 'hint: ' + hint);
    }

    // 6. Queue failure must not be reported as an empty queue.
    {
        const f = makeFixture({ failQueue: true });
        await f.w.YouTubePublishUI.load();
        await tick();
        const text = f.d.getElementById('yt-queue').textContent;
        check('queue-load-error-is-honest', /could not load/i.test(text), 'queue text: ' + text.slice(0, 200));
        check('queue-error-count-is-honest', f.d.getElementById('yt-queue-counts').textContent === 'Unavailable',
            'counts: ' + f.d.getElementById('yt-queue-counts').textContent);
    }

    // 7. Queueing success must survive the automatic refresh.
    {
        const f = makeFixture();
        await f.w.YouTubePublishUI.load();
        await tick();
        f.d.getElementById('yt-job-id').value = 'job-1';
        f.d.getElementById('yt-title').value = 'Queued video';
        f.click('[data-yt-action="queue-publish"]');
        await tick(10);
        const status = f.d.getElementById('yt-status').textContent;
        check('success-message-survives-refresh', /queued/i.test(status), 'status: ' + status);
    }

    // 7b. A failed post-publish refresh must not be replaced by stale success.
    {
        const f = makeFixture({ failStatus: true });
        await f.w.YouTubePublishUI.load();
        await tick();
        f.d.getElementById('yt-job-id').value = 'job-1';
        f.d.getElementById('yt-title').value = 'Queued but refresh failed';
        f.click('[data-yt-action="queue-publish"]');
        await tick(10);
        const status = f.d.getElementById('yt-status');
        check('publish-does-not-hide-refresh-failure', status.classList.contains('is-error') && !/queued/i.test(status.textContent),
            'status=' + status.textContent + ' class=' + status.className);
    }

    // 8. Disconnect with no account must not announce a disconnect that did not happen.
    {
        const f = makeFixture({ disconnected: false });
        await f.w.YouTubePublishUI.load();
        await tick();
        f.click('[data-yt-action="disconnect-dest"][data-yt-id="default"]');
        await tick();
        const bad = f.toasts.some((t) => /disconnected/i.test(t[1]));
        check('disconnect-feedback-is-truthful', !bad, 'toasts: ' + JSON.stringify(f.toasts));
    }

    // 9. OAuth modal must be fresh, labelled, and dismissible with Escape.
    {
        const f = makeFixture();
        await f.w.YouTubePublishUI.load();
        await tick();
        const trigger = f.d.querySelector('[data-yt-action="open-oauth"]');
        trigger.focus();
        f.click('[data-yt-action="open-oauth"]');
        check('oauth-focus-enters-dialog', f.d.activeElement && f.d.activeElement.id === 'yt-client-json',
            'active=' + (f.d.activeElement && f.d.activeElement.id));
        f.d.getElementById('yt-auth-url').value = 'https://accounts.google.com/stale';
        f.d.getElementById('yt-auth-state').value = 'stale-state';
        f.d.getElementById('yt-auth-code').value = 'stale-code';
        f.click('[data-yt-action="close-oauth"]');
        f.click('[data-yt-action="open-oauth"]');
        const modal = f.d.getElementById('yt-oauth-modal');
        check('oauth-fields-fresh-on-open', !f.d.getElementById('yt-auth-url').value && !f.d.getElementById('yt-auth-state').value && !f.d.getElementById('yt-auth-code').value,
            JSON.stringify({ url: f.d.getElementById('yt-auth-url').value, state: f.d.getElementById('yt-auth-state').value, code: f.d.getElementById('yt-auth-code').value }));
        check('oauth-modal-labelled', modal.getAttribute('role') === 'dialog' && modal.getAttribute('aria-modal') === 'true',
            'role=' + modal.getAttribute('role') + ' aria-modal=' + modal.getAttribute('aria-modal'));
        f.d.dispatchEvent(new f.w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        check('oauth-escape-closes', modal.classList.contains('hidden'), 'hidden=' + modal.classList.contains('hidden'));
        check('oauth-focus-restored', f.d.activeElement === trigger, 'active=' + (f.d.activeElement && f.d.activeElement.getAttribute('data-yt-action')));
    }

    // 10. Error text must be escaped exactly once, not shown as HTML entities.
    {
        const f = makeFixture({ clientError: { error: 'Can\'t save "client"' } });
        await f.w.YouTubePublishUI.load();
        await tick();
        f.click('[data-yt-action="open-oauth"]');
        f.d.getElementById('yt-client-json').value = '{}';
        f.click('[data-yt-action="save-client"]');
        await tick();
        const status = f.d.getElementById('yt-oauth-status').textContent;
        check('error-text-not-double-escaped', status.includes('Can\'t save "client"') && !status.includes('&#'),
            'status: ' + status);
    }

    // 11. A load failure must clear the previous upload link.
    {
        const f = makeFixture();
        await f.w.YouTubePublishUI.load();
        await tick();
        f.d.getElementById('yt-job-id').value = 'job-1';
        f.d.getElementById('yt-title').value = 'One upload';
        f.click('[data-yt-action="test-upload"]');
        await tick();
        check('setup-link-created', f.d.getElementById('yt-last-link').textContent.includes('View uploaded video'), 'link present');
        f.state.failStatus = true;
        await f.w.YouTubePublishUI.load();
        await tick();
        check('load-error-clears-stale-link', f.d.getElementById('yt-last-link').textContent.trim() === '',
            'link: ' + f.d.getElementById('yt-last-link').textContent);
    }

    // 12. Progress events must reach the publishing pane even when a Chrome window is focused.
    {
        const mainSrc = fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8');
        const start = mainSrc.indexOf('function sendRound9Event(channel, data) {');
        const end = mainSrc.indexOf('\nfunction initRound9()', start);
        if (start < 0 || end < 0) throw new Error('sendRound9Event not found in main.js');
        const source = mainSrc.slice(start, end);
        const sent = [];
        const makeWindow = (name) => ({
            isDestroyed: () => false,
            webContents: { send: (channel, data) => sent.push([name, channel]) }
        });
        const mainWin = makeWindow('main');
        const chromeWin = makeWindow('chrome');
        vm.runInNewContext(source + '\nsendRound9Event("youtube-progress", {id:"x"});sendRound9Event("ytc-event", {id:"y"});', {
            BrowserWindow: { getFocusedWindow: () => chromeWin, getAllWindows: () => [chromeWin, mainWin] },
            mainWindow: mainWin
        });
        check('progress-events-reach-main-window',
            sent.some((s) => s[0] === 'main' && s[1] === 'youtube-progress') &&
            !sent.some((s) => s[0] === 'main' && s[1] === 'ytc-event'),
            'sent=' + JSON.stringify(sent));
    }

    console.log('--- R64 renderer repro summary: PASS ' + passCount + ' / FAIL ' + failCount + ' ---');
    process.exitCode = failCount ? 1 : 0;
}

run().catch((err) => {
    console.error('HARNESS ERROR', err && err.stack ? err.stack : err);
    process.exitCode = 2;
});
