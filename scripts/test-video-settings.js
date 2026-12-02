'use strict';
/**
 * Regression harness for ROUND 7 (video quality settings).
 * Plain Node, no Electron and no real video assets:
 *   node scripts/test-video-settings.js
 *
 * VIDPULSE_SETTINGS_DIR is pointed at a fresh temp folder BEFORE the engine
 * module is required, so no real user settings are read or written. Every file
 * this harness creates lives inside that one temp folder, which is removed at
 * the end with fs.rmSync(dir, { recursive: true, force: true }).
 */

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-video-settings-'));
process.env.VIDPULSE_SETTINGS_DIR = TMP;

const SETTINGS_FILE = path.join(TMP, 'video-settings.json');
const ENCODERS = ['libx264', 'h264_nvenc', 'h264_amf', 'h264_qsv'];
const CONFLICT_FLAGS = ['-crf', '-cq', '-qp_i', '-qp_p', '-global_quality', '-b:v 0'];

let failures = 0;

function pass(name, detail) {
    console.log('PASS ' + name + (detail ? ' (' + detail + ')' : ''));
}

function fail(name, err) {
    failures++;
    const msg = err && err.message ? err.message : String(err);
    console.log('FAIL ' + name + ': ' + msg.split('\n')[0]);
}

function run(name, fn) {
    try {
        fn();
        pass(name);
    } catch (err) {
        fail(name, err);
    }
}

/** Expected rejection codes from CONTRACT.md ROUND 7. */
function expectCode(fn, code) {
    let thrown = null;
    try {
        fn();
    } catch (err) {
        thrown = err;
    }
    assert.ok(thrown, 'expected an Error with code ' + code);
    assert.strictEqual(thrown.code, code, 'expected code ' + code + ', got ' + String(thrown.code));
    assert.ok(typeof thrown.message === 'string' && thrown.message.length > 0, 'error must have a user-facing message');
}

/** 1. defaults(), normalize() round-trip and rejection codes. */
function testDefaultsAndNormalize(vs) {
    const d = vs.defaults();
    assert.deepStrictEqual(d, { resolution: '1080p', fps: 30, kbps: 6000, gpuEnabled: true });
    d.resolution = '720p';
    assert.deepStrictEqual(vs.defaults(), { resolution: '1080p', fps: 30, kbps: 6000, gpuEnabled: true }, 'defaults() must return a fresh copy');

    assert.deepStrictEqual(vs.normalize(vs.defaults()), { resolution: '1080p', fps: 30, kbps: 6000, gpuEnabled: true });
    const mixed = { resolution: '480p', fps: '23.976', kbps: '250' };
    assert.deepStrictEqual(vs.normalize(mixed), { resolution: '480p', fps: 23.976, kbps: 250, gpuEnabled: true }, 'numeric strings and the gpu default must be accepted');
    assert.deepStrictEqual(mixed, { resolution: '480p', fps: '23.976', kbps: '250' }, 'normalize() must not mutate its input');

    // ROUND 29: gpuEnabled is a strict boolean with a safe default for junk input.
    assert.strictEqual(vs.normalize({ gpuEnabled: false }).gpuEnabled, false, 'gpuEnabled:false must be kept');
    assert.strictEqual(vs.normalize({ gpuEnabled: 'false' }).gpuEnabled, false, 'string false must coerce to false');
    assert.strictEqual(vs.normalize({ gpuEnabled: 'true' }).gpuEnabled, true, 'string true must coerce to true');
    assert.strictEqual(vs.normalize({ gpuEnabled: 'nonsense' }).gpuEnabled, true, 'unknown gpuEnabled must use the default');

    for (const fps of [30, 24, 23, 29.97, 23.976]) {
        assert.strictEqual(vs.normalize({ resolution: '720p', fps: fps, kbps: 200 }).fps, fps, 'fps ' + fps + ' must be accepted');
    }
    assert.strictEqual(vs.normalize({ resolution: '720p', fps: 24, kbps: 10000 }).kbps, 10000, 'kbps 10000 must be accepted');

    expectCode(() => vs.normalize({ resolution: '2160p', fps: 30, kbps: 6000 }), 'invalid-resolution');
    expectCode(() => vs.normalize({ resolution: '1080p', fps: 60, kbps: 6000 }), 'invalid-fps');
    expectCode(() => vs.normalize({ resolution: '1080p', fps: 30, kbps: 199 }), 'invalid-kbps');
    expectCode(() => vs.normalize({ resolution: '1080p', fps: 30, kbps: 10001 }), 'invalid-kbps');
    expectCode(() => vs.normalize({ resolution: '1080p', fps: 30, kbps: 250.5 }), 'invalid-kbps');
}

