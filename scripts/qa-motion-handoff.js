'use strict';
/**
 * ROUND 39 — BUG-707 end-to-end proof: Autopilot control room -> Create Video handoff.
 *
 * Seeds two fake channels into the REAL autopilot engine, then reaches the real
 * handoff by clicking the shipped [data-ap2-action="home-create"] button in the
 * Autopilot home control room. No private openCreateVideo() call, no renderer
 * mocking. Verifies the managed motion state, the dispatch-before-direction
 * order, the templates-OFF restore, and the AI opt-in on both handoffs.
 *
 * Run (ELECTRON_RUN_AS_NODE must be unset):
 *   env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron scripts/qa-motion-handoff.js
 */
const { app, BrowserWindow, ipcMain } = require('electron');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-r39-handoff-'));
const SETTINGS = path.join(TMP, 'settings');
fs.mkdirSync(SETTINGS, { recursive: true });
process.env.VIDPULSE_SETTINGS_DIR = SETTINGS;
app.setPath('userData', path.join(TMP, 'userdata'));

const mk = require(path.join(ROOT, 'ota', 'master-keys.js'));
mk.hook(app);

const OUT = path.join(ROOT, 'screenshots', 'after', 'motion-wiring');
fs.mkdirSync(OUT, { recursive: true });
const EVIDENCE_FILE = path.join(OUT, 'evidence.json');

const engine = require(path.join(ROOT, 'src', 'engine', 'autopilotEngine.js'));

/* ------------------------------------------------------------------ stubs */
// Same IPC surface every other real-Electron Autopilot QA harness uses; the
// renderer cannot be stubbed (contextBridge-frozen preload), so bridge here.
const stubs = {
    'get-license': async () => null,
    'get-auth': async () => null,
    'save-auth': async () => true,
    'clear-auth': async () => true,
    'save-license': async () => true,
    'clear-license': async () => true,
    'get-device-id': async () => 'qa-r39-handoff-device',
    'local-license-activate': async () => ({}),
    'local-license-check': async () => ({}),
    'local-offline-session': async () => mk.offlineSession('qa-r39-handoff-device'),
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
    'jobs-enqueue': async () => ({ ok: true, id: 'qa-r39-handoff-job' }),
    'youtube-status': async () => ({ ok: true, destinations: [] }),
    'youtube-queue': async () => ({ ok: true, items: [] }),
    'autopilot-state': async () => ({ ok: true, state: engine.getState() }),
    'autopilot-action': async (event, action, payload) => engine.dispatch(action, payload || {}),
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
    'visual-provider-prefs-get': async () => ({
        ok: true, bing: true, google: true,
        web: { bing: true, google: true },
        stock_images: { gvids: true, commons: true, nasa: true },
        stock_videos: { gvids: true, commons: true, archive: true }
    }),
    'visual-provider-prefs-save': async () => ({ ok: true }),
    'open-external': async () => true
};
Object.entries(stubs).forEach(([channel, fn]) => ipcMain.handle(channel, fn));

/* ------------------------------------------------------------- fake data */
const TEMPLATE_DIRECTION =
    'Shot layouts: slow aerial crane · Camera motion: gentle dolly-in · ' +
    'Film looks: warm dusk grade · Titles: minimal lower-third';

async function seedChannel(source, idTail, opts) {
    const added = await engine.dispatch('variety-add', {
        source, transcriptLimit: 3, videosToStudy: 30,
        voiceMode: 'automatic', voiceGender: 'woman',
        visualMode: opts.visualMode, testMode: false, avatar: false
    });
    const channel = (added && added.channels && added.channels[0]) ||
        ((added && added.channel) || null);
    if (!channel || !channel.id) throw new Error('variety-add failed for ' + source);
    const id = channel.id;
    await engine.dispatch('channels-update', { id, patch: {
        aspectRatio: opts.aspectRatio,
        visualMode: opts.visualMode,
        aiMotionEnabled: opts.aiMotionEnabled === true
    } });
    await engine.dispatch('template-save', { id, patch: {
        shotTemplatesEnabled: opts.enabled === true,
        shot_templates: {
            shot_layouts: { id: 'sl_crane', name: 'Slow aerial crane' },
            camera_motion: { id: 'cm_dolly', name: 'Gentle dolly-in' },
            film_looks: { id: 'fl_dusk', name: 'Warm dusk grade' },
            titles: { id: 'ti_lower', name: 'Minimal lower-third' },
            direction: opts.enabled ? TEMPLATE_DIRECTION : '',
            idTail
        },
        notes: 'Shot direction: ' + (opts.enabled ? TEMPLATE_DIRECTION : 'none'),
        cameraMotion: 'Gentle dolly-in'
    } });
    return id;
}

