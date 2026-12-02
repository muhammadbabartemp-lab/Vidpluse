'use strict';
/**
 * ROUND 57 static + logic harness — quota-aware multi-account switching.
 *
 * Covers the ported Antigravity-Manager quota logic (family/tier maths, account
 * picking, exhaustion verdict, routing decisions) without touching a real
 * credential: every proxy mutation is stubbed, so running this test can never
 * disable an account on this PC.
 *
 * Run with plain Node:  node scripts/test-round57-quota.js
 */
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const Quota = require(path.join(ROOT, 'src/engine/antigravityQuota.js'));
const Manager = require(path.join(ROOT, 'src/engine/antigravityManager.js'));

const checks = [];
const queue = [];
function check(name, fn) {
    queue.push({ name, fn });
    return queue.length;
}
function must(cond, message) { if (!cond) throw new Error(message); return true; }

/* ------------------------------------------------------------------ fakes */
function account(email, models, extra = {}) {
    const rows = models.map(([id, percent, resetAt]) => ({
        id, name: id, percent, resetAt: resetAt || '2026-12-08T10:00:00Z', family: Quota.modelFamily(id)
    }));
    return {
        file: 'antigravity-' + email + '.json',
        email,
        ok: true,
        forbidden: false,
        errorCode: null,
        error: null,
        models: rows,
        groups: null,
        usableModels: rows.filter(r => r.percent > Quota.USABLE_PERCENT).length,
        overallPercent: rows.length ? Math.round(rows.reduce((s, r) => s + r.percent, 0) / rows.length) : 0,
        tier: 'FREE',
        ...extra
    };
}

const FULL = [['gemini-3-flash', 100], ['gemini-3.5-flash-lite', 96], ['claude-opus-5', 80]];
const DEAD = [['gemini-3-flash', 0], ['gemini-3.5-flash-lite', 0], ['claude-opus-5', 0]];

/* ------------------------------------------------------- pure quota maths */
check('quota module exposes the ported API', () => must(
    ['getMatrix', 'pickAccount', 'feasibleAccounts', 'summarize', 'resetHint', 'modelFamily', 'normalizeTier', 'tierPriority', 'readCredentials']
        .every(k => typeof Quota[k] === 'function'),
    'missing export'
));

check('modelFamily: gemini / claude / gpt / image buckets', () => {
    must(Quota.modelFamily('gemini-3-flash') === 'gemini', 'gemini');
    must(Quota.modelFamily('claude-opus-5-5-thinking') === 'claude', 'claude');
    must(Quota.modelFamily('gpt-oss-120b-medium') === 'gpt', 'gpt');
    must(Quota.modelFamily('imagen-4') === 'image', 'image');
    must(Quota.modelFamily('tab_jump_flash_lite_preview') === 'other', 'other');
    return true;
});

check('normalizeTier matches the upstream mapping', () => {
    must(Quota.normalizeTier('free-tier') === 'FREE', 'free-tier');
    must(Quota.normalizeTier('Antigravity Starter Quota') === 'FREE', 'starter');
    must(Quota.normalizeTier('g1-pro-tier') === 'PRO', 'pro tier');
    must(Quota.normalizeTier('Google AI Pro') === 'PRO', 'google ai pro');
    must(Quota.normalizeTier('g1-ultra-tier') === 'ULTRA', 'ultra tier');
    must(Quota.normalizeTier('GDP_HELIUM') === 'ULTRA', 'helium');
    must(Quota.normalizeTier('standard-tier') === 'ENTERPRISE', 'standard');
    must(Quota.normalizeTier('') === '', 'empty');
    return true;
});

check('tierPriority: ULTRA 0, PRO/ENTERPRISE 1, FREE 2', () => {
    must(Quota.tierPriority('ULTRA') === 0, 'ultra');
    must(Quota.tierPriority('g1-pro-tier') === 1, 'pro');
    must(Quota.tierPriority('standard-tier') === 1, 'enterprise');
    must(Quota.tierPriority('FREE') === 2, 'free');
    must(Quota.tierPriority('garbage') === 2, 'unknown');
    return true;
});

check('pickAccount returns the account with the most quota left', () => {
    const matrix = { accounts: [account('a@x.com', [['gemini-3-flash', 40]]), account('b@x.com', [['gemini-3-flash', 90]])] };
    const picked = Quota.pickAccount(matrix, 'gemini-3-flash');
    must(picked && picked.email === 'b@x.com', 'wrong pick: ' + JSON.stringify(picked));
    must(picked.percent === 90, 'wrong percent');
    return true;
});

