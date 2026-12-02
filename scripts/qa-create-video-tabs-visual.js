'use strict';
/**
 * Real-Electron BASELINE screenshot harness for:
 *   1) Create Video step-1 mode tabs + step-2/3/4 wizard tabs
 *   2) Autopilot Control Room buttons (Analyze channel / View channel / Add channel)
 *
 * Baseline = reported broken state. Product code is NOT changed and panel
 * content is NOT seeded: if a tab renders nothing, that blank state is
 * captured and logged. Only unrelated startup IPC is stubbed, and a minimal
 * channel fixture is supplied so the Autopilot "View channel"/"Add channel"
 * buttons exist in the DOM (their visibility depends on saved channels).
 *
 * Launch (captures whatever state the working tree is in):
 *   env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron scripts/qa-create-video-tabs-visual.js
 *
 * Because the cv/ap fixes can land during a QA round, the two reported defects
 * can be reproduced in the HARNESS ONLY (product code untouched) to keep the
 * 'before' PNGs faithful:
 *   VP_BASELINE_CV_BROKEN=1  re-nest mode panels under #group-script-input and
 *                            wizard steps 2-4 under #wizard-step-1
 *   VP_BASELINE_AP_BROKEN=1  force the original lime-on-light button colors
 *   env -u ELECTRON_RUN_AS_NODE VP_BASELINE_CV_BROKEN=1 VP_BASELINE_AP_BROKEN=1 \
 *     ./node_modules/.bin/electron scripts/qa-create-video-tabs-visual.js
 */
const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-create-video-tabs-'));
const SETTINGS = path.join(TMP, 'settings');
fs.mkdirSync(SETTINGS, { recursive: true });
process.env.VIDPULSE_SETTINGS_DIR = SETTINGS;
app.setPath('userData', path.join(TMP, 'userdata'));

const mk = require(path.join(ROOT, 'ota', 'master-keys.js'));
mk.hook(app);
const engine = require(path.join(ROOT, 'src', 'engine', 'autopilotEngine.js'));
engine.setEmitter(() => {});
try {
    engine.dispatch('variety-add', {
        source: 'https://www.youtube.com/@QaBaselineChannel',
        transcriptLimit: 2, videosToStudy: 10, testMode: true
    });
} catch (e) { console.log('FIXTURE_NOTE ' + String(e).slice(0, 160)); }

const PHASE = process.env.VP_UI_PHASE === 'after' ? 'after' : 'before';
const SHOT_ROOT = path.join(ROOT, 'screenshots', PHASE);
const CV_DIR = path.join(SHOT_ROOT, 'create-video');
const AP_DIR = path.join(SHOT_ROOT, 'autopilot-buttons');
fs.mkdirSync(CV_DIR, { recursive: true });
fs.mkdirSync(AP_DIR, { recursive: true });

// Static contract from cv-scout: the reported break was a malformed
// `<div ... </div>` that re-parented the mode panels and wizard panes.
function staticChecks() {
    const src = fs.readFileSync(path.join(ROOT, 'src', 'app', 'index.html'), 'utf8');
    const results = [];
    const check = (name, pass, detail) => {
        results.push({ name, pass: !!pass, detail });
        console.log((pass ? 'STATIC_OK ' : 'STATIC_FAIL ') + name + ' ' + (detail || ''));
    };
    check('no-malformed-div', !/<div\s+<\/div>/.test(src));
    const needed = ['group-script-input', 'group-topic-input', 'group-audio-input', 'group-avatar-input',
        'group-json-input', 'wizard-step-1', 'wizard-step-2', 'wizard-step-3', 'wizard-step-4'];
    check('all-panel-ids-present', needed.every(id => src.indexOf('id="' + id + '"') !== -1));
    return results;
}