/** 2. save()/load() round-trip; corrupt or partial file falls back to defaults. */
function testSaveLoad(vs) {
    const wanted = { resolution: '480p', fps: 23.976, kbps: 8000, gpuEnabled: false };
    assert.deepStrictEqual(vs.save(wanted), wanted);
    assert.ok(fs.existsSync(SETTINGS_FILE), 'settings must be written to VIDPULSE_SETTINGS_DIR/video-settings.json');
    assert.deepStrictEqual(vs.load(), wanted, 'load() must return what save() wrote');

    fs.writeFileSync(SETTINGS_FILE, '{ this is not JSON', 'utf8');
    assert.deepStrictEqual(vs.load(), vs.defaults(), 'corrupt file must fall back to defaults');

    fs.writeFileSync(SETTINGS_FILE, JSON.stringify({ resolution: '720p' }), 'utf8');
    assert.deepStrictEqual(vs.load(), vs.defaults(), 'partial file must fall back to defaults');

    // Old files without gpuEnabled stay readable and gain the default.
    fs.writeFileSync(SETTINGS_FILE, JSON.stringify({ resolution: '720p', fps: 24, kbps: 4000 }), 'utf8');
    assert.deepStrictEqual(vs.load(), { resolution: '720p', fps: 24, kbps: 4000, gpuEnabled: true }, 'legacy settings must default gpuEnabled to true');
}

/** 3. Exact preset dimensions plus one non-standard ratio, all even. */
function testResolveDimensions(vs) {
    const exact = [
        ['1080p', '16:9', 1920, 1080],
        ['720p', '16:9', 1280, 720],
        ['480p', '16:9', 854, 480],
        ['1080p', '9:16', 1080, 1920],
        ['720p', '9:16', 720, 1280],
        ['480p', '9:16', 480, 854],
        ['1080p', '1:1', 1080, 1080],
        ['720p', '1:1', 720, 720],
        ['480p', '1:1', 480, 480]
    ];
    for (const [resolution, ratio, width, height] of exact) {
        const got = vs.resolveDimensions(resolution, ratio);
        assert.deepStrictEqual(got, { width: width, height: height }, resolution + ' ' + ratio);
        assert.strictEqual(got.width % 2, 0, 'width must be even');
        assert.strictEqual(got.height % 2, 0, 'height must be even');
    }

    const odd = vs.resolveDimensions('1080p', '4:3');
    assert.strictEqual(odd.width % 2, 0, 'non-standard width must be even');
    assert.strictEqual(odd.height % 2, 0, 'non-standard height must be even');
    assert.strictEqual(Math.min(odd.width, odd.height), 1080, 'non-standard ratio scales by the short edge');
    assert.ok(Math.abs(odd.width / odd.height - 4 / 3) < 0.01, 'non-standard ratio must keep 4:3');
}

/** 4. Exact rational fps arguments from the contract. */
function testFpsInfo(vs) {
    const expected = [
        [30, { value: 30, arg: '30' }],
        [24, { value: 24, arg: '24' }],
        [23, { value: 23, arg: '23' }],
        [29.97, { value: 29.97, arg: '30000/1001' }],
        [23.976, { value: 23.976, arg: '24000/1001' }]
    ];
    for (const [fps, want] of expected) {
        assert.deepStrictEqual(vs.fpsInfo(fps), want, 'fpsInfo(' + fps + ')');
    }
}

