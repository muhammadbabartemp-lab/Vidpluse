/**
 * ROUND 52 fast gate for the Create Video path.
 *
 * Reproduces the live shape: the account looks connected (token unexpired,
 * proxy online) but every Antigravity call is rejected with AG_LOCATION.
 * Requirements:
 *   - the real reason reaches the job log (not a vague "busy")
 *   - the job stays local (no cloud AI call)
 *   - every script sentence survives in the local scene split
 *
 * Plain Node, no network: node scripts/test-create-video-blocked-account-r50.js
 */
'use strict';

const path = require('path');
const ROOT = 'D:/Downloads/Vidpluse';
const AG = require(path.join(ROOT, 'src', 'engine', 'antigravityManager.js'));
const apiClient = require(path.join(ROOT, 'src', 'engine', 'apiClient.js'));
const Worker = require(path.join(ROOT, 'src', 'engine', 'localPipelineWorker.js'));

let failures = 0;
function pass(label, detail) { console.log('PASS ' + label + (detail ? ' — ' + detail : '')); }
function fail(label, detail) { failures++; console.error('FAIL ' + label + (detail ? ' — ' + detail : '')); process.exitCode = 1; }
function ok(cond, msg) { if (!cond) throw new Error(msg); }
function patch(obj, name, fn) {
    const prev = obj[name];
    obj[name] = fn;
    return () => { obj[name] = prev; };
}

const SENTENCES = [
    'Three men walked out of a Death Valley canyon on a June morning moving fast.',
    'They had run out of water two days earlier and were trying to reach the road.',
    'One of them later said the silence of the desert felt louder than any city.',
    'Rescuers found them near the highway and drove them to a hospital in Baker.'
];

function makeLocationError() {
    const e = new Error('Gemini Code Assist is not available in this Google account\'s current location (UNSUPPORTED_LOCATION). Use a supported network region or add an eligible Google account, then click Refresh.');
    e.code = 'AG_LOCATION';
    return e;
}

(async () => {
    const future = new Date(Date.now() + 3600 * 1000).toISOString();
    const sources = [];
    let cloudCalls = 0;
    const restores = [
        patch(AG, 'listAccounts', () => [{
            email: 'blocked@example.com',
            file: 'antigravity-blocked@example.com.json',
            expired: future,
            disabled: false
        }]),
        patch(AG, 'listManagedCredentials', async () => [{
            email: 'blocked@example.com',
            file: 'antigravity-blocked@example.com.json',
            status: 'active',          // looks healthy — the exact trap
            unavailable: false,
            disabled: false,
            reasonCode: 'AG_AUTH',
            friendlyReason: 'ok'
        }]),
        patch(AG, 'checkProxyStatus', async () => ({
            online: true,
            accountsCount: 1,
            accounts: [{ email: 'blocked@example.com', expired: future }],
            models: ['gemini-3-flash'],
            settings: { enabled: true, primaryModel: 'gemini-3-flash', scriptModel: 'gemini-3-flash' }
        })),
        patch(AG, 'ensureProxyRunning', async () => true),
        patch(AG, 'chatCompletion', async () => { throw makeLocationError(); }),
        patch(apiClient, 'planScenes', async () => { cloudCalls++; return []; }),
        patch(apiClient, 'postJson', async () => { cloudCalls++; throw new Error('harness: cloud must not be called'); })
    ];

    try {
        const script = SENTENCES.join(' ');
        const scenes = await Worker.planWithAi(
            'job-test', script, 'Death Valley survival story', '16:9',
            'ai_images', null, ['ai_images'],
            (msg) => { sources.push(String(msg)); },
            { image_pacing: '0', image_source: 'ai_images' }
        );

        const narration = (scenes || []).map(s => String((s && (s.narration || s.text)) || '')).join(' \n ');
        const missing = SENTENCES.filter(s => !narration.includes(s));
        const joined = sources.join(' | ');

        try {
            ok(Array.isArray(scenes) && scenes.length > 0, 'no scenes produced');
            pass('scenes-produced', 'count=' + scenes.length);
        } catch (e) { fail('scenes-produced', e.message); }

        try {
            ok(missing.length === 0, 'missing sentences: ' + missing.join(' / '));
            pass('all-sentences-kept', SENTENCES.length + '/' + SENTENCES.length);
        } catch (e) { fail('all-sentences-kept', e.message); }

        try {
            ok(/location|not available/i.test(joined), 'job log did not mention the real reason: ' + joined);
            pass('real-reason-surfaced', joined.slice(0, 160));
        } catch (e) { fail('real-reason-surfaced', e.message); }

        try {
            ok(!/\bbusy\b/i.test(joined), 'job log still says busy: ' + joined);
            pass('no-misleading-busy', joined.slice(0, 120));
        } catch (e) { fail('no-misleading-busy', e.message); }

        try {
            ok(cloudCalls === 0, 'cloud AI was called ' + cloudCalls + ' time(s)');
            pass('stays-local', 'cloudCalls=0');
        } catch (e) { fail('stays-local', e.message); }
    } catch (err) {
        fail('planner-threw', err && err.stack ? err.stack : String(err));
    } finally {
        restores.forEach(fn => { try { fn(); } catch (_) {} });
    }

    console.log('---');
    if (failures) console.log('CREATE VIDEO BLOCKED CHECKS fail=' + failures);
    else console.log('CREATE VIDEO BLOCKED CHECKS pass=5 fail=0');
})();
