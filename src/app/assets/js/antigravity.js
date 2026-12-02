/**
 * VidPulse AI Desktop - Accounts & AI Engines View Controller
 * Manages Google Accounts (permanent browser profiles) and Antigravity Accounts (Claude/Gemini).
 */

const AntigravityUI = {
    data: null,
    flowAccounts: [],
    flowStatusData: null,
    tiktokAccounts: [],
    gvidsAccounts: [],
    ytcAccounts: [],
    loading: false,
    pollTimer: null,
    _addPending: { tiktok: false, gvids: false },
    _studioPending: { tiktok: false, gvids: false },

    init() {
        this.injectStyles();
        if (window.electronAPI && typeof window.electronAPI.onFlowAccountUpdated === 'function') {
            window.electronAPI.onFlowAccountUpdated(() => {
                this.refresh();
            });
        }
        if (window.electronAPI && typeof window.electronAPI.onTiktokAccountUpdated === 'function') {
            window.electronAPI.onTiktokAccountUpdated(() => {
                this.refresh();
            });
        }
        if (window.electronAPI && typeof window.electronAPI.onGvidsAccountUpdated === 'function') {
            window.electronAPI.onGvidsAccountUpdated(() => {
                this.refresh();
            });
        }
        // YouTube account connect/disconnect/rename/recover events are emitted
        // from the main process. Without this subscription Connect Accounts
        // stayed stale until the user navigated away and back.
        if (window.electronAPI && typeof window.electronAPI.onYtcEvent === 'function') {
            window.electronAPI.onYtcEvent((data) => {
                const type = data && data.type;
                if (type === 'account' || type === 'session') this.refresh();
            });
        }
    },

    injectStyles() {
        if (document.getElementById('ag-custom-styles')) return;
        const style = document.createElement('style');
        style.id = 'ag-custom-styles';
        style.textContent = `
            .ag-switch {
                position: relative;
                display: inline-block;
                width: 44px;
                height: 24px;
                margin: 0;
            }
            .ag-switch input {
                opacity: 0;
                width: 0;
                height: 0;
            }
            .ag-slider {
                position: absolute;
                cursor: pointer;
                top: 0; left: 0; right: 0; bottom: 0;
                background-color: rgba(255, 255, 255, 0.1);
                transition: .25s ease;
                border-radius: 24px;
                border: 1px solid rgba(255, 255, 255, 0.15);
            }
            .ag-slider:before {
                position: absolute;
                content: "";
                height: 18px;
                width: 18px;
                left: 2px;
                bottom: 2px;
                background-color: #fff;
                transition: .25s ease;
                border-radius: 50%;
            }
            .ag-switch input:checked + .ag-slider {
                background-color: #beff00;
                border-color: #beff00;
            }
            .ag-switch input:checked + .ag-slider:before {
                transform: translateX(20px);
                background-color: #060709;
            }

            /* Dark theme matched model dropdown styling */
            .ag-select-field {
                width: 100% !important;
                background-color: #0F1013 !important;
                background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='14' height='14' viewBox='0 0 24 24' fill='none' stroke='%23BEFF00' stroke-width='2.2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E") !important;
                background-repeat: no-repeat !important;
                background-position: right 1rem center !important;
                background-size: 0.95rem !important;
                color: #EDEFF2 !important;
                border: 1px solid rgba(255, 255, 255, 0.08) !important;
                border-radius: 12px !important;
                padding: 0.65rem 2.4rem 0.65rem 0.95rem !important;
                font-family: inherit !important;
                font-size: 0.86rem !important;
                font-weight: 600 !important;
                outline: none !important;
                appearance: none !important;
                -webkit-appearance: none !important;
                cursor: pointer !important;
                box-shadow: inset 0 1px 2px rgba(0, 0, 0, 0.3) !important;
                transition: border-color 0.15s ease, box-shadow 0.15s ease, background-color 0.15s ease !important;
            }
            .ag-select-field:hover {
                border-color: rgba(190, 255, 0, 0.4) !important;
                background-color: #14161C !important;
            }
            .ag-select-field:focus {
                border-color: #BEFF00 !important;
                box-shadow: 0 0 0 3px rgba(190, 255, 0, 0.15) !important;
                background-color: #14161C !important;
            }
            .ag-select-field option {
                background-color: #0F1013 !important;
                color: #EDEFF2 !important;
                padding: 10px 14px !important;
            }
        `;
        document.head.appendChild(style);
    },

    async load() {
        // init() was never called by the view bootstrap — install event subscriptions once here
        if (!this._subscriptionsReady) {
            this._subscriptionsReady = true;
            this.init();
        }
        this.injectStyles();
        const container = document.getElementById('antigravity-panel-container');
        if (!container) return;
        this.renderSkeleton(container);
        await this.refresh();
    },

    async refresh() {
        if (!window.electronAPI) return;
        try {
            this.loading = true;
            if (window.electronAPI.antigravityStatus) {
                // A failure in the AI engine status must not abort the Gmail
                // account refresh that follows it.
                this.data = await window.electronAPI.antigravityStatus().catch(() => ({
                    online: false, accounts: [], models: [], settings: {}
                }));
            }
            if (window.electronAPI.flowAccountsList) {
                const res = await window.electronAPI.flowAccountsList().catch(() => ({ accounts: [] }));
                this.flowAccounts = res.accounts || [];
            }
            if (window.electronAPI.flowStatus) {
                this.flowStatusData = await window.electronAPI.flowStatus(false).catch(() => ({ connected: false }));
            }
            if (window.electronAPI.tiktokAccountsList) {
                const res = await window.electronAPI.tiktokAccountsList().catch(() => ({ accounts: [] }));
                this.tiktokAccounts = res.accounts || [];
            }
            if (window.electronAPI.gvidsAccountsList) {
                const res = await window.electronAPI.gvidsAccountsList().catch(() => ({ accounts: [] }));
                this.gvidsAccounts = res.accounts || [];
            }
            if (window.electronAPI.ytcAccounts) {
                // Keep the last known list when this one IPC read fails; an
                // empty fallback silently turned a saved Gmail into "0".
                const res = await window.electronAPI.ytcAccounts().catch((e) => {
                    console.warn('Gmail accounts could not be refreshed:', e && e.message ? e.message : e);
                    return null;
                });
                if (res && Array.isArray(res.accounts)) this.ytcAccounts = res.accounts;
                else if (!this.ytcAccounts) this.ytcAccounts = [];
            }
            const container = document.getElementById('antigravity-panel-container');
            if (container) this.render(container);
        } catch (e) {
            console.error('Failed to load status:', e);
        } finally {
            this.loading = false;
        }
    },

    /** Human "checked 12s ago" label for the quota strip. */
    quotaAge(ts) {
        if (!ts) return 'not read yet';
        const sec = Math.max(0, Math.round((Date.now() - Number(ts)) / 1000));
        if (sec < 45) return 'checked ' + sec + 's ago';
        const min = Math.round(sec / 60);
        return 'checked ' + min + 'm ago';
    },

    quotaResetLabel(iso) {
        const at = Date.parse(iso || '');
        if (!Number.isFinite(at)) return '';
        const ms = at - Date.now();
        if (ms <= 0) return 'resetting';
        const min = Math.round(ms / 60000);
        if (min < 60) return 'resets in ' + min + 'm';
        const hours = Math.floor(min / 60);
        if (hours < 24) return 'resets in ' + hours + 'h ' + (min % 60) + 'm';
        return 'resets in ' + Math.floor(hours / 24) + 'd ' + (hours % 24) + 'h';
    },

    /** Same offset without the verb, for sentences: "in 6d 0h". */
    quotaResetIn(iso) {
        return this.quotaResetLabel(iso).replace(/^resets /, '');
    },

    quotaTone(percent) {
        if (percent <= 2) return 'empty';
        if (percent < 25) return 'low';
        if (percent < 60) return 'mid';
        return 'high';
    },

    /**
     * ROUND 57: read per-account / per-model quota and repaint the strip.
     * Called on render and every 2 minutes; `force` hits Google again.
     */
    async loadQuota(force) {
        const bar = document.getElementById('ag-quota-bar');
        if (!bar) return;
        if (!window.electronAPI || typeof window.electronAPI.antigravityQuota !== 'function') {
            this.paintQuota({ error: 'Quota bridge is not available in this build.' });
            return;
        }
        const summary = document.getElementById('ag-quota-summary');
        if (summary && (force || !this.quota)) summary.textContent = force ? 'Refreshing from Google…' : 'Reading accounts…';
        try {
            const res = await window.electronAPI.antigravityQuota({ force: !!force });
            this.quota = (res && res.ok && res.quota) ? res.quota
                : { error: (res && res.error) || 'Quota is unavailable right now.', accounts: [], models: [], fetchedAt: 0 };
        } catch (err) {
            this.quota = { error: (err && err.message) || 'Quota read failed.', accounts: [], models: [], fetchedAt: 0 };
        }
        this.paintQuota();
        if (!this._quotaTimer) {
            this._quotaTimer = setInterval(() => {
                if (!document.getElementById('ag-quota-bar')) { clearInterval(this._quotaTimer); this._quotaTimer = null; return; }
                this.loadQuota(false);
            }, 120000);
        }
    },

    paintQuota(override) {
        const q = override || this.quota || {};
        const summaryEl = document.getElementById('ag-quota-summary');
        const bannerEl = document.getElementById('ag-quota-banner');
        const accounts = Array.isArray(q.accounts) ? q.accounts : [];

        if (summaryEl) {
            if (q.error) {
                summaryEl.textContent = q.error;
            } else if (!accounts.length) {
                summaryEl.textContent = 'No connected account to read quota from';
            } else {
                const healthy = accounts.filter(a => a.ok);
                const avg = healthy.length
                    ? Math.round(healthy.reduce((s, a) => s + (a.overallPercent || 0), 0) / healthy.length) : 0;
                const best = q.models && q.models.length ? q.models[0] : null;
                const coolN = accounts.reduce((s, a) => s + (Array.isArray(a.models) ? a.models.filter(m => m.cooling).length : 0), 0);
                const showBest = best && best.best > 2;   // "best … 0%" says nothing useful
                if (healthy.length) {
                    summaryEl.innerHTML = this.escapeHtml(accounts.length + ' accounts · ' + avg + '% average left · ' + this.quotaAge(q.fetchedAt)) +
                        (coolN ? this.escapeHtml(' · ' + coolN + ' model' + (coolN === 1 ? '' : 's') + ' out of quota') : '') +
                        (showBest ? ' · <span class="ag-quota-best">' + this.escapeHtml('best ' + best.name + ' ' + best.best + '%') + '</span>' : '');
                } else {
                    summaryEl.textContent = accounts.length + ' accounts · quota unreadable · ' + this.quotaAge(q.fetchedAt);
                }
            }
        }

        if (bannerEl) {
            if (q.blocked && q.blocked.message) {
                bannerEl.style.display = 'flex';
                bannerEl.innerHTML = '<i data-lucide="shield-alert" class="icon-xs"></i><span>' + this.escapeHtml(q.blocked.message) + '</span>';
            } else {
                bannerEl.style.display = 'none';
                bannerEl.innerHTML = '';
            }
        }

        const slots = document.querySelectorAll('[id^="ag-quota-"]');
        if (!accounts.length) {
            // Terminal state: never leave a spinner running after a failed read.
            const terminal = q.error
                ? 'Quota unavailable — use Refresh quota to try again.'
                : 'No connected account to read quota from.';
            for (const slot of slots) {
                if (slot.id === 'ag-quota-bar' || slot.id === 'ag-quota-banner' || slot.id === 'ag-quota-summary' || slot.id === 'ag-quota-auto') continue;
                slot.innerHTML = `<div class="ag-quota-note">${this.escapeHtml(terminal)}</div>`;
            }
            return;
        }
        for (const slot of slots) {
            if (slot.id === 'ag-quota-bar' || slot.id === 'ag-quota-banner' || slot.id === 'ag-quota-summary' || slot.id === 'ag-quota-auto') continue;
            const email = String(slot.getAttribute('data-email') || '').toLowerCase();
            const acc = accounts.find(a => String(a.email || '').toLowerCase() === email);
            slot.innerHTML = this.quotaCardHtml(acc, q);
        }
        if (typeof lucide !== 'undefined') lucide.createIcons();
    },

    /**
     * ROUND 57b: one row per shared quota group.
     * Google reports a single weekly bucket per group ("Gemini Models", "Claude and
     * GPT models") and repeats it on every model of that group, so nine separate
     * 100% rows implied nine separate budgets. They share one.
     */
    quotaGroups(models) {
        const map = new Map();
        for (const m of Array.isArray(models) ? models : []) {
            const key = m.groupName || ((m.family === 'claude' || m.family === 'gpt') ? 'Claude and GPT models' : 'Gemini Models');
            if (!map.has(key)) {
                map.set(key, {
                    name: key,
                    percentExact: m.percentExact === undefined ? m.percent : m.percentExact,
                    window: m.window || 'model',
                    resetAt: m.resetAt || '',
                    windows: m.windows || {},
                    models: []
                });
            }
            const g = map.get(key);
            const exact = m.percentExact === undefined ? m.percent : m.percentExact;
            if (exact < g.percentExact) { g.percentExact = exact; g.resetAt = m.resetAt || g.resetAt; }
            g.models.push(m);
        }
        return Array.from(map.values()).sort((a, b) => a.percentExact - b.percentExact);
    },

    /** Conservative percent label: floors to one decimal, never overstates what is left. */
    quotaPct(exact) {
        const n = Number(exact);
        if (!Number.isFinite(n)) return '0';
        const f = Math.floor(n * 10) / 10;
        return f % 1 === 0 ? String(f) : f.toFixed(1);
    },

    /** Short state for one model chip. */
    quotaChipState(m) {
        if (m.cooling === 'quota') {
            const until = Number(m.coolingUntil) || 0;   // audit fix: never render an epoch-based label
            return 'out of quota' + (until > Date.now() ? ' · ' + this.quotaResetLabel(new Date(until).toISOString()) : '');
        }
        if (m.cooling === 'rate') return 'rate limited · retrying';
        if (m.cooling === 'capacity') return 'busy · retrying';
        if (m.cooling === 'unsupported') return 'not offered by Google';
        if (m.routable === false) return 'not routed by the local engine';
        if ((m.percentExact === undefined ? m.percent : m.percentExact) <= 2) return 'no quota left';
        return 'ready';
    },

    /** One account's quota block: state chip + tier, then one row per shared group. */
    quotaCardHtml(acc, q) {
        if (!acc) {
            return '<div class="ag-quota-skeleton">Quota is not reported for this account yet.</div>';
        }
        const isPreferred = String(q && q.preferredEmail || '').toLowerCase() === String(acc.email || '').toLowerCase();
        const state = acc.paused
            ? '<span class="sa-badge sa-badge-warning">Paused · ' + this.escapeHtml(this.quotaResetLabel(acc.pauseUntil)) + '</span>'
            : !acc.ok
                ? '<span class="sa-badge sa-badge-danger">Unreadable</span>'
                : acc.exhausted
                    ? '<span class="sa-badge sa-badge-danger">No quota left</span>'
                    : isPreferred
                        ? '<span class="sa-badge sa-badge-success">In use</span>'
                        : '<span class="sa-badge">Standby</span>';
        const tier = acc.tier ? '<span class="ag-quota-tier">' + this.escapeHtml(acc.tier) + '</span>' : '';
        const avg = acc.ok ? (acc.overallPercent || 0) : 0;

        if (!acc.ok) {
            return '<div class="ag-quota-head">' + state + tier +
                '<span class="ag-quota-error">' + this.escapeHtml(acc.error || 'Quota is not readable for this account.') + '</span></div>';
        }

        const models = Array.isArray(acc.models) ? acc.models : [];
        const groups = this.quotaGroups(models);
        const cooling = models.filter(m => m.cooling);
        const readyCount = models.filter(m => !m.cooling && m.routable !== false && (m.percentExact === undefined ? m.percent : m.percentExact) > 2).length;
        const nameCount = new Map();
        for (const m of models) {
            const n = String(m.name || m.id);
            nameCount.set(n, (nameCount.get(n) || 0) + 1);
        }

        const row = (g) => {
            const exact = g.percentExact;
            const pctLabel = this.quotaPct(exact);
            const pct = Math.max(0, Math.min(100, Math.floor(exact)));
            const sub = [];
            const w = g.windows && g.windows.weekly;
            const f = g.windows && g.windows.fiveHour;
            if (w) {
                sub.push('Weekly ' + this.quotaPct(w.exact) + '% left');
                if (w.resetAt) sub.push(this.quotaResetLabel(w.resetAt));
            }
            if (f) sub.push('5h limit ' + this.quotaPct(f.exact) + '%');
            sub.push(g.models.length + ' model' + (g.models.length === 1 ? '' : 's') + ' share it');
            const chips = g.models.map((m) => {
                const pct = m.percentExact === undefined ? m.percent : m.percentExact;
                const tone = m.cooling ? 'cooled'
                    : (m.routable === false ? 'out' : (pct <= 2 ? 'empty' : 'ok'));
                // Google reuses one display name for several ids (five of them are all
                // "Gemini 3.5 Flash Lite"), which reads as duplicated data. Fall back to
                // the id whenever the name is not unique, and always keep the id in title.
                const raw = String(m.name || m.id);
                const label = (nameCount.get(raw) || 0) > 1 ? m.id : raw;
                return '<li class="ag-quota-chip" data-tone="' + tone + '" data-model="' + this.escapeHtml(m.id) + '" title="' +
                    this.escapeHtml(m.id) + ' — ' + this.escapeHtml(this.quotaChipState(m)) +
                    '"><span class="ag-quota-chip-name">' + this.escapeHtml(label) +
                    '</span><span class="ag-quota-chip-state">' + this.escapeHtml(this.quotaChipState(m)) + '</span></li>';
            }).join('');
            return `
            <li class="ag-quota-row" data-group="${this.escapeHtml(g.name)}">
                <span class="ag-quota-name" title="${this.escapeHtml(g.name)}">${this.escapeHtml(g.name)}</span>
                <span class="ag-quota-meter"><span class="ag-quota-fill" data-tone="${this.quotaTone(pct)}" style="width:${pct}%"></span></span>
                <span class="ag-quota-pct" data-tone="${this.quotaTone(pct)}">${pctLabel}%</span>
                <span class="ag-quota-reset">${this.escapeHtml(this.quotaResetLabel(g.resetAt))}</span>
                <div class="ag-quota-group-sub">${sub.map((s) => '<span>' + this.escapeHtml(s) + '</span>').join('')}</div>
                <ul class="ag-quota-chips">${chips}</ul>
            </li>`;
        };

        return `
            <div class="ag-quota-head">
                <span class="ag-quota-avg" data-tone="${this.quotaTone(avg)}">${avg}%<span class="ag-quota-avg-label"> left</span></span>
                ${state}${tier}
                <span class="ag-quota-count">${readyCount}/${models.length} models ready${cooling.length ? ' · ' + cooling.length + ' cooling down' : ''}</span>
            </div>
            <ul class="ag-quota-list">${groups.map(row).join('')}</ul>
            <div class="ag-quota-shared"><i data-lucide="info" class="icon-xs"></i><span>Google groups these models behind one weekly budget, so they move together. A model can still run out on its own — that shows as <b>out of quota</b> with its own reset time.</span></div>
            ${acc.paused ? `<div class="ag-quota-note">Auto-switch is routing runs to another account. This one returns when its quota resets (${this.escapeHtml(this.quotaResetIn(acc.pauseUntil))}).</div>` : ''}
        `;
    },

    renderSkeleton(container) {
        container.innerHTML = `
            <div class="sa-wrap ca-v2 ca-skeleton" role="status" aria-live="polite">
                <div class="ca-skel-head">
                    <span class="ca-eyebrow">Account setup</span>
                    <span class="ca-skel-line is-title"></span>
                    <span class="ca-skel-line"></span>
                </div>
                <div class="ca-skel-grid">
                    <div class="ca-skel-card"><span class="ca-skel-line is-title"></span><span class="ca-skel-line"></span><span class="ca-skel-line is-short"></span><span class="ca-skel-line is-button"></span></div>
                    <div class="ca-skel-card"><span class="ca-skel-line is-title"></span><span class="ca-skel-line"></span><span class="ca-skel-line is-short"></span><span class="ca-skel-line is-button"></span></div>
                    <div class="ca-skel-card"><span class="ca-skel-line is-title"></span><span class="ca-skel-line"></span><span class="ca-skel-line is-short"></span><span class="ca-skel-line is-button"></span></div>
                </div>
                <div class="ca-skel-caption">Checking saved accounts and the local AI engine…</div>
            </div>
        `;
        if (typeof lucide !== 'undefined') lucide.createIcons();
    },

    render(container) {
        const d = this.data || { online: false, accounts: [], models: [], settings: {} };
        const s = d.settings || {};
        const agAccounts = d.accounts || [];
        const models = d.models || [];
        const isOnline = !!d.online;
        const flowAccs = this.flowAccounts || [];
        const ytcAccounts = this.ytcAccounts || [];
        const offlineReason = this.escapeHtml(d.reason || 'Unknown reason');
        const offlineHint = /refresh/i.test(offlineReason) ? '' : ' Start the engine, then use Refresh.';

        container.innerHTML = `
            <div class="sa-wrap ca-v2">
                <header class="sa-page-head ca-page-head ca-hero">
                    <div class="ca-hero-copy">
                        <span class="ca-eyebrow">Account setup</span>
                        <h3 class="sa-title">Everything VidPulse needs, connected</h3>
                        <p class="sa-subtitle ca-lede">Connect once, create everything. These accounts power AI planning, visuals and publishing — all in one place.</p>
                    </div>
                    <div class="ca-hero-actions sa-status-strip">
                        <span class="sa-badge ${isOnline ? 'sa-badge-success' : 'sa-badge-danger'}">
                            ${isOnline ? 'AI engine active · port ' + d.port : 'AI engine offline'}
                        </span>
                        <button class="btn btn-secondary btn-sm sa-secondary" onclick="AntigravityUI.refresh()" title="Refresh status">
                            <i data-lucide="refresh-cw" class="icon-xs"></i> Refresh
                        </button>
                    </div>
                    ${!isOnline ? `
                        <div class="ca-notice" role="status">
                            <i data-lucide="info" class="icon-xs"></i>
                            <span><b>Local engine is offline.</b> ${offlineReason}${offlineHint}</span>
                        </div>
                    ` : ''}
                </header>

                <nav class="ca-flow-map" aria-label="How these accounts work together">
                    <div class="ca-flow-step">
                        <span class="ca-flow-num">1</span>
                        <span><span class="ca-flow-label">AI planning</span><span class="ca-flow-target">Antigravity account · scripts and scenes</span></span>
                    </div>
                    <div class="ca-flow-step">
                        <span class="ca-flow-num">2</span>
                        <span><span class="ca-flow-label">Visuals &amp; voices</span><span class="ca-flow-target">Google Flow, TikTok and Google Vids</span></span>
                    </div>
                    <div class="ca-flow-step">
                        <span class="ca-flow-num">3</span>
                        <span><span class="ca-flow-label">Publishing</span><span class="ca-flow-target">Gmail owns your YouTube channels</span></span>
                    </div>
                </nav>

                <section class="ca-section" aria-labelledby="ca-engine-title">
                    <div class="ca-section-head">
                        <span class="ca-section-index">01</span>
                        <div>
                            <h4 class="ca-section-title" id="ca-engine-title">AI engine</h4>
                            <p class="ca-section-sub">One account for planning, with quota, model routing and voice providers kept together.</p>
                        </div>
                    </div>
                    <div class="ca-engine-grid">
                        <div class="ca-engine-main">
                            <section class="sa-card sa-card-accounts">
                                <div class="sa-card-head">
                                    <div class="sa-card-head-main">
                                        <div class="sa-avatar"><i data-lucide="sparkles" class="icon-xs"></i></div>
                                        <div>
                                            <h4 class="sa-card-title">Antigravity accounts <span class="sa-badge">${agAccounts.length}</span></h4>
                                            <p class="sa-card-desc">Google sign-in for AI script planning. It does not add a Gmail to YouTube Channels.</p>
                                        </div>
                                    </div>
                                </div>

                                <div id="ag-login-notice" class="sa-login-banner" style="display:none;">
                                    <span><i data-lucide="loader" class="icon-xs spin"></i> <b>Signing in with Google:</b> choose your account and click Allow.</span>
                                    <button class="btn btn-ghost btn-xs" onclick="AntigravityUI.cancelConnect()">Cancel</button>
                                </div>

                                ${agAccounts.length ? `
                                    <div class="ag-quota-bar" id="ag-quota-bar">
                                        <span class="ag-quota-bar-title"><i data-lucide="gauge" class="icon-xs"></i> Remaining quota</span>
                                        <span class="ag-quota-bar-summary" id="ag-quota-summary">Reading accounts…</span>
                                        <span class="ag-quota-bar-actions">
                                            <div class="sa-switch-row ag-quota-switch-row">
                                                <label class="sa-label" for="ag-quota-auto">Auto-switch</label>
                                                <label class="sa-switch ag-switch">
                                                    <input type="checkbox" id="ag-quota-auto" aria-label="Auto-switch accounts when quota runs out" ${s.quotaAutoSwitch !== false ? 'checked' : ''} onchange="AntigravityUI.updateSetting('quotaAutoSwitch', this.checked)">
                                                    <span class="ag-slider sa-slider"></span>
                                                </label>
                                            </div>
                                            <button type="button" class="btn btn-secondary btn-xs sa-secondary" onclick="AntigravityUI.loadQuota(true)" title="Re-read quota from Google">
                                                <i data-lucide="refresh-cw" class="icon-xs"></i> Refresh quota
                                            </button>
                                        </span>
                                    </div>
                                    <div id="ag-quota-banner" class="ag-quota-banner" style="display:none;" role="status" aria-live="polite"></div>
                                ` : ''}

                                <div class="sa-card-body">
                                    ${agAccounts.length === 0 ? `
                                        <div class="sa-empty">
                                            <i data-lucide="user-x" class="icon-lg"></i>
                                            <div class="sa-empty-title">No AI account connected yet</div>
                                            <p class="sa-hint">Sign in once to let VidPulse plan scripts and scenes. This is separate from your YouTube channel Gmail.</p>
                                            <button class="btn btn-primary btn-sm sa-primary ca-empty-cta" onclick="AntigravityUI.startConnect()">
                                                <i data-lucide="plus" class="icon-xs"></i> Connect AI account
                                            </button>
                                        </div>
                                    ` : `
                                        <div class="sa-row-list">
                                            ${agAccounts.map((acc, idx) => {
                                                const rawName = (acc.email && !acc.email.includes('token')) ? acc.email : 'Google Account';
                                                const name = this.escapeHtml(rawName);
                                                const fileArg = this.jsArg(acc.file);
                                                const emailArg = this.jsArg(acc.email || '');
                                                return `
                                                    <div class="sa-ag-item" data-ag-file="${this.escapeHtml(acc.file || '')}">
                                                        <div class="sa-row sa-ag-row" data-ag-file="${this.escapeHtml(acc.file || '')}">
                                                            <div class="sa-row-main">
                                                                <div class="sa-avatar">${this.escapeHtml(rawName.charAt(0).toUpperCase())}</div>
                                                                <div class="sa-row-meta">
                                                                    <div class="sa-row-name">${name}</div>
                                                                    <div class="sa-row-sub">
                                                                        <span class="sa-badge sa-badge-success">${isOnline ? 'Active' : 'Saved'}</span>
                                                                        <span>${this.escapeHtml(acc.type || 'antigravity')}</span>
                                                                    </div>
                                                                    <div class="sa-status sa-ag-test-status" id="ag-test-status-${idx}" role="status" aria-live="polite"></div>
                                                                </div>
                                                            </div>
                                                            <div class="sa-row-actions">
                                                                <button type="button" class="btn btn-secondary btn-xs sa-secondary sa-ag-test-btn" id="ag-test-btn-${idx}" onclick="AntigravityUI.testAntigravityAccount(this, ${fileArg}, ${emailArg})" aria-label="Test ${name}" title="Send a one-line prompt to this account"><i data-lucide="plug-zap" class="icon-xs"></i> Test</button>
                                                                <button class="btn btn-ghost btn-xs sa-icon-btn" onclick="AntigravityUI.removeAccount('${acc.file}')" aria-label="Disconnect ${name}" title="Disconnect Account"><i data-lucide="trash-2" class="icon-xs"></i></button>
                                                            </div>
                                                        </div>
                                                        <details class="ca-quota-detail">
                                                            <summary>Quota for ${name}</summary>
                                                            <div class="ag-quota" id="ag-quota-${idx}" data-email="${this.escapeHtml(acc.email || '')}">
                                                                <div class="ag-quota-skeleton"><i data-lucide="loader" class="icon-xs spin"></i> Checking quota…</div>
                                                            </div>
                                                        </details>
                                                    </div>
                                                `;
                                            }).join('')}
                                        </div>
                                    `}
                                </div>
                                <div class="ca-card-foot">
                                    ${agAccounts.length ? `
                                        <button class="btn btn-primary btn-sm sa-primary" onclick="AntigravityUI.startConnect()">
                                            <i data-lucide="plus" class="icon-xs"></i> Add AI account
                                        </button>
                                    ` : ''}
                                </div>
                            </section>
                        </div>

                        <div class="ca-engine-side">
                            <section class="sa-card">
                                <div class="sa-card-head">
                                    <div class="sa-card-head-main">
                                        <h4 class="sa-card-title">Model routing</h4>
                                        <p class="sa-card-desc">Which model plans scenes, writes visuals and takes over when quota runs low.</p>
                                    </div>
                                    <div class="sa-switch-row">
                                        <label class="sa-label" for="ag-toggle-enabled">Use local engine</label>
                                        <label class="sa-switch ag-switch">
                                            <input type="checkbox" id="ag-toggle-enabled" aria-label="Use Local Antigravity Engine" ${s.enabled !== false ? 'checked' : ''} onchange="AntigravityUI.updateSetting('enabled', this.checked)">
                                            <span class="ag-slider sa-slider"></span>
                                        </label>
                                    </div>
                                </div>
                                <div class="sa-model-grid">
                                    <div class="sa-field">
                                        <label class="sa-label" for="ag-model-primary">Scene planning <span class="sa-badge sa-badge-success">Primary</span></label>
                                        <select class="sa-control ag-select ag-select-field" id="ag-model-primary" onchange="AntigravityUI.updateSetting('primaryModel', this.value)">
                                            ${this.renderModelOptions(models, s.primaryModel || 'gemini-3-flash')}
                                        </select>
                                        <span class="sa-hint">Plans the full storyboard in one pass with story continuity.</span>
                                    </div>
                                    <div class="sa-field">
                                        <label class="sa-label" for="ag-model-image">Visual prompts <span class="sa-badge">Visuals</span></label>
                                        <select class="sa-control ag-select ag-select-field" id="ag-model-image" onchange="AntigravityUI.updateSetting('imagePromptModel', this.value)">
                                            ${this.renderModelOptions(models, s.imagePromptModel || 'gemini-3-flash')}
                                        </select>
                                        <span class="sa-hint">Writes camera, lighting and art direction for visuals.</span>
                                    </div>
                                    <div class="sa-field">
                                        <label class="sa-label" for="ag-model-fallback">Failover model <span class="sa-badge">Backup</span></label>
                                        <select class="sa-control ag-select ag-select-field" id="ag-model-fallback" onchange="AntigravityUI.updateSetting('fallbackModel', this.value)">
                                            ${this.renderModelOptions(models, s.fallbackModel || 'gemini-3.5-flash-lite')}
                                        </select>
                                        <span class="sa-hint">Takes over when the primary model hits a quota cooldown.</span>
                                    </div>
                                </div>
                                <div id="ag-save-status" class="sa-save-status" role="status" aria-live="polite"></div>
                            </section>

                            <details class="ca-advanced">
                                <summary class="ca-disclosure-summary">Voice providers <span class="ca-summary-meta">TikTok · Google Vids</span></summary>
                                <div class="ca-advanced-body">
                                    <div class="sa-grid sa-grid-voice">
                                        ${this.providerAccountCard('tiktok')}
                                        ${this.providerAccountCard('gvids')}
                                    </div>
                                </div>
                            </details>
                        </div>
                    </div>
                </section>

                <section class="ca-section" aria-labelledby="ca-publish-title">
                    <div class="ca-section-head">
                        <span class="ca-section-index">02</span>
                        <div>
                            <h4 class="ca-section-title" id="ca-publish-title">Creation &amp; publishing</h4>
                            <p class="ca-section-sub">Permanent profiles your videos and channels belong to.</p>
                        </div>
                    </div>
                    <div class="sa-grid ca-account-grid ca-card-grid">
                        <section class="sa-card">
                            <div class="sa-card-head">
                                <div class="sa-card-head-main">
                                    <div class="sa-avatar"><i data-lucide="image" class="icon-xs"></i></div>
                                    <div>
                                        <h4 class="sa-card-title">Google Flow <span class="sa-badge">${flowAccs.length}</span></h4>
                                        <p class="sa-card-desc">Permanent Chrome profile for AI image generation.</p>
                                    </div>
                                </div>
                            </div>
                            <div id="flow-login-banner" class="sa-login-banner" style="display:none;">
                                <i data-lucide="loader" class="icon-xs spin"></i>
                                <span><b>Browser window open:</b> sign in with Google. The profile is saved automatically.</span>
                            </div>
                            <div class="sa-card-body">
                                ${flowAccs.length === 0 ? `
                                    <div class="sa-empty">
                                        <i data-lucide="image-off" class="icon-lg"></i>
                                        <div class="sa-empty-title">No Flow profile yet</div>
                                        <p class="sa-hint">Sign in once to save a permanent Chrome profile for image generation.</p>
                                        <button class="btn btn-primary btn-sm sa-primary ca-empty-cta" onclick="AntigravityUI.addFlowAccount()">
                                            <i data-lucide="plus" class="icon-xs"></i> Connect Flow
                                        </button>
                                    </div>
                                ` : `
                                    <div class="sa-row-list">
                                        ${flowAccs.map(acc => {
                                            const rawName = (acc.email && !acc.email.includes('token')) ? acc.email : 'Google Account';
                                            const name = this.escapeHtml(rawName);
                                            return `
                                                <div class="sa-row">
                                                    <div class="sa-row-main">
                                                        <div class="sa-avatar">${this.escapeHtml(rawName.charAt(0).toUpperCase())}</div>
                                                        <div class="sa-row-meta">
                                                            <div class="sa-row-name">${name}</div>
                                                            <div class="sa-row-sub">
                                                                <span class="sa-badge ${acc.active ? 'sa-badge-success' : ''}">${acc.active ? 'Active' : 'Backup'}</span>
                                                                <span>Permanent Chrome profile</span>
                                                            </div>
                                                        </div>
                                                    </div>
                                                    <div class="sa-row-actions">
                                                        <button class="btn btn-ghost btn-xs sa-icon-btn" onclick="AntigravityUI.openAccountBrowser(${this.jsArg(acc.id)}, ${this.jsArg(acc.email || '')})" aria-label="Open browser for ${name}" title="See live browser"><i data-lucide="external-link" class="icon-xs"></i></button>
                                                        ${!acc.active ? `<button class="btn btn-ghost btn-xs sa-icon-btn" onclick="AntigravityUI.setFlowActive('${acc.id}')" aria-label="Set ${name} as primary" title="Make active"><i data-lucide="star" class="icon-xs"></i></button>` : ''}
                                                        <button class="btn btn-ghost btn-xs sa-icon-btn" onclick="AntigravityUI.removeFlowAccount('${acc.id}')" aria-label="Disconnect ${name}" title="Disconnect account"><i data-lucide="trash-2" class="icon-xs"></i></button>
                                                    </div>
                                                </div>
                                            `;
                                        }).join('')}
                                    </div>
                                `}
                            </div>
                            <div class="ca-card-foot">
                                ${flowAccs.length ? `
                                    <button class="btn btn-primary btn-sm sa-primary" onclick="AntigravityUI.addFlowAccount()">
                                        <i data-lucide="plus" class="icon-xs"></i> Add Flow profile
                                    </button>
                                ` : ''}
                            </div>
                        </section>

                        <section class="sa-card">
                            <div class="sa-card-head">
                                <div class="sa-card-head-main">
                                    <div class="sa-avatar"><i data-lucide="mail" class="icon-xs"></i></div>
                                    <div>
                                        <h4 class="sa-card-title">Gmail / YouTube <span class="sa-badge">${ytcAccounts.length}</span></h4>
                                        <p class="sa-card-desc">Each Gmail owns its channels, channel info and uploads.</p>
                                    </div>
                                </div>
                            </div>
                            <div class="sa-card-body">
                                ${ytcAccounts.length === 0 ? `
                                    <div class="sa-empty">
                                        <i data-lucide="youtube" class="icon-lg"></i>
                                        <div class="sa-empty-title">No Gmail connected</div>
                                        <p class="sa-hint">Connect the Gmail that will own your YouTube channels.</p>
                                        <button class="btn btn-secondary btn-sm sa-secondary ca-empty-cta" onclick="AntigravityUI.connectYouTubeAccount()">
                                            <i data-lucide="plus" class="icon-xs"></i> Connect Gmail
                                        </button>
                                        <button class="btn btn-ghost btn-xs ca-quiet" onclick="AntigravityUI.recoverYouTubeAccount()" title="Recover a Gmail sign-in already saved on this PC">Recover saved sign-in</button>
                                    </div>
                                ` : `
                                    <div class="sa-row-list">
                                        ${ytcAccounts.map(acc => {
                                            const emailText = acc.email ? String(acc.email) : '';
                                            const rawName = (acc.name && emailText && acc.name !== emailText)
                                                ? acc.name : (emailText || acc.name || 'YouTube account');
                                            const name = this.escapeHtml(rawName);
                                            const email = this.escapeHtml(emailText);
                                            const id = this.escapeHtml(acc.id);
                                            return `
                                                <div class="sa-row sa-youtube-row" data-account-id="${id}" data-account-email="${email}">
                                                    <div class="sa-row-main">
                                                        <div class="sa-avatar">${this.escapeHtml((rawName.charAt(0) || 'G').toUpperCase())}</div>
                                                        <div class="sa-row-meta">
                                                            <div class="sa-row-name">${name}</div>
                                                            ${emailText ? `<div class="sa-row-sub sa-row-email">${email}</div>` : ''}
                                                            <div class="sa-row-sub">
                                                                <span class="sa-badge ${acc.connected ? 'sa-badge-success' : 'sa-badge-danger'}">${!acc.connected ? 'Needs reconnect' : (acc.authMode === 'network' ? 'Connected' : 'OAuth connected')}</span>
                                                                <span>${acc.channelCount || 0} channel(s)</span>
                                                                <span>${acc.authMode === 'network' ? (acc.sessionConnected ? 'Session ready' : 'Reconnect Gmail') : (acc.sessionConnected ? 'Creator ready' : 'Sign-in needed')}</span>
                                                            </div>
                                                        </div>
                                                    </div>
                                                    <div class="sa-row-actions">
                                                        <button class="btn btn-secondary btn-sm sa-secondary sa-open-youtube" onclick="AntigravityUI.openYouTube(${this.jsArg(acc.id)}, ${this.jsArg(emailText)})" data-account-id="${id}" aria-label="Open YouTube for ${email || name}" title="Open YouTube signed in as ${email || name}"><i data-lucide="youtube" class="icon-xs"></i> Open YouTube</button>
                                                        <button class="btn btn-ghost btn-xs sa-icon-btn" onclick="showView('ytchannels')" aria-label="Open YouTube channels for ${name}" title="Open YouTube Channels"><i data-lucide="youtube" class="icon-xs"></i></button>
                                                        <button class="btn btn-ghost btn-xs sa-icon-btn" onclick="AntigravityUI.renameYouTubeAccount(${this.jsArg(acc.id)})" aria-label="Name ${name}" title="Name this Gmail"><i data-lucide="pencil" class="icon-xs"></i></button>
                                                        <button class="btn btn-ghost btn-xs sa-icon-btn" onclick="AntigravityUI.disconnectYouTubeAccount(${this.jsArg(acc.id)})" aria-label="Disconnect ${name}" title="Disconnect Gmail"><i data-lucide="trash-2" class="icon-xs"></i></button>
                                                    </div>
                                                </div>
                                            `;
                                        }).join('')}
                                    </div>
                                `}
                            </div>
                            <div class="ca-card-foot">
                                ${ytcAccounts.length ? `
                                    <button class="btn btn-secondary btn-sm sa-secondary" onclick="AntigravityUI.connectYouTubeAccount()">
                                        <i data-lucide="plus" class="icon-xs"></i> Add Gmail
                                    </button>
                                ` : ''}
                            </div>
                        </section>
                    </div>
                </section>

                <section class="ca-section" aria-labelledby="ca-keys-title">
                    <div class="ca-section-head">
                        <span class="ca-section-index">03</span>
                        <div>
                            <h4 class="ca-section-title" id="ca-keys-title">API keys</h4>
                            <p class="ca-section-sub">Optional keys. Both stay encrypted on this PC and are only sent to their provider when used.</p>
                        </div>
                    </div>
                    <div class="sa-grid ca-account-grid ca-card-grid-2">
                        <section class="sa-card" id="groq-key-card">
                            <div class="sa-card-head">
                                <div class="sa-card-head-main">
                                    <div class="sa-avatar"><i data-lucide="zap" class="icon-xs"></i></div>
                                    <div>
                                        <h4 class="sa-card-title">Groq key</h4>
                                        <p class="sa-card-desc">Fast word-level captions.</p>
                                    </div>
                                </div>
                            </div>
                            <div class="sa-card-body">
                                <div class="sa-field">
                                    <label class="sa-label" for="groq-api-key-input">API key</label>
                                    <input id="groq-api-key-input" class="sa-control" type="password" placeholder="Paste your Groq API key" autocomplete="off" spellcheck="false" />
                                    <span class="sa-hint">Used only for captions; never written into a video or job.</span>
                                </div>
                                <div id="groq-key-status" class="sa-status" role="status" aria-live="polite"></div>
                            </div>
                            <div class="ca-card-foot">
                                <button type="button" class="btn btn-primary btn-sm sa-primary" id="groq-key-save" onclick="AntigravityUI.saveGroqKey()">
                                    <i data-lucide="save" class="icon-xs"></i> Save key
                                </button>
                                <button type="button" class="btn btn-secondary btn-sm sa-secondary" id="groq-key-test" onclick="AntigravityUI.testGroqKey()">
                                    <i data-lucide="plug-zap" class="icon-xs"></i> Test key
                                </button>
                                <button type="button" class="btn btn-ghost btn-xs ca-quiet" id="groq-key-clear" onclick="AntigravityUI.clearGroqKey()">Clear key</button>
                            </div>
                        </section>

                        <section class="sa-card" id="youtube-data-key-card">
                            <div class="sa-card-head">
                                <div class="sa-card-head-main">
                                    <div class="sa-avatar"><i data-lucide="youtube" class="icon-xs"></i></div>
                                    <div>
                                        <h4 class="sa-card-title">YouTube Data API key</h4>
                                        <p class="sa-card-desc">Channel lookup and research.</p>
                                    </div>
                                </div>
                            </div>
                            <div class="sa-card-body">
                                <div class="sa-field">
                                    <label class="sa-label" for="yt-data-api-key-input">API key</label>
                                    <input id="yt-data-api-key-input" class="sa-control" type="password" placeholder="Paste your YouTube Data API key" autocomplete="off" spellcheck="false" />
                                    <span class="sa-hint">Used only for channel lookup. “Test saved key” checks the key stored on this PC.</span>
                                </div>
                                <div id="yt-data-key-status" class="sa-status" role="status" aria-live="polite"></div>
                            </div>
                            <div class="ca-card-foot">
                                <button type="button" class="btn btn-secondary btn-sm sa-secondary ca-quiet" id="yt-data-key-save" onclick="AntigravityUI.saveYouTubeDataKey()">
                                    <i data-lucide="save" class="icon-xs"></i> Save key
                                </button>
                                <button type="button" class="btn btn-secondary btn-sm sa-secondary" id="yt-data-key-test" onclick="AntigravityUI.testYouTubeDataKey()">
                                    <i data-lucide="plug-zap" class="icon-xs"></i> Test saved key
                                </button>
                                <button type="button" class="btn btn-ghost btn-xs ca-quiet" id="yt-data-key-clear" onclick="AntigravityUI.clearYouTubeDataKey()">Clear key</button>
                            </div>
                        </section>
                    </div>
                </section>
            </div>
        `;

        this.loadGroqKeyStatus();
        this.loadYouTubeDataKeyStatus();
        if (typeof lucide !== 'undefined') lucide.createIcons();
        this.loadQuota(false);
    },

    /** Read-only masked status. The raw key is never requested or rendered. */
    async loadGroqKeyStatus() {
        const box = document.getElementById('groq-key-status');
        if (!box) return;
        const api = window.electronAPI;
        if (!api || typeof api.groqKeyStatus !== 'function') {
            box.textContent = 'Groq key storage is only available in the desktop app.';
            box.classList.remove('is-ok');
            box.classList.add('is-error');
            return;
        }
        try {
            const res = await api.groqKeyStatus().catch((e) => ({ ok: false, error: (e && e.message) || String(e) }));
            if (!res || res.ok === false) {
                const reason = res && res.error ? ' ' + res.error : '';
                box.textContent = 'Could not read Groq key status.' + reason;
                box.classList.remove('is-ok');
                box.classList.add('is-error');
                return;
            }
            box.classList.remove('is-error');
            if (res.configured && res.masked) {
                box.textContent = 'Saved key: ' + res.masked;
                box.classList.add('is-ok');
            } else {
                box.classList.remove('is-ok');
                box.textContent = 'No Groq key saved.';
            }
        } catch (e) {
            box.textContent = 'Could not read Groq key status. ' + ((e && e.message) || e);
            box.classList.remove('is-ok');
            box.classList.add('is-error');
        }
    },

    async saveGroqKey() {
        const input = document.getElementById('groq-api-key-input');
        const box = document.getElementById('groq-key-status');
        if (!input || !box) return;
        const apiKey = (input.value || '').trim();
        if (!apiKey) {
            box.textContent = 'Enter a Groq API key first.';
            box.classList.remove('is-ok');
            box.classList.add('is-error');
            input.focus();
            return;
        }
        const api = window.electronAPI;
        if (!api || typeof api.groqKeySave !== 'function') {
            box.textContent = 'Groq key storage is only available in the desktop app.';
            box.classList.remove('is-ok');
            box.classList.add('is-error');
            return;
        }
        box.textContent = 'Saving key…';
        box.classList.remove('is-ok', 'is-error');
        try {
            const res = await api.groqKeySave({ apiKey }).catch((e) => ({ ok: false, error: (e && e.message) || String(e) }));
            if (!res || res.ok === false) {
                const reason = res && res.error ? ' ' + res.error : '';
                box.textContent = 'Could not save Groq key.' + reason;
                box.classList.remove('is-ok');
                box.classList.add('is-error');
                return;
            }
            input.value = '';
            box.classList.remove('is-error');
            box.classList.add('is-ok');
            box.textContent = (res.configured && res.masked) ? ('Saved key: ' + res.masked) : 'Groq key saved.';
        } catch (e) {
            box.textContent = 'Could not save Groq key. ' + ((e && e.message) || e);
            box.classList.remove('is-ok');
            box.classList.add('is-error');
        }
    },

    async clearGroqKey() {
        const input = document.getElementById('groq-api-key-input');
        const box = document.getElementById('groq-key-status');
        if (!box) return;
        const api = window.electronAPI;
        if (!api || typeof api.groqKeySave !== 'function') {
            box.textContent = 'Groq key storage is only available in the desktop app.';
            box.classList.remove('is-ok');
            box.classList.add('is-error');
            return;
        }
        box.textContent = 'Clearing key…';
        box.classList.remove('is-ok', 'is-error');
        try {
            const res = await api.groqKeySave({ clear: true }).catch((e) => ({ ok: false, error: (e && e.message) || String(e) }));
            if (!res || res.ok === false || res.configured === true) {
                const reason = (res && res.error) ? ' ' + res.error : (res && res.configured ? ' The key is still configured on this PC.' : '');
                box.textContent = 'Could not clear Groq key.' + reason;
                box.classList.remove('is-ok');
                box.classList.add('is-error');
                return;
            }
            if (input) input.value = '';
            box.classList.remove('is-error');
            box.classList.add('is-ok');
            box.textContent = 'Groq key removed.';
        } catch (e) {
            box.textContent = 'Could not clear Groq key. ' + ((e && e.message) || e);
            box.classList.remove('is-ok');
            box.classList.add('is-error');
        }
    },

    async testGroqKey() {
        const box = document.getElementById('groq-key-status');
        if (!box) return;
        const api = window.electronAPI;
        if (!api || typeof api.groqKeyTest !== 'function') {
            box.textContent = 'Groq key testing is only available in the desktop app.';
            box.classList.remove('is-ok');
            box.classList.add('is-error');
            return;
        }
        box.textContent = 'Testing Groq key…';
        box.classList.remove('is-ok', 'is-error');
        try {
            const res = await api.groqKeyTest().catch((e) => ({ ok: false, status: 'error', error: (e && e.message) || String(e) }));
            if (res && res.ok) {
                box.textContent = 'Groq key works for captions.';
                box.classList.remove('is-error');
                box.classList.add('is-ok');
                return;
            }
            const messages = {
                missing: 'No Groq key is saved yet.',
                auth: 'Groq rejected this key. Save a valid key and test again.',
                rate_limit: 'Groq rate limit reached; try again later.',
                timeout: 'Groq did not respond in time.',
                network: 'Could not reach Groq. Check your network connection.'
            };
            const status = res && res.status;
            box.textContent = (messages[status] || ((res && res.error) ? res.error : 'Groq key test failed.'));
            box.classList.remove('is-ok');
            box.classList.add('is-error');
        } catch (e) {
            box.textContent = 'Groq key test failed. ' + ((e && e.message) || e);
            box.classList.remove('is-ok');
            box.classList.add('is-error');
        }
    },

    /** Read-only masked status. The raw key is never requested or rendered. */
    async loadYouTubeDataKeyStatus() {
        const box = document.getElementById('yt-data-key-status');
        if (!box) return;
        const api = window.electronAPI;
        if (!api || typeof api.ytDataKeyStatus !== 'function') {
            box.textContent = 'YouTube Data API key storage is only available in the desktop app.';
            box.classList.remove('is-ok');
            box.classList.add('is-error');
            return;
        }
        try {
            const res = await api.ytDataKeyStatus().catch((e) => ({ ok: false, error: (e && e.message) || String(e) }));
            if (!res || res.ok === false) {
                const reason = res && res.error ? ' ' + res.error : '';
                box.textContent = 'Could not read YouTube Data API key status.' + reason;
                box.classList.remove('is-ok');
                box.classList.add('is-error');
                return;
            }
            box.classList.remove('is-error');
            if (res.configured && res.masked) {
                box.textContent = 'Saved key: ' + res.masked;
                box.classList.add('is-ok');
            } else {
                box.classList.remove('is-ok');
                box.textContent = 'No YouTube Data API key saved.';
            }
        } catch (e) {
            box.textContent = 'Could not read YouTube Data API key status. ' + ((e && e.message) || e);
            box.classList.remove('is-ok');
            box.classList.add('is-error');
        }
    },

    async saveYouTubeDataKey() {
        const input = document.getElementById('yt-data-api-key-input');
        const box = document.getElementById('yt-data-key-status');
        if (!input || !box) return;
        const apiKey = (input.value || '').trim();
        if (!apiKey) {
            box.textContent = 'Enter a YouTube Data API key first.';
            box.classList.remove('is-ok');
            box.classList.add('is-error');
            input.focus();
            return;
        }
        const api = window.electronAPI;
        if (!api || typeof api.ytDataKeySave !== 'function') {
            box.textContent = 'YouTube Data API key storage is only available in the desktop app.';
            box.classList.remove('is-ok');
            box.classList.add('is-error');
            return;
        }
        box.textContent = 'Saving key…';
        box.classList.remove('is-ok', 'is-error');
        try {
            const res = await api.ytDataKeySave({ apiKey }).catch((e) => ({ ok: false, error: (e && e.message) || String(e) }));
            if (!res || res.ok === false) {
                const reason = res && res.error ? ' ' + res.error : '';
                box.textContent = 'Could not save YouTube Data API key.' + reason;
                box.classList.remove('is-ok');
                box.classList.add('is-error');
                return;
            }
            input.value = '';
            box.classList.remove('is-error');
            box.classList.add('is-ok');
            box.textContent = (res.configured && res.masked) ? ('Saved key: ' + res.masked) : 'YouTube Data API key saved.';
        } catch (e) {
            box.textContent = 'Could not save YouTube Data API key. ' + ((e && e.message) || e);
            box.classList.remove('is-ok');
            box.classList.add('is-error');
        }
    },

    async clearYouTubeDataKey() {
        const input = document.getElementById('yt-data-api-key-input');
        const box = document.getElementById('yt-data-key-status');
        if (!box) return;
        const api = window.electronAPI;
        if (!api || typeof api.ytDataKeySave !== 'function') {
            box.textContent = 'YouTube Data API key storage is only available in the desktop app.';
            box.classList.remove('is-ok');
            box.classList.add('is-error');
            return;
        }
        box.textContent = 'Clearing key…';
        box.classList.remove('is-ok', 'is-error');
        try {
            const res = await api.ytDataKeySave({ clear: true }).catch((e) => ({ ok: false, error: (e && e.message) || String(e) }));
            if (!res || res.ok === false || res.configured === true) {
                const reason = (res && res.error) ? ' ' + res.error : (res && res.configured ? ' The key is still configured on this PC.' : '');
                box.textContent = 'Could not clear YouTube Data API key.' + reason;
                box.classList.remove('is-ok');
                box.classList.add('is-error');
                return;
            }
            if (input) input.value = '';
            box.classList.remove('is-error');
            box.classList.add('is-ok');
            box.textContent = 'YouTube Data API key removed.';
        } catch (e) {
            box.textContent = 'Could not clear YouTube Data API key. ' + ((e && e.message) || e);
            box.classList.remove('is-ok');
            box.classList.add('is-error');
        }
    },

    async testYouTubeDataKey() {
        const box = document.getElementById('yt-data-key-status');
        if (!box) return;
        const api = window.electronAPI;
        if (!api || typeof api.ytDataKeyTest !== 'function') {
            box.textContent = 'YouTube Data API key testing is only available in the desktop app.';
            box.classList.remove('is-ok');
            box.classList.add('is-error');
            return;
        }
        box.textContent = 'Testing YouTube Data API key…';
        box.classList.remove('is-ok', 'is-error');
        try {
            const res = await api.ytDataKeyTest().catch((e) => ({ ok: false, status: 'error', error: (e && e.message) || String(e) }));
            if (res && res.ok) {
                box.textContent = 'YouTube Data API key works for channel lookup.';
                box.classList.remove('is-error');
                box.classList.add('is-ok');
                return;
            }
            const messages = {
                missing: 'No YouTube Data API key is saved yet.',
                auth: 'Google rejected this key. Save a valid key and test again.',
                quota: 'YouTube Data API quota exceeded; try again later.',
                network: 'Could not reach Google. Check your network connection.',
                error: 'YouTube Data API key test failed.'
            };
            const status = res && res.status;
            box.textContent = (messages[status] || ((res && res.error) ? res.error : 'YouTube Data API key test failed.'));
            box.classList.remove('is-ok');
            box.classList.add('is-error');
        } catch (e) {
            box.textContent = 'YouTube Data API key test failed. ' + ((e && e.message) || e);
            box.classList.remove('is-ok');
            box.classList.add('is-error');
        }
    },

    // Kept for legacy callers only. The Connect Accounts UI no longer renders
    // a global Open Gmail button; each Gmail card uses openYouTube().
    async openGmail(id, email) {
        const api = window.electronAPI;
        if (!api || typeof api.ytcNetworkOpenGmail !== 'function') {
            const url = 'https://gmail.com/';
            if (api && typeof api.openExternal === 'function') api.openExternal(url);
            else window.open(url, '_blank', 'noopener,noreferrer');
            if (window.Toast) Toast.info('Gmail opened in your browser. Sign in there, then return and refresh Connect Accounts.');
            return;
        }
        if (this._ytcNetworkPending) {
            if (window.Toast) Toast.info('A Google sign-in window is already open.');
            return;
        }
        this._ytcNetworkPending = true;
        try {
            if (window.Toast) Toast.info('Opening Gmail for this YouTube session. Sign in if asked, then close the Gmail window.');
            const target = (id || email) ? { destinationId: id || '', email: email || '' } : {};
            const res = await api.ytcNetworkOpenGmail(target).catch((e) => ({ ok: false, error: (e && e.message) || String(e) }));
            if (res && res.ok) {
                if (window.Toast) Toast.success(`Gmail session refreshed for ${res.email || 'your account'}`);
            } else if (window.Toast) {
                Toast.error((res && res.error) || 'Could not refresh the Gmail session.');
            }
            await this.refresh();
        } finally {
            this._ytcNetworkPending = false;
        }
    },

    // ROUND 47: one labeled Open YouTube action per saved Gmail card. The
    // target id/email is sent with the IPC call so the engine restores that
    // Gmail's own saved first-party session into its own browser partition.
    async openYouTube(id, email) {
        const api = window.electronAPI;
        if (!api || typeof api.ytcNetworkOpenYouTube !== 'function') {
            if (window.Toast) Toast.error('This build does not support account-specific YouTube browser sessions.');
            return;
        }
        if (this._ytcNetworkPending) {
            if (window.Toast) Toast.info('A YouTube browser is already opening.');
            return;
        }
        this._ytcNetworkPending = true;
        try {
            const res = await api.ytcNetworkOpenYouTube({ destinationId: id, email: email || '' })
                .catch((e) => ({ ok: false, error: (e && e.message) || String(e) }));
            if (res && res.ok) {
                if (window.Toast) Toast.success(`Opened YouTube for ${res.email || email || 'this Gmail'}`);
            } else if (window.Toast) {
                Toast.error((res && res.error) || 'Could not open YouTube for this Gmail.');
            }
        } finally {
            this._ytcNetworkPending = false;
        }
    },

    async connectYouTubeAccount() {
        if (this._ytcNetworkPending) {
            if (window.Toast) Toast.info('A YouTube sign-in window is already open.');
            return;
        }
        const api = window.electronAPI;
        if (!api || typeof api.ytcNetworkConnect !== 'function') {
            const message = 'Gmail connection is not available in this build.';
            if (window.Toast) Toast.error(message);
            else alert(message);
            return;
        }
        this._ytcNetworkPending = true;
        try {
            if (window.Toast) Toast.info('Opening secure YouTube sign-in. Complete sign-in, then close the window.');
            const res = await api.ytcNetworkConnect().catch((e) => ({ ok: false, error: (e && e.message) || String(e) }));
            if (!res || res.ok === false) {
                const message = (res && res.error) || 'Could not connect Gmail. Please try again.';
                if (window.Toast) Toast.error(message);
                else alert(message);
                return;
            }
            const email = res.email || 'Gmail';
            if (window.Toast) Toast.success(`${email} connected`);
            await this.refresh();
        } catch (e) {
            const message = (e && e.message) || String(e);
            if (window.Toast) Toast.error(message);
            else alert(message);
        } finally {
            this._ytcNetworkPending = false;
        }
    },

    async recoverYouTubeAccount() {
        const api = window.electronAPI;
        if (!api || typeof api.ytcNetworkRecover !== 'function') {
            if (window.Toast) Toast.error('This build does not support recovering a Gmail sign-in.');
            return;
        }
        const res = await api.ytcNetworkRecover().catch((e) => ({ ok: false, error: (e && e.message) || String(e) }));
        if (res && res.ok) {
            if (window.Toast) Toast.success(`Recovered ${res.email || 'Gmail'}`);
        } else {
            if (window.Toast) Toast.error((res && res.error) || 'Could not recover a Gmail sign-in.');
        }
        await this.refresh();
    },

    async renameYouTubeAccount(id) {
        const account = Array.isArray(this.ytcAccounts)
            ? this.ytcAccounts.find((acc) => acc && acc.id === id) : null;
        if (!account) {
            if (window.Toast) Toast.error('This Gmail is no longer available.');
            return;
        }
        const input = window.prompt('Name for this Gmail:', account.name || account.email || '');
        if (input === null) return;
        const name = input.trim();
        if (!name) return;
        const api = window.electronAPI;
        if (!api || typeof api.ytcRenameAccount !== 'function') {
            if (window.Toast) Toast.error('This build does not support naming Gmails.');
            return;
        }
        const res = await api.ytcRenameAccount({ destinationId: id, name }).catch((e) => ({ ok: false, error: (e && e.message) || String(e) }));
        if (res && res.ok) {
            if (window.Toast) Toast.success(`Saved name: ${res.name}`);
            await this.refresh();
        } else {
            if (window.Toast) Toast.error((res && res.error) || 'Could not save the name.');
        }
    },

    async disconnectYouTubeAccount(id) {
        if (!window.confirm('Disconnect this Gmail from YouTube? Its saved channel list stays on this PC.')) return;
        const api = window.electronAPI;
        if (!api) return;
        const account = Array.isArray(this.ytcAccounts) ? this.ytcAccounts.find((acc) => acc && acc.id === id) : null;
        const isNetwork = !!(account && account.authMode === 'network');
        if (isNetwork && typeof api.ytcNetworkDisconnect === 'function') {
            const result = await api.ytcNetworkDisconnect({ destinationId: id, email: account.email }).catch(() => ({ ok: false }));
            if (result && result.ok === false && window.Toast) Toast.error(result.error || 'Could not disconnect Gmail.');
        } else if (typeof api.youtubeDisconnect === 'function') {
            await api.youtubeDisconnect({ destinationId: id }).catch(() => ({ ok: false }));
        }
        await this.refresh();
    },

    escapeHtml(s) {
        return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    },

    jsArg(value) {
        return this.escapeHtml(JSON.stringify(String(value == null ? '' : value)));
    },

    renderModelOptions(models, selected) {
        // ROUND 50: only models that answered OK in the live audit may be selected.
        // The proxy's raw /v1/models list still contains IDs that return 404.
        const catalog = window.ANTIGRAVITY_MODEL_CATALOG || { working: [], unavailable: [] };
        const workingList = Array.isArray(catalog.working) ? catalog.working : [];
        const workingSet = new Set(workingList);
        const liveWorking = (Array.isArray(models) ? models : []).filter(m => workingSet.has(m));
        const all = Array.from(new Set([...workingList, ...liveWorking]));
        const labels = {
            'gemini-3-flash': 'gemini-3-flash (Recommended - 100% Free Plan)',
            'gemini-3.5-flash-lite': 'gemini-3.5-flash-lite (Ultra-Fast Free)',
            'gemini-3.1-flash-lite': 'gemini-3.1-flash-lite (Lightweight Free)',
            'claude-sonnet-4-6': 'claude-sonnet-4-6 (High Intelligence)',
            'gemini-3.8-flash-high': 'gemini-3.8-flash-high (Verified working)',
            'gemini-3.8-flash-tiered': 'gemini-3.8-flash-tiered (Verified working)',
            'gemini-4-hydrogen-xhigh': 'gemini-4-hydrogen-xhigh (Verified working)',
            'gemini-3.1-flash-image': 'gemini-3.1-flash-image (Verified working)'
        };
        return all.map(m => `
            <option value="${m}" ${m === selected ? 'selected' : ''}>${labels[m] || m}</option>
        `).join('');
    },

    async updateSetting(key, val) {
        const status = document.getElementById('ag-save-status');
        if (status) status.textContent = 'Saving…';
        try {
            await window.electronAPI.antigravitySaveSettings({ [key]: val });
            if (status) status.textContent = 'Saved';
            if (window.Toast) Toast.success('Setting saved');
        } catch (e) {
            if (status) status.textContent = 'Could not save — try again';
            if (window.Toast) Toast.error('Failed to save setting: ' + e.message);
        }
    },

    // Flow Account Actions
    async addFlowAccount() {
        const banner = document.getElementById('flow-login-banner');
        if (banner) banner.style.display = 'block';
        if (window.Toast) Toast.info('Opening browser window. Sign into Google to connect your account.');

        try {
            const res = await window.electronAPI.flowLoginWindow();
            if (banner) banner.style.display = 'none';
            if (res && res.ok) {
                if (window.Toast) Toast.success(res.message || 'Google account connected successfully!');
                await this.refresh();
            } else if (res && res.message) {
                if (window.Toast) Toast.info(res.message);
            }
        } catch (e) {
            if (banner) banner.style.display = 'none';
            if (window.Toast) Toast.error('Login error: ' + e.message);
        }
    },

    async setFlowActive(id) {
        try {
            await window.electronAPI.flowAccountsSetActive(id);
            if (window.Toast) Toast.success('Primary Google account updated');
            await this.refresh();
        } catch (e) {
            if (window.Toast) Toast.error('Failed to switch: ' + e.message);
        }
    },

    async openAccountBrowser(id, email) {
        try {
            if (window.Toast) Toast.info('Opening live browser...');
            const api = window.electronAPI || {};
            const normalize = (value) => String(value || '').trim().toLowerCase();
            const saved = Array.isArray(this.ytcAccounts)
                ? this.ytcAccounts.find((acc) => acc && (acc.id === id || (email && normalize(acc.email) === normalize(email))))
                : null;
            // Channel/account live browser must use the network Gmail session,
            // never the unrelated Flow/Gemini Chrome profile.
            if (saved && typeof api.ytcNetworkOpenChannel === 'function') {
                // listAccounts() intentionally omits the channel array; load it
                // for this exact Gmail so a saved channel with source 'session'
                // can still open its own Studio session.
                let channels = Array.isArray(saved.channels) ? saved.channels : [];
                if (!channels.length && typeof api.ytcChannels === 'function') {
                    const details = await api.ytcChannels({ destinationId: saved.id }).catch(() => ({ channels: [] }));
                    channels = Array.isArray(details && details.channels) ? details.channels : [];
                }
                const channel = channels.find((c) => c && c.id && c.source === 'network') || channels.find((c) => c && c.id);
                if (channel) {
                    const res = await api.ytcNetworkOpenChannel({
                        destinationId: saved.id, email: saved.email, channelId: channel.id
                    });
                    if (res && res.ok) {
                        if (window.Toast) Toast.success(`Opened ${res.channelName || 'channel'} live session`);
                        return;
                    }
                    if (res && res.error && window.Toast) Toast.error(res.error);
                    return;
                }
                if (typeof api.ytcNetworkOpenYouTube === 'function') {
                    const res = await api.ytcNetworkOpenYouTube({ destinationId: saved.id, email: saved.email });
                    if (res && res.ok) {
                        if (window.Toast) Toast.success(`Opened YouTube for ${res.email || saved.email}`);
                    } else if (res && res.error && window.Toast) Toast.error(res.error);
                    return;
                }
            }
            if (!saved && typeof api.flowOpenBrowser === 'function') {
                const res = await api.flowOpenBrowser(id);
                if (res && res.ok) return;
            }
            if (window.Toast) Toast.error('No signed-in YouTube session is available for this account.');
        } catch (e) {
            if (window.Toast) Toast.error('Failed to open browser: ' + e.message);
        }
    },

    async removeFlowAccount(id) {
        if (!confirm('Disconnect this Google account profile?')) return;
        try {
            await window.electronAPI.flowAccountsRemove(id);
            if (window.Toast) Toast.success('Account disconnected');
            await this.refresh();
        } catch (e) {
            if (window.Toast) Toast.error('Failed to remove: ' + e.message);
        }
    },

    openCookieModal() {
        if (window.AiImages && typeof window.AiImages.openModal === 'function') {
            window.AiImages.openModal();
        } else {
            const cookies = prompt('Paste Google cookies export as fallback:');
            if (cookies) {
                window.electronAPI.flowImportCookies(cookies, 'Imported Google Account')
                    .then(res => {
                        if (res.ok) {
                            if (window.Toast) Toast.success('Cookies imported successfully!');
                            AntigravityUI.refresh();
                        } else {
                            if (window.Toast) Toast.error(res.message);
                        }
                    })
                    .catch(e => {
                        if (window.Toast) Toast.error(e.message);
                    });
            }
        }
    },

    // Antigravity Actions
    setLoginNotice(html) {
        const notice = document.getElementById('ag-login-notice');
        if (!notice) return;
        if (html === null) { notice.style.display = 'none'; return; }
        notice.style.display = 'block';
        const span = notice.querySelector('span');
        if (span && html) span.innerHTML = html;
        if (typeof lucide !== 'undefined') { try { lucide.createIcons(); } catch (_) {} }
    },

    stopLoginTimers() {
        if (this.pollTimer) { clearInterval(this.pollTimer); this.pollTimer = null; }
        if (this.urlTimer) { clearInterval(this.urlTimer); this.urlTimer = null; }
    },

    async startConnect() {
        try {
            this.stopLoginTimers();
            this.setLoginNotice('<i data-lucide="loader" class="icon-xs spin"></i> <b>Starting Google Sign-in…</b> The first time can take up to 30 seconds.');
            const res = await window.electronAPI.antigravityLoginStart('antigravity');
            if (res && res.url) {
                this.openLoginUrl(res.url);
            } else if (res && res.started && window.electronAPI.antigravityLoginStatus) {
                // Still starting (Windows may scan the engine on its first run): keep waiting for the link
                this.setLoginNotice('<i data-lucide="loader" class="icon-xs spin"></i> <b>Still starting… please wait.</b> Google Sign-in will open automatically.');
                if (window.Toast) Toast.info(res.message || 'Still starting… please wait');
                let tries = 0;
                this.urlTimer = setInterval(async () => {
                    try {
                        tries++;
                        const st = await window.electronAPI.antigravityLoginStatus();
                        if (st && st.url) {
                            clearInterval(this.urlTimer); this.urlTimer = null;
                            this.openLoginUrl(st.url);
                        } else if ((st && st.exited) || tries > 60) {
                            clearInterval(this.urlTimer); this.urlTimer = null;
                            this.setLoginNotice(null);
                            if (st && st.error) console.warn('[Antigravity] Sign-in helper stopped:', st.error);
                            if (window.Toast) Toast.error('Sign-in could not start. Click "Connect Account" to try again (if it keeps failing, allow cli-proxy-api.exe in your antivirus).');
                        }
                    } catch (err) {
                        clearInterval(this.urlTimer); this.urlTimer = null;
                        this.setLoginNotice(null);
                        if (window.Toast) Toast.error('Sign-in could not start: ' + err.message);
                    }
                }, 1500);
            } else {
                this.setLoginNotice(null);
                const msg = (res && (res.message || res.error)) || 'Sign-in could not start. Please try again.';
                if (res && res.error && res.message) console.warn('[Antigravity] Sign-in error:', res.error);
                if (window.Toast) (res && res.ok === false ? Toast.error(msg) : Toast.info(msg));
            }
        } catch (e) {
            this.setLoginNotice(null);
            if (window.Toast) Toast.error('Could not start login: ' + e.message);
        }
    },

    openLoginUrl(url) {
        this.setLoginNotice('<i data-lucide="loader" class="icon-xs spin"></i> <b>Google Sign-in opened in Chrome:</b> Select account & click Allow.');

        if (window.electronAPI.openExternal) {
            window.electronAPI.openExternal(url);
        } else {
            window.open(url, '_blank');
        }

        if (window.Toast) Toast.info('Google Sign-in opened in Chrome. Select account & click Allow.');

        if (this.pollTimer) clearInterval(this.pollTimer);
        let count = 0;
        let busy = false;
        let restartTried = false; // ROUND 5: restart the running proxy only once per poll session
        const prevFiles = new Set((this.data?.accounts || []).map(a => a.file));
        const prevCount = this.data ? (this.data.accountsCount || 0) : 0;
        const finish = () => {
            if (this.pollTimer) clearInterval(this.pollTimer);
            this.pollTimer = null;
            this.setLoginNotice(null);
        };
        this.pollTimer = setInterval(async () => {
            if (busy) return;
            busy = true;
            try {
                count++;
                // Light check (reads the account files only); falls back to the full status
                const st = window.electronAPI.antigravityAccounts
                    ? await window.electronAPI.antigravityAccounts()
                    : await window.electronAPI.antigravityStatus();
                const accounts = (st && st.accounts) || [];
                const hasNew = accounts.some(a => !prevFiles.has(a.file));
                if (hasNew || accounts.length > prevCount) {
                    finish();
                    // ROUND 5: the daemon started before sign-in won't see the new auth file until restarted
                    if (!restartTried && window.electronAPI.antigravityRestartProxy) {
                        restartTried = true;
                        try {
                            const r = await window.electronAPI.antigravityRestartProxy();
                            if (r && r.ok === false) console.warn('[Antigravity] Proxy restart after sign-in:', r.error);
                        } catch (e) { console.warn('[Antigravity] Proxy restart failed:', e && e.message); }
                    }
                    if (window.Toast) Toast.success('Antigravity account connected successfully!');
                    await this.refresh();
                    return;
                }
                if (count > 90) {
                    finish();
                    if (window.Toast) Toast.error('Sign-in not completed — click "Connect Account" to sign in again.');
                }
            } catch (err) {
                console.warn('[Antigravity] Sign-in check failed:', err && err.message);
                if (count > 90) {
                    finish();
                    if (window.Toast) Toast.error('Sign-in not completed — click "Connect Account" to sign in again.');
                }
            } finally {
                busy = false;
            }
        }, 2000);
    },

    cancelConnect() {
        this.stopLoginTimers();
        try {
            window.electronAPI.antigravityLoginCancel();
            const notice = document.getElementById('ag-login-notice');
            if (notice) notice.style.display = 'none';
            if (window.Toast) Toast.info('Sign-in cancelled.');
        } catch (_) {}
    },

    async removeAccount(file) {
        if (!confirm('Remove this Antigravity account?')) return;
        try {
            await window.electronAPI.antigravityRemoveAccount(file);
            if (window.Toast) Toast.success('Account removed');
            await this.refresh();
        } catch (e) {
            if (window.Toast) Toast.error('Failed to remove: ' + e.message);
        }
    },

    /** ROUND 50: send a tiny live prompt to one exact Antigravity credential. */
    async testAntigravityAccount(button, file, email) {
        const row = button && button.closest ? button.closest('.sa-ag-row') : null;
        const status = row ? row.querySelector('.sa-ag-test-status') : null;
        const setStatus = (text, kind) => {
            if (!status) return;
            status.textContent = text || '';
            status.classList.remove('is-ok', 'is-error');
            if (kind) status.classList.add(kind);
        };
        const api = window.electronAPI || {};
        if (typeof api.antigravityTestAccount !== 'function') {
            setStatus('Test is not available in this build.', 'is-error');
            if (window.Toast) Toast.error('Antigravity Test is not available in this build.');
            return;
        }
        const originalHtml = button ? button.innerHTML : '';
        if (button) {
            button.disabled = true;
            button.textContent = 'Testing…';
        }
        setStatus('Sending a one-line prompt to this account…', '');
        try {
            const res = await api.antigravityTestAccount({ file: file, email: email });
            if (res && res.connected) {
                const model = res.model || 'available model';
                const reply = res.reply ? ' Reply: ' + res.reply + '.' : '';
                setStatus('Connected — ' + model + ' answered in ' + Number(res.latencyMs || 0) + ' ms.' + reply, 'is-ok');
                if (window.Toast) Toast.success('Antigravity account connected.');
            } else {
                const detail = (res && res.error) || 'No reply from this account.';
                setStatus('Not connected: ' + detail, 'is-error');
                if (window.Toast) Toast.error('Antigravity account is not connected.');
            }
        } catch (err) {
            setStatus('Not connected: ' + ((err && err.message) || 'Test failed.'), 'is-error');
            if (window.Toast) Toast.error('Antigravity account test failed.');
        } finally {
            if (button) {
                button.disabled = false;
                button.innerHTML = originalHtml;
            }
            if (typeof lucide !== 'undefined') { try { lucide.createIcons(); } catch (_) {} }
        }
    },

    // TikTok & Google Vids Accounts (voice providers)
    providerAccountCard(kind) {
        const isTiktok = kind === 'tiktok';
        const cfg = isTiktok ? {
            title: 'TikTok accounts',
            icon: 'music-2',
            listId: 'tiktok-accounts-list',
            countId: 'tiktok-accounts-count',
            addFn: 'addTiktokAccount',
            addLabel: 'Add TikTok Account',
            subtitle: 'Permanent profile for TikTok voices and Ad Studio.'
        } : {
            title: 'Google Vids accounts',
            icon: 'video',
            listId: 'gvids-accounts-list',
            countId: 'gvids-accounts-count',
            addFn: 'addGvidsAccount',
            addLabel: 'Add Google Vids Account',
            subtitle: 'Permanent profile for Google Vids voices and studio.'
        };
        const accounts = (isTiktok ? this.tiktokAccounts : this.gvidsAccounts) || [];
        return `
            <section class="sa-card">
                <div class="sa-card-head">
                    <div class="sa-card-head-main">
                        <div class="sa-avatar"><i data-lucide="${cfg.icon}" class="icon-xs"></i></div>
                        <div>
                            <h4 class="sa-card-title">${cfg.title} <span class="sa-badge" id="${cfg.countId}">${accounts.length}</span></h4>
                            <p class="sa-card-desc">${cfg.subtitle}</p>
                        </div>
                    </div>
                    ${accounts.length ? `
                        <button class="btn btn-primary btn-sm sa-primary" onclick="AntigravityUI.${cfg.addFn}(this)">
                            <i data-lucide="plus" class="icon-xs"></i> ${cfg.addLabel}
                        </button>
                    ` : ''}
                </div>
                <div id="${cfg.listId}" class="sa-card-body">
                    ${this.accountRowsHtml(kind)}
                </div>
            </section>
        `;
    },

    accountRowsHtml(kind) {
        const isTiktok = kind === 'tiktok';
        const listApi = isTiktok ? 'tiktokAccountsList' : 'gvidsAccountsList';
        if (!window.electronAPI || typeof window.electronAPI[listApi] !== 'function') {
            return `<div class="sa-empty">Unavailable — update app.</div>`;
        }
        const accounts = (isTiktok ? this.tiktokAccounts : this.gvidsAccounts) || [];
        const emptyIcon = isTiktok ? 'music' : 'video-off';
        const emptyTitle = isTiktok ? 'No TikTok accounts connected' : 'No Google Vids accounts connected';
        const emptyText = isTiktok
            ? 'Add a TikTok account to use TikTok voices and Ad Studio.'
            : 'Add a Google Vids account to use Google Vids voices.';
        const addFn = isTiktok ? 'addTiktokAccount' : 'addGvidsAccount';
        const addLabel = isTiktok ? 'Add TikTok Account' : 'Add Google Vids Account';
        const setFn = isTiktok ? 'setTiktokActive' : 'setGvidsActive';
        const removeFn = isTiktok ? 'removeTiktokAccount' : 'removeGvidsAccount';
        const studioFn = isTiktok ? 'openTiktokStudio' : 'openGvidsStudio';
        const studioTitle = isTiktok ? 'Open TikTok Studio' : 'Open Google Vids';
        const defaultName = isTiktok ? 'TikTok Account' : 'Google Vids Account';

        if (accounts.length === 0) {
            return `
                <div class="sa-empty">
                    <i data-lucide="${emptyIcon}" class="icon-lg"></i>
                    <div class="sa-empty-title">${emptyTitle}</div>
                    <p class="sa-hint">${emptyText}</p>
                    <button class="btn btn-primary btn-sm sa-primary" onclick="AntigravityUI.${addFn}(this)">
                        <i data-lucide="plus" class="icon-xs"></i> ${addLabel}
                    </button>
                </div>
            `;
        }

        return `
            <div class="sa-row-list">
                ${accounts.map(acc => {
                    const rawName = acc.label || defaultName;
                    const name = this.escapeHtml(rawName);
                    return `
                        <div class="sa-row">
                            <div class="sa-row-main">
                                <div class="sa-avatar">${this.escapeHtml((rawName.charAt(0) || '?').toUpperCase())}</div>
                                <div class="sa-row-meta">
                                    <div class="sa-row-name">${name}</div>
                                    <div class="sa-row-sub">
                                        <span class="sa-badge ${acc.active ? 'sa-badge-success' : ''}">${acc.active ? 'Active' : 'Backup'}</span>
                                        <span>Permanent Chrome Profile</span>
                                    </div>
                                </div>
                            </div>
                            <div class="sa-row-actions">
                                <button class="btn btn-ghost btn-xs sa-icon-btn" onclick="AntigravityUI.${studioFn}(this)" aria-label="${studioTitle}" title="${studioTitle}"><i data-lucide="external-link" class="icon-xs"></i></button>
                                ${!acc.active ? `<button class="btn btn-ghost btn-xs sa-icon-btn" onclick="AntigravityUI.${setFn}('${acc.id}')" aria-label="Set ${name} as active" title="Make Active Account"><i data-lucide="star" class="icon-xs"></i></button>` : ''}
                                <button class="btn btn-ghost btn-xs sa-icon-btn" onclick="AntigravityUI.${removeFn}('${acc.id}')" aria-label="Disconnect ${name}" title="Disconnect Account"><i data-lucide="trash-2" class="icon-xs"></i></button>
                            </div>
                        </div>
                    `;
                }).join('')}
            </div>
        `;
    },

    async renderTiktokAccounts() {
        const box = document.getElementById('tiktok-accounts-list');
        if (!box) return;
        if (!window.electronAPI || typeof window.electronAPI.tiktokAccountsList !== 'function') {
            box.innerHTML = `<div class="sa-empty">Unavailable — update app.</div>`;
            return;
        }
        try {
            const res = await window.electronAPI.tiktokAccountsList();
            this.tiktokAccounts = (res && res.accounts) || [];
            box.innerHTML = this.accountRowsHtml('tiktok');
            const countEl = document.getElementById('tiktok-accounts-count');
            if (countEl) countEl.textContent = this.tiktokAccounts.length;
            if (typeof lucide !== 'undefined') lucide.createIcons();
        } catch (e) {
            console.error('Failed to load TikTok accounts:', e);
        }
    },

    async renderGvidsAccounts() {
        const box = document.getElementById('gvids-accounts-list');
        if (!box) return;
        if (!window.electronAPI || typeof window.electronAPI.gvidsAccountsList !== 'function') {
            box.innerHTML = `<div class="sa-empty">Unavailable — update app.</div>`;
            return;
        }
        try {
            const res = await window.electronAPI.gvidsAccountsList();
            this.gvidsAccounts = (res && res.accounts) || [];
            box.innerHTML = this.accountRowsHtml('gvids');
            const countEl = document.getElementById('gvids-accounts-count');
            if (countEl) countEl.textContent = this.gvidsAccounts.length;
            if (typeof lucide !== 'undefined') lucide.createIcons();
        } catch (e) {
            console.error('Failed to load Google Vids accounts:', e);
        }
    },

    async addProviderAccount(kind, btn) {
        if (this._addPending[kind]) {
            if (window.Toast) Toast.info('Login window already open');
            return;
        }
        const isTiktok = kind === 'tiktok';
        const api = isTiktok ? 'tiktokAddAccount' : 'gvidsAddAccount';
        const provider = isTiktok ? 'TikTok' : 'Google Vids';
        if (!window.electronAPI || typeof window.electronAPI[api] !== 'function') {
            if (window.Toast) Toast.error('Unavailable — update app.');
            return;
        }
        const restore = () => {
            if (btn) {
                btn.disabled = false;
                if (btn.dataset.origLabel) btn.innerHTML = btn.dataset.origLabel;
                if (typeof lucide !== 'undefined') lucide.createIcons();
            }
        };
        if (btn) {
            btn.disabled = true;
            btn.dataset.origLabel = btn.innerHTML;
            btn.innerHTML = '<i data-lucide="loader" class="icon-xs spin"></i> Waiting for login…';
            if (typeof lucide !== 'undefined') lucide.createIcons();
        }
        if (window.Toast) Toast.info('Opening browser window. Sign into ' + provider + ' to connect your account.');
        this._addPending[kind] = true;
        try {
            const res = await window.electronAPI[api]();
            // Clear as soon as login IPC resolves so the refreshed button never briefly
            // shows "already open"; the finally below stays as a safety net for throws.
            this._addPending[kind] = false;
            if (res && res.ok) {
                if (window.Toast) Toast.success(provider + ' account connected successfully!');
                await this.refresh();
            } else {
                restore();
                if (window.Toast) Toast.error((res && res.error) || provider + ' login failed or was cancelled.');
            }
        } catch (e) {
            restore();
            if (window.Toast) Toast.error('Login error: ' + e.message);
        } finally {
            this._addPending[kind] = false;
        }
    },

    async addTiktokAccount(btn) {
        return this.addProviderAccount('tiktok', btn);
    },

    async addGvidsAccount(btn) {
        return this.addProviderAccount('gvids', btn);
    },

    async openProviderStudio(kind, btn) {
        if (this._studioPending[kind]) {
            if (window.Toast) Toast.info('Studio is already opening');
            return;
        }
        const isTiktok = kind === 'tiktok';
        const api = isTiktok ? 'tiktokOpenStudio' : 'gvidsOpenStudio';
        const openingMsg = isTiktok ? 'Opening TikTok Studio...' : 'Opening Google Vids...';
        const successMsg = isTiktok ? 'TikTok Studio opened' : 'Google Vids opened';
        const failMsg = isTiktok ? 'Failed to open TikTok Studio' : 'Failed to open Google Vids';
        if (!window.electronAPI || typeof window.electronAPI[api] !== 'function') {
            if (window.Toast) Toast.error('Unavailable — update app.');
            return;
        }
        const restore = () => {
            if (btn) {
                btn.disabled = false;
                if (btn.dataset.origLabel) btn.innerHTML = btn.dataset.origLabel;
                if (typeof lucide !== 'undefined') lucide.createIcons();
            }
        };
        if (btn) {
            btn.disabled = true;
            btn.dataset.origLabel = btn.innerHTML;
            btn.innerHTML = '<i data-lucide="loader" class="icon-xs spin"></i> Opening…';
            if (typeof lucide !== 'undefined') lucide.createIcons();
        }
        if (window.Toast) Toast.info(openingMsg);
        this._studioPending[kind] = true;
        try {
            const res = await window.electronAPI[api]();
            if (res && res.ok) {
                if (window.Toast) Toast.success(successMsg);
            } else {
                if (window.Toast) Toast.error((res && res.error) || failMsg);
            }
        } catch (e) {
            if (window.Toast) Toast.error(failMsg + ': ' + e.message);
        } finally {
            this._studioPending[kind] = false;
            restore();
        }
    },

    async openTiktokStudio(btn) {
        return this.openProviderStudio('tiktok', btn);
    },

    async openGvidsStudio(btn) {
        return this.openProviderStudio('gvids', btn);
    },

    async setTiktokActive(id) {
        try {
            await window.electronAPI.tiktokSetActiveAccount(id);
            if (window.Toast) Toast.success('Active TikTok account updated');
            await this.refresh();
        } catch (e) {
            if (window.Toast) Toast.error('Failed to switch: ' + e.message);
        }
    },

    async setGvidsActive(id) {
        try {
            await window.electronAPI.gvidsSetActiveAccount(id);
            if (window.Toast) Toast.success('Active Google Vids account updated');
            await this.refresh();
        } catch (e) {
            if (window.Toast) Toast.error('Failed to switch: ' + e.message);
        }
    },

    async removeTiktokAccount(id) {
        if (!confirm('Remove this TikTok account profile?')) return;
        try {
            await window.electronAPI.tiktokRemoveAccount(id);
            if (window.Toast) Toast.success('Account removed');
            await this.refresh();
        } catch (e) {
            if (window.Toast) Toast.error('Failed to remove: ' + e.message);
        }
    },

    async removeGvidsAccount(id) {
        if (!confirm('Remove this Google Vids account profile?')) return;
        try {
            await window.electronAPI.gvidsRemoveAccount(id);
            if (window.Toast) Toast.success('Account removed');
            await this.refresh();
        } catch (e) {
            if (window.Toast) Toast.error('Failed to remove: ' + e.message);
        }
    }
};

window.AntigravityUI = AntigravityUI;
