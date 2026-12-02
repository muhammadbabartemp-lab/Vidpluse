/**
 * VidPulse AI Desktop - Google Vids Account & Browser Profile Manager
 * Manages isolated, permanent Chrome/Edge profiles under UserData/gvids_profiles.
 * Each account keeps its own signed-in Google session (SID/SAPISID cookies),
 * detected by polling the DevTools protocol (CDP). Mirrors flowAccountManager.js.
 */

const { app, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');
const http = require('http');
const { spawn } = require('child_process');
const WebSocket = require('ws');

function getUserDataDir() {
    if (app && typeof app.getPath === 'function') {
        try { return app.getPath('userData'); } catch (_) {}
    }
    const appData = process.env.APPDATA || (process.platform === 'darwin'
        ? path.join(process.env.HOME || '', 'Library', 'Application Support')
        : path.join(process.env.HOME || '', '.config'));
    return path.join(appData, 'vidpulse-ai-studio');
}

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

/** Minimal JSON-over-HTTP helper for the CDP endpoints */
function httpJson(options, body = null) {
    return new Promise((resolve, reject) => {
        const req = http.request({ ...options, timeout: options.timeout || 8000 }, res => {
            let d = '';
            res.on('data', c => d += c);
            res.on('end', () => {
                try { resolve(JSON.parse(d)); } catch (e) { reject(e); }
            });
        });
        req.on('error', reject);
        req.on('timeout', () => req.destroy(new Error('CDP request timed out')));
        if (body) req.write(body);
        req.end();
    });
}

/** One DevTools-protocol tab: JSON commands over a WebSocket */
class CdpTab {
    constructor(wsUrl) {
        this.wsUrl = wsUrl;
        this.ws = null;
        this.msgId = 1;
        this.pending = new Map();
        this.closed = false;
    }

    connect() {
        return new Promise((resolve, reject) => {
            const ws = new WebSocket(this.wsUrl);
            this.ws = ws;
            ws.once('open', () => resolve());
            ws.once('error', reject);
            ws.on('message', (data) => {
                try {
                    const m = JSON.parse(data.toString());
                    if (m.id && this.pending.has(m.id)) {
                        const p = this.pending.get(m.id);
                        this.pending.delete(m.id);
                        if (m.error) p.reject(new Error(m.error.message || JSON.stringify(m.error)));
                        else p.resolve(m.result);
                    }
                } catch (_) {}
            });
            ws.on('close', () => {
                this.closed = true;
                for (const p of this.pending.values()) { try { p.reject(new Error('CDP connection closed')); } catch (_) {} }
                this.pending.clear();
            });
        });
    }

    send(method, params = {}, timeoutMs = 30000) {
        if (!this.ws || this.ws.readyState !== WebSocket.OPEN || this.closed) {
            return Promise.reject(new Error('CDP tab closed'));
        }
        return new Promise((resolve, reject) => {
            const id = this.msgId++;
            const timer = setTimeout(() => {
                this.pending.delete(id);
                reject(new Error(`CDP ${method} timed out`));
            }, timeoutMs);
            this.pending.set(id, {
                resolve: (v) => { clearTimeout(timer); resolve(v); },
                reject: (e) => { clearTimeout(timer); reject(e); }
            });
            try { this.ws.send(JSON.stringify({ id, method, params })); }
            catch (e) { this.pending.delete(id); clearTimeout(timer); reject(e); }
        });
    }

    async evaluate(expression, timeoutMs = 90000) {
        const res = await this.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, timeoutMs);
        if (res && res.exceptionDetails) {
            const d = res.exceptionDetails;
            throw new Error((d.exception && d.exception.description) || d.text || 'page script failed');
        }
        return res ? (res.result ? res.result.value : res.value) : undefined;
    }

    close() {
        try { if (this.ws) this.ws.close(); } catch (_) {}
    }
}

/**
 * Injected studio skin: hides promo dialogs / nag banners on the Vids home
 * while keeping the docs header and all core functionality. Re-appended on an
 * interval so SPA re-renders cannot remove it.
 */
