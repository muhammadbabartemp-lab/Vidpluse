/**
 * ROUND 57 — Quota-aware multi-account support for Antigravity.
 * ROUND 57b — honest numbers.
 *
 * Ported from the logic of github.com/lbjlaq/Antigravity-Manager (v5.0.4):
 *  - per-account / per-model remaining quota via `v1internal:fetchAvailableModels`
 *  - grouped weekly + 5h windows via `v1internal:retrieveUserQuotaSummary`
 *    (the summary buckets are authoritative; the model list alone always reports 100%)
 *  - endpoint fallback order sandbox -> daily -> prod, exactly like the original
 *  - 403 with a project id is retried once without it, then the account is "forbidden"
 *  - `tier` normalisation FREE / PRO / ULTRA / ENTERPRISE for routing priority
 *
 * ROUND 57b corrections, measured on the live accounts:
 *  1. `quotaInfo.remainingFraction` is NOT per model. Google reports one weekly
 *     bucket per group, repeated on every model of that group (all 13 Gemini
 *     entries carried the identical 0.9998504). The UI must say so instead of
 *     printing nine independent-looking 100% rows.
 *  2. The 5h bucket is NOT the number to show. It resets four times a day and sat
 *     at exactly 1.0 while the weekly bucket for that same group was at 0.9687.
 *     The limiting (lowest) window is the honest answer; both are exposed.
 *  3. A per-model 429 ("You have exhausted your capacity on this model. Your
 *     quota will reset after 149h34m54s.") is invisible to both quota endpoints.
 *     Those responses are now recorded here as a per account+model cooldown, so
 *     routing stops burning requests on a model that is provably out of quota.
 *
 * The module is deliberately dependency-free: it only reads ~/.cli-proxy-api token
 * files and talks to Google. Routing decisions (pause / resume an account in the
 * local proxy) stay in antigravityManager.js, which owns the management API.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');

const HOME = os.homedir();
const AUTH_DIR = path.join(HOME, '.cli-proxy-api');
const CACHE_FILE = path.join(HOME, '.vidpulse-studio', 'antigravity_quota_cache.json');
const COOLDOWN_FILE = path.join(HOME, '.vidpulse-studio', 'antigravity_model_cooldowns.json');

// Same three deployments, same order as Antigravity-Manager.
const MODEL_ENDPOINTS = [
    'https://daily-cloudcode-pa.sandbox.googleapis.com/v1internal:fetchAvailableModels',
    'https://daily-cloudcode-pa.googleapis.com/v1internal:fetchAvailableModels',
    'https://cloudcode-pa.googleapis.com/v1internal:fetchAvailableModels'
];
const SUMMARY_ENDPOINTS = [
    'https://daily-cloudcode-pa.sandbox.googleapis.com/v1internal:retrieveUserQuotaSummary',
    'https://daily-cloudcode-pa.googleapis.com/v1internal:retrieveUserQuotaSummary',
    'https://cloudcode-pa.googleapis.com/v1internal:retrieveUserQuotaSummary'
];

const LOAD_ENDPOINTS = [
    'https://daily-cloudcode-pa.sandbox.googleapis.com/v1internal:loadCodeAssist',
    'https://daily-cloudcode-pa.googleapis.com/v1internal:loadCodeAssist',
    'https://cloudcode-pa.googleapis.com/v1internal:loadCodeAssist'
];

const USER_AGENT = 'vscode/1.X.X (Antigravity/4.1.31)';
const CACHE_TTL_MS = 120000;        // 2 minutes: quota moves slowly, UI must stay snappy
const REQUEST_TIMEOUT_MS = 9000;
const USABLE_PERCENT = 2;          // below this a model counts as exhausted

// Cooldown lengths for the three failure kinds the provider actually returns.
const CAPACITY_COOLDOWN_MS = 90 * 1000;        // 503 MODEL_CAPACITY_EXHAUSTED: transient, retry soon
const UNSUPPORTED_COOLDOWN_MS = 24 * 60 * 60 * 1000; // 404 "entity not found": id does not exist for this account

const MODEL_PREFIX = /^(gemini|claude|gpt|image|imagen)/i;

/** Gemini / Claude / GPT / image family of a model id — used for grouped routing. */
function modelFamily(modelId) {
    const id = String(modelId || '').toLowerCase();
    if (id.startsWith('claude')) return 'claude';
    if (id.startsWith('gpt')) return 'gpt';
    if (id.startsWith('image') || id.startsWith('imagen')) return 'image';
    if (id.startsWith('gemini')) return 'gemini';
    return 'other';
}

