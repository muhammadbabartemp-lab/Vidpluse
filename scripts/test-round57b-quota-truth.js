'use strict';
/**
 * ROUND 57b — the numbers must be true.
 *
 * The defect this file pins down: both quota endpoints reported ~100% for every
 * model on both accounts, while Google was answering 429 "you have exhausted your
 * capacity on this model, quota resets after 149h34m54s" for the image model.
 *
 * Two separate causes, both covered here:
 *   1. `remainingFraction` is one weekly bucket per GROUP, repeated on every model
 *      of that group — not a per-model budget. And the 5h bucket (always ~100%)
 *      must never hide the weekly number.
 *   2. The per-model 429 is invisible to the quota API, so it has to be learned
 *      from the response itself and stored as a per account+model cooldown.
 *
 * Run with plain Node:  node scripts/test-round57b-quota-truth.js
 * No network, no credential mutation: the fetch stub answers with recorded bodies.
 */
const path = require('path');
const fs = require('fs');
const os = require('os');

const ROOT = path.resolve(__dirname, '..');
const Quota = require(path.join(ROOT, 'src/engine/antigravityQuota.js'));
const Manager = require(path.join(ROOT, 'src/engine/antigravityManager.js'));

const checks = [];
function check(name, fn) { checks.push({ name, fn }); }
function must(cond, message) { if (!cond) throw new Error(message); return true; }

/* ------------------------------------------- recorded live payload (account A) */
const LIVE_MODELS = {
    'gemini-3-flash': { displayName: 'Gemini 3 Flash', quotaInfo: { remainingFraction: 0.9998504, resetTime: '2026-12-08T10:31:15Z' } },
    'gemini-3.5-flash-lite': { displayName: 'Gemini 3.5 Flash Lite', quotaInfo: { remainingFraction: 0.9998504, resetTime: '2026-12-08T10:31:15Z' } },
    'gemini-3.1-flash-image': { displayName: 'Gemini 3.1 Flash Image', quotaInfo: { remainingFraction: 0.9998504, resetTime: '2026-12-08T10:31:15Z' } },
    'claude-sonnet-5-5-disabled': { displayName: 'Claude Sonnet', quotaInfo: null }
};
const LIVE_GROUPS = [
    {
        displayName: 'Gemini Models',
        buckets: [{ bucketId: 'gemini-weekly', window: 'weekly', remainingFraction: 0.9998504, resetTime: '2026-12-08T10:31:15Z' }]
    },
    {
        displayName: 'Claude and GPT models',
        buckets: [
            { bucketId: '3p-weekly', window: 'weekly', remainingFraction: 0.9687367, resetTime: '2026-12-04T13:40:35Z' },
            { bucketId: '3p-5h', window: '5h', remainingFraction: 1 }
        ]
    }
];

/* ------------------------------------------------------------------ cleaning */
const CD = Quota.COOLDOWN_FILE;
function resetCooldowns() {
    try { fs.unlinkSync(CD); } catch (_) {}
    Quota.clearCooldowns();
}

/* ==================================================================== group */
check('summarizeGroup: weekly is the limiting window even when 5h is full', () => {
    const win = Quota.summarizeGroup(LIVE_GROUPS[1].buckets);
    must(win.weekly && win.weekly.exact === 96.9, 'weekly should be 96.9, got ' + JSON.stringify(win.weekly));
    must(win.fiveHour && win.fiveHour.exact === 100, '5h should be 100');
    must(win.limiting.window === 'weekly', 'limiting window must be weekly, got ' + win.limiting.window);
    must(win.limiting.exact === 96.9, 'limiting percent must come from weekly');
    return true;
});

check('summarizeGroup: a single weekly bucket is reported as weekly', () => {
    const win = Quota.summarizeGroup(LIVE_GROUPS[0].buckets);
    must(win.limiting.window === 'weekly', 'window');
    must(win.limiting.exact === 100, '100% left');
    must(win.fiveHour === null, 'no 5h bucket for the Gemini group');
    return true;
});

check('summarizeGroup: an exhausted 5h window wins over a healthy weekly one', () => {
    const win = Quota.summarizeGroup([
        { bucketId: 'gemini-weekly', window: 'weekly', remainingFraction: 0.8 },
        { bucketId: 'gemini-5h', window: '5h', remainingFraction: 0 }
    ]);
    must(win.limiting.window === '5h', 'the short window is what blocks requests right now');
    must(win.limiting.exact === 0, 'zero left');
    return true;
});

