'use strict';
/**
 * Real-Electron screenshot + verification harness for Round 23 UI polish.
 *
 * Default (no VP_UI_PHASE) captures the TRUE-BEFORE baseline into
 * screenshots/before/round23-ui-polish/ and writes baseline-evidence.json.
 * With VP_UI_PHASE=after it captures the post-fix state into
 * screenshots/after/round23-ui-polish/, writes round23-ui-polish-after-evidence.json,
 * includes a before/after metric comparison, runs all contract assertions and
 * exits non-zero on any failure. It does NOT inject any broken state.
 *
 * Launch:
 *   # before
 *   env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron scripts/qa-round23-ui-polish-visual.js
 *   # after
 *   VP_UI_PHASE=after env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron scripts/qa-round23-ui-polish-visual.js
 *
 * Targets (product code is NOT edited):
 *   1) Create Video -> Topic & Script -> "Video title (optional)" input
 *      (#video-title-input), normal + focus states, at 1440 / 768 / 375.
 *   2) Connect Accounts (view 'antigravity') with realistically populated
 *      stubbed accounts, at 1440 / 768 / 375, full-page/overflowing layout.
 *   3) Settings -> "Video quality" control (#video-settings-resolution card),
 *      at 1440 / 768 / 375, showing placement + vertical footprint.
 *
 * Modeled on scripts/qa-create-video-tabs-visual.js and
 * scripts/qa-autopilot-workspaces-visual.js: real Electron, real preload,
 * temp userData/settings, IPC stubs, master-key hook, animations disabled,
 * capturePage() with a stale-frame (sha256) guard.
 */
const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..');
// VP_UI_PHASE=after switches this harness from the TRUE-BEFORE baseline capture
// to the post-fix verification capture. Default behavior is unchanged.
const PHASE = process.env.VP_UI_PHASE === 'after' ? 'after' : 'before';
const AFTER = PHASE === 'after';
// The fixed product can no longer produce the original BEFORE pixels. To
// reproduce them, the before phase may inject pre-fix styling via CSS/DOM only.
// Never run the before phase without this flag: it would overwrite the genuine
// before PNGs with post-fix captures.
const BROKEN = process.env.VP_BASELINE_ROUND23_BROKEN === '1';
if (!AFTER && !BROKEN) {
    console.error('REFUSING_BEFORE_PHASE_WITHOUT_INJECTION: set VP_BASELINE_ROUND23_BROKEN=1 to recapture the reconstructed pre-fix baseline.');
    process.exit(2);
}
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-round23-ui-polish-'));
const SETTINGS = path.join(TMP, 'settings');
const OUT = path.join(ROOT, 'screenshots', PHASE, 'round23-ui-polish');
const EVIDENCE_FILE = AFTER ? 'round23-ui-polish-after-evidence.json' : 'baseline-evidence.json';
const BEFORE_EVIDENCE = path.join(ROOT, 'screenshots', 'before', 'round23-ui-polish', 'baseline-evidence.json');
fs.mkdirSync(SETTINGS, { recursive: true });
fs.mkdirSync(OUT, { recursive: true });
process.env.VIDPULSE_SETTINGS_DIR = SETTINGS;
app.setPath('userData', path.join(TMP, 'userdata'));

const mk = require(path.join(ROOT, 'ota', 'master-keys.js'));
mk.hook(app);

// Populated fixtures so the Connect Accounts cards exist in the DOM.
const FLOW_ACCOUNTS = [{ id: 'flow-1', email: 'studio@gmail.com', active: true }];
const AG_ACCOUNTS = [{ file: 'ag-1.json', email: 'studio@gmail.com', type: 'antigravity', active: true }];
const YTC_ACCOUNTS = [{ id: 'gmail-1', email: 'creator@gmail.com', connected: true, channelCount: 2, sessionConnected: true }];
const TT_ACCOUNTS = [{ id: 'tt-1', name: 'TikTok Studio', file: 'tt-1.json', active: true }];
const GV_ACCOUNTS = [{ id: 'gv-1', name: 'Google Vids', file: 'gv-1.json', active: true }];
const MODELS = ['gemini-3-flash', 'claude-sonnet-4-6', 'gemini-3.5-flash-lite', 'claude-3.5-sonnet'];

const stubs = {
    'get-license': async () => null,
    'get-auth': async () => null,
    'save-auth': async () => true,
    'clear-auth': async () => true,
    'save-license': async () => true,
    'clear-license': async () => true,
    'get-device-id': async () => 'qa-round23-device',
    'local-license-activate': async () => ({}),
    'local-license-check': async () => ({}),
    'local-offline-session': async () => mk.offlineSession('qa-round23-device'),
    'ota-status': async () => ({}),
    'ota-check': async () => ({}),
    'ota-restart': async () => ({}),
    'get-install-info': async () => ({}),
    'get-app-version': async () => '1.1.54',
    'get-config': async () => ({}),
    'set-config': async () => ({}),
    'get-system-info': async () => ({ availableEncoders: ['libx264'], cpuCores: 8 }),
    'groq-key-status': async () => ({ ok: true, configured: false, masked: null }),
    'groq-key-save': async () => ({ ok: true, configured: false, masked: null }),
    'yt-data-key-status': async () => ({ ok: true, configured: false, masked: null }),
    'character-lock-image-get': async () => ({ ok: true, path: '' }),
    'antigravity-quota': async () => ({ ok: true, quota: { fetchedAt: Date.now(), accounts: [], models: [], blocked: null } }),
    'avatars-list': async () => [],
    'stock-media-keys-get': async () => ({ ok: true, pexels: true, pixabay: true }),
    'stock-media-keys-save': async () => ({ ok: true }),
    'visual-provider-prefs-get': async () => ({ ok: true, prefs: {}, bing: true, google: false }),
    'video-settings-get': async () => ({ ok: true, settings: { resolution: '1080p', fps: '30', kbps: 6000, gpuEnabled: true } }),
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
    'autopilot-state': async () => ({ ok: true, state: { channels: [], jobs: [], history: [], daily: [] } }),
    'autopilot-action': async () => ({ ok: true }),
    'flow-status': async () => ({ connected: true }),
    'flow-accounts-list': async () => ({ accounts: FLOW_ACCOUNTS }),
    'antigravity-status': async () => ({
        online: true, port: 8765, reason: '',
        settings: { enabled: true, primaryModel: 'gemini-3-flash', imagePromptModel: 'claude-sonnet-4-6', fallbackModel: 'gemini-3.5-flash-lite' },
        models: MODELS, accounts: AG_ACCOUNTS
    }),
    'antigravity-accounts': async () => ({ accounts: AG_ACCOUNTS }),
    'tiktok-accounts-list': async () => ({ accounts: TT_ACCOUNTS }),
    'gvids-accounts-list': async () => ({ accounts: GV_ACCOUNTS }),
    'ytc-accounts-get': async () => ({ ok: true, accounts: YTC_ACCOUNTS }),
    'open-external': async () => true
};