check('pickAccount skips exhausted accounts and returns null when all are empty', () => {
    const mixed = { accounts: [account('a@x.com', DEAD), account('b@x.com', [['gemini-3-flash', 55]])] };
    must(Quota.pickAccount(mixed, 'gemini-3-flash').email === 'b@x.com', 'mixed pick');
    const dead = { accounts: [account('a@x.com', DEAD), account('b@x.com', DEAD)] };
    must(Quota.pickAccount(dead, 'gemini-3-flash') === null, 'should be null');
    return true;
});

check('pickAccount falls back to the same model family when the exact id is absent', () => {
    const matrix = { accounts: [account('a@x.com', [['gemini-3.5-flash-lite', 88]])] };
    const picked = Quota.pickAccount(matrix, 'gemini-3-flash-thinking');
    must(picked && picked.email === 'a@x.com' && picked.percent === 88, 'family fallback failed');
    return true;
});

check('feasibleAccounts filters exhausted / forbidden rows', () => {
    const matrix = { accounts: [account('a@x.com', DEAD), account('b@x.com', FULL), account('c@x.com', DEAD, { forbidden: true })] };
    const ok = Quota.feasibleAccounts(matrix, 'gemini-3-flash');
    must(ok.length === 1 && ok[0].email === 'b@x.com', 'wrong feasible set: ' + JSON.stringify(ok));
    return true;
});

check('summarize aggregates the best remaining per model', () => {
    const matrix = { accounts: [account('a@x.com', [['gemini-3-flash', 20]]), account('b@x.com', [['gemini-3-flash', 70]])] };
    const s = Quota.summarize(matrix);
    const row = s.models.find(m => m.id === 'gemini-3-flash');
    must(row && row.best === 70 && row.bestEmail === 'b@x.com', 'summary wrong');
    must(s.accountCount === 2, 'account count');
    return true;
});

check('resetHint returns the earliest reset for the model', () => {
    const matrix = {
        accounts: [
            account('a@x.com', [['gemini-3-flash', 0, '2026-12-09T10:00:00Z']]),
            account('b@x.com', [['gemini-3-flash', 0, '2026-12-08T10:00:00Z']])
        ]
    };
    must(Quota.resetHint(matrix, 'gemini-3-flash') === '2026-12-08T10:00:00Z', 'wrong reset');
    return true;
});

/* --------------------------------------------------- manager quota verdict */
check('describeQuotaBlock says "No other Antigravity account has quota left" when every account is empty', () => {
    const rows = [
        account('a@x.com', DEAD, { status: 'paused' }),
        account('b@x.com', DEAD, { status: 'paused' })
    ];
    const blocked = Manager.describeQuotaBlock(rows, { models: [] }, 'gemini-3-flash', { accounts: rows });
    must(blocked && blocked.code === 'AG_NO_ACCOUNT', 'no verdict');
    must(/No other Antigravity account has quota left/.test(blocked.message), 'message: ' + blocked.message);
    must(/Quota resets/.test(blocked.message), 'missing reset hint: ' + blocked.message);
    must(/2 connected accounts/.test(blocked.message), 'missing account count: ' + blocked.message);
    return true;
});

check('describeQuotaBlock returns null while one account still has quota', () => {
    const rows = [account('a@x.com', DEAD), account('b@x.com', FULL)];
    must(Manager.describeQuotaBlock(rows, { models: [] }, 'gemini-3-flash', { accounts: rows }) === null, 'false verdict');
    return true;
});

check('describeQuotaBlock never blames quota when quota itself is unreadable', () => {
    const rows = [{ email: 'a@x.com', ok: false, models: [], forbidden: false }, { email: 'b@x.com', ok: false, models: [], forbidden: false }];
    must(Manager.describeQuotaBlock(rows, { models: [] }, 'gemini-3-flash', { accounts: rows }) === null, 'unreadable quota must not be a verdict');
    return true;
});

check('describeQuotaBlock names the single-account case without plural wording', () => {
    const rows = [account('solo@x.com', DEAD)];
    const blocked = Manager.describeQuotaBlock(rows, { models: [] }, 'gemini-3-flash', { accounts: rows });
    must(/^No other Antigravity account is available/.test(blocked.message), 'wording: ' + blocked.message);
    must(/only connected account has no quota left/.test(blocked.message), 'singular body: ' + blocked.message);
    return true;
});