const stubs = {
    'get-license': async () => null,
    'get-auth': async () => null,
    'save-auth': async () => true,
    'clear-auth': async () => true,
    'save-license': async () => true,
    'clear-license': async () => true,
    'get-device-id': async () => 'qa-create-video-device',
    'local-license-activate': async () => ({}),
    'local-license-check': async () => ({}),
    'local-offline-session': async () => mk.offlineSession('qa-create-video-device'),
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
    // Shared wizard bootstrap reads these on startup; keep the harness quiet.
    'character-lock-image-get': async () => ({ ok: true, path: '' }),
    'character-lock-image-save': async () => ({ ok: true, path: '' }),
    'character-lock-image-clear': async () => ({ ok: true }),
    'visual-provider-prefs-get': async () => ({ ok: true,
        bing: true, google: true, web: { bing: true, google: true },
        stock_images: { gvids: true, commons: true, nasa: true },
        stock_videos: { gvids: true, commons: true, archive: true } }),
    'visual-provider-prefs-save': async (event, prefs) => Object.assign({ ok: true }, prefs || {}),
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
    'autopilot-state': async () => ({ ok: true, state: engine.getState() }),
    'autopilot-action': async (event, action, payload) => engine.dispatch(action, payload || {}),
    'flow-status': async () => ({ connected: false }),
    'flow-accounts-list': async () => ({ accounts: [] }),
    'antigravity-status': async () => ({ online: false, accounts: [], models: [] }),
    'antigravity-accounts': async () => ({ accounts: [] }),
    'tiktok-accounts-list': async () => ({ accounts: [] }),
    'gvids-accounts-list': async () => ({ accounts: [] }),
    'ytc-accounts-get': async () => ({ ok: true, accounts: [] }),
    'open-external': async () => true
};
Object.entries(stubs).forEach(([channel, fn]) => ipcMain.handle(channel, fn));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Electron 33's second executeJavaScript arg is `userGesture`, NOT `awaitPromise`.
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

// Grow the window so capturePage() includes below-the-fold content.
async function shot(win, dir, name, viewportWidth, viewportHeight) {
    await waitPaint(win);
    const scrollHeight = Number(await js(win, 'document.documentElement.scrollHeight')) || viewportHeight;
    const captureHeight = Math.min(4200, Math.max(viewportHeight, scrollHeight));
    const grew = captureHeight > viewportHeight;
    if (grew) {
        win.setContentSize(viewportWidth, captureHeight);
        if (!await waitFor(win, `Math.abs(window.innerHeight - ${captureHeight}) <= 1`, 30)) console.log('CAPTURE_RESIZE_FAILED ' + name);
        await waitPaint(win);
    }
    const file = path.join(dir, name + '.png');
    let png = null;
    for (let i = 0; i < 5; i++) {
        try {
            const image = await win.webContents.capturePage({ x: 0, y: 0, width: viewportWidth, height: captureHeight });
            const candidate = image.toPNG();
            if (candidate && candidate.length > 1000) { png = candidate; break; }
        } catch (e) { console.log('CAPTURE_RETRY ' + name + ' ' + String(e).slice(0, 120)); }
        await sleep(200);
        await waitPaint(win);
    }
    if (!png) throw new Error('capturePage produced an empty PNG for ' + name);
    fs.writeFileSync(file, png);
    console.log('SHOT ' + file + ' bytes=' + png.length + ' ' + viewportWidth + 'x' + captureHeight);
    if (grew) {
        win.setContentSize(viewportWidth, viewportHeight);
        await waitFor(win, `Math.abs(window.innerHeight - ${viewportHeight}) <= 1`, 30);
    }
}

// Pin the intended top-level view and hide the other one so a late async
// re-render cannot produce a stale wrong-view capture.
async function loadView(win, view, other, readyExpr) {
    await js(win, `window.showView(${JSON.stringify(view)}); true`);
    const ok = await waitFor(win, readyExpr);
    if (!ok) console.log('WAIT_FAILED ' + view);
    await js(win, `(function(){
      var t=document.getElementById('view-${view}'), o=document.getElementById('view-${other}');
      if(t) t.style.display='block';
      if(o) o.style.display='none';
      document.documentElement.scrollTop=0; window.scrollTo(0,0);
      return true;
    })()`);
    const visible = await js(win, `(function(){
      var t=document.getElementById('view-${view}'), o=document.getElementById('view-${other}');
      return !!t && getComputedStyle(t).display !== 'none' && !!o && getComputedStyle(o).display === 'none';
    })()`);
    if (!visible) console.log('WRONG_VIEW ' + view);
}

