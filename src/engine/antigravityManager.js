/**
 * VidPulse AI Desktop - Antigravity & LLM Proxy Manager
 * 
 * Manages local Antigravity (Google OAuth) accounts via cli-proxy-api (default 127.0.0.1:8317).
 * Reads ~/.cli-proxy-api tokens, spawns OAuth login child on demand, auto-starts the proxy daemon
 * when app boots, and executes full-context scene planning and image prompt generation through
 * local frontier models with automatic fallback to admin server APIs.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, execFile } = require('child_process');
const { isWorking, filterWorking } = require('./antigravityModelCatalog.js');
// ROUND 57: quota-aware account routing (port of Antigravity-Manager's quota module).
const Quota = require('./antigravityQuota.js');

const HOME = os.homedir();
const AUTH_DIR = path.join(HOME, '.cli-proxy-api');
const PROXY_DATA_DIR = path.join(HOME, '.vidpulse-studio', 'proxy');
const PROXY_CONFIG_FILE = path.join(PROXY_DATA_DIR, 'config.yaml');
const PROXY_LOG_FILE = path.join(PROXY_DATA_DIR, 'proxy-output.log');
const SETTINGS_FILE = path.join(HOME, '.vidpulse-studio', 'antigravity_settings.json');

const DEFAULT_PORT = 8317;
const DEFAULT_KEY = 'vidpulse-local-073b423aa7fb2bcf37522c5c3a07c4e5';
const LEGACY_KEY = 'capcut-local-073b423aa7fb2bcf37522c5c3a07c4e5';
// Local-only management credential for CLIProxyAPI's loopback management routes.
// It is not a user secret and is never sent beyond 127.0.0.1.
const MANAGEMENT_KEY = 'vidpulse-management-local-073b423aa7fb2bcf37522c5c3a07c4e5';
const MANAGEMENT_BASE = '/v0/management';

// First start on a new PC: Windows Defender scans cli-proxy-api.exe before it runs, so allow time
const PROXY_START_WAIT_MS = 20000;
const LOGIN_URL_WAIT_MS = 30000;

// ROUND 50: serialization keeps a per-account Test from disabling credentials
// while another generation request is in flight.
let operationChain = Promise.resolve();
function withOperationQueue(fn) {
    const run = operationChain.then(fn, fn);
    operationChain = run.then(() => undefined, () => undefined);
    return run;
}

let activeLoginChild = null;
let activeLoginUrl = null;
let loginState = { active: false, exited: false, exitCode: null, error: null, lastLines: [] };
let proxyDaemonProcess = null;
let proxyDaemonExit = null;         // { code, signal } once our own daemon child exits
let ensureInFlight = null;          // one start attempt at a time
let restartInFlight = null;         // ROUND 5: one proxy restart at a time
let staleKillPromise = null;        // the CapCut zombie sweep runs once per app session
let lastProxyError = null;          // { code, reason } of the last failed start, for the UI
// ROUND 52: a provider-level account block is not repaired by retrying the next
// chunk. Remember it briefly so later stages fail instantly instead of paying
// another 50s provider round-trip. Cleared on any success, restart, or save.
let accountBlockCache = null;       // { code, message, detail, at }
const ACCOUNT_BLOCK_TTL_MS = 45000;
const BLOCK_CODE_RANK = { AG_LOCATION: 5, AG_COOLDOWN: 4, AG_ONBOARDING: 3, AG_CAPACITY: 2, AG_AUTH: 1 };

/** Keep the most specific fresh reason; a generic AG_AUTH must not hide AG_CAPACITY. */
function rememberBlock(code, message, detail) {
    const prev = accountBlockCache;
    const rank = BLOCK_CODE_RANK[code] || 0;
    if (prev && Date.now() - prev.at < ACCOUNT_BLOCK_TTL_MS && (BLOCK_CODE_RANK[prev.code] || 0) > rank) return;
    accountBlockCache = { code, message, detail, at: Date.now() };
}

/** Development checkout (paths on the developer's PC are only searched there) */
function isDevBuild() {
    if (process.env.VIDPULSE_DEV === '1') return true;
    try {
        const { app } = require('electron');
        if (app && typeof app.isPackaged === 'boolean') return !app.isPackaged;
    } catch (_) {}
    return false;
}

function tailLines(text, n = 6) {
    return String(text || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean).slice(-n);
}

function readProxyLogTail(n = 6) {
    try {
        const st = fs.statSync(PROXY_LOG_FILE);
        const size = st.size;
        const start = Math.max(0, size - 4096);
        const fd = fs.openSync(PROXY_LOG_FILE, 'r');
        try {
            const buf = Buffer.alloc(size - start);
            fs.readSync(fd, buf, 0, buf.length, start);
            return tailLines(buf.toString('utf8'), n);
        } finally {
            fs.closeSync(fd);
        }
    } catch (_) {
        return [];
    }
}

function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

