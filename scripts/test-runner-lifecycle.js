/**
 * Regression harness for BUG-027 (session-runner lifecycle).
 * Plain Node, no test framework:  node scripts/test-runner-lifecycle.js
 *
 * The account managers and synthChunk are stubbed, so no browser, network or
 * account state is touched. The stub getRunner() mimics a real manager: it
 * returns the already-open runner while one exists and only counts a new
 * acquisition when a runner had to be (re)spawned after a close.
 */
'use strict';

process.env.VIDPULSE_RUNNER_IDLE_MS = '100';

const fs = require('fs');
const os = require('os');
const path = require('path');

const ENGINE_DIR = path.join(__dirname, '..', 'src', 'engine');
const GRACE_MS = Number(process.env.VIDPULSE_RUNNER_IDLE_MS);

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }
function pass(engine, check) { console.log('PASS ' + engine + ' ' + check); }
function fail(msg) { console.error('FAIL ' + msg); process.exitCode = 1; }

/** Install a stub manager in require.cache before the engine is required. */
function stubManager(filename, isTiktok, state) {
    const resolved = require.resolve(filename);
    require.cache[resolved] = {
        id: resolved,
        filename: resolved,
        loaded: true,
        exports: {
            getRunner() {
                state.calls++;
                if (!state.runner) {
                    state.runner = { tab: {}, port: 1234 };
                    state.acquisitions++;
                }
                return state.runner;
            },
            closeRunner() {
                state.closes++;
                state.runner = null;
            },
            ensureSession() { return state.ensureSessionImpl ? state.ensureSessionImpl() : { ok: true }; },
            getVoicesCachePath() { return path.join(os.tmpdir(), 'vidpulse-lifecycle-voices.json'); },
            csrfToken() { return isTiktok ? 'x' : ''; }
        }
    };
}