// DOM evidence for one mode tab. Reports whether the target panel actually
// rendered visible, non-empty content.
async function probeMode(win, label, tabSel, panelId) {
    await js(win, `(function(){var t=document.querySelector(${JSON.stringify(tabSel)}); if(t) t.click(); return true;})()`);
    await sleep(250);
    const r = await js(win, `(function(){
      var tab=document.querySelector(${JSON.stringify(tabSel)});
      var panel=document.getElementById(${JSON.stringify(panelId)});
      if(!panel) return {error:'NO_PANEL'};
      var ancestorBlocker=null, el=panel;
      while(el && el!==document.body){
        var cs=getComputedStyle(el);
        if(el.classList.contains('hidden')){ ancestorBlocker='hidden:'+(el.id||el.className); break; }
        if(cs.display==='none'){ ancestorBlocker='display:none:'+(el.id||el.className); break; }
        if(el.classList.contains('wizard-step-pane') && !el.classList.contains('active')){
          ancestorBlocker='inactive-pane:'+el.id; break;
        }
        el=el.parentElement;
      }
      var rect=panel.getBoundingClientRect();
      return {
        tab: ${JSON.stringify(tabSel)},
        panel: ${JSON.stringify(panelId)},
        tabActive: !!tab && tab.classList.contains('active'),
        hasHidden: panel.classList.contains('hidden'),
        display: getComputedStyle(panel).display,
        textLen: (panel.innerText||'').trim().length,
        ancestorBlocker: ancestorBlocker,
        offsetParent: !!panel.offsetParent,
        rectW: Math.round(rect.width), rectH: Math.round(rect.height)
      };
    })()`);
    const ok = r && !r.error && r.tabActive && !r.hasHidden && !r.ancestorBlocker &&
        r.display !== 'none' && r.textLen > 0 && r.offsetParent && r.rectW > 0 && r.rectH > 0;
    console.log((ok ? 'PANEL_OK ' : 'EMPTY_PANEL ') + label + ' ' + JSON.stringify(r));
    return { label, ok, evidence: r };
}

// DOM evidence for one wizard step tab (stepper click).
async function probeStep(win, label, stepTarget, panelId) {
    await js(win, `(function(){
      if(window.Dashboard) window.Dashboard.setScriptMode('script');
      var t=document.querySelector('.wizard-step-item[data-step-target="${stepTarget}"]');
      if(t) t.click();
      return true;
    })()`);
    await sleep(300);
    const r = await js(win, `(function(){
      var pane=document.getElementById(${JSON.stringify(panelId)});
      var item=document.querySelector('.wizard-step-item[data-step-target="${stepTarget}"]');
      if(!pane) return {error:'NO_PANE'};
      var ancestorBlocker=null, el=pane;
      while(el && el!==document.body){
        var cs=getComputedStyle(el);
        if(el.classList.contains('hidden')){ ancestorBlocker='hidden:'+(el.id||el.className); break; }
        if(cs.display==='none'){ ancestorBlocker='display:none:'+(el.id||el.className); break; }
        if(el.classList.contains('wizard-step-pane') && !el.classList.contains('active')){
          ancestorBlocker='inactive-pane:'+el.id; break;
        }
        el=el.parentElement;
      }
      var rect=pane.getBoundingClientRect();
      return {
        step: ${JSON.stringify(stepTarget)},
        panel: ${JSON.stringify(panelId)},
        stepActive: !!item && item.classList.contains('active'),
        activeClass: pane.classList.contains('active'),
        display: getComputedStyle(pane).display,
        textLen: (pane.innerText||'').trim().length,
        ancestorBlocker: ancestorBlocker,
        offsetParent: !!pane.offsetParent,
        rectW: Math.round(rect.width), rectH: Math.round(rect.height)
      };
    })()`);
    const ok = r && !r.error && r.stepActive && r.activeClass && !r.ancestorBlocker &&
        r.display !== 'none' && r.textLen > 0 && r.offsetParent && r.rectW > 0 && r.rectH > 0;
    console.log((ok ? 'PANEL_OK ' : 'EMPTY_PANEL ') + label + ' ' + JSON.stringify(r));
    return { label, ok, evidence: r };
}

