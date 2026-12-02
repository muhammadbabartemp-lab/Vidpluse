'use strict';
/**
 * Real-Electron visual + interaction harness for the Tools Hub Image Generator.
 *
 * Before phase (native, unmodified product):
 *   env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron scripts/qa-image-generator-visual.js
 * After phase:
 *   VP_UI_PHASE=after env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron scripts/qa-image-generator-visual.js
 *
 * Writes screenshots/{before,after}/image-generator/ and an evidence JSON.
 * Google Flow is stubbed at the new IPC boundary: no account, no network, no
 * cookies. The stub returns real PNG files copied from earlier captures so the
 * result thumbnails in screenshots are genuine images, not broken <img> icons.
 * Startup IPC is stubbed with the same channel set used by the other visual
 * harnesses; no product file is modified by this harness.
 */
const { app, BrowserWindow, ipcMain } = require('electron');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-image-generator-'));
const SETTINGS = path.join(TMP, 'settings');
const IMGDIR = path.join(TMP, 'Images');
fs.mkdirSync(SETTINGS, { recursive: true });
fs.mkdirSync(IMGDIR, { recursive: true });
process.env.VIDPULSE_SETTINGS_DIR = SETTINGS;
app.setPath('userData', path.join(TMP, 'userdata'));

const mk = require(path.join(ROOT, 'ota', 'master-keys.js'));
mk.hook(app);

const PHASE = process.env.VP_UI_PHASE === 'after' ? 'after' : 'before';
const OUT = path.join(ROOT, 'screenshots', PHASE, 'image-generator');
fs.mkdirSync(OUT, { recursive: true });

// Real PNGs for result thumbnails. Any failure here falls back to a tiny valid PNG.
const TINY_PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==', 'base64');
const SOURCES = [
    'screenshots/before/autopilot-workspaces/channel-detail_1440.png',
    'screenshots/after/shot-templates/create-video-picker-open_1440.png',
    'screenshots/before/autopilot-workspaces/legacy-tabs_1440.png'
];
const fakePaths = SOURCES.map((rel, i) => {
    const dest = path.join(IMGDIR, `image_${i + 1}.png`);
    try {
        const src = path.join(ROOT, rel);
        if (fs.existsSync(src)) fs.copyFileSync(src, dest);
        else fs.writeFileSync(dest, TINY_PNG);
    } catch (_) { fs.writeFileSync(dest, TINY_PNG); }
    return dest;
});

const stubs = {
    'get-license': async () => null,
    'get-auth': async () => null,
    'save-auth': async () => true,
    'clear-auth': async () => true,
    'save-license': async () => true,
    'clear-license': async () => true,
    'get-device-id': async () => 'qa-image-generator-device',
    'local-license-activate': async () => ({}),
    'local-license-check': async () => ({}),
    'local-offline-session': async () => mk.offlineSession('qa-image-generator-device'),
    'ota-status': async () => ({}),
    'ota-check': async () => ({}),
    'ota-restart': async () => ({}),
    'get-install-info': async () => ({}),
    'get-app-version': async () => '1.1.54',
    'get-config': async () => ({}),
    'set-config': async () => ({}),
    'get-system-info': async () => ({}),
    'avatars-list': async () => [],
    'stock-media-keys-get': async () => ({ ok: true, pexels: false, pixabay: false }),
    'stock-media-keys-save': async () => ({ ok: true }),
    'video-settings-get': async () => ({ ok: true, settings: { resolution: '1080p', fps: '30', kbps: 6000 } }),
    'video-settings-save': async () => ({ ok: true }),
    'edge-voices': async () => ({}),
    'tiktok-voices': async () => ({}),
    'gvids-voices': async () => ({}),
    'image-presets-list': async () => ({ ok: true, presets: [] }),
    'caption-style-previews': async () => [],
    'caption-style': async () => null,
    'niches-list': async () => [],
    'media-search': async () => ({ results: [] }),
    'jobs-list': async () => [],
    'youtube-status': async () => ({ ok: true, destinations: [] }),
    'youtube-queue': async () => ({ ok: true, items: [] }),
    'autopilot-state': async () => ({ ok: true, state: {} }),
    'autopilot-action': async () => ({ ok: true }),
    'flow-status': async () => ({ connected: true }),
    'flow-accounts-list': async () => ({ accounts: [] }),
    'antigravity-status': async () => ({ online: false, accounts: [], models: [] }),
    'antigravity-accounts': async () => ({ accounts: [] }),
    'tiktok-accounts-list': async () => ({ accounts: [] }),
    'gvids-accounts-list': async () => ({ accounts: [] }),
    'ytc-accounts-get': async () => ({ ok: true, accounts: [] }),
    'open-external': async () => true,
    'open-folder': async () => true,
    'visual-provider-prefs-get': async () => ({ ok: true, prefs: {} }),
    'visual-provider-prefs-save': async () => ({ ok: true })
};
Object.entries(stubs).forEach(([channel, fn]) => ipcMain.handle(channel, fn));

