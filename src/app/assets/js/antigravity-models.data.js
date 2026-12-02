'use strict';

// ROUND 50 working-only Antigravity model catalog. Keep in sync with
// src/engine/antigravityModelCatalog.js and the audit evidence in
// screenshots/after/antigravity-model-audit-r50/evidence.json.

window.ANTIGRAVITY_MODEL_CATALOG = Object.freeze({
    working: Object.freeze([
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
    ]),
    unavailable: Object.freeze([
        'claude-sonnet-5-5-high',
        'claude-opus-5-5-high',
        'gemini-4-argon-high',
        'gemini-4-carbon-high',
        'gemini-4-neon-xhigh'
    ]),
    aliases: Object.freeze({
        'gemini-3.8-flash-n': 'gemini-3.8-flash-high',
        'gemini-4-hydrogen': 'gemini-4-hydrogen-xhigh'
    })
});