function luminance(rgb) {
    const c = rgb.map(v => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
function parseRgb(s) {
    const m = String(s || '').match(/rgba?\(([^)]+)\)/);
    if (m) return m[1].split(',').slice(0, 3).map(x => parseInt(x, 10) || 0);
    // color-mix() renders as color(srgb r g b) with 0..1 channels.
    const c = String(s || '').match(/color\(srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)\)/);
    if (c) return [c[1], c[2], c[3]].map(v => Math.round(parseFloat(v) * 255));
    return null;
}
function contrast(fg, bg) {
    const a = luminance(fg), b = luminance(bg);
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

const BTN_NORMAL_COLOR = 'rgb(190, 255, 0)';
const BTN_NORMAL_BG = 'rgb(15, 16, 19)';
const BTN_HOVER_COLOR = 'rgb(212, 255, 77)';

async function readButtonStyle(win, sel) {
    return js(win, `(function(){
      var b=document.querySelector(${JSON.stringify(sel)});
      if(!b) return {error:'NO_BUTTON'};
      var cs=getComputedStyle(b), span=b.querySelector('span'), svg=b.querySelector('svg');
      return {
        text:(b.innerText||'').trim().slice(0,40),
        color:cs.color, bg:cs.backgroundColor, outline:cs.outline,
        spanColor:span?getComputedStyle(span).color:null,
        svgColor:svg?getComputedStyle(svg).color:null,
        visible:b.offsetParent!==null
      };
    })()`);
}

// CDP can force :hover / :focus-visible deterministically; ap-builder notes
// that :focus-visible (not plain :focus) owns the outline.
async function forcePseudo(win, sel, pseudo) {
    try {
        const dbg = win.webContents.debugger;
        if (!dbg.isAttached()) dbg.attach('1.3');
        await dbg.sendCommand('DOM.enable');
        await dbg.sendCommand('CSS.enable');
        const { root } = await dbg.sendCommand('DOM.getDocument', { depth: 1 });
        const { nodeId } = await dbg.sendCommand('DOM.querySelector', { nodeId: root.nodeId, selector: sel });
        if (!nodeId) return false;
        await dbg.sendCommand('CSS.forcePseudoState', {
            nodeId, forcedPseudoClasses: pseudo ? [pseudo] : []
        });
        await sleep(90);
        return true;
    } catch (e) {
        console.log('PSEUDO_FORCE_FAILED ' + pseudo + ' ' + String(e).slice(0, 140));
        return false;
    }
}

async function probeButton(win, label, sel) {
    // A viewport resize can leave the physical pointer over the button, and a
    // previous CDP force can survive a DOM replacement. Clear both before
    // sampling the "normal" state so the harness cannot mislabel hover as normal.
    try { await win.webContents.sendInputEvent({ type: 'mouseMove', x: 1, y: 1 }); } catch (_) {}
    await forcePseudo(win, sel, null);
    const normal = await readButtonStyle(win, sel);
    if (normal.error) {
        console.log('NO_BUTTON ' + label + ' ' + JSON.stringify(normal));
        return { label, ok: false, evidence: normal };
    }
    const fg = parseRgb(normal.color), bg = parseRgb(normal.bg);
    normal.contrast = fg && bg ? Number(contrast(fg, bg).toFixed(2)) : null;

    await forcePseudo(win, sel, 'hover');
    const hover = await readButtonStyle(win, sel);
    await forcePseudo(win, sel, null);
    const hfg = parseRgb(hover.color), hbg = parseRgb(hover.bg);
    hover.contrast = hfg && hbg ? Number(contrast(hfg, hbg).toFixed(2)) : null;

    await forcePseudo(win, sel, 'focus-visible');
    const focus = await readButtonStyle(win, sel);
    await forcePseudo(win, sel, null);

    const after = PHASE === 'after';
    const colorBad = after
        ? (normal.color !== BTN_NORMAL_COLOR || normal.bg !== BTN_NORMAL_BG || hover.color !== BTN_HOVER_COLOR)
        : !(normal.color === 'rgb(237, 239, 242)' && normal.bg === 'rgb(190, 255, 0)');
    const labelMismatch = after && ((normal.spanColor && normal.spanColor !== normal.color) ||
        (normal.svgColor && normal.svgColor !== normal.color));
    const focusBad = after && (String(focus.outline).indexOf('rgb(190, 255, 0)') === -1 ||
        String(focus.outline).indexOf('2px') === -1);
    const bad = !normal.visible || normal.contrast === null || normal.contrast < 7 ||
        hover.contrast === null || hover.contrast < 7 ||
        colorBad || labelMismatch || focusBad;
    const detail = { normal, hover, focus, colorBad, labelMismatch, focusBad };
    console.log((bad ? 'CONTRAST_FAIL ' : 'CONTRAST_OK ') + label + ' ' + JSON.stringify(detail));
    return { label, ok: !bad, evidence: detail };
}

// Runtime structure contract: the mode panels must be siblings, and the
// wizard panes must be siblings, with no hidden ancestor in the default state.
async function assertStructure(win) {
    const r = await js(win, `(function(){
      var groups=['group-script-input','group-topic-input','group-audio-input','group-avatar-input','group-json-input'];
      var panes=['wizard-step-1','wizard-step-2','wizard-step-3','wizard-step-4'];
      function info(ids){
        return ids.map(function(id){
          var el=document.getElementById(id);
          if(!el) return {id:id,missing:true};
          var chain=[], p=el.parentElement;
          while(p && p!==document.body){
            if(p.classList && p.classList.contains('hidden')) chain.push('hidden:'+p.id);
            if(p.classList && p.classList.contains('wizard-step-pane') && !p.classList.contains('active')) chain.push('inactive:'+p.id);
            p=p.parentElement;
          }
          return {id:id, parent:el.parentElement?el.parentElement.id:null, blockers:chain};
        });
      }
      return {groups:info(groups), panes:info(panes)};
    })()`);
    const ok = r.groups.every(g => !g.missing && g.parent === r.groups[0].parent && g.blockers.length === 0) &&
        r.panes.every(p => !p.missing && p.parent === r.panes[0].parent && p.blockers.length === 0);
    console.log((ok ? 'STRUCTURE_OK ' : 'STRUCTURE_FAIL ') + JSON.stringify(r));
    return { ok, evidence: r };
}

async function boot() {
    const win = new BrowserWindow({
        width: 1440, height: 1000, show: true, skipTaskbar: true,
        webPreferences: { preload: path.join(ROOT, 'preload.js'), nodeIntegration: false, contextIsolation: true, sandbox: true }
    });
    win.webContents.on('console-message', (e, level, msg) => {
        if (level === 3) console.log('CONSOLE_ERROR ' + String(msg).slice(0, 240));
    });
    await win.loadFile(path.join(ROOT, 'src', 'app', 'index.html'), { hash: 'generate' });
    if (!await waitFor(win, `!!window.Dashboard && window.Dashboard._initialized === true && !!window.showView`, 120)) {
        console.log('DASHBOARD_INIT_WAIT_FAILED');
    }
    // Baseline structure probe BEFORE the visual-stability style is injected.
    const structure = await js(win, `(function(){
      var ids=['group-script-input','group-topic-input','group-audio-input','group-avatar-input','group-json-input','wizard-step-1','wizard-step-2','wizard-step-3','wizard-step-4'];
      return ids.map(function(id){
        var el=document.getElementById(id);
        if(!el) return {id:id, missing:true};
        var cs=getComputedStyle(el);
        return {id:id, parent:el.parentElement?el.parentElement.id||el.parentElement.className.slice(0,30):null,
          display:cs.display, opacity:cs.opacity, visibility:cs.visibility, hidden:el.classList.contains('hidden')};
      });
    })()`);
    console.log('BASE_STRUCTURE ' + JSON.stringify(structure));
    const malformed = await js(win, `(function(){
      var bad=[];
      document.querySelectorAll('div').forEach(function(d){
        if((d.textContent||'').trim()==='' && d.attributes.length===0) bad.push(d.outerHTML.slice(0,80));
      });
      return bad.slice(0,10);
    })()`);
    console.log('BASE_EMPTY_DIVS ' + JSON.stringify(malformed));
    await js(win, `(function(){
      var s=document.createElement('style'); s.id='vp-qa-static';
      s.textContent='*,*::before,*::after{animation:none!important;transition:none!important;opacity:1!important;visibility:visible!important;scroll-behavior:auto!important}';
      document.head.appendChild(s); window.confirm=function(){return true}; return true;
    })()`);
    // If the fixes have already landed, reproduce the reported defects in the
    // harness only (never in product code) so 'before' stays a true baseline.
    // Reproduce the broken nesting reported by cv-scout:
    // broken nesting in the harness only (no product edit): the mode panels
    // were children of #group-script-input and wizard steps 2-4 were children
    // of #wizard-step-1, so switching mode/step hid the selected panel.
    if (process.env.VP_BASELINE_CV_BROKEN === '1') {
        const moved = await js(win, `(function(){
          function move(id, parentId){
            var el=document.getElementById(id), p=document.getElementById(parentId);
            if(!el||!p||el.parentElement===p) return false;
            p.appendChild(el); return true;
          }
          var out=[];
          ['group-topic-input','group-audio-input','group-avatar-input','group-json-input'].forEach(function(id){
            if(move(id,'group-script-input')) out.push(id);
          });
          [2,3,4].forEach(function(n){
            if(move('wizard-step-'+n,'wizard-step-1')) out.push('wizard-step-'+n);
          });
          return out;
        })()`);
        console.log('INJECTED_BROKEN_DOM moved=' + JSON.stringify(moved));
    }
    if (process.env.VP_BASELINE_AP_BROKEN === '1') {
        await js(win, `(function(){
          var s=document.createElement('style'); s.id='vp-qa-baseline-ap-broken';
          var sel='#ap2-root button[data-ap2-action="home-analyze"],'+
            '#ap2-root button[data-ap2-action="home-view"],'+
            '#ap2-root .ah-saved-head button[data-ap2-action="home-analyze-open"]';
          s.textContent=[
            sel+'{color:rgb(237,239,242)!important;background-color:rgb(190,255,0)!important;border-color:rgb(190,255,0)!important}',
            sel+':hover{color:rgb(237,239,242)!important;background-color:rgb(199,255,36)!important}',
            sel+':focus-visible{color:rgb(237,239,242)!important;background-color:rgb(190,255,0)!important}'
          ].join(' ');
          document.head.appendChild(s); return true;
        })()`);
        console.log('INJECTED_BROKEN_CSS active');
    }
    return win;
}

const evidence = [];

app.whenReady().then(async () => {
    const staticResults = staticChecks();
    const win = await boot();
    const structure = await assertStructure(win);
    console.log('=== CREATE VIDEO ' + PHASE.toUpperCase() + ' ===');
    await loadView(win, 'generate', 'autopilot', `document.getElementById('view-generate').style.display === 'block' && !!document.getElementById('wizard-step-1')`);
    await sleep(400);
    await js(win, `(function(){ if(document.getElementById('first-run-card')) document.getElementById('first-run-card').style.display='none'; return true; })()`);

    // Step 1 mode tabs. "Topic & Script" is reported as working; capture both
    // script (default) and AI topic (driven directly because its button is
    // display:none unless the AI script generator setting is on).
    evidence.push(await probeMode(win, 'topic-script', '#mode-script-btn', 'group-script-input'));
    await shot(win, CV_DIR, 'topic-script', 1440, 1000);

    await js(win, `(function(){ if(window.Dashboard) window.Dashboard.setScriptMode('topic'); return true; })()`);
    await sleep(250);
    evidence.push(await probeMode(win, 'topic-input', '#mode-topic-btn', 'group-topic-input'));
    await shot(win, CV_DIR, 'topic-input', 1440, 1000);

    for (const [label, sel, panel] of [
        ['upload-audio', '#mode-audio-btn', 'group-audio-input'],
        ['avatar-video', '#mode-avatar-btn', 'group-avatar-input'],
        ['json-input', '#mode-json-btn', 'group-json-input']
    ]) {
        evidence.push(await probeMode(win, label, sel, panel));
        await shot(win, CV_DIR, label, 1440, 1000);
    }

    // Step 2/3/4 wizard tabs.
    for (const [label, step, panel] of [
        ['voice-audio', '2', 'wizard-step-2'],
        ['visual-motion', '3', 'wizard-step-3'],
        ['subtitle-render', '4', 'wizard-step-4']
    ]) {
        evidence.push(await probeStep(win, label, step, panel));
        await shot(win, CV_DIR, label, 1440, 1000);
    }

    console.log('=== AUTOPILOT BUTTONS ' + PHASE.toUpperCase() + ' ===');
    for (const [label, width, height] of [
        ['desktop', 1440, 1000], ['tablet', 768, 1024], ['mobile', 375, 812]
    ]) {
        win.setContentSize(width, height);
        if (!await waitFor(win, `Math.abs(window.innerWidth - ${width}) <= 1`, 30)) console.log('RESIZE_WAIT_FAILED ' + label);
        await loadView(win, 'autopilot', 'generate', `document.getElementById('view-autopilot').style.display === 'block' && !!document.getElementById('ap2-body-home')`);
        for (let i = 0; i < 25; i++) {
            await js(win, `(function(){var t=document.querySelector('[data-ap2-tab="home"]'); if(t)t.click(); return true;})()`);
            await sleep(120);
            if (await js(win, `(function(){var b=document.getElementById('ap2-body-home'); return !!b && b.children.length>0 && !b.querySelector('.ap2-loading');})()`)) break;
        }
        const viewProbe = await js(win, `(function(){
          var v=document.getElementById('view-autopilot'), g=document.getElementById('view-generate');
          var body=document.getElementById('ap2-body-home');
          var panel=document.querySelector('[data-ap2-panel="home"]');
          return {
            autopilot:getComputedStyle(v).display, generate:getComputedStyle(g).display,
            bodyHtmlLen: body ? body.innerHTML.length : -1,
            panelDisplay: panel ? getComputedStyle(panel).display : null,
            root: !!document.getElementById('ap2-root')
          };
        })()`);
        console.log('AP_DIAG ' + label + ' ' + JSON.stringify(viewProbe));
        if (viewProbe.autopilot === 'none' || viewProbe.generate !== 'none') console.log('WRONG_VIEW autopilot/' + label + ' ' + JSON.stringify(viewProbe));
        if (viewProbe.bodyHtmlLen < 100) console.log('EMPTY_PANEL autopilot-home/' + label + ' ' + JSON.stringify(viewProbe));

        // Analyze channel view (Overview)
        await js(win, `(function(){var t=document.querySelector('[data-ap2-action="home-tab"][data-key="analyze"]'); if(t)t.click(); window.scrollTo(0,0); return true;})()`);
        await sleep(350);
        evidence.push(await probeButton(win, 'analyze-channel/' + label, 'button[data-ap2-action="home-analyze"]'));
        await shot(win, AP_DIR, 'overview-analyze_' + label, width, height);

        // Saved channels view (View channel / Add channel buttons)
        await js(win, `(function(){var t=document.querySelector('[data-ap2-action="home-tab"][data-key="saved"]'); if(t)t.click(); window.scrollTo(0,0); return true;})()`);
        await sleep(350);
        evidence.push(await probeButton(win, 'view-channel/' + label, 'button[data-ap2-action="home-view"]'));
        evidence.push(await probeButton(win, 'add-channel/' + label, '.ah-saved-head button[data-ap2-action="home-analyze-open"]'));
        await shot(win, AP_DIR, 'saved-channels_' + label, width, height);
    }

    const failures = evidence.filter(e => e.ok === false).map(e => e.label);
    const staticFailures = staticResults.filter(r => !r.pass).map(r => r.name);
    console.log(PHASE.toUpperCase() + '_SUMMARY checks=' + evidence.length +
        ' failures=' + failures.length + ' static_failures=' + staticFailures.length +
        ' structure=' + structure.ok + ' out_create_video=' + CV_DIR + ' out_autopilot=' + AP_DIR);
    fs.writeFileSync(path.join(SHOT_ROOT, 'create-video-tabs-' + PHASE + '-evidence.json'),
        JSON.stringify({ phase: PHASE, structure, static: staticResults, evidence }, null, 2));
    if (PHASE === 'after') {
        if (failures.length || staticFailures.length || !structure.ok) {
            console.log('VERIFY_FAIL ' + JSON.stringify({ failures, staticFailures, structure: structure.ok }));
            app.exit(1);
            return;
        }
        console.log('VERIFY_PASS all tabs render content and all buttons are readable');
    }
    app.exit(0);
}).catch((e) => {
    console.error(e && e.stack ? e.stack : String(e));
    app.exit(1);
});
