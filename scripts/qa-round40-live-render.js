'use strict';
/* ROUND 40 lead harness: drive the real Autopilot engine and real jobQueue from
 * a channel URL through a 30-second test-mode video and save the MP4 under the
 * evidence folder. The raw YouTube Data API key is read only from env and is
 * never printed, logged or written to evidence.
 */
const { app } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const cp = require('child_process');

const APPDATA = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
const REAL_USERDATA = path.join(APPDATA, 'vidpulse-ai-studio');
// Keep Flow/Antigravity account discovery pointed at the real app profile while
// VIDPULSE_SETTINGS_DIR isolates autopilot and job state for this harness.
app.setName('vidpulse-ai-studio');
app.setPath('userData', REAL_USERDATA);

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'screenshots', 'after', 'round40-autopilot-e2e');
const RENDER_OUT = path.join(OUT, 'video');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-r40-live-'));
const SETTINGS = path.join(TMP, 'settings');
const JOBS = path.join(TMP, 'jobs');
fs.mkdirSync(SETTINGS, { recursive: true });
fs.mkdirSync(JOBS, { recursive: true });
fs.mkdirSync(RENDER_OUT, { recursive: true });
process.env.VIDPULSE_SETTINGS_DIR = SETTINGS;

const KEY = (process.env.VIDPULSE_YT_DATA_API_KEY || '').trim();
const SOURCE = process.env.VIDPULSE_CHANNEL_URL || 'https://www.youtube.com/@afterthecrown-j6q';
const MAX_WAIT_MS = 12 * 60 * 1000;

const config = require(path.join(ROOT, 'config'));
config.paths.output = RENDER_OUT;
config.paths.temp = path.join(TMP, 'temp');

