'use strict';
/**
 * Real-Electron BASELINE screenshot harness for the Autopilot Control Room
 * channel detail + "Open a workspace" flow.
 *
 * Captures (unmodified product code, no injected final state):
 *   1) Saved channels context and channel detail at desktop/tablet/mobile.
 *      Explicitly probes whether "Visual sources" and "Template library" render.
 *   2) Open workspace -> Research and -> Video ideas, with a full listing of
 *      every .ap2-panel and its computed display (proves the all-panels bug).
 *   3) The legacy tab strip containing "1. Add Variety".
 *
 * Launch (ELECTRON_RUN_AS_NODE must be unset):
 *   env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron scripts/qa-autopilot-workspaces-visual.js
 * Optional: VP_UI_PHASE=after  -> screenshots/after/autopilot-workspaces/
 *
 * Only unrelated startup IPC is stubbed. A single saved channel is seeded with
 * the real autopilot engine so the "View channel" button exists. If a section
 * is blank, that blank state is captured and logged as-is.
 */
const { app, BrowserWindow, ipcMain } = require('electron');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-autopilot-workspaces-'));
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
        source: 'https://www.youtube.com/@QaWorkspaceChannel',
        transcriptLimit: 2, videosToStudy: 10, testMode: true
    });
} catch (e) { console.log('FIXTURE_NOTE ' + String(e).slice(0, 160)); }

const PHASE = process.env.VP_UI_PHASE === 'after' ? 'after' : 'before';
// Harness-only reproduction of the pre-fix state. Used ONLY to rebuild a lost
// baseline after the product was fixed; it never edits product files. The
// evidence JSON records this flag so a reconstructed run is never mistaken
// for an untouched pre-fix capture. The genuine before PNGs are the baseline:
// an explicit opt-in is required before ANY before-phase capture may write to
// screenshots/before/. After-phase captures are unaffected.
const BASELINE_OPT_IN = process.env.VP_BASELINE_WORKSPACES_BROKEN === '1';
const BROKEN = process.env.VP_BASELINE_AP_BROKEN === '1' || BASELINE_OPT_IN;
if (PHASE === 'before' && !BASELINE_OPT_IN) {
    console.error('REFUSING_BEFORE_PHASE_WITHOUT_OPT_IN: set VP_BASELINE_WORKSPACES_BROKEN=1 before any before-phase capture.');
    process.exit(2);
}

// Authentic pre-fix renders cached by the image viewer at 11:58-12:00, BEFORE
// the 12:30 overwrite. Viewer-downscaled, so these are NOT byte-for-byte
// originals. They supplement (never replace) the reconstructed full PNG set.
const SUPPLEMENTARY_GENUINE = [
    {
        path: 'C:/Users/shabb/.workbuddy-ai/blobs/63/631e869f16a0135e0fa7cda244a2626f02d8565ac82503090b77694d0ad7b6fe.png',
        bytes: 195915, mapsTo: 'channel-detail_1440.png', capturedAt: '11:58',
        kind: 'genuine-viewer-cached-downscaled',
        note: 'Authentic pre-fix detail: Visual sources + 5 source buttons, Template library 12 cards, duplicate .ah-tabs strip, no sticky context chip.'
    },
    {
        path: 'C:/Users/shabb/.workbuddy-ai/blobs/48/48fe7e1b306cf8a4405944fc60ea0f5592374079c8df0e3ac5103e334a927945.png',
        bytes: 90062, mapsTo: 'workspace-research_1440.png', capturedAt: '11:58',
        kind: 'genuine-viewer-cached-downscaled',
        note: 'Authentic pre-fix workspace: tab strip begins 1. Add Variety, 12 legacy panels stacked.'
    },
    {
        path: 'C:/Users/shabb/.workbuddy-ai/blobs/81/81b3d71c9cfc08d38bd26d0add2b51ae37526b06066c4465e55d3028ec27aa32.png',
        bytes: 186951, mapsTo: 'legacy-tabs_1440.png', capturedAt: '11:59',
        kind: 'genuine-viewer-cached-downscaled',
        note: 'Authentic pre-fix legacy tab strip: 1. Add Variety first, 2. Research active, back button below strip.'
    },
    {
        path: 'C:/Users/shabb/.workbuddy-ai/blobs/cd/cdf0d42056ab6b32bca653e7669feef6eadd2c44a3fe6dbe7abedbb86c604ac7.png',
        bytes: 52470, mapsTo: 'workspace-research_1440.png', capturedAt: '12:00',
        kind: 'genuine-viewer-cached-downscaled',
        note: 'Authentic pre-fix full stacked-panels view with 1. Add Variety tab and 12 panels.'
    }
];
const OUT = path.join(ROOT, 'screenshots', PHASE, 'autopilot-workspaces');
fs.mkdirSync(OUT, { recursive: true });