/* ============================================================== live fusion */
check('fetchAccountQuota: 13 model entries collapse onto one shared weekly bucket', async () => {
    const realFetch = global.fetch;
    global.fetch = async (url) => {
        if (String(url).includes('fetchAvailableModels')) {
            return { ok: true, status: 200, text: async () => JSON.stringify({ models: LIVE_MODELS }) };
        }
        if (String(url).includes('retrieveUserQuotaSummary')) {
            return { ok: true, status: 200, text: async () => JSON.stringify({ groups: LIVE_GROUPS }) };
        }
        return { ok: false, status: 404, text: async () => '{}' };
    };
    try {
        const cred = { accessToken: 'stub', email: 'a@x.com', project: 'p', expired: null };
        const q = await Quota.fetchAccountQuota(cred);
        must(q.ok, 'quota read failed: ' + q.error);
        const gemini = q.models.filter(m => m.family === 'gemini');
        must(gemini.length === 3, 'expected 3 gemini rows, got ' + gemini.length);
        must(gemini.every(m => m.shared === true), 'every grouped model must be flagged shared');
        must(gemini.every(m => m.groupName === 'Gemini Models'), 'group name must survive');
        must(gemini.every(m => m.window === 'weekly'), 'the honest window is weekly');
        must(gemini.every(m => m.percentExact === 100), '99.985 rounds to 100.0');
        must(gemini.every(m => m.windows && m.windows.weekly), 'both windows are exposed');
        // The disabled Claude entry has no quotaInfo and must not invent one.
        must(!q.models.some(m => m.id === 'claude-sonnet-5-5-disabled'), 'null quotaInfo must be dropped');
        must(q.skipped === 1, 'the dropped entry is counted, got ' + q.skipped);
        return true;
    } finally { global.fetch = realFetch; }
});

check('fetchAccountQuota: a 3p model reads the weekly bucket, not the 5h one', async () => {
    const realFetch = global.fetch;
    global.fetch = async (url) => {
        if (String(url).includes('fetchAvailableModels')) {
            return {
                ok: true, status: 200, text: async () => JSON.stringify({
                    models: { 'claude-sonnet-4-6': { displayName: 'Claude Sonnet 4.6', quotaInfo: { remainingFraction: 1, resetTime: '2026-12-08T10:31:15Z' } } }
                })
            };
        }
        return { ok: true, status: 200, text: async () => JSON.stringify({ groups: LIVE_GROUPS }) };
    };
    try {
        const q = await Quota.fetchAccountQuota({ accessToken: 'stub', email: 'a@x.com', project: 'p', expired: null });
        const row = q.models.find(m => m.id === 'claude-sonnet-4-6');
        must(row, 'claude row missing');
        must(row.percentExact === 96.9, 'weekly 96.87 must win over 5h 100, got ' + row.percentExact);
        must(row.windows.fiveHour.exact === 100, 'the 5h value stays visible');
        return true;
    } finally { global.fetch = realFetch; }
});

/* ================================================================ cooldowns */
check('parseResetDuration reads the provider wording', () => {
    must(Quota.parseResetDuration('Your quota will reset after 149h34m54s.') === ((149 * 60 + 34) * 60 + 54) * 1000, '149h34m54s');
    must(Quota.parseResetDuration('reset after 45m') === 45 * 60 * 1000, '45m');
    must(Quota.parseResetDuration('reset after 30s') === 30000, '30s');
    must(Quota.parseResetDuration('nothing here') === 0, 'no duration');
    return true;
});

check('noteModelOutcome: a per-model 429 becomes a cooldown until the stated reset', () => {
    resetCooldowns();
    const body = JSON.stringify({
        error: {
            code: 429,
            message: 'You have exhausted your capacity on this model. Your quota will reset after 149h29m25s.',
            status: 'RESOURCE_EXHAUSTED'
        }
    });
    const row = Quota.noteModelOutcome('a@x.com', 'gemini-3.1-flash-image', { status: 429, text: body });
    must(row && row.reason === 'quota', 'reason must be quota, got ' + JSON.stringify(row));
    const hours = (row.until - Date.now()) / 3600000;
    must(hours > 148 && hours < 150, 'cooldown must follow the 149h reset, got ' + hours.toFixed(1) + 'h');
    must(Quota.isModelCooling('a@x.com', 'gemini-3.1-flash-image') === true, 'cooling must be visible');
    must(Quota.isModelCooling('b@x.com', 'gemini-3.1-flash-image') === false, 'other accounts are unaffected');
    must(Quota.isModelCooling('a@x.com', 'gemini-3-flash') === false, 'other models are unaffected');
    return true;
});