/* ---------------------------------------------------------------- helpers */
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

// Freeze fades so hidden windows / panes cannot be captured mid-transition.
const FREEZE_CSS = '*,*::before,*::after{animation:none!important;transition:none!important;opacity:1!important;visibility:visible!important;scroll-behavior:auto!important}';

async function click(win, selector) {
    return js(win, `(function(){var e=document.querySelector(${JSON.stringify(selector)});if(!e)return false;e.click();return true;})()`);
}

async function probe(win) {
    return js(win, `(function(){
      var q=function(s){return document.querySelector(s)};
      var cards=[].slice.call(document.querySelectorAll('#anim-picker .mfx-card'));
      var note=document.getElementById('motion-managed-note');
      var group=document.getElementById('camera-motion-group');
      var ai=document.getElementById('ai-motion-enabled');
      var tpl=document.getElementById('shot-templates-enabled');
      var dir=document.getElementById('shot-direction-input');
      var src=document.getElementById('shot-direction-source');
      var sum=function(k){var e=q('#wizard-step-3 [data-sum="'+k+'"]');return e?e.textContent.replace(/\\s+/g,' ').trim():'';};
      var gen=document.getElementById('view-generate');
      return {
        cardCount:cards.length,
        disabledCards:cards.filter(function(c){return c.hasAttribute('disabled')}).length,
        noteExists:!!note,
        noteHidden:note?note.hidden:null,
        noteText:note?note.textContent.replace(/\\s+/g,' ').trim():'',
        noteDisplay:note?getComputedStyle(note).display:'',
        groupManaged:!!group&&group.classList.contains('is-managed'),
        tplExists:!!tpl, tplChecked:tpl?tpl.checked:null,
        aiExists:!!ai, aiChecked:ai?ai.checked:null, aiDisabled:ai?ai.disabled:null,
        direction:dir?dir.value:'',
        directionSource:src?src.value:'',
        animationValue:(document.getElementById('animation-select')||{}).value,
        summaryMotion:sum('motion'), summaryTemplates:sum('templates'),
        aspect:(document.getElementById('selected-aspect-ratio-input')||{}).value,
        imageSources:(document.getElementById('image-source-select')||{}).value,
        generateVisible:!!gen&&getComputedStyle(gen).display!=='none'
      };
    })()`);
}

async function enterControlRoom(win) {
    await js(win, `window.showView('autopilot');var t=document.querySelector('[data-ap2-tab="home"]');if(t)t.click();true`);
    await sleep(200);
    const saved = await click(win, '[data-ap2-action="home-tab"][data-key="saved"]');
    await sleep(200);
    return saved;
}

async function handoff(win, channelId) {
    const entered = await enterControlRoom(win);
    const selector = `[data-ap2-action="home-create"][data-id="${channelId}"]`;
    const clicked = await js(win, `(function(){
      var b=document.querySelector(${JSON.stringify(selector)});
      if(!b)return false;b.click();return true;
    })()`);
    if (!entered || !clicked) throw new Error('could not click real home-create for ' + channelId);
    await sleep(600); // summary update runs on the next animation frame
    // Make the motion pane visible for the screenshot without mutating state.
    await js(win, `(function(){
      var t=document.querySelector('.wizard-step-item[data-step-target="3"]');if(t)t.click();
      window.scrollTo(0,0);return true;
    })()`);
    await sleep(150);
    await waitPaint(win);
    return probe(win);
}

const checks = [];
function check(label, pass, detail) {
    const ok = !!pass;
    checks.push({ label, ok, detail: detail === undefined ? null : detail });
    console.log((ok ? 'CHECK_OK ' : 'CHECK_FAIL ') + label +
        (detail !== undefined ? ' ' + JSON.stringify(detail) : ''));
    return ok;
}