const stubs = {
    'get-license': async () => null,
    'get-auth': async () => null,
    'save-auth': async () => true,
    'clear-auth': async () => true,
    'save-license': async () => true,
    'clear-license': async () => true,
    'get-device-id': async () => 'qa-workspaces-device',
    'local-license-activate': async () => ({}),
    'local-license-check': async () => ({}),
    'local-offline-session': async () => mk.offlineSession('qa-workspaces-device'),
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
    // ROUND 31: startup reads these through the shared wizard bootstrap.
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

const ANIMATION_OFF = `(function(){
  var s=document.createElement('style'); s.id='vp-qa-static';
  s.textContent='*,*::before,*::after{animation:none!important;transition:none!important;opacity:1!important;visibility:visible!important;scroll-behavior:auto!important}';
  document.head.appendChild(s); window.confirm=function(){return true}; return true;
})()`;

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

let lastShotHash = '';
// Grow the window so capturePage() includes below-the-fold content. With
// viewportOnly=true, capture just the visible viewport (used for the tab strip).
async function shot(win, name, viewportWidth, viewportHeight, opts) {
    opts = opts || {};
    await waitPaint(win);
    let captureHeight = viewportHeight;
    let grew = false;
    if (!opts.viewportOnly) {
        const scrollHeight = Number(await js(win, 'document.documentElement.scrollHeight')) || viewportHeight;
        captureHeight = Math.min(4200, Math.max(viewportHeight, scrollHeight));
        grew = captureHeight > viewportHeight;
        if (grew) {
            win.setContentSize(viewportWidth, captureHeight);
            if (!await waitFor(win, `Math.abs(window.innerHeight - ${captureHeight}) <= 1`, 30)) console.log('CAPTURE_RESIZE_FAILED ' + name);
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
    if (hash === lastShotHash) console.log('STALE_FRAME ' + name);
    lastShotHash = hash;
    fs.writeFileSync(file, png);
    console.log('SHOT ' + file + ' bytes=' + png.length + ' ' + viewportWidth + 'x' + captureHeight);
    return file;
    if (grew) {
        win.setContentSize(viewportWidth, viewportHeight);
        await waitFor(win, `Math.abs(window.innerHeight - ${viewportHeight}) <= 1`, 30);
    }
}

async function resize(win, width, height) {
    win.setContentSize(width, height);
    await waitFor(win, `Math.abs(window.innerWidth - ${width}) <= 1`, 30);
    await waitPaint(win);
}

// Pin the Autopilot view: startup can re-select Create Video from an early hash.
async function openAutopilot(win) {
    if (!await waitFor(win, `!!window.AutopilotUI2 && !!window.AP2 && !!window.AP2.home && !!window.showView`, 120)) {
        console.log('AUTOPILOT_INIT_WAIT_FAILED');
    }
    // Poll the same renderer-side predicate instead of a fixed sleep loop:
    // re-issuing showView()/home-tab on each attempt also defeats an early
    // hash that would otherwise re-select Create Video.
    await waitFor(win, `(function(){
      window.showView('autopilot');
      var t=document.querySelector('[data-ap2-tab="home"]'); if(t)t.click();
      window.scrollTo(0,0);
      var v=document.getElementById('view-autopilot'), b=document.getElementById('ap2-body-home');
      return !!v && getComputedStyle(v).display!=='none' && !!b && b.children.length>0 && !b.querySelector('.ap2-loading');
    })()`, 120);
}

// Clear any legacy workspace state and select an Analyze-channel home tab.
async function goHomeTab(win, key) {
    await js(win, `(function(){
      var r=document.getElementById('ap2-root'); if(r) r.classList.remove('show-legacy');
      var back=document.getElementById('ap2-back-home'); if(back) back.click();
      var t=document.querySelector('[data-ap2-action="home-tab"][data-key="${key}"]'); if(t)t.click();
      window.scrollTo(0,0); return true;
    })()`);
    await sleep(300);
}

// Saved channels -> View channel -> channel detail.
async function goDetail(win) {
    await goHomeTab(win, 'saved');
    await js(win, `(function(){
      var t=document.querySelector('button[data-ap2-action="home-view"]'); if(t)t.click();
      window.scrollTo(0,0); return true;
    })()`);
    // Wait for the gallery cards to render rather than guessing a sleep.
    await waitFor(win, `!!document.querySelector('.ah-detail .ah-gallery')`, 40);
    return js(win, `!!document.querySelector('.ah-detail')`);
}

// Channel detail -> Open a workspace -> chosen legacy workspace.
async function openWorkspace(win, key) {
    await js(win, `(function(){
      var sel='button[data-ap2-action="home-open-legacy"][data-key="${key}"]';
      var t=document.querySelector('.ah-detail '+sel) || document.querySelector(sel);
      if(t) t.click();
      window.scrollTo(0,0); return true;
    })()`);
    await sleep(450);
    return js(win, `(function(){
      var r=document.getElementById('ap2-root');
      return !!r && r.classList.contains('show-legacy');
    })()`);
}

async function probeDetail(win, label) {
    const r = await js(win, `(function(){
      function byHeading(text){
        var hs=document.querySelectorAll('.ah-detail .ah-section-title');
        for(var i=0;i<hs.length;i++){ if((hs[i].textContent||'').trim().toLowerCase().indexOf(text.toLowerCase())>=0) return hs[i]; }
        return null;
      }
      function visible(el){
        if(!el) return false;
        var cs=getComputedStyle(el), rect=el.getBoundingClientRect();
        return cs.display!=='none' && cs.visibility!=='hidden' && rect.width>0 && rect.height>0;
      }
      var vh=byHeading('Visual sources'), th=byHeading('Template library');
      var vs=vh?vh.closest('section'):null, ts=th?th.closest('section'):null;
      var vbtn=document.querySelector('.ah-detail button[data-ap2-action="home-visual"]');
      return {
        detail: !!document.querySelector('.ah-detail'),
        visualSourcesHeading: !!vh,
        visualSourcesVisible: visible(vs),
        visualSourceButtons: document.querySelectorAll('.ah-detail button[data-ap2-action="home-visual"]').length,
        visualSourceFirstVisible: visible(vbtn),
        templateLibraryHeading: !!th,
        templateLibraryVisible: visible(ts),
        templateCards: document.querySelectorAll('.ah-template-card').length,
        templateGridVisible: visible(document.querySelector('#ap2-home-template-grid'))
      };
    })()`);
    console.log('DETAIL_PROBE ' + label + ' ' + JSON.stringify(r));
    console.log('VISIBILITY ' + label +
        ' VisualSources=' + (r.visualSourcesVisible ? 'VISIBLE' : 'HIDDEN') +
        ' TemplateLibrary=' + (r.templateLibraryVisible ? 'VISIBLE' : 'HIDDEN'));
    return r;
}

async function probePanels(win, label) {
    const r = await js(win, `(function(){
      var root=document.getElementById('ap2-root'), panels=[], tabs=[];
      document.querySelectorAll('#ap2-root .ap2-panel').forEach(function(p){
        var cs=getComputedStyle(p), rect=p.getBoundingClientRect();
        panels.push({
          key:p.getAttribute('data-ap2-panel')||p.id||null,
          display:cs.display,
          hidden:p.hidden===true,
          hiddenClass:p.classList.contains('hidden'),
          active:p.classList.contains('active')||p.classList.contains('is-active'),
          textLen:(p.innerText||'').trim().length,
          rectH:Math.round(rect.height),
          visible:cs.display!=='none' && rect.height>0
        });
      });
      document.querySelectorAll('#ap2-root .ap2-tab-bar [data-ap2-tab]').forEach(function(b){
        var cs=getComputedStyle(b), rect=b.getBoundingClientRect();
        tabs.push({key:b.getAttribute('data-ap2-tab'), text:(b.innerText||'').trim(),
          display:cs.display, visible:cs.display!=='none' && rect.width>0});
      });
      var tb=document.querySelector('#ap2-root .ap2-tab-bar');
      var addVarietyPresent = tabs.some(function(t){return /add variety/i.test(t.text);}) ||
        panels.some(function(p){return p.key === 'variety';});
      return {
        showLegacy: !!root && root.classList.contains('show-legacy'),
        tabBarDisplay: tb?getComputedStyle(tb).display:null,
        visiblePanels: panels.filter(function(p){return p.visible;}).length,
        addVarietyPresent: addVarietyPresent,
        panels:panels, tabs:tabs
      };
    })()`);
    const visiblePanels = r.panels.filter(p => p.visible).map(p => p.key + ':' + p.display);
    console.log('PANELS ' + label + ' showLegacy=' + r.showLegacy +
        ' tabBar=' + r.tabBarDisplay + ' visible=' + visiblePanels.length +
        ' [' + visiblePanels.join(', ') + ']');
    console.log('PANEL_DETAIL ' + label + ' ' + JSON.stringify(r.panels));
    const addVariety = r.tabs.filter(t => /add variety/i.test(t.text));
    console.log('LEGACY_TABS ' + label + ' count=' + r.tabs.length +
        ' addVariety=' + JSON.stringify(addVariety));
    if (visiblePanels.length > 1) console.log('ALL_PANELS_BUG ' + label + ' visible_panels=' + visiblePanels.length);
    return r;
}

// Rebuild the reported pre-fix DOM/CSS in the HARNESS ONLY. The product is
// already fixed, so this is a labelled reconstruction, not a native capture.
async function injectBrokenDetail(win) {
    if (!BROKEN) return;
    const r = await js(win, `(function(){
      var d=document.querySelector('.ah-detail'); if(!d) return false;
      var grid=d.querySelector('.ah-workspace-grid');
      if(grid && !grid.querySelector('[data-key="variety"]')){
        var b=document.createElement('button');
        b.type='button'; b.className='ah-btn ah-btn-workspace';
        b.setAttribute('data-ap2-action','home-open-legacy'); b.setAttribute('data-key','variety');
        b.innerHTML='<i data-lucide="sliders-horizontal" aria-hidden="true"></i><span>Channel settings</span>';
        grid.appendChild(b);
      }
      if(!d.querySelector('[data-ap2-action="home-visual"]')){
        var sources=[['web','Web images'],['stock_images','Stock images'],['videos','Stock videos'],['ai_images','AI images'],['ai_videos','AI videos']];
        var sec=document.createElement('section');
        sec.className='ah-card ah-baseline-visual-sources';
        sec.innerHTML='<div class="ah-subhead"><h3 class="ah-section-title">Visual sources</h3><span class="ah-hint">Opens Create Video with this source selected.</span></div><div class="ah-source-grid">'+
          sources.map(function(s){return '<button type="button" class="ah-btn ah-btn-source" data-ap2-action="home-visual" data-id="" data-source="'+s[0]+'" title="'+s[1]+'"><i data-lucide="sparkles" aria-hidden="true"></i><span>'+s[1]+'</span></button>';}).join('')+'</div>';
        var hs=d.querySelectorAll('.ah-section-title'), target=null;
        for(var i=0;i<hs.length;i++){ if((hs[i].textContent||'').trim()==='Video ideas'){ target=hs[i].closest('section'); break; } }
        if(target) target.parentNode.insertBefore(sec,target); else d.appendChild(sec);
      }
      return { visualSources: d.querySelectorAll('[data-ap2-action="home-visual"]').length,
               varietyTile: !!grid && !!grid.querySelector('[data-key="variety"]') };
    })()`);
    console.log('INJECTED_BROKEN_DOM detail ' + JSON.stringify(r));
}

async function injectBrokenWorkspace(win) {
    if (!BROKEN) return;
    const r = await js(win, `(function(){
      var bar=document.getElementById('ap2-tabs');
      if(bar && !bar.querySelector('[data-ap2-tab="variety"]')){
        var b=document.createElement('button');
        b.type='button'; b.className='ap2-tab'; b.id='ap2-tab-variety';
        b.setAttribute('data-ap2-tab','variety'); b.setAttribute('role','tab');
        b.setAttribute('aria-controls','ap2-panel-variety'); b.setAttribute('aria-selected','false');
        b.textContent='1. Add Variety';
        bar.insertBefore(b, bar.querySelector('[data-ap2-tab="research"]'));
        var labels={research:'2. Research',transcripts:'3. Transcripts',niche:'4. Niche choice',template:'5. Script template',ideas:'6. Video ideas',metadata:'7. Metadata',thumbnails:'8. Thumbnail Template',channels:'9. Channel creation',jobs:'10. Jobs',publishing:'11. Publishing',settings:'12. Settings'};
        Object.keys(labels).forEach(function(k){ var t=bar.querySelector('[data-ap2-tab="'+k+'"]'); if(t) t.textContent=labels[k]; });
      }
      var root=document.getElementById('ap2-root');
      if(root && !document.getElementById('ap2-panel-variety')){
        var p=document.createElement('div');
        p.className='ap2-panel'; p.id='ap2-panel-variety'; p.setAttribute('data-ap2-panel','variety'); p.setAttribute('role','tabpanel');
        p.innerHTML='<div class="ap2-card"><div class="ap2-card-head"><h3 class="ap2-card-title">Add Variety</h3></div><div class="ap2-card-body ap2-panel-body" id="ap2-body-variety"><div class="ah-empty ah-empty-small">Harness reconstruction of the pre-fix Add Variety workspace.</div></div></div>';
        root.appendChild(p);
      }
      var s=document.getElementById('vp-qa-baseline-broken');
      if(!s){ s=document.createElement('style'); s.id='vp-qa-baseline-broken';
        s.textContent='#ap2-root.show-legacy > .ap2-panel:not([data-ap2-panel="home"]){display:block!important}';
        document.head.appendChild(s);
      }
      return { varietyTab: !!bar && !!bar.querySelector('[data-ap2-tab="variety"]'),
               varietyPanel: !!document.getElementById('ap2-panel-variety'),
               tabLabels: bar ? [...bar.querySelectorAll('.ap2-tab')].map(function(t){return (t.textContent||'').trim();}) : [],
               stackingRule: s ? s.textContent : null };
    })()`);
    console.log('INJECTED_BROKEN_DOM workspace ' + JSON.stringify({
        varietyTab: r.varietyTab, varietyPanel: r.varietyPanel, tabLabels: r.tabLabels
    }));
    console.log('INJECTED_BROKEN_CSS ' + JSON.stringify(r.stackingRule));
}

async function probeSaved(win, label) {
    const r = await js(win, `(function(){
      return {
        savedTabActive: !!document.querySelector('.ah-tab.active[data-key="saved"]'),
        viewButtons: document.querySelectorAll('button[data-ap2-action="home-view"]').length,
        channelCards: document.querySelectorAll('.ah-channel-card').length
      };
    })()`);
    console.log('SAVED_PROBE ' + label + ' ' + JSON.stringify(r));
    return r;
}

// CSS polish contract: one tab strip, sticky back affordance, context chip.
async function probePolish(win, label) {
    const r = await js(win, `(function(){
      var back=document.querySelector('.ah-detail-back');
      var cs=back?getComputedStyle(back):null;
      var after=back?getComputedStyle(back,'::after'):null;
      return {
        duplicateTabs: document.querySelectorAll('.ah-detail .ah-tabs').length,
        backPosition: cs?cs.position:null,
        backSticky: !!cs && cs.position==='sticky',
        contextChip: !!after && /Channel workspace/i.test(after.content||''),
        contextChipContent: after?after.content:null
      };
    })()`);
    console.log('POLISH ' + label + ' ' + JSON.stringify(r));
    return r;
}

async function probeBackHome(win, label) {
    await js(win, `document.getElementById('ap2-back-home').click(); true`);
    await sleep(300);
    const r = await js(win, `(function(){
      var root=document.getElementById('ap2-root');
      var home=root?root.querySelector('.ap2-panel[data-ap2-panel="home"]'):null;
      return {
        showLegacy: !!root && root.classList.contains('show-legacy'),
        homeDisplay: home?getComputedStyle(home).display:null
      };
    })()`);
    console.log('BACK_HOME ' + label + ' ' + JSON.stringify(r));
    return r;
}

async function probeOverflow(win, label) {
    const r = await js(win, `(function(){
      var de=document.documentElement;
      return { scrollWidth:de.scrollWidth, clientWidth:de.clientWidth,
               overflow:de.scrollWidth > de.clientWidth + 2 };
    })()`);
    console.log('OVERFLOW ' + label + ' ' + JSON.stringify(r));
    return r;
}

const evidence = { phase: PHASE,
    reconstructed: BROKEN,
    reconstruction: BROKEN ? 'harness-injected pre-fix reproduction (not a native pre-fix capture)' : 'native',
    supplementaryGenuine: PHASE === 'before' ? SUPPLEMENTARY_GENUINE : [],
    saved: [], detail: [], panels: [], consoleErrors: [], files: [] };
const track = (file) => { evidence.files.push(file); return file; };

app.whenReady().then(async () => {
    const win = new BrowserWindow({
        width: 1440, height: 1000, show: true, skipTaskbar: true,
        webPreferences: { preload: path.join(ROOT, 'preload.js'), nodeIntegration: false, contextIsolation: true, sandbox: true }
    });
    win.webContents.on('console-message', (e, level, msg) => {
        if (level === 3) {
            const text = String(msg).slice(0, 240);
            evidence.consoleErrors.push(text);
            console.log('CONSOLE_ERROR ' + text);
        }
    });
    await win.loadFile(path.join(ROOT, 'src', 'app', 'index.html'), { hash: 'autopilot' });
    await openAutopilot(win);
    await js(win, ANIMATION_OFF);
    await sleep(200);

    const VIEWPORTS = [['desktop', 1440, 1000], ['tablet', 768, 1024], ['mobile', 375, 812]];

    // --- Saved channels + channel detail at every viewport ----------------
    for (const [label, width, height] of VIEWPORTS) {
        await resize(win, width, height);
        await goHomeTab(win, 'saved');
        const saved = await probeSaved(win, label);
        evidence.saved.push({ viewport: label, width, height, saved });
        track(await shot(win, `saved-channels_${width}`, width, height));

        const detail = await goDetail(win);
        if (!detail) console.log('DETAIL_MISSING ' + label);
        await injectBrokenDetail(win);
        const probe = await probeDetail(win, label);
        const polish = await probePolish(win, label);
        const overflow = await probeOverflow(win, label);
        evidence.detail.push({ viewport: label, width, height, probe, polish, overflow });
        track(await shot(win, `channel-detail_${width}`, width, height));
    }

    // --- Open workspace: Research and Video ideas at every viewport --------
    const workspaces = [['research', 'research'], ['ideas', 'video-ideas']];
    for (const [label, width, height] of VIEWPORTS) {
        await resize(win, width, height);
        await goDetail(win);
        for (const [key, name] of workspaces) {
            const legacy = await openWorkspace(win, key);
            if (!legacy) console.log('OPEN_LEGACY_FAILED ' + name + '/' + label);
            await injectBrokenWorkspace(win);
            const panels = await probePanels(win, name + '_' + width);
            track(await shot(win, `workspace-${name}_${width}`, width, height));
            if (key === 'research') {
                // Viewport-only frame keeps the legacy tab strip legible.
                track(await shot(win, `legacy-tabs_${width}`, width, height, { viewportOnly: true }));
            }
            const overflow = await probeOverflow(win, name + '_' + width);
            const back = await probeBackHome(win, name + '_' + width);
            evidence.panels.push({ workspace: name, viewport: label, panels, back, overflow });
            await goDetail(win);
        }
    }

    evidence.baselineEvidence = {
        visualSourcesVisible: evidence.detail.some(d => d.probe.visualSourcesVisible),
        visualSourceButtons: Math.max(0, ...evidence.detail.map(d => d.probe.visualSourceButtons)),
        visible_panels: Math.max(0, ...evidence.panels.map(p => p.panels.visiblePanels)),
        addVarietyPresent: evidence.panels.some(p => p.panels.addVarietyPresent)
    };
    console.log('BASELINE_EVIDENCE ' + JSON.stringify(evidence.baselineEvidence));

    const evidenceFile = path.join(OUT, `autopilot-workspaces-${PHASE}-evidence.json`);
    fs.writeFileSync(evidenceFile, JSON.stringify(evidence, null, 2));
    console.log('EVIDENCE ' + evidenceFile);

    if (PHASE === 'before' && BROKEN) {
        const b = evidence.baselineEvidence;
        const brokenOk = b.visualSourcesVisible === true && b.visualSourceButtons === 5 &&
            b.visible_panels === 12 && b.addVarietyPresent === true;
        console.log((brokenOk ? 'BASELINE_RECONSTRUCTED_OK ' : 'BASELINE_RECONSTRUCTED_FAIL ') +
            JSON.stringify(evidence.baselineEvidence));
        if (!brokenOk) {
            app.exit(1);
            return;
        }
    }

    if (PHASE === 'after') {
        const failures = [];
        evidence.saved.forEach(s => {
            if (s.saved.viewButtons < 1) failures.push('no-view-channel@' + s.viewport);
        });
        evidence.detail.forEach(d => {
            if (d.probe.visualSourcesVisible) failures.push('visual-sources@' + d.viewport);
            if (d.polish.duplicateTabs !== 0) failures.push('duplicate-tabs@' + d.viewport);
            if (!d.polish.backSticky) failures.push('back-not-sticky@' + d.viewport);
            if (!d.polish.contextChip) failures.push('context-chip@' + d.viewport);
            if (d.overflow.overflow) failures.push('overflow@detail/' + d.viewport);
        });
        evidence.panels.forEach(p => {
            const probe = p.panels;
            const visible = probe.panels.filter(x => x.visible).map(x => x.key);
            if (visible.length !== 1) failures.push('panels@' + p.workspace + '/' + p.viewport + '=' + visible.join('+'));
            if (probe.panels.some(x => x.hidden && x.visible)) failures.push('hidden-ancestor@' + p.workspace + '/' + p.viewport);
            if (probe.tabs.some(t => /add variety/i.test(t.text))) failures.push('add-variety-tab@' + p.workspace + '/' + p.viewport);
            if (p.back.showLegacy || p.back.homeDisplay === 'none') failures.push('back-home@' + p.workspace + '/' + p.viewport);
            if (p.overflow.overflow) failures.push('overflow@' + p.workspace + '/' + p.viewport);
        });
        if (evidence.consoleErrors.length) failures.push('console-errors=' + evidence.consoleErrors.length);
        if (failures.length) {
            console.log('VERIFY_FAIL ' + JSON.stringify(failures));
            app.exit(1);
            return;
        }
        console.log('VERIFY_PASS visual sources removed, scoped workspace, no Add Variety, polish+back+overflow clean');
    }

    console.log('QA VISUAL ' + PHASE + ' out=' + OUT + ' shots=' + evidence.files.length);
    app.exit(0);
}).catch((e) => {
    console.error(e && e.stack ? e.stack : String(e));
    app.exit(1);
});
