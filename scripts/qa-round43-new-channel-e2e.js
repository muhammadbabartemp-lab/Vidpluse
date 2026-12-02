'use strict';
/**
 * ROUND 43 full-process proof on a NEW Autopilot test channel:
 * add channel -> optimized idea/script/metadata -> competitor-informed thumbnail
 * -> real 30s render. Local state is isolated; Flow uses the real account.
 *
 *   env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron scripts/qa-round43-new-channel-e2e.js
 */
const { app } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const cp = require('child_process');

const APPDATA = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
const REAL_USERDATA = path.join(APPDATA, 'vidpulse-ai-studio');
app.setName('vidpulse-ai-studio');
app.setPath('userData', REAL_USERDATA);

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'screenshots', 'after', 'round43-competitor-template');
const VIDEO_OUT = path.join(OUT, 'new-channel-video');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-r43-new-'));
const SETTINGS = path.join(TMP, 'settings');
const JOBS = path.join(TMP, 'jobs');
fs.mkdirSync(SETTINGS, { recursive: true });
fs.mkdirSync(JOBS, { recursive: true });
fs.mkdirSync(VIDEO_OUT, { recursive: true });
process.env.VIDPULSE_SETTINGS_DIR = SETTINGS;

const SOURCE = process.env.VIDPULSE_CHANNEL_URL || 'https://www.youtube.com/@afterthecrown-j6q';
const config = require(path.join(ROOT, 'config'));
config.paths.output = VIDEO_OUT;
config.paths.temp = path.join(TMP, 'temp');

let pass = 0;
let fail = 0;
function check(name, ok, detail) {
    if (ok) { pass++; console.log('PASS ' + name + (detail ? ' — ' + detail : '')); }
    else { fail++; console.log('FAIL ' + name + (detail ? ' — ' + detail : '')); }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

app.whenReady().then(async () => {
    const evidence = { at: new Date().toISOString(), source: SOURCE, outputDir: VIDEO_OUT, checks: { pass: 0, fail: 0 } };
    try {
        const optimizer = JSON.parse(fs.readFileSync(path.join(OUT, 'optimization-evidence.json'), 'utf8'));
        const chosen = optimizer.finalArtifacts[0];
        const template = JSON.parse(fs.readFileSync(path.join(OUT, 'workflow-evidence-aligned.json'), 'utf8')).template;
        const reference = path.join(OUT, 'competitor-contact-sheet.jpg');
        check('optimized-inputs-loaded', !!chosen && !!template && fs.existsSync(reference),
            chosen ? chosen.idea.title : 'missing');

        const jobQueue = require(path.join(ROOT, 'src', 'engine', 'jobQueue'));
        const videoSettings = require(path.join(ROOT, 'src', 'engine', 'videoSettings'));
        const engine = require(path.join(ROOT, 'src', 'engine', 'autopilotEngine'));
        jobQueue.init(JOBS);
        engine.setJobQueue({
            enqueue(payload) { return jobQueue.enqueue(videoSettings.withDefaults(payload, videoSettings.load())); }
        });

        const added = await engine.dispatch('channels-add', {
            source: SOURCE, testMode: true, webProviders: ['bing', 'google_images'],
            voiceMode: 'automatic', voiceGender: 'woman', visualMode: 'inherit', aspectRatio: '16:9'
        });
        check('new-test-channel-added', !!(added && added.ok && added.channel), added && added.channel ? added.channel.id : 'none');
        const id = added.channel.id;

        const updated = await engine.dispatch('channels-update', { id, patch: {
            name: 'After the Crown — R43 Test',
            status: 'ready',
            testMode: true,
            webProviders: ['bing', 'google_images'],
            thumbnailTemplate: template,
            thumbnailPrompt: chosen.prompt,
            thumbnailReference: reference
        } });
        check('channel-uses-optimized-workflow', updated && updated.ok === true);

        const ideaPosted = await engine.dispatch('ideas-update', { id, ideas: [{
            id: 'r43-live-idea', channelId: id, title: chosen.idea.title,
            summary: chosen.idea.summary, score: 100, status: 'new'
        }] });
        check('optimized-idea-installed', ideaPosted && ideaPosted.ok === true && ideaPosted.ideas.length === 1);

        const run = await engine.dispatch('run-start', { channelIds: [id] });
        check('real-render-queued', !!(run && run.ok && run.realJobs && run.realJobs.length === 1),
            run && run.realJobs ? JSON.stringify(run.realJobs) : 'none');
        const jobId = run.realJobs[0].jobId;
        evidence.autopilotJobId = run.realJobs[0].autopilotJobId;
        evidence.renderJobId = jobId;

        const queueJob = () => jobQueue.get(jobId);
        let job = queueJob();
        for (let i = 0; i < 480 && job && !['ready', 'failed', 'completed'].includes(job.status); i++) {
            await sleep(1500); job = queueJob();
        }
        check('preparation-finished', !!(job && job.status === 'ready'), job ? job.status + '/' + job.task : 'missing');
        if (!job || job.status !== 'ready') throw new Error('preparation did not reach ready');
        await jobQueue.renderById(jobId);
        for (let i = 0; i < 480 && job && !['completed', 'failed'].includes(job.status); i++) {
            await sleep(1500); job = queueJob();
        }
        check('render-completed', !!(job && job.status === 'completed'), job ? job.status + ' ' + (job.error || '') : 'missing');
        if (!job || job.status !== 'completed') throw new Error('new-channel render did not complete');

        const mp4 = job.videoPath || path.join(path.dirname(job.projectPath || ''), 'output.mp4');
        const thumb = job.thumbnailPath || '';
        check('mp4-saved', !!mp4 && fs.existsSync(mp4), mp4 ? path.basename(mp4) : 'none');
        check('thumbnail-saved', !!thumb && fs.existsSync(thumb), thumb ? path.basename(thumb) : 'none');
        const finalProject = jobQueue.readProject(jobId) || {};
        check('thumbnail-source-flow', finalProject.thumbnail_source === 'flow',
            String(finalProject.thumbnail_source || 'unknown'));
        evidence.video = mp4;
        evidence.thumbnail = thumb;
        evidence.project = jobQueue.readProject(jobId);
        evidence.finalIdea = chosen.idea;
        evidence.finalScript = chosen.script;
        evidence.finalMetadata = chosen.metadata;
        evidence.prompt = chosen.prompt;

        const file = path.join(OUT, 'new-channel-evidence.json');
        evidence.checks = { pass, fail };
        fs.writeFileSync(file, JSON.stringify(evidence, null, 2));
        console.log('EVIDENCE ' + file);
    } catch (e) {
        fail++;
        console.log('FAIL harness-exception — ' + String(e && e.stack ? e.stack : e));
        evidence.error = String(e && e.message ? e.message : e);
    }
    console.log('---');
    console.log('PASS ' + pass + '\nFAIL ' + fail);
    console.log('SUMMARY ROUND43 new-channel pass=' + pass + ' fail=' + fail);
    app.exit(fail ? 1 : 0);
}).catch((e) => { console.error('QA ERROR ' + (e && e.stack || e)); app.exit(1); });