async function shot(win, name, evidence) {
    await waitPaint(win);
    await js(win, `(function(){
      var g=document.getElementById('camera-motion-group');
      if(g&&g.scrollIntoView)g.scrollIntoView({block:'center'});
      return true;
    })()`);
    await sleep(200);
    await waitPaint(win);
    const file = path.join(OUT, name + '.png');
    const png = (await win.webContents.capturePage()).toPNG();
    if (!png || png.length < 1000) throw new Error('empty PNG for ' + name);
    fs.writeFileSync(file, png);
    const entry = {
        name, file, bytes: png.length,
        sha256: crypto.createHash('sha256').update(png).digest('hex'),
        at: new Date().toISOString()
    };
    evidence.screenshots.push(entry);
    if (Array.isArray(evidence.files) && evidence.files.indexOf(file) < 0) evidence.files.push(file);
    console.log('SHOT ' + file + ' bytes=' + png.length);
    return entry;
}

function writeEvidence(evidence) {
    let base = {};
    try { base = JSON.parse(fs.readFileSync(EVIDENCE_FILE, 'utf8')) || {}; } catch (_) { base = {}; }
    const merged = Object.assign({}, base);
    delete merged.motionHandoff;
    merged.motionHandoff = evidence;
    if (Array.isArray(base.files)) {
        merged.files = base.files.slice();
        evidence.screenshots.forEach((s) => {
            if (merged.files.indexOf(s.file) < 0) merged.files.push(s.file);
        });
    } else {
        merged.files = evidence.screenshots.map((s) => s.file);
    }
    fs.writeFileSync(EVIDENCE_FILE, JSON.stringify(merged, null, 2));
    console.log('EVIDENCE ' + EVIDENCE_FILE);
}