const GVIDS_STUDIO_SKIN_JS = `
(function () {
  if (window.__vidpulseSkinInstalled) return;
  window.__vidpulseSkinInstalled = true;
  const css = [
    '/* VidPulse tidy Vids skin */',
    '[class*="promo"],[class*="Promo"],[class*="upsell"],[class*="Upsell"],',
    '[class*="nag"],[class*="Nag"],[class*="banner"],[class*="Banner"],',
    '.docs-help-pod,#docs-help-pod,[class*="help-pod"],',
    '[class*="cookie"],[class*="Cookie"],[class*="feedback"],[class*="invite"],',
    '[data-promo],[data-banner-id]',
    '{ display: none !important; }',
    '/* Calmer home cards: consistent gaps without touching functionality */',
    '[class*="template-card"],[class*="thumbnail-container"] { border-radius: 10px !important; }'
  ].join('\\n');
  const add = () => {
    try {
      if (!document.getElementById('vidpulse-vids-skin')) {
        const s = document.createElement('style');
        s.id = 'vidpulse-vids-skin';
        s.textContent = css;
        (document.head || document.documentElement).appendChild(s);
      }
    } catch (_) {}
  };
  add();
  setInterval(add, 1500);
})();
`;

/** Stealth helpers applied to every runner tab */
const PAGE_STEALTH_JS = `
try {
  Object.defineProperty(navigator, 'webdriver', { get: () => undefined, configurable: true });
  if (!window.chrome) window.chrome = { runtime: {} };
} catch (_) {}
`;

class GvidsAccountManager {
    static getFilePath() {
        return path.join(getUserDataDir(), 'gvids_accounts.json');
    }

    static getProfilesRootDir() {
        const dir = path.join(getUserDataDir(), 'gvids_profiles');
        try { fs.mkdirSync(dir, { recursive: true }); } catch (_) {}
        return dir;
    }

    static get STUDIO_URL() {
        return 'https://docs.google.com/videos';
    }

    static get PROVIDER_NAME() {
        return 'Google Vids';
    }

    /**
     * Google session: any of the long-lived SID/SAPISID cookies on google.com.
     * SAPISID is what the in-page SAPISIDHASH auth needs.
     */
    static isSessionCookie(cookie) {
        const domain = String((cookie && cookie.domain) || '');
        return cookie && ['SID', '__Secure-1PSID', 'SAPISID', '__Secure-1PSIDTS', 'SSID'].includes(cookie.name)
            && domain.includes('google.com');
    }

