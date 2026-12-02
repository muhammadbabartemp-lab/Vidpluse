/**
 * VidPulse AI Desktop - local-only session network guard + preset redirect
 *
 * Electron keeps ONE webRequest.onBeforeRequest listener per method per session,
 * so both jobs share this single listener:
 *
 *  1. Cancel every request to the legacy site host (including subdomains).
 *     This is defense in depth: the main-process http/https patch and the
 *     master-key protocol handler also refuse that host.
 *  2. Redirect the wizard's two preset GETs to their local servers. With the
 *     local-only config (apiBaseUrl = local://offline) there is no remote API
 *     host, so this part is a no-op — built-in/cached presets are used instead.
 *
 * Other hosts (Google, TikTok, Speechma, CDNs, localhost) are left untouched.
 */
const config = require('../../config');

const LEGACY_HOST = 'vidpulseai.site';

const LIST_PATHS = {
    '/api/image_presets.php': null,   // filled in below with the local port
    '/api/presets.php': null
};

function isLegacyHost(url) {
    try {
        const host = String(new URL(url).hostname || '').toLowerCase();
        return host === LEGACY_HOST || host.endsWith('.' + LEGACY_HOST);
    } catch (e) { return false; }
}

function installPresetRedirect(session) {
    return (async () => {
        try {
            const ImagePresets = require('./imagePresets');
            const CaptionPresets = require('./captionPresets');
            const [imagePort, captionPort] = await Promise.all([
                ImagePresets.ensureLocalServer(),
                CaptionPresets.ensureLocalServer()
            ]);
            LIST_PATHS['/api/image_presets.php'] = imagePort;
            LIST_PATHS['/api/presets.php'] = captionPort;
        } catch (err) {
            // Built-ins/caches are enough; the network guard must still be installed.
        }

        // No remote API host in local-only mode (local://offline). The redirect
        // below stays for compatibility but only fires if a real http(s) host
        // is ever configured locally.
        let apiHost = '';
        try {
            const parsed = new URL(config.apiBaseUrl);
            if (/^https?:$/.test(parsed.protocol)) apiHost = parsed.host;
        } catch (e) { /* no API host */ }

        // The single onBeforeRequest listener for this session.
        session.webRequest.onBeforeRequest(
            { urls: ['*://*/*'] },
            (details, callback) => {
                if (isLegacyHost(details.url)) {
                    console.warn('[NetworkGuard] blocked legacy-site request:', String(details.url).slice(0, 160));
                    callback({ cancel: true });
                    return;
                }

                if (apiHost && details.method === 'GET') {
                    let pathName = '';
                    try { pathName = new URL(details.url).pathname; } catch (e) { callback({}); return; }
                    const port = LIST_PATHS[pathName];
                    if (port) {
                        const query = details.url.includes('?') ? '?' + details.url.split('?').slice(1).join('?') : '';
                        callback({ redirectURL: `http://127.0.0.1:${port}${pathName}${query}` });
                        return;
                    }
                }
                callback({});
            });
        return true;
    })();
}

module.exports = { installPresetRedirect };