check('noteModelOutcome: a 404 marks the model unsupported for the account', () => {
    resetCooldowns();
    const row = Quota.noteModelOutcome('a@x.com', 'gemini-3.8-flash-high', {
        status: 404, text: '{"error":{"code":404,"message":"Requested entity was not found.","status":"NOT_FOUND"}}'
    });
    must(row && row.reason === 'unsupported', 'reason must be unsupported, got ' + JSON.stringify(row));
    const hours = (row.until - Date.now()) / 3600000;
    must(hours > 23 && hours <= 24, 'one-day cooldown, got ' + hours.toFixed(1) + 'h');
    return true;
});

check('noteModelOutcome: a 503 capacity answer cools down briefly, not for hours', () => {
    resetCooldowns();
    const row = Quota.noteModelOutcome('a@x.com', 'gemini-3-flash', {
        status: 503, text: '{"error":{"code":503,"message":"No capacity available for model gemini-3-flash on the server","status":"UNAVAILABLE"}}'
    });
    must(row && row.reason === 'capacity', 'reason must be capacity');
    const sec = (row.until - Date.now()) / 1000;
    must(sec > 60 && sec <= 95, 'about 90s, got ' + sec.toFixed(0) + 's');
    return true;
});

check('noteModelOutcome: a success clears the cooldown', () => {
    resetCooldowns();
    Quota.noteModelOutcome('a@x.com', 'gemini-3-flash', { status: 429, text: '{"error":{"message":"exhausted your capacity, reset after 2h"}}' });
    must(Quota.isModelCooling('a@x.com', 'gemini-3-flash'), 'cooling first');
    Quota.noteModelOutcome('a@x.com', 'gemini-3-flash', { status: 200 });
    must(!Quota.isModelCooling('a@x.com', 'gemini-3-flash'), 'cleared after success');
    return true;
});

check('cooldowns survive a restart and expire on their own', () => {
    resetCooldowns();
    Quota.noteModelOutcome('a@x.com', 'gemini-3.1-flash-image', { status: 429, text: 'your quota will reset after 2h' });
    const saved = JSON.parse(fs.readFileSync(CD, 'utf8'));
    must(Object.keys(saved).length === 1, 'one row persisted');
    must(saved['a@x.com|gemini-3.1-flash-image'], 'key is email|model');
    // Simulate a process restart: drop the module, re-require it, read from disk.
    delete require.cache[require.resolve(path.join(ROOT, 'src/engine/antigravityQuota.js'))];
    const Fresh = require(path.join(ROOT, 'src/engine/antigravityQuota.js'));
    const back = Fresh.getCooldowns();
    must(back['a@x.com|gemini-3.1-flash-image'], 'reloaded from disk after a restart');
    // Force an expired row and make sure it is dropped.
    const live = JSON.parse(fs.readFileSync(CD, 'utf8'));
    live['a@x.com|gemini-3.1-flash-image'].until = Date.now() - 1000;
    fs.writeFileSync(CD, JSON.stringify(live), 'utf8');
    Fresh.clearCooldowns();
    must(!Fresh.isModelCooling('a@x.com', 'gemini-3.1-flash-image'), 'expired entries are ignored');
    return true;
});

check('noteModelOutcomeEverywhere covers every saved account', () => {
    resetCooldowns();
    const row = Quota.noteModelOutcomeEverywhere('gemini-3.1-flash-image', {
        status: 429, text: 'You have exhausted your capacity on this model. Your quota will reset after 3h.'
    });
    must(row && row.reason === 'quota', 'reason must be quota');
    const emails = Quota.readCredentials().map(c => c.email).filter(Boolean);
    must(emails.length >= 1, 'at least one credential on this PC');
    const cd = Quota.getCooldowns();
    const missing = emails.filter(e => !cd[String(e).toLowerCase() + '|gemini-3.1-flash-image']);
    must(!missing.length, 'missing cooldown for ' + missing.join(', '));
    return true;
});

/* ================================================================== routing */
function account(email, rows, extra = {}) {
    const models = rows.map(([id, percent]) => ({
        id, name: id, percent: Math.round(percent), percentExact: percent,
        window: 'weekly', windows: {}, shared: true, groupName: 'Gemini Models',
        resetAt: '2026-12-08T10:31:15Z', family: Quota.modelFamily(id)
    }));
    return {
        file: 'antigravity-' + email + '.json', email, ok: true, forbidden: false,
        errorCode: null, error: null, models, groups: null,
        usableModels: models.length, overallPercent: Math.round(percentOf(models)), tier: 'FREE', ...extra
    };
}
function percentOf(models) {
    return models.length ? models.reduce((s, m) => s + m.percentExact, 0) / models.length : 0;
}
const BOTH = [['gemini-3-flash', 100], ['gemini-3.1-flash-image', 100]];