async function checkEngine(label, Engine, state, tempDir) {
    const fastSynth = async function () {
        await sleep(220); // keep each lease alive well beyond the 100ms idle grace
        return Buffer.alloc(2000, 1);
    };
    Engine.synthChunk = fastSynth;
    const voiceId = label === 'gvids' ? 'gvids-Kore' : 'tiktok-abc';
    const synth = (i) => Engine.synthesize({
        voiceId,
        text: 'Short narration clip number ' + i + '.',
        outputPath: path.join(tempDir, label + '-' + i + '.mp3')
    });

    // (a) one job hold across 5 sequential calls: one runner, zero closes.
    Engine.beginSession();
    for (let i = 1; i <= 5; i++) {
        const res = await synth(i);
        if (!res.ok) throw new Error(label + ' synthesize ' + i + ' failed: ' + JSON.stringify(res));
        if (i < 5) await sleep(250);
    }
    if (state.acquisitions !== 1) throw new Error(label + ' expected 1 runner acquisition, got ' + state.acquisitions);
    if (state.closes !== 0) throw new Error(label + ' expected 0 closes during session, got ' + state.closes);
    pass(label, 'session-hold-5-calls-one-runner');

    // (b) last endSession closes immediately; the next call respawns a runner.
    Engine.endSession();
    if (state.closes !== 1) throw new Error(label + ' expected 1 close after endSession, got ' + state.closes);
    const res6 = await synth(6);
    if (!res6.ok) throw new Error(label + ' synthesize 6 failed: ' + JSON.stringify(res6));
    if (state.acquisitions !== 2) throw new Error(label + ' expected a fresh runner after endSession, got ' + state.acquisitions);
    pass(label, 'end-session-closes-and-next-call-respawns');

    // (c) no session: two consecutive calls share the runner, then one idle close.
    const started = Date.now();
    const res7 = await synth(7);
    if (!res7.ok) throw new Error(label + ' synthesize 7 failed: ' + JSON.stringify(res7));
    const between = 250 - (Date.now() - started);
    if (between > 0) await sleep(between);
    if (state.closes !== 1) throw new Error(label + ' runner closed between consecutive calls, closes=' + state.closes);
    const res8 = await synth(8);
    if (!res8.ok) throw new Error(label + ' synthesize 8 failed: ' + JSON.stringify(res8));
    if (state.acquisitions !== 2) throw new Error(label + ' expected runner reuse between calls, got ' + state.acquisitions);
    const closesBeforeGrace = state.closes;
    await sleep(60);
    if (state.closes !== closesBeforeGrace) throw new Error(label + ' closed before idle grace elapsed');
    await sleep(GRACE_MS + 100);
    if (state.closes !== closesBeforeGrace + 1) throw new Error(label + ' expected 1 idle close, got ' + state.closes);
    pass(label, 'idle-grace-no-close-between-calls');

    // (d) endSession while a lease is active must not close under that lease,
    // then must close immediately when the last lease releases (BUG-030).
    Engine.beginSession();
    let release = null;
    Engine.synthChunk = async function () {
        await new Promise(r => { release = r; });
        return Buffer.alloc(2000, 1);
    };
    const before = state.acquisitions;
    const pending = synth(9);
    const deadline = Date.now() + 3000;
    while ((!release || state.acquisitions !== before + 1) && Date.now() < deadline) await sleep(5);
    if (!release) throw new Error(label + ' timed out waiting for the active runner lease');
    const closesAtEnd = state.closes;
    Engine.endSession();
    if (state.closes !== closesAtEnd) throw new Error(label + ' closed while a lease was still active');
    release();
    const res9 = await pending;
    if (!res9.ok) throw new Error(label + ' synthesize 9 failed: ' + JSON.stringify(res9));
    // The terminal close fires synchronously with the last lease release —
    // no idle-grace wait.
    if (state.closes !== closesAtEnd + 1) throw new Error(label + ' expected immediate close after the last lease ended, got ' + state.closes);
    Engine.synthChunk = fastSynth;
    pass(label, 'end-session-waits-for-active-lease');

    // (e) BUG-036: a slow ensureSession() must not let the idle-close timer
    // close the runner underneath the refresh for a caller with no job hold.
    let resolveRefresh = null;
    state.ensureSessionImpl = () => new Promise(r => { resolveRefresh = r; });
    let authThrown = false;
    Engine.synthChunk = async function () {
        if (!authThrown) {
            authThrown = true;
            throw new Error('page-not-signed-in');
        }
        return Buffer.alloc(2000, 1);
    };
    const closesBeforeRefresh = state.closes;
    const pendingRefresh = synth(10);
    const refreshDeadline = Date.now() + 3000;
    while (!resolveRefresh && Date.now() < refreshDeadline) await sleep(5);
    if (!resolveRefresh) throw new Error(label + ' timed out waiting for ensureSession');
    await sleep(GRACE_MS + 150); // ~250ms past the idle grace while refresh is pending
    if (state.closes !== closesBeforeRefresh) throw new Error(label + ' runner closed under a pending refresh, closes=' + state.closes);
    resolveRefresh({ ok: true });
    const res10 = await pendingRefresh;
    if (!res10.ok) throw new Error(label + ' synthesize 10 failed after refresh: ' + JSON.stringify(res10));
    if (!state.runner) throw new Error(label + ' runner not available after refresh');
    Engine.synthChunk = fastSynth;
    state.ensureSessionImpl = null;
    pass(label, 'idle-timer-paused-during-refresh');
}

async function main() {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vidpulse-lifecycle-'));
    try {
        const gvidsState = { calls: 0, acquisitions: 0, closes: 0, runner: null };
        const tiktokState = { calls: 0, acquisitions: 0, closes: 0, runner: null };
        stubManager(path.join(ENGINE_DIR, 'gvidsAccountManager.js'), false, gvidsState);
        stubManager(path.join(ENGINE_DIR, 'tiktokAccountManager.js'), true, tiktokState);
        const GvidsTtsEngine = require(path.join(ENGINE_DIR, 'gvidsTtsEngine.js'));
        const TiktokTtsEngine = require(path.join(ENGINE_DIR, 'tiktokTtsEngine.js'));
        await checkEngine('gvids', GvidsTtsEngine, gvidsState, tempDir);
        await checkEngine('tiktok', TiktokTtsEngine, tiktokState, tempDir);
    } catch (err) {
        fail(err && err.stack ? err.stack : String(err));
    } finally {
        try { fs.rmSync(tempDir, { recursive: true, force: true }); } catch (_) {}
    }
}

main();