const SIGNED_OUT_CODE = 'flow_cookies_needed';
const SIGNED_OUT_MESSAGE = 'Please connect your Google account in Settings to generate AI visuals.';

const evidence = {
    phase: PHASE, capturedAt: new Date().toISOString(), files: [],
    consoleErrors: [], ipcCalls: [], checks: [], probes: {},
    events: [], stubResults: []
};
const track = (file) => { evidence.files.push(file); return file; };
const check = (name, ok, detail) => {
    evidence.checks.push({ name, ok: !!ok, detail: detail === undefined ? null : detail });
    console.log((ok ? 'CHECK_PASS ' : 'CHECK_FAIL ') + name + (detail === undefined ? '' : ' ' + JSON.stringify(detail)));
};
const recordEvent = (type, name, detail) => {
    const event = { type, name, at: new Date().toISOString(), detail: detail === undefined ? null : detail };
    evidence.events.push(event);
    console.log(type + ' ' + name + (detail === undefined ? '' : ' ' + String(detail).slice(0, 160)));
};

// Deterministic Flow stub. Sent text is recorded verbatim for payload assertions.
ipcMain.handle('ai-image-generate-batch', async (event, args) => {
    evidence.ipcCalls.push(JSON.parse(JSON.stringify(args || {})));
    const prompts = Array.isArray(args && args.prompts) ? args.prompts : [];
    const emit = (data) => { try { event.sender.send('ai-image-batch-progress', data); } catch (_) {} };
    emit({ done: 0, total: prompts.length, message: 'Opening Gemini Visual Studio...' });
    // Wide enough that the loading-state capture cannot miss this window.
    await new Promise((r) => setTimeout(r, 3500));
    if (prompts.some((p) => /SIGNED_OUT/i.test(p))) {
        const result = { ok: false, code: SIGNED_OUT_CODE, message: SIGNED_OUT_MESSAGE };
        evidence.stubResults.push({ kind: 'signed-out', code: result.code, message: result.message });
        return result;
    }
    const items = prompts.map((prompt, index) => {
        const failed = /FAIL/i.test(prompt);
        const item = { index, prompt, error: failed ? 'Gemini visual did not complete in time' : undefined };
        if (!failed) item.path = fakePaths[index % fakePaths.length];
        emit({
            done: index + 1, total: prompts.length,
            message: `Gemini Visuals: ${index + 1} of ${prompts.length} scenes ready...`,
            index, path: item.path, error: item.error
        });
        return item;
    });
    await new Promise((r) => setTimeout(r, 200));
    return { ok: true, outputDir: IMGDIR, items };
});

