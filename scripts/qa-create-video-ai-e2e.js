'use strict';
/**
 * Real-Electron Create Video E2E: drive the left main "Create Video" wizard
 * with script mode, a 30-second script, a real voice, 16:9, AI images (web
 * images removed), templates + retention/sound overlay ON, and "No captions".
 *
 * The harness uses the real UI controls and the real jobQueue / renderer.
 * Flow account discovery and Antigravity credentials stay in the real user
 * profile; job state, temp media and output are isolated under a temp dir and
 * the evidence folder. No secret is written to evidence.
 *
 * Run:
 *   env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron scripts/qa-create-video-ai-e2e.js
 */
const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const cp = require('child_process');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'screenshots', 'after', 'create-video-ai-e2e');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-create-ai-e2e-'));
const SETTINGS = path.join(TMP, 'settings');
const JOBS = path.join(TMP, 'jobs');
const RENDER_OUT = path.join(OUT, 'render');
fs.mkdirSync(SETTINGS, { recursive: true });
fs.mkdirSync(JOBS, { recursive: true });
fs.mkdirSync(RENDER_OUT, { recursive: true });

process.env.VIDPULSE_SETTINGS_DIR = SETTINGS;
const REAL_USERDATA = path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'vidpulse-ai-studio');
app.setName('vidpulse-ai-studio');
app.setPath('userData', REAL_USERDATA);

const mk = require(path.join(ROOT, 'ota', 'master-keys.js'));
mk.hook(app);

const config = require(path.join(ROOT, 'config'));
config.paths.output = RENDER_OUT;
config.paths.temp = path.join(TMP, 'temp');

const jobQueue = require(path.join(ROOT, 'src', 'engine', 'jobQueue'));
const videoSettings = require(path.join(ROOT, 'src', 'engine', 'videoSettings'));
const FlowImageEngine = require(path.join(ROOT, 'src', 'engine', 'flowImageEngine'));
const FlowAccountManager = require(path.join(ROOT, 'src', 'engine', 'flowAccountManager'));
const AntigravityManager = require(path.join(ROOT, 'src', 'engine', 'antigravityManager'));
const FfmpegRenderer = require(path.join(ROOT, 'src', 'engine', 'ffmpegRenderer'));
jobQueue.init(JOBS);

const SCRIPT = [
    'The story begins in 1826, on a rooftop in France.',
    'Nicéphore Niépce pointed a wooden camera at his courtyard and left it open for eight hours.',
    'What emerged was not a perfect picture.',
    'It was a blurry view of buildings, a tree, and light itself, burned onto a pewter plate.',
    'For the first time, a machine had held a moment still.',
    'That imperfect frame became the ancestor of every photograph, every film, and every memory we now carry in our pockets.'
].join(' ');
const VOICE_ID = 'en-US-CoraNeural';
const VIDEO_TITLE = 'The First Photograph — 1826';
const MAX_PREP_MS = 15 * 60 * 1000;
const MAX_RENDER_MS = 20 * 60 * 1000;

let pass = 0;
let fail = 0;
const consoleErrors = [];
const queuedPayloads = [];
const queuedJobs = [];
const evidence = {
    at: new Date().toISOString(),
    mode: 'Create Video / Paste Script / AI images / templates / no captions',
    script: SCRIPT,
    scriptWords: SCRIPT.trim().split(/\s+/).length,
    outputDir: OUT,
    tempDir: TMP,
    steps: [],
    screenshots: [],
    checks: { pass: 0, fail: 0 }
};