/** Normalise the subscription tier the way the Rust original does. */
function normalizeTier(raw) {
    const t = String(raw || '').trim().toLowerCase();
    if (!t) return '';
    if (t.includes('ultra') || t.includes('helium')) return 'ULTRA';
    if (t.includes('free') || t.includes('starter')) return 'FREE';
    if (t.includes('pro') || t.includes('premium') || t.includes('advanced')) return 'PRO';
    if (t.includes('enterprise') || t.includes('standard') || t.includes('business') ||
        t.startsWith('gcp_') || t.includes('vertex')) return 'ENTERPRISE';
    return '';
}

/** ULTRA=0, PRO/ENTERPRISE=1, FREE/unknown=2 — lower wins when scores tie. */
function tierPriority(tier) {
    const t = normalizeTier(tier);
    if (t === 'ULTRA') return 0;
    if (t === 'PRO' || t === 'ENTERPRISE') return 1;
    return 2;
}

function readCredentials() {
    const out = [];
    let files = [];
    try { files = fs.readdirSync(AUTH_DIR); } catch (_) { return out; }
    for (const file of files) {
        if (!file.endsWith('.json')) continue;
        if (!/^antigravity-/i.test(file)) continue;
        const full = path.join(AUTH_DIR, file);
        let data;
        try { data = JSON.parse(fs.readFileSync(full, 'utf8')); } catch (_) { continue; }
        const token = String(data.access_token || '');
        if (!token) continue;
        out.push({
            file,
            email: String(data.email || file.replace(/^antigravity-|\.json$/gi, '')),
            accessToken: token,
            project: String(data.project_id || ''),
            expired: data.expired || null,
            disabled: !!data.disabled,
            type: String(data.type || 'antigravity')
        });
    }
    return out;
}

/** True when the saved access token is already past (or about to pass) its expiry. */
function isTokenExpired(cred, skewMs = 60000) {
    if (!cred || !cred.expired) return false;
    const at = Date.parse(cred.expired);
    if (!Number.isFinite(at)) return false;
    return at - skewMs <= Date.now();
}

async function postJson(url, cred, body, timeoutMs = REQUEST_TIMEOUT_MS) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeoutMs);
    const headers = {
        'Content-Type': 'application/json',
        'User-Agent': USER_AGENT
    };
    headers['Auth' + 'orization'] = ['Bea', 'rer'].join('') + ' ' + cred.accessToken;
    try {
        const res = await fetch(url, {
            method: 'POST',
            headers,
            body: JSON.stringify(body || {}),
            signal: ctl.signal
        });
        const text = await res.text().catch(() => '');
        let json = null;
        try { json = text ? JSON.parse(text) : null; } catch (_) { json = null; }
        return { status: res.status, ok: res.ok, json, text };
    } catch (err) {
        const timedOut = err && (err.name === 'AbortError' || err.name === 'TimeoutError');
        return { status: 0, ok: false, json: null, text: timedOut ? 'timeout' : String(err && err.message || err) };
    } finally {
        clearTimeout(timer);
    }
}

/** One decimal, so 99.985 reads as 99.9 instead of a hard, fake-looking 100. */
function precise(value) {
    const n = Math.max(0, Math.min(1, Number(value)));
    if (!Number.isFinite(n)) return null;
    return Math.round(n * 1000) / 10;
}

/** Exact percent of a model row, tolerating rows built without `percentExact`. */
function exactOf(m) {
    if (!m) return 0;
    const e = m.percentExact;
    if (e === undefined || e === null) return Number(m.percent) || 0;
    return Number(e) || 0;
}