const ANIMATION_OFF = `(function(){
  var s=document.createElement('style'); s.id='vp-qa-static';
  s.textContent='*,*::before,*::after{animation:none!important;transition:none!important;opacity:1!important;visibility:visible!important;scroll-behavior:auto!important}';
  document.head.appendChild(s); window.confirm=function(){return true}; return true;
})()`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function js(win, code) { return win.webContents.executeJavaScript(code, true); }
async function waitFor(win, expr, tries = 80) {
    for (let i = 0; i < tries; i++) {
        try { if (await js(win, expr)) return true; } catch (_) {}
        await sleep(100);
    }
    return false;
}
async function waitPaint(win) {
    try {
        await js(win, `window.__qaPainted=false; requestAnimationFrame(()=>requestAnimationFrame(()=>{window.__qaPainted=true})); true`);
        if (await waitFor(win, `window.__qaPainted===true`, 20)) return;
    } catch (_) {}
    await sleep(150);
}
async function resize(win, width, height) {
    win.setContentSize(width, height);
    await waitFor(win, `Math.abs(window.innerWidth - ${width}) <= 1`, 40);
    await waitPaint(win);
}
let lastShotHash = '';
async function shot(win, name, width, height, fast = false) {
    await waitPaint(win);
    const scrollHeight = Number(await js(win, 'document.documentElement.scrollHeight')) || height;
    const captureHeight = Math.min(3200, Math.max(height, scrollHeight));
    if (captureHeight > height) {
        win.setContentSize(width, captureHeight);
        await waitFor(win, `Math.abs(window.innerHeight - ${captureHeight}) <= 1`, 30);
        await waitPaint(win);
    }
    const file = path.join(OUT, name.replace(/\.png$/, '') + '.png');
    let png = null, hash = '';
    for (let i = 0; i < (fast ? 1 : 8); i++) {
        try {
            await js(win, `document.body.dataset.qaShot=${JSON.stringify(name + '-' + Date.now() + '-' + i)}; true`);
            await waitPaint(win);
            const image = await win.webContents.capturePage({ x: 0, y: 0, width, height: captureHeight });
            const candidate = image.toPNG();
            if (candidate && candidate.length > 1000) {
                hash = crypto.createHash('sha256').update(candidate).digest('hex');
                png = candidate;
                if (hash !== lastShotHash) break;
            }
        } catch (e) { recordEvent('CAPTURE_RETRY', name, String(e).slice(0, 160)); }
        if (fast) break;
        await sleep(220);
        await waitPaint(win);
    }
    if (!png) throw new Error('capturePage produced an empty PNG for ' + name);
    if (hash === lastShotHash) recordEvent('STALE_FRAME', name, hash);
    lastShotHash = hash;
    fs.writeFileSync(file, png);
    console.log('SHOT ' + file + ' bytes=' + png.length + ' ' + width + 'x' + captureHeight);
    return track(file);
}
async function openTools(win) {
    if (!await waitFor(win, `!!window.showView && !!window.ToolsHub`, 120)) console.log('TOOLS_INIT_WAIT_FAILED');
    for (let i = 0; i < 20; i++) {
        await js(win, `window.showView('tools'); window.scrollTo(0,0); true`);
        await sleep(120);
        if (await js(win, `getComputedStyle(document.getElementById('view-tools')).display!=='none'`)) break;
    }
}
async function openGenerator(win) {
    await js(win, `(function(){
      if (window.ImageGeneratorTool && window.ImageGeneratorTool.open) window.ImageGeneratorTool.open();
      else if (window.ToolsHub && window.ToolsHub.open) window.ToolsHub.open('image');
      window.scrollTo(0,0); return true;
    })()`);
    await waitFor(win, `!!document.getElementById('view-image-generator') && getComputedStyle(document.getElementById('view-image-generator')).display!=='none'`, 40);
    await waitPaint(win);
}
async function setPrompts(win, lines) {
    await js(win, `(function(){
      var ta=document.getElementById('ig-prompts'); if(!ta) return false;
      ta.value=${JSON.stringify(lines.join('\n'))};
      ta.dispatchEvent(new Event('input',{bubbles:true})); return true;
    })()`);
    await sleep(80);
}
async function generate(win) {
    await js(win, `(function(){var b=document.getElementById('ig-generate'); if(b) b.click(); return !!b;})()`);
}
async function clearToasts(win) {
    // auth.js creates .toast-container at runtime and appends it to <body>.
    return js(win, `(function(){
      var containers=document.querySelectorAll('.toast-container');
      Array.prototype.forEach.call(containers, function(c){ c.replaceChildren(); });
      return containers.length;
    })()`);
}
async function clickRatio(win, ratio) {
    const selector = '#ig-ratio button[data-ratio="' + ratio + '"]';
    return js(win, `(function(){
      var b=document.querySelector(${JSON.stringify(selector)}); if(!b) return false;
      b.click(); return true;
    })()`);
}
async function clickConnectGoogleFlow(win) {
    return js(win, `(function(){
      var b=document.querySelector('#ig-error .ig-connect'); if(!b) return false;
      b.click(); return true;
    })()`);
}
async function probe(win) {
    return js(win, `(function(){
      function vis(el){ if(!el) return false; var cs=getComputedStyle(el),r=el.getBoundingClientRect();
        return cs.display!=='none' && cs.visibility!=='hidden' && r.width>0 && r.height>0; }
      var cards=Array.from(document.querySelectorAll('#tools-grid .tool-card')).map(function(c){
        return {name:(c.querySelector('.tool-name')?.textContent||'').trim(), text:(c.textContent||'').replace(/\\s+/g,' ').trim().slice(0,180)};
      });
      var v=document.getElementById('view-image-generator');
      return {
        cards:cards,
        toolCard:!!cards.find(function(c){return /image generator/i.test(c.name)}),
        viewVisible:vis(v),
        viewTitle:(document.getElementById('view-title')?.textContent||'').trim(),
        textarea:!!document.getElementById('ig-prompts'),
        counter:(document.getElementById('ig-count')?.textContent||'').trim(),
        ratioButtons:document.querySelectorAll('#ig-ratio [data-ratio]').length,
        generateText:(document.getElementById('ig-generate')?.textContent||'').replace(/\\s+/g,' ').trim(),
        progressVisible:vis(document.getElementById('ig-progress')),
        message:(document.getElementById('ig-msg')?.textContent||'').trim(),
        generateDisabled:document.getElementById('ig-generate') ? document.getElementById('ig-generate').disabled : null,
        activeRatio:document.querySelector('#ig-ratio button.is-active')?.getAttribute('data-ratio')||'',
        errorVisible:vis(document.getElementById('ig-error')),
        errorText:(document.getElementById('ig-error')?.textContent||'').replace(/\\s+/g,' ').trim().slice(0,240),
        errorScrollWidth:document.getElementById('ig-error')?.scrollWidth||0,
        errorClientWidth:document.getElementById('ig-error')?.clientWidth||0,
        errorTextScrollWidth:document.querySelector('#ig-error .ig-error-text')?.scrollWidth||0,
        errorTextClientWidth:document.querySelector('#ig-error .ig-error-text')?.clientWidth||0,
        connectVisible:vis(document.querySelector('#ig-error .ig-connect')),
        statusRows:document.querySelectorAll('#ig-status li').length,
        thumbnails:document.querySelectorAll('#ig-results img').length,
        resultsText:(document.getElementById('ig-results')?.textContent||'').replace(/\\s+/g,' ').trim().slice(0,240),
        scrollWidth:document.documentElement.scrollWidth,
        clientWidth:document.documentElement.clientWidth
      };
    })()`);
}

