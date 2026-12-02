'use strict';
/**
 * ROUND 39 real-Electron QA for motion wiring on the genuine Create Video DOM.
 *
 * Verifies the 18-card picker, the shot-template managed state (disabled cards,
 * reason note, is-managed group, side summary), the opt-in AI checkbox, the
 * adapter payload key, and captures screenshots at 1440 / 768 / 375.
 *
 * Run (ELECTRON_RUN_AS_NODE must be unset):
 *   env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron scripts/qa-motion-wiring.js
 */
const { app, BrowserWindow, ipcMain } = require('electron');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-r39-motion-'));
const SETTINGS = path.join(TMP, 'settings');
fs.mkdirSync(SETTINGS, { recursive: true });
process.env.VIDPULSE_SETTINGS_DIR = SETTINGS;
app.setPath('userData', path.join(TMP, 'userdata'));

const mk = require(path.join(ROOT, 'ota', 'master-keys.js'));
mk.hook(app);

const OUT = path.join(ROOT, 'screenshots', 'after', 'motion-wiring');
fs.mkdirSync(OUT, { recursive: true });

const stubs = {
    'get-license': async () => null,
    'get-auth': async () => null,
    'save-auth': async () => true,
    'clear-auth': async () => true,
    'save-license': async () => true,
    'clear-license': async () => true,
    'get-device-id': async () => 'qa-motion-wiring-device',
    'local-license-activate': async () => ({}),
    'local-license-check': async () => ({}),
    'local-offline-session': async () => mk.offlineSession('qa-motion-wiring-device'),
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
    'autopilot-state': async () => ({ ok: true, state: { channels: [], variety: [] } }),
    'autopilot-action': async () => ({ ok: true }),
    'flow-status': async () => ({ connected: false }),
    'flow-accounts-list': async () => ({ accounts: [] }),
    'antigravity-status': async () => ({ online: false, accounts: [], models: [] }),
    'antigravity-accounts': async () => ({ accounts: [] }),
    'tiktok-accounts-list': async () => ({ accounts: [] }),
    'gvids-accounts-list': async () => ({ accounts: [] }),
    'ytc-accounts-get': async () => ({ ok: true, accounts: [] }),
    'character-lock-image-save': async () => ({ ok: true, path: 'qa-portrait.png' }),
    'character-lock-image-get': async () => ({ ok: true, path: '' }),
    'character-lock-image-clear': async () => ({ ok: true }),
    'visual-provider-prefs-get': async () => ({ ok: true, bing: true, google: true,
        web: { bing: true, google: true },
        stock_images: { gvids: true, commons: true, nasa: true },
        stock_videos: { gvids: true, commons: true, archive: true } }),
    'visual-provider-prefs-save': async () => ({ ok: true }),
    'open-external': async () => true
};
Object.entries(stubs).forEach(([channel, fn]) => ipcMain.handle(channel, fn));

// The preload API is contextBridge-frozen, so the renderer cannot stub enqueueJob.
// Capture the real adapter payload at the IPC boundary instead.
const capturedPayloads = [];
ipcMain.removeHandler('jobs-enqueue');
ipcMain.handle('jobs-enqueue', (event, payload) => {
    capturedPayloads.push(JSON.parse(JSON.stringify(payload)));
    return { id: 'qa-r39-' + Date.now(), status: 'queued' };
});

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function js(win, code) { return win.webContents.executeJavaScript(code, true); }
async function waitFor(win, expr, tries = 140) {
    for (let i = 0; i < tries; i++) {
        try { if (await js(win, expr)) return true; } catch (_) {}
        await sleep(100);
    }
    return false;
}
async function waitPaint(win) {
    try {
        await js(win, 'window.__qaPaint=false;requestAnimationFrame(()=>requestAnimationFrame(()=>{window.__qaPaint=true}));true');
        if (await waitFor(win, 'window.__qaPaint===true', 20)) return;
    } catch (_) {}
    await sleep(150);
}

// Freeze fades so hidden windows cannot be captured mid-transition.
const FREEZE_CSS = '*,*::before,*::after{animation:none!important;transition:none!important;opacity:1!important;visibility:visible!important;scroll-behavior:auto!important}';