check('pickAccount skips an account cooling down for that model', () => {
    resetCooldowns();
    const matrix = { accounts: [account('a@x.com', BOTH), account('b@x.com', BOTH)] };
    const before = Quota.pickAccount(matrix, 'gemini-3.1-flash-image');
    must(before, 'an account should be pickable');
    Quota.noteModelOutcome('a@x.com', 'gemini-3.1-flash-image', { status: 429, text: 'exhausted your capacity, reset after 149h' });
    Quota.noteModelOutcome('b@x.com', 'gemini-3.1-flash-image', { status: 429, text: 'exhausted your capacity, reset after 149h' });
    must(Quota.pickAccount(matrix, 'gemini-3.1-flash-image') === null, 'both cooling -> no account');
    must(Quota.pickAccount(matrix, 'gemini-3-flash'), 'the other model is unaffected');
    return true;
});

check('rankCandidates drops cooling models and ids the proxy does not advertise', () => {
    resetCooldowns();
    const matrix = {
        accounts: [
            account('a@x.com', [['gemini-3-flash', 100], ['gemini-3.1-flash-image', 100], ['gemini-2.5-flash', 100]]),
            account('b@x.com', [['gemini-3-flash', 100], ['gemini-3.1-flash-image', 100]])
        ]
    };
    const live = ['gemini-3-flash', 'gemini-3.1-flash-image', 'gemini-3.8-flash-tiered'];
    Quota.noteModelOutcome('a@x.com', 'gemini-3.1-flash-image', { status: 429, text: 'exhausted your capacity, reset after 100h' });
    const ranked = Quota.rankCandidates(matrix, live, { requested: 'gemini-3.1-flash-image' });
    must(!ranked.ranked.includes('gemini-2.5-flash'), 'not advertised by the proxy -> excluded');
    must(!ranked.ranked.includes('gemini-3.8-flash-tiered'), 'not in the Google list -> no quota row -> excluded');
    must(ranked.ranked[0] === 'gemini-3.1-flash-image', 'still one healthy account, and it was requested: ' + ranked.ranked.join(','));
    must(ranked.dropped.includes('gemini-3.1-flash-image'), 'the cooling account is reported');
    Quota.noteModelOutcome('b@x.com', 'gemini-3.1-flash-image', { status: 429, text: 'exhausted your capacity, reset after 100h' });
    const after = Quota.rankCandidates(matrix, live, {});
    must(!after.ranked.includes('gemini-3.1-flash-image'), 'now out of the candidate list');
    must(after.cooling.some(c => c.id === 'gemini-3.1-flash-image'), 'reported as cooling');
    return true;
});

check('summarize reports cooling per model', () => {
    resetCooldowns();
    const matrix = { accounts: [account('a@x.com', BOTH), account('b@x.com', BOTH)] };
    Quota.noteModelOutcome('a@x.com', 'gemini-3.1-flash-image', { status: 404, text: 'Requested entity was not found.' });
    const s = Quota.summarize(matrix);
    const img = s.models.find(m => m.id === 'gemini-3.1-flash-image');
    must(img.cooling.length === 1 && img.cooling[0].reason === 'unsupported', 'cooling detail: ' + JSON.stringify(img.cooling));
    const flash = s.models.find(m => m.id === 'gemini-3-flash');
    must(flash.cooling.length === 0, 'healthy model has no cooling rows');
    return true;
});

check('describeQuotaBlock names per-model exhaustion, not a dead account', () => {
    resetCooldowns();
    const mk = (email) => account(email, BOTH);
    const accounts = [mk('a@x.com'), mk('b@x.com')];
    Quota.noteModelOutcome('a@x.com', 'gemini-3.1-flash-image', { status: 429, text: 'Your quota will reset after 149h29m25s.' });
    Quota.noteModelOutcome('b@x.com', 'gemini-3.1-flash-image', { status: 429, text: 'Your quota will reset after 149h29m25s.' });
    const matrix = { accounts };
    const blocked = Manager.describeQuotaBlock(accounts, Quota.summarize(matrix), 'gemini-3.1-flash-image', matrix);
    must(blocked, 'a verdict is expected');
    must(blocked.perModel === true, 'flagged as per-model');
    must(/out of quota for this model/i.test(blocked.message), 'wording: ' + blocked.message);
    must(/pick a different model/i.test(blocked.message), 'offers the way out');
    must(/Quota resets/i.test(blocked.message), 'names the reset');
    const other = Manager.describeQuotaBlock(accounts, Quota.summarize(matrix), 'gemini-3-flash', matrix);
    must(other === null, 'a healthy model must not be blocked');
    return true;
});