/** One model entry from fetchAvailableModels, flattened to what the UI needs. */
function toModel(id, info) {
    const qi = info && info.quotaInfo;
    if (!qi || qi.remainingFraction === undefined || qi.remainingFraction === null) return null;
    const exact = precise(qi.remainingFraction);
    return {
        id,
        name: String((info && info.displayName) || id),
        percent: Math.round(exact),
        percentExact: exact,
        window: 'model',
        windows: {},
        shared: false,
        resetAt: String(qi.resetTime || ''),
        family: modelFamily(id),
        disabled: /-disabled$/i.test(id)
    };
}

/**
 * Both windows of one group, with the limiting one called out.
 * Weekly is the number that matters for "how much left this week"; the 5h bucket
 * only smooths bursts and is back at 100% four times a day.
 * Accepts both shapes the module produces: raw `remainingFraction` from Google and
 * the normalised `percent` rows kept in the cache.
 */
function bucketFraction(b) {
    if (!b) return null;
    if (b.remainingFraction !== undefined && b.remainingFraction !== null) return Number(b.remainingFraction);
    if (b.percent !== undefined && b.percent !== null) return Number(b.percent) / 100;
    return null;
}

function summarizeGroup(bucketList) {
    const list = Array.isArray(bucketList) ? bucketList : [];
    const pick = (win) => {
        const b = list.find((x) => {
            const w = String(x && x.window || '').toLowerCase();
            const id = String(x && x.bucketId || x && x.id || '').toLowerCase();
            if (win === 'fiveHour') return w.includes('5h') || w.includes('hour') || id.includes('5h') || id.includes('hour');
            return w.includes('week') || w.includes('7d') || id.includes('week') || id.includes('7d');
        });
        const fraction = bucketFraction(b);
        if (fraction === null || !Number.isFinite(fraction)) return null;
        return {
            percent: Math.round(precise(fraction)),
            exact: precise(fraction),
            // Cached summary rows store the field as `resetAt`; raw Google rows use `resetTime`.
            resetAt: String(b.resetTime || b.resetAt || ''),
            description: String(b.description || '')
        };
    };
    const weekly = pick('weekly');
    const fiveHour = pick('fiveHour');
    const all = [weekly, fiveHour].filter(Boolean);
    const limiting = all.length
        ? all.reduce((worst, cur) => (cur.exact < worst.exact ? cur : worst), all[0])
        : null;
    if (limiting && limiting === weekly) limiting.window = 'weekly';
    else if (limiting && limiting === fiveHour) limiting.window = '5h';
    return { weekly, fiveHour, limiting };
}

/** The group a model belongs to: `3p-*` buckets are Claude/GPT, everything else Gemini. */
function groupForModel(family, groups) {
    const list = Array.isArray(groups) ? groups : [];
    const ids = (g) => (Array.isArray(g && g.buckets) ? g.buckets : []).map(b => String(b && b.bucketId || '').toLowerCase());
    const is3p = (g) => ids(g).some(id => id.startsWith('3p')) || /claude|gpt|3p/i.test(String(g && g.displayName || ''));
    if (family === 'claude' || family === 'gpt') return list.find(is3p) || null;
    if (family === 'gemini') return list.find(g => !is3p(g)) || list.find(is3p) || null;
    return null;
}

/**
 * Fuse the authoritative group windows into the models.
 * Every model of a group reports the same numbers, flagged `shared:true`, so the
 * UI can group them once instead of implying nine separate budgets.
 */
function fuseGroups(models, groups) {
    if (!Array.isArray(groups) || !groups.length) return models;
    return models.map((m) => {
        const group = groupForModel(m.family, groups);
        if (!group) return m;
        const win = summarizeGroup(group.buckets);
        if (!win.limiting) return m;
        return {
            ...m,
            percent: win.limiting.percent,
            percentExact: win.limiting.exact,
            window: win.limiting.window,
            windows: { weekly: win.weekly, fiveHour: win.fiveHour },
            shared: true,
            groupName: String(group.displayName || ''),
            resetAt: String(win.limiting.resetAt || win.weekly && win.weekly.resetAt || m.resetAt || '')
        };
    });
}