let pass = 0;
let fail = 0;
function check(name, ok, detail) {
    if (ok) { pass++; console.log('PASS ' + name + (detail ? ' — ' + detail : '')); }
    else { fail++; console.log('FAIL ' + name + (detail ? ' — ' + detail : '')); }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Guard the empty-key case: String.replace('', ...) would prefix every line
// with <redacted>, and includes('') would always report a leaked secret.
function safe(s) {
    const value = String(s === undefined || s === null ? '' : s);
    return KEY ? value.replace(KEY, '<redacted>') : value;
}

app.whenReady().then(async () => {
    const started = Date.now();
    const evidence = {
        at: new Date().toISOString(),
        source: SOURCE,
        settingsDir: SETTINGS,
        outputDir: RENDER_OUT,
        steps: [],
        checks: { pass: 0, fail: 0 }
    };
    const step = (name, detail) => { evidence.steps.push({ name, at: new Date().toISOString(), detail: safe(detail || '') }); };

    try {
        const jobQueue = require(path.join(ROOT, 'src', 'engine', 'jobQueue'));
        const videoSettings = require(path.join(ROOT, 'src', 'engine', 'videoSettings'));
        const engine = require(path.join(ROOT, 'src', 'engine', 'autopilotEngine'));
        const api = require(path.join(ROOT, 'src', 'engine', 'youtubeDataApi'));
        jobQueue.init(JOBS);
        const realBridge = {
            enqueue(payload) {
                return jobQueue.enqueue(videoSettings.withDefaults(payload, videoSettings.load()));
            }
        };
        check('render-bridge-installed', engine.setJobQueue(realBridge) === true);

        let identity = null;
        if (KEY) {
            const lookup = await api.lookupChannel(SOURCE, KEY);
            check('data-api-channel-lookup', lookup.ok === true, lookup.ok ? lookup.channel.title : lookup.code);
            identity = lookup.channel || null;
        } else {
            console.log('NOTE no key supplied to live render harness; channel identity stays local');
        }

        const added = await engine.dispatch('channels-add', {
            source: SOURCE, scope: 'latest30', transcriptLimit: 3, auto: true,
            testMode: true, webProviders: ['bing', 'google_images']
        });
        const channelId = added && added.channel && added.channel.id;
        check('channel-added', !!channelId, channelId || 'no-id');
        if (!channelId) throw new Error('channel-add failed');

        if (identity && identity.title) {
            await engine.dispatch('channels-update', { id: channelId, patch: {
                name: identity.title, handle: identity.handle,
                notes: `YouTube Data API: ${identity.subscribers} subscribers, ${identity.videoCount} videos.`
            } });
            step('data-api-identity-applied', identity.title);
        }

        await engine.dispatch('channels-research', { id: channelId, force: true });
        const angled = await engine.dispatch('angles-suggest', { id: channelId, kind: 'micro', count: 6 });
        const firstAngle = angled && angled.angles && angled.angles[0];
        if (firstAngle) await engine.dispatch('niche-pick', { id: channelId, angleId: firstAngle.id });
        await engine.dispatch('ideas-generate', { id: channelId, count: 6 });
        step('channel-analysis-complete', channelId);

        const run = await engine.dispatch('run-start', { channelIds: [channelId] });
        const realJob = run && run.realJobs && run.realJobs[0];
        check('real-render-job-queued', !!realJob, realJob ? realJob.jobId : JSON.stringify({ ok: run && run.ok, error: run && run.error }));
        if (!realJob) throw new Error('run-start did not queue a real job');

        const jobId = realJob.jobId;
        const queueJob = () => jobQueue.get(jobId);
        let job = queueJob();
        while (job && !['ready', 'failed', 'completed'].includes(job.status) && Date.now() - started < MAX_WAIT_MS) {
            await sleep(1000); job = queueJob();
        }
        check('preparation-finished', !!(job && job.status === 'ready'), job ? job.status + '/' + job.task : 'missing');
        if (!job || job.status !== 'ready') throw new Error('preparation did not reach ready');

        const project = jobQueue.readProject(jobId);
        check('project-json-written', !!project && Array.isArray(project.scenes) && project.scenes.length > 0,
            project ? 'scenes=' + project.scenes.length : 'no-project');
        check('project-duration-30s', !!project && project.video_length === 30, project ? String(project.video_length) : 'none');
        check('project-web-image-source', !!project && project.image_source === 'web');
        check('project-provider-identity', !!project && Array.isArray(project.web_image_providers) &&
            project.web_image_providers.includes('bing') && project.web_image_providers.includes('google_images'),
            project ? JSON.stringify(project.web_image_providers) : 'none');
        const sceneProviders = project && Array.isArray(project.scenes)
            ? project.scenes.map(s => s.provider || s.image_provider || '').filter(Boolean) : [];
        check('scene-provider-recorded', sceneProviders.length > 0, 'scenes=' + sceneProviders.length + ' providers=' + [...new Set(sceneProviders)].join(','));
        check('quality-report-present', !!project && !!project.quality &&
            !!project.quality.idea && !!project.quality.script && !!project.quality.metadata && !!project.quality.thumbnail,
            project && project.quality ? JSON.stringify(Object.keys(project.quality)) : 'none');
        step('prepare-proof', JSON.stringify({ scenes: project && project.scenes && project.scenes.length, providers: sceneProviders }));

        await jobQueue.renderById(jobId);
        job = queueJob();
        while (job && !['completed', 'failed'].includes(job.status) && Date.now() - started < MAX_WAIT_MS) {
            await sleep(1000); job = queueJob();
        }
        check('render-completed', !!(job && job.status === 'completed'), job ? job.status + ' ' + safe(job.error || '') : 'missing');
        if (!job || job.status !== 'completed') throw new Error('render did not complete');

        const mp4 = job.videoPath || (job.projectPath ? path.join(path.dirname(job.projectPath), 'output.mp4') : '');
        check('mp4-file-exists', !!mp4 && fs.existsSync(mp4), mp4 ? path.basename(mp4) : 'no-path');
        if (mp4 && fs.existsSync(mp4)) {
            const probe = cp.spawnSync(config.ffmpeg.ffprobePath,
                ['-v', 'error', '-show_entries', 'format=duration,size', '-of', 'json', mp4], { encoding: 'utf8' });
            let parsed = null;
            try { parsed = JSON.parse(probe.stdout || '{}'); } catch (e) { /* handled below */ }
            const duration = parsed && parsed.format ? Number(parsed.format.duration) : 0;
            const size = parsed && parsed.format ? Number(parsed.format.size) : fs.statSync(mp4).size;
            check('mp4-duration-near-30s', duration >= 25 && duration <= 40, duration.toFixed(1) + 's');
            check('mp4-non-empty', size > 100000, size + ' bytes');
            evidence.video = { path: mp4, durationSeconds: duration, sizeBytes: size };
            step('render-proof', JSON.stringify(evidence.video));
        }

        const finalProject = jobQueue.readProject(jobId) || project;
        const thumbnailPath = job.thumbnailPath || (finalProject && finalProject.thumbnail_path) || '';
        check('thumbnail-generated', !!thumbnailPath && fs.existsSync(thumbnailPath),
            thumbnailPath ? path.basename(thumbnailPath) + ' source=' + safe((finalProject && finalProject.thumbnail_source) || '') : 'none');
        evidence.thumbnail = { path: thumbnailPath, source: (finalProject && finalProject.thumbnail_source) || '' };

        const logs = jobQueue.logs(jobId) || [];
        // JobQueue.log() stores the line in `text`, not `message`.
        const logText = logs.map(l => safe(l.text || '')).join('\n');
        check('pipeline-logged-progress', logs.length > 5 && logText.trim().length > 0, 'lines=' + logs.length);
        evidence.logs = logs.slice(-30).map(l => ({ at: l.at || '', level: l.level || '', message: safe(l.text || '') }));
        const thumbnailSource = (finalProject && finalProject.thumbnail_source) || '';
        const fallbackWarning = /thumbnail/i.test(logText) &&
            /instead|fallback|did not return|could not|failed|used a frame/i.test(logText);
        if (thumbnailSource !== 'flow') {
            check('thumbnail-fallback-warning', fallbackWarning,
                'source=' + thumbnailSource + ' warning=' + fallbackWarning);
        }
        evidence.thumbnail.fallbackWarning = fallbackWarning;
        evidence.quality = finalProject && (finalProject.quality || finalProject.qualityReport) ? (finalProject.quality || finalProject.qualityReport) : null;
        evidence.autopilotJob = { id: realJob.autopilotJobId, renderJobId: jobId, testMode: true };
    } catch (err) {
        fail++;
        console.log('FAIL harness-exception — ' + safe((err && err.message) || err));
        evidence.error = safe((err && err.message) || err);
    }

    evidence.checks = { pass, fail };
    evidence.durationMs = Date.now() - started;
    const evidenceFile = path.join(OUT, 'live-render-evidence.json');
    fs.writeFileSync(evidenceFile, JSON.stringify(evidence, null, 2));
    check('no-secret-in-evidence', !KEY || !JSON.stringify(evidence).includes(KEY));
    evidence.checks = { pass, fail };
    fs.writeFileSync(evidenceFile, JSON.stringify(evidence, null, 2));
    console.log('EVIDENCE ' + evidenceFile);
    console.log('---');
    console.log('PASS ' + pass + '\nFAIL ' + fail);
    console.log('SUMMARY ROUND40 live render pass=' + pass + ' fail=' + fail);
    app.quit();
    setTimeout(() => process.exit(fail ? 1 : 0), 300);
});
