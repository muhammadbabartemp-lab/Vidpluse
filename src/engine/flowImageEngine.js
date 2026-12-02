/**
 * VidPulse AI Desktop - AI images with Google Flow (flow.google.com)
 *
 * Uses the user's own Google Flow account through cookies they paste once (Settings shows how).
 * Works like software that clicks Flow's real buttons (the same steps as the flowmcp project), but
 * inside the app's own hidden browser: no Chrome install, no extra download.
 *
 * Kept light for low-end PCs: one offscreen window at 4 frames per second, muted, with videos,
 * analytics and ads blocked. It opens only while images are being made and is closed straight after.
 *
 * Each run makes one Flow project, sends the prompts a few at a time, checks that every prompt got
 * its own tile, waits for the pictures, then fetches them inside the page (the signed-in session can
 * read them) and saves them next to the project. A picture that fails gets one more try.
 */

const { BrowserWindow, session } = require('electron');
const fs = require('fs');
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');
const WebSocket = require('ws');

const PARTITION = 'persist:vidpulse-flow';            // cookies live here, encrypted by Chromium (DPAPI on Windows)
const GEMINI_APP_URL = 'https://share.gemini.google/FqON9usC3nTx';
const FLOW_URL = GEMINI_APP_URL;
// Flow / Gemini refuses old browsers: present a current Chrome
const USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36';
const BLOCKED = /google-analytics\.com|googletagmanager\.com|doubleclick\.net|play\.google\.com\/log|googlesyndication\.com/;
const FRAME_RATE = 4;
const CHUNK_SIZE = 100;                               // prompts sent per batch (user specified 100 per chunk)
const IMAGE_TIMEOUT_MS = 6 * 60_000;                 // per chunk
const STATUS_CACHE_MS = 2 * 60_000;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Strict verification to ensure a buffer is an authentic binary image (JPEG, PNG, WEBP, GIF)
 * and NEVER an HTML redirect or error text.
 */
function isRealImageBuffer(buf) {
    if (!buf || !Buffer.isBuffer(buf) || buf.length < 1000) return false;
    // Strictly reject HTML / XML / text
    if (buf[0] === 0x3C || buf[0] === 0x7B) return false; // '<' or '{'
    // JPEG: FF D8 FF
    if (buf[0] === 0xFF && buf[1] === 0xD8 && buf[2] === 0xFF) return true;
    // PNG: 89 50 4E 47 0D 0A 1A 0A
    if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4E && buf[3] === 0x47) return true;
    // WEBP: RIFF ... WEBP
    if (buf[0] === 0x52 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x46) {
        if (buf.length >= 12 && buf[8] === 0x57 && buf[9] === 0x45 && buf[10] === 0x42 && buf[11] === 0x50) return true;
    }
    // GIF: GIF87a or GIF89a
    if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46) return true;
    return false;
}

class FlowError extends Error {
    constructor(code, message) {
        super(message);
        this.code = code;
    }
}

const SIGNED_OUT_MESSAGE = 'Please connect your Google account in Settings to generate AI visuals.';

// Helpers defined inside the Flow page. Kept non-enumerable to avoid detection by page scripts.
const PAGE_HELPERS = `(() => {
  if (window.__vp) return true;
  const vis = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const name = (el) => {
    const label = el.getAttribute('aria-label');
    if (label) return label.replace(/\\s+/g, ' ').trim();
    const by = el.getAttribute('aria-labelledby');
    if (by) { const t = by.split(/\\s+/).map((id) => document.getElementById(id)?.innerText || '').join(' ').trim(); if (t) return t.replace(/\\s+/g, ' '); }
    if (el.tagName === 'INPUT' && el.labels && el.labels[0]) return el.labels[0].innerText.replace(/\\s+/g, ' ').trim();
    const c = el.cloneNode(true);
    c.querySelectorAll('[aria-hidden="true"], mat-icon, i, .material-symbols-outlined, .material-icons, .google-symbols').forEach((n) => n.remove());
    return (c.innerText || c.textContent || '').replace(/\\s+/g, ' ').trim();
  };
  const SEL = { button: 'button, [role=button]', radio: '[role=radio], input[type=radio]', menuitem: '[role=menuitem]', link: 'a, [role=link]', tab: '[role=tab]' };
  const find = (role, label, exact) => {
    const want = String(label).toLowerCase();
    for (const el of document.querySelectorAll(SEL[role] || '[role=' + role + ']')) {
      if (!vis(el)) continue;
      const n = name(el).toLowerCase();
      if (exact ? n === want : n.includes(want)) return el;
    }
    return null;
  };
  const isOn = (el) => el.getAttribute('aria-checked') === 'true' || el.getAttribute('aria-pressed') === 'true' || el.checked === true;
  const enabled = (el) => !el.disabled && el.getAttribute('aria-disabled') !== 'true';

  // In-memory seen signatures — NEVER mutate DOM or set t.dataset.vpSeen!
  const seenSignatures = new Set();
  const getTileSig = (t, idx) => {
    const m = t.querySelector('flow-image-tile img, img, video, canvas');
    const mid = m && (m.getAttribute('data-media-id') || (m.getAttribute('src') || '').split('?')[0]);
    if (mid && mid.length > 10) return 'mid:' + mid;
    const txt = (t.innerText || t.textContent || '').slice(0, 40).trim().replace(/\\s+/g, '_');
    return 'sig:' + idx + '_' + txt;
  };

  const tiles = () => {
    document.querySelectorAll('.page-container').forEach((e) => (e.scrollTop = 0));
    return [...document.querySelectorAll('flow-grid-tile-container')].map((t, idx) => {
      const sig = getTileSig(t, idx);
      const img = t.querySelector('flow-image-tile img, img, video, canvas');
      const errEl = t.querySelector('flow-error-tile, [role=alert], .error-state, .error-message, flow-tile-error, [data-testid*="error"]');
      const errText = errEl ? (errEl.innerText || errEl.textContent || '').trim() : '';
      const text = (t.innerText || t.textContent || '').trim();

      let imgSrc = img ? (img.currentSrc || img.src || img.getAttribute('src') || img.getAttribute('data-src') || '') : '';
      if (!imgSrc && img && img.tagName === 'CANVAS') {
        try { imgSrc = img.toDataURL('image/png'); } catch (_) {}
      }
      const hasImg = imgSrc.length > 10 && !imgSrc.startsWith('data:image/svg') && !imgSrc.includes('placeholder') && !imgSrc.includes('error');

      // If it already rendered a valid image, it is 100% SUCCESS, never an error!
      const isUnusual = !hasImg && /unusual activity/i.test(errText || text);
      const isLimit = !hasImg && (isUnusual || /too many requests|rate limit|limit for now|reached your limit|quota|wait a moment/i.test(errText)
        || /too many requests|rate limit|limit for now|reached your limit|quota/i.test(text));

      const isPolicy = !hasImg && /policy|safety|guideline|violat|sensitive|inappropriate|prohibited|flagged/i.test(errText);
      const isError = !hasImg && (!!errEl || isLimit || isPolicy || isUnusual || /generation failed|couldn't generate|failed to draw|try another prompt/i.test(errText));
      const isGenerating = !hasImg && !isError;

      const isSeen = seenSignatures.has(sig) || (hasImg && seenSignatures.has(imgSrc));

      return {
        id: sig,
        index: idx,
        seen: isSeen,
        error: isError,
        isLimit: isLimit,
        isPolicy: isPolicy,
        isUnusual: isUnusual,
        errorText: (errText || (isUnusual ? 'Unusual activity detected' : (isLimit ? 'Rate limit / quota reached' : ''))).slice(0, 200),
        busy: isGenerating,
        src: hasImg ? imgSrc : '',
      };
    });
  };

  // Mark currently existing tiles as already seen WITHOUT modifying DOM elements
  const markSeen = () => {
    document.querySelectorAll('flow-grid-tile-container').forEach((t, idx) => {
      const sig = getTileSig(t, idx);
      if (sig) seenSignatures.add(sig);
      const m = t.querySelector('flow-image-tile img, img, video, canvas');
      const src = m ? (m.currentSrc || m.src || '') : '';
      if (src && src.length > 10) seenSignatures.add(src);
    });
    return true;
  };

  // Click the retry button directly on a failed tile
  const retryTile = (tileIndex) => {
    const all = [...document.querySelectorAll('flow-grid-tile-container')];
    const t = all[tileIndex];
    if (!t) return false;
    const btns = [...t.querySelectorAll('button')].filter(vis);
    const retryBtn = btns.find(b => {
      const aria = (b.getAttribute('aria-label') || '').toLowerCase();
      const title = (b.getAttribute('title') || '').toLowerCase();
      const html = b.innerHTML.toLowerCase();
      return /retry|regenerate|again|reload|replay|refresh/i.test(aria || title || html)
        || html.includes('replay') || html.includes('refresh') || html.includes('sync');
    }) || btns[0];
    if (retryBtn && enabled(retryBtn)) {
      retryBtn.click();
      return true;
    }
    return false;
  };
  // Popups Flow puts over the page (news, tips, offers, consent). Menus we open ourselves (they hold
  // radios or options) are left alone, and buttons that sign out, delete or buy are never pressed.
  const SAFE = /^(close|close dialog|dismiss|got it|got it!|no thanks|no, thanks|not now|maybe later|later|skip|skip tour|ok|okay|done|i understand|understood|close banner|cancel|x|×|accept|agree|i agree|accept all)$/i;
  const BAD = /sign ?out|log ?out|delete|remove|trash|upgrade|buy|subscribe|purchase|pay|switch account/i;
  const popups = () => [...document.querySelectorAll('[role=dialog], [role=alertdialog], [aria-modal=true], mat-dialog-container, .cdk-overlay-pane, .mat-mdc-snack-bar-container, [role=status]')]
    .filter((p) => vis(p) && !p.querySelector('[role=radio], [role=option], [role=menuitem], [role=listbox], .ProseMirror'))
    .filter((p, i, all) => !all.some((o, j) => j !== i && o !== p && o.contains(p)));
  // Flow's first-run dialogs: welcome ("Next"; opt-in boxes stay unticked), privacy notice (scroll to the end,
  // then "Continue") and the changelog ("Get started")
  const STEP = ['get started', 'continue', 'next', 'done', 'got it', 'close', 'accept', 'i agree'];
  const onboarding = (p) => {
    if (!p.querySelector('app-onboarding-dialog, .change-log-modal-content, .change-log-modal-iframe, .scroll-end-target')) return null;
    p.querySelectorAll('.mat-mdc-dialog-content, mat-dialog-content, .privacy-content').forEach((c) => { c.scrollTop = c.scrollHeight; c.dispatchEvent(new Event('scroll')); });
    const end = p.querySelector('.scroll-end-target'); if (end) end.scrollIntoView({ block: 'end' });
    const btns = [...p.querySelectorAll('button')].filter((b) => vis(b) && !BAD.test(b.textContent || ''));
    for (const want of STEP) {
      const b = btns.find((x) => (x.textContent || '').replace(/\\s+/g, ' ').trim().toLowerCase() === want);
      if (b) { if (enabled(b)) { b.click(); return 'clicked'; } return 'waiting'; }
    }
    return 'waiting';
  };
  const dismiss = () => {
    let closed = 0, stuck = 0;
    // Auto-turn off Agent mode if accidentally on
    const agentBtn = document.querySelector('.agent-mode-chip, button.agent-mode-chip, [aria-label*="Agent" i]');
    if (agentBtn && agentBtn.getAttribute('aria-pressed') === 'true') {
      agentBtn.click();
      closed++;
    }
    for (const p of popups()) {
      const ob = onboarding(p);
      if (ob) { closed++; continue; }
      const btns = [...p.querySelectorAll('button, [role=button], a[role=button]')].filter(vis);
      const label = (b) => (name(b) || (b.getAttribute('aria-label') || '') || (b.textContent || '')).replace(/\\s+/g, ' ').trim();
      const ok = (b) => !BAD.test(label(b)) && !BAD.test(b.textContent || '');
      const pick = btns.find((b) => ok(b) && /close|dismiss/i.test(b.getAttribute('aria-label') || ''))
        || btns.find((b) => ok(b) && SAFE.test(label(b)))
        || btns.find((b) => ok(b) && /^(close|clear|accept|agree)$/i.test((b.textContent || '').trim()));
      if (pick) { pick.click(); closed++; } else stuck++;
    }
    return { closed, stuck };
  };
  const findSettingsBtn = () => {
    const direct = document.querySelector('.settings-trigger-button, button[aria-label="Settings trigger"], [settingstriggercontent]');
    if (direct && enabled(direct)) return direct;

    const box = document.querySelector('.ProseMirror');
    const composer = box ? (box.closest('form, flow-composer, .composer, .prompt-bar, [class*="composer"], [class*="prompt"]') || box.parentElement?.parentElement?.parentElement) : null;
    const btns = [...document.querySelectorAll('button, [role=button], a[role=button]')].filter(vis);

    let best = null, bestScore = 0;
    for (const b of btns) {
      if (!enabled(b)) continue;
      const aria = (b.getAttribute('aria-label') || '').toLowerCase();
      const title = (b.getAttribute('title') || '').toLowerCase();
      const cls = (b.className || '').toLowerCase();
      const testId = (b.getAttribute('data-testid') || '').toLowerCase();
      const rawText = (b.innerText || b.textContent || '').toLowerCase().trim();
      const html = b.innerHTML.toLowerCase();

      // Skip submit, agent, clear, account, and dialog close buttons
      if (/start generation|generate|clear prompt|close|dismiss|sign|account|google account/i.test(aria || rawText)) continue;
      if (b.getAttribute('aria-label') === 'Agent' || rawText === 'agent') continue;

      let score = 0;
      if (/settings trigger/i.test(aria || cls)) score += 80;
      if (aria.includes('setting') || aria.includes('tune') || aria.includes('parameter') || aria.includes('option') || aria.includes('model')) score += 60;
      if (title.includes('setting') || title.includes('tune') || title.includes('option')) score += 50;
      if (testId.includes('setting') || testId.includes('tune')) score += 50;
      if (cls.includes('settings') || cls.includes('tune')) score += 40;
      if (/tune|settings|sliders|display_settings/i.test(html)) score += 45;
      if (composer && composer.contains(b)) score += 30;

      if (score > bestScore) {
        bestScore = score;
        best = b;
      }
    }
    return bestScore >= 30 ? best : null;
  };
  const findSubmitBtn = () => {
    const direct = document.querySelector('.generate-icon-button, button[aria-label="Start generation"], flow-generate-icon-button button');
    if (direct && enabled(direct)) return direct;
    return find('button', 'Start generation', true)
      || find('button', 'Start generation', false)
      || find('button', 'Generate', true)
      || find('button', 'Generate', false)
      || document.querySelector('button[aria-label*="start generation" i], button[aria-label*="generate" i], button.start-generation-button');
  };
  const findOption = (label) => {
    const want = String(label).toLowerCase().trim();
    const candidates = [...document.querySelectorAll('[role=radio], input[type=radio], mat-radio-button, [role=option], [role=tab], mat-button-toggle, button, label, .mat-mdc-radio-button, [role=menuitem]')].filter(vis);
    for (const el of candidates) {
      const aria = (el.getAttribute('aria-label') || '').toLowerCase().trim();
      const val = (el.getAttribute('value') || '').toLowerCase().trim();
      const txt = (el.innerText || el.textContent || '').replace(/\\s+/g, ' ').toLowerCase().trim();
      if (aria === want || txt === want || val === want) return el;
      if (aria.startsWith(want + ' ') || aria.endsWith(' ' + want) || (want.length > 2 && aria.includes(want))) return el;
      if (txt.startsWith(want + ' ') || txt.endsWith(' ' + want) || (want.length > 2 && txt.includes(want))) return el;
    }
    return null;
  };
  const isOptionOn = (el) => {
    if (!el) return false;
    if (el.getAttribute('aria-checked') === 'true' || el.getAttribute('aria-pressed') === 'true' || el.checked === true) return true;
    if (el.classList.contains('mat-mdc-radio-checked') || el.classList.contains('mat-radio-checked') || el.classList.contains('is-checked') || el.classList.contains('active') || el.classList.contains('selected')) return true;
    const input = el.querySelector('input[type=radio], input[type=checkbox]');
    if (input && (input.checked || input.getAttribute('aria-checked') === 'true')) return true;
    return false;
  };
  const clickOption = (el) => {
    if (!el) return false;
    if (isOptionOn(el)) return true;
    try { el.scrollIntoView({ block: 'nearest' }); } catch (_) {}
    const target = el.querySelector('button, input, label, .mat-mdc-radio-touch-target, [role=radio]') || el;
    target.click();
    target.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    target.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    target.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    return true;
  };
  const api = { vis, name, find, isOn, enabled, tiles, markSeen, retryTile, popups, dismiss, findSettingsBtn, findSubmitBtn, findOption, isOptionOn, clickOption };
  try {
    Object.defineProperty(window, '__vp', { value: api, enumerable: false, configurable: true, writable: true });
  } catch (_) {
    window.__vp = api;
  }
  return true;
})()`;

