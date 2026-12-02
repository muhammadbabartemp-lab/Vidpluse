/**
 * VidRush / VidPulse - Authentication State Manager
 */

var AUTH_TOKEN_KEY = window.AUTH_TOKEN_KEY || 'vidrush_token';
var AUTH_USER_KEY  = window.AUTH_USER_KEY  || 'vidrush_user';
var API_BASE       = window.API_BASE       || window.location.origin;

// Credits per minute of video, as set in the admin panel (remembered so prices are right before the account loads)
if (!window.creditsPerMin) {
    try { window.creditsPerMin = parseFloat(localStorage.getItem('vidrush_credits_per_minute')) || 0; } catch (e) {}
}

window.AUTH_TOKEN_KEY = AUTH_TOKEN_KEY;
window.AUTH_USER_KEY  = AUTH_USER_KEY;
window.API_BASE       = API_BASE;

function getAppBasePath() {
    let path = window.location.pathname;
    // Remove clean routes or .html filenames (e.g. /admin, /editor/123, /index.html)
    path = path.replace(/\/(index|editor|admin|dashboard)(\.html)?(\/.*)?$/, '');
    // Ensure it ends with /
    if (!path.endsWith('/')) {
        path += '/';
    }
    return path;
}
window.getAppBasePath = getAppBasePath;

