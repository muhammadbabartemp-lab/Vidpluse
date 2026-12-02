/**
 * VidPulse AI Desktop - Image Studio manual start (main process)
 * =================================================================
 * What the Image Studio really is: the app opens the Gemini shared app
 * (https://share.gemini.google/FqON9usC3nTx -> gemini.google.com/share/...) in a
 * real Chrome window that uses the Google account connected in Settings, then
 * src/engine/flowImageEngine.js drives it over the DevTools protocol:
 *   set aspect ratio -> set Visual Style Lock -> paste the scene prompts into
 *   #prompts -> CLICK #generate-btn (auto-start) -> collect the pictures.
 *
 * Problem: that click comes half a second after the prompts are pasted, so the
 * batch is already rendering before the user can set Character Lock /
 * Visual Style Lock.
 *
 * Fix (lives in ota/, which quick updates never replace, and wraps the app's
 * own engine instead of changing any app file):
 *   - ONLY the "click Generate" step is replaced. The Chrome window is brought
 *     to the front and the job waits until the user starts the batch - either
 *     with the page's own Generate button or with the injected
 *     "Start Rendering" button (which presses the page's own #generate-btn).
 *   - Everything else (aspect ratio, style lock, prompt paste, picture
 *     collection, retries, sign-in checks, Pause/Cancel) is the app's own code.
 *   - If the window is closed, or Start is not clicked in time, the job is
 *     PAUSED (like Pause) so nothing is lost; Resume tries again.
 *
 * If a future app version changes the click step so it is no longer
 * recognised, the app's original behaviour simply runs unchanged.
 */
'use strict';

const Module = require('module');
const http = require('http');

const POLL_MS = 500;            // how often the page is asked "did the user start?"
const HEARTBEAT_EVERY = 5;      // polls between progress updates (~2.5s) - keeps Pause/Cancel live
const SIGNIN_CHECK_EVERY = 20;  // polls between Google sign-in checks (~10s), as the app does
const MOUNT_EVERY = 3;          // polls between re-adding the Start button if the page removed it
const MAX_WAIT_MS = 30 * 60 * 1000;
const DEAD_POLLS = 6;           // consecutive unanswered polls before the page counts as gone

const WAIT_MESSAGE = 'Waiting for you: in the Image Studio Chrome window set Character Lock / Visual Style Lock, then click Start Rendering';