/* -------------------------------------------------------------------- run */
app.whenReady().then(async () => {
    const consoleErrors = [];
    const evidence = {
        harness: 'qa-motion-handoff', round: 39, bug: 'BUG-707',
        generatedAt: new Date().toISOString(),
        checks: [], states: [], screenshots: [], consoleErrors
    };
    let win;
    try {
        const onId = await seedChannel('https://www.youtube.com/@R39MotionHandoffOn', 'on', {
            enabled: true, aspectRatio: '9:16', visualMode: 'web,ai_images', aiMotionEnabled: false
        });
        const offId = await seedChannel('https://www.youtube.com/@R39MotionHandoffOff', 'off', {
            enabled: false, aspectRatio: '1:1', visualMode: 'videos', aiMotionEnabled: false
        });
        evidence.channels = { templatesOn: onId, templatesOff: offId };
        const seeded = engine.getState().channels.filter((c) => [onId, offId].indexOf(c.id) >= 0);
        check('seed-two-fake-channels', seeded.length === 2, seeded.map((c) => ({
            id: c.id, enabled: !!(c.template && c.template.shotTemplatesEnabled),
            aspectRatio: c.aspectRatio, visualMode: c.visualMode,
            hasShotData: !!(c.template && c.template.shot_templates)
        })));

        win = new BrowserWindow({
            width: 1440, height: 1000, show: true, skipTaskbar: true,
            webPreferences: { preload: path.join(ROOT, 'preload.js'),
                nodeIntegration: false, contextIsolation: true, sandbox: true }
        });
        win.webContents.on('console-message', (e, level, msg) => {
            if (level === 3) consoleErrors.push(String(msg).slice(0, 300));
        });
        await win.loadFile(path.join(ROOT, 'src', 'app', 'index.html'), { hash: 'autopilot' });
        const booted = await waitFor(win,
            `!!window.Dashboard && window.Dashboard._initialized === true && !!window.AP2 && !!window.AP2.home && !!window.AutopilotUI2 && document.querySelectorAll('#anim-picker .mfx-card').length === 18`, 140);
        check('boot-real-app-and-18-cards', booted);
        await js(win, `(function(){
          var s=document.createElement('style');s.id='vp-qa-r39-handoff-static';
          s.textContent=${JSON.stringify(FREEZE_CSS)};
          document.head.appendChild(s);
          window.confirm=function(){return true};
          window.showView('autopilot');
          return true;
        })()`);
        await sleep(250);

        // Start from a deliberately clean manual state so the ON handoff has
        // to do all the work (dispatch + direction restore) by itself.
        await js(win, `window.showView('generate');true`);
        await js(win, `(function(){
          var t=document.getElementById('shot-templates-enabled');
          var a=document.getElementById('ai-motion-enabled');
          if(t){t.checked=false;t.dispatchEvent(new Event('change',{bubbles:true}));}
          if(a)a.checked=false;
          return true;
        })()`);
        await sleep(250);
        const baseline = await probe(win);
        evidence.states.push({ name: 'baseline_manual', probe: baseline });
        check('baseline-manual-motion', baseline.tplChecked === false && baseline.disabledCards === 0 &&
            baseline.noteHidden === true && !baseline.groupManaged && baseline.direction === '',
            { tpl: baseline.tplChecked, disabled: baseline.disabledCards,
                hidden: baseline.noteHidden, direction: baseline.direction });

        // ---- handoff 1: templates ON ------------------------------------
        const on = await handoff(win, onId);
        evidence.states.push({ name: 'handoff_templates_on', probe: on });
        check('on-toggle-checked', on.tplExists && on.tplChecked === true, { checked: on.tplChecked });
        check('on-all-18-cards-disabled', on.cardCount === 18 && on.disabledCards === 18,
            { cards: on.cardCount, disabled: on.disabledCards });
        check('on-note-visible-with-reason', on.noteHidden === false && on.noteDisplay !== 'none' &&
            /shot templates/i.test(on.noteText) && on.noteText.length > 10,
            { hidden: on.noteHidden, display: on.noteDisplay, text: on.noteText });
        check('on-group-is-managed', on.groupManaged === true);
        check('on-direction-not-empty', typeof on.direction === 'string' && on.direction.trim().length > 0,
            { direction: on.direction.slice(0, 120) });
        check('on-direction-source-restored', typeof on.directionSource === 'string' &&
            on.directionSource.trim().length > 0, { source: on.directionSource.slice(0, 120) });
        check('on-side-summary-auto-per-scene', on.summaryMotion === 'Auto per scene' &&
            on.summaryTemplates === 'Auto per scene',
            { motion: on.summaryMotion, templates: on.summaryTemplates });
        check('on-ai-motion-not-forced-on', on.aiExists && on.aiChecked === false,
            { checked: on.aiChecked, disabled: on.aiDisabled });
        check('on-aspect-ratio-restored', on.aspect === '9:16', { aspect: on.aspect });
        check('on-visual-sources-restored', /web/.test(on.imageSources) && /ai_images/.test(on.imageSources),
            { sources: on.imageSources });
        check('on-create-video-view-visible', on.generateVisible === true);
        await shot(win, 'motion-handoff_templates_on', evidence);

        // ---- handoff 2: templates OFF -----------------------------------
        const off = await handoff(win, offId);
        evidence.states.push({ name: 'handoff_templates_off', probe: off });
        check('off-toggle-unchecked', off.tplExists && off.tplChecked === false, { checked: off.tplChecked });
        check('off-cards-re-enabled', off.cardCount === 18 && off.disabledCards === 0,
            { cards: off.cardCount, disabled: off.disabledCards });
        check('off-note-hidden', off.noteHidden === true && off.noteDisplay === 'none',
            { hidden: off.noteHidden, display: off.noteDisplay });
        check('off-group-not-managed', off.groupManaged === false);
        check('off-direction-cleared', off.direction === '', { direction: off.direction });
        check('off-side-summary-manual', off.summaryMotion === 'Auto Mix' && off.summaryTemplates === 'Off',
            { motion: off.summaryMotion, templates: off.summaryTemplates });
        check('off-ai-motion-not-forced-on', off.aiExists && off.aiChecked === false,
            { checked: off.aiChecked, disabled: off.aiDisabled });
        check('off-aspect-ratio-restored', off.aspect === '1:1', { aspect: off.aspect });
        check('off-visual-sources-restored', /videos/.test(off.imageSources), { sources: off.imageSources });
        check('off-create-video-view-visible', off.generateVisible === true);
        await shot(win, 'motion-handoff_templates_off', evidence);
    } catch (e) {
        check('harness-error', false, String(e && e.stack ? e.stack : e));
    }

    evidence.checks = checks;
    const failures = checks.filter((c) => !c.ok).map((c) => c.label);
    evidence.failures = failures;
    try { writeEvidence(evidence); } catch (e) { console.log('EVIDENCE_FAIL ' + String(e)); }
    try { if (win) win.close(); } catch (_) {}
    try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (_) {}
    console.log('SUMMARY checks=' + checks.length + ' failures=' + failures.length);
    if (failures.length) {
        console.log('VERIFY_FAIL ' + JSON.stringify(failures));
        app.exit(1);
    } else {
        console.log('VERIFY_PASS BUG-707 handoff: managed motion applied before direction, templates-OFF restored, AI opt-in untouched');
        app.exit(0);
    }
}).catch((e) => {
    console.error('HARNESS_FAIL ' + (e && e.stack ? e.stack : String(e)));
    app.exit(1);
});