/* ------------------------------------------------------- routing behaviour */
const realGetMatrix = Quota.getMatrix;
const realDisable = Manager.setManagedCredentialDisabled;
const realSave = Manager.saveSettings;
const realResume = Manager.resumeExpiredQuotaPauses;

function stubRouting(matrixRows) {
    Quota.getMatrix = async () => ({ fetchedAt: Date.now(), accounts: matrixRows, cached: false });
    Manager.setManagedCredentialDisabled = async () => ({ ok: true });
    Manager.resumeExpiredQuotaPauses = async () => false;
    Manager.saveSettings = () => ({ ok: true });
}
function restoreRouting() {
    Quota.getMatrix = realGetMatrix;
    Manager.setManagedCredentialDisabled = realDisable;
    Manager.saveSettings = realSave;
    Manager.resumeExpiredQuotaPauses = realResume;
}

check('getQuotaOverview marks exhausted / paused accounts and names the preferred one', async () => {
    stubRouting([account('a@x.com', DEAD), account('b@x.com', FULL)]);
    try {
        const overview = await Manager.getQuotaOverview({ model: 'gemini-3-flash' });
        must(overview.ok === true, 'overview not ok');
        must(overview.accounts.length === 2, 'account rows');
        const dead = overview.accounts.find(a => a.email === 'a@x.com');
        const live = overview.accounts.find(a => a.email === 'b@x.com');
        must(dead.status === 'paused' && dead.exhausted === true, 'dead status: ' + dead.status);
        must(live.status === 'ready', 'live status: ' + live.status);
        must(overview.preferredEmail === 'b@x.com', 'preferred: ' + overview.preferredEmail);
        must(overview.blocked === null, 'should not be blocked');
        return true;
    } finally { restoreRouting(); }
});

check('getQuotaOverview raises the "no account" verdict when every account is empty', async () => {
    stubRouting([account('a@x.com', DEAD), account('b@x.com', DEAD)]);
    try {
        const overview = await Manager.getQuotaOverview({ model: 'gemini-3-flash' });
        must(overview.blocked && overview.blocked.code === 'AG_NO_ACCOUNT', 'no block');
        must(overview.preferredEmail === '', 'preferred should be empty');
        return true;
    } finally { restoreRouting(); }
});

check('prepareQuotaRouting switches to the account with quota and pauses the empty one', async () => {
    stubRouting([account('a@x.com', DEAD), account('b@x.com', FULL)]);
    const pausedCalls = [];
    Manager.setManagedCredentialDisabled = async (file, disabled) => { pausedCalls.push([file, disabled]); return { ok: true }; };
    try {
        const routing = await Manager.prepareQuotaRouting('gemini-3-flash');
        must(routing.ok === true, 'routing failed: ' + JSON.stringify(routing));
        must(routing.to === 'b@x.com', 'wrong target: ' + routing.to);
        must(routing.percent === 100, 'wrong percent');
        must(routing.paused.includes('a@x.com'), 'empty account not paused');
        must(pausedCalls.some(([f, d]) => f === 'antigravity-a@x.com.json' && d === true), 'proxy pause not issued');
        return true;
    } finally { restoreRouting(); }
});

check('prepareQuotaRouting reports AG_NO_ACCOUNT when no account can serve the model', async () => {
    stubRouting([account('a@x.com', DEAD), account('b@x.com', DEAD)]);
    try {
        const routing = await Manager.prepareQuotaRouting('gemini-3-flash');
        must(routing.ok === false, 'should fail');
        must(routing.code === 'AG_NO_ACCOUNT', 'wrong code: ' + routing.code);
        must(/No other Antigravity account has quota left/.test(routing.blocked.message), 'message');
        return true;
    } finally { restoreRouting(); }
});

check('prepareQuotaRouting respects the Auto-switch toggle', async () => {
    stubRouting([account('a@x.com', DEAD)]);
    const realSettings = Manager.getSettings;
    Manager.getSettings = () => ({ ...realSettings(), quotaAutoSwitch: false });
    try {
        const routing = await Manager.prepareQuotaRouting('gemini-3-flash');
        must(routing.ok === true && routing.skipped === 'disabled', 'toggle ignored: ' + JSON.stringify(routing));
        return true;
    } finally { Manager.getSettings = realSettings; restoreRouting(); }
});