/**
 * One hidden Flow tab, driven through Chromium's DevTools protocol
 */
/**
 * One hidden Flow tab, driven through Chromium's DevTools protocol.
 * Prioritizes launching a separate real Chrome/Edge browser via CDP, avoiding Google's
 * embedded WebView blocks and ERR_SOCKET_NOT_CONNECTED. Falls back to Electron BrowserWindow.
 */
class FlowPage {
    constructor(win) {
        this.win = win;
        this.wc = win ? win.webContents : null;
        this.isRealChrome = false;
        this.proc = null;
        this.ws = null;
        this.port = null;
        this.msgId = 1;
        this.pending = new Map();
        this.currentUrl = '';
        this.contexts = new Map();
        this.canvasContextId = null;
    }

    static async open() {
        let FlowAccountManager;
        try { FlowAccountManager = require('./flowAccountManager'); } catch (_) {}

        const binary = FlowAccountManager ? FlowAccountManager.findBrowserBinary() : null;
        const activeAcc = FlowAccountManager ? FlowAccountManager.getActiveAccount() : null;

        // 1. If real Google Chrome or Edge is available, launch it as a separate hidden process
        if (binary) {
            try {
                const profileDir = (activeAcc && activeAcc.profileDir && fs.existsSync(activeAcc.profileDir))
                    ? activeAcc.profileDir
                    : (FlowAccountManager ? path.join(FlowAccountManager.getProfilesDir(), 'default_flow_runner') : path.join(process.cwd(), 'temp_flow_profile'));
                fs.mkdirSync(profileDir, { recursive: true });

                const port = 9400 + Math.floor(Math.random() * 450);
                console.log(`[Gemini Visuals] Launching separate real Chrome browser (${path.basename(binary)}) on port ${port}...`);

                const proc = spawn(binary, [
                    `--remote-debugging-port=${port}`,
                    `--user-data-dir=${profileDir}`,
                    '--no-first-run',
                    '--no-default-browser-check',
                    '--disable-blink-features=AutomationControlled',
                    '--disable-web-security',
                    '--disable-site-isolation-trials',
                    '--allow-running-insecure-content',
                    '--window-position=0,0',
                    '--window-size=1280,900',
                    '--minimized',
                    '--mute-audio',
                    // Ultra-lightweight & low CPU flags
                    '--disable-background-networking',
                    '--disable-background-timer-throttling',
                    '--disable-backgrounding-occluded-windows',
                    '--disable-breakpad',
                    '--disable-component-update',
                    '--disable-default-apps',
                    '--disable-dev-shm-usage',
                    '--disable-extensions',
                    '--disable-features=Translate,OptimizationHints,MediaRouter,DialMediaRouteProvider,CalculateNativeWinOcclusion,InterestFeedContentSuggestions',
                    '--disable-hang-monitor',
                    '--disable-ipc-flooding-protection',
                    '--disable-popup-blocking',
                    '--disable-prompt-on-repost',
                    '--disable-renderer-backgrounding',
                    '--disable-sync',
                    '--disable-translate',
                    '--metrics-recording-only',
                    '--safebrowsing-disable-auto-update',
                    '--renderer-process-limit=2',
                    '--js-flags=--max-old-space-size=512',
                    'about:blank'
                ], { detached: true });
                proc.unref();

                // Poll for CDP endpoint readiness and open flow.google.com tab
                let tab = null;
                for (let attempt = 0; attempt < 25; attempt++) {
                    await sleep(250);
                    try {
                        tab = await new Promise((resolve, reject) => {
                            const req = http.request({ host: '127.0.0.1', port, path: '/json/new?' + encodeURIComponent(GEMINI_APP_URL), method: 'PUT' }, res => {
                                let d = ''; res.on('data', c => d += c);
                                res.on('end', () => {
                                    try { resolve(JSON.parse(d)); } catch (e) { reject(e); }
                                });
                            });
                            req.on('error', reject);
                            req.end();
                        });
                        if (tab && tab.webSocketDebuggerUrl) break;
                    } catch (_) {}
                }

                if (tab && tab.webSocketDebuggerUrl) {
                    const ws = new WebSocket(tab.webSocketDebuggerUrl);
                    await new Promise((resolve, reject) => {
                        ws.once('open', resolve);
                        ws.once('error', reject);
                    });

                    const page = new FlowPage(null);
                    page.isRealChrome = true;
                    page.proc = proc;
                    page.ws = ws;
                    page.port = port;
                    page.tabId = tab ? tab.id : null;
                    page.currentUrl = GEMINI_APP_URL;

                    ws.on('message', (data) => {
                        try {
                            const m = JSON.parse(data.toString());
                            if (m.method === 'Runtime.executionContextCreated' && m.params && m.params.context) {
                                page.contexts.set(m.params.context.id, m.params.context);
                            } else if (m.method === 'Runtime.executionContextDestroyed' && m.params) {
                                page.contexts.delete(m.params.executionContextId);
                            } else if (m.method === 'Runtime.executionContextsCleared') {
                                page.contexts.clear();
                            } else if (m.id && page.pending.has(m.id)) {
                                const p = page.pending.get(m.id);
                                page.pending.delete(m.id);
                                if (m.error) p.reject(new Error(m.error.message || JSON.stringify(m.error)));
                                else p.resolve(m.result);
                            }
                        } catch (_) {}
                    });

                    await page.sendCommand('Page.enable').catch(() => {});
                    await page.sendCommand('Runtime.enable').catch(() => {});
                    await page.sendCommand('Page.addScriptToEvaluateOnNewDocument', {
                        source: `
                            try {
                                Object.defineProperty(navigator, 'webdriver', { get: () => undefined, configurable: true });
                                if (!window.chrome) window.chrome = { runtime: {} };
                            } catch (_) {}
                        `
                    }).catch(() => {});

                    console.log('[Gemini Visuals] Connected to separate real Chrome browser via CDP successfully (stealth mode active)!');
                    return page;
                }
            } catch (chromeErr) {
                console.warn('[Gemini Visuals] Separate real Chrome launch failed; falling back to Electron BrowserWindow:', chromeErr.message);
            }
        }

        // 2. Fallback: Electron BrowserWindow
        const win = new BrowserWindow({
            show: false,
            width: 1280,
            height: 900,
            webPreferences: {
                session: FlowImageEngine.session(),
                offscreen: true,
                backgroundThrottling: false,
                spellcheck: false,
                contextIsolation: false,
                nodeIntegration: false,
                sandbox: false,
                webSecurity: false,
            },
        });
        win.webContents.setFrameRate(FRAME_RATE);
        win.webContents.setAudioMuted(true);
        win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
        win.webContents.debugger.attach('1.3');
        const page = new FlowPage(win);
        page.isRealChrome = false;
        return page;
    }