// Register a safe default for every real IPC channel first. Unexpected calls
// from a changed renderer must never produce "No handler registered" noise.
const mainSrc = fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8');
const channels = [...new Set([...mainSrc.matchAll(/ipcMain\.handle\(['"]([^'"]+)['"]/g)].map(m => m[1]))];
for (const channel of channels) {
    if (!stubs[channel]) stubs[channel] = async () => ({ ok: true });
}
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

// :focus / :focus-visible do not match unless the window itself has OS focus.
// Without this, programmatic el.focus() sets activeElement but no focus ring.
async function focusWindow(win) {
    try { win.focus(); win.webContents.focus(); } catch (_) {}
    await sleep(120);
}

// Pre-fix reproduction, injected as CSS/DOM only (never written to product
// files). Mirrors the original Round 23 BEFORE evidence metrics.
const BROKEN_CSS = `
/* A) Create Video title: original white/black 13.3333px Arial input. */
#video-title-input {
  background:#fff !important; color:#000 !important;
  font-family:Arial !important; font-size:13.3333px !important; font-weight:400 !important;
  line-height:normal !important; border:2px inset rgb(118,118,118) !important;
  border-radius:0 !important; padding:0 !important; height:19px !important;
  min-height:0 !important; box-sizing:content-box !important; outline:none !important;
}
#video-title-input::placeholder { color:#757575 !important; opacity:1 !important; }
/* B) Connected Accounts: original 2-column, open advanced section. */
#view-antigravity .sa-wrap { max-width:1120px !important; }
#view-antigravity .ca-account-grid,
#view-antigravity .sa-grid {
  grid-template-columns:repeat(2,minmax(0,1fr)) !important; gap:16px !important;
}
#view-antigravity .ca-account-grid .sa-card,
#view-antigravity .sa-grid .sa-card { padding:24px !important; gap:16px !important; }
#view-antigravity .ca-account-grid .sa-empty,
#view-antigravity .sa-grid .sa-empty { padding:32px !important; }
#view-antigravity .ca-account-grid .sa-avatar,
#view-antigravity .sa-grid .sa-avatar { width:40px !important; height:40px !important; }
#view-antigravity details.ca-advanced > summary,
#view-antigravity .ca-disclosure-summary { display:none !important; }
#view-antigravity details.ca-advanced { border:0 !important; background:transparent !important; }
#view-antigravity .ca-advanced-body,
#view-antigravity details.ca-advanced > div { display:block !important; padding:0 !important; }
/* C) Settings: original stacked flex card with grid .sa-field boxes. */
#view-settings .sa-settings-grid > .sa-card:first-child {
  display:flex !important; flex-direction:column !important;
  padding:24px !important; gap:16px !important; align-content:stretch !important;
}
#view-settings .sa-settings-grid > .sa-card:first-child .sa-field {
  display:grid !important; gap:8px !important; grid-template-columns:1fr !important;
}
#view-settings .sa-settings-grid > .sa-card:first-child .sa-card-head {
  display:flex !important; justify-content:space-between !important; align-items:center !important;
}
#view-settings .sa-settings-grid > .sa-card:first-child .sa-hint { margin-top:0 !important; }
#view-settings .sa-settings-grid > .sa-card:first-child .sa-status,
#view-settings .sa-settings-grid > .sa-card:first-child .sa-actions { margin-top:0 !important; }
#view-settings .sa-settings-grid > .sa-card:first-child .sa-card-desc { display:block !important; }
#view-settings .sa-settings-grid > .sa-card:first-child .sa-control { min-height:40px !important; }
@media (max-width:560px) {
  #view-settings .sa-settings-grid > .sa-card:first-child .sa-control { min-height:44px !important; }
}
`;

async function injectBrokenCss(win) {
    await js(win, `(function(){
      var s=document.getElementById('vp-qa-broken');
      if(!s){ s=document.createElement('style'); s.id='vp-qa-broken'; document.head.appendChild(s); }
      s.textContent=${JSON.stringify(BROKEN_CSS)};
      return true;
    })()`);
}

// Re-apply DOM state after AntigravityUI.refresh() re-renders the panel.
async function applyBrokenAccountsDom(win) {
    await js(win, `(function(){
      var d=document.querySelector('#view-antigravity details.ca-advanced');
      if(d) d.open=true;
      return true;
    })()`);
}

async function runLoad(win, expression) {
    await js(win, `window.__qaLoadDone=false; Promise.all(${expression}).then(function(){window.__qaLoadDone=true;}).catch(function(){window.__qaLoadDone=true;}); true`);
    if (!await waitFor(win, `window.__qaLoadDone===true`, 80)) console.log('LOAD_WAIT_FAILED');
}

// Stale-frame guard: mutate a DOM marker + force a paint before each capture,
// and accept a PNG only once its sha256 differs from the previous capture.
let lastShotHash = '';
async function setSizeAndWait(win, width, height, label) {
    for (let i = 0; i < 5; i++) {
        win.setContentSize(width, height);
        const size = win.getContentSize ? win.getContentSize() : [];
        if (Math.abs(size[0] - width) <= 2 && Math.abs(size[1] - height) <= 2) {
            await waitPaint(win);
            return true;
        }
        await sleep(200);
    }
    const size = win.getContentSize ? win.getContentSize() : [];
    console.log('RESIZE_FAILED ' + label + ' content=' + JSON.stringify(size) + ' wanted=' + width + 'x' + height);
    return false;
}
async function shot(win, name, viewportWidth, viewportHeight, opts) {
    opts = opts || {};
    await waitPaint(win);
    let captureHeight = viewportHeight;
    let grew = false;
    if (!opts.viewportOnly) {
        const scrollHeight = Number(await js(win, 'document.documentElement.scrollHeight')) || viewportHeight;
        captureHeight = Math.min(7000, Math.max(viewportHeight, scrollHeight));
        grew = captureHeight > viewportHeight;
        if (grew) {
            if (!await setSizeAndWait(win, viewportWidth, captureHeight, name + '/grow')) throw new Error('capture resize failed: ' + name);
            await waitPaint(win);
        }
    }
    const file = path.join(OUT, name + '.png');
    let png = null, hash = '';
    for (let i = 0; i < 8; i++) {
        try {
            await js(win, `document.body.dataset.qaShot=${JSON.stringify(name + '-' + Date.now() + '-' + i)}; true`);
            await waitPaint(win);
            const rect = { x: 0, y: 0, width: viewportWidth, height: captureHeight };
            const image = await win.webContents.capturePage(rect);
            const candidate = image.toPNG();
            if (candidate && candidate.length > 1000) {
                hash = crypto.createHash('sha256').update(candidate).digest('hex');
                png = candidate;
                if (hash !== lastShotHash) break;
            }
        } catch (e) { console.log('CAPTURE_RETRY ' + name + ' ' + String(e).slice(0, 120)); }
        await sleep(250);
        await waitPaint(win);
    }
    if (!png) throw new Error('capturePage produced an empty PNG for ' + name);
    const stale = hash === lastShotHash;
    if (stale) console.log('STALE_FRAME ' + name);
    lastShotHash = hash;
    fs.writeFileSync(file, png);
    console.log('SHOT ' + file + ' bytes=' + png.length + ' ' + viewportWidth + 'x' + captureHeight + ' stale=' + stale);
    if (grew) {
        if (!await setSizeAndWait(win, viewportWidth, viewportHeight, name + '/restore')) throw new Error('capture restore resize failed: ' + name);
        await waitPaint(win);
    }
    return { file, stale, width: viewportWidth, height: captureHeight, bytes: png.length, sha256: hash };
}

async function resize(win, width, height, label) {
    if (!await setSizeAndWait(win, width, height, label)) throw new Error('resize failed: ' + label);
    await waitPaint(win);
}

// Pin a top-level view so a late async re-render cannot produce a wrong-view capture.
async function loadView(win, view, other, readyExpr) {
    await js(win, `window.showView(${JSON.stringify(view)}); true`);
    const ok = await waitFor(win, readyExpr);
    if (!ok) console.log('WAIT_FAILED ' + view);
    await js(win, `(function(){
      var t=document.getElementById('view-${view}'), o=document.getElementById('view-${other}');
      if(t) t.style.display='block';
      if(o) o.style.display='none';
      document.documentElement.scrollTop=0; window.scrollTo(0,0);
      var main=document.querySelector('.app-main'); if(main) main.scrollTop=0;
      return true;
    })()`);
    const visible = await js(win, `(function(){
      var t=document.getElementById('view-${view}'), o=document.getElementById('view-${other}');
      return !!t && getComputedStyle(t).display !== 'none' && !!o && getComputedStyle(o).display === 'none';
    })()`);
    if (!visible) console.log('WRONG_VIEW ' + view);
}

const VIEWPORTS = [['desktop', 1440, 900], ['tablet', 768, 1024], ['mobile', 375, 812]];

// ---- DOM probes -----------------------------------------------------------
async function probeTitle(win, focused) {
    return js(win, `(function(){
      var el=document.getElementById('video-title-input');
      if(!el) return {error:'NO_TITLE_INPUT'};
      if(${focused ? 'true' : 'false'}) { el.focus(); }
      var cs=getComputedStyle(el);
      var label=document.querySelector('label[for="video-title-input"]');
      var card=el.closest('.input-dark-card');
      var csCard=card?getComputedStyle(card):null;
      var r=el.getBoundingClientRect();
      return {
        selector:'#video-title-input',
        activeElement:(document.activeElement&&document.activeElement.id)||null,
        labelText:label?(label.innerText||'').trim():null,
        placeholder:el.placeholder,
        maxLength:el.maxLength,
        rect:{x:Math.round(r.x),y:Math.round(r.y),width:Math.round(r.width),height:Math.round(r.height)},
        color:cs.color, background:cs.backgroundColor,
        placeholderColor:getComputedStyle(el,'::placeholder').color,
        fontSize:cs.fontSize, fontFamily:cs.fontFamily, fontWeight:cs.fontWeight,
        minHeight:cs.minHeight,
        border:cs.border, borderRadius:cs.borderRadius,
        boxShadow:cs.boxShadow, outline:cs.outline,
        padding:cs.padding, lineHeight:cs.lineHeight,
        hiddenDirection:(function(){var h=document.getElementById('shot-direction-input');return !!h && h.type==='hidden';})(),
        // Current source contract: five multi-select visual-source buttons.
        visualSourceButtons: document.querySelectorAll('#visual-source-cards .visual-source-btn').length,
        focusVisibleRule:(function(){
          var found=[];
          function scan(rules){
            if(!rules) return;
            for(var i=0;i<rules.length;i++){
              var r=rules[i];
              if(r.cssRules && r.selectorText===undefined){ scan(r.cssRules); continue; }
              var sel=r.selectorText||'';
              if(sel.indexOf(':focus-visible')!==-1) found.push(sel);
            }
          }
          for(var s=0;s<document.styleSheets.length;s++){
            try{ scan(document.styleSheets[s].cssRules); }catch(e){}
          }
          return found.slice(0,200);
        })(),
        visible:el.offsetParent!==null,
        card:csCard?{background:csCard.backgroundColor,border:csCard.border,borderRadius:csCard.borderRadius,boxShadow:csCard.boxShadow,padding:csCard.padding}:null,
        scrollWidth:el.scrollWidth, clientWidth:el.clientWidth,
        scrollHeight:el.scrollHeight, clientHeight:el.clientHeight
      };
    })()`);
}

async function probeBox(win, sel, rootSel) {
    return js(win, `(function(){
      var root=${rootSel ? JSON.stringify(rootSel) : 'null'};
      var scope=root?document.querySelector(root):document;
      var el=scope?scope.querySelector(${JSON.stringify(sel)}):null;
      if(!el) return {selector:${JSON.stringify(sel)},error:'NOT_FOUND'};
      var cs=getComputedStyle(el), r=el.getBoundingClientRect();
      return {
        selector:${JSON.stringify(sel)},
        rect:{x:Math.round(r.x),y:Math.round(r.y),width:Math.round(r.width),height:Math.round(r.height),top:Math.round(r.top),bottom:Math.round(r.bottom)},
        scrollWidth:el.scrollWidth, clientWidth:el.clientWidth,
        scrollHeight:el.scrollHeight, clientHeight:el.clientHeight,
        overflowX:cs.overflowX, overflowY:cs.overflowY,
        display:cs.display, position:cs.position,
        background:cs.backgroundColor, color:cs.color,
        padding:cs.padding, margin:cs.margin,
        visible:el.offsetParent!==null
      };
    })()`);
}

async function visibleLabels(win, rootSel) {
    return js(win, `(function(){
      var root=document.querySelector(${JSON.stringify(rootSel)});
      if(!root) return [];
      var out=[], seen={};
      root.querySelectorAll('button,[role=button],a.btn').forEach(function(b){
        var txt=(b.innerText||b.textContent||'').trim().replace(/\\s+/g,' ').slice(0,60);
        if(txt && b.offsetParent!==null && !seen[txt]){ seen[txt]=1; out.push(txt); }
      });
      return out.slice(0,40);
    })()`);
}

function boxMetrics(probe) {
    if (!probe || probe.error) return null;
    return {
        scrollWidth: probe.scrollWidth, clientWidth: probe.clientWidth,
        horizontalOverflow: probe.scrollWidth - probe.clientWidth,
        scrollHeight: probe.scrollHeight, clientHeight: probe.clientHeight,
        verticalOverflow: probe.scrollHeight - probe.clientHeight
    };
}

function focusRing(normal, focused) {
    if (!normal || !focused || normal.error || focused.error) return { visible: false, reason: 'probe-error' };
    const active = focused.activeElement === 'video-title-input';
    const shadowChanged = normal.boxShadow !== focused.boxShadow;
    const borderChanged = normal.border !== focused.border;
    const cardShadowChanged = !!(normal.card && focused.card && normal.card.boxShadow !== focused.card.boxShadow);
    const ringColor = /190,\s*255,\s*0|beff00|rgb\(190/.test(String(focused.boxShadow) + ' ' + String(focused.card && focused.card.boxShadow))
        ? 'lime' : null;
    return {
        visible: !!(active && (shadowChanged || borderChanged || cardShadowChanged)),
        activeElement: focused.activeElement,
        shadowChanged, borderChanged, cardShadowChanged, ringColor,
        normalBoxShadow: normal.boxShadow, focusedBoxShadow: focused.boxShadow,
        normalCardBoxShadow: normal.card && normal.card.boxShadow,
        focusedCardBoxShadow: focused.card && focused.card.boxShadow
    };
}

// ---- Contract helpers ----------------------------------------------------
function parseColor(str) {
    const m = String(str == null ? '' : str).match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+))?\s*\)/);
    if (!m) return null;
    return { r: +m[1], g: +m[2], b: +m[3], a: m[4] === undefined ? 1 : +m[4] };
}
function luminance(str) {
    const c = parseColor(str);
    if (!c) return null;
    const lin = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    const L = 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);
    // Composite against a dark surface for translucent text.
    return c.a < 1 ? L * c.a : L;
}
function isLight(str, threshold) {
    const L = luminance(str);
    return L !== null && L >= (threshold === undefined ? 0.4 : threshold);
}
function isWhite(str) {
    const c = parseColor(str);
    return !!c && c.a >= 0.99 && c.r >= 250 && c.g >= 250 && c.b >= 250;
}
function pxNum(str) {
    const m = String(str == null ? '' : str).match(/([\d.]+)\s*px/);
    return m ? +m[1] : 0;
}
function explicitOutline(str) {
    const s = String(str == null ? '' : str);
    if (!s || /none/i.test(s) || /auto/i.test(s)) return false;
    const m = s.match(/([\d.]+)\s*px/);
    return !!m && +m[1] >= 1;
}
function distinctRows(boxes) {
    const tops = boxes.filter(Boolean).map((b) => {
        const r = b.rect || b;
        return typeof r.top === 'number' ? r.top : r.y;
    });
    return new Set(tops.map((t) => Math.round(t / 8) * 8)).size;
}

