/**
 * VidPulse AI Desktop - Google Account & Browser Profile Manager
 * Manages multiple isolated, permanent Google Chrome profiles under UserData/google_profiles.
 * Each account has its own dedicated profile directory, zero cookie expirations,
 * and 1-click live browser launch for Gemini Neural Visual Studio.
 */

const { session, app, BrowserWindow } = require('electron');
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

class FlowAccountManager {
    static getFilePath() {
        return path.join(getUserDataDir(), 'flow_accounts.json');
    }

    /**
     * Root directory holding isolated Chrome profiles for multiple Google accounts.
     */
    static getProfilesRootDir() {
        const dir = path.join(getUserDataDir(), 'google_profiles');
        try { fs.mkdirSync(dir, { recursive: true }); } catch (_) {}
        return dir;
    }

    /**
     * Legacy profile directory (for backward compatibility with single-account installs)
     */
    static getLegacyProfileDir() {
        return path.join(getUserDataDir(), 'google_profile');
    }

    /**
     * Inspect Chrome profile Local State to retrieve authenticated user email
     */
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

    static loadAccounts() {
        let list = [];

        try {
            const p = this.getFilePath();
            if (fs.existsSync(p)) {
                const data = JSON.parse(fs.readFileSync(p, 'utf8'));
                if (Array.isArray(data)) list = data;
            }
        } catch (e) {
            console.warn('[GoogleAccountManager] Load error:', e.message);
        }

        // Clean up legacy mock entries
        let needsSave = false;
        list = list.filter(a => {
            if (!a || typeof a !== 'object') return false;
            if (a.isManualCookies && !a.isChromeProfile) return false;
            if (String(a.email || '').includes('token')) return false;
            return true;
        });

        // Ensure active account consistency
        if (list.length > 0 && !list.some(a => a.active)) {
            list[0].active = true;
            needsSave = true;
        }

        if (needsSave) {
            this.saveAccounts(list);
        }

        return list;
    }

    static saveAccounts(accounts) {
        try {
            const p = this.getFilePath();
            fs.mkdirSync(path.dirname(p), { recursive: true });
            fs.writeFileSync(p, JSON.stringify(accounts, null, 2), 'utf8');
        } catch (e) {
            console.error('[GoogleAccountManager] Save error:', e.message);
        }
    }

    static listAccounts() {
        return this.loadAccounts();
    }

    static getActiveAccount() {
        const list = this.loadAccounts();
        if (list.length === 0) return null;
        const active = list.find(a => a.active);
        return active || list[0];
    }

    static getActivePartition() {
        return 'persist:vidpulse-google';
    }

    static setActive(id) {
        const list = this.loadAccounts();
        let changed = false;
        list.forEach(a => {
            const wantActive = (a.id === id);
            if (a.active !== wantActive) {
                a.active = wantActive;
                changed = true;
            }
        });
        if (changed) {
            this.saveAccounts(list);
            this.broadcastUpdate();
        }
        return { ok: true, activeId: id };
    }

    /**
     * Permanently remove an account and wipe its isolated browser profile from disk.
     */
    static async removeAccount(id) {
        let list = this.loadAccounts();
        const target = list.find(a => a.id === id);

        // Wipe profile directory safely if within app data
        if (target && target.profileDir) {
            try {
                const userData = getUserDataDir();
                if (target.profileDir.startsWith(userData) && fs.existsSync(target.profileDir)) {
                    fs.rmSync(target.profileDir, { recursive: true, force: true });
                    console.log(`[GoogleAccountManager] Wiped profile folder: ${target.profileDir}`);
                }
            } catch (err) {
                console.warn('[GoogleAccountManager] Failed to wipe profile dir:', err.message);
            }
        }

        list = list.filter(a => a.id !== id);
        if (list.length > 0 && !list.some(a => a.active)) {
            list[0].active = true;
        }

        this.saveAccounts(list);
        this.broadcastUpdate();
        return { ok: true, remaining: list.length };
    }

    /**
     * Switch active account to the next available account if one hits limits or rate cooldown.
     */
    static rotateToNextAccount() {
        const list = this.loadAccounts();
        if (list.length <= 1) return null;

        const currentIndex = list.findIndex(a => a.active);
        const nextIndex = (currentIndex + 1) % list.length;

        list.forEach((a, i) => { a.active = (i === nextIndex); });
        this.saveAccounts(list);
        this.broadcastUpdate();

        console.log(`[GoogleAccountManager] Rotated active Google account to: ${list[nextIndex].email}`);
        return list[nextIndex];
    }