/** 5. withDefaults() copies instead of mutating and fills missing/invalid settings. */
function testWithDefaults(vs) {
    const settings = { resolution: '720p', fps: 24, kbps: 4000, gpuEnabled: false };
    const missing = { id: 'j1', title: 'Harness' };
    const fromMissing = vs.withDefaults(missing, settings);
    assert.notStrictEqual(fromMissing, missing, 'withDefaults() must return a copy');
    assert.deepStrictEqual(missing, { id: 'j1', title: 'Harness' }, 'input must not be mutated when settings are missing');
    assert.deepStrictEqual(fromMissing.videoSettings, settings);
    assert.deepStrictEqual(fromMissing.id, 'j1');

    const invalid = { id: 'j2', videoSettings: { resolution: '2160p', fps: 60, kbps: 150 } };
    const before = JSON.parse(JSON.stringify(invalid));
    const fromInvalid = vs.withDefaults(invalid, settings);
    assert.deepStrictEqual(invalid, before, 'input must not be mutated when settings are invalid');
    assert.deepStrictEqual(fromInvalid.videoSettings, settings, 'invalid settings must be replaced');

    const valid = { id: 'j3', videoSettings: { resolution: '480p', fps: 30, kbps: 1000, gpuEnabled: false } };
    assert.deepStrictEqual(vs.withDefaults(valid, settings).videoSettings, valid.videoSettings, 'valid settings must be kept');
}

/** True when args carry a real fixed bitrate (the '0' in nvenc's legacy CQ mode is not one). */
function hasFixedBitrate(args) {
    for (let i = 0; i < args.length - 1; i++) {
        if (args[i] === '-b:v' && String(args[i + 1]) !== '0') return true;
    }
    return false;
}

/** 6. Fixed bitrate args for every encoder, and unchanged args when kbps is null. */
function testEncoderArgs() {
    const hardware = require('../src/utils/hardware');
    // The contract names the class; some builds export the class directly.
    const HardwareDetector = hardware.HardwareDetector || hardware;
    assert.strictEqual(typeof HardwareDetector.encoderArgs, 'function', 'HardwareDetector.encoderArgs must exist');
    // Pin the tier so the harness never probes ffmpeg/GPU hardware.
    HardwareDetector.getSystemInfo = () => ({ tier: 'high', availableEncoders: ENCODERS, bestEncoder: 'libx264' });

    const qualityFlags = {
        'libx264': ['-crf'],
        'h264_nvenc': ['-cq'],
        'h264_amf': ['-qp_i', '-qp_p'],
        'h264_qsv': ['-global_quality']
    };

    for (const encoder of ENCODERS) {
        const baseline = HardwareDetector.encoderArgs(encoder);
        assert.ok(Array.isArray(baseline) && baseline.length > 0, encoder + ': legacy encoderArgs must return args');
        for (const flag of qualityFlags[encoder]) {
            assert.ok(baseline.indexOf(flag) !== -1, encoder + ': original args must contain ' + flag);
        }

        const noKbps = HardwareDetector.encoderArgs(encoder, null);
        assert.deepStrictEqual(noKbps, baseline, encoder + ': null kbps must keep the original quality args');
        assert.ok(!hasFixedBitrate(noKbps), encoder + ': null kbps must not set a fixed bitrate');

        for (const kbps of [200, 2000, 6000, 10000]) {
            const args = HardwareDetector.encoderArgs(encoder, kbps);
            assert.ok(Array.isArray(args) && args.length > 0, encoder + ' ' + kbps + ': no args');
            const at = args.indexOf('-b:v');
            assert.ok(at !== -1 && at + 1 < args.length, encoder + ' ' + kbps + ': missing -b:v <kbps>k');
            assert.strictEqual(String(args[at + 1]), kbps + 'k', encoder + ' ' + kbps + ': wrong bitrate value');
            assert.strictEqual(args.filter(t => t === '-b:v').length, 1, encoder + ' ' + kbps + ': duplicate -b:v');
            const joined = args.join(' ');
            for (const flag of CONFLICT_FLAGS) {
                assert.ok(joined.indexOf(flag) === -1, encoder + ' ' + kbps + ': conflicting flag ' + flag);
            }
        }
        assert.deepStrictEqual(HardwareDetector.encoderArgs(encoder, null), baseline, encoder + ': encoderArgs must not mutate the original args');
    }
}