// Contract probes (used only in the 'after' phase).
async function probeAccountsContract(win) {
    return js(win, `(function(){
      var grid=document.querySelector('#view-antigravity .ca-account-grid');
      var cards=grid?Array.prototype.slice.call(grid.children).filter(function(c){return c.classList&&c.classList.contains('sa-card')}):[];
      var details=document.querySelector('#view-antigravity .ca-advanced');
      var summary=document.querySelector('#view-antigravity .ca-disclosure-summary');
      var root=document.getElementById('antigravity-panel-container');
      var ids=['ag-toggle-enabled','ag-model-primary','ag-model-image','ag-model-fallback','ag-save-status','ag-login-notice','flow-login-banner'];
      var missingIds=ids.filter(function(id){return !document.getElementById(id)});
      var html=root?root.innerHTML:'';
      var handlers=['AntigravityUI.refresh()','AntigravityUI.startConnect()','AntigravityUI.addFlowAccount()','AntigravityUI.connectYouTubeAccount()','AntigravityUI.updateSetting('];
      var missingHandlers=handlers.filter(function(h){return html.indexOf(h)===-1});
      var minFont=null;
      ['.sa-card-title','.sa-row-name','.ca-disclosure-summary'].forEach(function(sel){
        var el=(grid||root)?root.querySelector(sel):null;
        if(el && el.offsetParent!==null){
          var f=parseFloat(getComputedStyle(el).fontSize);
          if(isFinite(f) && (minFont===null || f<minFont)) minFont=f;
        }
      });
      return {
        gridFound:!!grid,
        accountCardCount:cards.length,
        detailsFound:!!details,
        detailsOpen:!!(details&&details.open),
        summaryFound:!!summary,
        summaryText:summary?(summary.textContent||'').trim():null,
        missingIds:missingIds,
        missingHandlers:missingHandlers,
        minTextFont:minFont,
        docOverflow:Math.max(0,document.documentElement.scrollWidth-window.innerWidth)
      };
    })()`);
}