async function openStep3(win, width, height) {
    win.setContentSize(width, height);
    await win.loadFile(path.join(ROOT, 'src', 'app', 'index.html'), { hash: 'generate' });
    if (!await waitFor(win, '!!window.Dashboard && window.Dashboard._initialized === true && !!window.showView', 140)) {
        console.log('BOOT_WAIT_FAILED width=' + width);
    }
    await js(win, `(function(){
      var s=document.createElement('style'); s.id='vp-qa-static';
      s.textContent=${JSON.stringify(FREEZE_CSS)};
      document.head.appendChild(s); window.confirm=function(){return true}; return true;
    })()`);
    await js(win, `window.showView('generate'); if(window.Dashboard && Dashboard.setScriptMode) Dashboard.setScriptMode('script'); true`);
    await js(win, `(function(){
      var t=document.querySelector('.wizard-step-item[data-step-target="3"]'); if(t) t.click();
      var g=document.getElementById('view-generate'); if(g) g.style.display='block';
      var other=document.getElementById('view-autopilot'); if(other) other.style.display='none';
      return true;
    })()`);
    const ready = await waitFor(win,
        `!!document.getElementById('wizard-step-3') && document.getElementById('wizard-step-3').classList.contains('active') && document.querySelectorAll('#anim-picker .mfx-card').length === 18`, 100);
    await js(win, 'document.documentElement.scrollTop=0; window.scrollTo(0,0); true');
    await waitPaint(win);
    return ready;
}

async function setToggle(win, id, checked) {
    await js(win, `(function(){
      var t=document.getElementById(${JSON.stringify(id)});
      if(t){ t.checked=${checked ? 'true' : 'false'}; t.dispatchEvent(new Event('change',{bubbles:true})); }
      return !!t;
    })()`);
    await sleep(650); // side summary updates on the next animation frame
}

async function probe(win) {
    return js(win, `(function(){
      var cards=[...document.querySelectorAll('#anim-picker .mfx-card')];
      var note=document.getElementById('motion-managed-note');
      var group=document.getElementById('camera-motion-group');
      var ai=document.getElementById('ai-motion-enabled');
      var tpl=document.getElementById('shot-templates-enabled');
      var sum=function(k){var e=document.querySelector('#wizard-step-3 [data-sum="'+k+'"]');return e?e.textContent.replace(/\\s+/g,' ').trim():'';};
      return {
        cardCount: cards.length,
        disabledCards: cards.filter(c=>c.hasAttribute('disabled')).length,
        selectedCards: cards.filter(c=>c.classList.contains('is-selected')).map(c=>c.dataset.val),
        animationValue: (document.getElementById('animation-select')||{}).value,
        noteExists: !!note,
        noteHidden: note ? note.hidden : null,
        noteText: note ? note.textContent.replace(/\\s+/g,' ').trim() : '',
        noteDisplay: note ? getComputedStyle(note).display : '',
        groupManaged: !!group && group.classList.contains('is-managed'),
        aiExists: !!ai, aiChecked: ai ? ai.checked : null, aiDisabled: ai ? ai.disabled : null,
        tplChecked: tpl ? tpl.checked : null,
        badge: (document.getElementById('long-form-badge')||{}).textContent || '',
        summaryMotion: sum('motion'), summaryTemplates: sum('templates')
      };
    })()`);
}

async function installPayloadProbe(win) {
    return js(win, `(function(){
      window.Auth=window.Auth||{};
      window.Auth.isLoggedIn=function(){return true;};
      window.Auth.token=window.Auth.token||'qa-r39-token';
      window.Auth.user=window.Auth.user||{email:'qa@vidpulse.local'};
      window.vidpulseLocalSession=true;
      window.trialConsumed=false;
      if(window.AiImages && typeof window.AiImages.readyToGenerate==='function') window.AiImages.readyToGenerate=async function(){return true;};
      if(window.Dashboard){
        window.Dashboard.validateBeforeGenerate=function(){return true;};
      }
      // The wizard is in 'script' mode, so the adapter reads #script-input (not #topic-input).
      var script=document.getElementById('script-input')||document.getElementById('script-text');
      if(script) script.value='A quiet winter morning over the old city. The camera drifts across the skyline.';
      var topic=document.getElementById('topic-input'); if(topic) topic.value='QA motion wiring probe';
      return true;
    })()`);
}

async function capturePayload(win, aiChecked) {
    await setToggle(win, 'ai-motion-enabled', aiChecked);
    await installPayloadProbe(win);
    await waitFor(win, 'window.Dashboard._desktopHooked === true', 30);
    const before = capturedPayloads.length;
    await js(win, `window.Dashboard.generateVideo(); true`);
    for (let i = 0; i < 60 && capturedPayloads.length <= before; i++) await sleep(100);
    if (process.env.VP_R39_DEBUG === '1' && capturedPayloads.length <= before) {
        console.log('DEBUG payload post=' + JSON.stringify(await js(win, `({
          generating:!!window.Dashboard._generating,
          hooked:!!window.Dashboard._desktopHooked,
          loggedIn:(window.Auth&&window.Auth.isLoggedIn)?window.Auth.isLoggedIn():null,
          script:(document.getElementById('script-input')||{}).value
        })`)));
    }
    return capturedPayloads.length > before ? capturedPayloads[capturedPayloads.length - 1] : null;
}