check('prepareQuotaRouting survives a quota outage without blocking generation', async () => {
    Quota.getMatrix = async () => { throw new Error('network down'); };
    Manager.resumeExpiredQuotaPauses = async () => false;
    Manager.saveSettings = () => ({ ok: true });
    try {
        const routing = await Manager.prepareQuotaRouting('gemini-3-flash');
        must(routing.ok === true, 'should not block');
        must(routing.skipped === 'no-quota-data' || routing.skipped === 'error', 'skip reason: ' + routing.skipped);
        return true;
    } finally { restoreRouting(); }
});

/* ------------------------------------------------------------ source wiring */
const fs = require('fs');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

check('chatCompletion refuses to start a cascade when routing reports AG_NO_ACCOUNT', async () => {
    const realPrepare = Manager.prepareQuotaRouting;
    const realHealth = Manager.getUnavailableReason;
    Manager.getUnavailableReason = async () => ({ ok: true });
    Manager.prepareQuotaRouting = async () => ({
        ok: false,
        model: 'gemini-3-flash',
        code: 'AG_NO_ACCOUNT',
        blocked: { code: 'AG_NO_ACCOUNT', model: 'gemini-3-flash', message: 'No other Antigravity account has quota left for gemini-3-flash — all 2 connected accounts are used up.' }
    });
    try {
        let thrown = null;
        try { await Manager.chatCompletion({ messages: [{ role: 'user', content: 'hi' }], model: 'gemini-3-flash' }); }
        catch (err) { thrown = err; }
        must(thrown, 'chatCompletion did not throw');
        must(thrown.code === 'AG_NO_ACCOUNT', 'wrong code: ' + thrown.code);
        must(/No other Antigravity account has quota left/.test(thrown.message), 'message: ' + thrown.message);
        return true;
    } finally {
        Manager.prepareQuotaRouting = realPrepare;
        Manager.getUnavailableReason = realHealth;
        Manager.resetAccountBlockCache();
    }
});

check('main.js exposes the quota IPC handlers', () => {
    const src = read('main.js');
    must(src.includes("ipcMain.handle('antigravity-quota'"), 'missing quota ipc');
    must(src.includes("ipcMain.handle('antigravity-quota-route'"), 'missing route ipc');
    return true;
});

check('preload.js bridges antigravityQuota / antigravityQuotaRoute', () => {
    const src = read('preload.js');
    must(src.includes('antigravityQuota: (payload)'), 'missing quota bridge');
    must(src.includes('antigravityQuotaRoute: (model)'), 'missing route bridge');
    return true;
});

check('chatCompletion runs quota routing before the model cascade', () => {
    const src = read('src/engine/antigravityManager.js');
    const call = src.indexOf('prepareQuotaRouting(options && options.model)');
    const cascade = src.indexOf('_chatCompletionImpl(options)', call);
    must(call > 0, 'routing call missing');
    must(call < cascade, 'routing must run before the cascade');
    must(src.includes("AG_NO_ACCOUNT"), 'missing AG_NO_ACCOUNT error');
    return true;
});

check('Connect Accounts renders per-model quota rows + Auto-switch', () => {
    const src = read('src/app/assets/js/antigravity.js');
    must(src.includes('ag-quota-bar'), 'missing quota strip');
    must(src.includes('ag-quota-list'), 'missing per-model list');
    must(src.includes("updateSetting('quotaAutoSwitch'"), 'missing auto-switch toggle');
    must(src.includes('loadQuota(true)'), 'missing refresh quota action');
    must(src.includes('ag-quota-banner'), 'missing blocked banner');
    return true;
});

check('quota CSS is scoped to the accounts views', () => {
    const css = read('src/app/assets/css/settings-accounts.css');
    must(css.includes(':is(#view-settings, #view-antigravity) .ag-quota-meter'), 'unscoped meter');
    must(css.includes('.ag-quota-fill[data-tone="empty"]'), 'missing empty tone');
    return true;
});

/* ------------------------------------------------------------------ report */
(async () => {
    // Sequential: several checks stub module functions and must not interleave.
    for (const { name, fn } of queue) {
        try {
            const detail = await fn();
            checks.push({ name, pass: detail !== false, detail: detail === true ? '' : String(detail || '') });
        } catch (err) {
            checks.push({ name, pass: false, detail: err.message });
        }
    }
    const failed = checks.filter(c => !c.pass);
    for (const c of checks) {
        console.log((c.pass ? 'PASS ' : 'FAIL ') + c.name + (c.detail && !c.pass ? '  -> ' + c.detail : ''));
    }
    console.log('\n' + (checks.length - failed.length) + '/' + checks.length + ' passed, ' + failed.length + ' failed');
    process.exit(failed.length ? 1 : 0);
})();
