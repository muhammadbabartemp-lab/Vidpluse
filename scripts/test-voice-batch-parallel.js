/**
 * Regression harness for BUG-028 / BUG-029: 50-way parallel TikTok/Google Vids
 * voice generation, retry-until-complete on injected errors, one hidden browser
 * across a >50-scene batch, and clean STOPPED cancellation.
 *
 * Plain Node, no test framework:  node scripts/test-voice-batch-parallel.js
 *
 * Everything that touches the outside world is stubbed: the account manager
 * (no real Chrome / CDP), GvidsTtsEngine.synthChunk (no network), and
 * VoiceEngine.tightenSilences / synthesizeEdge (no ffprobe / msedge-tts).
 * VoiceEngine.synthesizeScene and GvidsTtsEngine.synthesize are NOT stubbed —
 * the retry and session behaviour under test lives in those two functions.
 */
'use strict';

// Keep the hidden runner alive for the whole harness (no idle close mid-test).
// Do not set VIDPULSE_VOICE_CONCURRENCY / VIDPULSE_VOICE_RETRIES: the defaults
// under test are 50 and 20 respectively.
process.env.VIDPULSE_RUNNER_IDLE_MS = '20000';
delete process.env.VIDPULSE_VOICE_CONCURRENCY;
delete process.env.VIDPULSE_VOICE_RETRIES;

const fs = require('fs');
const os = require('os');
const path = require('path');

const ENGINE_DIR = path.resolve(__dirname, '..', 'src', 'engine');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
let failures = 0;

function pass(check, detail) {
    console.log('PASS ' + check + (detail ? ' (' + detail + ')' : ''));
}
function fail(check, detail) {
    console.error('FAIL ' + check + (detail ? ' ' + detail : ''));
    failures++;
    process.exitCode = 1;
}
function ok(condition, check, detail) {
    if (condition) pass(check, detail);
    else fail(check, detail);
}

/** Shared, resettable state for the stubbed account manager and synthChunk. */
const state = {
    spawns: 0,
    closes: 0,
    live: false,
    runner: null,
    inFlight: 0,
    maxInFlight: 0,
    attempts: new Map(),
    stopFlag: false,
    lateStarts: 0,
    // BUG-033: bumped by the stub manager when closeRunner() runs while a
    // synthChunk lease is still live (a Promise.all regression would do this).
    closeWhileInFlight: 0,
    // BUG-034: when set to a narration text, synthChunk always fails that text
    // so the session retry LIMIT can be probed with VIDPULSE_VOICE_RETRIES=3.
    alwaysFailText: null,
    // Only CHECK 2 injects the Scene 7 failures. CHECK 3 must isolate worker
    // exit from an in-flight retry loop, which has no knowledge of the abort flag.
    injectFailures: false
};

function reset() {
    state.spawns = 0;
    state.closes = 0;
    state.live = false;
    state.runner = null;
    state.inFlight = 0;
    state.maxInFlight = 0;
    state.attempts = new Map();
    state.stopFlag = false;
    state.lateStarts = 0;
    state.closeWhileInFlight = 0;
    state.alwaysFailText = null;
    state.injectFailures = false;
}

/** Install the stub manager in require.cache BEFORE any engine requires it. */
function stubAccountManager() {
    const resolved = require.resolve(path.join(ENGINE_DIR, 'gvidsAccountManager.js'));
    const StubManager = {
        // Lazily SPAWN once; every later getRunner() reuses the live runner.
        async getRunner() {
            if (!state.live) {
                state.spawns++;
                state.live = true;
                state.runner = { tab: {}, port: 12345 };
            }
            return state.runner;
        },
        closeRunner() {
            state.closes++;
            // BUG-033: closing the shared runner while a synthChunk is still
            // in flight means workers were not drained (Promise.all regression).
            if (state.inFlight > 0) state.closeWhileInFlight++;
            state.live = false;
            state.runner = null;
        },
        async csrfToken() { return 'x'; },
        async ensureSession() { return { ok: true }; }
    };
    require.cache[resolved] = {
        id: resolved,
        filename: resolved,
        loaded: true,
        exports: StubManager
    };
}

