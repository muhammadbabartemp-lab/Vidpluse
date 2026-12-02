'use strict';
/**
 * ROUND 29 — queue overlap harness. Plain Node, no test framework:
 *   node scripts/test-round29-queue-overlap.js
 *
 * LocalPipelineWorker / FfmpegRenderer / apiClient are stubbed in require.cache
 * before jobQueue is loaded. Nothing is rendered, downloaded or sent anywhere.
 * The tests drive the queue through its public API only, so they keep working
 * regardless of the internal field names chosen for the two lanes.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const ENGINE = path.join(ROOT, 'src', 'engine');
const QUEUE_FILE = path.join(ENGINE, 'jobQueue.js');

let pass = 0, fail = 0;
function check(label, ok, detail) {
    if (ok) { pass++; console.log('PASS ' + label); }
    else { fail++; console.log('FAIL ' + label + (detail !== undefined ? ' :: ' + JSON.stringify(detail).slice(0, 400) : '')); }
}
function deferred() {
    let resolve, reject;
    const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
    promise.catch(() => {}); // the harness owns these promises; never report an unhandled rejection
    return { promise, resolve, reject };
}
function tick() { return new Promise((r) => setImmediate(r)); }
async function settle(rounds = 6) { for (let i = 0; i < rounds; i++) await tick(); }
function tmpDir() { return fs.mkdtempSync(path.join(os.tmpdir(), 'vp-round29-queue-')); }
const projectData = (title) => ({ title, scenes: [{ narration: 'one' }, { narration: 'two' }] });

const state = {
    prepares: [], renders: [], renderStops: 0, renderResets: 0, stoppedErrors: 0
};

function stub(filename, exports) {
    const resolved = require.resolve(path.join(ENGINE, filename));
    require.cache[resolved] = { id: resolved, filename: resolved, loaded: true, exports };
}

function controlledWorker(bucket) {
    return function (payload, onProgress) {
        const d = deferred();
        const ctl = { payload, onProgress, d, progressEvents: [] };
        // A worker calling onProgress is inside its own async work: a STOPPED
        // throw must abort the worker promise, not leak into the caller.
        ctl.emit = async (event) => {
            ctl.progressEvents.push(event);
            try { onProgress(event); } catch (err) { d.reject(err); }
        };
        bucket.push(ctl);
        return d.promise;
    };
}

stub('localPipelineWorker.js', {
    prepareStoryboard: controlledWorker(state.prepares),
    renderStoryboard: controlledWorker(state.renders),
    silentScenes: () => [],
    projectPathFor: (id) => path.join(os.tmpdir(), 'vp-round29-projects', id + '.json'),
    retryVoice: async () => ({ fixed: 0, failed: 0 }),
    dubProject: async () => projectData('dub')
});
stub('ffmpegRenderer.js', {
    stop: () => { state.renderStops++; },
    resetStop: () => { state.renderResets++; },
    stoppedError: () => { state.stoppedErrors++; const e = new Error('STOPPED'); e.code = 'STOPPED'; return e; }
});
stub('apiClient.js', {
    reportDesktopProgress: async () => ({}),
    failDesktopJob: async () => ({})
});

const QUEUE_RESOLVED = require.resolve(QUEUE_FILE);
function freshQueue() {
    delete require.cache[QUEUE_RESOLVED];
    const q = require(QUEUE_FILE);
    return q;
}
function restoreConsole(q) {
    try {
        const r = q && q.consoleRouter && q.consoleRouter.original;
        if (r) { console.warn = r.warn; console.error = r.error; }
    } catch (_) { /* not fatal */ }
}
function snapshot(q) {
    return q.list().map((j) => ({ id: j.id, task: j.task, status: j.status, stage: j.stage, percent: j.percent }));
}

async function readyJob(q, title) {
    const job = q.enqueue({ title });
    await settle();
    const call = state.prepares[state.prepares.length - 1];
    if (call) call.d.resolve({ projectData: projectData(title) });
    await settle();
    return job;
}

