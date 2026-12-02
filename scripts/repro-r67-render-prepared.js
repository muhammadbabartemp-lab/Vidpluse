'use strict';
/**
 * ROUND 67 reproduction: render the exact prepared Elon Musk job twice.
 *  ON  = project.json as saved (shot templates + retention + motion).
 *  OFF = same assets/voice/motion, template + retention fields removed.
 *
 * Read-only against the user's original workdir: the project and assets are
 * copied into the evidence folder, and all absolute paths are rewritten.
 *
 * Run:
 *   node scripts/repro-r67-render-prepared.js
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'screenshots', 'after', 'r67-template-repro');
const SRC = 'C:\\Users\\shabb\\.vidpulse-studio\\temp\\vp_1796213231344_28e073';
const PROJECT = path.join(SRC, 'project.json');
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
fs.mkdirSync(OUT, { recursive: true });

const config = require(path.join(ROOT, 'config'));
const W = require(path.join(ROOT, 'src', 'engine', 'localPipelineWorker'));

function copyWorkdir(tag) {
    const dest = path.join(OUT, `work-${tag}-${stamp}`);
    fs.cpSync(SRC, dest, { recursive: true });
    return dest;
}
function rewrite(project, workDir, tag) {
    const srcPrefix = SRC.toLowerCase();
    project.workDir = workDir;
    project.projectId = `${project.projectId}_r67_${tag}`;
    project.project_id = project.projectId;
    delete project.desktopJobId;
    project.thumbnail_template = null;
    project.thumbnail_prompt = '';
    project.thumbnail_reference = '';
    for (const scene of project.scenes || []) {
        for (const key of ['localAssetPath', 'localAudioPath', 'local_media_path', 'local_path']) {
            const value = scene[key];
            if (typeof value === 'string' && value.toLowerCase().startsWith(srcPrefix)) {
                scene[key] = path.join(workDir, path.basename(value));
            }
        }
        if (typeof scene.media_url === 'string' && scene.media_url.toLowerCase().includes(srcPrefix.replace(/\\/g, '/'))) {
            scene.media_url = 'file:///' + path.join(workDir, path.basename(scene.media_url)).replace(/\\/g, '/');
        }
    }
    return project;
}
function ffprobe(file) {
    const r = cp.spawnSync(config.ffmpeg.ffprobePath, ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', file], { encoding: 'utf8' });
    if (r.status !== 0) return { error: String(r.stderr || '').slice(0, 300) };
    return JSON.parse(r.stdout);
}
function pixelAt(file, x, y) {
    const r = cp.spawnSync(config.ffmpeg.binaryPath, [
        '-v', 'error', '-i', file, '-vf', `format=rgb24,crop=1:1:${x}:${y}`,
        '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'
    ], { maxBuffer: 1024 * 1024 });
    const b = r.stdout || Buffer.alloc(0);
    return [b[0], b[1], b[2]];
}
function signalStat(file, key) {
    const r = cp.spawnSync(config.ffmpeg.binaryPath, [
        '-v', 'info', '-i', file, '-vf', `signalstats,metadata=print:key=${key}`,
        '-frames:v', '1', '-f', 'null', '-'
    ], { encoding: 'utf8' });
    const text = String(r.stderr || '') + String(r.stdout || '');
    const matches = text.match(new RegExp(key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '=([-\\d.]+)', 'g')) || [];
    const last = matches[matches.length - 1];
    return last ? Number(last.split('=')[1]) : null;
}
function audioLevels(file) {
    const r = cp.spawnSync(config.ffmpeg.binaryPath, ['-v', 'info', '-i', file, '-af', 'volumedetect', '-f', 'null', '-'], { encoding: 'utf8' });
    const text = String(r.stderr || '') + String(r.stdout || '');
    const mean = text.match(/mean_volume:\s*([-\d.]+)\s*dB/);
    const max = text.match(/max_volume:\s*([-\d.]+)\s*dB/);
    return { meanDb: mean ? Number(mean[1]) : null, maxDb: max ? Number(max[1]) : null };
}
function extractFrame(file, t, out) {
    const r = cp.spawnSync(config.ffmpeg.binaryPath, ['-y', '-v', 'error', '-ss', String(t), '-i', file, '-frames:v', '1', out], { encoding: 'utf8' });
    return r.status === 0 && fs.existsSync(out);
}

async function render(tag, mutate) {
    const workDir = copyWorkdir(tag);
    const project = rewrite(JSON.parse(fs.readFileSync(PROJECT, 'utf8')), workDir, tag);
    mutate(project);
    const outputDir = path.join(OUT, `render-${tag}-${stamp}`);
    fs.mkdirSync(outputDir, { recursive: true });
    config.paths.output = outputDir;
    const logs = [];
    const result = await W.renderStoryboard(project, (e) => {
        if (e && e.message) logs.push(`${e.percent || ''}% ${e.message}`);
    });
    return { tag, workDir, outputDir, result, logs };
}

(async () => {
    const on = await render('on', (p) => {
        p.shotTemplatesEnabled = true;
        p.retentionTemplatesEnabled = true;
        p.templateOverlaysEnabled = true;
    });
    const off = await render('off', (p) => {
        p.shotTemplatesEnabled = false;
        p.retentionTemplatesEnabled = false;
        p.templateOverlaysEnabled = false;
        p.shotDirection = '';
        for (const s of p.scenes || []) {
            delete s.template_ids;
            delete s.film_look;
            delete s.retention_templates;
            delete s.retention_direction;
            delete s.shot_direction;
            delete s.motion_source;
            delete s.motion_cue;
        }
    });

    const onMp4 = on.result.videoPath;
    const offMp4 = off.result.videoPath;
    const probe = ffprobe(onMp4);
    const video = (probe.streams || []).find(s => s.codec_type === 'video') || {};
    const w = Number(video.width) || 1920;
    const h = Number(video.height) || 1080;
    const ax = Math.round(w * 0.04);
    const ay = Math.round(h * 0.05);
    const ah = Math.max(6, Math.round(h * 0.008));
    const px = ax + 12;
    const py = ay + Math.floor(ah / 2);
    const frames = [];
    for (const t of [1, 5, 10]) {
        const onFrame = path.join(OUT, `on-${t}s-${stamp}.png`);
        const offFrame = path.join(OUT, `off-${t}s-${stamp}.png`);
        const okOn = extractFrame(onMp4, t, onFrame);
        const okOff = extractFrame(offMp4, t, offFrame);
        const onHash = okOn ? crypto.createHash('sha256').update(fs.readFileSync(onFrame)).digest('hex').slice(0, 16) : null;
        const offHash = okOff ? crypto.createHash('sha256').update(fs.readFileSync(offFrame)).digest('hex').slice(0, 16) : null;
        frames.push({ t, onFrame, offFrame, onHash, offHash, distinct: !!onHash && onHash !== offHash });
    }
    const proof = {
        at: new Date().toISOString(),
        sourceProject: PROJECT,
        on: { mp4: onMp4, bytes: fs.existsSync(onMp4) ? fs.statSync(onMp4).size : null, logs: on.logs.slice(-12) },
        off: { mp4: offMp4, bytes: fs.existsSync(offMp4) ? fs.statSync(offMp4).size : null, logs: off.logs.slice(-12) },
        streams: (probe.streams || []).map(s => ({ type: s.codec_type, codec: s.codec_name, width: s.width, height: s.height })),
        accent: {
            at: [px, py],
            on: pixelAt(frames[0].onFrame, px, py),
            off: pixelAt(frames[0].offFrame, px, py),
            distance: pixelAt(frames[0].onFrame, px, py).reduce((n, v, i) => n + Math.abs(v - pixelAt(frames[0].offFrame, px, py)[i]), 0)
        },
        saturation: { on: signalStat(frames[0].onFrame, 'lavfi.signalstats.SATAVG'), off: signalStat(frames[0].offFrame, 'lavfi.signalstats.SATAVG') },
        audio: { on: audioLevels(onMp4), off: audioLevels(offMp4) },
        frames
    };
    const evidencePath = path.join(OUT, `repro-${stamp}.json`);
    fs.writeFileSync(evidencePath, JSON.stringify(proof, null, 2), 'utf8');
    console.log(JSON.stringify({ evidencePath, ...proof }, null, 2));
})().catch(err => {
    console.error('REPRO FAILED', err && err.stack || err);
    process.exit(1);
});