const checks = [];
function check(label, pass, detail) {
    const ok = !!pass;
    checks.push({ label, ok, detail: detail === undefined ? null : detail });
    console.log((ok ? 'CHECK_OK ' : 'CHECK_FAIL ') + label + (detail !== undefined ? ' ' + JSON.stringify(detail) : ''));
}

let lastHash = '';
async function shot(win, name, width, height, evidence) {
    await waitPaint(win);
    const scrollHeight = Number(await js(win, 'document.documentElement.scrollHeight')) || height;
    const captureHeight = Math.min(4200, Math.max(height, scrollHeight));
    const grew = captureHeight > height;
    if (grew) {
        win.setContentSize(width, captureHeight);
        await waitFor(win, `Math.abs(window.innerHeight - ${captureHeight}) <= 1`, 40);
        await waitPaint(win);
    }
    const file = path.join(OUT, name + '.png');
    await sleep(250); // let the freshly-rendered pane settle before capture
    let png = null, hash = '';
    for (let i = 0; i < 10; i++) {
        try {
            await js(win, `document.body.dataset.qaShot=${JSON.stringify(name + '-' + Date.now() + '-' + i)};true`);
            await waitPaint(win);
            const image = await win.webContents.capturePage({ x: 0, y: 0, width, height: captureHeight });
            const candidate = image.toPNG();
            if (process.env.VP_R39_DEBUG === '1') {
                console.log('DEBUG capture ' + name + ' try=' + i + ' bytes=' + (candidate ? candidate.length : 0) +
                    ' size=' + (image.getSize ? JSON.stringify(image.getSize()) : '?'));
            }
            if (candidate && candidate.length > 1000) {
                hash = crypto.createHash('sha256').update(candidate).digest('hex');
                png = candidate;
                if (hash !== lastHash) break;
            }
        } catch (e) { console.log('CAPTURE_RETRY ' + name + ' ' + String(e).slice(0, 120)); }
        await sleep(200);
        await waitPaint(win);
    }
    if (!png) throw new Error('empty PNG for ' + name);
    if (hash === lastHash) console.log('STALE_FRAME ' + name);
    lastHash = hash;
    fs.writeFileSync(file, png);
    console.log('SHOT ' + file + ' bytes=' + png.length + ' ' + width + 'x' + captureHeight);
    evidence.files.push(file);
    if (grew) {
        win.setContentSize(width, height);
        await waitFor(win, `Math.abs(window.innerHeight - ${height}) <= 1`, 40);
    }
    return file;
}

const consoleErrors = [];
const evidence = { harness: 'qa-motion-wiring', generatedAt: new Date().toISOString(), checks: [], files: [], states: [], consoleErrors };