    static broadcastUpdate(accountObj = null) {
        try {
            if (BrowserWindow && typeof BrowserWindow.getAllWindows === 'function') {
                BrowserWindow.getAllWindows().forEach(w => {
                    try { w.webContents.send('flow:account-updated', accountObj); } catch (_) {}
                });
            }
        } catch (_) {}
    }

    /**
     * Find standard installed Chrome or Edge on Windows
     */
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

    /**
     * Opens a visible live browser window using the specified or active Google account profile,
     * navigating directly to Gemini Neural Visual Studio.
     */
    static openLiveBrowser(accountId = null) {
        const binary = this.findBrowserBinary();
        if (!binary) {
            return { ok: false, message: 'Google Chrome or Microsoft Edge was not found on your PC.' };
        }

        const list = this.loadAccounts();
        const account = accountId ? list.find(a => a.id === accountId) : this.getActiveAccount();
        const profileDir = (account && account.profileDir) ? account.profileDir : this.getProfilesRootDir();
        const GEMINI_URL = 'https://share.gemini.google/FqON9usC3nTx';

        console.log(`[Google Account] Opening live browser (${account ? account.email : 'Google Profile'}): ${binary}`);

        const proc = spawn(binary, [
            `--user-data-dir=${profileDir}`,
            '--no-first-run',
            '--no-default-browser-check',
            '--disable-blink-features=AutomationControlled',
            '--start-maximized',
            GEMINI_URL
        ], { detached: true, stdio: 'ignore' });

        proc.unref();

        return {
            ok: true,
            message: `Opened live browser for ${account ? account.email : 'Google Account'}`
        };
    }