/** The one expression the app uses to auto-click Generate */
function isAutoGenerateClick(expression) {
    if (typeof expression !== 'string') return false;
    return /getElementById\(\s*['"]generate-btn['"]\s*\)/.test(expression) &&
        /\.click\(\)/.test(expression) &&
        !/stop-btn/.test(expression);
}

/** Floating Start button inside the Image Studio app; presses the page's own #generate-btn */
const MOUNT_SCRIPT = `(() => {
    if (document.getElementById('vp-start-rendering')) return false;
    var box = document.createElement('div');
    box.id = 'vp-start-rendering';
    box.style.cssText = 'position:fixed;right:18px;bottom:18px;z-index:2147483647;' +
        'display:flex;flex-direction:column;align-items:flex-end;gap:6px;' +
        'font-family:system-ui,Segoe UI,Arial,sans-serif;text-align:right;';
    var tip = document.createElement('div');
    tip.textContent = 'Scene prompts are loaded. Set Character Lock / Visual Style Lock first, then start.';
    tip.style.cssText = 'background:rgba(11,14,23,.9);color:#fff;font-size:12px;line-height:1.4;' +
        'padding:8px 11px;border-radius:8px;max-width:300px;box-shadow:0 2px 10px rgba(0,0,0,.35);';
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = '\\u25B6 Start Rendering';
    btn.style.cssText = 'background:#BEFF00;color:#0B0E17;border:none;border-radius:8px;' +
        'padding:12px 22px;font-size:15px;font-weight:700;cursor:pointer;' +
        'box-shadow:0 4px 18px rgba(0,0,0,.4);';
    btn.addEventListener('click', function () {
        var gen = document.getElementById('generate-btn');
        if (!gen || gen.disabled) {
            var old = btn.textContent;
            btn.textContent = 'Not ready yet \\u2026';
            setTimeout(function () { btn.textContent = old; }, 1500);
            return;
        }
        window.__vpStartRenderingClicked = true;
        gen.click();
    });
    box.appendChild(tip);
    box.appendChild(btn);
    (document.body || document.documentElement).appendChild(box);
    return true;
})()`;

const REMOVE_SCRIPT = `(() => {
    window.__vpStartRenderingClicked = false;
    var box = document.getElementById('vp-start-rendering');
    if (box) box.remove();
    return true;
})()`;

const STATE_SCRIPT = `(() => {
    var stopBtn = document.getElementById('stop-btn');
    var text = '';
    try { text = (document.body && document.body.innerText) || ''; } catch (e) {}
    var running = !!(stopBtn && !stopBtn.classList.contains('hidden') && stopBtn.style.display !== 'none') ||
        /Rendering\\s*\\(/.test(text);
    var cards = document.querySelectorAll('#image-grid .image-card-group').length;
    return {
        clicked: window.__vpStartRenderingClicked === true,
        running: running,
        cards: cards,
        prompts: !!document.getElementById('prompts')
    };
})()`;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** A job-level pause: the app treats code 'STOPPED' exactly like pressing Pause */
function pausedError(message) {
    const err = new Error(message);
    err.code = 'STOPPED';
    return err;
}

/** Un-minimize and focus the Chrome window that shows the Image Studio */
async function bringToFront(page) {
    try {
        const win = await page.sendCommand('Browser.getWindowForTarget');
        if (win && typeof win.windowId === 'number') {
            await page.sendCommand('Browser.setWindowBounds', { windowId: win.windowId, bounds: { windowState: 'normal' } });
        }
    } catch (e) { /* window already normal, or browser without the Browser domain */ }
    try { await page.sendCommand('Page.bringToFront'); } catch (e) { /* not fatal */ }
    // Older builds: the HTTP endpoint does the same thing
    try {
        if (page.port && page.tabId) {
            await new Promise((resolve) => {
                const req = http.request({ host: '127.0.0.1', port: page.port, path: `/json/activate/${page.tabId}`, method: 'GET' }, (res) => {
                    res.resume();
                    res.on('end', resolve);
                });
                req.on('error', resolve);
                req.setTimeout(3000, () => { req.destroy(); resolve(); });
                req.end();
            });
        }
    } catch (e) { /* not fatal */ }
}

/**
 * Runs in place of the app's "click Generate" step.
 * @returns {Promise<boolean>} true once the batch has been started by the user
 *   (the app then continues with its own picture collection)
 */
async function waitForManualStart(page, ev, contextId, args) {
    const chunkItems = Array.isArray(args[0]) ? args[0] : [];
    const onProgress = typeof args[3] === 'function' ? args[3] : null;

    const heartbeat = () => {
        if (onProgress) onProgress(0, chunkItems.length, WAIT_MESSAGE); // throws STOPPED on Pause/Cancel
    };

    await bringToFront(page);
    await ev.call(page, MOUNT_SCRIPT, contextId).catch(() => {});
    console.log(`[ImageStudio] Prompts for ${chunkItems.length} scene(s) are pasted. NOT auto-started - waiting for the user to click Start Rendering.`);
    heartbeat();

    const startedAt = Date.now();
    let poll = 0;
    let dead = 0;
    try {
        while (true) {
            if (Date.now() - startedAt > MAX_WAIT_MS) {
                throw pausedError('Image Studio: "Start Rendering" was not clicked within 30 minutes, so the job was paused. Press Resume to try again.');
            }
            if (!page.ws || page.ws.readyState !== 1) {
                throw pausedError('Image Studio: the Chrome window was closed before "Start Rendering" was clicked, so the job was paused. Press Resume to try again.');
            }

            const state = await ev.call(page, STATE_SCRIPT, contextId).catch(() => null);
            if (!state || typeof state !== 'object') {
                dead++;
                if (dead >= DEAD_POLLS) {
                    throw pausedError('Image Studio: the page stopped responding before "Start Rendering" was clicked, so the job was paused. Press Resume to try again.');
                }
                await sleep(POLL_MS);
                continue;
            }
            dead = 0;

            if (state.clicked || state.running || state.cards > 0) {
                if (!state.clicked && !state.running && poll === 0) {
                    console.warn('[ImageStudio] The page was already rendering when the prompts arrived; continuing with that render.');
                }
                console.log(`[ImageStudio] Batch started by the user (button: ${state.clicked ? 'yes' : 'page control'}). Handing over to the app's picture collection.`);
                return true;
            }

            if (poll % MOUNT_EVERY === 0) await ev.call(page, MOUNT_SCRIPT, contextId).catch(() => {});
            poll++;
            if (poll % HEARTBEAT_EVERY === 0) heartbeat();
            if (poll % SIGNIN_CHECK_EVERY === 0 && typeof page.checkStillSignedIn === 'function') {
                await page.checkStillSignedIn(contextId); // throws signed_out if Google signed the account out
            }
            await sleep(POLL_MS);
        }
    } finally {
        await ev.call(page, REMOVE_SCRIPT, contextId).catch(() => {});
    }
}

/**
 * ROUND 26: when a Google Flow account is connected the user asked for the
 * batch to start immediately, without the extra "Start Rendering" click.
 * If no account is connected, the manual start remains as a safe fallback.
 */
async function flowConnected() {
    try {
        const enginePath = require('path').join(__dirname, '..', 'src', 'engine', 'flowImageEngine.js');
        const engine = require(enginePath);
        // status() is async in the shipped engine — awaiting it is essential.
        const status = engine.status && await engine.status(true);
        return !!(status && status.connected);
    } catch (e) {
        return false;
    }
}

/** Wrap FlowPage.prototype.generateGeminiChunk so its Generate click becomes a wait */
function patchFlowPage(FlowPage) {
    const proto = FlowPage && FlowPage.prototype;
    const original = proto && proto.generateGeminiChunk;
    if (typeof original !== 'function') return false;
    if (original.__vpManualStart) return true;

    const patched = async function (...args) {
        const page = this;
        if ((!page || !page.isRealChrome || typeof page.ev !== 'function') || await flowConnected()) {
            // Connected account (or hidden fallback window): let the app click
            // "Generate Visuals" itself as soon as the page is ready.
            console.log('[ImageStudio] Starting generation automatically (connected account or hidden fallback).');
            return original.apply(page, args);
        }
        const ownEv = Object.prototype.hasOwnProperty.call(page, 'ev');
        const previousEv = page.ev;
        // The app swallows an error from its click step and reports "button not clickable";
        // keep the real reason (Pause, window closed, Google signed out) for the caller.
        let waitError = null;
        page.ev = async function (expression, contextId) {
            if (isAutoGenerateClick(expression)) {
                try {
                    return await waitForManualStart(page, previousEv, contextId, args);
                } catch (e) {
                    waitError = e;
                    throw e;
                }
            }
            return previousEv.call(page, expression, contextId);
        };
        try {
            return await original.apply(page, args);
        } catch (err) {
            throw (waitError || err);
        } finally {
            if (ownEv) page.ev = previousEv;
            else delete page.ev;
        }
    };
    Object.defineProperty(patched, '__vpManualStart', { value: true });
    proto.generateGeminiChunk = patched;
    return true;
}

/** Call once from bootstrap.js, before the app's main.js is loaded */
function hook() {
    const ENGINE_RE = /(^|[\\/])flowImageEngine(\.js)?$/i;
    const patch = (request, exports) => {
        try {
            if (!ENGINE_RE.test(String(request || ''))) return;
            if (patchFlowPage(exports && exports.FlowPage)) {
                console.log('[ImageStudio] Manual start is the fallback when no Google Flow account is connected.');
            } else {
                console.warn('[ImageStudio] This app version has a different image engine; its original behaviour is left unchanged.');
            }
        } catch (e) { /* never break a require() */ }
    };

    const originalLoad = Module._load;
    Module._load = function (request, parent, isMain) {
        const exports = originalLoad.apply(this, arguments);
        patch(request, exports);
        return exports;
    };
    // An engine loaded before this hook ran
    Object.keys(Module._cache || {}).forEach((file) => patch(file, Module._cache[file] && Module._cache[file].exports));
}

module.exports = { hook };