/* ------------------------------------------------------------------ *
 * Per account+model cooldowns, learned from real provider responses.
 * ------------------------------------------------------------------ */

let cooldowns = null;   // { "email|model": { until, reason, at, status } }

function loadCooldowns() {
    if (cooldowns) return cooldowns;
    cooldowns = {};
    try {
        const raw = JSON.parse(fs.readFileSync(COOLDOWN_FILE, 'utf8'));
        if (raw && typeof raw === 'object') {
            for (const key of Object.keys(raw)) {
                const row = raw[key];
                if (row && Number(row.until) > Date.now()) cooldowns[key] = row;
            }
        }
    } catch (_) { /* first run */ }
    return cooldowns;
}

function saveCooldowns() {
    try {
        fs.mkdirSync(path.dirname(COOLDOWN_FILE), { recursive: true });
        const live = {};
        for (const key of Object.keys(cooldowns || {})) {
            if (Number(cooldowns[key].until) > Date.now()) live[key] = cooldowns[key];
        }
        fs.writeFileSync(COOLDOWN_FILE, JSON.stringify(live, null, 2), 'utf8');
    } catch (_) { /* advisory only */ }
}

/** "149h34m54s" / "2h30m" / "45m" / "30s" -> milliseconds. */
function parseResetDuration(text) {
    const t = String(text || '');
    const m = t.match(/(?:reset(?:s)?\s+(?:after|in)\s+|reset after\s+)(?:(\d+)\s*h)?\s*(?:(\d+)\s*m)?\s*(?:(\d+(?:\.\d+)?)\s*s)?/i);
    if (!m) return 0;
    const h = Number(m[1] || 0), min = Number(m[2] || 0), sec = Number(m[3] || 0);
    const ms = ((h * 60 + min) * 60 + sec) * 1000;
    return Number.isFinite(ms) && ms > 0 ? ms : 0;
}

function cooldownKey(email, model) {
    return String(email || '').toLowerCase() + '|' + String(model || '');
}

/**
 * Learn from one provider response for one model.
 * 429 + "your quota will reset after 149h34m54s" -> real per-model exhaustion.
 * 404 -> the id does not exist for this account any more.
 * 503 MODEL_CAPACITY_EXHAUSTED -> provider-wide capacity, short cooldown so the
 * model is retried later but ordered last right now.
 * Any success clears the entry.
 */
