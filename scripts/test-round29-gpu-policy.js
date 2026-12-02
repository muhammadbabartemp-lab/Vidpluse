'use strict';
/**
 * ROUND 29 — GPU/CPU policy harness. Plain Node:
 *   node scripts/test-round29-gpu-policy.js
 * No ffmpeg process is started; only the pure policy and encoder selection are exercised.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const ENGINE = path.join(ROOT, 'src', 'engine');
let pass = 0, fail = 0;
function check(label, ok, detail) {
    if (ok) { pass++; console.log('PASS ' + label); }
    else { fail++; console.log('FAIL ' + label + (detail !== undefined ? ' :: ' + JSON.stringify(detail).slice(0, 400) : '')); }
}
function same(label, actual, expected) {
    check(label, JSON.stringify(actual) === JSON.stringify(expected), { actual, expected });
}

const HW = require(path.join(ROOT, 'src', 'utils', 'hardware'));
const Renderer = require(path.join(ENGINE, 'ffmpegRenderer'));
const policy = HW.hardwarePolicy;
check('hardware: pure hardwarePolicy helper is exported', typeof policy === 'function', typeof policy);

const gpuInfo = { availableEncoders: ['h264_nvenc', 'h264_amf', 'libx264'], cores: 16, cpuCores: 16 };
const cpuOnlyInfo = { availableEncoders: ['libx264'], cores: 16, cpuCores: 16 };

if (typeof policy === 'function') {
    same('policy: GPU on + available encoder prefers GPU with half threads',
        policy({ gpuEnabled: true }, gpuInfo),
        { gpuEnabled: true, hasGpu: true, useGpu: true, statusLabel: 'GPU on', cpuThreads: 8 });
    same('policy: GPU off always uses libx264 with all threads',
        policy({ gpuEnabled: false }, gpuInfo),
        { gpuEnabled: false, hasGpu: true, useGpu: false, statusLabel: 'GPU off', cpuThreads: 16 });
    same('policy: GPU on but no working hardware encoder degrades to CPU',
        policy({ gpuEnabled: true }, cpuOnlyInfo),
        { gpuEnabled: true, hasGpu: false, useGpu: false, statusLabel: 'GPU unavailable', cpuThreads: 16 });
    same('policy: gpuEnabled defaults to true for older jobs',
        policy({}, gpuInfo),
        { gpuEnabled: true, hasGpu: true, useGpu: true, statusLabel: 'GPU on', cpuThreads: 8 });
    same('policy: small CPU keeps at least two threads when GPU is on',
        policy({ gpuEnabled: true }, { availableEncoders: ['h264_qsv', 'libx264'], cores: 2 }),
        { gpuEnabled: true, hasGpu: true, useGpu: true, statusLabel: 'GPU on', cpuThreads: 2 });
    same('policy: missing encoder info is GPU unavailable, not a crash',
        policy({ gpuEnabled: true }, null),
        { gpuEnabled: true, hasGpu: false, useGpu: false, statusLabel: 'GPU unavailable', cpuThreads: 0 });
    check('policy: string "false" cannot re-enable a hardware encoder',
        policy({ gpuEnabled: 'false' }, gpuInfo).useGpu === false &&
        policy({ gpuEnabled: 'false' }, gpuInfo).statusLabel === 'GPU off',
        policy({ gpuEnabled: 'false' }, gpuInfo));

    const before = JSON.stringify(gpuInfo);
    policy({ gpuEnabled: true }, gpuInfo);
    check('policy: helper does not mutate its inputs', JSON.stringify(gpuInfo) === before, gpuInfo);

    const labels = new Set([gpuInfo, cpuOnlyInfo, { cores: 2, availableEncoders: ['h264_nvenc'] }].map((info) => policy({ gpuEnabled: true }, info).statusLabel));
    check('policy: status labels are limited to the frozen three',
        [...labels].every((l) => ['GPU on', 'GPU off', 'GPU unavailable'].includes(l)), [...labels]);
}

const rendererSrc = fs.readFileSync(path.join(ENGINE, 'ffmpegRenderer.js'), 'utf8');
check('renderer: consumes hardwarePolicy from utils/hardware',
    /hardwarePolicy\(/.test(rendererSrc) && /require\(['"]\.\.\/utils\/hardware['"]\)/.test(rendererSrc), null);
check('renderer: threads come from the policy', /policy\.cpuThreads/.test(rendererSrc), null);
check('renderer: concurrent CPU encodes split the thread budget',
    /policy\.cpuThreads\s*\/\s*concurrency/.test(rendererSrc), null);
check('renderer: libx264 fallback after a broken GPU restores full CPU threads',
    /restoredThreads/.test(rendererSrc) && /opts\.threads\s*\|\|\s*1\)\s*\*\s*2/.test(rendererSrc), null);
check('renderer: hardware encoder is skipped when policy.useGpu is false',
    /!policy\.useGpu[\s\S]{0,120}libx264/.test(rendererSrc), null);
const fallbackFn = rendererSrc.slice(rendererSrc.indexOf('static async encodeWithFallback'),
    rendererSrc.indexOf('static encoderArgs('));
check('renderer: master encoder list is gated by the policy',
    /policy\s*&&\s*!policy\.useGpu/.test(fallbackFn) &&
    /\['libx264'\]/.test(fallbackFn) && /policy/.test(fallbackFn), null);

async function encoderSelection() {
    if (typeof policy !== 'function') { check('renderer encoder selection', false, 'hardwarePolicy missing'); return; }
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-gpu-policy-'));
    const realGetSystemInfo = HW.getSystemInfo;
    const realClip = Renderer.renderSceneClip;
    const encoders = [];
    HW.getSystemInfo = () => ({ bestEncoder: 'h264_nvenc', availableEncoders: ['h264_nvenc', 'libx264'], cpuCores: 16, cores: 16 });
    Renderer.renderSceneClip = async (opts) => { encoders.push(opts.encoder); return { path: opts.outputPath, encoder: opts.encoder }; };
    try {
        const off = policy({ gpuEnabled: false }, HW.getSystemInfo());
        await Renderer.renderSceneSafe({ sceneNum: 1, workDir: tmp, warnings: [], policy: off, visual: { ok: true, path: 'x.png', isVideo: false } });
        check('renderer: GPU off never reaches nvenc', encoders.length === 1 && encoders[0] === 'libx264' && !encoders.includes('h264_nvenc'), encoders);

        encoders.length = 0;
        const on = policy({ gpuEnabled: true }, HW.getSystemInfo());
        await Renderer.renderSceneSafe({ sceneNum: 1, workDir: tmp, warnings: [], policy: on, visual: { ok: true, path: 'x.png', isVideo: false } });
        check('renderer: GPU on uses the available hardware encoder', encoders.length === 1 && encoders[0] === 'h264_nvenc', encoders);
    } catch (err) {
        check('renderer encoder selection completed', false, (err && err.message) || String(err));
    } finally {
        HW.getSystemInfo = realGetSystemInfo;
        Renderer.renderSceneClip = realClip;
    }
}

(async () => {
    try { await encoderSelection(); }
    catch (err) { check('harness completed without throwing', false, (err && err.stack ? err.stack : String(err)).slice(0, 500)); }
    console.log('SUMMARY round29-gpu-policy pass=' + pass + ' fail=' + fail);
    if (fail) process.exitCode = 1;
})();