async function probeAccountsRestored(win) {
    return js(win, `(function(){
      var d=document.querySelector('#view-antigravity .ca-advanced');
      var vis=function(el){return !!el && el.offsetParent!==null};
      var modelIds=['ag-model-primary','ag-model-image','ag-model-fallback'];
      var selects=modelIds.map(function(id){return document.getElementById(id)});
      var status=document.getElementById('ag-save-status');
      var voice=document.querySelector('#view-antigravity .ca-advanced .sa-grid-voice');
      var providerCards=voice?Array.prototype.slice.call(voice.children).filter(function(c){return c.classList&&c.classList.contains('sa-card')}):[];
      var txt=(d?d.textContent:'')||'';
      return {
        detailsOpen:!!(d&&d.open),
        modelSelects:selects.filter(Boolean).length,
        modelSelectsVisible:selects.filter(vis).length,
        toggleVisible:vis(document.getElementById('ag-toggle-enabled')),
        statusFound:!!status, statusVisible:vis(status),
        statusLive:status?status.getAttribute('aria-live'):null,
        providerCards:providerCards.length,
        providerCardsVisible:providerCards.filter(vis).length,
        hasTikTok:txt.indexOf('TikTok')!==-1,
        hasGvids:txt.indexOf('Google Vids')!==-1,
        actionLabels:['Add TikTok Account','Add Google Vids Account'].filter(function(l){return txt.indexOf(l)!==-1})
      };
    })()`);
}

async function probeSettingsContract(win) {
    return js(win, `(function(){
      var card=document.querySelector('#view-settings .sa-settings-grid > .sa-card:first-child');
      var res=document.getElementById('video-settings-resolution');
      var fps=document.getElementById('video-settings-fps');
      var kbps=document.getElementById('video-settings-kbps');
      var status=document.getElementById('video-settings-status');
      var save=card?Array.prototype.slice.call(card.querySelectorAll('button')).find(function(b){return (b.textContent||'').indexOf('Save Settings')!==-1}):null;
      var labels=['video-settings-resolution','video-settings-fps','video-settings-kbps'].map(function(id){return !!document.querySelector('label[for="'+id+'"]')});
      var minFont=null;
      ['.sa-card-title','.sa-label'].forEach(function(sel){
        var el=card?card.querySelector(sel):null;
        if(el && el.offsetParent!==null){
          var f=parseFloat(getComputedStyle(el).fontSize);
          if(isFinite(f) && (minFont===null || f<minFont)) minFont=f;
        }
      });
      var rectOf=function(el){
        if(!el) return null;
        var r=el.getBoundingClientRect();
        return {x:Math.round(r.x),y:Math.round(r.y),top:Math.round(r.top),height:Math.round(r.height),width:Math.round(r.width)};
      };
      return {
        resolution:rectOf(res),
        fps:rectOf(fps),
        kbps:rectOf(kbps),
        // The .sa-field wrappers are the actual grid items; their tops define
        // the row layout even when the controls differ in height.
        resolutionField:rectOf(res&&res.closest('.sa-field')),
        fpsField:rectOf(fps&&fps.closest('.sa-field')),
        kbpsField:rectOf(kbps&&kbps.closest('.sa-field')),
        idsPresent:!!(res&&fps&&kbps&&status),
        labelsPresent:labels,
        statusLive:status?status.getAttribute('aria-live'):null,
        saveOnclick:save?(save.getAttribute('onclick')||''):null,
        minTextFont:minFont,
        docOverflow:Math.max(0,document.documentElement.scrollWidth-window.innerWidth)
      };
    })()`);
}

// PASS/FAIL accumulator (after phase only).
const results = [];
function check(name, ok, detail) {
    results.push({ name, ok: !!ok, detail: detail === undefined ? null : String(detail) });
    console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail === undefined ? '' : ' :: ' + detail));
}

