'use strict';
/**
 * ROUND 65 real end-to-end render: the production pipeline (buildStoryboard ->
 * renderStoryboard -> ffmpegRenderer) with local, keyless media and the retention
 * overlay enabled. No API keys, network media, Flow/Antigravity or AI generation.
 *
 * Voice and visuals are generated locally with ffmpeg lavfi sources, attached to
 * real scenes, then resolved by ShotTemplateEngine and rendered by the same
 * FfmpegRenderer.renderVideo path used by production jobs.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const cp = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'screenshots', 'after', 'retention-e2e');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-r65-e2e-'));
// Isolate every engine module from the user's real accounts before it is required.
process.env.VIDPULSE_SETTINGS_DIR = path.join(TMP, 'settings');
process.env.APPDATA = path.join(TMP, 'appdata');
process.env.LOCALAPPDATA = path.join(TMP, 'localappdata');
fs.mkdirSync(process.env.VIDPULSE_SETTINGS_DIR, { recursive: true });
fs.mkdirSync(process.env.APPDATA, { recursive: true });
fs.mkdirSync(process.env.LOCALAPPDATA, { recursive: true });
const config = require('../config');

fs.mkdirSync(OUT, { recursive: true });
const PROJECT = process.env.VP_E2E_OFF === '1' ? 'r65-retention-e2e-off' : 'r65-retention-e2e';
const WORK = path.join(TMP, 'work');
const OLD_OUTPUT = config.paths.output;
config.paths.output = OUT;
config.paths.temp = TMP;

const FFMPEG = config.ffmpeg && config.ffmpeg.ffmpegPath ? config.ffmpeg.ffmpegPath : 'ffmpeg';
const FFPROBE = config.ffmpeg && config.ffmpeg.ffprobePath ? config.ffmpeg.ffprobePath : 'ffprobe';

let pass = 0, fail = 0;
function check(name, ok, detail) {
    if (ok) { pass++; console.log('PASS ' + name + (detail ? ' — ' + detail : '')); }
    else { fail++; console.log('FAIL ' + name + (detail ? ' — ' + detail : '')); }
}
function run(args, ms) {
    const r = cp.spawnSync(FFMPEG, args, { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024, timeout: ms || 60000 });
    if (r.status !== 0) throw new Error((r.stderr || '').slice(-600));
    return r;
}
function probe(file) {
    const r = cp.spawnSync(FFPROBE, ['-v', 'error', '-show_entries',
        'format=duration,size:stream=index,codec_type,codec_name,width,height', '-of', 'json', file],
        { encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 });
    if (r.status !== 0) throw new Error((r.stderr || '').slice(-400));
    return JSON.parse(r.stdout || '{}');
}
function tone(file, seconds, freq) {
    run(['-y', '-v', 'error', '-f', 'lavfi', '-i',
        `aevalsrc=0.12*sin(2*PI*${freq}*t):s=22050:d=${seconds}`,
        '-ac', '1', '-ar', '22050', '-c:a', 'pcm_s16le', file]);
}
function picture(file, index, seconds) {
    const hues = ['#203050', '#503020', '#305030', '#402040'];
    run(['-y', '-v', 'error', '-f', 'lavfi', '-i',
        `color=c=${hues[index % hues.length]}:s=1280x720:r=24:d=${seconds}`,
        '-frames:v', '1', '-q:v', '3', file]);
}

(async () => {
    const evidence = { at: new Date().toISOString(), project: PROJECT, localMedia: true, overlay: true };
    try {
        const Worker = require(path.join(ROOT, 'src', 'engine', 'localPipelineWorker.js'));
        const Engine = require(path.join(ROOT, 'src', 'engine', 'shotTemplateEngine.js'));
        const Overlay = require(path.join(ROOT, 'scripts', 'retention-overlay.js'));

        const sceneCount = 4;
        const secondsEach = 1.2;
        const scenes = [
            { scene_number: 1, narration: 'An ancient empire went to war across three centuries.', visual_description: 'archive map', duration: 7.5 },
            { scene_number: 2, narration: 'A discovery changed the century.', visual_description: 'document', duration: 7.5 },
            { scene_number: 3, narration: 'The chart shows revenue doubling.', visual_description: 'bar chart', duration: 7.5 },
            { scene_number: 4, narration: 'Witnesses recalled the brutal siege.', visual_description: 'interview', duration: 7.5 }
        ];
        for (let i = 0; i < sceneCount; i++) {
            const img = path.join(TMP, `visual_${i + 1}.png`);
            const voice = path.join(TMP, `voice_${i + 1}.wav`);
            picture(img, i, secondsEach);
            tone(voice, secondsEach, 180 + i * 60);
            scenes[i].localAssetPath = img;
            scenes[i].asset_type = 'image';
            scenes[i].localAudioPath = voice;
            scenes[i].wordTimesSource = 'text';
        }

        const state = { projectId: PROJECT, desktopJobId: PROJECT, workDir: WORK,
            stages: { planned: true, voiced: true, visuals: true, aligned: true }, liveScenes: scenes,
            // Keep the real buildStoryboard path but avoid any AI/network title call.
            youtube: { title: 'Retention E2E', description: 'local test', tags: ['retention'] } };
        fs.mkdirSync(WORK, { recursive: true });

        const payload = {
            project_id: PROJECT, channel_id: 'r65-e2e-channel', projectId: PROJECT,
            user_script: scenes.map(s => s.narration).join(' '),
            video_length: 30, aspect_ratio: '16:9', image_source: 'web',
            shot_templates_enabled: false, retention_templates_enabled: process.env.VP_E2E_OFF !== '1',
            template_style: 'vintage', template_strength: 'medium', template_favorites: [],
            scenes, caption_template: 'none', animation_effect: 'random',
            workDir: WORK
        };

        const progress = [];
        const built = await Worker.buildStoryboard({ payload, state, scenes, projectId: PROJECT,
            workDir: WORK, voiceId: 'local', customAudio: null, hasCustomAudio: false,
            script: payload.user_script, report: (p, step, msg) => progress.push({ p, step, msg }) });
        const resolved = built && built.projectData && Array.isArray(built.projectData.scenes)
            ? built.projectData.scenes : scenes;
        check('build-storyboard-ran', Array.isArray(resolved) && resolved.length === sceneCount, 'scenes=' + resolved.length);
        const overlayOn = process.env.VP_E2E_OFF !== '1';
        check('retention-applied-to-every-scene', !overlayOn || resolved.every(s =>
            Array.isArray(s.retention_templates) && s.retention_templates.length === 4 &&
            Object.keys(s.template_ids || {}).length === 4 && !!s.retention_direction),
            'first=' + JSON.stringify(resolved[0] && resolved[0].template_ids));
        check('source-catalogue-not-applied-when-disabled', resolved.every(s => !(s.template_ids || {}).shot_layouts));
        check('overlay-off-has-no-retention', overlayOn || resolved.every(s => !s.retention_templates));
        const cueBases = resolved.flatMap(s => (s.retention_templates || []).filter(t => t.category === 'sfx_cues').map(t => t.base));
        check('sfx-cues-selected', !overlayOn || cueBases.length > 0, cueBases.join(',') || 'none (off)');

        const renderPayload = Object.assign({}, payload, { scenes: resolved, workDir: WORK });
        const result = await Worker.renderStoryboard(renderPayload, (p) => progress.push(p));
        const mp4 = result && result.outputPath ? result.outputPath : path.join(OUT, PROJECT + '.mp4');
        // The real render path is exercised even when the overlay is off (A/B control run).
        if (!overlayOn) evidence.controlRun = true;
        check('final-mp4-exists', fs.existsSync(mp4), mp4);
        const info = probe(mp4);
        const duration = Number(info.format && info.format.duration) || 0;
        const streams = info.streams || [];
        check('mp4-has-video', streams.some(s => s.codec_type === 'video'), streams.map(s => s.codec_type).join(','));
        check('mp4-has-audio', streams.some(s => s.codec_type === 'audio'));
        check('mp4-duration-30s', duration >= 27 && duration <= 34, duration.toFixed(2) + 's');
        check('mp4-non-empty', fs.statSync(mp4).size > 20000, fs.statSync(mp4).size + ' bytes');

        evidence.project = {
            path: mp4, duration, size: fs.statSync(mp4).size,
            streams: streams.map(s => ({ type: s.codec_type, codec: s.codec_name, width: s.width, height: s.height })),
            templateIds: resolved.map(s => s.template_ids),
            retentionDirection: resolved.map(s => s.retention_direction),
            sfxCueBases: cueBases,
            warnings: result && result.warnings ? result.warnings : [],
            progressSteps: [...new Set(progress.map(p => p.step || p && p.step).filter(Boolean))]
        };
        const renderWarnings = evidence.project.warnings.filter(w => !/No active Google Flow account; thumbnail extracted/i.test(w));
        check('no-render-warning', renderWarnings.length === 0, renderWarnings.join(' | ') || 'only expected local-thumbnail note');
        fs.writeFileSync(path.join(OUT, (process.env.VP_E2E_OFF === '1' ? 'e2e-evidence-off.json' : 'e2e-evidence.json')), JSON.stringify(evidence, null, 2));
    } catch (err) {
        fail++;
        console.log('FAIL harness-exception — ' + ((err && err.stack) || err).toString().slice(0, 900));
        evidence.error = String(err && err.message || err).slice(0, 900);
        try { fs.writeFileSync(path.join(OUT, 'e2e-evidence.json'), JSON.stringify(evidence, null, 2)); } catch (_) {}
    } finally {
        config.paths.output = OLD_OUTPUT;
    }
    console.log('---');
    console.log('E2E_RENDER PASS ' + pass + ' / FAIL ' + fail);
    process.exitCode = fail ? 1 : 0;
})();