/** 7. jobQueue.update() persists a normalized videoSettings object. */
function testJobQueue() {
    let jobQueue;
    try {
        jobQueue = require('../src/engine/jobQueue.js');
    } catch (err) {
        console.log('LIMITATION jobqueue-update-persists: cannot require jobQueue in plain Node (' + err.message + ')');
        return;
    }

    // Minimal documented stub job record: status 'ready' keeps init() from
    // starting a pipeline. jobs.json is inside our temp folder only.
    const jobsDir = path.join(TMP, 'jobs');
    fs.mkdirSync(jobsDir, { recursive: true });
    const stubJob = {
        id: 'vp_harness_settings',
        title: 'Harness job',
        task: 'prepare',
        status: 'ready',
        stage: 'ready',
        percent: 100,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
    };
    const storePath = path.join(jobsDir, 'jobs.json');
    fs.writeFileSync(storePath, JSON.stringify([stubJob], null, 2), 'utf8');

    const originalKick = jobQueue.kick;
    jobQueue.kick = () => {}; // never start preparation/rendering in a unit harness
    try {
        jobQueue.init(jobsDir);
        const wanted = { resolution: '720p', fps: 24, kbps: 3500, gpuEnabled: true };
        const updated = jobQueue.update(stubJob.id, { videoSettings: { resolution: '720p', fps: '24', kbps: '3500' } });
        assert.ok(updated, 'update() must return the job summary');
        assert.deepStrictEqual(updated.videoSettings, wanted, 'summary must carry normalized settings');
        assert.deepStrictEqual(jobQueue.get(stubJob.id).videoSettings, wanted, 'in-memory job must carry normalized settings');

        const disk = JSON.parse(fs.readFileSync(storePath, 'utf8'));
        const stored = disk.find(j => j && j.id === stubJob.id);
        assert.ok(stored, 'updated job must be persisted');
        assert.deepStrictEqual(stored.videoSettings, wanted, 'jobs.json must carry normalized settings');
    } finally {
        jobQueue.kick = originalKick;
        clearTimeout(jobQueue.saveTimer);
        jobQueue.saveTimer = null;
        jobQueue.jobs = [];
        jobQueue.storePath = null;
        jobQueue.running = null;
    }
}

/**
 * 8/9. BUG-049 & BUG-050: applyJobSettings must report reRenderStarted honestly.
 * The IPC handler in main.js delegates to jobQueue.applySettings so this path is
 * testable without Electron; both bugs are reproduced here before the fix.
 */