    /**
     * Launches real external Chrome with CDP remote debugging.
     * When existingId is given: opens that account's profile for re-auth.
     * When existingId is null: creates a NEW isolated profile directory for a new account.
     */
    static async openLoginWindow(existingId = null) {
        const binary = this.findBrowserBinary();
        if (!binary) {
            throw new Error('Google Chrome or Microsoft Edge was not found on your PC. Please install Chrome or Edge to sign in.');
        }

        const list = FlowAccountManager.loadAccounts();
        let targetAccount = existingId ? list.find(a => a.id === existingId) : null;
        let accountId = targetAccount ? targetAccount.id : ('acc_' + Date.now());
        let profileDir = targetAccount ? targetAccount.profileDir : path.join(FlowAccountManager.getProfilesRootDir(), accountId);

        try { fs.mkdirSync(profileDir, { recursive: true }); } catch (_) {}

        const port = 9300 + Math.floor(Math.random() * 500);
        const existingEmail = FlowAccountManager.getProfileEmail(profileDir);
        const GEMINI_URL = 'https://share.gemini.google/FqON9usC3nTx';
        const startUrl = existingEmail ? GEMINI_URL : 'https://accounts.google.com/';

        console.log(`[Google Account] Spawning Chrome login window on port ${port} using ${profileDir}...`);
        const proc = spawn(binary, [
            `--remote-debugging-port=${port}`,
            `--user-data-dir=${profileDir}`,
            '--no-first-run',
            '--no-default-browser-check',
            '--start-maximized',
            startUrl
        ], { detached: true });

        proc.unref();

        return new Promise((resolve) => {
            let resolved = false;
            let pollTimer = null;
            let timeoutTimer = null;
            let wsClient = null;

            const cleanup = () => {
                if (pollTimer) clearInterval(pollTimer);
                if (timeoutTimer) clearTimeout(timeoutTimer);
                if (wsClient && wsClient.readyState === WebSocket.OPEN) {
                    try { wsClient.close(); } catch (_) {}
                }
            };

            // Timeout after 8 minutes
            timeoutTimer = setTimeout(() => {
                if (!resolved) {
                    resolved = true;
                    cleanup();
                    resolve({ ok: false, message: 'Google sign-in timed out. Please try again.' });
                }
            }, 8 * 60 * 1000);

            const onLoginSuccess = (email, ws = null) => {
                if (resolved) return;
                resolved = true;
                cleanup();

                const currentList = FlowAccountManager.loadAccounts();
                const isFirstAccount = currentList.length === 0;

                const accountObj = {
                    id: accountId,
                    email: email,
                    name: email.split('@')[0],
                    profileDir: profileDir,
                    isChromeProfile: true,
                    addedAt: Date.now(),
                    active: isFirstAccount ? true : (targetAccount ? targetAccount.active : false)
                };

                const existingIdx = currentList.findIndex(a => a.id === accountId);
                if (existingIdx !== -1) {
                    currentList[existingIdx] = accountObj;
                } else {
                    currentList.push(accountObj);
                }

                // If no account is active, make this one active
                if (!currentList.some(a => a.active)) {
                    currentList[0].active = true;
                }

                FlowAccountManager.saveAccounts(currentList);
                console.log(`[Google Account] Logged in successfully as ${email}. Navigating to Gemini...`);

                // Navigate the Chrome tab to Gemini Visual Studio
                if (ws && ws.readyState === WebSocket.OPEN) {
                    try {
                        ws.send(JSON.stringify({
                            id: 200,
                            method: 'Page.navigate',
                            params: { url: GEMINI_URL }
                        }));
                    } catch (_) {}
                }

                FlowAccountManager.broadcastUpdate(accountObj);

                resolve({
                    ok: true,
                    account: accountObj,
                    email: email,
                    message: `Google Account connected successfully as ${email}!`
                });
            };

            const connectAndCheck = () => {
                if (resolved) return;

                // 1. Check if email is already written to Local State by Chrome
                const localEmail = FlowAccountManager.getProfileEmail(profileDir);
                if (localEmail) {
                    onLoginSuccess(localEmail);
                    return;
                }

                // 2. Query CDP to check tab navigation and cookies
                http.get(`http://127.0.0.1:${port}/json/list`, (resList) => {
                    let listData = '';
                    resList.on('data', chunk => listData += chunk);
                    resList.on('end', () => {
                        try {
                            const tabs = JSON.parse(listData);
                            if (!Array.isArray(tabs) || tabs.length === 0) return;

                            // If user is currently typing email/password, let them continue
                            const isEnteringCredentials = tabs.some(t => t.url && (
                                t.url.includes('/ServiceLogin') ||
                                t.url.includes('/signin/v2/identifier') ||
                                t.url.includes('/v3/signin/identifier') ||
                                t.url.includes('/signin/challenge') ||
                                t.url.includes('/v3/signin/challenge')
                            ));
                            if (isEnteringCredentials) {
                                return;
                            }

                            // If tab title has an email address, user is logged in!
                            const emailTab = tabs.find(t => t.title && t.title.includes('@'));
                            if (emailTab) {
                                const m = emailTab.title.match(/([a-zA-Z0-9._-]+@[a-zA-Z0-9._-]+\.[a-zA-Z0-9._-]+)/);
                                if (m) {
                                    onLoginSuccess(m[1]);
                                    return;
                                }
                            }

                            // Connect WebSocket to first page tab to verify session cookies
                            const pageTab = tabs.find(t => t.type === 'page' && t.webSocketDebuggerUrl) || tabs[0];
                            if (!pageTab || !pageTab.webSocketDebuggerUrl) return;

                            if (wsClient) {
                                try { wsClient.close(); } catch (_) {}
                            }
                            const ws = new WebSocket(pageTab.webSocketDebuggerUrl);
                            wsClient = ws;

                            ws.on('open', () => {
                                ws.send(JSON.stringify({ id: 101, method: 'Storage.getCookies' }));
                            });

                            ws.on('message', (msg) => {
                                try {
                                    const r = JSON.parse(msg.toString());
                                    if (r.id === 101 && r.result && Array.isArray(r.result.cookies)) {
                                        const cookies = r.result.cookies;
                                        const hasAuth = cookies.some(c => /^(SID|__Secure-1PSID|SSID)$/.test(c.name));

                                        if (hasAuth && !resolved) {
                                            let detectedEmail = FlowAccountManager.getProfileEmail(profileDir);
                                            if (!detectedEmail) {
                                                const accountCookie = cookies.find(c => c.name === 'ACCOUNT_CHOOSER' || c.name === 'OSID');
                                                if (accountCookie && accountCookie.value && accountCookie.value.includes('@')) {
                                                    const m = accountCookie.value.match(/([a-zA-Z0-9._-]+@[a-zA-Z0-9._-]+\.[a-zA-Z0-9._-]+)/);
                                                    if (m) detectedEmail = m[1];
                                                }
                                            }
                                            if (!detectedEmail) {
                                                detectedEmail = `google_user_${accountId.slice(-4)}`;
                                            }
                                            onLoginSuccess(detectedEmail, ws);
                                        }
                                    }
                                } catch (_) {}
                            });

                            ws.on('error', () => {
                                try { ws.close(); } catch (_) {}
                            });
                        } catch (_) {}
                    });
                }).on('error', () => {
                    // Chrome is still starting up
                });
            };

            // Check every 1.5 seconds
            pollTimer = setInterval(connectAndCheck, 1500);
        });
    }

    /**
     * Fallback helper
     */
    static async importCookiesFallback() {
        return this.openLoginWindow();
    }
}

module.exports = FlowAccountManager;