// ROUND 30: the Groq card now also has a live Test key button and the GPU switch
// keeps a 44px visible touch target at tablet width. Targets keep the
// materially-lower guard while allowing those required controls.
const HEIGHT_TARGETS = { desktop: 1000, tablet: 1400, mobile: 1860 };
const CARD_HEIGHT_TARGETS = { desktop: 240, tablet: 240, mobile: 360 };
const ROW_TARGETS = { desktop: 1, tablet: 2, mobile: 3 };

// Concurrent, unrelated workstreams touched these files after the original
// baseline. Record their mtimes so the refresh can be audited.
const CONCURRENT_FILES = [
    'src/app/index.html',
    'src/app/assets/css/theme-v2.css',
    'src/app/assets/js/dashboard.js',
    'src/app/assets/js/ap-home.js',
    'src/app/assets/js/antidetect.js',
    'src/app/assets/css/antidetect.css',
    'src/app/assets/antidetect-browser.html',
    'src/app/assets/js/antidetect-browser.js',
    'src/app/assets/css/antidetect-browser.css'
];
function concurrentFileMtimes() {
    return CONCURRENT_FILES.map((rel) => {
        try {
            const st = fs.statSync(path.join(ROOT, rel));
            return { path: rel, mtime: st.mtime.toISOString(), mtimeMs: st.mtimeMs };
        } catch (e) {
            return { path: rel, error: 'STAT_FAILED' };
        }
    });
}

// Genuine pre-fix PNGs preserved in the viewer cache. The reconstructed
// harness-injected captures below are supplementary to these originals.
const SUPPLEMENTARY_GENUINE = [
    { label: 'connect-accounts-desktop-genuine', view: 'connectAccounts', viewport: 'desktop',
      path: 'C:/Users/shabb/.workbuddy-ai/blobs/f7/f7126f262194c2d1180792ddd2139d437df8aa4563f814e08128801fb362bbb5.png',
      sha256: 'f7126f262194c2d1180792ddd2139d437df8aa4563f814e08128801fb362bbb5' },
    { label: 'connect-accounts-mobile-genuine', view: 'connectAccounts', viewport: 'mobile',
      path: 'C:/Users/shabb/.workbuddy-ai/blobs/4a/4ae176206ecfc83298844d1dbcabe7fdb40cb7bb33dd75ebd66315f00889e384.png',
      sha256: '4ae176206ecfc83298844d1dbcabe7fdb40cb7bb33dd75ebd66315f00889e384' },
    { label: 'settings-video-quality-desktop-genuine', view: 'settingsVideoQuality', viewport: 'desktop',
      path: 'C:/Users/shabb/.workbuddy-ai/blobs/0a/0a77e380c8f72f57119bfd4405325a909e58c76b26f189ac360da9caa4a6c96e.png',
      sha256: '0a77e380c8f72f57119bfd4405325a909e58c76b26f189ac360da9caa4a6c96e' },
    { label: 'video-title-user-screenshot-genuine', view: 'createVideoTitle', viewport: 'user',
      path: 'C:/Users/shabb/.workbuddy-ai/blobs/37/37ea45afff4ba03c198f7ede75128e621c998f0ef22c2ee0f5d4319d9f83797a.png',
      sha256: '37ea45afff4ba03c198f7ede75128e621c998f0ef22c2ee0f5d4319d9f83797a' }
].map((b) => {
    try {
        b.bytes = fs.statSync(b.path).size;
        b.sha256Verified = crypto.createHash('sha256').update(fs.readFileSync(b.path)).digest('hex') === b.sha256;
    } catch (e) { b.error = 'STAT_FAILED'; }
    return b;
});

const evidence = {
    phase: PHASE,
    capturedAt: new Date().toISOString(),
    reconstructed: !!process.env.VP_BASELINE_ROUND23_BROKEN,
    reconstruction: (!AFTER && BROKEN) ? 'harness-injected pre-fix reproduction' : null,
    // Explicit, self-describing manifest of genuine (non-reconstructed) PNGs.
    genuineSupplements: (!AFTER && BROKEN) ? SUPPLEMENTARY_GENUINE : [],
    supplementaryGenuine: (!AFTER && BROKEN) ? SUPPLEMENTARY_GENUINE : [],
    note: AFTER
        ? 'Post-fix verification capture for Round 23 UI polish. Product code untouched; no broken state injected. Includes before/after metric comparison and PASS/FAIL contract checks.'
        : (BROKEN
            ? 'Reconstructed pre-fix baseline: the fixed product can no longer render the original BEFORE state, so VP_BASELINE_ROUND23_BROKEN=1 injects the pre-fix styles via CSS/DOM only. Product files untouched. True original metrics remain in baseline-evidence.json targets; genuine original PNGs are listed under supplementaryGenuine.'
            : 'Refreshed TRUE BEFORE capture taken immediately before Round 23 edits. Re-run after concurrent unrelated workstreams modified src/app/index.html (14:59:50) and src/app/assets/css/theme-v2.css (15:00:21); the three target controls are unchanged, only neighboring Settings markup changed. Product code untouched by this harness.'),
    refresh: {
        kind: AFTER ? 'round23-ui-polish-after' : (BROKEN ? 'reconstructed-pre-fix-injected' : 'refreshed-true-before'),
        reason: AFTER
            ? 'Post-fix verification of the three scoped UI polish targets.'
            : (BROKEN
                ? 'Harness-injected pre-fix reproduction (CSS/DOM only) to regenerate the 12 BEFORE views; no product-file edits.'
                : 'Concurrent unrelated edits after original baseline; overwrite all BEFORE artifacts.'),
        concurrentUnrelatedFileMtimes: concurrentFileMtimes()
    },
    viewports: VIEWPORTS.map(v => ({ label: v[0], width: v[1], height: v[2] })),
    consoleErrors: [],
    targets: {
        createVideoTitle: {},
        connectAccounts: {},
        settingsVideoQuality: {}
    }
};

// Load the baseline JSON for the before/after comparison (after phase only).
let beforeData = null;
if (AFTER) {
    try {
        beforeData = JSON.parse(fs.readFileSync(BEFORE_EVIDENCE, 'utf8'));
    } catch (e) {
        console.log('BEFORE_EVIDENCE_LOAD_FAILED ' + String(e).slice(0, 160));
    }
}