app.whenReady().then(async () => {
    const win = new BrowserWindow({
        width: 1440, height: 1000, show: true, skipTaskbar: true,
        webPreferences: { preload: path.join(ROOT, 'preload.js'), nodeIntegration: false, contextIsolation: true, sandbox: true, partition: 'qa-image-generator-' + PHASE }
    });
    win.webContents.on('console-message', (e, level, msg) => {
        if (level === 3) {
            const text = String(msg).slice(0, 240);
            evidence.consoleErrors.push(text);
            console.log('CONSOLE_ERROR ' + text);
        }
    });
    await win.loadFile(path.join(ROOT, 'src', 'app', 'index.html'), { hash: 'tools' });
    await openTools(win);
    await js(win, ANIMATION_OFF);
    await sleep(200);

    const VIEWPORTS = [['desktop', 1440, 1000], ['tablet', 768, 1024], ['mobile', 375, 812]];
    for (const [label, width, height] of VIEWPORTS) {
        await resize(win, width, height);
        await openTools(win);
        const hub = await probe(win);
        evidence.probes['hub_' + label] = hub;
        await shot(win, `tools-hub_${width}.png`, width, height);

        if (PHASE === 'after') {
            await openGenerator(win);
            const empty = await probe(win);
            evidence.probes['empty_' + label] = empty;
            await shot(win, `image-generator-empty_${width}.png`, width, height);
            await openTools(win);
        }
    }

    if (PHASE === 'after') {
        const MAIN_PROMPTS = [
            'A quiet lighthouse at dawn, wide cinematic frame',
            'Paper cranes above a sunlit city street',
            'FAIL: deliberately unfinished prompt'
        ];

        // One reusable generation flow, parameterized by viewport and ratio so
        // loading/success states are captured consistently at every width.
        async function runSuccessScenario(cfg) {
            await resize(win, cfg.width, cfg.height);
            await openGenerator(win);
            await clearToasts(win);
            if (cfg.ratio) await clickRatio(win, cfg.ratio);
            await setPrompts(win, cfg.prompts);
            const counted = await probe(win);
            evidence.probes['counted_' + cfg.label] = counted;
            if (cfg.label === 'main') {
                evidence.probes.counted = counted;
                check('counter-reflects-three-prompts', /3 prompts/.test(counted.counter), counted.counter);
            }
            const callIndex = evidence.ipcCalls.length;
            await generate(win);
            await sleep(90);
            const during = await probe(win);
            evidence.probes['during_' + cfg.label] = during;
            if (cfg.label === 'main') evidence.probes.during = during;
            await shot(win, cfg.progressShot, cfg.width, cfg.height, true);
            await waitFor(win, `document.querySelectorAll('#ig-results img').length >= 2`, 80);
            await sleep(200);
            const done = await probe(win);
            evidence.probes['success_' + cfg.label] = done;
            if (cfg.label === 'main') evidence.probes.success = done;
            await shot(win, cfg.successShot, cfg.width, cfg.height);

            const payload = evidence.ipcCalls[callIndex];
            check('payload-style-is-string/' + cfg.label, !!payload && typeof payload.style === 'string', payload && payload.style);
            check('generate-disabled-during-loading/' + cfg.label, during.generateDisabled === true, during.generateDisabled);
            check('status-rows-match-prompts/' + cfg.label, done.statusRows === cfg.prompts.length, [done.statusRows, cfg.prompts.length]);
            if (cfg.label === 'main') {
                check('batch-payload-prompts', (() => {
                    const c = payload;
                    return !!c && Array.isArray(c.prompts) && c.prompts.length === 3 && /lighthouse/.test(c.prompts[0]) && /cranes/.test(c.prompts[1]);
                })(), payload);
                check('progress-was-visible', during.progressVisible === true, during.message);
                check('success-thumbnails', done.thumbnails >= 2, done.thumbnails);
                check('partial-failure-shown', /did not complete/.test(done.resultsText + done.message), done.resultsText);
            }
            return { counted, during, done, payload };
        }

        // 9:16 ratio first, then restore 16:9 for the main desktop scenario.
        const ratioRun = await runSuccessScenario({
            label: 'ratio', width: 768, height: 1024, prompts: MAIN_PROMPTS, ratio: '9:16',
            progressShot: 'image-generator-progress_768.png', successShot: 'image-generator-success_768.png'
        });
        check('ratio-chip-9-16-payload', !!ratioRun.payload && ratioRun.payload.aspectRatio === '9:16', ratioRun.payload && ratioRun.payload.aspectRatio);
        check('ratio-chip-9-16-active', ratioRun.done.activeRatio === '9:16', ratioRun.done.activeRatio);
        await clickRatio(win, '16:9');

        const mainRun = await runSuccessScenario({
            label: 'main', width: 1440, height: 1000, prompts: MAIN_PROMPTS,
            progressShot: 'image-generator-progress_1440.png', successShot: 'image-generator-success_1440.png'
        });
        check('main-ratio-restored-16-9', !!mainRun.payload && mainRun.payload.aspectRatio === '16:9' && mainRun.done.activeRatio === '16:9', [mainRun.payload && mainRun.payload.aspectRatio, mainRun.done.activeRatio]);

        // Same flow at mobile width, with distinct filenames.
        await runSuccessScenario({
            label: 'mobile', width: 375, height: 812, prompts: MAIN_PROMPTS,
            progressShot: 'image-generator-progress_375.png', successShot: 'image-generator-success_375.png'
        });

        // Signed-out Flow: inline error with a real next action.
        await resize(win, 1440, 1000);
        await openGenerator(win);
        await clearToasts(win);
        await setPrompts(win, ['SIGNED_OUT: test the connect flow']);
        await generate(win);
        await waitFor(win, `!!document.getElementById('ig-error') && getComputedStyle(document.getElementById('ig-error')).display!=='none'`, 80);
        const signedOut = await probe(win);
        evidence.probes.signedOut = signedOut;
        await shot(win, 'image-generator-error_1440.png', 1440, 1000);
        check('flow-error-banner', /connect your Google account/i.test(signedOut.errorText), signedOut.errorText);
        const stub = evidence.stubResults.filter((r) => r.kind === 'signed-out').pop();
        check('signed-out-stub-code', !!stub && stub.code === SIGNED_OUT_CODE, stub);
        check('flow-error-from-stub-code', !!stub && signedOut.errorText.indexOf(stub.message) !== -1, [signedOut.errorText, stub && stub.message]);
        check('error-banner-no-clipped-text', signedOut.errorScrollWidth <= signedOut.errorClientWidth + 1 && signedOut.errorTextScrollWidth <= signedOut.errorTextClientWidth + 1, [signedOut.errorScrollWidth, signedOut.errorClientWidth, signedOut.errorTextScrollWidth, signedOut.errorTextClientWidth]);
        check('connect-action-visible', signedOut.connectVisible === true, signedOut.connectVisible);

        // After the error capture, the recovery action must open the Connect view.
        const clickedConnect = await clickConnectGoogleFlow(win);
        const reachedAntigravity = await waitFor(win, `document.body.dataset.view === 'antigravity'`, 40);
        check('connect-google-flow-opens-antigravity', clickedConnect && reachedAntigravity, await js(win, 'document.body.dataset.view'));
        await openGenerator(win);
        check('return-to-generator', await js(win, `document.body.dataset.view === 'image-generator'`), await js(win, 'document.body.dataset.view'));

        // Mobile error state, so the error path is verified at 375 too.
        await resize(win, 375, 812);
        const signedOutMobile = await probe(win);
        evidence.probes.signedOutMobile = signedOutMobile;
        await shot(win, 'image-generator-error_375.png', 375, 812);
        check('error-banner-no-clipped-text/mobile', signedOutMobile.errorScrollWidth <= signedOutMobile.errorClientWidth + 1 && signedOutMobile.errorTextScrollWidth <= signedOutMobile.errorTextClientWidth + 1, [signedOutMobile.errorScrollWidth, signedOutMobile.errorClientWidth, signedOutMobile.errorTextScrollWidth, signedOutMobile.errorTextClientWidth]);

        // Empty input guard.
        await resize(win, 1440, 1000);
        await openGenerator(win);
        await clearToasts(win);
        await setPrompts(win, ['   ', '']);
        const beforeEmptyGenerate = evidence.ipcCalls.length;
        await generate(win);
        await sleep(150);
        check('empty-input-does-not-call-flow', evidence.ipcCalls.length === beforeEmptyGenerate, evidence.ipcCalls.length - beforeEmptyGenerate);
    }

    for (const [label] of VIEWPORTS) {
        const hub = evidence.probes['hub_' + label];
        if (!hub) continue;
        check('hub-no-overflow/' + label, hub.scrollWidth <= hub.clientWidth + 1, [hub.scrollWidth, hub.clientWidth]);
        if (PHASE === 'after') {
            check('tool-card-present/' + label, hub.toolCard === true, hub.cards);
            const empty = evidence.probes['empty_' + label];
            check('generator-view/' + label, empty.viewVisible === true && /Image Generator/.test(empty.viewTitle), empty.viewTitle);
            check('generator-no-overflow/' + label, empty.scrollWidth <= empty.clientWidth + 1, [empty.scrollWidth, empty.clientWidth]);
            check('generator-primary-action/' + label, /generate/i.test(empty.generateText), empty.generateText);
            check('one-prompt-per-line/' + label, empty.counter.indexOf('one line each') >= 0, empty.counter);
        }
    }

    if (PHASE === 'before') {
        check('baseline-has-no-image-generator', evidence.probes.hub_desktop.toolCard === false, evidence.probes.hub_desktop.cards);
    }

    const staleFrames = evidence.events.filter((e) => e.type === 'STALE_FRAME');
    check('no-stale-frames', staleFrames.length === 0, staleFrames);
    const evidenceFile = path.join(OUT, `image-generator-${PHASE}-evidence.json`);
    fs.writeFileSync(evidenceFile, JSON.stringify(evidence, null, 2));
    try {
        fs.rmSync(TMP, { recursive: true, force: true });
        console.log('EVIDENCE ' + evidenceFile + ' tmpRemoved=true');
    } catch (e) {
        recordEvent('CLEANUP_RETRY_LATER', TMP, String(e).slice(0, 120));
        console.log('EVIDENCE ' + evidenceFile + ' tmpRemoved=false (locked)');
    }
    const failed = evidence.checks.filter((c) => !c.ok).map((c) => c.name);
    if (failed.length) {
        console.log('VERIFY_FAIL ' + JSON.stringify(failed));
        app.exit(1);
        return;
    }
    console.log('VERIFY_PASS ' + PHASE + ' checks=' + evidence.checks.length + ' shots=' + evidence.files.length);
    app.exit(0);
}).catch((e) => {
    console.error(e && e.stack ? e.stack : String(e));
    app.exit(1);
});