    static findBrowserBinary() {
        const candidates = [
            'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
            'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
            path.join(process.env.LOCALAPPDATA || '', 'Google', 'Chrome', 'Application', 'chrome.exe'),
            'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
            'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
            path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'Edge', 'Application', 'msedge.exe')
        ];
        for (const p of candidates) {
            if (p && fs.existsSync(p)) return p;
        }
        return null;
    }

    /** Inspect Chrome profile Local State for the authenticated user email */
    static getProfileEmail(profileDir) {
        try {
            const localStatePath = path.join(profileDir, 'Local State');
            if (fs.existsSync(localStatePath)) {
                const data = JSON.parse(fs.readFileSync(localStatePath, 'utf8'));
                const cache = data.profile && data.profile.info_cache;
                if (cache) {
                    for (const key of Object.keys(cache)) {
                        const prof = cache[key];
                        if (prof && prof.user_name && prof.user_name.includes('@')) {
                            return prof.user_name;
                        }
                    }
                }
            }
        } catch (_) {}
        return null;
    }

    // ------------------------------------------------------------- store

    static loadAccounts() {
        let accounts = [];
        let activeId = null;
        try {
            const p = this.getFilePath();
            if (fs.existsSync(p)) {
                const data = JSON.parse(fs.readFileSync(p, 'utf8'));
                if (Array.isArray(data)) accounts = data;
                else if (data && Array.isArray(data.accounts)) {
                    accounts = data.accounts;
                    activeId = data.activeId || null;
                }
            }
        } catch (e) {
            console.warn('[GvidsAccountManager] Load error:', e.message);
        }
        accounts = accounts.filter(a => a && typeof a === 'object' && a.id);
        if (!activeId || !accounts.some(a => a.id === activeId)) {
            const active = accounts.find(a => a.active);
            activeId = active ? active.id : (accounts.length ? accounts[0].id : null);
        }
        accounts.forEach(a => { a.active = a.id === activeId; });
        return { accounts, activeId };
    }

    static saveStore(accounts, activeId) {
        try {
            const p = this.getFilePath();
            fs.mkdirSync(path.dirname(p), { recursive: true });
            fs.writeFileSync(p, JSON.stringify({ accounts, activeId }, null, 2), 'utf8');
        } catch (e) {
            console.error('[GvidsAccountManager] Save error:', e.message);
        }
    }

    static list() {
        const { accounts, activeId } = this.loadAccounts();
        return { ok: true, accounts, activeId };
    }

    static getActive() {
        const { accounts, activeId } = this.loadAccounts();
        if (!accounts.length) return null;
        return accounts.find(a => a.id === activeId) || accounts[0];
    }

    static setActive(id) {
        const { accounts } = this.loadAccounts();
        const target = accounts.find(a => a.id === id);
        if (!target) return { ok: false, error: 'Account not found' };
        accounts.forEach(a => { a.active = a.id === id; });
        this.saveStore(accounts, id);
        this.broadcastUpdate();
        return { ok: true, activeId: id };
    }

    static async remove(id) {
        const { accounts } = this.loadAccounts();
        const target = accounts.find(a => a.id === id);
        if (this._runner && this._runner.accountId === id) this.closeRunner();
        // A live visible Chrome holds profile/cache files open on Windows and makes
        // rmSync fail even with retries — kill the tracked window before wiping.
        const visible = this._visible.get(id);
        if (visible) {
            try { if (visible.proc && typeof visible.proc.kill === 'function') visible.proc.kill(); } catch (_) {}
            this._visible.delete(id);
        }
        if (target && target.profileDir) {
            try {
                const root = this.getProfilesRootDir();
                if (String(target.profileDir).startsWith(root) && fs.existsSync(target.profileDir)) {
                    // Windows keeps files locked briefly after Chrome exits — retry before giving up.
                    let wiped = false;
                    for (let attempt = 0; attempt < 4 && !wiped; attempt++) {
                        try {
                            fs.rmSync(target.profileDir, { recursive: true, force: true });
                            wiped = true;
                            console.log(`[GvidsAccountManager] Wiped profile folder: ${target.profileDir}`);
                        } catch (err) {
                            if (attempt === 3) console.warn('[GvidsAccountManager] Failed to wipe profile dir:', err.message);
                            else await sleep(400);
                        }
                    }
                }
            } catch (err) {
                console.warn('[GvidsAccountManager] Failed to wipe profile dir:', err.message);
            }
        }
        const remaining = accounts.filter(a => a.id !== id);
        let activeId = null;
        if (remaining.length) {
            const prevActive = remaining.find(a => a.active) || remaining[0];
            activeId = prevActive.id;
            remaining.forEach(a => { a.active = a.id === activeId; });
        }
        this.saveStore(remaining, activeId);
        this.broadcastUpdate();
        return { ok: true, remaining: remaining.length };
    }

    static broadcastUpdate() {
        try {
            const { accounts, activeId } = this.loadAccounts();
            if (BrowserWindow && typeof BrowserWindow.getAllWindows === 'function') {
                BrowserWindow.getAllWindows().forEach(w => {
                    try { w.webContents.send('gvids:account-updated', { accounts, activeId }); } catch (_) {}
                });
            }
        } catch (_) {}
    }

    // ------------------------------------------------------------- CDP

    /** All cookies of the default browser context, via the first page tab */
    static async cdpCookies(port) {
        try {
            const tabs = await httpJson({ host: '127.0.0.1', port, path: '/json/list' });
            if (!Array.isArray(tabs)) return [];
            const tab = tabs.find(t => t.type === 'page' && t.webSocketDebuggerUrl) || tabs.find(t => t.webSocketDebuggerUrl);
            if (!tab) return [];
            const t = new CdpTab(tab.webSocketDebuggerUrl);
            await t.connect();
            try {
                const r = await t.send('Storage.getCookies');
                return (r && Array.isArray(r.cookies)) ? r.cookies : [];
            } finally {
                t.close();
            }
        } catch (_) {
            return [];
        }
    }

    static async hasSession(port) {
        const cookies = await this.cdpCookies(port);
        return cookies.some(c => this.isSessionCookie(c));
    }

    static async waitForSession(port, timeoutMs = 150000, intervalMs = 2000) {
        const end = Date.now() + timeoutMs;
        while (Date.now() < end) {
            if (await this.hasSession(port)) return true;
            await sleep(intervalMs);
        }
        return false;
    }

    /** Open a new tab via CDP (PUT /json/new, GET fallback for older builds) */
    static async openTab(port, url) {
        let tab = null;
        for (let attempt = 0; attempt < 30; attempt++) {
            try {
                tab = await httpJson({ host: '127.0.0.1', port, path: '/json/new?' + encodeURIComponent(url), method: 'PUT' });
            } catch (_) {
                try {
                    tab = await httpJson({ host: '127.0.0.1', port, path: '/json/new?' + encodeURIComponent(url) });
                } catch (_) {}
            }
            if (tab && tab.webSocketDebuggerUrl) break;
            await sleep(300);
        }
        if (!tab || !tab.webSocketDebuggerUrl) {
            const err = new Error('Could not open a tab in the profile browser');
            err.code = 'profile-open-failed';
            throw err;
        }
        const t = new CdpTab(tab.webSocketDebuggerUrl);
        await t.connect();
        await t.send('Page.enable').catch(() => {});
        await t.send('Runtime.enable').catch(() => {});
        await t.send('Page.addScriptToEvaluateOnNewDocument', { source: PAGE_STEALTH_JS }).catch(() => {});
        return t;
    }

    static async waitTabReady(tab, timeoutMs = 30000) {
        const end = Date.now() + timeoutMs;
        while (Date.now() < end) {
            try {
                const ready = await tab.evaluate('document.readyState', 5000);
                if (ready === 'complete' || ready === 'interactive') return true;
            } catch (_) {}
            await sleep(500);
        }
        return false;
    }

    /**
     * Spawn real Chrome/Edge with this account's persistent profile + CDP port.
     * visible: true for login/studio windows; false for hidden TTS runners.
     */
    static async spawnProfileBrowser(account, { visible = false, url = 'about:blank' } = {}) {
        const binary = this.findBrowserBinary();
        if (!binary) {
            const err = new Error('Google Chrome or Microsoft Edge was not found on your PC. Please install Chrome or Edge.');
            err.code = 'profile-open-failed';
            throw err;
        }
        const profileDir = account.profileDir || path.join(this.getProfilesRootDir(), account.id);
        try { fs.mkdirSync(profileDir, { recursive: true }); } catch (_) {}

        const port = 10100 + Math.floor(Math.random() * 400);
        const args = [
            `--remote-debugging-port=${port}`,
            `--user-data-dir=${profileDir}`,
            '--no-first-run',
            '--no-default-browser-check',
            '--disable-blink-features=AutomationControlled',
            '--disable-extensions',
            '--disable-default-apps',
            '--disable-sync',
            '--disable-background-networking',
            '--disable-breakpad',
            '--disable-component-update',
            '--disable-hang-monitor',
            '--disable-ipc-flooding-protection',
            '--disable-popup-blocking',
            '--disable-prompt-on-repost',
            '--metrics-recording-only',
            '--safebrowsing-disable-auto-update'
        ];
        if (visible) {
            args.push('--start-maximized');
        } else {
            args.push('--window-position=80,80', '--window-size=1280,900', '--minimized', '--mute-audio');
        }
        args.push(url);

        console.log(`[GvidsAccountManager] Spawning ${path.basename(binary)} (port ${port}, ${visible ? 'visible' : 'hidden'}) for ${account.label || account.id}`);
        const proc = spawn(binary, args, { detached: true });
        proc.unref();

        let ready = false;
        try {
            for (let i = 0; i < 50; i++) {
                await sleep(300);
                try {
                    await httpJson({ host: '127.0.0.1', port, path: '/json/version' });
                    ready = true;
                    break;
                } catch (_) {}
            }
            if (!ready) {
                const err = new Error('The profile browser did not start');
                err.code = 'profile-open-failed';
                throw err;
            }
        } catch (err) {
            // A half-started Chrome would keep the profile lock and block the next attempt
            try { if (proc && typeof proc.kill === 'function') proc.kill(); } catch (_) {}
            throw err;
        }
        return { proc, port };
    }

    // ------------------------------------------------- hidden TTS runner

    /** Cached hidden browser for the active account — mutex prevents concurrent profile spawns */
    static async getRunner() {
        if (this._runnerPromise) return this._runnerPromise;
        const task = this._getRunnerImpl();
        this._runnerPromise = task;
        try { return await task; } finally { this._runnerPromise = null; }
    }

    static async _getRunnerImpl() {
        const account = this.getActive();
        if (!account) {
            const err = new Error('No Google Vids account connected. Add one on the Accounts page first.');
            err.code = 'no-account';
            throw err;
        }
        if (this._runner && this._runner.accountId === account.id && await this.runnerAlive(this._runner)) {
            return this._runner;
        }
        this.closeRunner();
        const browser = await this.spawnProfileBrowser(account, { visible: false, url: 'about:blank' });
        let tab = null;
        try {
            tab = await this.openTab(browser.port, 'about:blank');
            await tab.send('Page.navigate', { url: this.STUDIO_URL }).catch(() => {});
            await this.waitTabReady(tab, 30000).catch(() => {});
            const signedIn = await this.waitForSession(browser.port, 30000, 1500);
            if (!signedIn) {
                const err = new Error('Google session expired — the Vids page has no SID/SAPISID cookie');
                err.code = 'cookie-expired';
                throw err;
            }
            this._runner = { accountId: account.id, proc: browser.proc, port: browser.port, tab };
            return this._runner;
        } catch (err) {
            // Never leave a half-started hidden Chrome holding the profile lock
            try { if (tab) tab.close(); } catch (_) {}
            try { if (browser.proc && typeof browser.proc.kill === 'function') browser.proc.kill(); } catch (_) {}
            throw err;
        }
    }

    static async runnerAlive(runner) {
        if (!runner || !runner.port) return false;
        try {
            await httpJson({ host: '127.0.0.1', port: runner.port, path: '/json/version' });
            return true;
        } catch (_) {
            return false;
        }
    }

    static closeRunner() {
        const runner = this._runner;
        this._runner = null;
        if (runner) {
            try { if (runner.tab) runner.tab.close(); } catch (_) {}
            try { if (runner.proc && typeof runner.proc.kill === 'function') runner.proc.kill(); } catch (_) {}
        }
    }

    // ------------------------------------------------- visible windows

    /** Track every visible browser this app spawns, keyed by account id. */
    static _registerVisible(accountId, browser, studioTab = null) {
        if (!accountId || !browser) return;
        this._visible.set(accountId, { proc: browser.proc, port: browser.port, studioTab });
    }

    /** Return the account's live visible window (pruning a dead entry), else null. */
    static async _liveVisible(accountId) {
        const entry = accountId ? this._visible.get(accountId) : null;
        if (!entry) return null;
        if (await this.runnerAlive(entry)) return entry;
        this._visible.delete(accountId);
        return null;
    }

    // ------------------------------------------------------------- login

    /**
     * Spawn a real browser with a NEW isolated profile, poll CDP until Google
     * session cookies appear, persist the account, broadcast.
     */
    static async addAccount() {
        const binary = this.findBrowserBinary();
        if (!binary) {
            return { ok: false, error: 'Google Chrome or Microsoft Edge was not found on your PC. Please install Chrome or Edge to sign in.' };
        }
        const accountId = 'gv_' + Date.now();
        const profileDir = path.join(this.getProfilesRootDir(), accountId);
        try { fs.mkdirSync(profileDir, { recursive: true }); } catch (_) {}

        const account = { id: accountId, label: 'Google Account', profileDir, addedAt: Date.now(), active: false };
        let browser;
        try {
            browser = await this.spawnProfileBrowser(account, { visible: true, url: 'https://accounts.google.com/' });
        } catch (e) {
            return { ok: false, error: e.message };
        }
        // Track this window immediately: openStudio()/ensureSession() must reuse it
        // during the (up to 8 min) sign-in wait instead of spawning a second Chrome
        // on the same --user-data-dir. A login timeout leaves the window reusable — intended.
        this._registerVisible(accountId, browser);

        const ok = await this.waitForSession(browser.port, 8 * 60 * 1000, 2000);
        if (!ok) {
            return { ok: false, error: 'Google sign-in timed out. Please try again and sign in in the opened window.' };
        }

        const email = this.getProfileEmail(profileDir) || `google_user_${accountId.slice(-4)}`;
        const { accounts } = this.loadAccounts();
        const isFirst = accounts.length === 0;
        const saved = { ...account, label: email, active: isFirst };
        accounts.forEach(a => { a.active = false; });
        accounts.push(saved);
        const activeId = isFirst ? saved.id : accounts.find(a => a.active).id;
        this.saveStore(accounts, activeId);
        this.broadcastUpdate();

        // Land the fresh session straight on the Vids home
        try {
            const t = await this.openTab(browser.port, this.STUDIO_URL);
            setTimeout(() => { try { t.close(); } catch (_) {} }, 5000);
        } catch (_) {}

        return { ok: true, id: accountId, message: `Google Account connected successfully as ${email}!` };
    }

    /**
     * Open Google Vids in the active account's profile with the tidy VidPulse
     * skin injected before the first navigation.
     */
    static async openStudio() {
        const account = this.getActive();
        if (!account) {
            return { ok: false, error: 'No Google Vids account connected. Add one first.', code: 'no-account' };
        }
        try {
            // Reuse a live visible window. A second Chrome on the same
            // --user-data-dir fights over profile/cache files on Windows.
            let visible = await this._liveVisible(account.id);
            let port;
            let tab = null;
            if (visible) {
                port = visible.port;
                // Reuse the studio tab already open in this window — repeated Open Studio
                // clicks must not leave a trail of extra tabs.
                tab = visible.studioTab || null;
                if (tab) {
                    try { await tab.send('Page.navigate', { url: 'about:blank' }); }
                    catch (_) { tab = null; }
                }
            } else {
                const browser = await this.spawnProfileBrowser(account, { visible: true, url: 'about:blank' });
                this._registerVisible(account.id, browser);
                visible = this._visible.get(account.id);
                port = browser.port;
            }
            if (!tab) tab = await this.openTab(port, 'about:blank');
            await tab.send('Page.addScriptToEvaluateOnNewDocument', { source: GVIDS_STUDIO_SKIN_JS }).catch(() => {});
            await tab.send('Page.navigate', { url: this.STUDIO_URL }).catch(() => {});
            if (visible) visible.studioTab = tab;
            return { ok: true, message: 'Opened Google Vids' };
        } catch (e) {
            return { ok: false, error: e.message, code: e.code || 'profile-open-failed' };
        }
    }

    /**
     * Refresh an expired session: reload docs.google.com in the live runner
     * (renews rotating cookies) or relaunch a visible window and wait for the
     * user's session. Used automatically by the TTS engine.
     * Concurrent TTS workers share one in-flight refresh — no duplicate spawns.
     */
    static async ensureSession(id = null) {
        if (this._sessionPromise) return this._sessionPromise;
        const task = this._ensureSessionImpl(id);
        this._sessionPromise = task;
        try { return await task; } finally { this._sessionPromise = null; }
    }

    static async _ensureSessionImpl(id = null) {
        const { accounts } = this.loadAccounts();
        const account = id ? accounts.find(a => a.id === id) : this.getActive();
        if (!account) {
            return { ok: false, error: 'No Google Vids account connected. Add one first.', code: 'no-account' };
        }
        // 1) live hidden runner: navigate its tab and wait for renewed cookies
        if (this._runner && this._runner.accountId === account.id && await this.runnerAlive(this._runner)) {
            try {
                await this._runner.tab.send('Page.navigate', { url: this.STUDIO_URL }).catch(() => {});
                await this.waitTabReady(this._runner.tab, 30000).catch(() => {});
                if (await this.waitForSession(this._runner.port, 90000, 2000)) {
                    return { ok: true, refreshed: true };
                }
            } catch (_) {}
        }
        // 2) another worker may already have refreshed in a visible window — reuse it
        const visible = await this._liveVisible(account.id);
        if (visible && await this.hasSession(visible.port)) {
            return { ok: true, refreshed: true };
        }
        // 3) reuse (or launch) a visible window the user can sign in with
        this.closeRunner();
        try {
            let port;
            if (visible) {
                port = visible.port;
            } else {
                const browser = await this.spawnProfileBrowser(account, { visible: true, url: this.STUDIO_URL });
                this._registerVisible(account.id, browser);
                port = browser.port;
            }
            if (await this.waitForSession(port, 150000, 2000)) {
                return { ok: true, refreshed: true };
            }
            return { ok: false, error: 'Google session refresh timed out — sign in manually in the opened window.', code: 'session-lost' };
        } catch (e) {
            return { ok: false, error: e.message, code: e.code || 'profile-open-failed' };
        }
    }
}

GvidsAccountManager._runner = null;
GvidsAccountManager._visible = new Map();
GvidsAccountManager._sessionPromise = null;

module.exports = GvidsAccountManager;