/** Redact token/key-like fragments from any text that can reach logs or the UI. */
function sanitizeForLog(text) {
    return String(text || '')
        .replace(/(token|api[_-]?key|authorization|bearer)\s*[:=]\s*["']?[^,\s"'}]+/gi, '$1=[REDACTED]')
        .replace(/\bsk-[A-Za-z0-9_-]{8,}/g, '[REDACTED]')
        .replace(/\bAIza[A-Za-z0-9_-]{10,}/g, '[REDACTED]')
        .slice(0, 300);
}

function credentialKey(entry) {
    return String((entry && (entry.key || entry.id || entry.name || entry.file)) || '');
}

/** "in 6d 23h" / "at 15:42" — short, human reset hint for the quota UI. */
function formatReset(iso) {
    const at = Date.parse(iso || '');
    if (!Number.isFinite(at)) return '';
    const ms = at - Date.now();
    if (ms <= 0) return 'now';
    const min = Math.round(ms / 60000);
    if (min < 60) return 'in ' + min + ' min';
    const hours = Math.floor(min / 60);
    if (hours < 24) return 'in ' + hours + 'h ' + (min % 60) + 'm';
    const days = Math.floor(hours / 24);
    return 'in ' + days + 'd ' + (hours % 24) + 'h';
}

/**
 * How long an exhausted account stays paused: until its quota reset when that is
 * known and inside `maxMs`, otherwise a fixed cooldown.
 */
function quotaPauseUntil(resetIso, maxMs) {
    const at = Date.parse(resetIso || '');
    const cap = Date.now() + (maxMs || 6 * 60 * 60 * 1000);
    if (!Number.isFinite(at) || at <= Date.now()) return new Date(cap).toISOString();
    return new Date(Math.min(at, cap)).toISOString();
}

/**
 * Order candidates by measured availability.
 *
 * ROUND 57b: the old order was a hardcoded trio that happened to be capacity-starved,
 * and the loop stopped after three transient failures — so a working model was never
 * reached. `ranked` comes from Quota.rankCandidates(): the intersection of what the
 * proxy advertises and what the accounts can actually serve, best first. IDs in that
 * list are trusted even when the static catalogue has not learned them yet.
 */
function buildModelCandidates(requested, settings, liveModels, ranked, lastServed) {
    const live = Array.isArray(liveModels) && liveModels.length ? liveModels.map(m => String(m && m.id ? m.id : m)) : null;
    const liveSet = live ? new Set(live) : null;
    const out = [];
    const add = (model, trust) => {
        const m = String(model || '').trim();
        if (!m) return;
        if (!trust && !isWorking(m)) return;
        if (liveSet && !liveSet.has(m)) return;
        if (out.indexOf(m) >= 0) return;
        out.push(m);
    };
    const rankedList = Array.isArray(ranked) ? ranked.filter(Boolean) : [];
    if (rankedList.length) {
        // Audit fix 57b: the ranked list IS the candidate list. The ranker already
        // puts an explicitly requested model first and excludes ids that are cooling
        // on every account, so re-adding requested/lastServed/fallback here would
        // burn the very requests the cooldowns exist to save (an all-accounts-
        // exhausted model was being tried first again on every call).
        rankedList.forEach(m => add(m, true));
        return out.slice(0, 6);
    }
    // No quota data (offline, first run): configured order over advertised IDs only.
    add(requested);
    add(lastServed, true);
    add(settings && settings.scriptModel);
    add(settings && settings.primaryModel);
    add('gemini-3-flash');
    add(settings && settings.fallbackModel);
    if (live) live.forEach(m => add(m));
    return out.slice(0, 6);
}

/** Remember the model that actually answered, so the next call starts there. */
function noteServedModel(modelId) {
    try {
        const s = AntigravityManager.getSettings();
        if (s.lastServedModel === modelId) return;
        AntigravityManager.saveSettings({ ...s, lastServedModel: modelId });
    } catch (_) { /* advisory only */ }
}

/** Friendly errors the UI and the pipeline can tell apart (err.code) */
function agError(code, message, detail) {
    const e = new Error(message);
    e.code = code;
    if (detail) e.detail = String(detail).slice(0, 600);
    return e;
}

/** ROUND 5: short, single-line failure label for logs — technical text stays in err.detail */
function shortFailure(e) {
    const code = (e && e.code) || 'ERR';
    const msg = String((e && e.message) || '').replace(/\s+/g, ' ').trim().slice(0, 160);
    return `${code}: ${msg}`;
}

function classifyProxyFailure(status, text) {
    const t = String(text || '');
    // ROUND 5: capacity exhaustion is a provider-wide 503, NOT a missing account. A proxy body can
    // contain both "no auth available" and "MODEL_CAPACITY_EXHAUSTED"; the 503 is the real cause.
    if ((status === 503 || status === 529) && /MODEL_CAPACITY_EXHAUSTED|No capacity available|capacity exhausted/i.test(t)) {
        return 'AG_CAPACITY';
    }
    if (/onboard|not\s+activated|SERVICE_DISABLED|has not been used|terms of service|\btos\b|project[_ ]?id|no project|PERMISSION_DENIED|permission denied|caller does not have permission/i.test(t)) {
        return 'AG_ONBOARDING';
    }
    if (/auth_not_found|no auth|no (available )?(account|credential|auth)|not authenticated|unauthenticated|invalid_grant|token (has been )?(expired|revoked)|login required|sign in/i.test(t)) {
        return 'AG_AUTH';
    }
    if (status === 401) return /api[\s-]?key/i.test(t) ? 'AG_PROXY_KEY' : 'AG_AUTH';
    if (status === 403) return 'AG_ONBOARDING';
    if (status === 429 || status === 503 || status === 529 || /quota|rate limit|resource_exhausted|capacity|overloaded/i.test(t)) return 'AG_BUSY';
    return 'AG_ERROR';
}

/** True when the provider body names an exhausted quota rather than a busy model. */
function looksLikeQuotaExhaustion(text) {
    return /quota|RESOURCE_EXHAUSTED|rateLimitExceeded|daily limit|billing/i.test(String(text || ''));
}

/**
 * ROUND 52: translate a CLIProxyAPI credential status message into an actionable
 * reason. Google can reject an account at the provider level (for example
 * UNSUPPORTED_LOCATION) even while its token is valid and its models are healthy.
 * Only a short sanitized explanation is returned — never token material.
 */
function classifyCredentialReason(statusMessage) {
    const t = String(statusMessage || '').trim();
    // No message at all means the proxy has nothing bad to report (a fresh or
    // recovered credential). That is not an auth failure.
    if (!t) return { code: 'AG_OK', message: '' };
    if (/UNSUPPORTED_LOCATION|not currently available in your location|not available in your location/i.test(t)) {
        return {
            code: 'AG_LOCATION',
            message: 'Gemini Code Assist is not available in this Google account\'s current location (UNSUPPORTED_LOCATION). Use a supported network region or add an eligible Google account, then click Refresh.'
        };
    }
    const remaining = t.match(/remaining[=:]\s*([0-9hms.]+)/i);
    if (/reason=quota|cooldown|quota exceeded/i.test(t)) {
        return {
            code: 'AG_COOLDOWN',
            message: 'This Antigravity account is in a provider quota cooldown' + (remaining ? ' (' + remaining[1] + ' remaining)' : '') + '. Use another eligible account or wait for the cooldown to end.'
        };
    }
    if (/onboard|not\s+activated|SERVICE_DISABLED|PERMISSION_DENIED|permission denied|terms of service/i.test(t)) {
        return {
            code: 'AG_ONBOARDING',
            message: 'This Google account is not activated for Antigravity. Open Antigravity once with this account (or add a different eligible account), then try again.'
        };
    }
    if (/invalid_grant|token (has been )?(expired|revoked)|sign in|re-?auth/i.test(t)) {
        return {
            code: 'AG_AUTH',
            message: 'This Antigravity account needs to be signed in again. Re-authenticate it in Connect Accounts, then click Refresh.'
        };
    }
    // ROUND 57b: CLIProxyAPI stores the LAST error per credential. A refusal that
    // names one model (unknown id, no capacity for that model, per-model 429) is not
    // a credential problem, so it must never gate the whole account. Before this,
    // one 404 on gemini-3.8-flash-high made the app answer "This account is
    // unavailable in the local AI engine" while every other model worked.
    if (/Requested entity was not found|NOT_FOUND|no capacity available|MODEL_CAPACITY_EXHAUSTED|exhausted your capacity on this model|unknown provider for model/i.test(t)) {
        return {
            code: 'AG_MODEL',
            modelLevel: true,
            message: 'The last error for this account was about a single model (Google 404 / no capacity), not about the account itself.'
        };
    }
    return { code: 'AG_AUTH', message: 'This account is unavailable in the local AI engine.' };
}

class AntigravityManager {
    static getAuthDir() {
        if (!fs.existsSync(AUTH_DIR)) {
            try { fs.mkdirSync(AUTH_DIR, { recursive: true }); } catch (_) {}
        }
        return AUTH_DIR;
    }

    /**
     * Read local user preferences for Antigravity & Model priority
     */
    static getSettings() {
        const defaults = {
            enabled: true,
            port: DEFAULT_PORT,
            apiKey: DEFAULT_KEY,
            primaryModel: 'gemini-3-flash',
            fallbackModel: 'gemini-3.5-flash-lite',
            scriptModel: 'gemini-3-flash',
            imagePromptModel: 'gemini-3-flash',
            autoRotate: true,
            // ROUND 57 — quota-aware multi-account routing
            activeAccountEmail: '',
            quotaAutoSwitch: true,
            quotaPauses: {},
            lastServedModel: ''
        };
        try {
            if (fs.existsSync(SETTINGS_FILE)) {
                const data = JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8'));
                // Auto-upgrade legacy or capacity-exhausted models to reliable free tier models
                if (data.primaryModel === 'gemini-3.8-flash-high' || data.primaryModel === 'gemini-2.5-flash') {
                    data.primaryModel = 'gemini-3-flash';
                }
                if (data.scriptModel === 'gemini-3.8-flash-high' || data.scriptModel === 'gemini-2.5-flash') {
                    data.scriptModel = 'gemini-3-flash';
                }
                if (data.imagePromptModel === 'gemini-3.8-flash-high' || data.imagePromptModel === 'gemini-2.5-flash') {
                    data.imagePromptModel = 'gemini-3-flash';
                }
                if (!data.fallbackModel || data.fallbackModel === 'gemini-2.0-flash' || data.fallbackModel === 'gemini-2.5-flash') {
                    data.fallbackModel = 'gemini-3.5-flash-lite';
                }
                // ROUND 50: any saved model that the live audit proved unavailable is
                // replaced with a working default before it can reach the router or UI.
                for (const key of ['primaryModel', 'fallbackModel', 'scriptModel', 'imagePromptModel']) {
                    if (data[key] && !isWorking(data[key])) data[key] = defaults[key];
                }
                return { ...defaults, ...data };
            }
        } catch (_) {}
        return defaults;
    }

    static saveSettings(newSettings) {
        accountBlockCache = null;   // ROUND 52: a settings change may unblock the account
        try {
            const current = AntigravityManager.getSettings();
            const updated = { ...current, ...newSettings };
            fs.mkdirSync(path.dirname(SETTINGS_FILE), { recursive: true });
            fs.writeFileSync(SETTINGS_FILE, JSON.stringify(updated, null, 2), 'utf8');
            return { ok: true, settings: updated };
        } catch (err) {
            return { ok: false, error: err.message };
        }
    }

    static readProxyLogTail(n = 6) {
        return readProxyLogTail(n);
    }

    /** Loopback-only CLIProxyAPI management request. Never returns a raw token body. */
    static async managementRequest(route, options = {}) {
        const settings = AntigravityManager.getSettings();
        const port = parseInt(settings.port, 10) || DEFAULT_PORT;
        const method = String(options.method || 'GET').toUpperCase();
        const headers = {
            'Authorization': 'Bearer ' + MANAGEMENT_KEY,
            'Accept': 'application/json'
        };
        const init = { method, headers, signal: AbortSignal.timeout(options.timeoutMs || 8000) };
        if (options.body !== undefined) {
            headers['Content-Type'] = 'application/json';
            init.body = JSON.stringify(options.body);
        }
        let res;
        try {
            res = await fetch(`http://127.0.0.1:${port}${MANAGEMENT_BASE}${route}`, init);
        } catch (err) {
            throw agError('AG_OFFLINE', 'The local AI management API is unreachable.', sanitizeForLog(err && err.message));
        }
        const text = await res.text().catch(() => '');
        if (!res.ok) {
            throw agError(classifyProxyFailure(res.status, text),
                `Local AI management API error (${res.status}).`, sanitizeForLog(text));
        }
        if (!text) return {};
        try { return JSON.parse(text); }
        catch (_) { throw agError('AG_ERROR', 'The local AI management API returned invalid JSON.'); }
    }

    /** Runtime credential list from CLIProxyAPI, with health fields but no token material. */
    static async listManagedCredentials() {
        const data = await AntigravityManager.managementRequest('/auth-files');
        const files = Array.isArray(data && data.files) ? data.files : [];
        return files.map((f) => {
            const name = String(f.name || f.id || f.file || '');
            const statusMessage = String(f.status_message || f.statusMessage || (f.error && f.error.message) || '');
            const reason = classifyCredentialReason(statusMessage);
            return {
                key: String(f.auth_index || f.id || name),
                name,
                file: name,
                id: String(f.auth_index || f.id || ''),
                email: String(f.email || ''),
                provider: String(f.provider || ''),
                status: String(f.status || ''),
                statusMessage,
                reasonCode: reason.code,
                modelLevel: !!reason.modelLevel,
                friendlyReason: reason.message,
                disabled: !!f.disabled,
                unavailable: !!f.unavailable,
                source: String(f.source || '')
            };
        });
    }

    /**
     * ROUND 52: fail fast when every usable credential is rejected by the provider.
     * A model cascade cannot repair an account-level 403, and retrying ten models
     * only burns ~30s before reporting the same error. Best-effort: when the
     * management API cannot be read, generation proceeds normally.
     */
    static async getUnavailableReason() {
        let entries;
        try { entries = await AntigravityManager.listManagedCredentials(); }
        catch (_) { return { ok: true }; }
        if (!Array.isArray(entries) || !entries.length) return { ok: true };
        const active = entries.filter(e => !e.disabled);
        // Every credential deliberately disabled = a per-account Test is pinning
        // one target; leave that path to testAccount() itself.
        if (!active.length) return { ok: true };
        const unusable = active.filter((e) => {
            if (e.modelLevel) return false;          // one model id failed, the account is fine
            if (e.unavailable) return true;          // the proxy cannot use this credential at all
            // A credential-level verdict only counts when the proxy actually said
            // something; an empty status message is a healthy credential.
            const said = String(e.statusMessage || '').trim();
            return !!said && ['AG_LOCATION', 'AG_COOLDOWN', 'AG_ONBOARDING', 'AG_AUTH'].includes(e.reasonCode);
        });
        if (unusable.length !== active.length) return { ok: true };
        const priority = ['AG_LOCATION', 'AG_COOLDOWN', 'AG_ONBOARDING', 'AG_AUTH'];
        const code = priority.find(c => unusable.some(e => e.reasonCode === c)) || 'AG_AUTH';
        const chosen = unusable.find(e => e.reasonCode === code) || unusable[0];
        return {
            ok: false,
            code,
            message: chosen.friendlyReason || 'Every Antigravity account is unavailable in the local AI engine.',
            accounts: unusable.map(e => e.email).filter(Boolean)
        };
    }

    /**
     * ROUND 52: strongest provider-level block reason across loaded credentials.
     * Unlike getUnavailableReason(), this does not require every credential to be
     * flagged unavailable: CLIProxyAPI can report a credential as "active" while
     * Google still rejects every request for it (403 UNSUPPORTED_LOCATION). Used
     * only after a failed cascade, so it can never block a healthy run.
     */
    static async getCredentialBlockReason() {
        let entries;
        try { entries = await AntigravityManager.listManagedCredentials(); }
        catch (_) { return null; }
        if (!Array.isArray(entries) || !entries.length) return null;
        const active = entries.filter(e => !e.disabled && !e.modelLevel);
        if (!active.length) return null;
        const priority = ['AG_LOCATION', 'AG_COOLDOWN', 'AG_ONBOARDING', 'AG_AUTH'];
        for (const code of priority) {
            const hits = active.filter(e => e.reasonCode === code &&
                (code === 'AG_LOCATION' || code === 'AG_COOLDOWN' || e.unavailable || /error/i.test(String(e.status || ''))));
            if (hits.length) {
                return {
                    code,
                    message: hits[0].friendlyReason,
                    accounts: hits.map(e => e.email).filter(Boolean)
                };
            }
        }
        return null;
    }

    static async setManagedCredentialDisabled(name, disabled) {
        return AntigravityManager.managementRequest('/auth-files/status', {
            method: 'PATCH',
            body: { name: String(name), disabled: !!disabled }
        });
    }

    // ------------------------------------------------------------------
    // ROUND 57 — quota-aware multi-account routing
    // ------------------------------------------------------------------

    /**
     * Per-account, per-model remaining quota plus the routing state.
     * `force` skips the 2-minute cache (the Refresh button / a manual probe).
     * Never throws: a quota outage degrades to `ok:false` entries.
     */
    static async getQuotaOverview(options = {}) {
        const force = !!(options && options.force);
        let matrix = { fetchedAt: 0, accounts: [], cached: false };
        let error = null;
        try {
            matrix = await Quota.getMatrix({ force });
        } catch (err) {
            error = sanitizeForLog(err && err.message);
        }
        const settings = AntigravityManager.getSettings();
        const pauses = settings.quotaPauses || {};
        const now = Date.now();
        const cooldowns = Quota.getCooldowns();
        // What the local engine can actually route. Google's model list contains ids
        // the proxy does not serve ("unknown provider for model …"), so a model must
        // not read "ready" when a request for it would fail locally.
        let advertised = [];
        try { advertised = await AntigravityManager.fetchAdvertisedModelIds(); } catch (_) { advertised = []; }
        const routable = advertised.length ? new Set(advertised.map(String)) : null;
        const coolingFor = (email, model) => {
            const row = cooldowns[String(email).toLowerCase() + '|' + model];
            return row ? { reason: row.reason || 'cooldown', until: Number(row.until) || 0, status: Number(row.status) || 0 } : null;
        };

        // Merge live credential health (disabled / provider reason) into the quota rows.
        let managed = [];
        try { managed = await AntigravityManager.listManagedCredentials(); }
        catch (_) { managed = []; }

        const accounts = (matrix.accounts || []).map((acc) => {
            const live = managed.find(m => String(m.email).toLowerCase() === String(acc.email).toLowerCase()) || null;
            const pause = pauses[acc.email] || null;
            const pauseActive = !!(pause && Date.parse(pause.until || 0) > now);
            const exhausted = acc.ok && acc.usableModels === 0;
            // ROUND 57b: real per-model exhaustion the quota endpoints cannot see.
            const models = (acc.models || []).map((m) => {
                const cool = coolingFor(acc.email, m.id);
                const row = routable ? { ...m, routable: routable.has(m.id) } : m;
                return cool ? { ...row, cooling: cool.reason, coolingUntil: cool.until, coolingStatus: cool.status } : row;
            });
            return {
                ...acc,
                models,
                disabled: live ? !!live.disabled : false,
                unavailable: live ? !!live.unavailable : false,
                liveReason: live ? (live.friendlyReason || '') : '',
                reasonCode: live ? (live.reasonCode || '') : '',
                paused: pauseActive,
                pauseUntil: pauseActive ? pause.until : '',
                pauseModel: pauseActive ? (pause.model || '') : '',
                exhausted,
                status: !acc.ok ? 'error'
                    : (pauseActive || exhausted) ? 'paused'
                        : acc.forbidden ? 'forbidden'
                            : 'ready'
            };
        });

        const preferred = Quota.pickAccount(matrix, options.model || settings.primaryModel);
        const summary = Quota.summarize(matrix);
        const blocked = AntigravityManager.describeQuotaBlock(accounts, summary, options.model || settings.primaryModel, matrix);

        return {
            ok: !error,
            error,
            fetchedAt: matrix.fetchedAt,
            cached: !!matrix.cached,
            ttlMs: Quota.CACHE_TTL_MS,
            autoSwitch: settings.quotaAutoSwitch !== false,
            activeEmail: settings.activeAccountEmail || '',
            preferredEmail: preferred ? preferred.email : '',
            accounts,
            models: summary.models,
            cooldowns,
            blocked
        };
    }

    /**
     * Human sentence for "every account is used up", or null when at least one
     * account can still serve the model. Mirrors the original app's red banner.
     */
    static describeQuotaBlock(accounts, summary, modelId, matrix) {
        const list = Array.isArray(accounts) ? accounts : [];
        if (!list.length) return null;
        const healthy = list.filter(a => a.ok && !a.forbidden);
        if (!healthy.length) return null;             // quota itself failed: not a quota verdict
        const model = String(modelId || '');
        const rowOf = (a) => a.models.find(m => m.id === model) || a.models.find(m => m.family === Quota.modelFamily(model));
        const feasible = healthy.filter((a) => {
            const row = rowOf(a);
            if (!row) return false;
            if (row.cooling || Quota.isModelCooling(a.email, row.id)) return false;
            return row.percent > Quota.USABLE_PERCENT;
        });
        if (feasible.length) return null;
        const reset = matrix ? Quota.resetHint(matrix, model) : '';
        const resetText = reset ? ' Quota resets ' + formatReset(reset) + '.' : '';
        const label = model || 'this model';
        const single = list.length === 1;
        // ROUND 57b: a model can be exhausted on its own while the group budget is fine
        // (Google answers a per-model 429). Say that instead of blaming the account.
        const coolingRows = healthy
            .map(a => ({ email: a.email, cool: Quota.cooldownFor(a.email, (rowOf(a) || {}).id || model) }))
            .filter(x => x.cool);
        if (coolingRows.length && coolingRows.length === healthy.length) {
            const quotaRows = coolingRows.filter(x => x.cool.reason === 'quota' || x.cool.reason === 'rate');
            const until = coolingRows.map(x => Number(x.cool.until) || 0).filter(Boolean).sort((a, b) => a - b)[0];
            const untilText = until ? ' Quota resets ' + formatReset(new Date(until).toISOString()) + '.' : '';
            return {
                code: 'AG_NO_ACCOUNT',
                model,
                perModel: true,
                accounts: list.map(a => a.email).filter(Boolean),
                resetAt: until ? new Date(until).toISOString() : reset,
                message: quotaRows.length
                    ? (healthy.length === 1
                        ? 'No other Antigravity account is available — the only connected account is out of quota for ' + label + '.' + untilText +
                          ' Add another Google account in Connect Accounts, pick a different model, or wait for the reset.'
                        : 'No other Antigravity account has quota left for ' + label + ' — all ' + healthy.length +
                          ' connected accounts are out of quota for this model.' + untilText +
                          ' Add another Google account in Connect Accounts, pick a different model, or wait for the reset.')
                    : label + ' is not available on any connected Antigravity account (Google rejected the model id). Pick a different model.'
            };
        }
        return {
            code: 'AG_NO_ACCOUNT',
            model,
            accounts: list.map(a => a.email).filter(Boolean),
            resetAt: reset,
            message: (single
                ? 'No other Antigravity account is available — the only connected account has no quota left for ' + label + '.' + resetText
                : 'No other Antigravity account has quota left for ' + label + ' — all ' + list.length +
                  ' connected accounts are used up.' + resetText) +
                ' Add another Google account in Connect Accounts, or wait for the reset.'
        };
    }

    /** Re-enable accounts whose quota pause has expired, and forget stale pause records. */
    static async resumeExpiredQuotaPauses() {
        const settings = AntigravityManager.getSettings();
        const pauses = { ...(settings.quotaPauses || {}) };
        const now = Date.now();
        let changed = false;
        for (const email of Object.keys(pauses)) {
            const pause = pauses[email] || {};
            if (Date.parse(pause.until || 0) > now) continue;
            const file = String(pause.file || '');
            if (file) {
                try { await AntigravityManager.setManagedCredentialDisabled(file, false); }
                catch (err) { console.warn('[Antigravity] Could not resume ' + email + ': ' + shortFailure(err)); }
            }
            delete pauses[email];
            changed = true;
        }
        if (changed) AntigravityManager.saveSettings({ quotaPauses: pauses });
        return changed;
    }

    /**
     * Pick the account that should serve `modelId` and pause the ones with no
     * quota left for it (CLIProxyAPI round-robins over the enabled credentials,
     * so pausing is what actually steers the next request — the same idea as the
     * original app skipping exhausted credentials).
     *
     * Returns { ok, model, from, to, switched, blocked, reason }. Never throws.
     */
    static async prepareQuotaRouting(modelId) {
        const settings = AntigravityManager.getSettings();
        if (settings.quotaAutoSwitch === false) return { ok: true, skipped: 'disabled' };
        const model = String(modelId || settings.primaryModel || 'gemini-3-flash');
        try {
            await AntigravityManager.resumeExpiredQuotaPauses();
            const overview = await AntigravityManager.getQuotaOverview({ model });
            const usable = (overview.accounts || []).filter(a => a.ok && !a.forbidden);
            if (!usable.length) return { ok: true, skipped: 'no-quota-data', model };
            if (overview.blocked) {
                return { ok: false, model, blocked: overview.blocked, code: 'AG_NO_ACCOUNT' };
            }

            const feasible = Quota.feasibleAccounts(await Quota.getMatrix({}), model);
            if (!feasible.length) {
                return { ok: false, model, code: 'AG_NO_ACCOUNT', blocked: overview.blocked || {
                    code: 'AG_NO_ACCOUNT', model,
                    message: 'No other Antigravity account has quota left for ' + model + '.'
                } };
            }

            const target = feasible[0];
            const previous = String(settings.activeAccountEmail || '');
            const switched = !!previous && previous.toLowerCase() !== target.email.toLowerCase();
            const pausedEmails = [];

            // Pause every credential that cannot serve this model until its reset
            // (max 6 h) so the proxy cannot land on it again for this run.
            const pauses = { ...(settings.quotaPauses || {}) };
            let pauseChanged = false;
            for (const acc of usable) {
                const row = acc.models.find(m => m.id === model) || acc.models.find(m => m.family === Quota.modelFamily(model));
                const dead = !row || row.percent <= Quota.USABLE_PERCENT;
                const isTarget = acc.email.toLowerCase() === target.email.toLowerCase();
                if (dead && !isTarget) {
                    const until = quotaPauseUntil(row ? row.resetAt : '', 6 * 60 * 60 * 1000);
                    pauses[acc.email] = { until, reason: 'quota', model, file: acc.file, at: new Date().toISOString() };
                    pauseChanged = true;
                    pausedEmails.push(acc.email);
                    try { await AntigravityManager.setManagedCredentialDisabled(acc.file, true); }
                    catch (err) { console.warn('[Antigravity] Could not pause exhausted account ' + acc.email + ': ' + shortFailure(err)); }
                } else if (!dead && (pauses[acc.email] || acc.disabled)) {
                    delete pauses[acc.email];
                    pauseChanged = true;
                    try { await AntigravityManager.setManagedCredentialDisabled(acc.file, false); }
                    catch (_) {}
                }
            }
            if (pauseChanged) AntigravityManager.saveSettings({ quotaPauses: pauses });
            if (previous !== target.email) AntigravityManager.saveSettings({ activeAccountEmail: target.email });

            return {
                ok: true,
                model,
                from: previous,
                to: target.email,
                percent: target.percent,
                switched,
                paused: pausedEmails,
                alternatives: feasible.length - 1
            };
        } catch (err) {
            console.warn('[Antigravity] Quota routing skipped: ' + shortFailure(err));
            return { ok: true, skipped: 'error', error: sanitizeForLog(err && err.message), model };
        }
    }

    /** Raw advertised model IDs from the running proxy. Intended for audits only. */
    static async fetchAdvertisedModelIds() {
        const settings = AntigravityManager.getSettings();
        const port = parseInt(settings.port, 10) || DEFAULT_PORT;
        const key = AntigravityManager.getEffectiveApiKey();
        const res = await fetch(`http://127.0.0.1:${port}/v1/models`, {
            headers: { 'Authorization': 'Bearer ' + key },
            signal: AbortSignal.timeout(4000)
        });
        if (!res.ok) throw agError(classifyProxyFailure(res.status, await res.text().catch(() => '')),
            `Antigravity model list failed (${res.status}).`);
        const data = await res.json().catch(() => ({}));
        if (!data || !Array.isArray(data.data)) throw agError('AG_ERROR', 'Antigravity model list was invalid.');
        return data.data.map(m => String(m && m.id ? m.id : m)).filter(Boolean);
    }

    /** Working-only model IDs for routing and UI status. Advertised-but-dead IDs never reach callers. */
    static async fetchModelIds() {
        return filterWorking(await AntigravityManager.fetchAdvertisedModelIds());
    }

    /**
     * List all accounts currently in ~/.cli-proxy-api
     */
    static listAccounts() {
        const authDir = AntigravityManager.getAuthDir();
        const accounts = [];
        try {
            const files = fs.readdirSync(authDir);
            for (const f of files) {
                if (!f.endsWith('.json')) continue;
                const fullPath = path.join(authDir, f);
                try {
                    const data = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
                    accounts.push({
                        file: f,
                        email: data.email || f.replace(/^antigravity-|\.json$/g, ''),
                        type: data.type || (f.startsWith('antigravity') ? 'antigravity' : 'codex'),
                        expired: data.expired || null,
                        disabled: !!data.disabled,
                        project_id: data.project_id || ''
                    });
                } catch (_) {}
            }
        } catch (_) {}
        return accounts;
    }

    static getEffectiveApiKey() {
        const settings = AntigravityManager.getSettings();
        if (settings.apiKey && settings.apiKey !== DEFAULT_KEY) return settings.apiKey;
        const configFiles = [
            PROXY_CONFIG_FILE
        ];
        for (const cf of configFiles) {
            try {
                if (fs.existsSync(cf)) {
                    const text = fs.readFileSync(cf, 'utf8');
                    const m = text.match(/api-keys:\s*\r?\n\s*-\s*['"]?([^'"\r\n]+)['"]?/);
                    if (m && m[1]) return m[1].trim();
                }
            } catch (_) {}
        }
        return settings.apiKey || DEFAULT_KEY;
    }

    /**
     * Locate cli-proxy-api.exe on the system
     */
    static findProxyExe() {
        const candidates = [
            process.resourcesPath ? path.join(process.resourcesPath, 'bin', 'cli-proxy-api.exe') : null,
            process.resourcesPath ? path.join(process.resourcesPath, 'bin', 'cli-proxy-api', 'cli-proxy-api.exe') : null,
            path.join(path.dirname(process.execPath || ''), 'resources', 'bin', 'cli-proxy-api.exe'),
            path.join(HOME, '.cli-proxy-api', 'cli-proxy-api.exe'),
            path.join(__dirname, '..', '..', 'bin', 'cli-proxy-api.exe'),
            path.join(HOME, 'AppData', 'Local', 'Programs', 'antigravity', 'cli-proxy-api.exe')
        ];
        // Working-folder and developer-PC locations: only in a development checkout (or VIDPULSE_DEV=1)
        if (isDevBuild()) {
            candidates.push(
                path.join(process.cwd(), 'bin', 'cli-proxy-api.exe'),
                path.join(process.cwd(), 'software', 'bin', 'cli-proxy-api.exe'),
                'D:\\Softwares\\vidpulse\\resources\\bin\\cli-proxy-api.exe',
                'D:\\xampp\\htdocs\\vidrush3\\software\\bin\\cli-proxy-api.exe'
            );
        }
        const updatesVersionsDir = path.join(HOME, 'AppData', 'Roaming', 'vidpulse-ai-studio', 'updates', 'versions');
        if (fs.existsSync(updatesVersionsDir)) {
            try {
                for (const ver of fs.readdirSync(updatesVersionsDir)) {
                    candidates.push(path.join(updatesVersionsDir, ver, 'bin', 'cli-proxy-api.exe'));
                }
            } catch (_) {}
        }
        for (const c of candidates) {
            if (c && fs.existsSync(c)) return c;
        }
        return null;
    }

    /**
     * Kill any old zombie proxy daemon from CapCut (it holds port 8317 with a different key).
     * Runs once per app session, asynchronously, so it never blocks the UI. Returns a promise.
     */
    static killStaleCapcutProxies() {
        if (staleKillPromise) return staleKillPromise;
        staleKillPromise = new Promise((resolve) => {
            if (process.platform !== 'win32') return resolve();
            try {
                const child = execFile('powershell.exe', [
                    '-NoProfile', '-NonInteractive', '-Command',
                    "Get-Process -Name 'cli-proxy-api' -ErrorAction SilentlyContinue | Where-Object { $_.Path -like '*CapCut*' } | Stop-Process -Force -ErrorAction SilentlyContinue"
                ], { windowsHide: true, timeout: 15000 }, () => resolve());
                child.on('error', () => resolve());
            } catch (_) {
                resolve();
            }
        });
        return staleKillPromise;
    }

    /**
     * Ensure proxy config.yaml exists with ABSOLUTE auth-dir path and the port the app probes
     */
    static ensureProxyConfig(port) {
        const authDirAbs = path.resolve(AntigravityManager.getAuthDir()).replace(/\\/g, '/');
        if (!fs.existsSync(PROXY_DATA_DIR)) {
            try { fs.mkdirSync(PROXY_DATA_DIR, { recursive: true }); } catch (_) {}
        }
        let usePort = parseInt(port, 10);
        if (!usePort || usePort < 1 || usePort > 65535) {
            const s = AntigravityManager.getSettings();
            usePort = parseInt(s.port, 10) || DEFAULT_PORT;
        }
        const content = `# VidPulse AI Studio Model Proxy
host: "127.0.0.1"
port: ${usePort}
auth-dir: "${authDirAbs}"
api-keys:
  - "${DEFAULT_KEY}"
  - "${LEGACY_KEY}"
debug: false
routing:
  strategy: "round-robin"
quota-exceeded:
  switch-project: true
  switch-preview-model: true
`;
        try { fs.writeFileSync(PROXY_CONFIG_FILE, content, 'utf8'); } catch (_) {}
        return PROXY_CONFIG_FILE;
    }

    /** One probe of the proxy: { ok, status } (status 0 = nothing answered) */
    static async probeProxy(port, key, timeoutMs = 1500) {
        try {
            const res = await fetch(`http://127.0.0.1:${port}/v1/models`, {
                headers: { 'Authorization': 'Bearer ' + key },
                signal: AbortSignal.timeout(timeoutMs)
            });
            if (res.ok) {
                const data = await res.json().catch(() => null);
                // Our proxy answers with an OpenAI-style model list
                if (data && Array.isArray(data.data)) return { ok: true, status: res.status };
                return { ok: false, status: res.status, foreign: true };
            }
            return { ok: false, status: res.status };
        } catch (_) {
            return { ok: false, status: 0 };
        }
    }

    /** The reason the last start attempt failed (null when the engine is running) */
    static getLastProxyError() {
        return lastProxyError;
    }

    /**
     * Ensure the proxy daemon is running on localhost (settings.port, default 8317).
     * Auto-starts if not running. Resolves true/false (as before); the reason for a failure is kept
     * in getLastProxyError() and returned by checkProxyStatus().
     */
    static async ensureProxyRunning() {
        if (ensureInFlight) return ensureInFlight;
        ensureInFlight = (async () => {
            try {
                const r = await AntigravityManager._ensureProxyRunning();
                lastProxyError = r.ok ? null : { code: r.code || 'AG_OFFLINE', reason: r.reason || 'The local AI engine could not start.' };
                return r.ok;
            } catch (err) {
                lastProxyError = { code: 'AG_OFFLINE', reason: 'The local AI engine could not start: ' + (err && err.message ? err.message : err) };
                return false;
            }
        })();
        try { return await ensureInFlight; } finally { ensureInFlight = null; }
    }

    /**
     * ROUND 5: restart only the daemon THIS app spawned so a newly added account is reloaded from
     * ~/.cli-proxy-api. checkProxyStatus() merely reads token files, so without this the UI shows
     * "connected" while the running proxy still reports "no auth available". Never throws; never
     * touches unrelated processes on the port (it kills only our tracked child PID / config).
     */
    static async restartProxy() {
        accountBlockCache = null;   // ROUND 52: a restart must re-probe the accounts
        if (restartInFlight) return restartInFlight;
        restartInFlight = (async () => {
            try {
                if (ensureInFlight) await ensureInFlight;
                const settings = AntigravityManager.getSettings();
                const port = parseInt(settings.port, 10) || DEFAULT_PORT;
                const key = AntigravityManager.getEffectiveApiKey();
                const child = proxyDaemonExit ? null : proxyDaemonProcess;

                if (child && child.pid && child.exitCode === null) {
                    // Defensive: only a child we launched with our own -config may be stopped.
                    const args = child.spawnargs || [];
                    const ours = !args.length || args.includes('-config');
                    if (ours) {
                        try { child.kill(); } catch (_) {}
                        if (process.platform === 'win32') {
                            await new Promise((resolve) => {
                                try {
                                    execFile('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, timeout: 5000 }, () => resolve());
                                } catch (_) { resolve(); }
                            });
                        }
                        // Wait for the port to actually free up before asking ensureProxyRunning to start.
                        const deadline = Date.now() + 4000;
                        let stillUp = false;
                        while (Date.now() < deadline) {
                            const probe = await AntigravityManager.probeProxy(port, key, 500);
                            stillUp = !!probe.ok;
                            if (!probe.ok) break;
                            await new Promise(r => setTimeout(r, 200));
                        }
                        if (stillUp) {
                            return { ok: false, error: `The proxy on port ${port} did not stop; nothing was restarted.` };
                        }
                    }
                    proxyDaemonProcess = null;
                    proxyDaemonExit = { code: null, signal: 'SIGTERM' };
                }

                const ok = await AntigravityManager.ensureProxyRunning();
                if (!ok) {
                    const f = lastProxyError || {};
                    return { ok: false, code: f.code || 'AG_OFFLINE', error: f.reason || 'The local AI engine could not be restarted.' };
                }
                let status = {};
                try { status = await AntigravityManager.checkProxyStatus(); } catch (_) {}
                console.log('[Antigravity] Proxy restarted; connected accounts are reloaded.');
                return { ok: true, ...status };
            } catch (err) {
                return { ok: false, error: err && err.message ? err.message : String(err) };
            }
        })();
        try { return await restartInFlight; } finally { restartInFlight = null; }
    }

    static async _ensureProxyRunning() {
        await AntigravityManager.killStaleCapcutProxies();

        const settings = AntigravityManager.getSettings();
        const port = parseInt(settings.port, 10) || DEFAULT_PORT;
        const key = AntigravityManager.getEffectiveApiKey();

        // 1. Already listening and responsive?
        const first = await AntigravityManager.probeProxy(port, key, 1500);
        if (first.ok) return { ok: true };

        const ownAlive = proxyDaemonProcess && !proxyDaemonExit && proxyDaemonProcess.exitCode === null;

        // Something else answers on the port (not our proxy, or our proxy with another key)
        if (first.status && !ownAlive) {
            const reason = `Port ${port} is used by another program (it answered HTTP ${first.status}). Close the other AI proxy tool (or CapCut helper) and click Refresh.`;
            console.warn('[Antigravity]', reason);
            return { ok: false, code: 'AG_PORT_BUSY', reason };
        }

        // 2. Not running: find the executable and start the background daemon (unless ours is still starting)
        if (!ownAlive) {
            const exe = AntigravityManager.findProxyExe();
            if (!exe) {
                console.warn('[Antigravity] cli-proxy-api.exe not found on system');
                return { ok: false, code: 'AG_EXE_MISSING', reason: 'The local AI engine (cli-proxy-api.exe) is missing. Your antivirus may have removed it — reinstall VidPulse AI Studio or allow the file in your antivirus.' };
            }

            const configFile = AntigravityManager.ensureProxyConfig(port);
            const authDir = AntigravityManager.getAuthDir();

            let logFd = null;
            try { logFd = fs.openSync(PROXY_LOG_FILE, 'w'); } catch (_) { logFd = null; }
            try {
                console.log(`[Antigravity] Starting background proxy daemon on port ${port}...`);
                const child = spawn(exe, ['-config', configFile], {
                    cwd: authDir,
                    detached: true,
                    // ROUND 50: registers loopback management routes for per-account Test
                    // without persisting a plaintext management password in config.yaml.
                    env: { ...process.env, MANAGEMENT_PASSWORD: MANAGEMENT_KEY },
                    stdio: logFd !== null ? ['ignore', logFd, logFd] : 'ignore',
                    windowsHide: true
                });
                proxyDaemonExit = null;
                proxyDaemonProcess = child;
                // Spawn blocked by antivirus / missing file must never crash the app
                child.on('error', (err) => {
                    console.warn('[Antigravity] Proxy daemon process error:', err && err.message);
                    if (proxyDaemonProcess === child) proxyDaemonExit = { code: null, error: err && err.message ? err.message : String(err) };
                });
                child.on('exit', (code, signal) => {
                    if (proxyDaemonProcess === child) proxyDaemonExit = { code, signal };
                });
                child.unref();
            } catch (err) {
                console.warn('[Antigravity] Failed to spawn proxy daemon:', err.message);
                return { ok: false, code: 'AG_SPAWN_FAILED', reason: `The local AI engine could not be started (${err.message}). Your antivirus may be blocking cli-proxy-api.exe.` };
            } finally {
                if (logFd !== null) { try { fs.closeSync(logFd); } catch (_) {} }
            }
        }

        // 3. Wait (up to ~20 s on a first run, while Windows scans the file) for it to answer
        const deadline = Date.now() + PROXY_START_WAIT_MS;
        let lastStatus = 0;
        while (Date.now() < deadline) {
            await new Promise(r => setTimeout(r, 400));
            const probe = await AntigravityManager.probeProxy(port, key, 1000);
            if (probe.ok) {
                console.log('[Antigravity] Proxy daemon started successfully on port', port);
                return { ok: true };
            }
            lastStatus = probe.status || lastStatus;
            if (proxyDaemonExit) break;
        }

        const lines = readProxyLogTail(6);
        const detail = lines.length ? ' Last output: ' + lines.join(' | ') : '';
        if (proxyDaemonExit) {
            const ex = proxyDaemonExit;
            const what = ex.error ? `could not run (${ex.error})` : `stopped (exit code ${ex.code})`;
            const portHint = /address already in use|bind|only one usage/i.test(lines.join(' ')) ? ` Port ${port} is used by another program.` : '';
            const reason = `The local AI engine ${what}.${portHint}${detail}`;
            console.warn('[Antigravity]', reason);
            return { ok: false, code: portHint ? 'AG_PORT_BUSY' : 'AG_PROXY_EXITED', reason: reason.slice(0, 600) };
        }
        if (lastStatus) {
            return { ok: false, code: 'AG_PORT_BUSY', reason: `Port ${port} is used by another program (it answered HTTP ${lastStatus}).${detail}`.slice(0, 600) };
        }
        return { ok: false, code: 'AG_STARTING', reason: 'The local AI engine is still starting (Windows may be scanning it on first run). Click Refresh in a few seconds.' };
    }

    /**
     * Check proxy status and return available models and connected accounts
     */
    static async checkProxyStatus() {
        await AntigravityManager.ensureProxyRunning();

        const settings = AntigravityManager.getSettings();
        const port = parseInt(settings.port, 10) || DEFAULT_PORT;
        const key = AntigravityManager.getEffectiveApiKey();
        const accounts = AntigravityManager.listAccounts();
        const failure = lastProxyError;

        try {
            const res = await fetch(`http://127.0.0.1:${port}/v1/models`, {
                headers: { 'Authorization': 'Bearer ' + key },
                signal: AbortSignal.timeout(3000)
            });
            const data = await res.json().catch(() => ({}));
            const isOnline = res.ok && Array.isArray(data.data);
            const models = isOnline ? filterWorking(data.data.map(m => m.id)) : [];

            const out = {
                online: isOnline,
                port,
                accountsCount: accounts.length,
                accounts,
                models,
                settings
            };
            if (!isOnline) {
                out.reason = (failure && failure.reason) || `The local AI engine did not answer correctly (HTTP ${res.status}).`;
                out.reasonCode = (failure && failure.code) || 'AG_OFFLINE';
            }
            return out;
        } catch (err) {
            return {
                online: false,
                port,
                accountsCount: accounts.length,
                accounts,
                models: [],
                error: err.message,
                reason: (failure && failure.reason) || 'The local AI engine is not running.',
                reasonCode: (failure && failure.code) || 'AG_OFFLINE',
                settings
            };
        }
    }

    /**
     * Delete an account token file
     */
    static removeAccount(filename) {
        try {
            const safeName = path.basename(filename);
            const fullPath = path.join(AUTH_DIR, safeName);
            if (fs.existsSync(fullPath)) {
                fs.unlinkSync(fullPath);
                return { ok: true };
            }
            return { ok: false, error: 'File not found' };
        } catch (err) {
            return { ok: false, error: err.message };
        }
    }

    /**
     * Start OAuth login for a new Antigravity account
     */
    static async startLogin(provider = 'antigravity') {
        // Kill any previous hanging login child before starting a new one
        if (activeLoginChild && !activeLoginChild.killed) {
            try { activeLoginChild.kill(); } catch (_) {}
            activeLoginChild = null;
        }

        // Never wait more than a few seconds for the one-time CapCut sweep here
        await Promise.race([AntigravityManager.killStaleCapcutProxies(), new Promise(r => setTimeout(r, 4000))]);

        const exe = AntigravityManager.findProxyExe();
        if (!exe) {
            return {
                ok: false,
                error: 'cli-proxy-api.exe not found on system.',
                message: 'The local AI engine (cli-proxy-api.exe) is missing. Your antivirus may have removed it — reinstall VidPulse AI Studio or allow the file in your antivirus.'
            };
        }

        const settings = AntigravityManager.getSettings();
        const configFile = AntigravityManager.ensureProxyConfig(parseInt(settings.port, 10) || DEFAULT_PORT);
        const authDir = AntigravityManager.getAuthDir();

        const flag = provider === 'codex' ? '-codex-login' : '-antigravity-login';
        activeLoginUrl = null;
        loginState = { active: true, exited: false, exitCode: null, error: null, lastLines: [] };

        let child;
        try {
            // Pass -config, -no-browser, and set cwd to authDir
            child = spawn(exe, ['-config', configFile, '-no-browser', flag], {
                cwd: authDir,
                stdio: ['ignore', 'pipe', 'pipe'],
                windowsHide: true
            });
        } catch (err) {
            loginState = { active: false, exited: true, exitCode: null, error: err.message, lastLines: [] };
            return { ok: false, error: err.message, message: `Sign-in could not start (${err.message}). Your antivirus may be blocking cli-proxy-api.exe.` };
        }

        activeLoginChild = child;
        const myState = loginState;

        const extractUrl = (text) => {
            const match = text.match(/https?:\/\/[^\s"'<>]+/i);
            if (match && (match[0].includes('oauth') || match[0].includes('accounts.google') || match[0].includes('auth') || match[0].includes('login'))) {
                let url = match[0].replace(/[.,;)\]]+$/, '');
                // Ensure Google prompts for account selection so multiple accounts can be added easily
                if (url.includes('prompt=consent') && !url.includes('select_account')) {
                    url = url.replace('prompt=consent', 'prompt=select_account%20consent');
                } else if (!url.includes('prompt=')) {
                    url += (url.includes('?') ? '&' : '?') + 'prompt=select_account%20consent';
                }
                return url;
            }
            return null;
        };

        const onData = (chunk) => {
            const str = chunk.toString();
            console.log('[Antigravity Login]', str.trim());
            try { myState.lastLines = myState.lastLines.concat(tailLines(str, 6)).slice(-6); } catch (_) {}
            if (!activeLoginUrl && activeLoginChild === child) {
                const found = extractUrl(str);
                if (found) activeLoginUrl = found;
            }
        };

        if (child.stdout) child.stdout.on('data', onData);
        if (child.stderr) child.stderr.on('data', onData);

        // Spawn blocked by antivirus must not crash the main process
        child.on('error', (err) => {
            console.warn('[Antigravity Login] Process error:', err && err.message);
            myState.error = err && err.message ? err.message : String(err);
            myState.exited = true;
            myState.active = false;
            if (activeLoginChild === child) activeLoginChild = null;
        });

        child.on('close', (code) => {
            console.log('[Antigravity Login] Child closed with code', code);
            myState.exited = true;
            myState.active = false;
            myState.exitCode = code;
            if (activeLoginChild === child) activeLoginChild = null;
        });

        // Wait up to ~30 seconds for the auth URL (first run on a new PC is slow)
        const deadline = Date.now() + LOGIN_URL_WAIT_MS;
        while (Date.now() < deadline) {
            if (activeLoginUrl || myState.exited) break;
            await new Promise(r => setTimeout(r, 250));
        }

        if (!activeLoginUrl && myState.exited) {
            const detail = myState.error || (myState.lastLines.length ? myState.lastLines.join(' | ') : `exit code ${myState.exitCode}`);
            return {
                ok: false,
                started: false,
                url: null,
                error: detail,
                message: 'Sign-in could not start. ' + (myState.error ? 'Your antivirus may be blocking cli-proxy-api.exe.' : 'Please try again.')
            };
        }

        return {
            started: true,
            url: activeLoginUrl,
            message: activeLoginUrl ? 'Sign-in link ready. Opening browser...' : 'Still starting… please wait'
        };
    }

    /** Sign-in progress for the UI while it waits for the link: { active, url, exited, error } */
    static getLoginStatus() {
        return {
            active: !!activeLoginChild,
            url: activeLoginUrl,
            exited: !!loginState.exited,
            exitCode: loginState.exitCode,
            error: loginState.error || (loginState.exited && !activeLoginUrl && loginState.lastLines.length ? loginState.lastLines.join(' | ') : null)
        };
    }

    static getLoginUrl() {
        return activeLoginUrl;
    }

    static cancelLogin() {
        if (activeLoginChild) {
            try { activeLoginChild.kill(); } catch (_) {}
            activeLoginChild = null;
            activeLoginUrl = null;
            return { ok: true };
        }
        return { ok: false, message: 'No login active' };
    }

    /** PIDs of processes this app started (proxy daemon, sign-in helper) */
    static getChildPids() {
        const pids = [];
        try { if (proxyDaemonProcess && proxyDaemonProcess.pid && !proxyDaemonExit) pids.push(proxyDaemonProcess.pid); } catch (_) {}
        try { if (activeLoginChild && activeLoginChild.pid) pids.push(activeLoginChild.pid); } catch (_) {}
        return pids;
    }

    /** App is quitting: stop only the processes we spawned so reinstalling never meets locked files */
    static shutdown() {
        for (const child of [activeLoginChild, proxyDaemonExit ? null : proxyDaemonProcess]) {
            if (!child) continue;
            try { child.kill(); } catch (_) {}
            try { if (child.pid) process.kill(child.pid); } catch (_) {}
        }
        activeLoginChild = null;
        activeLoginUrl = null;
        proxyDaemonProcess = null;
    }

    /**
     * Send a Chat Completion request to local Antigravity models.
     * Auto-retries on fallback model if primary model exhausts quota.
     * Errors carry err.code: AG_OFFLINE, AG_AUTH (sign in needed), AG_ONBOARDING (account not activated),
     * AG_BUSY (all models busy / rate limited) or AG_ERROR. The result has truncated:true when the
     * reply was cut off by max_tokens (finish_reason "length").
     */
    /** Public entry point: serialized so a per-account Test never races generation. */
    static async chatCompletion(options) {
        return withOperationQueue(async () => {
            // ROUND 52: a fresh account-level block makes every further call fail
            // the same way. Fail fast for a short window instead of re-waiting.
            if (accountBlockCache && Date.now() - accountBlockCache.at < ACCOUNT_BLOCK_TTL_MS) {
                console.warn('[Antigravity] Account block still fresh (' + accountBlockCache.code + '); skipping model cascade.');
                throw agError(accountBlockCache.code, accountBlockCache.message, accountBlockCache.detail);
            }
            const health = await AntigravityManager.getUnavailableReason();
            if (!health.ok) {
                console.warn('[Antigravity] All accounts unavailable (' + health.code + '); skipping model cascade.');
                rememberBlock(health.code, health.message, (health.accounts || []).join(','));
                const fresh = accountBlockCache;
                throw agError(fresh.code, fresh.message, fresh.detail);
            }
            // ROUND 57: pick the account with quota left for this model and pause the
            // rest, so the proxy stops landing on an exhausted credential.
            const routing = await AntigravityManager.prepareQuotaRouting(options && options.model);
            if (routing && routing.ok === false && routing.code === 'AG_NO_ACCOUNT') {
                if (routing.blocked && routing.blocked.perModel) {
                    // Audit fix 57b: ONE model being out of quota on every account must
                    // not abort the call — the cascade below fails over to a model that
                    // can still serve. Only an account-level verdict (no account left
                    // at all) refuses to start.
                    console.log('[Antigravity] ' + ((routing.blocked && routing.blocked.message) ||
                        'No account has quota left for this model; failing over to another model.'));
                } else {
                    const msg = (routing.blocked && routing.blocked.message) ||
                        'No other Antigravity account has quota left for this model.';
                    console.warn('[Antigravity] ' + msg);
                    throw agError('AG_NO_ACCOUNT', msg, routing.model);
                }
            }
            if (routing && routing.switched) {
                console.warn('[Antigravity] Quota switch: ' + routing.from + ' -> ' + routing.to +
                    ' (' + routing.percent + '% left for ' + routing.model + ').');
            }
            return AntigravityManager._chatCompletionImpl(options);
        });
    }

    /** Clears the short-lived account-block cache (Test, Refresh, settings change). */
    static resetAccountBlockCache() {
        accountBlockCache = null;
    }

    static async _chatCompletionImpl({ messages, model = null, temperature = 0.7, max_tokens = 4000 }) {
        const running = await AntigravityManager.ensureProxyRunning();
        if (!running) {
            const f = lastProxyError || {};
            throw agError('AG_OFFLINE', f.reason || 'The local AI engine is not running.', f.code);
        }

        const settings = AntigravityManager.getSettings();
        const port = parseInt(settings.port, 10) || DEFAULT_PORT;
        const key = AntigravityManager.getEffectiveApiKey();
        // Long scripts take a while on slower models; everything else gets ~90 s per request
        const requestTimeoutMs = max_tokens > 5000 ? 150000 : 90000;
        const overallDeadline = Date.now() + 8 * 60 * 1000;

        let liveModels = [];
        try { liveModels = await AntigravityManager.fetchModelIds(); }
        catch (err) { console.warn('[Antigravity] Live model list unavailable; using configured candidates.', shortFailure(err)); }

        const tryModel = async (targetModel, attempt = 1) => {
            let res;
            try {
                res = await fetch(`http://127.0.0.1:${port}/v1/chat/completions`, {
                    method: 'POST',
                    headers: {
                        'Authorization': 'Bearer ' + key,
                        'Content-Type': 'application/json'
                    },
                    body: JSON.stringify({
                        model: targetModel,
                        messages,
                        temperature,
                        max_tokens
                    }),
                    signal: AbortSignal.timeout(requestTimeoutMs)
                });
            } catch (err) {
                const timedOut = err && (err.name === 'TimeoutError' || err.name === 'AbortError');
                throw agError(timedOut ? 'AG_BUSY' : 'AG_OFFLINE',
                    timedOut ? `Antigravity model ${targetModel} did not answer within ${Math.round(requestTimeoutMs / 1000)}s` : `Antigravity proxy unreachable: ${sanitizeForLog(err && err.message)}`);
            }

            if (!res.ok) {
                const text = await res.text().catch(() => '');
                const kind = classifyProxyFailure(res.status, text);
                // ROUND 57b: record what the provider said about this account+model.
                // A per-model 429 is invisible to both quota endpoints, and a 404 means
                // the ID does not exist for this account, so both must be remembered.
                // Attempt 2 has already round-robined to the other credential, so the
                // same answer proves the model, not the account, is the problem.
                if (attempt > 1) {
                    Quota.noteModelOutcomeEverywhere(targetModel, { status: res.status, text });
                } else {
                    Quota.noteModelOutcome(
                        AntigravityManager.getSettings().activeAccountEmail,
                        targetModel,
                        { status: res.status, text }
                    );
                }
                // ROUND 52: the provider may answer a 503 after ~50s and include a
                // retryDelay. Retrying immediately then doubles the wait for nothing.
                const delayMatch = text.match(/"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/i);
                const retryDelaySec = delayMatch ? parseFloat(delayMatch[1]) : 0;
                const perModelQuota = res.status === 429 && /quota|resource_exhausted|exhausted your capacity/i.test(text);
                const transient = (res.status === 429 || res.status === 503 || res.status === 529) &&
                    (kind === 'AG_CAPACITY' || kind === 'AG_BUSY');
                // One retry on the same ID: the proxy round-robins over the enabled
                // credentials, so this is what actually moves the request to the next
                // account when a model is exhausted for only one of them.
                if (transient && attempt === 1 && (perModelQuota || retryDelaySec < 10)) {
                    console.log(`[Antigravity] HTTP ${res.status} on ${targetModel}; one retry on the next account...`);
                    await sleep(res.status === 429 ? 1200 : 600);
                    return tryModel(targetModel, 2);
                }
                throw agError(kind, `Antigravity proxy error (${res.status}): ${sanitizeForLog(text)}`, sanitizeForLog(text));
            }

            const data = await res.json();
            const choice = data.choices && data.choices[0] ? data.choices[0] : null;
            const content = choice && choice.message ? choice.message.content : '';
            const finishReason = choice ? (choice.finish_reason || null) : null;
            const truncated = finishReason === 'length' || finishReason === 'max_tokens';
            if (truncated) {
                console.warn(`[Antigravity] Reply from ${targetModel} was cut off at max_tokens=${max_tokens} (finish_reason=${finishReason}); the result may be incomplete.`);
            }
            accountBlockCache = null;   // ROUND 52: a working answer clears the block
            Quota.noteModelOutcome(AntigravityManager.getSettings().activeAccountEmail, targetModel, { status: 200 });
            return {
                content,
                model: targetModel,
                usage: data.usage || null,
                finishReason,
                truncated
            };
        };

        // ROUND 57b: order by what the accounts can actually serve right now (advertised
        // by the proxy AND present in the account's own Google model list), so a model
        // that is out of quota, unknown to the proxy, or unknown to Google is never tried.
        let ranked = null;
        try {
            const matrix = await Promise.race([
                Quota.getMatrix({}),
                new Promise((resolve) => setTimeout(() => resolve(null), 4000))
            ]);
            if (matrix) ranked = Quota.rankCandidates(matrix, liveModels, { requested: model || settings.primaryModel });
        } catch (_) { /* quota is advisory: fall back to the configured order */ }

        const candidateModels = buildModelCandidates(model, settings, liveModels,
            ranked && ranked.ranked, settings.lastServedModel);
        if (!candidateModels.length) {
            throw agError('AG_BUSY', 'No Antigravity model can serve this request right now — every advertised model is out of quota or cooling down. Open Connect Accounts and check the quota rows.');
        }
        if (ranked && ranked.dropped.length) {
            console.log('[Antigravity] Skipping models in cooldown: ' + ranked.dropped.join(', '));
        }

        const failures = [];
        const tried = [];
        let accountFailures = 0;
        // Walking every candidate can cost a minute each when the provider is slow;
        // ~100 s is enough to find a healthy model without blocking the pipeline.
        const cascadeDeadline = Date.now() + 100000;
        for (const m of candidateModels) {
            if (Date.now() > overallDeadline || Date.now() > cascadeDeadline) break;
            try {
                const out = await tryModel(m);
                if (tried.length) {
                    console.log(`[Antigravity] Served by ${m} after ${tried.length} other model(s): ${tried.join(', ')}.`);
                }
                noteServedModel(m);
                return out;
            } catch (err) {
                tried.push(m);
                failures.push(err);
                console.log(`[Antigravity] ${m} unavailable (${shortFailure(err)}); next candidate.`);
                // ROUND 50: capacity can be per model/account. Never abort the whole cascade
                // on the first 503; only a dead proxy or bad local key makes further attempts futile.
                if (err.code === 'AG_OFFLINE' || err.code === 'AG_PROXY_KEY') break;
                // ROUND 52: onboarding/auth failures are account-level, not model-level.
                // Two attempts are enough to confirm; walking every model only delays the answer.
                if (err.code === 'AG_ONBOARDING' || err.code === 'AG_AUTH') {
                    if (++accountFailures >= 2) break;
                }
                await sleep(120);
            }
        }

        console.warn('[Antigravity] All model candidates failed:', failures.map(shortFailure).join(' || '));
        const codes = failures.map(e => e.code);
        const detail = failures.map(e => e.detail || e.message).join(' || ');
        // ROUND 52: the proxy wraps an account-level 403 (region/quota) in a 503,
        // so the per-request code is only AG_ONBOARDING/AG_BUSY. Read the credential's
        // real provider message and report that instead of a misleading generic label.
        const block = await AntigravityManager.getCredentialBlockReason();
        const hasCapacity = codes.includes('AG_CAPACITY');
        // ROUND 57: when the failure smells like an exhausted quota, say so explicitly
        // (and name the reset) instead of the generic "busy" label.
        const quotaSmell = failures.some(e => looksLikeQuotaExhaustion(e.detail || e.message));
        if (quotaSmell || hasCapacity) {
            const quotaCheck = await AntigravityManager.getQuotaOverview({ model: model || settings.primaryModel })
                .catch(() => null);
            if (quotaCheck && quotaCheck.blocked) {
                rememberBlock('AG_NO_ACCOUNT', quotaCheck.blocked.message, detail);
                throw agError('AG_NO_ACCOUNT', quotaCheck.blocked.message, detail);
            }
        }
        // A location block explains an auth/onboarding failure, but not a real
        // capacity failure — never overwrite a more specific capacity result.
        if (block && block.code === 'AG_LOCATION' && !hasCapacity) {
            rememberBlock('AG_LOCATION', block.message, detail);
            throw agError('AG_LOCATION', block.message, detail);
        }
        if (hasCapacity) {
            const msg = 'Every available Antigravity model was busy or out of capacity. Check the Test button on each account in Connect Accounts, then retry.';
            rememberBlock('AG_CAPACITY', msg, detail);
            throw agError('AG_CAPACITY', msg, detail);
        }
        if (block && block.code === 'AG_COOLDOWN') {
            rememberBlock('AG_COOLDOWN', block.message, detail);
            throw agError('AG_COOLDOWN', block.message, detail);
        }
        if (codes.includes('AG_AUTH')) {
            const msg = 'No signed-in Antigravity account is available — please sign in to an Antigravity account in Accounts & AI Engines.';
            rememberBlock('AG_AUTH', msg, detail);
            throw agError('AG_AUTH', msg, detail);
        }
        if (codes.includes('AG_ONBOARDING') && !codes.includes('AG_BUSY')) {
            const msg = 'This Google account is not activated for Antigravity yet. Open Antigravity once with this account (or add a different Google account), then try again.';
            rememberBlock('AG_ONBOARDING', msg, detail);
            throw agError('AG_ONBOARDING', msg, detail);
        }
        if (codes.length && codes.every(c => c === 'AG_OFFLINE')) {
            throw agError('AG_OFFLINE', 'The local AI engine stopped answering. Click Refresh in Accounts & AI Engines and try again.', detail);
        }
        throw agError('AG_BUSY', 'AI accounts are busy or not signed in — please sign in to an Antigravity account or try again in a minute.', detail);
    }

    /**
     * ROUND 50: one-to-two-line live inference test for a specific saved account.
     * CLIProxyAPI v7 has no account-pinned verify endpoint, so this temporarily disables
     * every other credential, runs a tiny chat request, and restores all original states.
     * Returns sanitized metadata only — no token, key, or raw provider body.
     */
    static async testAccount(payload) {
        return withOperationQueue(async () => {
            const requestedFile = String((payload && payload.file) || '');
            const requestedEmail = String((payload && payload.email) || '').trim().toLowerCase();
            try {
                const running = await AntigravityManager.ensureProxyRunning();
                if (!running) {
                    const f = lastProxyError || {};
                    throw agError('AG_OFFLINE', f.reason || 'The local AI engine is not running.', f.code);
                }

                const entries = await AntigravityManager.listManagedCredentials();
                const target = entries.find(e => (requestedFile && e.file === requestedFile) ||
                    (requestedEmail && String(e.email).trim().toLowerCase() === requestedEmail));
                if (!target) {
                    throw agError('AG_AUTH', 'This Antigravity account is not loaded in the local AI engine. Click Refresh, then test again.',
                        `target=${requestedFile || requestedEmail || '(none)'}`);
                }
                if (target.disabled || target.unavailable || /invalid|expired|error/i.test(target.status)) {
                    const reason = classifyCredentialReason(target.statusMessage);
                    return {
                        ok: false,
                        connected: false,
                        code: target.disabled ? 'AG_AUTH' : reason.code,
                        email: target.email,
                        file: target.file,
                        status: target.status || 'disabled',
                        reasonCode: reason.code,
                        error: target.disabled
                            ? 'This account is disabled in the local AI engine.'
                            : reason.message
                    };
                }

                // v7.2.155 management routes require the credential FILE NAME,
                // not the runtime auth_index, for PATCH /auth-files/status.
                const targetKey = String(target.name || target.file || '');
                const others = entries.filter(e => String(e.name || e.file || '') !== targetKey && !e.disabled);
                const changed = [];
                try {
                    for (const entry of others) {
                        const name = String(entry.name || entry.file || '');
                        await AntigravityManager.setManagedCredentialDisabled(name, true);
                        changed.push(name);
                    }

                    const settings = AntigravityManager.getSettings();
                    let models = [];
                    try { models = await AntigravityManager.fetchModelIds(); } catch (_) {}
                    const candidates = buildModelCandidates(settings.scriptModel, settings, models);
                    let lastError = null;
                    for (const model of candidates) {
                        const started = Date.now();
                        try {
                            const reply = await AntigravityManager._chatCompletionImpl({
                                messages: [{ role: 'user', content: 'Reply with exactly: OK' }],
                                model,
                                temperature: 0,
                                max_tokens: 16
                            });
                            accountBlockCache = null;   // ROUND 52: Test proved the account works
                            return {
                                ok: true,
                                connected: true,
                                email: target.email,
                                file: target.file,
                                model: reply.model || model,
                                latencyMs: Date.now() - started,
                                reply: String(reply.content || '').trim().slice(0, 80)
                            };
                        } catch (err) {
                            lastError = err;
                        }
                    }
                    throw lastError || agError('AG_BUSY', 'No available model answered for this account.');
                } finally {
                    for (const name of changed) {
                        try { await AntigravityManager.setManagedCredentialDisabled(name, false); }
                        catch (err) { console.warn('[Antigravity] Could not restore account ' + name + ':', shortFailure(err)); }
                    }
                }
            } catch (err) {
                let code = String((err && err.code) || 'AG_ERROR');
                let message = sanitizeForLog((err && err.message) || 'Antigravity account test failed.');
                // ROUND 52: a credential can look "active" while Google still blocks
                // it (403 UNSUPPORTED_LOCATION). Prefer the provider's real reason.
                try {
                    const block = await AntigravityManager.getCredentialBlockReason();
                    // Only adopt a block that belongs to the account under test —
                    // another account's location error must not be misattributed.
                    const owns = block && (block.accounts || []).some(a =>
                        String(a).trim().toLowerCase() === requestedEmail);
                    if (owns && (block.code === 'AG_LOCATION' || block.code === 'AG_COOLDOWN')) {
                        code = block.code;
                        message = block.message;
                    }
                } catch (_) {}
                return {
                    ok: false,
                    connected: false,
                    code,
                    error: message,
                    email: requestedEmail,
                    file: requestedFile
                };
            }
        });
    }
}

module.exports = AntigravityManager;