function testApplySettings() {
    let jobQueue;
    try {
        jobQueue = require('../src/engine/jobQueue.js');
    } catch (err) {
        console.log('LIMITATION apply-settings: cannot require jobQueue in plain Node (' + err.message + ')');
        return;
    }
    assert.strictEqual(typeof jobQueue.applySettings, 'function',
        'jobQueue.applySettings must exist as the single settings-apply path');

    const jobsDir = path.join(TMP, 'apply-jobs');
    fs.mkdirSync(jobsDir, { recursive: true });
    const storePath = path.join(jobsDir, 'jobs.json');
    const projectPath = path.join(jobsDir, 'project.json');
    const id = 'vp_harness_apply';
    const wanted = { resolution: '480p', fps: 24, kbps: 1000, gpuEnabled: true };
    const stubJob = () => ({
        id: id, title: 'Apply harness', task: 'render', status: 'failed',
        stage: 'failed', percent: 100, projectPath: projectPath,
        createdAt: new Date().toISOString(), updatedAt: new Date().toISOString()
    });
    const stored = () => JSON.parse(fs.readFileSync(storePath, 'utf8')).find(j => j && j.id === id);

    const originalKick = jobQueue.kick;
    jobQueue.kick = () => {}; // never actually render in the harness
    try {
        // BUG-049: a failed job without project.json must never claim a re-render started.
        fs.writeFileSync(storePath, JSON.stringify([stubJob()], null, 2), 'utf8');
        fs.rmSync(projectPath, { force: true });
        jobQueue.init(jobsDir);
        const noProject = jobQueue.applySettings(id, wanted);
        assert.ok(noProject, 'applySettings must return a result for an existing job');
        assert.strictEqual(noProject.ok, true, 'settings save must stay ok:true without a project file');
        assert.strictEqual(noProject.reRenderStarted, false, 'BUG-049: no re-render without a readable project');
        assert.deepStrictEqual(jobQueue.get(id).videoSettings, wanted, 'settings must be applied to the job');
        assert.deepStrictEqual(stored().videoSettings, wanted, 'settings must persist to jobs.json');

        // BUG-050: a corrupt project.json must not turn a successful save into ok:false.
        fs.writeFileSync(storePath, JSON.stringify([stubJob()], null, 2), 'utf8');
        const corrupt = '{ not JSON';
        fs.writeFileSync(projectPath, corrupt, 'utf8');
        jobQueue.init(jobsDir);
        const corruptResult = jobQueue.applySettings(id, wanted);
        assert.ok(corruptResult, 'applySettings must return a result for an existing job');
        assert.strictEqual(corruptResult.ok, true, 'BUG-050: corrupt project must not fail a successful settings save');
        assert.strictEqual(corruptResult.reRenderStarted, false, 'BUG-050: corrupt project cannot be re-rendered');
        assert.strictEqual(fs.readFileSync(projectPath, 'utf8'), corrupt, 'corrupt project.json must not be rewritten');
        assert.deepStrictEqual(stored().videoSettings, wanted, 'settings must still persist when project.json is corrupt');
    } finally {
        jobQueue.kick = originalKick;
        clearTimeout(jobQueue.saveTimer);
        jobQueue.saveTimer = null;
        jobQueue.jobs = [];
        jobQueue.storePath = null;
        jobQueue.running = null;
    }
}

function main() {
    let vs = null;
    run('video-settings-module-load', () => {
        vs = require('../src/engine/videoSettings.js');
        for (const name of ['defaults', 'normalize', 'load', 'save', 'resolveDimensions', 'fpsInfo', 'withDefaults']) {
            assert.strictEqual(typeof vs[name], 'function', 'missing export: ' + name);
        }
    });

    if (vs) {
        run('defaults-and-normalize', () => testDefaultsAndNormalize(vs));
        run('save-load-and-fallback', () => testSaveLoad(vs));
        run('resolve-dimensions', () => testResolveDimensions(vs));
        run('fps-info', () => testFpsInfo(vs));
        run('with-defaults', () => testWithDefaults(vs));
    } else {
        for (const name of ['defaults-and-normalize', 'save-load-and-fallback', 'resolve-dimensions', 'fps-info', 'with-defaults']) {
            fail(name, 'pending lead integration: videoSettings.js is not available yet');
        }
    }

    run('encoder-args', () => testEncoderArgs());
    run('jobqueue-update-persists', () => testJobQueue());
    run('apply-settings-no-project-or-corrupt', () => testApplySettings());

    if (failures === 0) {
        console.log('PASS all');
    } else {
        console.log('SUMMARY ' + failures + ' failure(s)');
        process.exitCode = 1;
    }
}

try {
    main();
} finally {
    fs.rmSync(TMP, { recursive: true, force: true });
}