function makeScenes(n) {
    return Array.from({ length: n }, (_, i) => ({
        narration: 'Scene ' + (i + 1) + ' narration.',
        voiceDone: false
    }));
}

async function checkConcurrency(VoiceEngine) {
    const gvids = VoiceEngine.concurrencyFor('gvids-Kore');
    const tiktok = VoiceEngine.concurrencyFor('tiktok-123');
    const edge = VoiceEngine.concurrencyFor('en-US-AndrewMultilingualNeural');
    ok(gvids === 50 && tiktok === 50 && edge === 2, 'concurrency',
        `gvids=${gvids} tiktok=${tiktok} edge=${edge} (expected 50/50/2)`);
}

async function checkParallelBatch(VoiceEngine, workDir) {
    reset();
    state.injectFailures = true;
    const scenes = makeScenes(120);
    await VoiceEngine.synthesizeAll(scenes, {
        voiceId: 'gvids-Kore',
        workDir,
        language: 'en',
        log: () => {}
    });
    const scene7 = state.attempts.get('Scene 7 narration.') || 0;
    const detail = `maxInFlight=${state.maxInFlight} scene7Attempts=${scene7} spawns=${state.spawns} closes=${state.closes} closeWhileInFlight=${state.closeWhileInFlight}`;
    ok(state.maxInFlight >= 50 && scene7 === 3 && state.spawns === 1 && state.closes === 1 && state.closeWhileInFlight === 0,
        'parallel-120-scenes', detail + ' (expected >=50/3/1/1/0)');
}

async function checkCancel(VoiceEngine, workDir) {
    reset();
    const scenes = makeScenes(120);
    let seen = 0;
    let thrown = null;
    try {
        await VoiceEngine.synthesizeAll(scenes, {
            voiceId: 'gvids-Kore',
            workDir,
            language: 'en',
            onScene: () => {
                seen++;
                if (seen === 4) {
                    state.stopFlag = true;
                    throw { code: 'STOPPED', message: 'test stop' };
                }
            },
            log: () => {}
        });
    } catch (err) {
        thrown = err;
    }
    // Drain: the session must close exactly once, with no mid-drain restart.
    await sleep(1000);
    const detail = `thrown=${thrown && thrown.code} spawns=${state.spawns} closes=${state.closes} lateStarts=${state.lateStarts} closeWhileInFlight=${state.closeWhileInFlight}`;
    ok(!!thrown && thrown.code === 'STOPPED' && state.spawns === 1 && state.closes === 1 && state.lateStarts === 0 && state.closeWhileInFlight === 0,
        'cancel-clean', detail + ' (expected STOPPED/1/1/0/0)');
}

async function checkEdgeIsolated(VoiceEngine, workDir) {
    reset();
    const scenes = makeScenes(2);
    await VoiceEngine.synthesizeAll(scenes, {
        voiceId: 'en-US-AndrewMultilingualNeural',
        workDir,
        language: 'en',
        log: () => {}
    });
    ok(state.spawns === 0 && state.closes === 0, 'edge-no-gvids',
        `spawns=${state.spawns} closes=${state.closes} (expected 0/0)`);
}

/**
 * BUG-034 (retry LIMIT): with VIDPULSE_VOICE_RETRIES=3 an always-failing session
 * scene must be attempted EXACTLY 3 times, never 4+ (readEnvInt is read at call
 * time). The scene then falls back to the stubbed Edge engine, so the batch settles.
 */
async function checkRetryLimit(VoiceEngine, workDir) {
    reset();
    const prevRetries = process.env.VIDPULSE_VOICE_RETRIES;
    const text = 'Retry Limit Scene narration.';
    process.env.VIDPULSE_VOICE_RETRIES = '3';
    state.alwaysFailText = text;
    const scenes = [{ narration: text, voiceDone: false }];
    try {
        await VoiceEngine.synthesizeAll(scenes, {
            voiceId: 'gvids-Kore',
            workDir,
            language: 'en',
            log: () => {}
        });
    } finally {
        state.alwaysFailText = null;
        if (prevRetries === undefined) delete process.env.VIDPULSE_VOICE_RETRIES;
        else process.env.VIDPULSE_VOICE_RETRIES = prevRetries;
    }
    const attempts = state.attempts.get(text) || 0;
    ok(attempts === 3, 'retry-limit', `attempts=${attempts} (expected exactly 3)`);
}