function check(name, ok, detail) {
    if (ok) {
        pass++;
        console.log('PASS ' + name + (detail ? ' — ' + detail : ''));
    } else {
        fail++;
        console.log('FAIL ' + name + (detail ? ' — ' + detail : ''));
    }
    evidence.checks = { pass, fail };
}
function step(name, detail) {
    evidence.steps.push({ at: new Date().toISOString(), name, detail: detail || '' });
    console.log('STEP ' + name + (detail ? ' — ' + detail : ''));
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function js(win, code) {
    return win.webContents.executeJavaScript(code, true);
}
async function waitFor(win, expression, tries = 160, interval = 250) {
    for (let i = 0; i < tries; i++) {
        try {
            if (await js(win, expression)) return true;
        } catch (_) {}
        await sleep(interval);
    }
    return false;
}
async function waitNode(fn, tries = 120, interval = 250) {
    for (let i = 0; i < tries; i++) {
        if (await fn()) return true;
        await sleep(interval);
    }
    return false;
}
async function shot(win, name, selector) {
    if (selector) {
        await js(win, `(function(){var e=document.querySelector(${JSON.stringify(selector)});if(e)e.scrollIntoView({block:'center'});return true;})()`);
    }
    await js(win, 'window.__qaPaint=false; requestAnimationFrame(function(){requestAnimationFrame(function(){window.__qaPaint=true;});}); true');
    await waitFor(win, 'window.__qaPaint===true', 20, 100);
    let png = null;
    for (let i = 0; i < 5; i++) {
        try {
            const image = await win.webContents.capturePage();
            const candidate = image.toPNG();
            if (candidate && candidate.length > 2000) { png = candidate; break; }
        } catch (e) {
            console.log('CAPTURE_RETRY ' + name + ' ' + String(e).slice(0, 120));
        }
        await sleep(200);
    }
    if (!png) throw new Error('capturePage produced an empty PNG for ' + name);
    const file = path.join(OUT, name + '.png');
    fs.writeFileSync(file, png);
    evidence.screenshots.push({ name, file, bytes: png.length });
    console.log('SHOT ' + file + ' bytes=' + png.length);
}
function probe(file) {
    const result = cp.spawnSync(config.ffmpeg.ffprobePath, [
        '-v', 'error',
        '-show_entries', 'format=duration,size',
        '-show_entries', 'stream=codec_type,codec_name,width,height',
        '-of', 'json', file
    ], { encoding: 'utf8' });
    let parsed = null;
    try { parsed = JSON.parse(result.stdout || '{}'); } catch (_) {}
    return parsed || {};
}
function audioLevels(file) {
    const result = cp.spawnSync(config.ffmpeg.binaryPath, [
        '-v', 'info', '-i', file, '-af', 'volumedetect', '-f', 'null', '-'
    ], { encoding: 'utf8' });
    const text = String(result.stderr || '') + String(result.stdout || '');
    const mean = text.match(/mean_volume:\s*([-\d.]+)\s*dB/);
    const max = text.match(/max_volume:\s*([-\d.]+)\s*dB/);
    return { meanDb: mean ? Number(mean[1]) : null, maxDb: max ? Number(max[1]) : null };
}
function signalStat(file, key) {
    const result = cp.spawnSync(config.ffmpeg.binaryPath, [
        '-v', 'info', '-i', file,
        '-vf', `signalstats,metadata=print:key=${key}`,
        '-frames:v', '1', '-f', 'null', '-'
    ], { encoding: 'utf8' });
    const text = String(result.stderr || '') + String(result.stdout || '');
    const matches = text.match(new RegExp(key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '=([-\\d.]+)', 'g')) || [];
    const last = matches[matches.length - 1];
    return last ? Number(last.split('=')[1]) : null;
}
function pixelAt(file, x, y) {
    const result = cp.spawnSync(config.ffmpeg.binaryPath, [
        '-v', 'error', '-i', file, '-vf', `format=rgb24,crop=1:1:${x}:${y}`,
        '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'
    ], { maxBuffer: 1024 * 1024 });
    const buf = result.stdout || Buffer.alloc(0);
    return [buf[0], buf[1], buf[2]];
}
function safeAccountList(accounts) {
    return (accounts || []).map((a) => ({
        id: a.id || a.email || a.name || '',
        email: a.email || '',
        active: a.active === true || a.isActive === true
    }));
}

const stubs = {
    'get-license': async () => null,
    'save-license': async () => ({ ok: true }),
    'clear-license': async () => ({ ok: true }),
    'get-device-id': async () => 'qa-create-video-ai-e2e',
    'local-license-activate': async () => ({}),
    'local-license-check': async () => ({}),
    'local-offline-session': async () => mk.offlineSession('qa-create-video-ai-e2e'),
    'ota-status': async () => ({}),
    'ota-check': async () => ({}),
    'ota-restart': async () => ({}),
    'get-install-info': async () => ({}),
    'get-app-version': async () => '1.1.54',
    'get-config': async () => ({}),
    'set-config': async () => ({}),
    'get-system-info': async () => ({}),
    'get-auth': async () => ({ token: 'qa-local-token', user: { id: 'qa-local', email: 'qa-local@vidpulse.test', name: 'QA Local' } }),
    'save-auth': async () => true,
    'clear-auth': async () => true,
    'avatars-list': async () => ({ ok: true, avatars: [] }),
    'stock-media-keys-get': async () => ({ ok: true, pexels: false, pixabay: false }),
    'stock-media-keys-save': async () => ({ ok: true }),
    'video-settings-get': async () => ({ ok: true, settings: videoSettings.load(), defaults: videoSettings.defaults() }),
    'video-settings-save': async () => ({ ok: true }),
    'character-lock-image-get': async () => ({ ok: true, path: '' }),
    'character-lock-image-save': async () => ({ ok: true, path: '' }),
    'character-lock-image-clear': async () => ({ ok: true }),
    'visual-provider-prefs-get': async () => ({
        ok: true, bing: true, google: true,
        web: { bing: true, google: true },
        stock_images: { gvids: false, commons: false, nasa: false },
        stock_videos: { gvids: false, commons: false, archive: false }
    }),
    'visual-provider-prefs-save': async (event, prefs) => Object.assign({ ok: true }, prefs || {}),
    'groq-key-status': async () => ({ ok: true, configured: false, masked: '' }),
    'groq-key-save': async () => ({ ok: true, configured: false, masked: '' }),
    'groq-key-test': async () => ({ ok: true, status: 'missing' }),
    'edge-voices': async () => [
        { voice_id: VOICE_ID, name: 'Cora', gender: 'Female', locale: 'en-US', provider: 'edge' }
    ],
    'tiktok-voices': async () => ({ voices: [] }),
    'gvids-voices': async () => ({ voices: [] }),
    'image-presets-list': async () => ({ ok: true, presets: [] }),
    'caption-style-previews': async () => [],
    'caption-style': async () => null,
    'niches-list': async () => [],
    'media-search': async () => ({ results: [] }),
    'youtube-status': async () => ({ ok: true, destinations: [], enabled: false }),
    'youtube-queue': async () => ({ ok: true, items: [] }),
    'ytc-accounts-get': async () => ({ ok: true, accounts: [] }),
    'autopilot-state': async () => ({ ok: true, state: { channels: [], variety: [] } }),
    'autopilot-action': async () => ({ ok: true }),
    'open-external': async () => true,
    'flow-accounts-list': async () => ({ ok: true, accounts: safeAccountList(FlowAccountManager.listAccounts()) }),
    'flow-accounts-set-active': async () => ({ ok: true }),
    'flow-accounts-remove': async () => ({ ok: true }),
    'flow-login-window': async () => ({ ok: true }),
    'antigravity-status': async () => AntigravityManager.checkProxyStatus(),
    'antigravity-accounts': async () => ({ ok: true, accounts: safeAccountList(AntigravityManager.listAccounts()) }),
    'tiktok-accounts-list': async () => ({ ok: true, accounts: [] }),
    'gvids-accounts-list': async () => ({ ok: true, accounts: [] }),
    'flow-status': async (event, force) => {
        try {
            return await FlowImageEngine.status(!!force);
        } catch (err) {
            return { connected: false, message: String(err && err.message || err) };
        }
    },
    'jobs-enqueue': async (event, payload) => {
        queuedPayloads.push(payload);
        const job = jobQueue.enqueue(videoSettings.withDefaults(payload || {}, videoSettings.load()));
        queuedJobs.push(job);
        return job;
    },
    'jobs-list': async () => jobQueue.list()
};
Object.entries(stubs).forEach(([channel, fn]) => ipcMain.handle(channel, fn));

function writeEvidence() {
    evidence.checks = { pass, fail };
    evidence.consoleErrors = consoleErrors.slice();
    fs.writeFileSync(path.join(OUT, 'create-video-ai-e2e-evidence.json'), JSON.stringify(evidence, null, 2));
}

app.whenReady().then(async () => {
    let win = null;
    try {
        const flowAccounts = FlowAccountManager.listAccounts().length;
        const agAccounts = AntigravityManager.listAccounts().length;
        const agStatus = await AntigravityManager.checkProxyStatus().catch(() => ({}));
        const flowStatus = await FlowImageEngine.status(false).catch(() => ({ connected: false }));
        evidence.accounts = {
            flowAccounts,
            antigravityAccounts: agAccounts,
            antigravityOnline: agStatus.online === true,
            flowConnected: flowStatus.connected === true,
            flowPool: flowStatus.is_pool === true
        };
        check('flow-account-connected', flowStatus.connected === true, 'accounts=' + flowAccounts);
        check('antigravity-account-online', agStatus.online === true && agAccounts > 0, 'accounts=' + agAccounts);

        win = new BrowserWindow({
            width: 1440,
            height: 1200,
            show: true,
            webPreferences: {
                preload: path.join(ROOT, 'preload.js'),
                contextIsolation: true,
                nodeIntegration: false,
                sandbox: false
            }
        });
        win.webContents.on('console-message', (event, level, message) => {
            if (level === 2) consoleErrors.push(String(message || '').slice(0, 500));
        });
        await win.loadFile(path.join(ROOT, 'src', 'app', 'index.html'), { hash: 'generate' });
        check('app-loaded', await waitFor(win, '!!window.Dashboard && !!window.showView && !!document.getElementById("generate-btn")', 200));
        await js(win, `(function(){
          var s=document.createElement('style');
          s.textContent='*,*::before,*::after{animation:none!important;transition:none!important;opacity:1!important;visibility:visible!important;scroll-behavior:auto!important}';
          document.head.appendChild(s);
          window.confirm=function(){return true};
          return true;
        })()`);
        await js(win, `window.showView('generate'); true`);
        await sleep(300);
        await shot(win, '01-create-video-initial', '#view-generate');

        // Step 1 — Paste Script + explicit 30-second length.
        await js(win, `(function(){
          if(window.Dashboard && Dashboard.setScriptMode) Dashboard.setScriptMode('script');
          var s=document.getElementById('script-input');
          if(s){ s.value=${JSON.stringify(SCRIPT)}; s.dispatchEvent(new Event('input',{bubbles:true})); }
          var l=document.getElementById('length-select');
          if(l){ l.value='30'; l.dispatchEvent(new Event('change',{bubbles:true})); }
          var t=document.getElementById('video-title-input');
          if(t){ t.value=${JSON.stringify(VIDEO_TITLE)}; t.dispatchEvent(new Event('input',{bubbles:true})); }
          return true;
        })()`);
        check('step1-script-pasted', await waitFor(win, `document.getElementById('script-input') && document.getElementById('script-input').value.length > 100`));
        await shot(win, '02-step1-script-pasted', '#group-script-input');

        // Step 2 — Voice & Audio.
        await js(win, `window.Dashboard && Dashboard.goToWizardStep(2,true); true`);
        check('voice-options-loaded', await waitFor(win, `document.getElementById('voice-select') && document.getElementById('voice-select').options.length > 0`, 200));
        await js(win, `(function(){
          var v=document.getElementById('voice-select');
          if(v){ v.value=${JSON.stringify(VOICE_ID)}; v.dispatchEvent(new Event('change',{bubbles:true})); }
          var sp=document.getElementById('voice-speed-select');
          if(sp){ sp.value='1'; sp.dispatchEvent(new Event('input',{bubbles:true})); }
          var lang=document.getElementById('language-select');
          if(lang){ lang.value='en-US'; lang.dispatchEvent(new Event('change',{bubbles:true})); }
          return true;
        })()`);
        const voiceState = await js(win, `(function(){var v=document.getElementById('voice-select');return {value:v?v.value:'',label:v&&v.selectedOptions&&v.selectedOptions[0]?v.selectedOptions[0].textContent:''};})()`);
        check('voice-selected', voiceState.value === VOICE_ID, JSON.stringify(voiceState));
        await shot(win, '03-step2-voice-audio', '#wizard-step-2');

        // Step 3 — Visuals & Motion. Capture default web state first, then switch to AI images only.
        await js(win, `window.Dashboard && Dashboard.goToWizardStep(3,true); true`);
        await sleep(300);
        const defaultSources = await js(win, `(function(){return {value:document.getElementById('image-source-select').value, active:[...document.querySelectorAll('#visual-source-cards .visual-source-btn.active')].map(function(b){return b.dataset.source;})};})()`);
        evidence.defaultVisualSources = defaultSources;
        check('default-web-images-observed', String(defaultSources.value).includes('web'), JSON.stringify(defaultSources));
        await shot(win, '04-step3-default-web-images', '#visual-source-cards');

        await js(win, `(function(){
          // Use the product's own setter so the hidden value and the visible cards cannot disagree.
          if(window.Dashboard && typeof Dashboard.setImageSources === 'function') {
            Dashboard.setImageSources('ai_images');
          } else {
            var web=document.querySelector('#visual-source-cards .visual-source-btn[data-source="web"]');
            if(web && web.classList.contains('active')) web.click();
            var ai=document.querySelector('#visual-source-cards .visual-source-btn[data-source="ai_images"]');
            if(ai && !ai.classList.contains('active')) ai.click();
          }
          return true;
        })()`);
        await sleep(400);
        const sourceState = await js(win, `(function(){return {value:document.getElementById('image-source-select').value, active:[...document.querySelectorAll('#visual-source-cards .visual-source-btn.active')].map(function(b){return b.dataset.source;}), flowPanel:getComputedStyle(document.getElementById('ai-image-panel')).display};})()`);
        evidence.aiVisualSources = sourceState;
        check('web-images-removed', sourceState.value === 'ai_images' && !sourceState.active.includes('web'), JSON.stringify(sourceState));
        check('ai-image-panel-visible', sourceState.flowPanel !== 'none', sourceState.flowPanel);
        await shot(win, '05-step3-ai-images-selected', '#visual-source-cards');

        await js(win, `(function(){
          var st=document.getElementById('shot-templates-enabled');
          if(st && !st.checked) st.click();
          var rt=document.getElementById('retention-templates-enabled');
          if(rt && !rt.checked) rt.click();
          var style=document.getElementById('template-style-input');
          if(style){ style.value='auto'; style.dispatchEvent(new Event('change',{bubbles:true})); }
          var strength=document.getElementById('template-strength-input');
          if(strength){ strength.value='medium'; strength.dispatchEvent(new Event('change',{bubbles:true})); }
          return true;
        })()`);
        check('templates-enabled', await waitFor(win, `document.getElementById('shot-templates-enabled').checked && document.getElementById('retention-templates-enabled').checked`));
        check('retention-gallery-mounted', await waitFor(win, `document.querySelectorAll('#retention-gallery .rg-card').length >= 24`, 120));
        await shot(win, '06-step3-templates-and-retention', '#shot-templates-enabled');

        // Step 4 — No captions.
        await js(win, `window.Dashboard && Dashboard.goToWizardStep(4,true); true`);
        await js(win, `(function(){
          var sel=document.getElementById('template-select');
          if(sel){ sel.value='none'; sel.dispatchEvent(new Event('change',{bubbles:true})); }
          var card=document.querySelector('.caption-preset-card[data-preset-name="none"]');
          if(card) card.click();
          return true;
        })()`);
        const captionState = await js(win, `(function(){var s=document.getElementById('template-select');var c=document.querySelector('.caption-preset-card[data-preset-name="none"]');return {value:s?s.value:'',active:!!(c&&c.classList.contains('active')),preview:(document.getElementById('caption-preview-text')||{}).textContent||''};})()`);
        evidence.captionState = captionState;
        check('no-captions-selected', captionState.value === 'none', JSON.stringify(captionState));
        check('no-captions-preview-visible', await js(win, `(function(){var n=document.getElementById('caption-preview-off');return !!n && getComputedStyle(n).display !== 'none';})()`));
        await shot(win, '07-step4-no-captions', '#caption-presets-gallery');
        await shot(win, '08-step4-final-review', '#generate-btn');

        const formState = await js(win, `(function(){
          var ratio=document.querySelector('.aspect-ratio-selector .ratio-btn.active, .ratio-btn.active');
          return {
            scriptType: window.Dashboard && Dashboard.scriptType,
            scriptLength: (document.getElementById('script-input')||{}).value ? document.getElementById('script-input').value.length : 0,
            videoLength: (document.getElementById('length-select')||{}).value || '',
            ratio: ratio ? ratio.dataset.ratio : ((document.getElementById('selected-aspect-ratio-input')||{}).value || ''),
            voice: (document.getElementById('voice-select')||{}).value || '',
            imageSource: (document.getElementById('image-source-select')||{}).value || '',
            shotTemplates: !!(document.getElementById('shot-templates-enabled')||{}).checked,
            retentionTemplates: !!(document.getElementById('retention-templates-enabled')||{}).checked,
            caption: (document.getElementById('template-select')||{}).value || ''
          };
        })()`);
        evidence.formState = formState;
        check('form-state-complete', formState.scriptType === 'script' && formState.videoLength === '30' && formState.ratio === '16:9' && formState.voice === VOICE_ID && formState.imageSource === 'ai_images' && formState.shotTemplates && formState.retentionTemplates && formState.caption === 'none', JSON.stringify(formState));
        step('form-ready', JSON.stringify(formState));

        // Generate through the real UI button; DesktopAdapter queues the real payload.
        await js(win, `(function(){var b=document.getElementById('generate-btn'); if(b) b.click(); return true;})()`);
        check('job-enqueued-from-ui', await waitNode(() => queuedPayloads.length > 0, 200), 'payloads=' + queuedPayloads.length);
        if (!queuedPayloads.length) throw new Error('Generate button did not enqueue a job');
        const payload = queuedPayloads[0];
        const job = queuedJobs[0];
        const jobId = job && (job.id || job.jobId);
        evidence.payloadSummary = {
            script_type: payload.script_type,
            user_script_words: String(payload.user_script || '').trim().split(/\s+/).length,
            video_length: payload.video_length,
            aspect_ratio: payload.aspect_ratio,
            voice_id: payload.voice_id,
            image_source: payload.image_source,
            shot_templates_enabled: payload.shot_templates_enabled,
            retention_templates_enabled: payload.retention_templates_enabled,
            caption_template: payload.caption_template,
            template_style: payload.template_style,
            template_strength: payload.template_strength
        };
        check('payload-30s-16x9-voice', payload.video_length === 30 && payload.aspect_ratio === '16:9' && payload.voice_id === VOICE_ID, JSON.stringify(evidence.payloadSummary));
        check('payload-ai-images-only', payload.image_source === 'ai_images', String(payload.image_source));
        check('payload-templates-on', payload.shot_templates_enabled === true && payload.retention_templates_enabled === true, JSON.stringify({ shot: payload.shot_templates_enabled, retention: payload.retention_templates_enabled }));
        check('payload-no-captions', payload.caption_template === 'none', String(payload.caption_template));
        step('job-queued', String(jobId));
        await sleep(600);
        await shot(win, '09-my-jobs-queued', '#view-jobs');

        // Wait for preparation: voice, Antigravity prompts, Flow images, storyboard.
        const prepStart = Date.now();
        let current = jobQueue.get(jobId);
        while (current && !['ready', 'failed', 'cancelled'].includes(current.status) && Date.now() - prepStart < MAX_PREP_MS) {
            await sleep(1000);
            current = jobQueue.get(jobId);
        }
        evidence.prepareStatus = current ? current.status : 'missing';
        check('preparation-ready', !!current && current.status === 'ready', evidence.prepareStatus);
        if (!current || current.status !== 'ready') {
            const logs = jobQueue.logs(jobId) || [];
            evidence.prepareLogs = logs.slice(-40).map((l) => l.text || l.message || '');
            throw new Error('preparation did not reach ready: ' + evidence.prepareStatus);
        }
        const project = jobQueue.readProject(jobId) || {};
        const scenes = Array.isArray(project.scenes) ? project.scenes : [];
        evidence.projectSummary = {
            image_source: project.image_source,
            video_length: project.video_length,
            aspect_ratio: project.aspectRatio || project.aspect_ratio || '',
            caption_template: project.captionTemplate || project.caption_template || '',
            scene_count: scenes.length,
            scene_prompts: scenes.filter((s) => String(s.image_prompt || '').trim()).length,
            ai_assets: scenes.filter((s) => s.media_source === 'ai_images' && s.localAssetPath && fs.existsSync(s.localAssetPath)).length,
            template_scenes: scenes.filter((s) => s.template_ids && Object.keys(s.template_ids).length).length,
            retention_scenes: scenes.filter((s) => Array.isArray(s.retention_templates) && s.retention_templates.length === 4).length,
            source_look_scenes: scenes.filter((s) => s.film_look).length,
            template_motion_scenes: scenes.filter((s) => s.motion_source === 'template').length,
            retention_families: scenes[0] && Array.isArray(scenes[0].retention_templates)
                ? scenes[0].retention_templates.map((r) => r.category) : []
        };
        check('project-30s-16x9', project.video_length === 30 && evidence.projectSummary.aspect_ratio === '16:9', JSON.stringify({ length: project.video_length, ratio: evidence.projectSummary.aspect_ratio }));
        check('project-ai-image-source', String(project.image_source || '').includes('ai_images'), String(project.image_source));
        check('project-no-captions', evidence.projectSummary.caption_template === 'none', String(evidence.projectSummary.caption_template));
        check('project-scenes-have-ai-prompts', scenes.length > 0 && evidence.projectSummary.scene_prompts === scenes.length, JSON.stringify(evidence.projectSummary));
        check('project-scenes-have-ai-images', scenes.length > 0 && evidence.projectSummary.ai_assets === scenes.length, JSON.stringify(evidence.projectSummary));
        check('project-templates-applied-to-scenes', evidence.projectSummary.template_scenes === scenes.length, JSON.stringify(evidence.projectSummary));
        check('project-retention-applied-to-scenes', evidence.projectSummary.retention_scenes === scenes.length, JSON.stringify(evidence.projectSummary));
        check('project-overlay-flag-durable', project.templateOverlaysEnabled === true && project.shotTemplatesEnabled === true && project.retentionTemplatesEnabled === true,
            JSON.stringify({ overlays: project.templateOverlaysEnabled, source: project.shotTemplatesEnabled, retention: project.retentionTemplatesEnabled }));
        check('project-source-look-selected', evidence.projectSummary.source_look_scenes === scenes.length, String(evidence.projectSummary.source_look_scenes) + '/' + scenes.length);
        check('project-template-motion-selected', evidence.projectSummary.template_motion_scenes === scenes.length, String(evidence.projectSummary.template_motion_scenes) + '/' + scenes.length);
        const expectedFamilies = ['hook_packs', 'retention_devices', 'sound_design', 'sfx_cues'];
        check('project-all-retention-families', expectedFamilies.every(f => evidence.projectSummary.retention_families.includes(f)), evidence.projectSummary.retention_families.join(','));
        const compiledFilters = scenes.map((s) => FfmpegRenderer.templateVisualFilter(s, { width: 1920, height: 1080 }, true));
        check('source-look-compiles-to-ffmpeg-filter', scenes.length > 0 && compiledFilters.length === scenes.length && compiledFilters.every(f => f.includes('eq=') && f.includes('drawbox=')), 'filters=' + compiledFilters.length);
        const cueDurations = scenes.map((s) => Number(s.duration) || 5);
        const cueStarts = [];
        let cueCursor = 0;
        cueDurations.forEach((d) => { cueStarts.push(cueCursor); cueCursor += d; });
        const onCues = FfmpegRenderer.buildSfxCues(scenes, cueStarts, cueDurations, true).sfxCues;
        const offCues = FfmpegRenderer.buildSfxCues(scenes, cueStarts, cueDurations, false).sfxCues;
        check('retention-cues-compile-on-and-off', onCues.length > 0 && offCues.length === 0,
            JSON.stringify({ on: onCues.length, off: offCues.length }));

        const logs = jobQueue.logs(jobId) || [];
        const logText = logs.map((l) => l.text || l.message || '').join('\n');
        check('antigravity-wrote-image-prompts', /Antigravity|AG_PROMPT/i.test(logText), 'logLines=' + logs.length);
        evidence.prepareLogs = logs.slice(-30).map((l) => ({ at: l.at || '', level: l.level || '', text: l.text || l.message || '' }));
        await shot(win, '10-my-jobs-ready', '#view-jobs');

        // Render through the real renderer.
        await jobQueue.renderById(jobId);
        const renderStart = Date.now();
        current = jobQueue.get(jobId);
        while (current && !['completed', 'failed', 'cancelled'].includes(current.status) && Date.now() - renderStart < MAX_RENDER_MS) {
            await sleep(1000);
            current = jobQueue.get(jobId);
        }
        evidence.renderStatus = current ? current.status : 'missing';
        check('render-completed', !!current && current.status === 'completed', evidence.renderStatus);
        if (!current || current.status !== 'completed') throw new Error('render did not complete: ' + evidence.renderStatus);

        const rendered = current.videoPath || (current.projectPath ? path.join(path.dirname(current.projectPath), 'output.mp4') : '');
        check('mp4-path-present', !!rendered && fs.existsSync(rendered), rendered || 'none');
        if (!rendered || !fs.existsSync(rendered)) throw new Error('rendered MP4 missing');
        const finalMp4 = path.join(OUT, 'create-video-ai-e2e.mp4');
        fs.copyFileSync(rendered, finalMp4);
        const info = probe(finalMp4);
        const format = info.format || {};
        const streams = Array.isArray(info.streams) ? info.streams : [];
        const duration = Number(format.duration) || 0;
        const size = Number(format.size) || fs.statSync(finalMp4).size;
        evidence.video = {
            path: finalMp4,
            durationSeconds: duration,
            sizeBytes: size,
            streams: streams.map((s) => ({ type: s.codec_type, codec: s.codec_name, width: s.width, height: s.height }))
        };
        check('mp4-duration-about-30s', duration >= 27 && duration <= 34, duration.toFixed(3) + 's');
        check('mp4-has-video', streams.some((s) => s.codec_type === 'video'), JSON.stringify(evidence.video.streams));
        check('mp4-has-audio', streams.some((s) => s.codec_type === 'audio'), JSON.stringify(evidence.video.streams));
        check('mp4-16x9', streams.some((s) => s.codec_type === 'video' && Number(s.width) === 1920 && Number(s.height) === 1080), JSON.stringify(evidence.video.streams));
        check('mp4-non-empty', size > 100000, size + ' bytes');

        // Prove the frames are real imagery, not the previous solid-colour sample.
        const frames = [];
        for (const t of [1, 12, 24]) {
            const file = path.join(OUT, 'frame-' + t + 's.png');
            const result = cp.spawnSync(config.ffmpeg.binaryPath, [
                '-y', '-v', 'error', '-ss', String(t), '-i', finalMp4, '-frames:v', '1', file
            ], { encoding: 'utf8' });
            const buf = fs.existsSync(file) ? fs.readFileSync(file) : Buffer.alloc(0);
            const hash = crypto.createHash('sha256').update(buf).digest('hex').slice(0, 16);
            frames.push({ at: t, file, bytes: buf.length, hash, ffmpegExit: result.status });
            check('frame-extracted-' + t + 's', buf.length > 15000 && result.status === 0, buf.length + ' bytes hash=' + hash);
        }
        evidence.frames = frames;
        check('frames-are-distinct', new Set(frames.map((f) => f.hash)).size === frames.length, frames.map((f) => f.hash).join(','));
        const assetStats = evidence.projectSummary.ai_assets === scenes.length ? scenes.map((s) => ({
            scene: s.scene_number,
            path: s.localAssetPath,
            bytes: fs.existsSync(s.localAssetPath) ? fs.statSync(s.localAssetPath).size : 0
        })) : [];
        evidence.aiAssets = assetStats;
        check('ai-image-files-are-real', assetStats.length > 0 && assetStats.every((a) => a.bytes > 20000), JSON.stringify(assetStats.map((a) => ({ scene: a.scene, bytes: a.bytes }))));

        // ROUND 66 A/B proof. Same AI images, same voice, same camera motions, same captions-off.
        // The control removes only the selected film looks, retention cards and SFX metadata, so any
        // frame/audio difference is attributable to the two systems the user asked to apply.
        const controlWorkDir = path.join(TMP, 'control');
        fs.mkdirSync(controlWorkDir, { recursive: true });
        const controlScenes = scenes.map((s) => {
            const c = JSON.parse(JSON.stringify(s));
            delete c.template_ids;
            delete c.film_look;
            delete c.retention_templates;
            delete c.retention_direction;
            delete c.shot_direction;
            return c;
        });
        const controlMp4 = path.join(OUT, 'control-no-overlays.mp4');
        const settingsSource = (job && job.videoSettings) || project.videoSettings || null;
        const renderSettings = settingsSource
            ? videoSettings.withDefaults({ videoSettings: settingsSource }, videoSettings.defaults()).videoSettings
            : videoSettings.defaults();
        await FfmpegRenderer.renderVideo({
            videoSettings: renderSettings,
            scenes: controlScenes,
            workDir: controlWorkDir,
            outputPath: controlMp4,
            subtitleOptions: null,
            aspectRatio: '16:9',
            animationEffect: project.animationEffect || 'random',
            templateOverlays: false
        });
        const controlInfo = probe(controlMp4);
        check('control-render-completed', fs.existsSync(controlMp4) && fs.statSync(controlMp4).size > 100000 && Number(controlInfo.format && controlInfo.format.duration) >= 27,
            (Number(controlInfo.format && controlInfo.format.duration) || 0).toFixed(3) + 's');

        const proofFrames = [];
        for (const t of [1, 12, 24]) {
            const controlFrame = path.join(OUT, 'control-frame-' + t + 's.png');
            const result = cp.spawnSync(config.ffmpeg.binaryPath, [
                '-y', '-v', 'error', '-ss', String(t), '-i', controlMp4, '-frames:v', '1', controlFrame
            ], { encoding: 'utf8' });
            const onFrame = path.join(OUT, 'frame-' + t + 's.png');
            const onBuf = fs.existsSync(onFrame) ? fs.readFileSync(onFrame) : Buffer.alloc(0);
            const offBuf = fs.existsSync(controlFrame) ? fs.readFileSync(controlFrame) : Buffer.alloc(0);
            proofFrames.push({
                at: t,
                on: onFrame,
                control: controlFrame,
                onHash: crypto.createHash('sha256').update(onBuf).digest('hex').slice(0, 16),
                controlHash: crypto.createHash('sha256').update(offBuf).digest('hex').slice(0, 16),
                ffmpegExit: result.status
            });
        }
        check('control-frames-extracted', proofFrames.every(f => f.ffmpegExit === 0 && f.onHash !== f.controlHash),
            proofFrames.map(f => f.at + 's:' + f.onHash + '/' + f.controlHash).join(' '));

        const videoStream = streams.find(s => s.codec_type === 'video') || {};
        const vw = Number(videoStream.width) || 1920;
        const vh = Number(videoStream.height) || 1080;
        const ax = Math.round(vw * 0.04);
        const ay = Math.round(vh * 0.05);
        const ah = Math.max(6, Math.round(vh * 0.008));
        const probeX = ax + 12;
        const probeY = ay + Math.floor(ah / 2);
        const onPixel = pixelAt(proofFrames[0].on, probeX, probeY);
        const controlPixel = pixelAt(proofFrames[0].control, probeX, probeY);
        const accent = [0xE5, 0x39, 0x35];
        const nearAccent = (p) => p.every((v, i) => Math.abs(v - accent[i]) <= 45);
        const pixelDistance = onPixel.reduce((n, v, i) => n + Math.abs(v - controlPixel[i]), 0);
        check('retention-accent-visible-in-final-mp4', nearAccent(onPixel) && !nearAccent(controlPixel) && pixelDistance > 60,
            JSON.stringify({ at: [probeX, probeY], on: onPixel, control: controlPixel, distance: pixelDistance }));

        const onSat = signalStat(proofFrames[0].on, 'lavfi.signalstats.SATAVG');
        const controlSat = signalStat(proofFrames[0].control, 'lavfi.signalstats.SATAVG');
        check('source-look-changes-final-frame', Number.isFinite(onSat) && Number.isFinite(controlSat) && Math.abs(onSat - controlSat) > 0.5,
            JSON.stringify({ onSat, controlSat }));
        const onAudio = audioLevels(finalMp4);
        const controlAudio = audioLevels(controlMp4);
        // A deterministic cue-count assertion above proves the SFX were compiled; these dB
        // deltas are a secondary audible check with tolerant thresholds because voice peaks
        // dominate max_volume and very short cues may move mean_volume by less than 0.1 dB.
        check('retention-sfx-audible-in-final-mp4', Number.isFinite(onAudio.maxDb) && Number.isFinite(controlAudio.maxDb)
            && (onAudio.maxDb > controlAudio.maxDb + 0.2 || onAudio.meanDb > controlAudio.meanDb + 0.05),
            JSON.stringify({ on: onAudio, control: controlAudio }));
        evidence.overlayProof = {
            controlMp4,
            method: 'same images, voice and camera motion; template metadata and SFX removed from control',
            frames: proofFrames,
            accent: { x: probeX, y: probeY, expected: accent, on: onPixel, control: controlPixel, distance: pixelDistance },
            saturation: { on: onSat, control: controlSat },
            audio: { on: onAudio, control: controlAudio }
        };
        step('overlay-proof', JSON.stringify({ accent: evidence.overlayProof.accent, saturation: evidence.overlayProof.saturation, audio: evidence.overlayProof.audio }));

        await js(win, `window.showView && window.showView('videos'); true`);
        await sleep(600);
        await shot(win, '11-my-videos-completed', '#view-videos');
        // Electron dev builds always emit a CSP/security warning before packaging; it is not a page error.
        const productErrors = consoleErrors.filter((m) => !/Electron Security Warning|Content-Security-Policy/i.test(m));
        evidence.productConsoleErrors = productErrors;
        check('console-clean', productErrors.length === 0, productErrors.slice(0, 3).join(' | ') || 'no product errors');
        step('render-proof', JSON.stringify(evidence.video));
    } catch (err) {
        fail++;
        evidence.error = String((err && err.stack) || err);
        console.log('FAIL harness-exception — ' + String((err && err.message) || err));
    } finally {
        writeEvidence();
        if (win && !win.isDestroyed()) win.destroy();
        console.log('EVIDENCE ' + path.join(OUT, 'create-video-ai-e2e-evidence.json'));
        console.log('---');
        console.log('CREATE_VIDEO_AI_E2E PASS ' + pass + ' / FAIL ' + fail);
        app.exit(fail ? 1 : 0);
        setTimeout(() => process.exit(fail ? 1 : 0), 300);
    }
});
