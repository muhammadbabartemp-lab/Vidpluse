'use strict';

/**
 * ROUND 50 working-only Antigravity model catalog.
 *
 * Source of truth: scripts/audit-antigravity-models-r50.js against the live
 * CLIProxyAPI /v1/models list, probed on every saved Antigravity account.
 * Advertised but broken IDs are kept in UNAVAILABLE_MODELS so they can never
 * be selected in the UI or used by the router.
 */

const WORKING_MODELS = Object.freeze([
    'gemini-3-flash',
    'gemini-3.1-flash-image',
    'gemini-3.1-flash-lite',
    'gemini-3.8-flash-high',
    'gemini-3.5-flash-lite',
    'claude-opus-4-6-thinking',
    'claude-sonnet-4-6',
    'gemini-3.8-flash-tiered',
    'gemini-4-hydrogen-xhigh',
    'gpt-oss-120b-medium'
]);

const UNAVAILABLE_MODELS = Object.freeze([
    'claude-sonnet-5-5-high',
    'claude-opus-5-5-high',
    'gemini-4-argon-high',
    'gemini-4-carbon-high',
    'gemini-4-neon-xhigh'
]);

// The proxy sometimes answers with a shorter alias. Keep the advertised
// request ID as the canonical value in the UI and audit evidence.
const RESPONSE_ALIASES = Object.freeze({
    'gemini-3.8-flash-n': 'gemini-3.8-flash-high',
    'gemini-4-hydrogen': 'gemini-4-hydrogen-xhigh'
});

const WORKING_SET = new Set(WORKING_MODELS);

function isWorking(model) {
    return WORKING_SET.has(String(model || '').trim());
}

function filterWorking(models) {
    return (Array.isArray(models) ? models : []).map(m => String(m && m.id ? m.id : m))
        .filter(m => WORKING_SET.has(m));
}

module.exports = { WORKING_MODELS, UNAVAILABLE_MODELS, RESPONSE_ALIASES, isWorking, filterWorking };
