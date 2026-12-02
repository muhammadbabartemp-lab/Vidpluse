/* VidPulse — Autopilot Control Room v2 core controller.
 * Contract: window.AutopilotUI2 = { init(), load(), destroy() }
 * This file owns state, tab/selection, the event subscription and one delegated
 * action router. All feature logic lives in window.AP2[key] modules and all API
 * access goes through the three bridge calls below (state / action / event).
 * Refresh is event-driven only — there is no polling timer anywhere here.
 */
(function () {
    'use strict';

    // ROUND 56: `analyze` and `saved` are the two visible landing tabs backed
    // by the views of the home module. `home` stays as the hidden compatibility view
    // for legacy harnesses, so the strip order is analyze, saved, home, 13.
    // ROUND 56c: exactly two tabs, like the reference tool. The thirteen
    // former workspace tabs are gone from the strip; each saved channel's
    // View renders their content inline.
    var KEYS = ['analyze', 'saved'];
    // Mount points that legacy modules still render into. They stay hidden
    // and are never tab targets.
    var LEGACY_KEYS = [
        'home', 'research', 'transcripts', 'niche', 'template', 'ideas', 'metadata',
        'thumbnails', 'channels', 'jobs', 'publishing', 'history', 'daily', 'settings'
    ];

    // ROUND 55: [data-ap2-local] marks a control handled by a module's own
    // delegated listener. The generic router below must skip those controls,
    // otherwise one click can dispatch the same action twice. Modules that
    // route through onAction must NOT use this marker.
    function isLocalControl(el) {
        if (!el || typeof el.matches !== 'function') return false;
        return el.matches('[data-ap2-local]');
    }

    var NO_BRIDGE = 'Autopilot needs the desktop app to run. Open VidPulse Studio to use it.';
    var LOAD_FAILED = 'Autopilot state could not be loaded.';
    var ACTION_FAILED = 'Action could not be completed.';
    var NO_MODULE = 'This section is not available.';

    function byId(id) { return document.getElementById(id); }
    function str(v) { return (v === null || v === undefined) ? '' : String(v); }
    function arr(v) { return Array.isArray(v) ? v : []; }
    function logsArray(v) { return Array.isArray(v) ? v : ((v === null || v === undefined) ? [] : [v]); }

    function esc(v) {
        if (typeof window.escapeHtml === 'function') {
            try { return str(window.escapeHtml(v)); } catch (_) { /* fall through */ }
        }
        return str(v).replace(/[&<>"']/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' }[c];
        });
    }

    function toast(kind, msg) {
        var T = window.Toast;
        if (T && typeof T[kind] === 'function') {
            try { T[kind](str(msg)); } catch (_) { /* toast is optional */ }
        }
    }

    function blankState() {
        return {
            schemaVersion: 1, enabled: false, parallelism: 3, channels: [], ideas: [], jobs: [],
            run: { status: 'idle', logs: [] },
            publishing: { enabled: false, destinations: [], queue: [], calendar: [] },
            history: [], daily: [], prompts: {}, settings: {}, updatedAt: null
        };
    }

    // ROUND 55: completion toasts are transient, but a new Analyze entry is a
    // fresh task. Leaving the previous run's success toast on screen makes the
    // new form look like it still belongs to the finished run. Clear only
    // Autopilot's own completion notices; unrelated notifications stay put.
    function clearAutopilotCompletionToasts() {
        var container = document.querySelector('.toast-container');
        if (!container || !Array.prototype.slice.call) return;
        Array.prototype.slice.call(container.children).forEach(function (node) {
            var msg = node.querySelector && node.querySelector('.toast-msg');
            var text = msg ? String(msg.textContent || '') : '';
            if (/^Autopilot\b/i.test(text.trim())) node.remove();
        });
    }

    var toastApi = {
        success: function (m) { toast('success', m); },
        error: function (m) { toast('error', m); },
        info: function (m) { toast('info', m); },
        warn: function (m) { toast('warn', m); },
        clearAutopilot: clearAutopilotCompletionToasts
    };

    var UI = {
        _ready: false,
        _destroyed: false,
        _root: null,
        _unsub: null,
        _onClick: null,
        _onChange: null,
        _state: null,
        _helpers: null,
        _tab: 'analyze',
        _selectedId: '',
        _busyMsg: '',
        _renderQueued: false,

        /* ---------- bridge access ---------- */

        _api: function () {
            var a = window.electronAPI;
            return (a && typeof a === 'object') ? a : null;
        },

        _subscribe: function () {
            if (this._unsub) {
                try { if (typeof this._unsub === 'function') this._unsub(); } catch (_) {}
                this._unsub = null;
            }
            var api = this._api();
            if (!api || typeof api.onAutopilotEvent !== 'function') return;
            try {
                var self = this;
                this._unsub = api.onAutopilotEvent(function (evt) { self._onEvent(evt); });
            } catch (_) {
                this._unsub = null;
            }
        },

        /* ---------- lifecycle ---------- */

        init: function () {
            if (this._ready) return true;
            var root = byId('ap2-root');
            if (!root) return false;
            this._root = root;
            this._ready = true;
            this._destroyed = false;
            var self = this;
            this._onClick = function (e) { self._handleClick(e); };
            this._onChange = function (e) { self._handleChange(e); };
            root.addEventListener('click', this._onClick, false);
            root.addEventListener('change', this._onChange, false);
            this._helpers = this._makeHelpers();
            this._subscribe();
            this._setTab(this._tab, true);
            return true;
        },

        load: async function () {
            if (!this.init()) return false;
            var api = this._api();
            if (!api || typeof api.autopilotState !== 'function') {
                this._error(NO_BRIDGE);
                return false;
            }
            this._paintLoading();
            this._busy(true, 'Loading Autopilot state…');
            try {
                var res = await api.autopilotState();
                if (!res || res.ok === false) {
                    this._error(LOAD_FAILED);
                    return false;
                }
                var next = (res.state && typeof res.state === 'object') ? res.state : blankState();
                this._state = next;
                this._restoreSelection();
                this._busy(false);
                this._renderAll();
                return true;
            } catch (_) {
                this._error(LOAD_FAILED);
                return false;
            }
        },

        destroy: function () {
            if (this._destroyed) return;
            this._destroyed = true;
            if (this._root && this._onClick) this._root.removeEventListener('click', this._onClick, false);
            if (this._root && this._onChange) this._root.removeEventListener('change', this._onChange, false);
            if (this._unsub) {
                try { if (typeof this._unsub === 'function') this._unsub(); } catch (_) {}
            }
            this._unsub = null;
            this._onClick = null;
            this._onChange = null;
            this._helpers = null;
            this._state = null;
            this._root = null;
            this._busyMsg = '';
            this._renderQueued = false;
            this._ready = false;
        },

        /* ---------- event-driven refresh ---------- */

        // Shallow-merge the top level so keys the core does not know about survive,
        // and merge one level into plain-object values (run/publishing/settings/prompts)
        // so a partial payload cannot erase their untouched members.
        _mergeState: function (base, incoming) {
            var out = {};
            Object.keys(base || {}).forEach(function (k) { out[k] = base[k]; });
            Object.keys(incoming || {}).forEach(function (k) {
                var next = incoming[k];
                var prev = out[k];
                if (next && typeof next === 'object' && !Array.isArray(next) &&
                    prev && typeof prev === 'object' && !Array.isArray(prev)) {
                    var merged = {};
                    Object.keys(prev).forEach(function (pk) { merged[pk] = prev[pk]; });
                    Object.keys(next).forEach(function (nk) { merged[nk] = next[nk]; });
                    out[k] = merged;
                } else {
                    out[k] = next;
                }
            });
            return out;
        },

        _onEvent: function (evt) {
            if (!evt || typeof evt !== 'object') return;
            var type = str(evt.type || 'state');
            var payload = evt.payload;
            if (type === 'state') {
                var s = (payload && payload.state && typeof payload.state === 'object') ? payload.state : payload;
                if (s && typeof s === 'object') {
                    this._state = this._mergeState(this._state || blankState(), s);
                    if (this._state.run && !Array.isArray(this._state.run.logs)) {
                        this._state.run.logs = logsArray(this._state.run.logs);
                    }
                    this._restoreSelection();
                }
            } else if (type === 'log' || type === 'run') {
                if (payload && typeof payload === 'object') {
                    this._state = this._state || blankState();
                    var run = this._state.run || (this._state.run = {});
                    if (type === 'log') {
                        var lines = logsArray(run.logs);
                        lines.push(str(payload.message || payload.text || payload.line || payload.error || payload));
                        if (lines.length > 80) lines.shift();
                        run.logs = lines;
                    } else {
                        ['status', 'progress', 'startedAt', 'finishedAt'].forEach(function (k) {
                            if (payload[k] !== undefined) run[k] = payload[k];
                        });
                        if (payload.logs !== undefined) run.logs = logsArray(payload.logs);
                    }
                }
            }
            this._scheduleRender();
        },

        _scheduleRender: function () {
            if (this._renderQueued) return;
            this._renderQueued = true;
            var self = this;
            var defer = (typeof queueMicrotask === 'function')
                ? queueMicrotask
                : function (fn) { Promise.resolve().then(fn); };
            defer(function () {
                self._renderQueued = false;
                if (!self._destroyed) self._renderAll();
            });
        },

        /* ---------- helpers handed to feature modules ---------- */

        _makeHelpers: function () {
            var self = this;
            return {
                api: function () { return self._api(); },
                action: function (a, p) { return self._action(a, p); },
                esc: esc,
                toast: toastApi,
                refresh: function () { return self._renderAll(); },
                note: function (msg) { return '<div class="ap2-note">' + esc(msg) + '</div>'; },
                empty: function (msg) { return '<div class="ap2-empty">' + esc(msg || 'Nothing here yet.') + '</div>'; },
                table: function (headers, rows) {
                    var h = arr(headers);
                    var hs = h.map(function (x) { return '<th>' + esc(x) + '</th>'; }).join('');
                    var body = arr(rows).map(function (row) {
                        var cells = Array.isArray(row) ? row : [row];
                        return '<tr>' + cells.map(function (cell) {
                            return '<td>' + esc(cell) + '</td>';
                        }).join('') + '</tr>';
                    });
                    var trs = body.length
                        ? body.join('')
                        : '<tr><td colspan="' + Math.max(1, h.length) + '">Nothing here yet.</td></tr>';
                    return '<div class="ap2-table-wrap"><table class="data-table"><thead><tr>' + hs +
                        '</tr></thead><tbody>' + trs + '</tbody></table></div>';
                },
                btn: function (action, label, cls, extra) {
                    return '<button type="button" class="' + esc(cls || 'btn btn-ghost btn-sm') +
                        '" data-ap2-action="' + esc(action) + '"' + (extra ? ' ' + esc(extra) : '') +
                        '>' + esc(label) + '</button>';
                },
                allChannels: function () { return self._allChannels(); },
                currentChannel: function (id) { return self._currentChannel(id); },
                selectedId: function () { return str(self._selectedId); },
                setCurrent: function (id) { return self._setCurrent(id); },
                busy: function (on, msg) { self._busy(!!on, msg); },
                state: function () { return self._state; },
                // ROUND 56c: there is no legacy tab strip any more. A workspace
                // link (or any caller still asking for one) opens that channel's
                // View inside Saved channels, where every phase is rendered.
                openLegacy: function (key, id) {
                    if (id) self._setCurrent(id);
                    var homeMod = window.AP2 && window.AP2.home;
                    if (id && homeMod && typeof homeMod.openDetail === 'function') {
                        try { homeMod.openDetail(id); } catch (_) { /* the tab switch below still runs */ }
                    }
                    self._setTab('saved', true);
                    var view = byId('view-autopilot');
                    if (view) view.scrollTop = 0;
                    return true;
                },
                showHome: function () {
                    self._setTab('analyze');
                    return true;
                },
                // ROUND 56: modules switch real strip tabs with this (the home
                // module lands on Saved channels after a successful Analyze).
                // Unknown keys are refused; `home` stays reachable for legacy.
                setTab: function (key) {
                    if (KEYS.indexOf(key) < 0) return false;
                    self._setTab(key);
                    return true;
                },
                showAnalytics: function () {
                    if (typeof window.showView === 'function') window.showView('analytics');
                    return true;
                }
            };
        },

        _action: async function (a, p) {
            var api = this._api();
            if (!api || typeof api.autopilotAction !== 'function') {
                this._error(NO_BRIDGE);
                return null;
            }
            this._busy(true, 'Working…');
            var res;
            try {
                res = await api.autopilotAction(a, p || {});
            } catch (_) {
                this._busy(false);
                toast('error', ACTION_FAILED);
                return null;
            }
            this._busy(false);
            if (!res || res.ok === false) {
                var code = (res && typeof res.code === 'string') ? res.code : '';
                var msg = code ? ('Action failed (' + code + ').') : ACTION_FAILED;
                toast('error', msg);
                return res;
            }
            if (res.state && typeof res.state === 'object') {
                this._state = res.state;
                this._restoreSelection();
            }
            this._renderAll();
            return res;
        },

        /* ---------- DOM helpers ---------- */

        _panel: function (key) {
            var p = byId('ap2-panel-' + key);
            if (p) return p;
            if (this._root) {
                var found = this._root.querySelector('[data-ap2-panel="' + key + '"]');
                if (found) return found;
            }
            return null;
        },

        _host: function (key) {
            var body = byId('ap2-body-' + key);
            if (body) return body;
            return this._panel(key);
        },

        _module: function (key) {
            var AP2 = window.AP2;
            var m = AP2 && AP2[key];
            return (m && typeof m === 'object') ? m : null;
        },

        _paintLoading: function () {
            var self = this;
            KEYS.forEach(function (k) {
                var host = self._host(k);
                if (host) host.innerHTML = '<div class="ap2-loading">Loading…</div>';
            });
        },

        _error: function (msg) {
            this._busy(false);
            toast('error', msg);
            var self = this;
            KEYS.forEach(function (k) {
                var host = self._host(k);
                if (host) host.innerHTML = '<div class="ap2-empty">' + esc(msg) + '</div>';
            });
        },

        _busy: function (on, msg) {
            this._busyMsg = on ? str(msg || 'Working…') : '';
            if (this._root) this._root.classList.toggle('is-busy', !!on);
        },

        _icons: function () {
            try {
                if (window.lucide && typeof window.lucide.createIcons === 'function') window.lucide.createIcons();
            } catch (_) { /* icons are optional */ }
        },

        /* ---------- selection ---------- */

        _allChannels: function () {
            var out = [];
            arr(this._state && this._state.channels).forEach(function (c) {
                if (!c || typeof c !== 'object') return;
                out.push(c);
                arr(c.children).forEach(function (child) {
                    if (child && typeof child === 'object') out.push(child);
                });
            });
            return out;
        },

        _currentChannel: function (id) {
            var chans = this._allChannels();
            if (!chans.length) return null;
            var want = (id === undefined || id === null) ? this._selectedId : str(id);
            for (var i = 0; i < chans.length; i++) {
                if (str(chans[i].id) === str(want)) return chans[i];
            }
            return chans[0];
        },

        _setCurrent: function (id) {
            this._selectedId = str(id);
            this._renderAll();
            return this._currentChannel();
        },

        _restoreSelection: function () {
            var chans = this._allChannels();
            if (!chans.length) { this._selectedId = ''; return; }
            for (var i = 0; i < chans.length; i++) {
                if (str(chans[i].id) === str(this._selectedId)) return;
            }
            this._selectedId = str(chans[0].id);
        },

        /* ---------- rendering ---------- */

        _renderAll: function () {
            if (this._destroyed || !this._state) return;
            var self = this;
            KEYS.forEach(function (k) { self._renderPanel(k); });
            this._renderRail();
            this._icons();
        },

        _renderPanel: function (key) {
            var host = this._host(key);
            if (!host) return;
            // ROUND 55: the live Analyze tracker updates in place. Keep the
            // existing tracker node across ordinary refreshes, but still let
            // the rest of the panel (busy buttons, notices, rail) re-render.
            // ROUND 56: the tracker now lives in the analyze / saved panels,
            // which are thin views of the home module, so both the running
            // flag and the tracker state are read from AP2.home for all three.
            var preserved = null;
            var homeMod = window.AP2 && window.AP2.home;
            if ((key === 'home' || key === 'analyze' || key === 'saved') &&
                homeMod && typeof homeMod.isRunning === 'function' && homeMod.isRunning()) {
                var oldTracker = host.querySelector('.ar-tracker');
                if (oldTracker) preserved = oldTracker.cloneNode(true);
            }
            // Fresh inner target on every render: module listeners never stack up.
            var inner = document.createElement('div');
            inner.className = 'ap2-panel-inner';
            inner.setAttribute('data-ap2-panel-inner', key);
            host.innerHTML = '';
            host.appendChild(inner);

            var mod = this._module(key);
            var html = '';
            if (mod && typeof mod.render === 'function') {
                try {
                    html = mod.render(this._state, this._helpers);
                } catch (_) {
                    html = this._helpers.empty('This section could not be rendered.');
                }
            } else {
                html = this._helpers.empty(NO_MODULE);
            }
            inner.innerHTML = (html === null || html === undefined) ? '' : String(html);
            if (preserved) {
                var freshTracker = inner.querySelector('.ar-tracker');
                if (freshTracker && freshTracker.parentNode) {
                    freshTracker.parentNode.replaceChild(preserved, freshTracker);
                    // The retained node must reflect the latest module state,
                    // not the markup it had when the refresh started.
                    if (window.ControlRoom && window.ControlRoom.tracker &&
                        typeof window.ControlRoom.tracker.update === 'function' &&
                        homeMod && typeof homeMod.trackerState === 'function') {
                        window.ControlRoom.tracker.update(preserved, homeMod.trackerState());
                    }
                }
            }

            if (mod && typeof mod.bind === 'function') {
                try { mod.bind(inner, this._helpers); } catch (_) { /* keep other panels alive */ }
            }
        },

        // ROUND 55: narrow channel rail. Real saved channels only; selection
        // uses data-ar-channel so the generic [data-ap2-action] router never
        // sees it. No new API surface and no polling.
        _renderRail: function () {
            var channels = this._allChannels();
            // ROUND 56c: the Saved channels tab carries the count badge; the
            // workspace rail no longer exists in the layout.
            var badge = byId('ap2-saved-count');
            if (badge) badge.textContent = String(channels.length);
            var list = byId('ar-rail-list');
            if (!list) return;
            var count = byId('ar-rail-count');
            if (count) count.textContent = channels.length + (channels.length === 1 ? ' channel' : ' channels');
            if (!channels.length) {
                list.innerHTML = '<div class="ar-rail-empty">No saved channels yet. Use + to analyze one.</div>';
                return;
            }
            var self = this;
            list.innerHTML = channels.map(function (c) {
                var id = str(c.id);
                var name = str(c.name || c.handle || c.url || 'Untitled channel');
                var sub = str(c.handle || (c.status || 'ready'));
                var initial = (name.trim().charAt(0) || 'C').toUpperCase();
                // ROUND 56: on the Analyze tab no channel is "current" in the
                // rail, even though one stays selected for the workspace tabs.
                var on = self._tab !== 'home' && self._tab !== 'analyze' && id === str(self._selectedId);
                return '<button type="button" class="ar-rail-item' + (on ? ' is-active' : '') +
                    '" data-ar-channel="' + esc(id) + '" aria-current="' + (on ? 'true' : 'false') +
                    '" title="' + esc(name) + '">' +
                    '<span class="ar-rail-avatar" aria-hidden="true">' + esc(initial) + '</span>' +
                    '<span class="ar-rail-meta"><strong>' + esc(name) + '</strong><small>' + esc(sub) + '</small></span>' +
                    '</button>';
            }).join('');
        },

        _setTab: function (key, force) {
            if (KEYS.indexOf(key) < 0) return;
            // ROUND 56: `analyze` and `saved` are real strip tabs rendered by
            // the home module. Tell it which view to draw before the panel is
            // (re)rendered, so a switch never shows the previous view's markup.
            if (key === 'analyze' || key === 'saved') {
                var viewMod = window.AP2 && window.AP2.home;
                if (viewMod && typeof viewMod.setView === 'function') {
                    try { viewMod.setView(key); } catch (_) { /* the panel renders its own error */ }
                }
            }
            var changed = this._tab !== key;
            this._tab = key;
            var self = this;
            if (this._root) {
                var tabs = this._root.querySelectorAll('[data-ap2-tab]');
                // `home` is a compatibility view, not a visible tab. Keep the
                // hidden tab unselected and express the current view through
                // the visible rail control instead.
                var tabViewActive = key !== 'home';
                for (var i = 0; i < tabs.length; i++) {
                    var b = tabs[i];
                    var on = tabViewActive && b.getAttribute('data-ap2-tab') === key;
                    b.classList.toggle('active', on);
                    b.classList.toggle('is-active', on);
                    b.setAttribute('aria-selected', on ? 'true' : 'false');
                }
                var railHome = this._root.querySelector('#ar-rail-home');
                // ROUND 56: the rail's home control is the Analyze landing, so
                // it is the current page on `analyze` as well as on the
                // hidden compatibility view.
                if (railHome) railHome.setAttribute('aria-current', (key === 'home' || key === 'analyze') ? 'page' : 'false');
                var railItems = this._root.querySelectorAll('[data-ar-channel]');
                for (var r = 0; r < railItems.length; r++) {
                    var railOn = key !== 'home' && key !== 'analyze' &&
                        railItems[r].getAttribute('data-ar-channel') === str(this._selectedId);
                    railItems[r].classList.toggle('is-active', railOn);
                    railItems[r].setAttribute('aria-current', railOn ? 'true' : 'false');
                }
                KEYS.forEach(function (k) {
                    var p = self._panel(k);
                    if (!p) return;
                    var on = k === key;
                    p.classList.toggle('active', on);
                    p.classList.toggle('is-active', on);
                    p.classList.toggle('hidden', !on);
                    p.hidden = !on;
                });
            }
            if ((changed || force) && this._state) this._renderPanel(key);
            this._icons();
            if (window.ControlRoom && window.ControlRoom.tabs) window.ControlRoom.tabs.reveal(key);
        },

        /* ---------- delegated events ---------- */

        _handleClick: function (e) {
            var t = e.target;
            if (!t || !t.closest || !this._root) return;

            var tab = t.closest('[data-ap2-tab]');
            if (tab && this._root.contains(tab)) {
                e.preventDefault();
                this._setTab(tab.getAttribute('data-ap2-tab'));
                return;
            }
            if (t.closest('#ap2-refresh')) {
                e.preventDefault();
                this.load();
                return;
            }
            if (t.closest('#ap2-back-home')) {
                e.preventDefault();
                if (this._root) this._root.classList.remove('show-legacy');
                // ROUND 56: "home" is the Analyze landing, not the hidden compat view.
                this._setTab('analyze');
                this._icons();
                return;
            }
            // ROUND 55: rail controls are local to this file and use their own
            // attributes, so they never reach the generic action router.
            var railChannel = t.closest('[data-ar-channel]');
            if (railChannel && this._root.contains(railChannel)) {
                e.preventDefault();
                var channelId = railChannel.getAttribute('data-ar-channel');
                this._setCurrent(channelId);
                // ROUND 56: a rail channel opens that channel's detail under
                // Saved channels. The forced switch re-renders the panel even
                // when that tab is already active (list -> detail).
                var railHomeMod = window.AP2 && window.AP2.home;
                if (railHomeMod && typeof railHomeMod.openDetail === 'function') {
                    try { railHomeMod.openDetail(channelId); } catch (_) { /* still land on the tab */ }
                }
                this._setTab('saved', true);
                return;
            }
            if (t.closest('#ar-rail-add')) {
                e.preventDefault();
                this._setTab('analyze');
                if (window.AP2 && window.AP2.home && typeof window.AP2.home.focusAnalyze === 'function') {
                    window.AP2.home.focusAnalyze();
                }
                return;
            }
            var railGo = t.closest('[data-ar-go]');
            if (railGo && this._root.contains(railGo)) {
                e.preventDefault();
                // ROUND 56: the rail's "Analyze a channel" control lands on the
                // analyze tab; `home` remains only the fallback target.
                this._setTab(railGo.id === 'ar-rail-home' ? 'analyze'
                    : (str(railGo.getAttribute('data-ar-go')) || 'home'));
                return;
            }

            var el = t.closest('[data-ap2-action]');
            if (!el || !this._root.contains(el)) return;
            // ROUND 55: locally handled controls are owned by their module's
            // own listener. Dispatching them here as well would double-fire.
            if (isLocalControl(el)) return;
            // ROUND 40 BUG-717: a checkbox must keep its native activation.
            // preventDefault() here left the control visually and logically
            // unchecked, so test mode / provider toggles could never be turned
            // on by a real click. State is still synced from input/change.
            // ROUND 56: every native form field (text, number, search, select,
            // textarea) must keep its default too - otherwise clicking the
            // channel URL input cannot even focus it.
            var tag = el && el.tagName ? String(el.tagName).toUpperCase() : '';
            var isField = tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA';
            if (!isField) e.preventDefault();
            var action = str(el.getAttribute('data-ap2-action'));
            if (!action) return;

            var payload = {};
            if (el.dataset) {
                Object.keys(el.dataset).forEach(function (k) { payload[k] = el.dataset[k]; });
            }
            delete payload.ap2Action;

            var owner = el.closest('[data-ap2-panel]') || el.closest('[id^="ap2-panel-"]');
            var key = owner
                ? str(owner.getAttribute('data-ap2-panel') || str(owner.id).replace(/^ap2-panel-/, ''))
                : '';
            var mod = this._module(key);
            var handler = mod && (typeof mod.onAction === 'function'
                ? mod.onAction
                : (typeof mod.handleAction === 'function' ? mod.handleAction : null));
            if (handler) {
                try { handler.call(mod, action, el, this._helpers, payload); } catch (_) {}
                return;
            }

            // Pure delegation for chrome buttons: no API call in this file.
            try {
                var detail = { action: action, el: el, helpers: this._helpers, payload: payload };
                var ev;
                if (typeof CustomEvent === 'function') {
                    ev = new CustomEvent('ap2:action', { bubbles: true, detail: detail });
                } else {
                    ev = document.createEvent('CustomEvent');
                    ev.initCustomEvent('ap2:action', true, true, detail);
                }
                el.dispatchEvent(ev);
            } catch (_) { /* event dispatch is optional */ }
        },

        _handleChange: function (e) {
            var t = e.target;
            if (!t) return;
            if (t.id === 'ap2-channel-select') {
                this._selectedId = str(t.value);
                this._renderAll();
                return;
            }
            if (t.hasAttribute && t.hasAttribute('data-ap2-action')) {
                this._handleClick({ target: t, preventDefault: function () {} });
            }
        }
    };

    window.AutopilotUI2 = {
        init: function () { return UI.init(); },
        load: function () { return UI.load(); },
        destroy: function () { return UI.destroy(); },
        selectedId: function () { return str(UI._selectedId); },
        // Public return path for host navigation and harnesses. It must leave
        // the legacy workspace and land on a real strip tab (Saved channels by
        // default, Analyze channel on request), never on the hidden
        // compatibility tab with a stale detail view behind it.
        showHome: function (view) {
            if (!UI.init()) return false;
            var key = String(view || 'saved') === 'analyze' ? 'analyze' : 'saved';
            if (UI._root) UI._root.classList.remove('show-legacy');
            var homeMod = window.AP2 && window.AP2.home;
            if (homeMod) {
                if (key === 'saved' && typeof homeMod.showSavedList === 'function') {
                    try { homeMod.showSavedList(); } catch (_) { /* the tab switch below still runs */ }
                } else if (UI._helpers && typeof homeMod.onAction === 'function') {
                    // Home module without showSavedList(): its home-tab action
                    // still selects the view (ROUND 55 behaviour).
                    homeMod.onAction('home-tab', null, UI._helpers, { key: key });
                }
            }
            UI._setTab(key, true);
            return true;
        }
    };
}());