check('describeQuotaBlock still says "no other account" when the whole account is empty', () => {
    resetCooldowns();
    const dead = [['gemini-3-flash', 0], ['gemini-3.1-flash-image', 0]];
    const accounts = [account('a@x.com', dead), account('b@x.com', dead)];
    const matrix = { accounts };
    const blocked = Manager.describeQuotaBlock(accounts, Quota.summarize(matrix), 'gemini-3-flash', matrix);
    must(blocked && /No other Antigravity account has quota left/.test(blocked.message), 'account-level wording kept');
    must(blocked.perModel !== true, 'not flagged per-model');
    return true;
});

/* ============================================================ manager wiring */
check('the failover cascade no longer stops after three transient failures', () => {
    const src = fs.readFileSync(path.join(ROOT, 'src/engine/antigravityManager.js'), 'utf8');
    must(!/transientFailures\s*>=\s*3/.test(src), 'the three-strike break is gone');
    must(/cascadeDeadline/.test(src), 'a time budget replaces the strike counter');
    must(/Quota\.rankCandidates/.test(src), 'candidates come from the quota ranking');
    must(/Quota\.noteModelOutcome/.test(src), 'provider answers are recorded');
    must(/noteServedModel\(m\)/.test(src), 'the model that answered is remembered');
    return true;
});

check('the candidate order no longer hardcodes the capacity-starved trio first', () => {
    const src = fs.readFileSync(path.join(ROOT, 'src/engine/antigravityManager.js'), 'utf8');
    const fn = src.slice(src.indexOf('function buildModelCandidates'), src.indexOf('function noteServedModel'));
    must(fn.length > 100, 'function found');
    must(/rankedList\.forEach/.test(fn), 'ranked order is used');
    const legacy = fn.slice(fn.indexOf('No quota data'));
    must(/add\('gemini-3-flash'\)/.test(legacy), 'the static list survives only as an offline fallback');
    must(fn.indexOf("add('gemini-3.5-flash-lite')") < 0, 'the old hardcoded trio is gone from the ranked path');
    return true;
});

check('Connect Accounts groups models instead of repeating nine identical rows', () => {
    const src = fs.readFileSync(path.join(ROOT, 'src/app/assets/js/antigravity.js'), 'utf8');
    must(/quotaGroups\(models\)/.test(src), 'grouping helper used');
    must(/ag-quota-chip/.test(src), 'a chip per model');
    must(/quotaChipState/.test(src), 'each chip carries its own state');
    must(/share it/.test(src), 'the shared budget is stated');
    must(/quotaPct\(exact\)/.test(src), 'percent is floored, never overstated');
    return true;
});

check('quota CSS styles the group rows and chips at every width', () => {
    const css = fs.readFileSync(path.join(ROOT, 'src/app/assets/css/settings-accounts.css'), 'utf8');
    ['ag-quota-group-sub', 'ag-quota-chips', 'ag-quota-chip', 'ag-quota-shared'].forEach((cls) => {
        must(css.includes('.' + cls), 'missing style for ' + cls);
    });
    const phone = css.slice(css.lastIndexOf('@media (max-width: 460px)'));
    must(/ag-quota-chip \{[\s\S]*?width: 100%/.test(phone), 'chips go full width on phones');
    must(/ag-quota-chip[\s\S]*?flex-direction: column/.test(phone), 'chip name and state stack on phones');
    must(/ag-quota-group-sub > span \+ span::before/.test(css), 'separators are drawn by CSS, never dangling');
    return true;
});

/* ------------------------------------------------------------------- runner */
(async () => {
    let pass = 0;
    const failures = [];
    for (const { name, fn } of checks) {
        try {
            await fn();
            pass++;
            console.log('PASS ' + name);
        } catch (err) {
            failures.push({ name, message: (err && err.message) || String(err) });
            console.log('FAIL ' + name + '  -> ' + ((err && err.message) || err));
        }
    }
    resetCooldowns();
    console.log('\n' + pass + '/' + checks.length + ' passed, ' + failures.length + ' failed');
    if (failures.length) process.exitCode = 1;
})();