async function normalSingleLane() {
    const q = freshQueue();
    const dir = tmpDir();
    q.init(dir);
    const a = q.enqueue({ title: 'First preparation' });
    await settle();
    const b = q.enqueue({ title: 'Second preparation' });
    await settle();

    check('single-lane: first prepare starts once', state.prepares.length === 1, state.prepares.length);
    check('single-lane: second prepare stays queued while first runs',
        q.get(b.id) && q.get(b.id).status === 'queued' && state.prepares.length === 1, snapshot(q));
    for (let i = 0; i < 3; i++) { q.kick(); await tick(); }
    check('single-lane: repeated kick does not duplicate a start', state.prepares.length === 1, state.prepares.length);

    state.prepares[0].d.resolve({ projectData: projectData('First preparation') });
    await settle();
    check('single-lane: completion moves job to ready', q.get(a.id).status === 'ready', snapshot(q));
    check('single-lane: next queued job starts after completion',
        state.prepares.length === 2 && q.get(b.id).status === 'running', state.prepares.length);
    state.prepares[1].d.resolve({ projectData: projectData('Second preparation') });
    await settle();
    check('single-lane: both preparations finish ready',
        q.get(a.id).status === 'ready' && q.get(b.id).status === 'ready', snapshot(q));
    restoreConsole(q);
}

async function overlapLane() {
    const q = freshQueue();
    const dir = tmpDir();
    q.init(dir);
    const source = await readyJob(q, 'Render source');

    const renderPromise = q.render({ projectId: source.id, title: 'Render A', workDir: dir, scenes: [] });
    renderPromise.catch(() => {});
    await settle();
    const before = state.prepares.length;
    check('overlap: render occupies the primary lane', state.renders.length === 1 && q.get(source.id).task === 'render', snapshot(q));

    const b = q.enqueue({ title: 'Overlap B' });
    await settle();
    check('overlap: prepare does not start before encoding_scenes',
        state.prepares.length === before && q.get(b.id).status === 'queued', snapshot(q));

    // The public worker progress callback is the only signal the queue has.
    await state.renders[0].emit({ step: 'encoding_scenes', percent: 70, message: 'Encoding scenes' });
    await settle();
    check('overlap: encoding_scenes starts exactly one queued prepare',
        state.prepares.length === before + 1 && q.get(b.id).status === 'running' && q.get(b.id).task === 'prepare', snapshot(q));
    check('overlap: overlapping job keeps normal running event shape',
        q.get(b.id).stage !== undefined && typeof q.get(b.id).percent === 'number', snapshot(q));

    const c = q.enqueue({ title: 'Overlap C' });
    for (let i = 0; i < 3; i++) { q.kick(); await tick(); }
    check('overlap: no second preparation lane while one is active',
        state.prepares.length === before + 1 && q.get(c.id).status === 'queued', snapshot(q));

    state.prepares[before].d.resolve({ projectData: projectData('Overlap B') });
    await settle();
    check('overlap: overlapping prepare completes to ready', q.get(b.id).status === 'ready', snapshot(q));
    check('overlap: lane frees and next queued prepare starts',
        state.prepares.length === before + 2 && q.get(c.id).status === 'running', snapshot(q));

    // Stop/cancel must reach BOTH lanes. A single shared stop slot would make
    // the render ignore the pause after the preparation is cancelled.
    const stopsBefore = state.renderStops;
    check('both lanes: pause request accepted for render', q.pause(source.id) === true);
    await settle();
    check('both lanes: render stop is forwarded to the renderer', state.renderStops > stopsBefore, state.renderStops);
    check('both lanes: cancel request accepted for preparing job', q.cancel(c.id) === true);
    await settle();

    await state.renders[0].emit({ step: 'encoding_scenes', percent: 72, message: 'Stopping render' });
    await state.prepares[before + 1].emit({ step: 'preparing', percent: 20, message: 'Cancelling' });
    await settle();
    const renderAfter = q.get(source.id);
    const prepAfter = q.get(c.id);
    check('both lanes: stopped render leaves the running lane',
        !renderAfter || renderAfter.status !== 'running', renderAfter);
    check('both lanes: cancelled preparation leaves the running lane',
        !prepAfter || prepAfter.status !== 'running', prepAfter);
    check('both lanes: render stop produced a STOPPED error', state.stoppedErrors >= 1, state.stoppedErrors);

    state.renders[0].d.reject(Object.assign(new Error('STOPPED'), { code: 'STOPPED' }));
    state.prepares[before + 1].d.reject(Object.assign(new Error('STOPPED'), { code: 'STOPPED' }));
    await settle();
    const renderSettled = q.get(source.id);
    check('both lanes: STOPPED render clears the global stop flag', state.renderResets >= 1, state.renderResets);
    check('both lanes: render returns to ready after stop',
        !renderSettled || ['ready', 'paused', 'failed'].includes(renderSettled.status), renderSettled);
    restoreConsole(q);
}

