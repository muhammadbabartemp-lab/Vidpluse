/**
 * VidRush / VidPulse - Shared API Client & Helpers
 *
 * LOCAL-ONLY build: every first-party API request is answered on this device.
 * The renderer never asks the legacy site for anything (no config, no updates,
 * no stats, no cloud sync). Third-party services (Google/TikTok/Edge/Speechma/
 * local preset servers) still go through the real network untouched.
 */

// Hard switch the rest of the renderer / main process can read.
window.__VP_LOCAL_ONLY__ = true;

// Shared HTML escape
if (typeof window.escapeHtml === 'undefined') {
    window.escapeHtml = function(str) {
        if (str === null || str === undefined) return '';
        return String(str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#039;');
    };
}

(function () {
    'use strict';

    var LEGACY_HOST_RE = /(^|\.)vidpulseai\.site$/i;
    var API_FILE_RE    = /(?:^|\/)api\/([A-Za-z0-9_\-]+\.php)(?=[?#:]|$)/i;
    var HAS_SCHEME_RE  = /^[a-z][a-z0-9+.\-]*:/i;

    var KEY_HISTORY  = 'vidpulse_local_history';
    var KEY_PREFS    = 'vidpulse_local_preferences';
    var KEY_SETTINGS = 'vidpulse_local_settings';

    // Keep a direct reference before installing the wrapper.
    var nativeFetch = window.fetch;

    function isLegacyUrl(s) {
        if (typeof s !== 'string') return false;
        try {
            var base = (window.location && window.location.href) || 'http://local/';
            return LEGACY_HOST_RE.test(new URL(s, base).hostname);
        } catch (e) {
            return /(?:^|\/\/)(?:[^\/?#@]*@)?(?:[^\/?#]+\.)?vidpulseai\.site(?=[/?#:]|$)/i.test(s);
        }
    }

    /** Relative first-party API call: api/foo.php, /api/foo.php, /path/api/foo.php */
    function isLocalApiUrl(s) {
        if (typeof s !== 'string') return false;
        if (HAS_SCHEME_RE.test(s) || s.indexOf('//') === 0) return false;
        return API_FILE_RE.test(s);
    }

    function urlOf(input) {
        if (typeof input === 'string') return input;
        if (input && typeof input === 'object' && typeof input.url === 'string') return input.url;
        return '';
    }

    /** A real Response when available, otherwise a minimal compatible object. */
    function makeResponse(data, status) {
        status = status || 200;
        var text;
        try { text = typeof data === 'string' ? data : JSON.stringify(data); }
        catch (e) { text = '{}'; }
        if (typeof Response === 'function') {
            try {
                return new Response(text, {
                    status: status,
                    headers: { 'Content-Type': 'application/json' }
                });
            } catch (e) { /* older webview: use the shim below */ }
        }
        return {
            ok: status >= 200 && status < 300,
            status: status,
            statusText: status === 503 ? 'Service Unavailable' : 'OK',
            headers: { get: function () { return 'application/json'; } },
            json: function () { return Promise.resolve(JSON.parse(text)); },
            text: function () { return Promise.resolve(text); },
            clone: function () { return makeResponse(data, status); }
        };
    }

    function query(url) {
        var out = {};
        var qs = String(url || '').split('?')[1] || '';
        qs.split('&').forEach(function (pair) {
            if (!pair) return;
            var i = pair.indexOf('='), k, v;
            try {
                k = decodeURIComponent(i < 0 ? pair : pair.slice(0, i));
                v = i < 0 ? '' : decodeURIComponent(pair.slice(i + 1));
            } catch (e) {
                k = pair;
                v = i < 0 ? '' : pair.slice(i + 1);
            }
            out[k] = v;
        });
        return out;
    }

    function bodyOf(init) {
        if (!init || init.body == null) return {};
        var b = init.body;
        if (typeof b === 'string') {
            try { return JSON.parse(b) || {}; } catch (e) { return {}; }
        }
        if (typeof FormData !== 'undefined' && b instanceof FormData) {
            var o = {};
            try { b.forEach(function (v, k) { o[k] = v; }); } catch (e) {}
            return o;
        }
        return {};
    }

    function read(key, fallback) {
        try {
            var raw = window.localStorage && localStorage.getItem(key);
            if (raw == null) return fallback;
            var value = JSON.parse(raw);
            return value == null ? fallback : value;
        } catch (e) { return fallback; }
    }

    function write(key, value) {
        try {
            if (window.localStorage) localStorage.setItem(key, JSON.stringify(value));
        } catch (e) {}
    }

    /** Generic safe answer: common collections are always present so callers never crash. */
    function shape(extra) {
        return Object.assign({
            success: true,
            items: [],
            presets: [],
            voices: [],
            locales: [],
            folders: [],
            videos: [],
            plans: [],
            settings: {},
            data: []
        }, extra || {});
    }

    /**
     * Answer a relative /api/... request entirely on this PC.
     * Exposed on window for debugging: `await window.localApiResponse(url, init)`.
     */
    async function localApiResponse(url, init) {
        var u = String(url || '');
        var q = query(u);
        var action = String(q.action || '').toLowerCase();
        var body = bodyOf(init);
        var method = String((init && init.method) || 'GET').toUpperCase();
        var match = u.match(API_FILE_RE);
        var file = match ? match[1].toLowerCase() : '';
        var api = window.electronAPI;

        switch (file) {
            case 'license.php':
                if (action === 'public_config') {
                    return shape({
                        monetization_mode: 'license',
                        enable_desktop_login: false,
                        enable_public_signup: false,
                        enable_trial: false
                    });
                }
                if (action === 'activate' || action === 'check') {
                    var fn = action === 'activate' ? 'localLicenseActivate' : 'localLicenseCheck';
                    var args = action === 'activate'
                        ? [body.key_code || body.key || '', body.device_id || '']
                        : [body.lease || body.license || window.activeLicense || body.key_code || null, body.device_id || ''];
                    if (api && typeof api[fn] === 'function') {
                        try {
                            var result = await api[fn].apply(api, args);
                            if (result && typeof result === 'object') return shape(result);
                        } catch (e) { /* fall through to local error */ }
                    }
                    return shape({ success: false, error: 'Local-only mode: no local license service available' });
                }
                return shape();

            case 'trial.php':
                if (action === 'check') return shape({ success: false, eligible: false, consumed: false });
                if (action === 'consume') return shape({ success: true, consumed: true });
                return shape();

            case 'auth.php': {
                if ((action === 'me' || action === 'summary') && api && typeof api.localOfflineSession === 'function') {
                    try {
                        var session = await api.localOfflineSession(body.device_id || q.device_id || '');
                        if (session && typeof session === 'object') return shape(session);
                    } catch (e) { /* keep the benign answer below */ }
                }
                // There is no sign-in backend in a local-only build. Fail clearly
                // instead of a false success that would store a null token/session.
                if (/^(login|register|verify_code|resend_code|forgot_password|reset_password)$/.test(action)) {
                    return shape({ success: false, error: 'Local-only mode: sign-in is disabled on this PC. Your license is stored locally.' });
                }
                if (action === 'logout') return shape({ success: true });
                return shape({ user: null, token: null, today: {}, plan: {}, videos: {} });
            }

            case 'history.php': {
                var hist = read(KEY_HISTORY, { videos: [], folders: [] });
                if (!hist || typeof hist !== 'object') hist = { videos: [], folders: [] };
                hist.videos = Array.isArray(hist.videos) ? hist.videos : [];
                hist.folders = Array.isArray(hist.folders) ? hist.folders : [];

                if (action === 'folders') return shape({ folders: hist.folders });
                if (action === 'folder_create') {
                    var folder = { id: 'local-' + Date.now(), name: body.name || 'New folder' };
                    hist.folders.push(folder);
                    write(KEY_HISTORY, hist);
                    return shape({ folder: folder, folders: hist.folders });
                }
                if (action === 'folder_rename') {
                    hist.folders.forEach(function (f) {
                        if (String(f.id) === String(body.folder_id)) f.name = body.name || f.name;
                    });
                    write(KEY_HISTORY, hist);
                    return shape({ folders: hist.folders });
                }
                if (action === 'folder_delete') {
                    hist.folders = hist.folders.filter(function (f) { return String(f.id) !== String(body.folder_id); });
                    write(KEY_HISTORY, hist);
                    return shape({ folders: hist.folders });
                }
                if (action === 'rename') {
                    hist.videos.forEach(function (v) {
                        if (String(v.id) === String(body.video_id)) v.title = body.title || v.title;
                    });
                    write(KEY_HISTORY, hist);
                    return shape();
                }
                if (action === 'move') {
                    hist.videos.forEach(function (v) {
                        if (String(v.id) === String(body.video_id)) v.folder_id = body.folder_id || null;
                    });
                    write(KEY_HISTORY, hist);
                    return shape();
                }
                // Clear every completed entry from My Videos; rendered files are kept.
                if (action === 'clear_completed') {
                    var before = hist.videos.length;
                    hist.videos = hist.videos.filter(function (v) {
                        return String(v.status || '').toLowerCase() !== 'completed';
                    });
                    write(KEY_HISTORY, hist);
                    return shape({
                        removed: before - hist.videos.length,
                        videos: hist.videos,
                        folders: hist.folders,
                        total: hist.videos.length,
                        pages: 1
                    });
                }
                // DELETE /api/history.php?video_id=... keeps edits on this PC.
                var videoId = q.video_id || body.video_id;
                if (videoId) {
                    hist.videos = hist.videos.filter(function (v) { return String(v.id) !== String(videoId); });
                    write(KEY_HISTORY, hist);
                }
                return shape({ videos: hist.videos, folders: hist.folders, total: hist.videos.length, pages: 1 });
            }

            case 'preferences.php': {
                var prefs = read(KEY_PREFS, {});
                if (!prefs || typeof prefs !== 'object') prefs = {};
                if (method !== 'GET') {
                    prefs = Object.assign({}, prefs, body);
                    if (body && body.name) {
                        var presets = Array.isArray(prefs.presets) ? prefs.presets.slice() : [];
                        var found = false;
                        presets.forEach(function (p) {
                            if (p && p.name === body.name) { Object.assign(p, body); found = true; }
                        });
                        if (!found) presets.push(Object.assign({}, body));
                        prefs.presets = presets;
                        prefs.default_preset = body.name;
                    }
                    if (body && body.channel_style) prefs.channel_style = body.channel_style;
                    write(KEY_PREFS, prefs);
                }
                return shape({
                    presets: Array.isArray(prefs.presets) ? prefs.presets : [],
                    default_preset: prefs.default_preset || '',
                    channel_style: prefs.channel_style || null
                });
            }

            case 'settings.php': {
                var settings = read(KEY_SETTINGS, {});
                if (!settings || typeof settings !== 'object') settings = {};
                if (method !== 'GET') {
                    settings = Object.assign({}, settings, body);
                    write(KEY_SETTINGS, settings);
                }
                // Settings are often flat (signup_*, feature toggles) as well as nested.
                return Object.assign(shape({ settings: settings }), settings);
            }

            case 'upload_audio.php':
            case 'transcribe_audio.php':
                return shape({ audio_path: '', duration: 0, script: '', scenes: [], word_count: 0 });

            default:
                // plans.php, voices.php, presets.php, image_presets.php, music.php,
                // status.php, help.php, admin*.php, vps.php, meta_ai_accounts.php,
                // upload*.php, save_editor.php, generate.php, app_*.php, ...
                return shape();
        }
    }
    window.localApiResponse = localApiResponse;

    // Install the wrapper once. Everything except the legacy host and local API
    // URLs is handed to the real fetch untouched (Google/TikTok/Speechma/CDNs/
    // 127.0.0.1 preset servers keep working).
    if (typeof nativeFetch === 'function') {
        var shim = function (input, options) {
            var u = urlOf(input);
            if (isLegacyUrl(u)) {
                return Promise.resolve(makeResponse({
                    success: false,
                    error: 'Local-only mode: external site is disabled'
                }, 503));
            }
            if (isLocalApiUrl(u)) {
                var opts = options || {};
                if (!options && input && typeof input === 'object') {
                    opts = { method: input.method || 'GET', headers: input.headers || {} };
                }
                return localApiResponse(u, opts).then(
                    function (data) { return makeResponse(data, 200); },
                    function () { return makeResponse(shape({ success: false, error: 'Local-only mode: request failed' }), 200); }
                );
            }
            return nativeFetch.apply(this, arguments);
        };
        shim.__vpLocalOnly = true;
        window.fetch = shim;
    }
})();
