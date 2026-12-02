/**
 * VidPulse AI Desktop - local-only network guard helpers
 * =====================================================
 * The desktop build has no web backend. This module is the single place (outside
 * ota/master-keys.js) that knows the legacy host so the rest of the app can block
 * it by calling isLegacySiteUrl() without repeating the literal.
 *
 * Other hosts — Google, TikTok, Speechma, Antigravity localhost, CDNs — are not
 * affected: they keep working exactly as before.
 */
'use strict';

// The legacy host and any subdomain of it are the only destinations refused.
const LEGACY_HOST = 'vidpulseai.site';
const LEGACY_HOST_RE = /(^|\.)vidpulseai\.site$/i;
const LOCAL_ONLY_MESSAGE = 'Local-only mode: online services are disabled';

function isLegacyHost(host) {
    return LEGACY_HOST_RE.test(String(host || '').toLowerCase());
}

function isLegacySiteUrl(url) {
    try {
        return isLegacyHost(new URL(String(url)).hostname);
    } catch (e) {
        return false;
    }
}

function offlineError(message = LOCAL_ONLY_MESSAGE) {
    const err = new Error(message);
    err.code = 'LOCAL_ONLY';
    return err;
}

/** JSON body used by every local block response. */
function legacyBlockBody() {
    return { success: false, error: LOCAL_ONLY_MESSAGE, local_only: true };
}

module.exports = {
    LEGACY_HOST,
    LEGACY_HOST_RE,
    LOCAL_ONLY_MESSAGE,
    isLegacyHost,
    isLegacySiteUrl,
    offlineError,
    legacyBlockBody,
};