/**
 * BUG-034 (no-account fail-fast): a session synthesize() returning
 * { ok:false, code:'no-account' } must NOT be retried on the same provider;
 * exactly one call, then the Edge fallback. The stub is restored afterwards.
 */
async function checkNoAccountFailFast(VoiceEngine, GvidsTtsEngine, workDir) {
    reset();
    const text = 'No Account Scene narration.';
    const original = GvidsTtsEngine.synthesize;
    let calls = 0;
    GvidsTtsEngine.synthesize = async function (opts) {
        if (String(opts && opts.text) === text) {
            calls++;
            return { ok: false, code: 'no-account' };
        }
        return original.call(GvidsTtsEngine, opts);
    };
    const scenes = [{ narration: text, voiceDone: false }];
    try {
        await VoiceEngine.synthesizeAll(scenes, {
            voiceId: 'gvids-Kore',
            workDir,
            language: 'en',
            log: () => {}
        });
    } finally {
        GvidsTtsEngine.synthesize = original;
    }
    ok(calls === 1, 'no-account-fail-fast', `calls=${calls} (expected exactly 1)`);
}

async function main() {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-parallel-'));
    // Hard watchdog so a stalled engine cannot hang the run indefinitely.
    const timer = setTimeout(() => {
        fail('timeout', 'harness exceeded 19s');
        process.exit(1);
    }, 19000);
    try {
        stubAccountManager();
        const GvidsTtsEngine = require(path.join(ENGINE_DIR, 'gvidsTtsEngine.js'));
        const VoiceEngine = require(path.join(ENGINE_DIR, 'voiceEngine.js'));

        // Ensure the engine picked up the stubbed account manager.
        if (!GvidsTtsEngine || typeof GvidsTtsEngine.synthChunk !== 'function') {
            throw new Error('GvidsTtsEngine could not be loaded with the stubbed account manager');
        }

        // Injected failures + concurrency probe. The error text deliberately does
        // not look like an auth/rate-limit error, so the retry path stays on Gvids.
        GvidsTtsEngine.synthChunk = async (tab, text) => {
            if (state.stopFlag) state.lateStarts++;
            state.inFlight++;
            if (state.inFlight > state.maxInFlight) state.maxInFlight = state.inFlight;
            const key = String(text);
            const attempt = (state.attempts.get(key) || 0) + 1;
            state.attempts.set(key, attempt);
            try {
                await sleep(30);
                if (state.alwaysFailText === key) {
                    throw new Error('always-fail synth failure');
                }
                if (state.injectFailures && /Scene 7\b/.test(key) && attempt <= 2) {
                    throw new Error('injected synth failure');
                }
                return Buffer.alloc(2000, 7);
            } finally {
                state.inFlight--;
            }
        };

        // No ffmpeg / real Edge network during the harness.
        VoiceEngine.tightenSilences = () => ({ duration: 1, mapTime: t => t });
        VoiceEngine.synthesizeEdge = async (text, voice, outputPath) => {
            fs.writeFileSync(outputPath, Buffer.alloc(2000, 3));
            return [];
        };

        const dirs = ['c1', 'c2', 'c3', 'c4', 'c5', 'c6'].map(name => {
            const d = path.join(root, name);
            fs.mkdirSync(d, { recursive: true });
            return d;
        });

        await checkConcurrency(VoiceEngine);
        await checkParallelBatch(VoiceEngine, dirs[1]);
        await checkCancel(VoiceEngine, dirs[2]);
        await checkEdgeIsolated(VoiceEngine, dirs[3]);
        await checkRetryLimit(VoiceEngine, dirs[4]);
        await checkNoAccountFailFast(VoiceEngine, GvidsTtsEngine, dirs[5]);
    } catch (err) {
        fail('harness-error', err && err.stack ? err.stack : String(err));
    } finally {
        clearTimeout(timer);
        try { fs.rmSync(root, { recursive: true, force: true }); } catch (_) {}
    }
    console.log(failures === 0 ? 'PASS all' : 'FAIL count=' + failures);
}

main();