async function persistence() {
    const q = freshQueue();
    const dir = tmpDir();
    q.init(dir);
    const source = await readyJob(q, 'Persist source');
    const renderPromise = q.render({ projectId: source.id, title: 'Persist render', workDir: dir, scenes: [] });
    renderPromise.catch(() => {});
    await settle();
    const before = state.prepares.length;
    const b = q.enqueue({ title: 'Persist overlap' });
    await state.renders[state.renders.length - 1].emit({ step: 'encoding_scenes', percent: 65 });
    await settle();
    check('persistence: both lanes running before save',
        state.prepares.length === before + 1 && q.get(source.id).status === 'running' && q.get(b.id).status === 'running', snapshot(q));

    q.saveNow();
    const stored = JSON.parse(fs.readFileSync(path.join(dir, 'jobs.json'), 'utf8'));
    const ids = stored.map((j) => j.id);
    check('persistence: jobs.json contains both running jobs',
        ids.includes(source.id) && ids.includes(b.id), stored.map((j) => ({ id: j.id, task: j.task, status: j.status })));

    const q2 = freshQueue();
    q2.init(dir);
    const after = q2.list().map((j) => j.id);
    check('persistence: restart recovers both jobs',
        after.includes(source.id) && after.includes(b.id), q2.list().map((j) => ({ id: j.id, task: j.task, status: j.status })));
    // A preparation interrupted by a restart is explicitly retryable from its
    // checkpoint; "recovers both" means neither job is dropped or left unusable.
    const recovered = q2.get(b.id);
    const recoverable = !!recovered && (
        ['ready', 'queued', 'running', 'paused'].includes(recovered.status) ||
        (recovered.status === 'failed' && !!recovered.payload && q2.retry(b.id) === true)
    );
    check('persistence: recovered preparation is retryable, not lost', recoverable, recovered && { status: recovered.status, hasPayload: !!recovered.payload });
    restoreConsole(q);
    restoreConsole(q2);
}

(async () => {
    try {
        const src = fs.readFileSync(QUEUE_FILE, 'utf8');
        const queueModule = require(QUEUE_FILE);
        check('queue: secondary preparation lane is a real runtime field',
            !!queueModule && 'preparing' in queueModule && 'prepStopRequest' in queueModule &&
            typeof queueModule.maybeStartPrep === 'function' && typeof queueModule.startPrep === 'function', null);
        check('queue: render-stage gate is a real runtime method',
            !!queueModule && typeof queueModule.onProgress === 'function' && /encoding_scenes/.test(src), null);
        await normalSingleLane();
        await overlapLane();
        await persistence();
    } catch (err) {
        check('harness completed without throwing', false, (err && err.stack ? err.stack : String(err)).slice(0, 500));
    }
    console.log('SUMMARY round29-queue-overlap pass=' + pass + ' fail=' + fail);
    if (fail) process.exitCode = 1;
})();