    /**
     * Opens a second tab in the SAME Chrome process via CDP.
     * Allows 2 distinct Google Flow projects to run simultaneously as 2 parallel workers.
     */
    async createSecondTab() {
        if (!this.isRealChrome || !this.port) return null;
        try {
            const tab = await new Promise((resolve, reject) => {
                const req = http.request({ host: '127.0.0.1', port: this.port, path: '/json/new?' + encodeURIComponent(GEMINI_APP_URL), method: 'PUT' }, res => {
                    let d = ''; res.on('data', c => d += c);
                    res.on('end', () => {
                        try { resolve(JSON.parse(d)); } catch (e) { reject(e); }
                    });
                });
                req.on('error', reject);
                req.end();
            });
            if (tab && tab.webSocketDebuggerUrl) {
                const ws = new WebSocket(tab.webSocketDebuggerUrl);
                await new Promise((resolve, reject) => {
                    ws.once('open', resolve);
                    ws.once('error', reject);
                });
                const page2 = new FlowPage(null);
                page2.isRealChrome = true;
                page2.proc = this.proc;
                page2.ws = ws;
                page2.port = this.port;
                page2.tabId = tab.id;
                page2.currentUrl = 'https://flow.google.com/';

                ws.on('message', (data) => {
                    try {
                        const m = JSON.parse(data.toString());
                        if (m.id && page2.pending.has(m.id)) {
                            const p = page2.pending.get(m.id);
                            page2.pending.delete(m.id);
                            if (m.error) p.reject(new Error(m.error.message || JSON.stringify(m.error)));
                            else p.resolve(m.result);
                        }
                    } catch (_) {}
                });

                await page2.sendCommand('Page.enable').catch(() => {});
                await page2.sendCommand('Runtime.enable').catch(() => {});
                console.log('[Gemini Visuals] Second tab opened in separate project worker successfully!');
                return page2;
            }
        } catch (e) {
            console.warn('[Gemini Visuals] Could not open second tab:', e.message);
        }
        return null;
    }

    async sendCommand(method, params = {}) {
        if (this.isRealChrome && this.ws) {
            return new Promise((resolve, reject) => {
                const id = this.msgId++;
                const timer = setTimeout(() => {
                    this.pending.delete(id);
                    reject(new Error(`CDP ${method} timed out after 30s`));
                }, 30000);
                this.pending.set(id, {
                    resolve: (val) => { clearTimeout(timer); resolve(val); },
                    reject: (err) => { clearTimeout(timer); reject(err); }
                });
                this.ws.send(JSON.stringify({ id, method, params }));
            });
        }
        return this.wc.debugger.sendCommand(method, params);
    }

    async getUrl() {
        if (this.isRealChrome) {
            const res = await this.ev('window.location.href').catch(() => '');
            if (res) this.currentUrl = res;
            return this.currentUrl || '';
        }
        return this.wc && !this.wc.isDestroyed() ? this.wc.getURL() : '';
    }

    url() {
        if (this.isRealChrome) return this.currentUrl || '';
        return this.wc && !this.wc.isDestroyed() ? this.wc.getURL() : '';
    }

    async ev(expression, contextId = null) {
        const params = { expression, returnByValue: true, awaitPromise: true };
        if (contextId) params.contextId = contextId;
        const res = await this.sendCommand('Runtime.evaluate', params);
        if (res && res.exceptionDetails) {
            throw new Error('Flow page script failed: ' + (res.exceptionDetails.exception?.description || res.exceptionDetails.text));
        }
        return res ? (res.result ? res.result.value : res.value) : undefined;
    }

    /** Run code that uses the page helpers (they are re-added after every navigation) */
    async vp(body, contextId = null) {
        await this.ev(PAGE_HELPERS, contextId).catch(() => {});
        return this.ev(`(() => { const vp = window.__vp; ${body} })()`, contextId);
    }

    async goto(url) {
        this.currentUrl = url;
        if (this.isRealChrome) {
            await this.sendCommand('Page.navigate', { url }).catch(() => {});
        } else {
            this.wc.loadURL(url).catch(() => {});
        }
        await sleep(1500);
        for (let i = 0; i < 30; i++) {
            const ready = await this.ev('document.readyState').catch(() => 'loading');
            await this.getUrl().catch(() => '');
            if (ready !== 'loading') break;
            await sleep(500);
        }
    }

    async waitFor(condition, timeoutMs, everyMs = 500) {
        const end = Date.now() + timeoutMs;
        while (Date.now() < end) {
            if (await this.vp(`return !!(${condition});`).catch(() => false)) return true;
            await sleep(everyMs);
        }
        return false;
    }

    async click(role, name, exact = true) {
        return this.vp(`const el = vp.find(${JSON.stringify(role)}, ${JSON.stringify(name)}, ${exact}); if (!el) return false; el.click(); return true;`);
    }

    async mouseClick(finder) {
        const box = await this.vp(`const el = ${finder}; if (!el) return null; el.scrollIntoView({ block: 'center', inline: 'center' });
            const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, enabled: vp.enabled(el) };`);
        if (!box) return false;
        const send = (type, extra = {}) => this.sendCommand('Input.dispatchMouseEvent', { type, x: box.x, y: box.y, button: 'left', clickCount: 1, ...extra });
        await send('mouseMoved', { button: 'none', clickCount: 0 });
        await send('mousePressed');
        await send('mouseReleased');
        return box.enabled !== false;
    }

    async dismissGeminiDisclaimer() {
        return this.ev(`(() => {
            const dialog = document.querySelector('immersive-share-disclaimer-dialog');
            if (dialog) {
                const btn = dialog.querySelector('button.confirm-button') ||
                            dialog.querySelector('button.mdc-button') ||
                            dialog.querySelector('.dialog-actions button') ||
                            Array.from(dialog.querySelectorAll('button')).find(b => {
                                const txt = (b.innerText || b.textContent || '').trim().toLowerCase();
                                return txt.includes('continue');
                            });
                if (btn) {
                    btn.click();
                    return true;
                }
            }
            const btn = Array.from(document.querySelectorAll('button')).find(b => {
                const txt = (b.innerText || b.textContent || '').trim().toLowerCase();
                return txt === 'continue' || txt === 'agree';
            });
            if (btn) {
                btn.click();
                return true;
            }
            return false;
        })()`).catch(() => false);
    }

    async dismissPopups() {
        await this.dismissGeminiDisclaimer();
        for (let round = 0; round < 14; round++) {
            const r = await this.vp('return vp.dismiss();').catch(() => ({ closed: 0, stuck: 0 }));
            if (!r.closed && !r.stuck) return;
            if (!r.closed) await this.key('Escape');
            await sleep(700);
        }
    }

    async key(key, code = key) {
        for (const type of ['keyDown', 'keyUp']) {
            await this.sendCommand('Input.dispatchKeyEvent', { type, key, code, windowsVirtualKeyCode: key === 'Escape' ? 27 : 0 });
        }
    }

    async ensureSignedIn() {
        await this.goto(FLOW_URL);
        await this.dismissGeminiDisclaimer();
        for (let step = 0; step < 8; step++) {
            const url = await this.getUrl();
            if (/share\.gemini\.google|gemini\.google\.com/.test(url)) {
                await this.dismissGeminiDisclaimer();
                await sleep(1500);
                await this.dismissGeminiDisclaimer();
                return this.account();
            }
            if (/^https:\/\/flow\.google\.com(\/(project\/.*)?)?(\?.*)?$/.test(url) && !/\/about/.test(url)) {
                const library = await this.waitFor(`document.querySelector('.new-project-button') || [...document.querySelectorAll('a')].some((a) => a.href.includes('/project/')) || vp.find('button', 'new project', false) || document.querySelector('.ProseMirror')`, 15000);
                if (library) { await this.dismissPopups(); return this.account(); }
            }
            if (/flow\.google\.com\/about/.test(url)) {
                await this.click('button', 'Create with Google Flow', false);
                await sleep(4000);
            } else if (/accounts\.google\.com/.test(url)) {
                if (/accountchooser|selectaccount/i.test(url)) {
                    const picked = await this.vp(`const a = document.querySelector('[data-identifier], [data-email]'); if (a) { a.click(); return true; } return false;`);
                    if (!picked) throw new FlowError('signed_out', SIGNED_OUT_MESSAGE);
                    await sleep(4000);
                } else {
                    throw new FlowError('signed_out', SIGNED_OUT_MESSAGE);
                }
            } else {
                await sleep(2000);
            }
        }
        throw new FlowError('signed_out', SIGNED_OUT_MESSAGE);
    }

    async account() {
        return this.vp(`const a = document.querySelector('a[aria-label*="Google Account"]'); const t = a ? a.getAttribute('aria-label') : '';
            const m = t.match(/Google Account:\\s*([^(\\n]+)(?:\\s*\\(([^)]+)\\))?/i); return { name: m && m[1] ? m[1].trim() : '', email: m && m[2] ? m[2].trim() : '' };`).catch(() => ({ name: '', email: '' }));
    }