app.whenReady().then(async () => {
    const win = new BrowserWindow({
        width: 1440, height: 1000, show: true, skipTaskbar: true,
        webPreferences: { preload: path.join(ROOT, 'preload.js'), nodeIntegration: false, contextIsolation: true, sandbox: true }
    });
    win.webContents.on('console-message', (e, level, msg) => {
        if (level === 3) consoleErrors.push(String(msg).slice(0, 300));
    });

    const booted = await openStep3(win, 1440, 1000);
    check('step3-boot-18-cards', booted);

    // --- defaults -------------------------------------------------------
    const initial = await probe(win);
    evidence.states.push({ name: 'default_1440', probe: initial });
    check('default-card-count', initial.cardCount === 18, initial.cardCount);
    check('default-animation-select', initial.animationValue === 'random', initial.animationValue);
    check('default-long-form-badge', /4 visuals per/.test(initial.badge), initial.badge);
    check('default-ai-opt-in-unchecked', initial.aiExists && initial.aiChecked === false,
        { exists: initial.aiExists, checked: initial.aiChecked });
    check('default-manager-inert', initial.disabledCards === 0 && !initial.groupManaged &&
        initial.noteExists && initial.noteHidden === true && initial.noteDisplay === 'none',
        { disabled: initial.disabledCards, managed: initial.groupManaged, hidden: initial.noteHidden });
    check('default-side-summary', initial.summaryMotion === 'Auto Mix' && initial.summaryTemplates === 'Off',
        { motion: initial.summaryMotion, templates: initial.summaryTemplates });

    // --- templates ON ----------------------------------------------------
    await setToggle(win, 'shot-templates-enabled', true);
    const managed = await probe(win);
    evidence.states.push({ name: 'managed_1440', probe: managed });
    check('managed-all-cards-disabled', managed.cardCount === 18 && managed.disabledCards === 18,
        { cards: managed.cardCount, disabled: managed.disabledCards });
    check('managed-note-visible-with-reason', managed.noteHidden === false && managed.noteDisplay !== 'none' &&
        /shot templates/i.test(managed.noteText) && managed.noteText.length > 10,
        { hidden: managed.noteHidden, display: managed.noteDisplay, text: managed.noteText });
    check('managed-group-is-managed', managed.groupManaged === true);
    check('managed-side-summary', managed.summaryMotion === 'Auto per scene' &&
        managed.summaryTemplates === 'Auto per scene',
        { motion: managed.summaryMotion, templates: managed.summaryTemplates });
    check('managed-ai-stays-enabled', managed.aiExists && managed.aiDisabled === false,
        { exists: managed.aiExists, disabled: managed.aiDisabled, checked: managed.aiChecked });
    check('managed-hidden-value-unchanged', managed.animationValue === initial.animationValue,
        { before: initial.animationValue, after: managed.animationValue });

    // --- adapter payload (templates on) ----------------------------------
    const payloadAiOff = await capturePayload(win, false);
    check('adapter-payload-ai-false', !!payloadAiOff && payloadAiOff.ai_motion_enabled === false,
        payloadAiOff ? { ai: payloadAiOff.ai_motion_enabled } : 'no payload captured');
    const payloadAiOn = await capturePayload(win, true);
    check('adapter-payload-ai-true', !!payloadAiOn && payloadAiOn.ai_motion_enabled === true,
        payloadAiOn ? { ai: payloadAiOn.ai_motion_enabled } : 'no payload captured');
    evidence.payloads = { aiOff: payloadAiOff, aiOn: payloadAiOn };
    // Observation (not a Round 39 assertion): the loaded adapter also drops the
    // pre-existing shot-template keys. Reported to the lead, not edited here.
    evidence.observations = [{
        note: 'Loaded adapter src/app/assets/js/desktop-adapter.js omits shot_templates_enabled and shot_direction from the queued job payload; only src/app/js/desktop-adapter.js carries them.',
        aiOffKeys: payloadAiOff ? Object.keys(payloadAiOff).filter((k) => /shot|motion/.test(k)) : []
    }];

    // --- templates OFF restores manual picker ----------------------------
    await setToggle(win, 'shot-templates-enabled', false);
    const restored = await probe(win);
    evidence.states.push({ name: 'restored_1440', probe: restored });
    check('restored-cards-enabled', restored.disabledCards === 0, restored.disabledCards);
    check('restored-note-hidden', restored.noteHidden === true && restored.noteDisplay === 'none',
        { hidden: restored.noteHidden, display: restored.noteDisplay });
    check('restored-group-not-managed', restored.groupManaged === false);
    check('restored-animation-value-unchanged', restored.animationValue === initial.animationValue,
        { before: initial.animationValue, after: restored.animationValue });
    check('restored-side-summary', restored.summaryMotion === 'Auto Mix' && restored.summaryTemplates === 'Off',
        { motion: restored.summaryMotion, templates: restored.summaryTemplates });

    // Visual evidence: default and managed at all three project widths.
    const VIEWPORTS = [
        { width: 1440, height: 1000, tag: 'desktop' },
        { width: 768, height: 1024, tag: 'tablet' },
        { width: 375, height: 812, tag: 'mobile' }
    ];
    for (const vp of VIEWPORTS) {
        await openStep3(win, vp.width, vp.height);
        await shot(win, 'motion-wiring_default_' + vp.tag, vp.width, vp.height, evidence);
        await setToggle(win, 'shot-templates-enabled', true);
        const s = await probe(win);
        evidence.states.push({ name: 'managed_' + vp.tag, probe: s });
        check('managed-state-' + vp.tag, s.disabledCards === 18 && s.groupManaged && s.noteHidden === false &&
            s.summaryMotion === 'Auto per scene' && s.summaryTemplates === 'Auto per scene',
            { disabled: s.disabledCards, managed: s.groupManaged, motion: s.summaryMotion });
        await shot(win, 'motion-wiring_managed_' + vp.tag, vp.width, vp.height, evidence);
    }

    evidence.checks = checks;
    const evidenceFile = path.join(OUT, 'evidence.json');
    fs.writeFileSync(evidenceFile, JSON.stringify(evidence, null, 2));
    const failures = checks.filter((c) => !c.ok).map((c) => c.label);
    console.log('SUMMARY checks=' + checks.length + ' failures=' + failures.length + ' files=' + evidence.files.length +
        ' consoleErrors=' + consoleErrors.length);
    if (failures.length) console.log('VERIFY_FAIL ' + JSON.stringify(failures));
    else console.log('VERIFY_PASS motion wiring: managed picker, opt-in payload and 3 viewport captures');
    console.log('EVIDENCE ' + evidenceFile);
    app.exit(failures.length ? 1 : 0);
}).catch((e) => {
    console.error('HARNESS_FAIL ' + (e && e.stack ? e.stack : String(e)));
    app.exit(1);
});