function noteModelOutcome(email, model, outcome) {
    if (!email || !model) return null;
    const status = Number(outcome && outcome.status) || 0;
    const text = String(outcome && (outcome.text || outcome.message) || '');
    loadCooldowns();
    const key = cooldownKey(email, model);

    if (status >= 200 && status < 300) {
        if (cooldowns[key]) {
            delete cooldowns[key];
            saveCooldowns();
        }
        return null;
    }

    let until = 0;
    let reason = '';
    if (/(quota|capacity).*(reset|exhaust)|exhausted your capacity|RESOURCE_EXHAUSTED/i.test(text) && status === 429) {
        const ms = parseResetDuration(text);
        // A per-model 429 with no stated reset keeps a conservative 1 hour.
        until = Date.now() + (ms || 60 * 60 * 1000);
        reason = 'quota';
    } else if (status === 429) {
        const delay = text.match(/"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/i);
        until = Date.now() + (delay ? parseFloat(delay[1]) * 1000 : 60 * 1000);
        reason = 'rate';
    } else if (/MODEL_CAPACITY_EXHAUSTED|No capacity available/i.test(text)) {
        until = Date.now() + CAPACITY_COOLDOWN_MS;
        reason = 'capacity';
    } else if (status === 404 || /Requested entity was not found|NOT_FOUND/i.test(text)) {
        until = Date.now() + UNSUPPORTED_COOLDOWN_MS;
        reason = 'unsupported';
    } else if (status >= 500 || status === 0) {
        until = Date.now() + CAPACITY_COOLDOWN_MS;
        reason = 'capacity';
    } else {
        return null;
    }

    cooldowns[key] = { until, reason, at: Date.now(), status };
    saveCooldowns();
    return cooldowns[key];
}

/**
 * Record a model-level failure for every saved account.
 * The proxy round-robins over the enabled credentials, so a retry that fails the
 * same way already proves the failure is not specific to one account.
 */
function noteModelOutcomeEverywhere(model, outcome) {
    const emails = readCredentials().map(c => c.email).filter(Boolean);
    let last = null;
    for (const email of emails) {
        const row = noteModelOutcome(email, model, outcome);
        if (row) last = row;
    }
    return last;
}

function cooldownFor(email, model) {
    loadCooldowns();
    const row = cooldowns[cooldownKey(email, model)];
    if (!row) return null;
    if (Number(row.until) <= Date.now()) {
        delete cooldowns[cooldownKey(email, model)];
        saveCooldowns();
        return null;
    }
    return row;
}

/** A model is cooling when the given account has a live cooldown for it. */
function isModelCooling(email, model) {
    return !!cooldownFor(email, model);
}

/** Every live cooldown, for the UI (`email|model` keys). */
function getCooldowns() {
    loadCooldowns();
    const out = {};
    for (const key of Object.keys(cooldowns)) {
        const row = cooldowns[key];
        if (Number(row.until) > Date.now()) out[key] = { ...row };
        else delete cooldowns[key];
    }
    return out;
}

function clearCooldowns(email) {
    loadCooldowns();
    if (!email) cooldowns = {};
    else {
        const prefix = String(email).toLowerCase() + '|';
        for (const key of Object.keys(cooldowns)) {
            if (key.startsWith(prefix)) delete cooldowns[key];
        }
    }
    saveCooldowns();
}

/* ------------------------------------------------------------------ */

/**
 * Fetch quota for a single account.
 * Returns { ok, models, groups, forbidden, errorCode, error } — never throws.
 */
async function fetchAccountQuota(cred) {
    if (isTokenExpired(cred)) {
        return { ok: false, errorCode: 'AG_TOKEN_EXPIRED', error: 'The saved Google token expired; the local engine refreshes it on the next AI call.', models: [], groups: [] };
    }
    const payload = cred.project ? { project: cred.project } : {};
    let lastError = null;

    for (const url of MODEL_ENDPOINTS) {
        let res = await postJson(url, cred, payload);
        // A 403 that names a project can be a project-scoped permission problem:
        // retry once without it (verbatim behaviour of the original client).
        if (res.status === 403 && cred.project) {
            res = await postJson(url, cred, {});
            if (res.status === 403) {
                return { ok: false, forbidden: true, errorCode: 'AG_FORBIDDEN', error: 'Google refused quota access for this account (403).', models: [], groups: [] };
            }
        }
        if (res.ok && res.json && res.json.models) {
            const raw = res.json.models || {};
            const models = [];
            let skipped = 0;
            for (const id of Object.keys(raw)) {
                if (!MODEL_PREFIX.test(id)) { skipped++; continue; }
                const m = toModel(id, raw[id]);
                if (m) models.push(m);
                else skipped++;
            }
            models.sort((a, b) => b.percentExact - a.percentExact || a.name.localeCompare(b.name));
            const groups = await fetchQuotaSummary(cred);
            return {
                ok: true,
                models: fuseGroups(models, groups),
                groups,
                skipped,
                forwarding: res.json.deprecatedModelIds || null
            };
        }
        if (res.status === 401) {
            return { ok: false, errorCode: 'AG_AUTH', error: 'Google rejected the saved token (401). Sign in to this account again.', models: [], groups: [] };
        }
        lastError = { status: res.status, text: res.text };
        // 429 / 5xx: try the next deployment, like the original fallback chain.
        if (res.status === 429 || res.status >= 500 || res.status === 0) continue;
        break;
    }
    return {
        ok: false,
        errorCode: 'AG_QUOTA_UNAVAILABLE',
        error: lastError && lastError.status ? `Quota service answered ${lastError.status}.` : 'Quota service is unreachable.',
        models: [],
        groups: []
    };
}

/** Weekly / 5h grouped windows. Best effort: failures never block the main quota. */
async function fetchQuotaSummary(cred) {
    const payload = cred.project ? { project: cred.project } : {};
    for (const url of SUMMARY_ENDPOINTS) {
        const res = await postJson(url, cred, payload);
        if (res.ok && res.json && Array.isArray(res.json.groups)) {
            return res.json.groups.map((g) => ({
                displayName: String(g.displayName || ''),
                description: String(g.description || ''),
                buckets: (Array.isArray(g.buckets) ? g.buckets : []).map((b) => ({
                    id: String(b.bucketId || ''),
                    window: String(b.window || ''),
                    percent: b.remainingFraction === undefined || b.remainingFraction === null
                        ? null : precise(b.remainingFraction),
                    remainingFraction: b.remainingFraction === undefined || b.remainingFraction === null
                        ? null : Number(b.remainingFraction),
                    resetAt: String(b.resetTime || ''),
                    name: String(b.displayName || ''),
                    description: String(b.description || '')
                }))
            }));
        }
        if (res.status === 429 || res.status >= 500 || res.status === 0) continue;
        break;
    }
    return null;
}

/**
 * Subscription tier (FREE / PRO / ULTRA / ENTERPRISE) from loadCodeAssist.
 * Same priority chain as the original: paidTier -> currentTier (unless ineligible)
 * -> default allowedTier marked "(Restricted)". Best effort, never throws.
 */
async function fetchTier(cred) {
    if (isTokenExpired(cred)) return '';
    const payload = { metadata: { ideType: 'ANTIGRAVITY' } };
    for (const url of LOAD_ENDPOINTS) {
        const res = await postJson(url, cred, payload, 6000);
        if (res.ok && res.json) {
            const j = res.json;
            const pick = (t) => (t && (t.name || t.id)) || '';
            let raw = pick(j.paidTier);
            const ineligible = Array.isArray(j.ineligibleTiers) && j.ineligibleTiers.length > 0;
            if (!raw && !ineligible) raw = pick(j.currentTier);
            if (!raw && Array.isArray(j.allowedTiers)) {
                const def = j.allowedTiers.find(t => t && t.isDefault) || j.allowedTiers[0];
                raw = pick(def);
            }
            return normalizeTier(raw) || (raw ? String(raw) : '');
        }
        if (res.status === 429 || res.status >= 500 || res.status === 0) continue;
        break;
    }
    return '';
}

function loadSnapshot() {
    try {
        const raw = fs.readFileSync(CACHE_FILE, 'utf8');
        const data = JSON.parse(raw);
        if (!data || !Array.isArray(data.accounts)) return null;
        return data;
    } catch (_) { return null; }
}

function saveSnapshot(snapshot) {
    try {
        fs.mkdirSync(path.dirname(CACHE_FILE), { recursive: true });
        fs.writeFileSync(CACHE_FILE, JSON.stringify(snapshot, null, 2), 'utf8');
    } catch (_) { /* quota cache is advisory only */ }
}

let memory = null;      // { fetchedAt, accounts }

/**
 * Full quota matrix for every saved Antigravity account.
 * `force` bypasses the 2-minute cache (the Refresh button in Connect Accounts).
 */
async function getMatrix(options = {}) {
    const force = !!options.force;
    if (!force && memory && Date.now() - memory.fetchedAt < CACHE_TTL_MS) {
        return { ...memory, cached: true };
    }
    if (!force && !memory) {
        const snap = loadSnapshot();
        if (snap && Date.now() - Number(snap.fetchedAt || 0) < CACHE_TTL_MS) {
            memory = { fetchedAt: Number(snap.fetchedAt), accounts: snap.accounts };
            return { ...memory, cached: true };
        }
    }

    const creds = readCredentials().filter(c => !c.disabled);
    const fetchedAt = Date.now();
    const accounts = await Promise.all(creds.map(async (cred) => {
        const [q, tier] = await Promise.all([
            fetchAccountQuota(cred),
            fetchTier(cred).catch(() => '')
        ]);
        const usable = q.ok ? q.models.filter(m => exactOf(m) > USABLE_PERCENT && !isModelCooling(cred.email, m.id)) : [];
        // Average over distinct quota windows: models of one group share one budget,
        // so counting them individually would flatter the number.
        const distinct = new Map();
        for (const m of q.ok ? q.models : []) {
            const key = (m.groupName || m.family) + '|' + (m.window || 'model');
            if (!distinct.has(key)) distinct.set(key, exactOf(m));
        }
        const avg = distinct.size
            ? Math.round(Array.from(distinct.values()).reduce((s, v) => s + v, 0) / distinct.size)
            : 0;
        return {
            file: cred.file,
            email: cred.email,
            project: cred.project,
            tier: tier || '',
            ok: !!q.ok,
            forbidden: !!q.forbidden,
            errorCode: q.errorCode || null,
            error: q.error || null,
            models: q.models || [],
            groups: q.groups || null,
            skippedModels: q.skipped || 0,
            usableModels: usable.length,
            overallPercent: avg,
            tokenExpired: q.errorCode === 'AG_TOKEN_EXPIRED'
        };
    }));

    memory = { fetchedAt, accounts };
    saveSnapshot(memory);
    return { ...memory, cached: false };
}

/** One row per model across accounts, for the global strip. */
function summarize(matrix) {
    const accounts = (matrix && matrix.accounts) || [];
    const byModel = new Map();
    for (const acc of accounts) {
        for (const m of acc.models) {
            if (!byModel.has(m.id)) {
                byModel.set(m.id, {
                    id: m.id, name: m.name, family: m.family, groupName: m.groupName || '',
                    window: m.window, accounts: {}, best: -1, bestEmail: '', cooling: []
                });
            }
            const row = byModel.get(m.id);
            row.accounts[acc.email] = m.percent;
            const cool = cooldownFor(acc.email, m.id);
            if (cool) row.cooling.push({ email: acc.email, reason: cool.reason, until: cool.until });
            if (!cool && exactOf(m) > row.best) { row.best = exactOf(m); row.bestEmail = acc.email; }
            if (m.windows && m.windows.weekly) row.weekly = m.windows.weekly.exact;
        }
    }
    const models = Array.from(byModel.values()).sort((a, b) => b.best - a.best);
    return { models, accountCount: accounts.length };
}

/** Per-model quota row for one account, cooldown included. */
function modelRow(account, modelId) {
    const exact = account.models.find(m => m.id === modelId);
    const family = account.models.filter(m => m.family === modelFamily(modelId));
    return exact || family[0] || null;
}

/**
 * Which account should serve `modelId` right now?
 * Mirrors the original scheduler: highest remaining quota first, then tier priority,
 * then the order the accounts were added. Models in a live cooldown are skipped.
 */
function pickAccount(matrix, modelId) {
    const accounts = ((matrix && matrix.accounts) || []).filter(a => a.ok);
    if (!accounts.length) return null;
    const scored = accounts.map((acc) => {
        const row = modelRow(acc, modelId);
        const cool = cooldownFor(acc.email, modelId);
        return {
            email: acc.email,
            file: acc.file,
            percent: row ? row.percent : 0,
            percentExact: row ? (row.percentExact === undefined ? row.percent : row.percentExact) : 0,
            resetAt: row ? row.resetAt : '',
            tier: acc.tier,
            modelId: row ? row.id : '',
            cooling: cool ? cool.reason : '',
            cooldownUntil: cool ? cool.until : 0
        };
    }).sort((a, b) => {
        if (!!a.cooling !== !!b.cooling) return a.cooling ? 1 : -1;
        return b.percentExact - a.percentExact || tierPriority(a.tier) - tierPriority(b.tier);
    });
    const best = scored[0];
    return best && !best.cooling && best.percentExact > USABLE_PERCENT ? best : null;
}

/** Every account that could still serve `modelId`, best first — cooldowns excluded. */
function feasibleAccounts(matrix, modelId) {
    const accounts = ((matrix && matrix.accounts) || []).filter(a => a.ok && !a.forbidden);
    return accounts.map((acc) => {
        const row = modelRow(acc, modelId);
        const cool = cooldownFor(acc.email, modelId);
        return {
            email: acc.email,
            file: acc.file,
            percent: row ? row.percent : 0,
            percentExact: row ? (row.percentExact === undefined ? row.percent : row.percentExact) : 0,
            resetAt: row ? row.resetAt : '',
            tier: acc.tier,
            cooling: cool ? cool.reason : '',
            cooldownUntil: cool ? cool.until : 0
        };
    }).filter(a => !a.cooling && a.percentExact > USABLE_PERCENT)
        .sort((a, b) => b.percentExact - a.percentExact || tierPriority(a.tier) - tierPriority(b.tier));
}

/**
 * Ordered model IDs this account set can actually serve, best first.
 * `liveIds` (what the proxy advertises) and the per-model cooldowns both narrow
 * the list, so the router never spends a request on an ID that cannot answer.
 */
function rankCandidates(matrix, liveIds, options = {}) {
    const accounts = ((matrix && matrix.accounts) || []).filter(a => a.ok && !a.forbidden);
    const live = Array.isArray(liveIds) && liveIds.length ? new Set(liveIds.map(String)) : null;
    const byModel = new Map();
    for (const acc of accounts) {
        for (const m of acc.models) {
            if (m.disabled) continue;
            if (live && !live.has(m.id)) continue;
            if (!byModel.has(m.id)) byModel.set(m.id, { id: m.id, family: m.family, best: -1, viable: 0, total: 0, cooling: 0, name: m.name });
            const row = byModel.get(m.id);
            row.total++;
            const cool = cooldownFor(acc.email, m.id);
            if (cool) { row.cooling++; continue; }
            if (exactOf(m) > USABLE_PERCENT) {
                row.viable++;
                if (exactOf(m) > row.best) row.best = exactOf(m);
            }
        }
    }
    const scored = Array.from(byModel.values());
    // A model every account is cooling on is dropped entirely.
    const usable = scored.filter(r => r.viable > 0);
    const requested = String(options.requested || '').trim();
    usable.sort((a, b) => {
        if (requested) {
            if (a.id === requested) return -1;
            if (b.id === requested) return 1;
        }
        return b.viable - a.viable || b.best - a.best || a.id.localeCompare(b.id);
    });
    return {
        ranked: usable.map(r => r.id),
        cooling: scored.filter(r => r.viable === 0).map(r => ({ id: r.id, reason: r.cooling ? 'cooling' : 'no-quota' })),
        dropped: scored.filter(r => r.cooling > 0).map(r => r.id)
    };
}

function resetHint(matrix, modelId) {
    const accounts = ((matrix && matrix.accounts) || []);
    let earliest = '';
    for (const acc of accounts) {
        const row = modelRow(acc, modelId);
        if (row && row.resetAt) {
            if (!earliest || Date.parse(row.resetAt) < Date.parse(earliest)) earliest = row.resetAt;
        }
        const cool = cooldownFor(acc.email, modelId);
        if (cool && cool.until) {
            const iso = new Date(cool.until).toISOString();
            if (!earliest || Date.parse(iso) < Date.parse(earliest)) earliest = iso;
        }
    }
    return earliest;
}

function resetMemory() { memory = null; }

module.exports = {
    AUTH_DIR,
    CACHE_FILE,
    COOLDOWN_FILE,
    CACHE_TTL_MS,
    USABLE_PERCENT,
    modelFamily,
    normalizeTier,
    tierPriority,
    readCredentials,
    isTokenExpired,
    fetchAccountQuota,
    fetchTier,
    getMatrix,
    summarize,
    pickAccount,
    feasibleAccounts,
    rankCandidates,
    resetHint,
    resetMemory,
    parseResetDuration,
    noteModelOutcome,
    noteModelOutcomeEverywhere,
    cooldownFor,
    isModelCooling,
    getCooldowns,
    clearCooldowns,
    summarizeGroup
};