// LOCAL ONLY: there is no remote API base. Legacy-site URLs are neutralised and
// relative /api/ calls are left for the local fetch shim in api.js to answer.
function isLegacySiteUrl(url) {
    try {
        return /(^|\.)vidpulseai\.site$/i.test(new URL(String(url)).hostname);
    } catch (e) {
        return /(?:^|\/\/)(?:[^\/?#@]*@)?(?:[^\/?#]+\.)?vidpulseai\.site(?=[/?#:]|$)/i.test(String(url));
    }
}

function resolveUrl(url) {
    if (typeof url !== 'string') return url;
    if (url.startsWith('http://') || url.startsWith('https://')) {
        // Never resolve to the old site; keep the app on this device.
        if (isLegacySiteUrl(url)) return '#local-only';
        return url; // other services (Google, TikTok, Speechma, ...) keep working
    }
    // First-party API paths belong to the local fetch shim, untouched.
    if (/^\/?api\//i.test(url)) return url;
    if (url === 'pricing' || url === '/pricing') return '#local-only';
    // Assets, pages and everything else resolve against this PC.
    return getAppBasePath() + url.replace(/^\/+/, '');
}
window.resolveUrl = resolveUrl;

var Auth = window.Auth || {
    token: null,
    user: null,

    init() {
        this.token = localStorage.getItem(AUTH_TOKEN_KEY);
        // A login older than its expiry is no longer accepted: drop it locally instead of
        // sending a token every request rejects (a licensed PC gets a fresh one from its license)
        if (this.token && this.tokenExpired(this.token)) {
            localStorage.removeItem(AUTH_TOKEN_KEY);
            this.token = null;
        }
        const userData = localStorage.getItem(AUTH_USER_KEY);
        if (userData) {
            try { this.user = JSON.parse(userData); } catch(e) {}
        }
        window.enableAiScriptGenerator = localStorage.getItem('vidrush_enable_ai_script') || '1';
        window.enableImagePacing = localStorage.getItem('vidrush_enable_image_pacing') || '1';
        window.enableAiVideos = localStorage.getItem('vidrush_enable_ai_videos') || '0';
        
        // Referral rewards have ended: forget any old saved referral code
        this.captureReferral();
        // Initialize or read unique device identifier for anti-abuse protection
        this.getDeviceId();

        this.updateNavAuthUI();
    },

    captureReferral() {
        // Referral program ended; kept so existing callers still work
        try { localStorage.removeItem('vidrush_ref'); } catch (e) {}
    },

    getDeviceId() {
        let devId = localStorage.getItem('vidpulse_device_id');
        if (!devId) {
            devId = 'dev_' + Math.random().toString(36).substring(2, 15) + '_' + Date.now().toString(36);
            localStorage.setItem('vidpulse_device_id', devId);
        }
        document.cookie = `vidpulse_device_id=${devId}; path=/; max-age=31536000; SameSite=Lax`;
        return devId;
    },

    isLoggedIn() {
        return !!this.token;
    },

    getToken() {
        if (!this.token && typeof localStorage !== 'undefined') {
            this.token = localStorage.getItem(AUTH_TOKEN_KEY);
        }
        return this.token;
    },

    getUser() {
        if (!this.user) {
            const userData = localStorage.getItem(AUTH_USER_KEY);
            if (userData) {
                try { this.user = JSON.parse(userData); } catch(e) {}
            }
        }
        return this.user;
    },

    updateNavAuthUI() {
        const isAuth = this.isLoggedIn();
        const user = this.getUser();

        // Desktop Nav
        const guestContainer = document.getElementById('nav-guest-actions');
        if (guestContainer) {
            if (isAuth && user) {
                const name = user.name || 'Creator';
                if (user.role === 'admin') {
                    guestContainer.innerHTML = `
                        <div class="flex items-center gap-2">
                            <a href="dashboard" class="btn-outline-dark text-white hover:text-neon text-xs font-bold px-4 py-2 rounded-full flex items-center gap-1.5 no-underline transition shadow-sm">
                                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polygon points="5 3 19 12 5 21 5 3"></polygon></svg>
                                <span>Dashboard</span>
                            </a>
                            <a href="admin" class="btn-neon text-black text-xs sm:text-sm font-extrabold pl-4 pr-2 py-2 rounded-full flex items-center gap-2 cursor-pointer shadow-lg no-underline">
                                <span>Admin Panel</span>
                                <span class="w-7 h-7 rounded-full bg-black flex items-center justify-center text-neon font-bold text-xs">
                                    ${name.charAt(0).toUpperCase()}
                                </span>
                            </a>
                        </div>
                    `;
                } else {
                    guestContainer.innerHTML = `
                        <a href="dashboard" class="btn-neon text-black text-xs sm:text-sm font-extrabold pl-4 pr-2 py-2 rounded-full flex items-center gap-2 cursor-pointer shadow-lg no-underline">
                            <span>Dashboard</span>
                            <span class="w-7 h-7 rounded-full bg-black flex items-center justify-center text-neon font-bold text-xs">
                                ${name.charAt(0).toUpperCase()}
                            </span>
                        </a>
                    `;
                }
            }
        }

        // Mobile Menu Dropdown
        const mobileGrid = document.querySelector('#mobileMenu .grid');
        if (mobileGrid && isAuth && user) {
            if (user.role === 'admin') {
                mobileGrid.innerHTML = `
                    <a href="dashboard" class="btn-outline-dark text-white text-xs font-bold px-4 py-2.5 rounded-xl flex items-center justify-center gap-1.5 no-underline">
                        <span>Video Dashboard</span>
                    </a>
                    <a href="admin" class="btn-neon text-black text-xs font-extrabold px-4 py-2.5 rounded-xl flex items-center justify-center gap-1.5 no-underline">
                        <span>Admin Panel</span>
                    </a>
                `;
            } else {
                mobileGrid.innerHTML = `
                    <a href="dashboard" class="btn-neon text-black text-xs font-extrabold px-4 py-2.5 rounded-xl flex items-center justify-center gap-1.5 col-span-2 no-underline">
                        <span>Go to Dashboard</span>
                    </a>
                `;
            }
        }

        // Global CTA Text
        if (isAuth) {
            const ctaText = document.getElementById('nav-cta-text');
            if (ctaText) ctaText.textContent = "Dashboard";
        }
    },

    async login(email, password) {
        const res = await apiPost('/api/auth.php?action=login', { email, password });
        this.setSession(res.token, res.user);
        return res;
    },

    async register(name, email, password, whatsapp = null) {
        const device_id = this.getDeviceId();
        // Read from the sign-up form when the caller did not pass it (Admin decides if it is required)
        whatsapp = whatsapp ? WhatsAppField.normalize(whatsapp) : WhatsAppField.read(document);
        if (whatsapp && !WhatsAppField.valid(whatsapp)) throw new Error('Please enter your WhatsApp number with country code, for example +92 300 1234567.');
        whatsapp = whatsapp || '';
        if (!String(name || '').trim() && WhatsAppField.mode('name') === 'required') throw new Error('Please enter your name.');
        const res = await apiPost('/api/auth.php?action=register', { name, email, password, whatsapp, device_id });
        // If email verification is enabled, API returns requires_verification flag
        if (res.requires_verification) {
            return res; // Caller must show OTP verification UI
        }
        this.setSession(res.token, res.user);
        return res;
    },

    async verifyCode(email, code) {
        const res = await apiPost('/api/auth.php?action=verify_code', { email, code });
        this.setSession(res.token, res.user);
        return res;
    },

    async resendCode(email) {
        return await apiPost('/api/auth.php?action=resend_code', { email });
    },

    async forgotPassword(email) {
        return await apiPost('/api/auth.php?action=forgot_password', { email });
    },

    async resetPassword(email, code, new_password) {
        return await apiPost('/api/auth.php?action=reset_password', { email, code, new_password });
    },

    /**
     * Signs out on this device. By default the desktop app's saved license and the free-trial
     * state are forgotten too (so Sign out sticks after a restart); pass { keepLicense: true }
     * to drop only the sign-in token.
     */
    clearSession(opts) {
        this.token = null;
        this.user  = null;
        if (typeof localStorage !== 'undefined') {
            localStorage.removeItem(AUTH_TOKEN_KEY);
            localStorage.removeItem(AUTH_USER_KEY);
        }
        document.cookie = "vidrush_token=; expires=Thu, 01 Jan 1970 00:00:00 UTC; path=/;";
        if (!(opts && opts.keepLicense)) {
            window.activeLicense = null;
            window.isTrialMode = false;
            window.trialConsumed = false;
            window.trialVideosRemaining = undefined;
            try {
                if (window.electronAPI && typeof window.electronAPI.clearLicense === 'function') {
                    Promise.resolve(window.electronAPI.clearLicense()).catch(() => {});
                }
            } catch (e) {}
        }
    },

    /** The server no longer accepts this session: clear it and ask the user to sign in again (once) */
    sessionExpired(hadToken) {
        // Master licenses are verified locally (ota/master-keys.js): a server 401 is a no-op —
        // session stays and the UI stays exactly where the user is
        if (window.activeLicense && window.activeLicense.is_master) return;
        if (this._expiring) return;
        this._expiring = true;
        setTimeout(() => { this._expiring = false; }, 5000);
        this.clearSession({ keepLicense: true });
        const message = 'Your session expired — please sign in again.';
        if (hadToken && window.Toast) Toast.warning(message);
        const isDesktop = window.location.protocol === 'file:' || typeof window.electronAPI !== 'undefined';
        if (isDesktop) {
            try {
                if (window.electronAPI && window.electronAPI.clearAuth) Promise.resolve(window.electronAPI.clearAuth()).catch(() => {});
            } catch (e) {}
            const authScreen = document.getElementById('desktop-auth-screen');
            if (authScreen) {
                authScreen.style.display = 'flex';
                try {
                    if (window.DesktopAuth) {
                        const allowLogin = !!(DesktopAuth.config && DesktopAuth.config.enable_desktop_login);
                        DesktopAuth.switchTab(!window.activeLicense && allowLogin ? 'login' : 'license');
                        if (hadToken) DesktopAuth.showError(message);
                    }
                } catch (e) {}
            }
            return;
        }
        const base = getAppBasePath();
        if (window.location.pathname === base) return;
        setTimeout(() => { window.location.href = base + '?login=1'; }, hadToken ? 1500 : 0);
    },

    async logout() {
        this.clearSession();
        if (window.electronAPI && window.electronAPI.clearAuth) {
            try { await window.electronAPI.clearAuth(); } catch(e) {}
        }
        try {
            await apiPost('/api/auth.php?action=logout', {});
        } catch(e) {}
        if (window.location.protocol === 'file:' || typeof window.electronAPI !== 'undefined') {
            const authScreen = document.getElementById('desktop-auth-screen');
            if (authScreen) {
                authScreen.style.display = 'flex';
                try {
                    if (window.DesktopAuth) {
                        const allowLogin = !!(DesktopAuth.config && DesktopAuth.config.enable_desktop_login);
                        DesktopAuth.switchTab(allowLogin ? 'login' : 'license');
                    }
                } catch (e) {}
            }
            else window.location.href = 'index.html';
        } else {
            window.location.href = getAppBasePath();
        }
    },

    setSession(token, user) {
        this.token = token;
        this.user  = user;
        localStorage.setItem(AUTH_TOKEN_KEY, token);
        localStorage.setItem(AUTH_USER_KEY, JSON.stringify(user));
    },

    /** true when the token's exp time has passed (unreadable tokens are left to the server) */
    tokenExpired(token) {
        try {
            const exp = JSON.parse(atob(String(token).split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).exp;
            return !!exp && exp <= Math.floor(Date.now() / 1000);
        } catch (e) {
            return false;
        }
    },

    getHeaders() {
        return {
            'Content-Type': 'application/json',
            'Authorization': this.token ? `Bearer ${this.token}` : '',
            'X-Authorization': this.token ? `Bearer ${this.token}` : '',
        };
    },

    requireAuth() {
        if (!this.isLoggedIn()) {
            if (window.location.protocol === 'file:' || typeof window.electronAPI !== 'undefined') {
                const authScreen = document.getElementById('desktop-auth-screen');
                if (authScreen) authScreen.style.display = 'flex';
                return false;
            }
            window.location.href = getAppBasePath() + '?login=1';
            return false;
        }
        return true;
    },

    async sync() {
        if (!this.isLoggedIn()) return null;
        try {
            const data = await apiGet('/api/auth.php?action=me');
            if (data && data.user) {
                this.user = data.user;
                localStorage.setItem(AUTH_USER_KEY, JSON.stringify(data.user));
                if (data.credits_per_minute) {
                    window.creditsPerMin = parseFloat(data.credits_per_minute);
                    try { localStorage.setItem('vidrush_credits_per_minute', String(window.creditsPerMin)); } catch (e) {}
                    if (window.Dashboard && typeof window.Dashboard.refreshCreditRate === 'function') {
                        window.Dashboard.refreshCreditRate();
                    }
                }
                if (data.words_per_minute) {
                    window.wordsPerMin = parseFloat(data.words_per_minute) || 150;
                }
                if (data.cancel_refund_max_percent !== undefined) window.cancelRefundMaxPercent = Number(data.cancel_refund_max_percent);
                if (data.refund_failed_jobs !== undefined) window.refundFailedJobs = !!data.refund_failed_jobs;
                if (data.enable_ai_script_generator !== undefined) {
                    window.enableAiScriptGenerator = String(data.enable_ai_script_generator);
                    localStorage.setItem('vidrush_enable_ai_script', window.enableAiScriptGenerator);
                    if (window.Dashboard && typeof window.Dashboard.applyScriptModeSettings === 'function') {
                        window.Dashboard.applyScriptModeSettings();
                    }
                }
                if (data.enable_image_pacing !== undefined) {
                    window.enableImagePacing = String(data.enable_image_pacing);
                    localStorage.setItem('vidrush_enable_image_pacing', window.enableImagePacing);
                    if (window.Dashboard && typeof window.Dashboard.applyImagePacingSettings === 'function') {
                        window.Dashboard.applyImagePacingSettings();
                    }
                }
                if (data.enable_ai_videos !== undefined) {
                    window.enableAiVideos = String(data.enable_ai_videos);
                    localStorage.setItem('vidrush_enable_ai_videos', window.enableAiVideos);
                    if (window.Dashboard && typeof window.Dashboard.applyVisualSourceSettings === 'function') {
                        window.Dashboard.applyVisualSourceSettings();
                    }
                }
                return data.user;
            }
        } catch(e) {
            console.warn('Auth sync failed:', e.message);
        }
        return this.user;
    }
};
window.Auth = Auth;

/**
 * License status shown in place of credits (website and desktop app).
 * Newer servers send user.license_active / license_expires_at / license_days_left; older ones only
 * is_unlimited + unlimited_expires_at, and the desktop app may also have a saved license (window.activeLicense).
 * Returns { kind: 'trial' | 'active' | 'admin' | 'none', expiresAt, daysLeft, lifetime, trialVideosLeft }
 */
window.vpLicenseStatus = function (user) {
    user = user || (window.Auth && Auth.user) || {};
    const when = (s) => (s ? Date.parse(String(s).replace(' ', 'T')) : NaN);
    const now = Date.now();
    if (window.isTrialMode || String(user.email || '').startsWith('trial_')) {
        const left = window.trialConsumed ? 0 : (window.trialVideosRemaining ?? 1);
        return { kind: 'trial', expiresAt: null, daysLeft: null, lifetime: false, trialVideosLeft: Math.max(0, Number(left) || 0) };
    }
    const lic = (window.activeLicense && window.activeLicense.key_code) ? window.activeLicense : null;
    const yes = (v) => v === true || v === 1 || v === '1';
    let expiresAt = user.license_expires_at || null;
    let active;
    if (user.license_active !== undefined && user.license_active !== null) {
        active = yes(user.license_active);
    } else if (yes(user.is_unlimited)) {
        expiresAt = expiresAt || user.unlimited_expires_at || null;
        active = !expiresAt || !(when(expiresAt) <= now);
    } else if (lic) {
        expiresAt = expiresAt || lic.expires_at || null;
        active = !expiresAt || !(when(expiresAt) <= now);
    } else {
        active = false;
    }
    if (!expiresAt && lic && lic.expires_at) expiresAt = lic.expires_at;
    let daysLeft = null;
    if (user.license_days_left !== undefined && user.license_days_left !== null && isFinite(Number(user.license_days_left))) {
        daysLeft = Math.max(0, Math.floor(Number(user.license_days_left)));
    } else if (expiresAt && isFinite(when(expiresAt))) {
        daysLeft = Math.max(0, Math.ceil((when(expiresAt) - now) / 86400000));
    }
    if (!active && user.role === 'admin') return { kind: 'admin', expiresAt: null, daysLeft: null, lifetime: false };
    const lifetime = active && (!expiresAt || (daysLeft !== null && daysLeft > 3650));
    return { kind: active ? 'active' : 'none', expiresAt, daysLeft: active ? daysLeft : 0, lifetime };
};

/** "Unlimited · 12 days left", "Free trial · 1 video" or "No active license" */
window.vpLicenseLabel = function (st) {
    st = st || window.vpLicenseStatus();
    if (st.kind === 'trial') return `Free trial · ${st.trialVideosLeft} video${st.trialVideosLeft === 1 ? '' : 's'}`;
    if (st.kind === 'admin') return 'Admin access';
    if (st.kind !== 'active') return 'No active license';
    if (st.lifetime) return 'Unlimited · Lifetime';
    if (st.daysLeft === null) return 'Unlimited';
    return `Unlimited · ${st.daysLeft} day${st.daysLeft === 1 ? '' : 's'} left`;
};

/** A license date as "6 Dec 2026" ('—' when there is none) */
window.vpFormatDate = function (s) {
    if (!s) return '—';
    const d = new Date(String(s).replace(' ', 'T'));
    return isNaN(d) ? '—' : d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
};

function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}
window.escapeHtml = escapeHtml;

// Calls that answer 401 for a wrong password etc. (not an expired session)
var VP_AUTH_ACTIONS = /auth\.php\?action=(login|register|verify_code|resend_code|forgot_password|reset_password|logout)\b|license\.php\?action=(activate|check|migrate_email_user|public_config)\b/;

/**
 * One place for "the server says this session is no longer valid" (HTTP 401).
 * Desktop with a license: get a fresh sign-in from the license once and repeat the request.
 * Otherwise the session is cleared and a friendly "please sign in again" is shown.
 * Always throws (or returns the repeated request's result) so callers never get undefined.
 */
async function vpHandleUnauthorized(url, data, sentToken, retry) {
    if (retry && typeof window.refreshDesktopLicenseToken === 'function') {
        let refreshed = false;
        try { refreshed = await window.refreshDesktopLicenseToken(); } catch (e) { refreshed = false; }
        if (refreshed) return retry();
        // Local-only: a failed refresh must never loop back into another request.
        if (window.__VP_LOCAL_ONLY__) return data == null ? { success: false } : data;
    }
    if (window.__VP_LOCAL_ONLY__) return data == null ? { success: false } : data;
    Auth.sessionExpired(!!sentToken);
    const err = new Error(sentToken ? 'Your session expired — please sign in again.' : 'Please sign in to continue.');
    err.status = 401;
    err.sessionExpired = true;
    err.detail = data && data.error;
    throw err;
}

// Global API helpers
async function apiGet(url, _isRetry) {
    Auth.init();
    const sentToken = Auth.token;
    const res = await fetch(resolveUrl(url), { headers: Auth.getHeaders() });
    let data;
    try {
        data = await res.json();
    } catch(e) {
        const err = new Error(`Local-only mode: the request could not be completed (status ${res.status}).`);
        err.status = res.status;
        if (res.status === 401 && !VP_AUTH_ACTIONS.test(url)) {
            return vpHandleUnauthorized(url, null, sentToken, _isRetry ? null : () => apiGet(url, true));
        }
        throw err;
    }
    if (res.status === 401 && !VP_AUTH_ACTIONS.test(url)) {
        return vpHandleUnauthorized(url, data, sentToken, _isRetry ? null : () => apiGet(url, true));
    }
    if (!data.success && data.error) {
        const err = new Error(data.error);
        err.status = res.status;
        throw err;
    }
    return data;
}
window.apiGet = apiGet;

async function apiPost(url, body = {}, _isRetry) {
    Auth.init();
    const sentToken = Auth.token;
    const res = await fetch(resolveUrl(url), {
        method: 'POST',
        headers: Auth.getHeaders(),
        body: JSON.stringify(body),
    });
    let data;
    try {
        data = await res.json();
    } catch(e) {
        const err = new Error(`Local-only mode: the request could not be completed (status ${res.status}).`);
        err.status = res.status;
        if (res.status === 401 && !VP_AUTH_ACTIONS.test(url)) {
            return vpHandleUnauthorized(url, null, sentToken, _isRetry ? null : () => apiPost(url, body, true));
        }
        throw err;
    }
    if (res.status === 401 && !VP_AUTH_ACTIONS.test(url)) {
        return vpHandleUnauthorized(url, data, sentToken, _isRetry ? null : () => apiPost(url, body, true));
    }
    if (!data.success && data.error) {
        const err = new Error(data.error);
        err.status = res.status;
        throw err;
    }
    return data;
}
window.apiPost = apiPost;

async function apiUpload(url, formData) {
    Auth.init();
    try {
        const headers = {};
        if (Auth.token) {
            headers['Authorization'] = `Bearer ${Auth.token}`;
        }
        const res = await fetch(resolveUrl(url), {
            method: 'POST',
            headers: headers,
            body: formData,
        });
        let data;
        try {
            data = await res.json();
        } catch(e) {
            throw new Error(`Local-only mode: the request could not be completed (status ${res.status}).`);
        }
        if (!data.success && data.error) throw new Error(data.error);
        return data;
    } catch(err) {
        throw err;
    }
}
window.apiUpload = apiUpload;

async function apiDelete(url) {
    Auth.init();
    try {
        const res = await fetch(resolveUrl(url), { method: 'DELETE', headers: Auth.getHeaders() });
        let data;
        try {
            data = await res.json();
        } catch(e) {
            throw new Error(`Local-only mode: the request could not be completed (status ${res.status}).`);
        }
        if (!data.success && data.error) throw new Error(data.error);
        return data;
    } catch(err) {
        throw err;
    }
}
window.apiDelete = apiDelete;

// Toast notification system
var Toast = window.Toast || {
    container: null,
    init() {
        if (!this.container) {
            this.container = document.createElement('div');
            this.container.className = 'toast-container';
            document.body.appendChild(this.container);
        }
    },
    show(message, type = 'info', duration = 4000) {
        this.init();
        const icons = { 
            success: '<i data-lucide="check-circle" style="color:var(--success)"></i>', 
            error: '<i data-lucide="alert-circle" style="color:var(--danger)"></i>', 
            warning: '<i data-lucide="alert-triangle" style="color:var(--warning)"></i>', 
            info: '<i data-lucide="info" style="color:var(--primary-light)"></i>' 
        };
        // Replace an identical live toast instead of stacking duplicates.
        // Long runs can legitimately finish while an earlier success is still
        // visible; the user only needs one copy of the same message.
        const duplicate = Array.prototype.slice.call(this.container.children).find(function (node) {
            const msg = node.querySelector && node.querySelector('.toast-msg');
            return node.classList && node.classList.contains(type) && msg &&
                (msg.textContent || '') === message;
        });
        if (duplicate) duplicate.remove();
        const toast = document.createElement('div');
        toast.className = `toast ${type}`;
        toast.innerHTML = `
            <span class="toast-icon">${icons[type] || icons.info}</span>
            <span class="toast-msg">${message}</span>
            <button type="button" class="toast-close" onclick="this.parentElement.remove()" aria-label="Dismiss"><i data-lucide="x"></i></button>
        `;
        this.container.appendChild(toast);
        if (typeof lucide !== 'undefined') lucide.createIcons();
        setTimeout(() => toast.remove(), duration);
    },
    success: (msg) => Toast.show(msg, 'success'),
    error:   (msg) => Toast.show(msg, 'error', 6000),
    warning: (msg) => Toast.show(msg, 'warning'),
    info:    (msg) => Toast.show(msg, 'info'),
};
window.Toast = Toast;

// Utility helpers
function formatDate(dateStr) {
    if (!dateStr) return 'N/A';
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return String(dateStr);
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}
window.formatDate = formatDate;

function formatBytes(bytes) {
    if (!bytes) return 'N/A';
    if (bytes < 1024)       return bytes + ' B';
    if (bytes < 1024**2)    return (bytes / 1024).toFixed(1) + ' KB';
    if (bytes < 1024**3)    return (bytes / 1024**2).toFixed(1) + ' MB';
    return (bytes / 1024**3).toFixed(1) + ' GB';
}
window.formatBytes = formatBytes;

function formatDuration(secs) {
    if (!secs) return 'N/A';
    const m = Math.floor(secs / 60);
    const s = Math.floor(secs % 60);
    return m > 0 ? `${m}m ${s}s` : `${s}s`;
}
window.formatDuration = formatDuration;

function setLoading(btn, loading = true) {
    if (loading) {
        btn.dataset.originalText = btn.innerHTML;
        btn.classList.add('btn-loading');
        btn.disabled = true;
    } else {
        btn.innerHTML = btn.dataset.originalText || btn.innerHTML;
        btn.classList.remove('btn-loading');
        btn.disabled = false;
    }
}
window.setLoading = setLoading;

/**
 * Global Email Verification UI Handler
 * Called by all register form submit handlers across pages.
 * If server requires OTP verification, renders an inline code entry UI.
 */
async function handleRegistrationWithVerification(nameVal, emailVal, passwordVal, formContainer, redirectUrl = 'dashboard') {
    const btn = formContainer.querySelector('#btn-reg-submit') || formContainer.querySelector('button[type="submit"]');
    const errEl = formContainer.querySelector('#reg-error-msg');
    if (errEl) errEl.classList.add('hidden');
    if (btn) { btn.disabled = true; btn.textContent = 'Creating account...'; }

    try {
        const res = await Auth.register(nameVal, emailVal, passwordVal);

        if (res.requires_verification) {
            // Render OTP verification UI inside the form container
            renderVerificationUI(formContainer, emailVal, redirectUrl);
            return;
        }

        // Direct registration (verification disabled)
        window.location.href = redirectUrl;
    } catch(err) {
        if (errEl) {
            errEl.textContent = err.message || 'Registration failed';
            errEl.classList.remove('hidden');
        }
        if (btn) { btn.disabled = false; btn.textContent = 'Start Creating Free'; }
    }
}
window.handleRegistrationWithVerification = handleRegistrationWithVerification;

function renderVerificationUI(container, email, redirectUrl) {
    const logoSrc = resolveUrl('/assets/img/logo.webp');
    container.innerHTML = `
        <div style="text-align:center; padding:0.25rem 0">
            <div style="display:flex; justify-content:center; align-items:center; margin-bottom:1.15rem">
                <div style="position:relative; width:62px; height:62px; border-radius:20px; background:radial-gradient(circle, rgba(190,255,0,0.18) 0%, rgba(10,10,14,0.9) 100%); display:flex; align-items:center; justify-content:center; border:1px solid rgba(190,255,0,0.35); box-shadow:0 0 24px rgba(190,255,0,0.25)">
                    <img src="${logoSrc}" alt="VidPulse Logo" style="width:40px; height:40px; object-fit:contain; filter:drop-shadow(0 0 8px rgba(190,255,0,0.6));" onerror="this.onerror=null; this.src='assets/img/logo.webp';" />
                </div>
            </div>
            <h3 style="font-family:'Plus Jakarta Sans', sans-serif; font-size:1.2rem; font-weight:800; color:#fff; margin-bottom:0.35rem; letter-spacing:-0.4px">Verify Your Email</h3>
            <p style="font-family:'Plus Jakarta Sans', sans-serif; font-size:0.82rem; color:#94A3B8; line-height:1.5; margin-bottom:1.35rem">
                We sent a <strong style="color:#BEFF00; font-weight:800">6-digit security code</strong> to<br>
                <strong style="color:#fff">${escapeHtml(email)}</strong>
            </p>

            <div id="otp-input-row" style="display:flex; justify-content:center; gap:8px; margin-bottom:1.1rem">
                <input type="text" maxlength="1" class="otp-digit" data-idx="0" style="width:44px; height:52px; text-align:center; font-size:1.35rem; font-weight:800; border-radius:12px; border:2px solid rgba(255,255,255,0.12); background:rgba(255,255,255,0.04); color:#fff; outline:none; caret-color:#BEFF00; font-family:'Plus Jakarta Sans', sans-serif" />
                <input type="text" maxlength="1" class="otp-digit" data-idx="1" style="width:44px; height:52px; text-align:center; font-size:1.35rem; font-weight:800; border-radius:12px; border:2px solid rgba(255,255,255,0.12); background:rgba(255,255,255,0.04); color:#fff; outline:none; caret-color:#BEFF00; font-family:'Plus Jakarta Sans', sans-serif" />
                <input type="text" maxlength="1" class="otp-digit" data-idx="2" style="width:44px; height:52px; text-align:center; font-size:1.35rem; font-weight:800; border-radius:12px; border:2px solid rgba(255,255,255,0.12); background:rgba(255,255,255,0.04); color:#fff; outline:none; caret-color:#BEFF00; font-family:'Plus Jakarta Sans', sans-serif" />
                <div style="display:flex; align-items:center; color:rgba(255,255,255,0.2); font-size:1.2rem; font-weight:300">—</div>
                <input type="text" maxlength="1" class="otp-digit" data-idx="3" style="width:44px; height:52px; text-align:center; font-size:1.35rem; font-weight:800; border-radius:12px; border:2px solid rgba(255,255,255,0.12); background:rgba(255,255,255,0.04); color:#fff; outline:none; caret-color:#BEFF00; font-family:'Plus Jakarta Sans', sans-serif" />
                <input type="text" maxlength="1" class="otp-digit" data-idx="4" style="width:44px; height:52px; text-align:center; font-size:1.35rem; font-weight:800; border-radius:12px; border:2px solid rgba(255,255,255,0.12); background:rgba(255,255,255,0.04); color:#fff; outline:none; caret-color:#BEFF00; font-family:'Plus Jakarta Sans', sans-serif" />
                <input type="text" maxlength="1" class="otp-digit" data-idx="5" style="width:44px; height:52px; text-align:center; font-size:1.35rem; font-weight:800; border-radius:12px; border:2px solid rgba(255,255,255,0.12); background:rgba(255,255,255,0.04); color:#fff; outline:none; caret-color:#BEFF00; font-family:'Plus Jakarta Sans', sans-serif" />
            </div>

            <div id="otp-error-msg" style="color:var(--danger, #ef4444); font-size:0.8rem; margin-bottom:0.75rem; display:none; font-family:'Plus Jakarta Sans', sans-serif"></div>

            <button type="button" id="btn-verify-code" style="width:100%; padding:0.85rem; border:none; border-radius:12px; background:linear-gradient(135deg, #BEFF00, #95D600); color:#0A0A0E; font-weight:800; font-size:0.92rem; cursor:pointer; letter-spacing:0.3px; transition:all 0.2s; font-family:'Plus Jakarta Sans', sans-serif; box-shadow:0 0 20px rgba(190,255,0,0.25)">
                Verify & Activate Account
            </button>

            <div style="margin-top:1.15rem; font-size:0.78rem; color:#64748B; font-family:'Plus Jakarta Sans', sans-serif">
                Didn't receive the email?
                <button type="button" id="btn-resend-otp" style="background:none; border:none; color:#BEFF00; font-weight:700; cursor:pointer; padding:0; font-size:0.78rem; font-family:'Plus Jakarta Sans', sans-serif">Resend Code</button>
                <span id="resend-timer" style="display:none; color:#F59E0B; font-weight:600"></span>
            </div>
        </div>
    `;

    // Wire up OTP digit inputs — auto-advance, backspace, paste
    const digits = container.querySelectorAll('.otp-digit');
    digits.forEach((inp, i) => {
        inp.addEventListener('input', (e) => {
            const val = e.target.value.replace(/[^0-9]/g, '');
            e.target.value = val.slice(0, 1);
            if (val && i < digits.length - 1) digits[i + 1].focus();
            // Auto-submit when all 6 filled
            const code = getOtpCode(digits);
            if (code.length === 6) submitOtpCode(email, code, container, redirectUrl);
            // Highlight border
            e.target.style.borderColor = val ? '#BEFF00' : 'rgba(255,255,255,0.12)';
        });
        inp.addEventListener('keydown', (e) => {
            if (e.key === 'Backspace' && !e.target.value && i > 0) {
                digits[i - 1].focus();
                digits[i - 1].value = '';
                digits[i - 1].style.borderColor = 'rgba(255,255,255,0.12)';
            }
        });
        inp.addEventListener('focus', () => {
            inp.style.borderColor = '#BEFF00';
            inp.style.boxShadow = '0 0 0 3px rgba(190,255,0,0.15)';
        });
        inp.addEventListener('blur', () => {
            inp.style.boxShadow = 'none';
            if (!inp.value) inp.style.borderColor = 'rgba(255,255,255,0.12)';
        });
        // Handle paste of full code
        inp.addEventListener('paste', (e) => {
            e.preventDefault();
            const pasted = (e.clipboardData.getData('text') || '').replace(/[^0-9]/g, '').slice(0, 6);
            pasted.split('').forEach((ch, ci) => {
                if (digits[ci]) {
                    digits[ci].value = ch;
                    digits[ci].style.borderColor = '#BEFF00';
                }
            });
            if (pasted.length === 6) {
                digits[5].focus();
                submitOtpCode(email, pasted, container, redirectUrl);
            } else if (pasted.length > 0) {
                digits[Math.min(pasted.length, 5)].focus();
            }
        });
    });
    digits[0].focus();

    // Verify button
    container.querySelector('#btn-verify-code').addEventListener('click', () => {
        const code = getOtpCode(digits);
        if (code.length !== 6) {
            showOtpError(container, 'Please enter the complete 6-digit code.');
            return;
        }
        submitOtpCode(email, code, container, redirectUrl);
    });

    // Resend button with cooldown
    let resendCooldown = 45;
    const resendBtn = container.querySelector('#btn-resend-otp');
    const resendTimer = container.querySelector('#resend-timer');
    startResendTimer();

    resendBtn.addEventListener('click', async () => {
        if (resendCooldown > 0) return;
        resendBtn.textContent = 'Sending...';
        resendBtn.disabled = true;
        try {
            await Auth.resendCode(email);
            Toast.success('New verification code sent!');
            resendCooldown = 45;
            startResendTimer();
        } catch(e) {
            showOtpError(container, e.message || 'Failed to resend code');
        }
        resendBtn.textContent = 'Resend Code';
        resendBtn.disabled = false;
    });

    function startResendTimer() {
        resendBtn.style.display = 'none';
        resendTimer.style.display = 'inline';
        const iv = setInterval(() => {
            resendCooldown--;
            resendTimer.textContent = `(wait ${resendCooldown}s)`;
            if (resendCooldown <= 0) {
                clearInterval(iv);
                resendBtn.style.display = 'inline';
                resendTimer.style.display = 'none';
            }
        }, 1000);
    }
}

function getOtpCode(digits) {
    return Array.from(digits).map(d => d.value).join('');
}

function showOtpError(container, msg) {
    const el = container.querySelector('#otp-error-msg');
    if (el) { el.textContent = msg; el.style.display = 'block'; }
}

async function submitOtpCode(email, code, container, redirectUrl) {
    const btn = container.querySelector('#btn-verify-code');
    const errEl = container.querySelector('#otp-error-msg');
    if (errEl) errEl.style.display = 'none';
    if (btn) { btn.disabled = true; btn.textContent = 'Verifying...'; }

    try {
        await Auth.verifyCode(email, code);
        if (btn) {
            btn.style.background = 'linear-gradient(135deg, #22C55E, #16A34A)';
            btn.textContent = '✓ Verified! Redirecting...';
        }
        setTimeout(() => { window.location.href = redirectUrl; }, 800);
    } catch(e) {
        showOtpError(container, e.message || 'Invalid verification code');
        if (btn) { btn.disabled = false; btn.textContent = 'Verify & Activate Account'; }
        // Clear digits
        container.querySelectorAll('.otp-digit').forEach(d => { d.value = ''; d.style.borderColor = 'rgba(255,255,255,0.12)'; });
        container.querySelector('.otp-digit')?.focus();
    }
}

Auth.init();

/**
 * WhatsApp number at sign-up (required): added to every sign-up form on the page, styled like that form's
 * email field. Numbers are sent in international format (+923001234567); a local number such as
 * 0300 1234567 gets the country code guessed from the computer's time zone.
 */
var WhatsAppField = window.WhatsAppField || {
    // Admin > Settings > Sign-up form (remembered from the last visit until the server answers)
    rules: (() => { try { return JSON.parse(localStorage.getItem('vp_signup_rules') || 'null') || {}; } catch (e) { return {}; } })(),

    /** 'required' | 'optional' | 'hidden' for 'whatsapp'; 'required' | 'optional' for 'name' */
    mode(field) {
        const v = this.rules[field];
        if (field === 'name') return v === 'optional' ? 'optional' : 'required';
        return ['required', 'optional', 'hidden'].includes(v) ? v : 'required';
    },

    async loadRules() {
        try {
            const url = '/api/settings.php?public=1';
            const res = await fetch(typeof resolveUrl === 'function' ? resolveUrl(url) : url);
            const data = await res.json();
            const s = (data && data.settings) || {};
            this.rules = { whatsapp: s.signup_whatsapp || 'required', name: s.signup_name || 'required' };
            try { localStorage.setItem('vp_signup_rules', JSON.stringify(this.rules)); } catch (e) {}
            this.apply();
        } catch (e) { /* keep the remembered rules; the server checks them anyway */ }
    },

    /** Shows each sign-up field as the admin set it: required, optional or hidden */
    apply() {
        const wa = this.mode('whatsapp');
        document.querySelectorAll('#reg-whatsapp').forEach(input => {
            const wrap = input.closest('[data-wa-wrap]') || input.parentElement;
            if (wrap) wrap.style.display = wa === 'hidden' ? 'none' : '';
            input.required = wa === 'required';
            const label = wrap && wrap.querySelector('label');
            if (label) label.textContent = wa === 'optional' ? 'WhatsApp Number (optional)' : 'WhatsApp Number';
        });
        const nameOptional = this.mode('name') === 'optional';
        document.querySelectorAll('#reg-name').forEach(input => {
            input.required = !nameOptional;
            if (!input.dataset.vpPlaceholder) input.dataset.vpPlaceholder = input.getAttribute('placeholder') || '';
            input.setAttribute('placeholder', nameOptional ? (input.dataset.vpPlaceholder + ' (optional)').trim() : input.dataset.vpPlaceholder);
        });
    },

    CODES: {
        'Asia/Karachi': '+92', 'Asia/Kolkata': '+91', 'Asia/Calcutta': '+91', 'Asia/Dhaka': '+880', 'Asia/Dubai': '+971',
        'Asia/Riyadh': '+966', 'Asia/Qatar': '+974', 'Asia/Kuwait': '+965', 'Asia/Bahrain': '+973', 'Asia/Muscat': '+968',
        'Europe/London': '+44', 'Asia/Kathmandu': '+977', 'Asia/Colombo': '+94', 'Asia/Kabul': '+93', 'Europe/Istanbul': '+90',
        'Africa/Cairo': '+20', 'Africa/Lagos': '+234', 'Africa/Nairobi': '+254', 'Asia/Jakarta': '+62', 'Asia/Manila': '+63',
        'Australia/Sydney': '+61', 'Europe/Berlin': '+49', 'Europe/Paris': '+33', 'Asia/Kuala_Lumpur': '+60', 'Asia/Singapore': '+65',
    },

    defaultCode() {
        let tz = '';
        try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) {}
        if (this.CODES[tz]) return this.CODES[tz];
        if (/^America\/(New_York|Chicago|Denver|Los_Angeles|Phoenix|Toronto|Vancouver|Detroit)/.test(tz)) return '+1';
        return '';
    },

    /** "+92 300-1234567", "0092...", "03001234567" -> "+923001234567" ('' when it cannot be a number) */
    normalize(value) {
        let n = String(value || '').replace(/[\s\-().\/]/g, '');
        if (n.startsWith('00')) n = '+' + n.slice(2);
        if (!n.startsWith('+')) {
            const code = this.defaultCode();
            if (!code) return n;
            n = code + n.replace(/^0+/, '');
        }
        return n;
    },

    valid(n) { return /^\+[1-9]\d{7,14}$/.test(n); },

    /** The number typed in the sign-up form on this page, checked; throws a clear message if missing/wrong.
     *  Returns '' when the admin made it optional and nothing was typed, or hid the field. */
    read(root) {
        const mode = this.mode('whatsapp');
        if (mode === 'hidden') return '';
        const el = (root && root.querySelector && root.querySelector('#reg-whatsapp')) || document.getElementById('reg-whatsapp');
        if (mode === 'optional' && !String(el ? el.value : '').trim()) return '';
        const n = this.normalize(el ? el.value : '');
        if (!this.valid(n)) {
            if (el) el.focus();
            throw new Error('Please enter your WhatsApp number with country code, for example +92 300 1234567.');
        }
        return n;
    },

    inject() {
        document.querySelectorAll('#reg-password').forEach(pw => {
            const form = pw.closest('form');
            if (!form || form.querySelector('#reg-whatsapp')) return;
            const email = form.querySelector('#reg-email');
            const block = email && email.parentElement !== form ? email.parentElement : null;
            const code = this.defaultCode();
            let wrap;
            if (block) {
                wrap = block.cloneNode(true);
                const label = wrap.querySelector('label');
                if (label) label.textContent = 'WhatsApp Number';
                wrap.querySelectorAll('input').forEach((inp, i) => { if (i > 0) inp.remove(); });
            } else {
                wrap = document.createElement('div');
                wrap.innerHTML = '<label>WhatsApp Number</label>';
                if (email) wrap.appendChild(email.cloneNode(false));
            }
            const input = wrap.querySelector('input') || document.createElement('input');
            if (!input.parentElement) wrap.appendChild(input);
            input.id = 'reg-whatsapp';
            input.name = 'whatsapp';
            input.type = 'tel';
            input.required = true;
            input.value = '';
            input.setAttribute('inputmode', 'tel');
            input.setAttribute('autocomplete', 'tel');
            input.setAttribute('placeholder', (code || '+92') + ' 300 1234567');
            input.removeAttribute('pattern');
            input.removeAttribute('minlength');
            const help = document.createElement('div');
            help.textContent = 'With country code. We use it for account help and important updates.';
            help.style.cssText = 'font-size:0.72rem; opacity:0.6; margin-top:5px; line-height:1.35;';
            wrap.appendChild(help);
            wrap.setAttribute('data-wa-wrap', '');
            input.addEventListener('blur', () => {
                const n = this.normalize(input.value);
                if (this.valid(n)) input.value = n;
            });
            input.addEventListener('input', () => input.setCustomValidity(''));
            input.addEventListener('invalid', () => input.setCustomValidity('Enter your WhatsApp number with country code, e.g. +92 300 1234567'));
            (block || email || pw).insertAdjacentElement('afterend', wrap);
        });
        this.apply();
    },
};
window.WhatsAppField = WhatsAppField;
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => { WhatsAppField.inject(); WhatsAppField.loadRules(); });
else { WhatsAppField.inject(); WhatsAppField.loadRules(); }