app.whenReady().then(async () => {
    let consoleErrors = [];
    const win = new BrowserWindow({
        width: 1440, height: 900, show: true, skipTaskbar: true,
        webPreferences: { preload: path.join(ROOT, 'preload.js'), nodeIntegration: false, contextIsolation: true, sandbox: true }
    });
    win.webContents.on('console-message', (e, level, msg) => {
        if (level === 3) {
            const line = String(msg).slice(0, 300);
            consoleErrors.push(line);
            console.log('CONSOLE_ERROR ' + line);
        }
    });

    await win.loadFile(path.join(ROOT, 'src', 'app', 'index.html'), { hash: 'generate' });
    if (!await waitFor(win, `!!window.Dashboard && !!window.showView`, 120)) console.log('DASHBOARD_INIT_WAIT_FAILED');
    await js(win, `(function(){
      var s=document.createElement('style'); s.id='vp-qa-static';
      s.textContent='*,*::before,*::after{animation:none!important;transition:none!important;scroll-behavior:auto!important}';
      document.head.appendChild(s);
      window.confirm=function(){return true};
      return true;
    })()`);
    if (!AFTER && BROKEN) {
        await injectBrokenCss(win);
        console.log('BROKEN_STATE_INJECTED cssOnly=true');
    }

    // ===== Target 1: Create Video > Topic & Script > Video title input =====
    console.log('=== TARGET 1: CREATE VIDEO TITLE ===');
    await loadView(win, 'generate', 'autopilot', `document.getElementById('view-generate').style.display === 'block' && !!document.getElementById('video-title-input')`);
    await js(win, `(function(){
      if(window.Dashboard && window.Dashboard.setScriptMode) window.Dashboard.setScriptMode('script');
      var fir=document.getElementById('first-run-card'); if(fir) fir.style.display='none';
      return true;
    })()`);
    await sleep(350);

    for (const [label, width, height] of VIEWPORTS) {
        await resize(win, width, height, 'title/' + label);
        // Re-assert view + script mode after resize in case of async re-render.
        await js(win, `(function(){
          window.showView('generate');
          var g=document.getElementById('view-generate'), a=document.getElementById('view-autopilot');
          if(g) g.style.display='block'; if(a) a.style.display='none';
          if(window.Dashboard && window.Dashboard.setScriptMode) window.Dashboard.setScriptMode('script');
          var fir=document.getElementById('first-run-card'); if(fir) fir.style.display='none';
          window.scrollTo(0,0); return true;
        })()`);
        await sleep(250);
        // Bring the title input into view WITHOUT focusing it so the "normal"
        // capture shows the same framing as the focus capture.
        await js(win, `(function(){
          var fir=document.getElementById('first-run-card'); if(fir) fir.style.display='none';
          var el=document.getElementById('video-title-input');
          if(el) el.scrollIntoView({block:'center'});
          return true;
        })()`);
        await sleep(200);

        const normal = await probeTitle(win, false);
        const normalShot = await shot(win, `create-video-title_${label}_normal`, width, height, { viewportOnly: true });
        await focusWindow(win);
        const focused = await probeTitle(win, true);
        const focusShot = await shot(win, `create-video-title_${label}_focus`, width, height, { viewportOnly: true });
        await js(win, `(function(){var el=document.getElementById('video-title-input'); if(el) el.blur(); return true;})()`);

        const labels = await visibleLabels(win, '#view-generate');
        evidence.targets.createVideoTitle[label] = {
            selector: '#video-title-input',
            normal, focusedProbe: focused,
            focusRing: focusRing(normal, focused),
            visibleActionLabels: labels,
            shots: { normal: normalShot, focus: focusShot }
        };
        console.log('TITLE ' + label + ' rect=' + JSON.stringify(normal.rect) +
            ' bg=' + normal.background + ' color=' + normal.color +
            ' placeholder=' + normal.placeholderColor + ' font=' + normal.fontSize +
            ' focusRing=' + JSON.stringify(focusRing(normal, focused)));

        if (AFTER) {
            const t = 'title/' + label + '/';
            check(t + 'id-present', normal.selector === '#video-title-input', normal.selector);
            check(t + 'maxlength-100', normal.maxLength === 100, 'maxLength=' + normal.maxLength);
            check(t + 'label-for', !!normal.labelText, 'label=' + normal.labelText);
            check(t + 'hidden-direction-input', normal.hiddenDirection === true, 'hidden=' + normal.hiddenDirection);
            check(t + 'five-visual-sources', normal.visualSourceButtons === 5, 'count=' + normal.visualSourceButtons);
            check(t + 'background-not-white', !isWhite(normal.background), 'bg=' + normal.background);
            check(t + 'color-light', isLight(normal.color, 0.5), 'color=' + normal.color + ' L=' + luminance(normal.color));
            check(t + 'font-size>=14', pxNum(normal.fontSize) >= 14, 'font=' + normal.fontSize);
            check(t + 'min-height>=44', pxNum(normal.minHeight) >= 44 || normal.rect.height >= 44,
                'minHeight=' + normal.minHeight + ' rectH=' + normal.rect.height);
            check(t + 'border-radius>=8', pxNum(normal.borderRadius) >= 8, 'radius=' + normal.borderRadius);
            check(t + 'placeholder-light', isLight(normal.placeholderColor, 0.3),
                'ph=' + normal.placeholderColor + ' L=' + luminance(normal.placeholderColor));
            const fvRule = (normal.focusVisibleRule || []).some((sel) => sel.indexOf('video-title-input') !== -1);
            check(t + 'focus-visible-outline', fvRule || explicitOutline(focused && focused.outline),
                'fvRule=' + fvRule + ' outline=' + (focused && focused.outline));
            check(t + 'no-console-errors', consoleErrors.length === 0, 'errors=' + consoleErrors.length);
        }
    }

    // ===== Target 2: Connect Accounts (view 'antigravity') =====
    console.log('=== TARGET 2: CONNECT ACCOUNTS ===');
    for (const [label, width, height] of VIEWPORTS) {
        await resize(win, width, height, 'accounts/' + label);
        await loadView(win, 'antigravity', 'settings', `document.getElementById('view-antigravity').style.display === 'block' && !!document.getElementById('antigravity-panel-container')`);
        await runLoad(win, `[window.AntigravityUI.refresh()]`);
        if (!await waitFor(win, `document.getElementById('antigravity-panel-container').textContent.indexOf('studio@gmail.com') !== -1`, 60)) {
            console.log('ACCOUNTS_STATE_WAIT_FAILED ' + label);
        }
        if (!AFTER && BROKEN) await applyBrokenAccountsDom(win);
        await sleep(250);

        const container = await probeBox(win, '#antigravity-panel-container');
        const wrap = await probeBox(win, '.sa-wrap', '#antigravity-panel-container');
        const grid = await probeBox(win, '.sa-grid', '#antigravity-panel-container');
        const cards = await js(win, `(function(){
          var root=document.getElementById('antigravity-panel-container');
          if(!root) return [];
          return Array.prototype.slice.call(root.querySelectorAll('.sa-card')).map(function(c,i){
            var t=c.querySelector('.sa-card-title'), r=c.getBoundingClientRect();
            return {i:i, title:t?(t.innerText||'').trim().replace(/\\s+/g,' '):null,
              rect:{x:Math.round(r.x),y:Math.round(r.y),width:Math.round(r.width),height:Math.round(r.height)},
              scrollHeight:c.scrollHeight, clientHeight:c.clientHeight};
          });
        })()`);
        const labels = await visibleLabels(win, '#antigravity-panel-container');
        const s = await shot(win, `connect-accounts_${label}`, width, height);

        const contract = await probeAccountsContract(win);

        evidence.targets.connectAccounts[label] = {
            containerSelector: '#antigravity-panel-container',
            container, wrap, grid,
            containerMetrics: boxMetrics(container),
            wrapMetrics: boxMetrics(wrap),
            gridMetrics: boxMetrics(grid),
            cards,
            visibleActionLabels: labels,
            contract,
            shot: s
        };
        console.log('ACCOUNTS ' + label + ' container=' + JSON.stringify(boxMetrics(container)) +
            ' grid=' + JSON.stringify(boxMetrics(grid)) + ' cards=' + cards.length);

        if (AFTER) {
            const a = 'accounts/' + label + '/';
            const cm = boxMetrics(container);
            const afterH = cm ? cm.scrollHeight : Infinity;
            const beforeH = beforeData && beforeData.targets && beforeData.targets.connectAccounts[label]
                ? beforeData.targets.connectAccounts[label].containerMetrics.scrollHeight : null;
            const target = HEIGHT_TARGETS[label];

            check(a + 'ca-account-grid', contract.gridFound, 'found=' + contract.gridFound);
            check(a + 'four-account-cards', contract.accountCardCount === 4, 'count=' + contract.accountCardCount);
            check(a + 'ca-advanced-closed-by-default', contract.detailsFound && !contract.detailsOpen,
                'found=' + contract.detailsFound + ' open=' + contract.detailsOpen);
            check(a + 'ca-disclosure-summary', contract.summaryFound,
                'text=' + contract.summaryText);
            check(a + 'height<=target', afterH <= target, 'after=' + afterH + ' target=' + target + ' before=' + beforeH);
            check(a + 'height-materially-lower', beforeH !== null && afterH <= beforeH * 0.8,
                'after=' + afterH + ' before=' + beforeH + ' ratio=' + (beforeH ? (afterH / beforeH).toFixed(3) : 'n/a'));
            check(a + 'no-horizontal-overflow', cm && cm.horizontalOverflow <= 0 && contract.docOverflow <= 0,
                'container=' + (cm && cm.horizontalOverflow) + ' doc=' + contract.docOverflow);
            check(a + 'text>=14', contract.minTextFont !== null && contract.minTextFont >= 14,
                'minFont=' + contract.minTextFont);
            check(a + 'original-ids-preserved', contract.missingIds.length === 0,
                'missing=' + JSON.stringify(contract.missingIds));
            check(a + 'original-handlers-preserved', contract.missingHandlers.length === 0,
                'missing=' + JSON.stringify(contract.missingHandlers));
            check(a + 'no-console-errors', consoleErrors.length === 0, 'errors=' + consoleErrors.length);

            // Open the disclosure and verify all original advanced content is restored.
            await js(win, `(function(){var d=document.querySelector('#view-antigravity .ca-advanced'); if(d) d.open=true; return true;})()`);
            await sleep(200);
            await waitPaint(win);
            const restored = await probeAccountsRestored(win);
            const openShot = await shot(win, `connect-accounts_${label}_details-open`, width, height);
            evidence.targets.connectAccounts[label].restored = restored;
            evidence.targets.connectAccounts[label].detailsOpenShot = openShot;

            check(a + 'details-opens', restored.detailsOpen === true, 'open=' + restored.detailsOpen);
            check(a + 'restored-model-selects', restored.modelSelects === 3 && restored.modelSelectsVisible === 3,
                'count=' + restored.modelSelects + ' visible=' + restored.modelSelectsVisible);
            check(a + 'restored-toggle', restored.toggleVisible === true, 'visible=' + restored.toggleVisible);
            check(a + 'restored-status-region', restored.statusFound && restored.statusVisible && !!restored.statusLive,
                'found=' + restored.statusFound + ' visible=' + restored.statusVisible + ' live=' + restored.statusLive);
            check(a + 'restored-provider-cards', restored.providerCards >= 2 && restored.providerCardsVisible >= 2,
                'count=' + restored.providerCards + ' visible=' + restored.providerCardsVisible);
            check(a + 'restored-provider-actions', restored.hasTikTok && restored.hasGvids && restored.actionLabels.length === 2,
                'labels=' + JSON.stringify(restored.actionLabels));

            await js(win, `(function(){var d=document.querySelector('#view-antigravity .ca-advanced'); if(d) d.open=false; return true;})()`);
            await sleep(120);
        }
    }

    // ===== Target 3: Settings > Video Quality =====
    console.log('=== TARGET 3: SETTINGS VIDEO QUALITY ===');
    for (const [label, width, height] of VIEWPORTS) {
        await resize(win, width, height, 'settings/' + label);
        await loadView(win, 'settings', 'antigravity', `document.getElementById('view-settings').style.display === 'block' && !!document.getElementById('video-settings-resolution')`);
        await runLoad(win, `[window.VideoSettingsUI.load()]`);
        if (!await waitFor(win, `document.getElementById('video-settings-resolution').value === '1080p'`, 60)) {
            console.log('SETTINGS_STATE_WAIT_FAILED ' + label);
        }
        await sleep(250);

        const page = await probeBox(win, '#view-settings');
        const wrap = await probeBox(win, '.sa-wrap', '#view-settings');
        const grid = await probeBox(win, '.sa-settings-grid', '#view-settings');
        const qualityCard = await probeBox(win, '#view-settings .sa-card:first-of-type');
        const sel = await probeBox(win, '#video-settings-resolution');
        const fps = await probeBox(win, '#video-settings-fps');
        const kbps = await probeBox(win, '#video-settings-kbps');
        const cardHead = await js(win, `(function(){
          var c=document.querySelector('#view-settings .sa-card:first-of-type');
          if(!c) return null;
          var t=c.querySelector('.sa-card-title'), d=c.querySelector('.sa-card-desc');
          return {title:t?(t.innerText||'').trim():null, desc:d?(d.innerText||'').trim():null};
        })()`);
        const labels = await visibleLabels(win, '#view-settings');
        const s = await shot(win, `settings-video-quality_${label}`, width, height);

        const contract = await probeSettingsContract(win);

        evidence.targets.settingsVideoQuality[label] = {
            selector: '#video-settings-resolution',
            cardHead,
            page, wrap, grid, qualityCard, resolutionSelect: sel, fpsSelect: fps, kbpsInput: kbps,
            settingsPageMetrics: boxMetrics(page),
            wrapMetrics: boxMetrics(wrap),
            gridMetrics: boxMetrics(grid),
            qualityCardMetrics: boxMetrics(qualityCard),
            visibleActionLabels: labels,
            contract,
            shot: s
        };
        console.log('SETTINGS ' + label + ' page=' + JSON.stringify(boxMetrics(page)) +
            ' qualityCardH=' + (qualityCard && qualityCard.rect ? qualityCard.rect.height : 'n/a') +
            ' wrap=' + JSON.stringify(boxMetrics(wrap)));

        if (AFTER) {
            const s = 'settings/' + label + '/';
            const qcm = boxMetrics(qualityCard);
            const afterH = qualityCard && qualityCard.rect ? qualityCard.rect.height : Infinity;
            const beforeH = beforeData && beforeData.targets && beforeData.targets.settingsVideoQuality[label]
                ? beforeData.targets.settingsVideoQuality[label].qualityCard.rect.height : null;
            const target = CARD_HEIGHT_TARGETS[label];
            const rows = distinctRows([contract.resolutionField, contract.fpsField, contract.kbpsField]);
            const rowTarget = ROW_TARGETS[label];

            check(s + 'ids-present', contract.idsPresent === true, 'present=' + contract.idsPresent);
            check(s + 'labels-present', contract.labelsPresent.every(Boolean),
                'labels=' + JSON.stringify(contract.labelsPresent));
            check(s + 'aria-live-status', !!contract.statusLive, 'aria-live=' + contract.statusLive);
            check(s + 'save-onclick', /VideoSettingsUI\.save\s*\(/.test(contract.saveOnclick || ''),
                'onclick=' + contract.saveOnclick);
            check(s + 'card-height<=target', afterH <= target,
                'after=' + afterH + ' target=' + target + ' before=' + beforeH);
            check(s + 'card-height-materially-lower', beforeH !== null && afterH <= beforeH * 0.8,
                'after=' + afterH + ' before=' + beforeH + ' ratio=' + (beforeH ? (afterH / beforeH).toFixed(3) : 'n/a'));
            if (label === 'desktop') {
                check(s + 'side-by-side', rows === 1, 'distinctRows=' + rows + ' expected=1');
            } else if (label === 'tablet') {
                check(s + 'at-least-two-up', rows <= 2, 'distinctRows=' + rows + ' expected<=2');
            } else {
                // Decision: mobile 2-up is accepted. Resolution and FPS must be
                // on the same row, side by side, with >=44px touch targets.
                const res = contract.resolution, fps = contract.fps;
                const sideBySide = !!(res && fps) &&
                    Math.abs(res.y - fps.y) <= 8 && Math.abs(res.x - fps.x) > 8 &&
                    res.height >= 44 && fps.height >= 44;
                check(s + 'res-fps-side-by-side', sideBySide,
                    'res=' + JSON.stringify(res) + ' fps=' + JSON.stringify(fps));
            }
            check(s + 'no-horizontal-overflow', qcm && qcm.horizontalOverflow <= 0 && contract.docOverflow <= 0,
                'card=' + (qcm && qcm.horizontalOverflow) + ' doc=' + contract.docOverflow);
            check(s + 'text>=14', contract.minTextFont !== null && contract.minTextFont >= 14,
                'minFont=' + contract.minTextFont);
            check(s + 'no-console-errors', consoleErrors.length === 0, 'errors=' + consoleErrors.length);

            // Optional settings focus-state capture (desktop only).
            if (label === 'desktop') {
                await js(win, `(function(){
                  var el=document.getElementById('video-settings-kbps');
                  if(el){el.scrollIntoView({block:'center'});el.focus();}
                  return true;
                })()`);
                await sleep(150);
                const focusShot = await shot(win, `settings-video-quality_${label}_focus`, width, height, { viewportOnly: true });
                evidence.targets.settingsVideoQuality[label].focusShot = focusShot;
                await js(win, `(function(){var el=document.getElementById('video-settings-kbps'); if(el) el.blur(); return true;})()`);
            }
        }
    }

    evidence.consoleErrors = consoleErrors.slice();

    // In reconstruction mode the rendered (injected) DOM cannot reproduce the
    // exact original pixel geometry. Preserve the genuine pre-fix metrics from
    // the previous baseline-evidence.json so the before/after comparison keeps
    // using true numbers while the PNGs remain clearly labelled reconstructions.
    if (!AFTER && BROKEN) {
        try {
            const prev = JSON.parse(fs.readFileSync(path.join(OUT, EVIDENCE_FILE), 'utf8'));
            if (prev && prev.targets && prev.targets.connectAccounts && prev.targets.settingsVideoQuality) {
                evidence.targets = prev.targets;
                evidence.trueTargetsNote = 'targets are the genuine pre-fix metrics preserved across reconstruction; PNGs are harness-injected pre-fix reproductions';
            }
        } catch (e) {
            console.log('TRUE_TARGETS_PRESERVE_FAILED ' + String(e).slice(0, 120));
        }
    }

    if (AFTER && beforeData) {
        const comparison = { createVideoTitle: {}, connectAccounts: {}, settingsVideoQuality: {} };
        for (const label of ['desktop', 'tablet', 'mobile']) {
            const bT = beforeData.targets.createVideoTitle[label];
            const aT = evidence.targets.createVideoTitle[label];
            comparison.createVideoTitle[label] = {
                before: bT ? { background: bT.normal.background, color: bT.normal.color,
                    placeholderColor: bT.normal.placeholderColor, fontSize: bT.normal.fontSize,
                    borderBottom: bT.normal.borderRadius, height: bT.normal.rect.height, maxLength: bT.normal.maxLength } : null,
                after: aT ? { background: aT.normal.background, color: aT.normal.color,
                    placeholderColor: aT.normal.placeholderColor, fontSize: aT.normal.fontSize,
                    borderRadius: aT.normal.borderRadius, minHeight: aT.normal.minHeight,
                    height: aT.normal.rect.height, maxLength: aT.normal.maxLength } : null
            };
            const bA = beforeData.targets.connectAccounts[label];
            const aA = evidence.targets.connectAccounts[label];
            const aAH = aA && aA.containerMetrics ? aA.containerMetrics.scrollHeight : null;
            const bAH = bA ? bA.containerMetrics.scrollHeight : null;
            comparison.connectAccounts[label] = {
                beforeContainerHeight: bAH, afterContainerHeight: aAH,
                reductionPx: bAH !== null && aAH !== null ? bAH - aAH : null,
                reductionPct: bAH && aAH !== null ? +((1 - aAH / bAH) * 100).toFixed(1) : null,
                target: HEIGHT_TARGETS[label], targetMet: aAH !== null && aAH <= HEIGHT_TARGETS[label]
            };
            const bS = beforeData.targets.settingsVideoQuality[label];
            const aS = evidence.targets.settingsVideoQuality[label];
            const aSH = aS && aS.qualityCardMetrics ? aS.qualityCardMetrics.scrollHeight : null;
            const bSH = bS ? bS.qualityCardMetrics.scrollHeight : null;
            comparison.settingsVideoQuality[label] = {
                beforeCardHeight: bSH, afterCardHeight: aSH,
                reductionPx: bSH !== null && aSH !== null ? bSH - aSH : null,
                reductionPct: bSH && aSH !== null ? +((1 - aSH / bSH) * 100).toFixed(1) : null,
                target: CARD_HEIGHT_TARGETS[label], targetMet: aSH !== null && aSH <= CARD_HEIGHT_TARGETS[label]
            };
        }
        evidence.comparison = comparison;
    }

    const passCount = results.filter((r) => r.ok).length;
    const failCount = results.length - passCount;
    if (AFTER) {
        evidence.checks = {
            total: results.length, pass: passCount, fail: failCount,
            failures: results.filter((r) => !r.ok),
            all: results
        };
        evidence.summary = { phase: PHASE, pass: passCount, fail: failCount, exitCode: failCount ? 1 : 0 };
    }

    const outFile = path.join(OUT, EVIDENCE_FILE);
    fs.writeFileSync(outFile, JSON.stringify(evidence, null, 2));
    console.log('EVIDENCE ' + outFile);
    if (AFTER) {
        console.log('CHECKS total=' + results.length + ' PASS=' + passCount + ' FAIL=' + failCount);
        results.filter((r) => !r.ok).forEach((r) => console.log('FAILED: ' + r.name + ' :: ' + r.detail));
        console.log('ROUND23_UI_POLISH_AFTER_DONE pass=' + passCount + ' fail=' + failCount + ' out=' + OUT);
        app.exit(failCount ? 1 : 0);
    } else {
        console.log('ROUND23_UI_POLISH_BEFORE_DONE consoleErrors=' + consoleErrors.length + ' out=' + OUT);
        app.exit(0);
    }
}).catch((e) => {
    console.error(e && e.stack ? e.stack : String(e));
    app.exit(1);
});