    async openNewProject() {
        await this.dismissPopups();
        const cur = await this.getUrl();
        if (/\/project\//.test(cur)) {
            await this.goto(FLOW_URL);
            await sleep(1500);
            await this.dismissPopups();
        }
        const clicked = await this.vp(`
            const b = document.querySelector('.new-project-button') || vp.find('button', 'new project', false) || vp.find('button', 'create project', false);
            if (b && vp.enabled(b)) { b.click(); return true; }
            return false;
        `);
        for (let i = 0; clicked && i < 30 && !/\/project\//.test(await this.getUrl()); i++) await sleep(500);
        if (!/\/project\//.test(await this.getUrl())) {
            const link = await this.ev(`([...document.querySelectorAll('a')].find((a) => a.href.includes('/project/')) || {}).href || ''`);
            if (link) await this.goto(link);
        }
        if (!(await this.waitFor(`document.querySelector('.ProseMirror')`, 25000))) {
            throw new FlowError('no_composer', 'Google Flow opened, but its prompt box did not appear. Flow may have changed or be busy; try again in a minute.');
        }
        await sleep(800);
        await this.dismissPopups();
    }

    /** Image mode, the video's aspect ratio, one picture per prompt; Agent mode off */
    async prepareComposer(aspectRatio, targetModel = null) {
        await this.dismissPopups();
        await this.vp(`const nav = document.querySelector('[aria-label="Project navigation"]'); const all = nav && [...nav.querySelectorAll('*')].find((e) => e.children.length === 0 && e.textContent.trim() === 'All media'); if (all) all.click(); return true;`).catch(() => {});
        // Explicitly turn off Agent mode if on
        await this.vp(`
            const a = document.querySelector('.agent-mode-chip, button.agent-mode-chip, [aria-label*="Agent" i]') || vp.find('button', 'Agent', true);
            if (a && a.getAttribute('aria-pressed') === 'true') a.click();
            const c = vp.find('button', 'Clear prompt', true);
            if (c) c.click();
            return true;
        `).catch(() => {});

        let open = false;
        for (let attempt = 0; attempt < 4 && !open; attempt++) {
            open = await this.vp(`return !!(vp.findOption('Image') || vp.find('radio', 'Image', false));`).catch(() => false);
            if (open) break;
            await this.dismissPopups();

            const clicked = await this.mouseClick(`document.querySelector('.settings-trigger-button') || vp.findSettingsBtn() || vp.find('button', 'Settings trigger', false)`).catch(() => false);
            if (!clicked) {
                await this.vp(`const b = document.querySelector('.settings-trigger-button') || vp.findSettingsBtn() || vp.find('button', 'Settings trigger', false); if (b) { b.click(); return true; } return false;`).catch(() => false);
            }
            open = await this.waitFor(`vp.findOption('Image') || vp.find('radio', 'Image', false)`, 3500, 300);
        }

        if (open) {
            // Select Image mode
            await this.vp(`const opt = vp.findOption('Image') || vp.find('radio', 'Image', false); if (opt) vp.clickOption(opt); return true;`).catch(() => {});
            await sleep(350);

            // Select Model if specified
            if (targetModel) {
                await this.vp(`const opt = vp.findOption(${JSON.stringify(targetModel)}) || vp.find('radio', ${JSON.stringify(targetModel)}, false); if (opt && !vp.isOptionOn(opt)) vp.clickOption(opt); return true;`).catch(() => {});
                await sleep(250);
            }

            // Select Aspect ratio (16:9, 9:16, 1:1)
            if (aspectRatio) {
                await this.vp(`const opt = vp.findOption(${JSON.stringify(aspectRatio)}) || vp.find('radio', ${JSON.stringify(aspectRatio)}, false); if (opt) vp.clickOption(opt); return true;`).catch(() => {});
                await sleep(250);
            }

            // Select 1 output picture (x1)
            await this.vp(`const opt = vp.findOption('x1') || vp.find('radio', 'x1', false); if (opt) vp.clickOption(opt); return true;`).catch(() => {});
            await sleep(250);

            // Close settings overlay cleanly: click settings button to toggle closed, fallback to Escape
            const closedByClick = await this.vp(`
                const b = document.querySelector('.settings-trigger-button') || (window.__vp ? window.__vp.findSettingsBtn() : null);
                if (b && (b.getAttribute('aria-expanded') === 'true' || b.classList.contains('active'))) { b.click(); return true; }
                return false;
            `).catch(() => false);
            if (!closedByClick) {
                await this.key('Escape');
            }
            await sleep(400);
        } else {
            console.warn('[Gemini Visuals] Settings menu could not be opened; continuing with current/default image settings.');
        }
    }

    /**
     * Switch Google Flow image generation model (e.g. from Nano Banana Pro to Nano Banana 2 Lite / Imagen 3)
     */
    async switchModel(preferredModel = null) {
        await this.dismissPopups();
        let opened = false;
        for (let i = 0; i < 3; i++) {
            opened = await this.vp(`
                const b = document.querySelector('.settings-trigger-button, button[aria-label*="Settings trigger" i]') || vp.findSettingsBtn();
                if (b && vp.enabled(b)) { b.click(); return true; }
                return false;
            `).catch(() => false);
            if (opened) break;
            await sleep(350);
        }
        if (!opened) return null;
        await sleep(500);

        const candidates = preferredModel
            ? [preferredModel, 'Nano Banana 2 Lite', 'Nano Banana 2', 'Nano Banana 2.1', 'Nano Banana', 'Imagen 3', 'Imagen 3 Fast']
            : ['Nano Banana 2 Lite', 'Nano Banana 2', 'Nano Banana 2.1', 'Nano Banana', 'Imagen 3', 'Imagen 3 Fast', 'Nano Banana Pro'];

        const switched = await this.vp(`
            const order = ${JSON.stringify(candidates)};
            for (const name of order) {
                const opt = vp.findOption(name) || vp.find('radio', name, false);
                if (opt && !vp.isOptionOn(opt)) {
                    vp.clickOption(opt);
                    return name;
                }
            }
            return null;
        `).catch(() => null);

        await sleep(300);
        await this.key('Escape');
        await sleep(250);
        return switched;
    }

    async tiles() {
        return this.vp('return vp.tiles();');
    }

    /** Type one prompt into Flow's editor and press Start generation */
    async submit(prompt) {
        await this.dismissPopups();
        // Ensure Agent mode is NOT active
        await this.vp(`
            const a = document.querySelector('.agent-mode-chip, button.agent-mode-chip, [aria-label*="Agent" i]');
            if (a && a.getAttribute('aria-pressed') === 'true') a.click();
            return true;
        `).catch(() => {});

        const ready = await this.vp(`const box = document.querySelector('.ProseMirror'); if (!box) return false; box.focus(); document.execCommand('selectAll'); document.execCommand('delete'); return true;`);
        if (!ready) throw new FlowError('no_composer', "Google Flow's prompt box disappeared.");
        try {
            await this.sendCommand('Input.insertText', { text: prompt });
        } catch (textErr) {
            console.warn('[Gemini Visuals] Input.insertText via CDP failed; falling back to DOM insertText:', textErr.message);
            await this.vp(`
                const box = document.querySelector('.ProseMirror');
                if (box) {
                    box.focus();
                    document.execCommand('insertText', false, ${JSON.stringify(prompt)});
                    box.dispatchEvent(new Event('input', { bubbles: true }));
                }
                return true;
            `);
        }
        // Wait until Flow has taken the text (the button turns on), then press it like a person
        let canPress = false;
        for (let i = 0; i < 30 && !canPress; i++) {
            canPress = await this.vp(`const b = vp.findSubmitBtn ? vp.findSubmitBtn() : (vp.find('button', 'Start generation', true) || vp.find('button', 'Generate', false)); return !!(b && vp.enabled(b));`);
            if (!canPress) await sleep(100);
            if (!canPress && i === 15) await this.dismissPopups();
        }
        if (!canPress) throw new FlowError('not_accepted', 'Google Flow did not accept the prompt (Start generation stayed disabled).');
        await sleep(80);
        await this.mouseClick(`(vp.findSubmitBtn ? vp.findSubmitBtn() : null) || vp.find('button', 'Start generation', true) || vp.find('button', 'Generate', false)`);
        // Flow empties the box once the prompt is sent; one more press if it did not take it
        for (let i = 0; i < 10; i++) {
            await sleep(120);
            const sent = await this.vp(`const box = document.querySelector('.ProseMirror'); return !box || !box.innerText.trim();`);
            if (sent) return;
            if (i === 5) await this.mouseClick(`(vp.findSubmitBtn ? vp.findSubmitBtn() : null) || vp.find('button', 'Start generation', true) || vp.find('button', 'Generate', false)`);
        }
    }

    /**
     * Strict verification to ensure a buffer is an authentic binary image (JPEG, PNG, WEBP, GIF)
     * and NEVER an HTML redirect or error text.
     */
    static isRealImageBuffer(buf) {
        if (!buf || !Buffer.isBuffer(buf) || buf.length < 1000) return false;
        // Strictly reject HTML / XML / text
        if (buf[0] === 0x3C || buf[0] === 0x7B) return false; // '<' or '{'
        // JPEG: FF D8 FF
        if (buf[0] === 0xFF && buf[1] === 0xD8 && buf[2] === 0xFF) return true;
        // PNG: 89 50 4E 47 0D 0A 1A 0A
        if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4E && buf[3] === 0x47) return true;
        // WEBP: RIFF ... WEBP
        if (buf[0] === 0x52 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x46) {
            if (buf.length >= 12 && buf[8] === 0x57 && buf[9] === 0x45 && buf[10] === 0x42 && buf[11] === 0x50) return true;
        }
        // GIF: GIF87a or GIF89a
        if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46) return true;
        return false;
    }

    /**
     * Download finished pictures using quad redundancy:
     * 1. Direct DataURL extraction if already in-memory.
     * 2. In-page authenticated blob fetch (executes inside Chrome's authenticated context).
     * 3. In-page canvas render.
     * 4. CDP element screenshot directly from renderer's GPU buffer.
     * 5. Node.js fetch with real Chrome session cookies extracted via CDP.
     * 6. Electron session fetch fallback.
     * @returns {Promise<Array<Buffer|null>>}
     */
    async fetchImages(urls) {
        let realCookieHeader = '';
        if (this.isRealChrome) {
            try {
                const cdpCookies = await this.sendCommand('Network.getCookies', { urls: ['https://flow.google.com', 'https://google.com'] }).catch(() => null);
                if (cdpCookies && Array.isArray(cdpCookies.cookies) && cdpCookies.cookies.length) {
                    realCookieHeader = cdpCookies.cookies.map(c => `${c.name}=${c.value}`).join('; ');
                }
            } catch (_) {}
        }
        const ses = this.wc ? this.wc.session : FlowImageEngine.session();
        let cookies = [];
        try {
            cookies = await ses.cookies.get({ domain: 'google.com' });
        } catch (_) {}
        const cookieHeader = realCookieHeader || cookies.map((c) => `${c.name}=${c.value}`).join('; ');

        return Promise.all(urls.map(async (u, idx) => {
            if (!u) return null;

            // Strategy 1: Already a data URL
            if (u.startsWith('data:image/') || u.startsWith('data:application/')) {
                const comma = u.indexOf(',');
                if (comma !== -1) {
                    const buf = Buffer.from(u.slice(comma + 1), 'base64');
                    if (isRealImageBuffer(buf)) return buf;
                }
            }

            // Strategy 2: In-page authenticated fetch (executes inside Chrome's authenticated context)
            try {
                const b64 = await this.ev(`
                    (async () => {
                        try {
                            const target = ${JSON.stringify(u)};
                            const el = [...document.querySelectorAll('flow-grid-tile-container img, img, canvas, video')].find(i => {
                                const s = i.currentSrc || i.src || i.getAttribute('src') || '';
                                return s === target || (target && target.length > 20 && s.includes(target.split('?')[0].slice(-30)));
                            });
                            const fetchUrl = (el && (el.currentSrc || el.src)) || target;
                            if (!fetchUrl) return null;
                            const r = await fetch(fetchUrl, { credentials: 'include' });
                            if (!r.ok) return null;
                            const blob = await r.blob();
                            if (!blob || blob.size < 1000) return null;
                            return await new Promise((resolve) => {
                                const reader = new FileReader();
                                reader.onloadend = () => resolve(reader.result);
                                reader.onerror = () => resolve(null);
                                reader.readAsDataURL(blob);
                            });
                        } catch (_) { return null; }
                    })()
                `).catch(() => null);

                if (b64 && typeof b64 === 'string' && b64.includes(',')) {
                    const comma = b64.indexOf(',');
                    const buf = Buffer.from(b64.slice(comma + 1), 'base64');
                    if (isRealImageBuffer(buf)) {
                        console.log(`[Gemini Visuals] Fetched image [${idx}] via in-page authenticated blob (${buf.length} bytes)`);
                        return buf;
                    }
                }
            } catch (e) {
                console.warn(`[Gemini Visuals] In-page blob fetch failed for [${idx}]: ${e.message}`);
            }

            // Strategy 3: In-page canvas render
            try {
                const canvasB64 = await this.ev(`
                    (() => {
                        try {
                            const target = ${JSON.stringify(u)};
                            const el = [...document.querySelectorAll('flow-grid-tile-container img, img, canvas, video')].find(i => {
                                const s = i.currentSrc || i.src || i.getAttribute('src') || '';
                                return s === target || (target && target.length > 20 && s.includes(target.split('?')[0].slice(-30)));
                            });
                            if (!el) return null;
                            if (el.tagName === 'CANVAS') return el.toDataURL('image/png');
                            if (el.tagName === 'IMG' && el.naturalWidth > 100 && el.naturalHeight > 100) {
                                const c = document.createElement('canvas');
                                c.width = el.naturalWidth;
                                c.height = el.naturalHeight;
                                const ctx = c.getContext('2d');
                                ctx.drawImage(el, 0, 0);
                                return c.toDataURL('image/png');
                            }
                            return null;
                        } catch (_) { return null; }
                    })()
                `).catch(() => null);

                if (canvasB64 && typeof canvasB64 === 'string' && canvasB64.includes(',')) {
                    const comma = canvasB64.indexOf(',');
                    const buf = Buffer.from(canvasB64.slice(comma + 1), 'base64');
                    if (isRealImageBuffer(buf)) {
                        console.log(`[Gemini Visuals] Fetched image [${idx}] via in-page canvas render (${buf.length} bytes)`);
                        return buf;
                    }
                }
            } catch (_) {}

            // Strategy 4: CDP element screenshot directly from GPU buffer
            try {
                const box = await this.vp(`
                    const target = ${JSON.stringify(u)};
                    const el = [...document.querySelectorAll('flow-grid-tile-container img, img, canvas, video')].find(i =>
                        i.currentSrc === target || i.src === target || (i.getAttribute('src') || '').includes(target.split('?')[0].slice(-35))
                    );
                    if (!el) return null;
                    el.scrollIntoView({ block: 'center', inline: 'center' });
                    const r = el.getBoundingClientRect();
                    return (r.width > 20 && r.height > 20) ? { x: Math.max(0, r.left), y: Math.max(0, r.top), width: r.width, height: r.height } : null;
                `).catch(() => null);

                if (box) {
                    await sleep(200);
                    const ss = await this.sendCommand('Page.captureScreenshot', {
                        clip: { x: box.x, y: box.y, width: box.width, height: box.height, scale: 1 },
                        format: 'png'
                    }).catch(() => null);
                    if (ss && ss.data) {
                        const buf = Buffer.from(ss.data, 'base64');
                        if (isRealImageBuffer(buf)) {
                            console.log(`[Gemini Visuals] Captured image [${idx}] via CDP screenshot (${buf.length} bytes)`);
                            return buf;
                        }
                    }
                }
            } catch (cdpErr) {
                console.warn(`[Gemini Visuals] CDP screenshot error for [${idx}]:`, cdpErr.message);
            }

            // Strategy 5: Direct Node.js fetch with authenticated cookie header
            const candidates = [u];
            if (u.includes('googleusercontent.com') && !u.includes('=s0')) {
                candidates.unshift(u.replace(/=w\d+[^?#]*/, '=s0').replace(/=s\d+[^?#]*/, '=s0'));
            }

            for (const targetUrl of candidates) {
                try {
                    const res = await fetch(targetUrl, {
                        headers: {
                            'User-Agent': USER_AGENT,
                            'Referer': 'https://flow.google.com/',
                            'Origin': 'https://flow.google.com',
                            'Cookie': cookieHeader
                        },
                        signal: AbortSignal.timeout(30000)
                    });
                    if (res.ok) {
                        const buf = Buffer.from(await res.arrayBuffer());
                        if (isRealImageBuffer(buf)) {
                            console.log(`[Gemini Visuals] Fetched image [${idx}] directly via Node (${buf.length} bytes)`);
                            return buf;
                        } else {
                            console.warn(`[Gemini Visuals] Rejected non-image payload from ${targetUrl} [${buf.length} bytes]`);
                        }
                    } else {
                        console.warn(`[Gemini Visuals] Direct fetch HTTP ${res.status} for image [${idx}]`);
                    }
                } catch (nodeFetchErr) {
                    console.warn(`[Gemini Visuals] Direct Node fetch exception for [${idx}]:`, nodeFetchErr.message);
                }
            }

            // Strategy 6: Electron session fetch fallback
            for (const url of candidates) {
                const abort = new AbortController();
                const timer = setTimeout(() => abort.abort(), 35000);
                try {
                    const res = await ses.fetch(url, {
                        credentials: 'include',
                        signal: abort.signal,
                        headers: {
                            'Referer': 'https://flow.google.com/',
                            'Origin': 'https://flow.google.com',
                            'User-Agent': USER_AGENT,
                        }
                    });
                    if (!res.ok) continue;
                    const buf = Buffer.from(await res.arrayBuffer());
                    if (isRealImageBuffer(buf)) {
                        console.log(`[Gemini Visuals] Fetched image [${idx}] via ses.fetch (${buf.length} bytes)`);
                        return buf;
                    }
                } catch (e) {
                    console.warn(`[Gemini Visuals] ses.fetch exception: ${e.message}`);
                } finally {
                    clearTimeout(timer);
                }
            }

            console.error(`[Gemini Visuals] Failed to download picture from: ${u.slice(0, 100)}...`);
            return null;
        }));
    }

    async close(killProc = true) {
        if (this.isRealChrome) {
            try {
                if (this.tabId && this.port) {
                    await new Promise(r => {
                        const req = http.request({ host: '127.0.0.1', port: this.port, path: `/json/close/${this.tabId}`, method: 'GET' }, () => r());
                        req.on('error', () => r());
                        req.end();
                    });
                }
            } catch (_) {}
            try { if (this.ws && this.ws.readyState === WebSocket.OPEN) this.ws.close(); } catch (_) {}
            if (killProc) {
                try { if (this.proc && !this.proc.killed) this.proc.kill(); } catch (_) {}
            }
            return;
        }
        try { if (!this.wc.isDestroyed() && this.wc.debugger.isAttached()) this.wc.debugger.detach(); } catch (e) { /* closing anyway */ }
        try { if (!this.win.isDestroyed()) this.win.destroy(); } catch (e) { /* already gone */ }
        // Google refreshes its cookies while Flow is open: keep the fresh ones for next time
        try { await FlowImageEngine.session().cookies.flushStore(); } catch (e) { /* not fatal */ }
    }

    async getCanvasContextId() {
        await this.dismissGeminiDisclaimer();
        await sleep(1000);
        await this.dismissGeminiDisclaimer();

        // 1. Check if #prompts or #generate-btn is in main document
        const inMain = await this.ev(`!!(document.getElementById('prompts') || document.querySelector('textarea#prompts'))`).catch(() => false);
        if (inMain) {
            this.canvasContextId = null;
            return null;
        }

        // 2. Poll across child contexts / iframes
        for (let attempt = 0; attempt < 25; attempt++) {
            await this.dismissGeminiDisclaimer();
            const mainHas = await this.ev(`!!(document.getElementById('prompts') || document.querySelector('textarea#prompts'))`).catch(() => false);
            if (mainHas) {
                this.canvasContextId = null;
                return null;
            }

            for (const [id, ctx] of this.contexts.entries()) {
                try {
                    const has = await this.ev(`!!(document.getElementById('prompts') || document.querySelector('textarea#prompts'))`, id);
                    if (has) {
                        console.log(`[Gemini Visuals] Found custom app inside execution context ${id} (${ctx.origin || ctx.name || 'frame'})`);
                        this.canvasContextId = id;
                        return id;
                    }
                } catch (_) {}
            }
            await sleep(800);
        }

        return this.canvasContextId;
    }

    /**
     * Throws a clear signed_out error when the page (or the Gemini canvas) was sent to a Google sign-in page.
     * Any other problem while checking is ignored (the poll goes on as before).
     */
    async checkStillSignedIn(ctxId = null) {
        const isSignIn = (u) => /accounts\.google\.com|\/ServiceLogin|\/signin\/|\/v3\/signin|\/AccountChooser/i.test(String(u || ''));
        let top = '';
        try { top = await this.getUrl(); } catch (_) { top = ''; }
        let inner = '';
        if (ctxId) {
            try { inner = await Promise.race([this.ev('location.href', ctxId), sleep(5000).then(() => '')]); } catch (_) { inner = ''; }
        }
        if (isSignIn(top) || isSignIn(inner)) {
            throw new FlowError('signed_out', 'Google account signed out — please reconnect your Google account in Settings.');
        }
    }

    /**
     * ROUND 28 — turn ON Flow's own Character lock (ccToggle) and attach the
     * portrait to the Character 01 / Reference Portrait upload, NOT scImage
     * (which belongs to Visual Style Reference Frame).
     */
    async attachCharacterImage(imagePath, ctxId) {
        try {
            const fs = require('fs');
            if (!imagePath || !fs.existsSync(imagePath)) return false;

            const toggled = await this.ev(`(() => {
                const t = document.getElementById('ccToggle');
                if (!t) return { ok: false, reason: 'ccToggle missing' };
                if (!t.checked) t.click();
                if (!t.checked) {
                    t.checked = true;
                    t.dispatchEvent(new Event('input', { bubbles: true }));
                    t.dispatchEvent(new Event('change', { bubbles: true }));
                }
                return { ok: !!t.checked, checked: !!t.checked };
            })()`, ctxId).catch((e) => ({ ok: false, reason: e.message }));
            if (!toggled.ok) {
                console.warn('[Gemini Visuals] Could not enable Character lock:', toggled.reason || 'toggle stayed off');
                return false;
            }
            await sleep(250);

            const tagged = await this.ev(`(() => {
                const clean = (s) => String(s || '').replace(/\\s+/g, ' ').trim();
                const contextText = (el) => {
                    let node = el, text = '';
                    for (let i = 0; i < 6 && node; i++, node = node.parentElement) {
                        text += ' ' + clean(node.innerText || node.textContent || '');
                    }
                    return text;
                };
                const inputs = [...document.querySelectorAll('input[type=file]')];
                const isCharacter = (i) => {
                    const t = contextText(i);
                    return /character|reference portrait/i.test(t) && !/art direction|style reference/i.test(t);
                };
                const input = inputs.find(isCharacter) ||
                    inputs.find(i => !i.id && /image/i.test(i.accept || '')) ||
                    inputs.find(i => /image/i.test(i.accept || ''));
                if (!input) return false;
                document.querySelectorAll('input[data-vp-character-file="1"]').forEach(x => x.removeAttribute('data-vp-character-file'));
                input.setAttribute('data-vp-character-file', '1');
                return true;
            })()`, ctxId).catch(() => false);
            if (!tagged) return false;

            // The Flow app lives in an isolated blob iframe: DOM.querySelector
            // on the main document cannot see the input, and DOM.requestNode
            // returns 0 there. CDP accepts the Runtime objectId directly.
            const remote = await this.sendCommand('Runtime.evaluate', Object.assign({
                expression: `document.querySelector('input[data-vp-character-file="1"]')`,
                returnByValue: false
            }, ctxId ? { contextId: ctxId } : {}));
            const objectId = remote && remote.result && remote.result.objectId;
            if (!objectId) return false;
            await this.sendCommand('DOM.setFileInputFiles', { objectId, files: [imagePath] });

            const state = await this.ev(`(() => {
                const i = document.querySelector('input[data-vp-character-file="1"]');
                if (!i) return { ok: false };
                i.dispatchEvent(new Event('input', { bubbles: true }));
                i.dispatchEvent(new Event('change', { bubbles: true }));
                const toggle = document.getElementById('ccToggle');
                return {
                    ok: !!(toggle && toggle.checked) && i.files && i.files.length > 0,
                    toggleOn: !!(toggle && toggle.checked),
                    fileCount: i.files ? i.files.length : 0,
                    fileName: i.files && i.files[0] ? i.files[0].name : ''
                };
            })()`, ctxId).catch(() => ({ ok: false }));
            console.log('[Gemini Visuals] Character lock state: ' + JSON.stringify(state));
            return !!state.ok;
        } catch (e) {
            console.warn('[Gemini Visuals] Could not attach character portrait:', e.message);
            return false;
        }
    }

    async generateGeminiChunk(chunkItems, aspectRatio = '16:9', style = '', onProgress = () => {}, onImageReady = () => {}, character = null) {
        const results = {};
        if (!chunkItems || chunkItems.length === 0) return results;

        const ctxId = await this.getCanvasContextId();
        console.log(`[Gemini Visuals] Generating chunk of ${chunkItems.length} scenes in context ${ctxId || 'main'} (Style: ${style ? style.slice(0, 40) + '...' : 'Adaptive'})...`);

        // 1. Set Aspect Ratio
        try {
            await this.ev(`(() => {
                const sel = document.getElementById('aspectRatio');
                if (sel) {
                    const want = ${JSON.stringify(aspectRatio || '16:9')};
                    let matched = false;
                    for (let i = 0; i < sel.options.length; i++) {
                        if (sel.options[i].value === want || sel.options[i].value.includes(want)) {
                            sel.selectedIndex = i;
                            matched = true;
                            break;
                        }
                    }
                    if (!matched) sel.value = want;
                    sel.dispatchEvent(new Event('change', { bubbles: true }));
                    return true;
                }
                return false;
            })()`, ctxId);
        } catch (e) {
            console.warn('[Gemini Visuals] Setting aspect ratio warning:', e.message);
        }

        // 2. Set Visual Style Lock / Consistency Style in Gemini app
        try {
            await this.ev(`(() => {
                const styleInstruction = ${JSON.stringify(String(style || '').trim())};
                const scToggle = document.getElementById('scToggle');
                const scOptions = document.getElementById('scOptionsContainer');
                const scText = document.getElementById('scText');

                const isAdaptive = !styleInstruction || /^(none|no style|adaptive|auto)$/i.test(styleInstruction);

                function setNativeVal(el, val) {
                    if (!el) return;
                    const valueSetter = Object.getOwnPropertyDescriptor(el, 'value') ? Object.getOwnPropertyDescriptor(el, 'value').set : null;
                    const proto = Object.getPrototypeOf(el);
                    const protoSetter = Object.getOwnPropertyDescriptor(proto, 'value') ? Object.getOwnPropertyDescriptor(proto, 'value').set : null;
                    if (protoSetter && valueSetter !== protoSetter) {
                        protoSetter.call(el, val);
                    } else if (valueSetter) {
                        valueSetter.call(el, val);
                    } else {
                        el.value = val;
                    }
                    el.dispatchEvent(new Event('input', { bubbles: true }));
                    el.dispatchEvent(new Event('change', { bubbles: true }));
                }

                if (!isAdaptive && styleInstruction) {
                    // Turn ON Visual Style Lock
                    if (scToggle) {
                        if (!scToggle.checked) {
                            scToggle.click();
                        }
                        if (!scToggle.checked) {
                            scToggle.checked = true;
                            scToggle.dispatchEvent(new Event('input', { bubbles: true }));
                            scToggle.dispatchEvent(new Event('change', { bubbles: true }));
                        }
                    }
                    if (scOptions) {
                        scOptions.classList.remove('hidden', 'opacity-50', 'pointer-events-none');
                        scOptions.style.display = 'block';
                        scOptions.style.opacity = '1';
                        scOptions.style.pointerEvents = 'auto';
                    }
                    if (scText) {
                        setNativeVal(scText, styleInstruction);
                    }
                } else {
                    // Turn OFF Visual Style Lock if Adaptive / None
                    if (scToggle && scToggle.checked) {
                        scToggle.click();
                        if (scToggle.checked) {
                            scToggle.checked = false;
                            scToggle.dispatchEvent(new Event('change', { bubbles: true }));
                        }
                    }
                    if (scText) {
                        setNativeVal(scText, '');
                    }
                }
                return true;
            })()`, ctxId);
        } catch (e) {
            console.warn('[Gemini Visuals] Setting style lock warning:', e.message);
        }

        await sleep(350);

        // 3. Put Prompts (1 line = 1 scene, clean scene prompts without style suffixes)
        const cleanPrompt = (raw) => {
            let p = String(raw || '').replace(/\r?\n/g, ' ').trim();
            p = p.replace(/^[^,.:;]+?\bstyle\b\s*[,.:;]?\s*/gi, '');
            p = p.replace(/^[^,.:;]+?\baesthetic\b\s*[,.:;]?\s*/gi, '');
            p = p.replace(/^(?:Ink Explainer|1Pencil Sketch|Pencil Sketch|Cinematic Photo|Documentary|Marker Sketch|Oil Painting|Watercolor|sticky)\b(?:\s+style)?\s*[,.:;]?\s*/gi, '');
            p = p.replace(/(?:,\s*)?(?:Visual\s+)?style(?:\s+instruction)?\s*:\s*[^,.]+/gi, '');
            p = p.replace(/(?:,\s*)?\b(?:Ink Explainer|1Pencil Sketch|Marker Sketch|Oil Painting|Watercolor|sticky)(?:\s+style)?\b/gi, '');
            p = p.replace(/^[,.\s]+/, '').replace(/[,.\s]+$/, '').trim();
            return p;
        };

        let promptLines = chunkItems.map(it => cleanPrompt(it.prompt));
        if (character && character.prompt) {
            // ROUND 43: the same attachment path can carry a general visual
            // reference (competitor contact sheet), not only a face portrait.
            const label = character.label || 'Character lock';
            const line = label + ' — ' + String(character.prompt).trim() + '. ';
            promptLines = promptLines.map(p => p.toLowerCase().startsWith(label.toLowerCase())
                ? p : line + p);
        }
        if (character && character.imagePath && character.prompt) {
            const instruction = character.instruction
                || 'Use the uploaded reference portrait for the same face and clothing.';
            promptLines = promptLines.map(p => p + ' ' + instruction);
        }
        // ROUND 28: Flow's style-lock field is not always honoured by the model.
        // Carry the same visual direction inside the prompt as well, so the
        // selected preset is applied even when the heavy UI toggle is ignored.
        const styleDirection = String(style || '').replace(/\s+/g, ' ').trim();
        if (styleDirection && !/^(none|no style|adaptive|auto)$/i.test(styleDirection)) {
            promptLines = promptLines.map(p => /visual direction:/i.test(p)
                ? p : p + ' Visual direction: ' + styleDirection + '.');
        }
        const combinedText = promptLines.join('\n');

        const putSuccess = await this.ev(`(() => {
            const ta = document.getElementById('prompts');
            if (!ta) return false;
            const valueSetter = Object.getOwnPropertyDescriptor(ta, 'value') ? Object.getOwnPropertyDescriptor(ta, 'value').set : null;
            const proto = Object.getPrototypeOf(ta);
            const protoSetter = Object.getOwnPropertyDescriptor(proto, 'value') ? Object.getOwnPropertyDescriptor(proto, 'value').set : null;
            if (protoSetter && valueSetter !== protoSetter) {
                protoSetter.call(ta, ${JSON.stringify(combinedText)});
            } else if (valueSetter) {
                valueSetter.call(ta, ${JSON.stringify(combinedText)});
            } else {
                ta.value = ${JSON.stringify(combinedText)};
            }
            ta.dispatchEvent(new Event('input', { bubbles: true }));
            ta.dispatchEvent(new Event('change', { bubbles: true }));
            return true;
        })()`, ctxId).catch(() => false);

        if (!putSuccess) {
            throw new Error('Gemini Visual Studio: could not find #prompts textarea to paste prompts.');
        }

        await sleep(500);

        // 2b. Character lock reference portrait (optional, best effort)
        if (character && character.imagePath) {
            await this.attachCharacterImage(character.imagePath, ctxId);
            await sleep(600);
        }

        // 3. Click "Generate Visuals" button
        const clicked = await this.ev(`(() => {
            const btn = document.getElementById('generate-btn') ||
                        document.querySelector('button#generate-btn') ||
                        Array.from(document.querySelectorAll('button')).find(b => (b.innerText || '').includes('Generate Visuals'));
            if (btn && !btn.disabled) {
                btn.click();
                return true;
            }
            return false;
        })()`, ctxId).catch(() => false);

        if (!clicked) {
            throw new Error('Gemini Visual Studio: #generate-btn was not clickable or disabled.');
        }

        console.log(`[Gemini Visuals] Prompt batch dispatched! Waiting for ${chunkItems.length} scenes to render...`);

        // 4. Poll for rendered cards in #image-grid
        const startTime = Date.now();
        const timeoutMs = 8 * 60 * 1000; // Allow 8 minutes for large batches
        const completedIndices = new Set();
        let consecutiveDonePasses = 0;
        let pollRound = 0;

        while (completedIndices.size < chunkItems.length && (Date.now() - startTime) < timeoutMs) {
            pollRound++;
            // Every ~10s: give Pause/Cancel a chance (the progress callback throws STOPPED) and fail fast
            // when Google signed the account out instead of waiting the full 8 minutes
            if (pollRound % 5 === 0) {
                onProgress(completedIndices.size, chunkItems.length, `Rendered scene ${completedIndices.size} of ${chunkItems.length}...`);
                await this.checkStillSignedIn(ctxId);
            }
            // Extract all image cards currently rendered in the DOM
            const readyCards = await this.ev(`(() => {
                const cards = document.querySelectorAll('#image-grid .image-card-group');
                const out = [];
                for (let i = 0; i < cards.length; i++) {
                    const card = cards[i];
                    const idxAttr = card.getAttribute('data-global-index');
                    const idx = idxAttr !== null ? parseInt(idxAttr, 10) : i;
                    const img = card.querySelector('img');
                    const dl = card.querySelector('a.download-link');
                    const src = (img && img.src) || (dl && dl.href) || '';
                    if (src && !src.includes('placeholder') && (src.startsWith('blob:') || src.startsWith('http') || src.startsWith('data:'))) {
                        out.push({ index: idx, domIndex: i, src });
                    }
                }
                return { totalCards: cards.length, ready: out };
            })()`, ctxId).catch(() => ({ totalCards: 0, ready: [] }));

            const totalDomCards = readyCards.totalCards || 0;
            const cardList = readyCards.ready || [];

            // Process ready cards
            for (const itemCard of cardList) {
                // Determine target scene index: use data-global-index or fallback to domIndex
                let idx = itemCard.index;
                if (idx < 0 || idx >= chunkItems.length) {
                    idx = itemCard.domIndex;
                }

                if (idx >= 0 && idx < chunkItems.length && !completedIndices.has(idx)) {
                    const targetItem = chunkItems[idx];
                    try {
                        const base64Data = await this.ev(`(async () => {
                            try {
                                const res = await fetch(${JSON.stringify(itemCard.src)});
                                const blob = await res.blob();
                                return new Promise((resolve, reject) => {
                                    const r = new FileReader();
                                    r.onloadend = () => resolve(r.result);
                                    r.onerror = reject;
                                    r.readAsDataURL(blob);
                                });
                            } catch (e) {
                                return null;
                            }
                        })()`, ctxId);

                        if (base64Data && base64Data.includes(',')) {
                            const buf = Buffer.from(base64Data.split(',')[1], 'base64');
                            if (buf.length > 1000 && isRealImageBuffer(buf)) {
                                const outPath = targetItem.outPath.endsWith('.png') ? targetItem.outPath : (targetItem.outPath + '.png');
                                fs.mkdirSync(path.dirname(outPath), { recursive: true });
                                fs.writeFileSync(outPath, buf);

                                if (fs.existsSync(outPath) && fs.statSync(outPath).size > 1000) {
                                    results[targetItem.key] = { path: outPath };
                                    completedIndices.add(idx);
                                    consecutiveDonePasses = 0; // reset drain passes
                                    console.log(`[Gemini Visuals] Scene ${idx + 1}/${chunkItems.length} saved: ${outPath} (${buf.length} bytes)`);
                                    if (typeof onImageReady === 'function') {
                                        onImageReady(targetItem.key, outPath);
                                    }
                                    onProgress(completedIndices.size, chunkItems.length, `Rendered scene ${completedIndices.size} of ${chunkItems.length}...`);
                                }
                            }
                        }
                    } catch (fetchErr) {
                        // Pause/Cancel (thrown by the progress callbacks) and sign-out must reach the job
                        if (fetchErr && (fetchErr.code === 'STOPPED' || fetchErr.code === 'HALTED' || fetchErr.code === 'signed_out')) throw fetchErr;
                        console.warn(`[Gemini Visuals] Failed to extract image ${idx}:`, fetchErr.message);
                    }
                }
            }

            if (completedIndices.size >= chunkItems.length) {
                console.log(`[Gemini Visuals] All ${chunkItems.length} scenes rendered and verified!`);
                break;
            }

            // Check if Gemini finished processing on page
            const isDone = await this.ev(`(() => {
                const stopBtn = document.getElementById('stop-btn');
                const genBtn = document.getElementById('generate-btn');
                const isStopVisible = stopBtn && !stopBtn.classList.contains('hidden') && stopBtn.style.display !== 'none';
                return !isStopVisible && genBtn && !genBtn.disabled;
            })()`, ctxId).catch(() => false);

            if (isDone) {
                consecutiveDonePasses++;
                // If done, ensure we give multiple passes to drain all cards from the DOM
                if (consecutiveDonePasses >= 4 && (totalDomCards <= completedIndices.size || cardList.length <= completedIndices.size)) {
                    console.log(`[Gemini Visuals] Generation completed on page. Drained ${completedIndices.size}/${chunkItems.length} scenes.`);
                    break;
                }
            } else {
                consecutiveDonePasses = 0;
            }

            await sleep(2000);
        }

        return results;
    }
}

class FlowImageEngine {
    static lock = Promise.resolve();
    static statusCache = null;
    static sessionReady = false;
    static sessionReadyPartition = null;   // track which partition was initialized
    static isUserPersonalAccount = false;
    static currentPoolAccount = null;

    static session() {
        let partition = PARTITION;
        try {
            const FlowAccountManager = require('./flowAccountManager');
            partition = FlowAccountManager.getActivePartition();
        } catch (_) {}

        if (!session || typeof session.fromPartition !== 'function') {
            return {
                cookies: { get: async () => [], set: async () => {}, flushStore: async () => {} },
                clearStorageData: async () => {}
            };
        }

        const ses = session.fromPartition(partition);

        // Re-initialize if partition changed or not yet set up
        if (!FlowImageEngine.sessionReady || FlowImageEngine.sessionReadyPartition !== partition) {
            FlowImageEngine.sessionReady = true;
            FlowImageEngine.sessionReadyPartition = partition;
            // Block only analytics/ads — NOT images or media (we need generated images to actually load!)
            ses.webRequest.onBeforeRequest({ urls: ['*://*/*'] }, (details, cb) => {
                cb({ cancel: BLOCKED.test(details.url) });
            });
            // Set a realistic Chrome user-agent so Google doesn't detect Electron
            ses.setUserAgent(USER_AGENT);
            // No permission prompts (notifications, microphone...) and no save dialogs from the hidden window
            ses.setPermissionRequestHandler((wc, permission, cb) => cb(false));
            ses.on('will-download', (event) => event.preventDefault());
        }
        return ses;
    }

    /** One Flow window at a time (status checks and image runs share the same account) */
    static exclusive(fn) {
        const run = FlowImageEngine.lock.then(fn, fn);
        FlowImageEngine.lock = run.catch(() => {});
        return run;
    }

    /**
     * Cookies pasted by the user: a cookie export (JSON from Cookie-Editor/EditThisCookie, Netscape cookies.txt)
     * or a raw "name=value; ..." header. Only Google cookies are kept.
     */
    static parseCookies(raw) {
        const text = String(raw || '').trim();
        const out = [];
        if (!text) return out;
        if (text.startsWith('[') || text.startsWith('{')) {
            try {
                let parsed = JSON.parse(text);
                if (!Array.isArray(parsed)) parsed = parsed.cookies || [];
                for (const c of parsed) {
                    if (!c || !c.name || c.value === undefined) continue;
                    const ss = String(c.sameSite || '').toLowerCase();
                    out.push({
                        name: String(c.name), value: String(c.value), domain: c.domain || '.google.com', path: c.path || '/',
                        expires: Math.floor(Number(c.expirationDate || c.expires) || 0), httpOnly: !!c.httpOnly,
                        secure: c.secure === undefined ? true : !!c.secure,
                        sameSite: ss === 'strict' ? 'strict' : ss === 'lax' ? 'lax' : (ss === 'none' || ss === 'no_restriction') ? 'no_restriction' : 'unspecified',
                    });
                }
            } catch (e) { /* not JSON: try the other formats */ }
        }
        if (!out.length) {
            for (const line of text.split(/\r?\n/)) {
                let l = line.trim();
                let httpOnly = false;
                if (!l) continue;
                if (l.startsWith('#HttpOnly_')) { httpOnly = true; l = l.slice(10); } else if (l.startsWith('#')) continue;
                const p = l.split('\t');
                if (p.length < 7) continue;
                out.push({ domain: p[0], path: p[2] || '/', secure: p[3].toUpperCase() === 'TRUE', expires: Math.floor(Number(p[4]) || 0), name: p[5], value: p.slice(6).join('\t').trim(), httpOnly, sameSite: 'unspecified' });
            }
        }
        if (!out.length && text.includes('=')) {
            for (const part of text.replace(/^cookie:\s*/i, '').split(';')) {
                const eq = part.indexOf('=');
                if (eq > 0) out.push({ name: part.slice(0, eq).trim(), value: part.slice(eq + 1).trim(), domain: '.google.com', path: '/', secure: true, httpOnly: false, expires: 0, sameSite: 'unspecified' });
            }
        }
        return out.filter((c) => c.name && /(^|\.)(google\.com|google\.[a-z]{2,3}|google\.com\.[a-z]{2}|labs\.google)$/i.test(String(c.domain).replace(/^\./, '')));
    }

    static async setCookies(cookies) {
        const ses = FlowImageEngine.session();
        let saved = 0;
        for (const c of cookies) {
            const rawDomain = String(c.domain || '.google.com').trim();
            const host = rawDomain.replace(/^\./, '') || 'google.com';
            const details = { url: `https://${host}${c.path || '/'}`, name: c.name, value: c.value, path: c.path || '/', secure: c.secure !== false, httpOnly: !!c.httpOnly };
            if (!c.name.startsWith('__Host-')) details.domain = rawDomain;
            if (c.expires > 0) details.expirationDate = c.expires;
            else details.expirationDate = Math.floor(Date.now() / 1000) + 180 * 86400;
            if (c.sameSite && c.sameSite !== 'unspecified') details.sameSite = c.sameSite;
            try { await ses.cookies.set(details); saved++; } catch (e) { /* one odd cookie does not stop the rest */ }
        }
        await ses.cookies.flushStore().catch(() => {});
        return saved;
    }

    /**
     * Pick a working account before drawing.
     * Prefers shared admin pool if enabled, UNLESS user has added connected personal Flow accounts.
     */
    static async ensureSessionReady() {
        // 1. If user has connected Flow account(s) via real Chrome profile, ALWAYS use it!
        try {
            const FlowAccountManager = require('./flowAccountManager');
            const flowAccs = FlowAccountManager.listAccounts();
            if (flowAccs.length > 0) {
                const activeAcc = FlowAccountManager.getActiveAccount();
                if (activeAcc && activeAcc.profileDir && fs.existsSync(activeAcc.profileDir)) {
                    console.log(`[Gemini Visuals] Prioritizing connected real Chrome account profile: ${activeAcc.email || activeAcc.id}`);
                    FlowImageEngine.isUserPersonalAccount = true;
                    FlowImageEngine.currentPoolAccount = null;
                    return true;
                }
                const ses = FlowImageEngine.session();
                const cookies = await ses.cookies.get({ domain: 'google.com' }).catch(() => []);
                if (cookies.some((c) => /^(SID|__Secure-1PSID|SSID)$/.test(c.name))) {
                    console.log(`[Gemini Visuals] Using user's connected account partition (${cookies.length} cookies found)`);
                    FlowImageEngine.isUserPersonalAccount = true;
                    FlowImageEngine.currentPoolAccount = null;
                    return true;
                }
            }
        } catch (_) {}

        if (FlowImageEngine.isUserPersonalAccount) {
            const ses = FlowImageEngine.session();
            const cookies = await ses.cookies.get({ domain: 'google.com' }).catch(() => []);
            if (cookies.some((c) => /^(SID|__Secure-1PSID)$/.test(c.name))) return true;
        }

        try {
            const apiClient = require('./apiClient');
            const poolStatus = await apiClient.postJson('/api/flow_pool.php?action=status', {}, 10000).catch(() => null);
            const poolEnabled = !poolStatus || poolStatus.pool_enabled !== false;

            if (poolEnabled) {
                const res = await apiClient.getFlowAccount();
                if (res && res.ok && res.account && res.account.cookies) {
                    FlowImageEngine.currentPoolAccount = res.account;
                    const cookies = FlowImageEngine.parseCookies(res.account.cookies);
                    if (cookies.length) {
                        await FlowImageEngine.session().clearStorageData({ storages: ['cookies'] }).catch(() => {});
                        await FlowImageEngine.setCookies(cookies);
                        return true;
                    }
                }
            }

            // Fallback: check if local cookies already exist
            const ses = FlowImageEngine.session();
            const cookies = await ses.cookies.get({ domain: 'google.com' }).catch(() => []);
            if (cookies.some((c) => /^(SID|__Secure-1PSID)$/.test(c.name))) {
                return true;
            }

            throw new FlowError(
                'signed_out',
                poolEnabled
                    ? 'All shared Google Flow accounts have reached their daily limit for now. Please connect your own Google Flow account to continue generating AI images.'
                    : 'Google Flow is not connected yet. Open "Google Flow account" and connect your cookies.'
            );
        } catch (err) {
            if (err instanceof FlowError) throw err;
            const ses = FlowImageEngine.session();
            const cookies = await ses.cookies.get({ domain: 'google.com' }).catch(() => []);
            if (cookies.some((c) => /^(SID|__Secure-1PSID)$/.test(c.name))) return true;
            throw new FlowError('signed_out', err.message || SIGNED_OUT_MESSAGE);
        }
    }

    static async rotatePoolAccount(reason = 'limit_reached', errorMsg = null) {
        if (!FlowImageEngine.currentPoolAccount) return false;
        try {
            const apiClient = require('./apiClient');
            await apiClient.reportFlowAccount(FlowImageEngine.currentPoolAccount.id, reason, errorMsg || 'Account rotated');
        } catch (e) {}
        FlowImageEngine.currentPoolAccount = null;
        FlowImageEngine.statusCache = null;
        try {
            await FlowImageEngine.session().clearStorageData({ storages: ['cookies'] }).catch(() => {});
        } catch (e) {}

        try {
            const apiClient = require('./apiClient');
            const res = await apiClient.getFlowAccount();
            if (res && res.ok && res.account && res.account.cookies) {
                FlowImageEngine.currentPoolAccount = res.account;
                const cookies = FlowImageEngine.parseCookies(res.account.cookies);
                if (cookies.length) {
                    await FlowImageEngine.setCookies(cookies);
                    return true;
                }
            }
        } catch (e) {}
        return false;
    }

    /**
     * Save pasted cookies and check that Flow signs in with them
     * @returns {Promise<{ ok: boolean, email?: string, name?: string, message: string }>}
     */
    static async connect(raw) {
        const cookies = FlowImageEngine.parseCookies(raw);
        if (!cookies.length) return { ok: false, message: 'No Google cookies found in what you pasted. Export the cookies while you are on flow.google.com and paste the whole export.' };
        if (!cookies.some((c) => /^(SID|__Secure-1PSID|__Secure-3PSID)$/.test(c.name))) {
            return { ok: false, message: "These cookies do not include Google's sign-in cookies (SID / __Secure-1PSID). Export ALL cookies for google.com while signed in, then paste again." };
        }
        return FlowImageEngine.exclusive(async () => {
            await FlowImageEngine.session().clearStorageData({ storages: ['cookies'] }).catch(() => {});
            const saved = await FlowImageEngine.setCookies(cookies);
            FlowImageEngine.isUserPersonalAccount = true;
            FlowImageEngine.currentPoolAccount = null;
            FlowImageEngine.statusCache = null;
            const status = await FlowImageEngine.checkNow();
            return status.connected
                ? { ok: true, email: status.email, name: status.name, message: `Connected${status.email ? ' as ' + status.email : ''} (${saved} cookies saved).` }
                : { ok: false, message: status.message };
        });
    }

    static async disconnect() {
        return FlowImageEngine.exclusive(async () => {
            await FlowImageEngine.session().clearStorageData().catch(() => {});
            FlowImageEngine.isUserPersonalAccount = false;
            FlowImageEngine.currentPoolAccount = null;
            FlowImageEngine.statusCache = null;
            return { ok: true };
        });
    }

    /** Whether Flow is signed in (cached for two minutes; opens Flow briefly when it has to check) */
    static async status(force = false) {
        if (!force && FlowImageEngine.statusCache && Date.now() - FlowImageEngine.statusCache.at < STATUS_CACHE_MS) return FlowImageEngine.statusCache.value;

        // 1. Check user's connected Google accounts first
        try {
            const FlowAccountManager = require('./flowAccountManager');
            const flowAccs = FlowAccountManager.listAccounts();
            if (flowAccs.length > 0) {
                const active = FlowAccountManager.getActiveAccount();
                if (active) {
                    const profileExists = active.profileDir && fs.existsSync(active.profileDir);
                    const hasCookies = active.cookiesCount && active.cookiesCount > 0;
                    if (profileExists || hasCookies || active.active) {
                        const emailLabel = active.email || 'Google Account';
                        const value = {
                            connected: true,
                            is_pool: false,
                            email: emailLabel,
                            name: active.name || '',
                            accountsCount: flowAccs.length,
                            message: `Connected as ${emailLabel}. Visuals ready.`
                        };
                        FlowImageEngine.statusCache = { at: Date.now(), value };
                        return value;
                    }
                }
            }
        } catch (_) {}

        // 2. If user explicitly provided their own personal cookies, check that
        if (FlowImageEngine.isUserPersonalAccount) {
            const ses = FlowImageEngine.session();
            const cookies = await ses.cookies.get({ domain: 'google.com' }).catch(() => []);
            if (cookies.some((c) => /^(SID|__Secure-1PSID)$/.test(c.name))) {
                return FlowImageEngine.exclusive(() => FlowImageEngine.checkNow());
            }
        }

        // 3. Check if shared admin pool is enabled and has available accounts
        try {
            const apiClient = require('./apiClient');
            const poolRes = await apiClient.postJson('/api/flow_pool.php?action=status', {}, 10000).catch(() => null);
            const poolEnabled = !poolRes || poolRes.pool_enabled !== false;

            if (poolEnabled && poolRes && poolRes.pool_available) {
                const value = {
                    connected: true,
                    is_pool: true,
                    pool_enabled: true,
                    ready_count: poolRes.ready || 1,
                    email: 'Shared Account Pool',
                    name: 'Google Account Pool',
                    message: `Shared Google accounts ready (${poolRes.ready} active in pool).`
                };
                FlowImageEngine.statusCache = { at: Date.now(), value };
                return value;
            } else if (poolEnabled && poolRes && poolRes.has_pool && !poolRes.pool_available) {
                const ses = FlowImageEngine.session();
                const cookies = await ses.cookies.get({ domain: 'google.com' }).catch(() => []);
                if (cookies.some((c) => /^(SID|__Secure-1PSID)$/.test(c.name))) {
                    return FlowImageEngine.exclusive(() => FlowImageEngine.checkNow());
                }
                const value = {
                    connected: false,
                    is_pool: true,
                    pool_enabled: true,
                    exhausted: true,
                    message: 'All shared Google accounts have reached their daily limit. Connect your own account to continue.'
                };
                FlowImageEngine.statusCache = { at: Date.now(), value };
                return value;
            }
        } catch (e) {}

        const ses = FlowImageEngine.session();
        const cookies = await ses.cookies.get({ domain: 'google.com' }).catch(() => []);
        if (cookies.some((c) => /^(SID|__Secure-1PSID)$/.test(c.name))) {
            return FlowImageEngine.exclusive(() => FlowImageEngine.checkNow());
        }
        return { connected: false, is_pool: false, pool_enabled: false, message: 'Please connect your Google account in Settings to generate AI visuals.' };
    }

    static async checkNow() {
        const page = await FlowPage.open();
        try {
            const account = await page.ensureSignedIn();
            const value = { connected: true, is_pool: false, email: account.email, name: account.name, message: 'Google Account is connected.' };
            FlowImageEngine.statusCache = { at: Date.now(), value };
            return value;
        } catch (err) {
            const value = { connected: false, is_pool: false, message: err.message || 'Please connect your Google account in Settings to generate AI visuals.' };
            FlowImageEngine.statusCache = { at: Date.now(), value };
            return value;
        } finally {
            await page.close();
        }
    }

    /** Scene prompt + the preset's style instruction, as one line (Flow's box takes one paragraph) */
    static composePrompt(prompt, style) {
        const p = String(prompt || '').replace(/\s+/g, ' ').trim().replace(/[.\s]*$/, '.');
        const s = String(style || '').replace(/\s+/g, ' ').trim();
        if (!s || /^(none|no style|adaptive|auto)$/i.test(s)) {
            return p.slice(0, 1800);
        }
        return `${p} Style: ${s}`.slice(0, 1800);
    }

    /**
     * Make one picture per item and save it
     * @param {Array<{ key: string|number, prompt: string, outPath: string }>} items  outPath without extension
     * @param {{ aspectRatio?: string, style?: string, onProgress?: (done, total, message) => void }} opts
     * @returns {Promise<Object>} key -> { path } or { error }
     */
    static async generate(items, opts = {}) {
        const { aspectRatio = '16:9', style = '', character = null, onProgress = () => {} } = opts;
        const results = {};
        if (!items || !items.length) return results;

        return FlowImageEngine.exclusive(async () => {
            await FlowImageEngine.ensureSessionReady();
            let page = await FlowPage.open();
            try {
                onProgress(0, items.length, 'Opening Gemini Visual Studio...');
                try {
                    await page.ensureSignedIn();
                } catch (signErr) {
                    if (signErr.code === 'signed_out') {
                        throw new FlowError('flow_cookies_needed', 'Please connect your Google account in Settings to generate AI visuals.');
                    }
                    throw signErr;
                }

                let done = 0;
                const CHUNK_SIZE = 100; // Batch up to 100 prompts at once as requested by user

                for (let chunkStart = 0; chunkStart < items.length; chunkStart += CHUNK_SIZE) {
                    const chunkItems = items.slice(chunkStart, chunkStart + CHUNK_SIZE);
                    console.log(`[Gemini Visuals] Starting batch ${Math.floor(chunkStart / CHUNK_SIZE) + 1} (${chunkItems.length} scenes, range ${chunkStart}..${chunkStart + chunkItems.length - 1})...`);

                    if (chunkStart > 0) {
                        await page.goto(GEMINI_APP_URL);
                        await sleep(2000);
                        await page.getCanvasContextId();
                    }

                    // Earlier chunks' pictures + this chunk's count (each picture counted once)
                    const doneBefore = done;
                    const chunkRes = await page.generateGeminiChunk(
                        chunkItems,
                        aspectRatio,
                        style,
                        (chunkDone, chunkTotal, msg) => {
                            const totalDone = doneBefore + chunkDone;
                            onProgress(totalDone, items.length, `Gemini Visuals: ${totalDone} of ${items.length} scenes ready...`);
                        },
                        (key, filePath) => {
                            if (typeof opts.onImageReady === 'function') {
                                opts.onImageReady(key, filePath);
                            }
                        },
                        character
                    );

                    Object.assign(results, chunkRes);
                    done = doneBefore + Object.values(chunkRes).filter(r => r && r.path).length;
                }

                // Any missing keys get error
                for (const it of items) {
                    if (!results[it.key]) {
                        results[it.key] = { error: 'Gemini visual did not complete in time' };
                    }
                }

                return results;
            } finally {
                await page.close(true).catch(() => {});
            }
        });
    }
}

FlowPage.isRealImageBuffer = isRealImageBuffer;
FlowImageEngine.isRealImageBuffer = isRealImageBuffer;
FlowImageEngine.FlowError = FlowError;
FlowImageEngine.FlowPage = FlowPage;   // for diagnostics
module.exports = FlowImageEngine;
