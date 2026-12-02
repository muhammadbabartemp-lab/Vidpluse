/* VidPulse - Autopilot Control Room renderer (ROUND 9)
 * Contract: window.AutopilotUI = { init(), load() }
 * State and actions come from window.electronAPI.autopilotState()/autopilotAction().
 * Updates are event-driven via onAutopilotEvent(); no periodic polling.
 */
(function () {
    'use strict';

    var TABS = [
        ['research', 'Research'],
        ['transcripts', 'Transcripts'],
        ['niche', 'Niche choice'],
        ['template', 'Script template'],
        ['ideas', 'Video ideas'],
        ['metadata', 'Metadata'],
        ['thumbnails', 'Thumbnail Template'],
        ['channels', 'Channel creation'],
        ['jobs', 'Jobs'],
        ['publishing', 'Publishing'],
        ['history', 'Run history'],
        ['daily', 'Daily history'],
        ['settings', 'Settings']
    ];

    var PALETTES = ['Lime on graphite', 'Sunset amber', 'Electric blue', 'Mono contrast', 'Warm cream'];

    function esc(v) {
        if (typeof window.escapeHtml === 'function') return window.escapeHtml(v);
        if (v === null || v === undefined) return '';
        return String(v).replace(/[&<>"']/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' }[c];
        });
    }
    function byId(id) { return document.getElementById(id); }
    function arr(v) { return Array.isArray(v) ? v : []; }
    function str(v) { return v === null || v === undefined ? '' : String(v); }
    function num(v, fallback) { var n = Number(v); return isFinite(n) ? n : (fallback || 0); }
    function val(id) { var e = byId(id); return e ? e.value : ''; }
    function checked(id) { var e = byId(id); return !!(e && e.checked); }
    // Only https URLs, @handles and plain channel ids are accepted as sources.
    function validChannelSource(v) {
        var s = str(v).trim();
        if (!s || /\s/.test(s)) return false;
        if (/^@[A-Za-z0-9._-]{1,30}$/.test(s)) return true;
        if (/^[A-Za-z0-9_-]{2,100}$/.test(s)) return true;
        try { return new URL(s).protocol === 'https:'; } catch (e) { return false; }
    }
    function toast(kind, msg) {
        var T = window.Toast;
        if (T && typeof T[kind] === 'function') { try { T[kind](msg); } catch (e) {} }
    }
    function icons() {
        try { if (window.lucide && typeof window.lucide.createIcons === 'function') window.lucide.createIcons(); } catch (e) {}
    }
    function todayISO() {
        var d = new Date();
        return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    }
    function dateText(v) {
        if (!v) return '—';
        var d = new Date(v);
        return isNaN(d.getTime()) ? str(v) : d.toLocaleString();
    }
    function itemLabel(item, i) {
        if (item === null || item === undefined) return 'Item ' + (i + 1);
        if (typeof item !== 'object') return str(item);
        var keys = ['title', 'name', 'label', 'text', 'query', 'phrase', 'angle', 'headline', 'videoTitle', 'url', 'id'];
        for (var k = 0; k < keys.length; k++) if (item[keys[k]]) return str(item[keys[k]]);
        return 'Item ' + (i + 1);
    }
    function itemId(item, i) {
        if (item && typeof item === 'object') {
            var keys = ['id', 'angleId', 'videoId', 'transcriptId', 'url', 'title', 'name', 'text'];
            for (var k = 0; k < keys.length; k++) {
                if (item[keys[k]] !== undefined && item[keys[k]] !== null) return str(item[keys[k]]);
            }
        }
        return str(i);
    }
    function itemMeta(item) {
        if (!item || typeof item !== 'object') return '';
        var keys = ['description', 'summary', 'reason', 'notes', 'category', 'duration', 'url', 'source'];
        var out = [];
        for (var k = 0; k < keys.length; k++) {
            if (item[keys[k]] !== undefined && item[keys[k]] !== null && item[keys[k]] !== '') out.push(str(item[keys[k]]));
        }
        return out.join(' · ');
    }
    function field(label, control) {
        return `<label class="ap-field"><span>${esc(label)}</span>${control}</label>`;
    }
    function input(id, type, value, extra) {
        return `<input id="${id}" class="form-input" type="${type}" value="${esc(value === null || value === undefined ? '' : value)}" ${extra || ''} />`;
    }
    function textarea(id, value, rows) {
        return `<textarea id="${id}" class="form-input" rows="${rows || 4}">${esc(value === null || value === undefined ? '' : value)}</textarea>`;
    }
    function select(id, options, value, extra) {
        var opts = options.map(function (o) {
            return `<option value="${esc(o[0])}"${String(o[0]) === String(value) ? ' selected' : ''}>${esc(o[1])}</option>`;
        }).join('');
        return `<select id="${id}" class="form-select" ${extra || ''}>${opts}</select>`;
    }
    function checkbox(id, isChecked, label) {
        return `<label class="ap-check"><input id="${id}" type="checkbox"${isChecked ? ' checked' : ''} /> ${esc(label)}</label>`;
    }
    function btn(action, label, cls, extra) {
        return `<button type="button" class="${cls || 'btn btn-ghost btn-sm'}" data-ap-action="${action}" ${extra || ''}>${label}</button>`;
    }
    function empty(msg) { return `<div class="ap-empty">${esc(msg)}</div>`; }
    function note(msg) { return `<div class="ap-note">${esc(msg)}</div>`; }
    function heading(text) {
        return `<h4 style="margin:0; font-size:0.86rem; font-weight:800; color:var(--text-primary);">${esc(text)}</h4>`;
    }
    function table(headers, rows) {
        var head = headers.map(function (h) { return `<th>${esc(h)}</th>`; }).join('');
        var body = rows.length ? rows.join('') : `<tr><td colspan="${headers.length}">${esc('Nothing here yet.')}</td></tr>`;
        return `<div class="ap-table-wrap"><table class="data-table"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
    }
    /** Parents and children, so a child can be selected and driven just like a parent. */
    function allChannels(state) {
        var out = [];
        arr(state && state.channels).forEach(function (c) {
            out.push(c);
            arr(c.children).forEach(function (child) { out.push(child); });
        });
        return out;
    }
    function channelActions(c) {
        var id = esc(c.id);
        return `<div class="ap-actions">${btn('channel-select', 'Open', 'btn btn-ghost btn-sm', 'data-id="' + id + '"')}${btn('channel-research', 'Research', 'btn btn-ghost btn-sm', 'data-id="' + id + '"')}${btn('channel-research-force', 'Force', 'btn btn-ghost btn-sm', 'data-id="' + id + '"')}${btn('channel-delete', 'Delete', 'btn btn-ghost btn-sm', 'data-id="' + id + '"')}</div>`;
    }

    var AP = {
        state: null,
        tab: 'research',
        selectedId: '',
        unsub: null,
        logs: [],
        historyData: null,
        dailyData: null,
        historyLimit: 25,
        testResults: null,
        jobsFilter: 'all',
        brandResults: {},
        pickedBrand: '',
        paletteIndex: 0,
        formDirty: {},
        _ready: false,
        _confirmCallback: null,

        blankState: function () {
            return {
                schemaVersion: 1, enabled: false, parallelism: 3, channels: [], ideas: [], jobs: [],
                run: { status: 'idle', logs: [] }, publishing: { enabled: false, destinations: [], queue: [], calendar: [] },
                history: [], daily: [], prompts: {}, settings: {}, updatedAt: null
            };
        },

        init: function () {
            if (this._ready) return;
            var root = byId('view-autopilot');
            if (!root) return;
            this._ready = true;
            var self = this;
            root.addEventListener('click', function (e) { self.onClick(e); });
            root.addEventListener('change', function (e) { self.onChange(e); });
            root.addEventListener('input', function (e) { self.onInput(e); });
            var ok = byId('ap-confirm-ok');
            if (ok) ok.addEventListener('click', function () {
                var cb = self._confirmCallback;
                self.closeConfirm();
                if (cb) cb();
            });
            ['ap-confirm-cancel', 'ap-confirm-cancel-x'].forEach(function (id) {
                var e = byId(id);
                if (e) e.addEventListener('click', function () { self.closeConfirm(); });
            });
            var modal = byId('ap-confirm-modal');
            if (modal) modal.addEventListener('click', function (e) { if (e.target === modal) self.closeConfirm(); });
            this.setTab('research');
        },

        load: async function () {
            this.init();
            this.subscribe();
            var body = byId('ap-body-' + this.tab);
            if (body) body.innerHTML = '<div class="ap-loading"><div class="spinner"></div> Loading Autopilot state…</div>';
            ['ap-stat-channels', 'ap-stat-ideas', 'ap-stat-jobs', 'ap-stat-run'].forEach(function (id) {
                var e = byId(id); if (e) e.textContent = '…';
            });
            var api = window.electronAPI;
            if (!api || typeof api.autopilotState !== 'function') {
                this.showBanner('Autopilot bridge is unavailable in this build. Please use the desktop app.');
                return;
            }
            try {
                var res = await api.autopilotState();
                if (!res || res.ok === false) throw new Error((res && res.error) || 'Could not read Autopilot state.');
                this.state = (res.state && typeof res.state === 'object') ? res.state : this.blankState();
                this.hideBanner();
                this.renderAll(true);
            } catch (e) {
                this.showBanner('Autopilot load failed: ' + (e && e.message ? e.message : 'unknown error'));
                toast('error', 'Could not load Autopilot state.');
            }
        },

        subscribe: function () {
            if (this.unsub) { try { this.unsub(); } catch (e) {} this.unsub = null; }
            var api = window.electronAPI;
            if (!api || typeof api.onAutopilotEvent !== 'function') return;
            try {
                this.unsub = api.onAutopilotEvent(function (evt) { AP.onEvent(evt); });
            } catch (e) { /* events are optional; explicit Refresh still works */ }
        },

        onEvent: function (evt) {
            if (!evt || typeof evt !== 'object') return;
            var type = str(evt.type || '');
            var payload = evt.payload;
            if (type === 'state') {
                var next = (payload && typeof payload === 'object' && payload.state) ? payload.state : payload;
                if (next && typeof next === 'object' && Array.isArray(next.channels)) {
                    this.state = next;
                    this.renderAll(false);
                }
            } else if (type === 'log') {
                var obj = payload && typeof payload === 'object' ? payload : { message: payload };
                var message = obj.message || obj.text || obj.line || obj.error || str(payload);
                this.logs.push({ message: str(message), time: obj.time || obj.createdAt || Date.now(), level: str(obj.level || 'info') });
                if (this.logs.length > 80) this.logs.shift();
                this.renderLogs();
            } else if (type === 'run') {
                if (payload && typeof payload === 'object') {
                    this.state = this.state || this.blankState();
                    var run = this.state.run || (this.state.run = {});
                    if (payload.status !== undefined) run.status = str(payload.status);
                    if (payload.progress !== undefined) run.progress = payload.progress;
                    if (payload.startedAt !== undefined) run.startedAt = payload.startedAt;
                    if (payload.finishedAt !== undefined) run.finishedAt = payload.finishedAt;
                    if (payload.logs) run.logs = payload.logs;
                }
                this.renderOverview();
                if (this.tab === 'jobs') this.renderPanel('jobs', false);
            }
        },

        dispatch: async function (action, payload, okMsg, quiet) {
            var api = window.electronAPI;
            if (!api || typeof api.autopilotAction !== 'function') {
                var m = 'Autopilot actions are unavailable. Please use the desktop app.';
                this.showBanner(m); toast('error', m); return null;
            }
            var res;
            try {
                res = await api.autopilotAction(action, payload || {});
            } catch (e) {
                var msg = 'Action failed (' + action + '): ' + (e && e.message ? e.message : 'unknown error');
                this.showBanner(msg); toast('error', msg); return null;
            }
            if (!res || res.ok === false) {
                var err = (res && res.error) || (res && res.message) || 'Could not complete "' + action + '".';
                this.showBanner(str(err)); toast('error', str(err));
                return res;
            }
            if (res.state && typeof res.state === 'object') this.state = res.state;
            this.hideBanner();
            if (!quiet) toast('success', okMsg || (action.replace(/-/g, ' ') + ' completed'));
            this.renderAll(true);
            return res;
        },

        showBanner: function (message, success) {
            var b = byId('ap-banner');
            if (!b) return;
            b.textContent = str(message);
            b.classList.toggle('ap-success', !!success);
            b.classList.remove('hidden');
        },
        hideBanner: function () {
            var b = byId('ap-banner');
            if (b) b.classList.add('hidden');
        },
        confirm: function (message, onOk) {
            this._confirmCallback = onOk;
            var m = byId('ap-confirm-message');
            if (m) m.textContent = str(message);
            var modal = byId('ap-confirm-modal');
            if (modal) modal.classList.remove('hidden');
        },
        closeConfirm: function () {
            this._confirmCallback = null;
            var modal = byId('ap-confirm-modal');
            if (modal) modal.classList.add('hidden');
        },

        currentChannel: function () {
            var channels = allChannels(this.state);
            if (!channels.length) return null;
            for (var i = 0; i < channels.length; i++) {
                if (str(channels[i].id) === str(this.selectedId)) return channels[i];
            }
            return channels[0];
        },
        channelName: function (id) {
            var channels = allChannels(this.state);
            for (var i = 0; i < channels.length; i++) {
                if (str(channels[i].id) === str(id)) return itemLabel(channels[i], i);
            }
            return '—';
        },

        setTab: function (key) {
            var valid = TABS.some(function (t) { return t[0] === key; });
            if (!valid) return;
            this.tab = key;
            var self = this;
            document.querySelectorAll('#ap-tabs [data-ap-tab]').forEach(function (b) {
                b.classList.toggle('active', b.getAttribute('data-ap-tab') === key);
            });
            document.querySelectorAll('.ap-panel').forEach(function (p) {
                p.classList.toggle('is-active', p.getAttribute('data-ap-panel') === key);
            });
            this.renderPanel(key, false);
            icons();
        },

        renderAll: function (force) {
            if (!this.state) return;
            this.renderOverview();
            this.renderChannelSelect();
            for (var i = 0; i < TABS.length; i++) this.renderPanel(TABS[i][0], !!force);
            icons();
        },

        renderOverview: function () {
            var s = this.state || this.blankState();
            var run = s.run || {};
            var status = str(run.status || 'idle');
            var statusEl = byId('ap-run-status');
            if (statusEl) statusEl.textContent = status;
            var set = function (id, text) { var e = byId(id); if (e) e.textContent = text; };
            set('ap-stat-channels', String(arr(s.channels).length));
            set('ap-stat-ideas', String(arr(s.ideas).length));
            set('ap-stat-jobs', String(arr(s.jobs).length));
            set('ap-stat-run', status);
            var p = num(run.progress, 0);
            if (p > 0 && p <= 1) p = p * 100;
            p = Math.max(0, Math.min(100, p));
            var bar = byId('ap-progress');
            if (bar) bar.style.width = p + '%';
            var running = status === 'running';
            var start = byId('ap-run-start'), pause = byId('ap-run-pause'), resume = byId('ap-run-resume'), stop = byId('ap-run-stop');
            if (start) start.disabled = running;
            if (pause) pause.disabled = !running;
            if (resume) resume.disabled = status !== 'paused';
            if (stop) stop.disabled = status === 'idle' || status === 'stopped';
            this.renderLogs();
        },

        renderLogs: function () {
            var box = byId('ap-log');
            if (!box) return;
            var lines = this.logs.length ? this.logs : arr(this.state && this.state.run && this.state.run.logs).map(function (l) {
                return typeof l === 'object' ? { message: itemLabel(l, 0), time: (l && (l.time || l.createdAt)) || '' } : { message: str(l), time: '' };
            });
            if (!lines.length) {
                box.innerHTML = '<div class="ap-muted">No activity yet. Start a run to see live events here.</div>';
                return;
            }
            box.innerHTML = lines.slice(-80).map(function (l) {
                var t = '--:--:--';
                if (l.time) {
                    var d = new Date(l.time);
                    t = isNaN(d.getTime()) ? str(l.time).slice(0, 20) : d.toLocaleTimeString();
                }
                return `<div class="ap-log-line"><span class="ap-log-time">${esc(t)}</span>${esc(l.message === undefined ? l : l.message)}</div>`;
            }).join('');
            box.scrollTop = box.scrollHeight;
        },

        renderChannelSelect: function () {
            var sel = byId('ap-channel-select');
            if (!sel) return;
            var self = this;
            var channels = allChannels(this.state);
            var exists = channels.some(function (c) { return str(c.id) === str(self.selectedId); });
            if (!exists) this.selectedId = channels.length ? str(channels[0].id) : '';
            sel.innerHTML = channels.length
                ? channels.map(function (c, i) {
                    var label = itemLabel(c, i);
                    if (c.parentId) label = self.channelName(c.parentId) + ' / ' + label;
                    return `<option value="${esc(c.id)}">${esc(label)}</option>`;
                }).join('')
                : '<option value="">No channels yet</option>';
            if (this.selectedId) sel.value = this.selectedId;
        },

        renderPanel: function (key, force) {
            var body = byId('ap-body-' + key);
            if (!body || !this.state) return;
            if (!force && this.formDirty[key]) return;
            var fn = R[key];
            body.innerHTML = fn ? fn.call(this) : empty('This section is not available.');
        },

        updatePreview: function (which) {
            if (which === 'template') {
                var t = byId('ap-preview-template-title'), m = byId('ap-preview-template-meta');
                if (t) t.textContent = val('ap-tpl-hook') || val('ap-tpl-structure') || 'Your script hook appears here';
                if (m) m.textContent = [val('ap-tpl-tone'), val('ap-tpl-length') + 's', val('ap-tpl-cta')].filter(Boolean).join(' · ');
            } else if (which === 'metadata') {
                var mt = byId('ap-preview-meta-title'), md = byId('ap-preview-meta-desc'), mk = byId('ap-preview-meta-tags');
                if (mt) mt.textContent = val('ap-meta-title') || 'Video title pattern';
                if (md) md.textContent = val('ap-meta-desc') || 'Description template';
                if (mk) mk.textContent = val('ap-meta-tags') || 'tags';
            } else if (which === 'thumbnails') {
                var h = byId('ap-preview-thumb-headline'), sub = byId('ap-preview-thumb-sub'), pal = byId('ap-preview-thumb');
                if (h) h.textContent = val('ap-thumb-headline') || 'BIG HEADLINE';
                if (sub) sub.textContent = val('ap-thumb-subline') || 'supporting line';
                if (pal) pal.style.background = (PALETTES[this.paletteIndex] || '').indexOf('Lime') === 0
                    ? 'linear-gradient(135deg,#1F2126,#0F1013)'
                    : 'linear-gradient(135deg,#25272D,#101216)';
            }
        },

        renderTestResults: function () {
            var box = byId('ap-test-results');
            if (!box) return;
            if (!this.testResults || !this.testResults.length) {
                box.innerHTML = '<div class="ap-muted">No tests run yet.</div>';
                return;
            }
            box.innerHTML = this.testResults.map(function (r) {
                var ok = r && (r.ok === true || r.ok === 'ok');
                return `<div class="ap-check-row" style="cursor:default"><span class="badge" style="border:1px solid var(--border); color:${ok ? 'var(--primary)' : '#FCA5A5'}">${ok ? 'PASS' : 'FAIL'}</span><div><div class="ap-check-title">${esc(itemLabel(r, 0))}</div><div class="ap-check-meta">${esc(itemMeta(r) || (r && r.message) || '')}</div></div></div>`;
            }).join('');
        },

        onClick: function (e) {
            var t = e.target;
            if (!t || !t.closest) return;
            var tab = t.closest('[data-ap-tab]');
            if (tab) { this.setTab(tab.getAttribute('data-ap-tab')); return; }
            var runBtns = { 'ap-run-start': 'run-start', 'ap-run-pause': 'run-pause', 'ap-run-resume': 'run-resume', 'ap-run-stop': 'run-stop' };
            for (var id in runBtns) {
                if (runBtns.hasOwnProperty(id) && t.closest('#' + id)) { this.handleAction(runBtns[id], null); return; }
            }
            var actionEl = t.closest('[data-ap-action]');
            if (actionEl && actionEl.tagName === 'BUTTON') {
                e.preventDefault();
                this.handleAction(actionEl.getAttribute('data-ap-action'), actionEl);
            }
        },

        onChange: function (e) {
            var t = e.target;
            if (!t) return;
            if (t.id === 'ap-channel-select') {
                this.selectedId = str(t.value);
                this.formDirty = {};
                this.brandResults = {};
                this.pickedBrand = '';
                this.historyData = null;
                this.dailyData = null;
                this.renderAll(true);
                return;
            }
            if (t.hasAttribute && t.hasAttribute('data-ap-action')) {
                this.handleAction(t.getAttribute('data-ap-action'), t);
            }
        },

        onInput: function (e) {
            var t = e.target;
            if (!t || !t.id || t.id.indexOf('ap-') !== 0) return;
            var panel = t.closest('[data-ap-panel]');
            if (panel) this.formDirty[panel.getAttribute('data-ap-panel')] = true;
            if (this.tab === 'template' && t.id.indexOf('ap-tpl-') === 0) this.updatePreview('template');
            if (this.tab === 'metadata' && t.id.indexOf('ap-meta-') === 0) this.updatePreview('metadata');
            if (this.tab === 'thumbnails' && t.id.indexOf('ap-thumb-') === 0) this.updatePreview('thumbnails');
        },

        handleAction: async function (name, elm) {
            var c = this.currentChannel();
            var cid = c ? str(c.id) : '';
            var self = this;
            switch (name) {
                case 'channel-select': {
                    if (!elm) return;
                    var selectId = elm.getAttribute('data-id');
                    if (!selectId) return;
                    this.selectedId = selectId;
                    this.formDirty = {};
                    this.brandResults = {};
                    this.pickedBrand = '';
                    this.historyData = null;
                    this.dailyData = null;
                    this.renderAll(true);
                    break;
                }
                case 'channel-add': {
                    var source = val('ap-add-source').trim();
                    if (!source) { toast('error', 'Enter a channel URL or handle first.'); return; }
                    if (!validChannelSource(source)) { toast('error', 'Use an https URL, an @handle, or a plain channel id.'); return; }
                    await this.dispatch('channels-add', {
                        source: source,
                        scope: val('ap-add-scope') || 'latest30',
                        transcriptLimit: num(val('ap-add-limit'), 30),
                        voice: val('ap-add-voice').trim(),
                        auto: checked('ap-add-auto')
                    }, 'Channel added.');
                    break;
                }
                case 'channel-research':
                case 'channel-research-force': {
                    var id = elm ? elm.getAttribute('data-id') : cid;
                    if (!id) return;
                    await this.dispatch('channels-research', { id: id, force: name === 'channel-research-force' }, 'Research started.');
                    break;
                }
                case 'channel-auto': {
                    if (!elm) return;
                    await this.dispatch('channels-update', { id: elm.getAttribute('data-id'), patch: { auto: !!elm.checked } }, 'Channel updated.');
                    break;
                }
                case 'channel-delete': {
                    if (!elm) return;
                    var delId = elm.getAttribute('data-id');
                    this.confirm('Remove this channel from Autopilot? Its saved research and ideas stay in local history.', function () {
                        self.dispatch('channels-delete', { id: delId }, 'Channel removed.');
                    });
                    break;
                }
                case 'transcripts-fetch':
                    if (!cid) return;
                    await this.dispatch('channels-research', { id: cid, force: true }, 'Transcript refresh started.');
                    break;
                case 'transcripts-all':
                case 'transcripts-none': {
                    document.querySelectorAll('.ap-transcript').forEach(function (x) { x.checked = name === 'transcripts-all'; });
                    break;
                }
                case 'transcripts-save': {
                    if (!cid) return;
                    var ids = [];
                    document.querySelectorAll('.ap-transcript:checked').forEach(function (x) { ids.push(x.value); });
                    await this.dispatch('transcripts-select', { id: cid, transcriptIds: ids, use: true }, 'Transcript selection saved.');
                    break;
                }
                case 'angles-suggest': {
                    if (!cid) return;
                    var kind = elm ? elm.getAttribute('data-kind') : 'micro';
                    await this.dispatch('angles-suggest', { id: cid, kind: kind, count: num(val('ap-angle-count'), 6) }, 'Angles suggested.');
                    break;
                }
                case 'niche-pick': {
                    if (!cid) return;
                    var chosen = document.querySelector('.ap-angle:checked');
                    var angleId = chosen ? chosen.value : '';
                    if (!angleId) { toast('error', 'Choose an angle first.'); return; }
                    await this.dispatch('niche-pick', { id: cid, angleId: angleId, createChild: checked('ap-niche-create-child') }, 'Niche selected.');
                    break;
                }
                case 'template-save': {
                    if (!cid) return;
                    await this.dispatch('template-save', { id: cid, patch: {
                        tone: val('ap-tpl-tone'), structure: val('ap-tpl-structure'), hook: val('ap-tpl-hook'),
                        cta: val('ap-tpl-cta'), length: num(val('ap-tpl-length'), 60), notes: val('ap-tpl-notes')
                    } }, 'Script template saved.');
                    break;
                }
                case 'ideas-generate': {
                    if (!cid) return;
                    await this.dispatch('ideas-generate', { id: cid, count: num(val('ap-ideas-count'), 8) }, 'Ideas generated.');
                    break;
                }
                case 'idea-add': {
                    if (!cid) return;
                    var title = val('ap-idea-title').trim();
                    if (!title) { toast('error', 'Give the idea a title.'); return; }
                    var ideas = arr(c && c.ideas).slice();
                    ideas.push({ id: 'local-' + Date.now(), channelId: cid, title: title, summary: val('ap-idea-summary').trim(), score: 0, status: 'new', source: 'manual', createdAt: new Date().toISOString() });
                    await this.dispatch('ideas-update', { id: cid, ideas: ideas }, 'Idea added.');
                    break;
                }
                case 'idea-status':
                case 'idea-approve':
                case 'idea-archive':
                case 'idea-delete': {
                    if (!cid || !elm) return;
                    var targetId = elm.getAttribute('data-id');
                    var updated = arr(c && c.ideas).map(function (idea) {
                        if (str(idea && idea.id) !== str(targetId)) return idea;
                        if (name === 'idea-delete') return null;
                        var copy = Object.assign({}, idea);
                        copy.status = name === 'idea-approve' ? 'approved' : (name === 'idea-archive' ? 'archived' : elm.value);
                        return copy;
                    }).filter(Boolean);
                    await this.dispatch('ideas-update', { id: cid, ideas: updated }, name === 'idea-delete' ? 'Idea removed.' : 'Idea updated.');
                    break;
                }
                case 'metadata-save': {
                    if (!cid) return;
                    await this.dispatch('metadata-save', { id: cid, patch: {
                        title: val('ap-meta-title'), description: val('ap-meta-desc'), tags: val('ap-meta-tags'),
                        category: val('ap-meta-category'), language: val('ap-meta-language'), cta: val('ap-meta-cta')
                    } }, 'Metadata saved.');
                    break;
                }
                case 'thumbnails-save': {
                    if (!cid) return;
                    await this.dispatch('thumbnails-save', { id: cid, patch: {
                        style: val('ap-thumb-style'), palette: val('ap-thumb-palette'), headline: val('ap-thumb-headline'),
                        subline: val('ap-thumb-subline'), layout: val('ap-thumb-layout'), logo: val('ap-thumb-logo')
                    } }, 'Thumbnail template saved.');
                    break;
                }
                case 'palette-cycle': {
                    this.paletteIndex = (this.paletteIndex + 1) % PALETTES.length;
                    var pf = byId('ap-thumb-palette');
                    if (pf) { pf.value = PALETTES[this.paletteIndex]; this.formDirty.thumbnails = true; }
                    this.updatePreview('thumbnails');
                    break;
                }
                case 'brand-generate': {
                    if (!cid || !elm) return;
                    var step = elm.getAttribute('data-step') || 'name';
                    var res = await this.dispatch('brand-generate', {
                        id: cid, step: step, count: num(val('ap-brand-count'), 6), styleId: val('ap-brand-style')
                    }, null, true);
                    if (res) {
                        var found = res.names || res.name || res.best || res.text || res.result || [];
                        this.brandResults[step] = Array.isArray(found) ? found : [found];
                        this.renderPanel('channels', true);
                        icons();
                    }
                    break;
                }
                case 'brand-pick': {
                    if (!elm) return;
                    this.pickedBrand = elm.getAttribute('data-value') || '';
                    document.querySelectorAll('.ap-candidate').forEach(function (x) { x.classList.toggle('is-selected', x === elm); });
                    var draft = byId('ap-brand-draft');
                    if (draft) draft.value = this.pickedBrand;
                    break;
                }
                case 'brand-create': {
                    if (!cid) return;
                    var names = [];
                    document.querySelectorAll('.ap-candidate.is-selected').forEach(function (x) { names.push(x.getAttribute('data-value')); });
                    if (!names.length) names = arr(this.brandResults.name).map(function (n) { return typeof n === 'object' ? itemLabel(n, 0) : str(n); });
                    await this.dispatch('brand-create', {
                        id: cid, draft: val('ap-brand-draft').trim() || this.pickedBrand || names[0] || '',
                        howMany: num(val('ap-brand-howmany'), 1), names: names, styleId: val('ap-brand-style')
                    }, 'Channel created.');
                    break;
                }
                case 'schedule-save': {
                    if (!cid) return;
                    await this.dispatch('channels-update', { id: cid, patch: { schedule: {
                        timezone: val('ap-sched-timezone'),
                        days: val('ap-sched-days').split(',').map(function (x) { return x.trim(); }).filter(Boolean),
                        times: val('ap-sched-times').split(',').map(function (x) { return x.trim(); }).filter(Boolean),
                        videosPerDay: num(val('ap-sched-perday'), 1)
                    } } }, 'Schedule saved.');
                    break;
                }
                case 'settings-save': {
                    var timezone = val('ap-set-timezone') || 'UTC';
                    await this.dispatch('settings-update', { patch: {
                        enabled: checked('ap-set-enabled'),
                        parallelism: num(val('ap-set-parallelism'), 3),
                        publishing: { enabled: checked('ap-set-publish') },
                        settings: { timezone: timezone }
                    } }, 'Settings saved.');
                    break;
                }
                case 'test-all': {
                    var res2 = await this.dispatch('test-all', cid ? { id: cid } : {}, null, true);
                    if (res2) {
                        this.testResults = arr(res2.results);
                        this.renderPanel('settings', true);
                        this.renderTestResults();
                        toast('success', 'Tests finished.');
                    }
                    break;
                }
                case 'export-channel': {
                    if (!cid) { toast('error', 'Select a channel first.'); return; }
                    var res3 = await this.dispatch('export-channel', { id: cid }, null, true);
                    if (res3 && res3.path) toast('success', 'Channel exported to ' + res3.path);
                    break;
                }
                case 'jobs-filter':
                    if (elm) { this.jobsFilter = elm.value; this.renderPanel('jobs', true); icons(); }
                    break;
                case 'jobs-refresh':
                case 'publishing-refresh':
                    await this.load();
                    break;
                case 'open-youtube':
                    if (typeof window.showView === 'function') window.showView('youtube');
                    break;
                case 'history-load': {
                    var res4 = await this.dispatch('run-history', { limit: num(val('ap-history-limit'), 25) }, null, true);
                    if (res4) {
                        this.historyData = arr(res4.history || res4.items || res4.runs || res4.rows || []);
                        this.renderPanel('history', true);
                    }
                    break;
                }
                case 'daily-load': {
                    var res5 = await this.dispatch('daily-history', { date: val('ap-daily-date') || todayISO() }, null, true);
                    if (res5) {
                        this.dailyData = arr(res5.daily || res5.items || res5.rows || res5.history || []);
                        this.renderPanel('daily', true);
                    }
                    break;
                }
                case 'run-start': {
                    var payload = {};
                    if (this.selectedId) payload.channelIds = [this.selectedId];
                    await this.dispatch('run-start', payload, 'Autopilot run started.');
                    break;
                }
                case 'run-pause':
                case 'run-resume':
                case 'run-stop':
                    await this.dispatch('run-control', { action: name.slice(4) }, 'Run ' + name.slice(4) + ' requested.');
                    break;
            }
        }
    };

    var R = {
        research: function () {
            var c = this.currentChannel();
            var channels = arr(this.state.channels);
            var html = note('Add a channel by URL or handle, then research it to collect videos for the pipeline.');
            html += `<div class="ap-grid ap-grid-2">${field('Channel URL or handle', input('ap-add-source', 'text', '', 'placeholder="https://youtube.com/@channel or @handle"'))}${field('Scope', select('ap-add-scope', [['latest30', 'Latest 30 videos'], ['all', 'All videos']], 'latest30'))}${field('Transcript limit', input('ap-add-limit', 'number', 30, 'min="1" max="500"'))}${field('Voice', input('ap-add-voice', 'text', '', 'placeholder="Preferred voice id"'))}</div>`;
            html += `<div class="ap-actions">${checkbox('ap-add-auto', true, 'Auto-run this channel')}${btn('channel-add', '<i data-lucide="plus" class="icon-xs"></i> Add channel', 'btn btn-primary btn-sm')}</div>`;
            html += heading('Channels (' + channels.length + ')');
            if (!channels.length) html += empty('No channels yet. Add one above to begin.');
            else html += table(['Channel', 'Handle / URL', 'Status', 'Research', 'Auto', 'Actions'], channels.map(function (ch, i) {
                var id = esc(ch.id);
                return `<tr><td><strong>${esc(itemLabel(ch, i))}</strong></td><td>${esc(ch.handle || ch.url || '—')}</td><td><span class="badge" style="border:1px solid var(--border)">${esc(ch.status || 'idle')}</span></td><td>${arr(ch.research).length}</td><td><input type="checkbox" data-ap-action="channel-auto" data-id="${id}"${ch.auto ? ' checked' : ''} /></td><td>${channelActions(ch)}</td></tr>`;
            }));
            html += heading('Research for current channel');
            if (!c) html += empty('Select or add a channel to see its research.');
            else if (!arr(c.research).length) html += empty('No research items yet. Run research on this channel.');
            else html += `<div class="ap-check-list">${arr(c.research).map(function (r, i) { return `<div class="ap-check-row" style="cursor:default"><div><div class="ap-check-title">${esc(itemLabel(r, i))}</div><div class="ap-check-meta">${esc(itemMeta(r))}</div></div></div>`; }).join('')}</div>`;
            return html;
        },

        transcripts: function () {
            var c = this.currentChannel();
            var html = note('Select the transcripts the Autopilot is allowed to learn from. Research collects transcripts from the channel.');
            if (!c) return html + empty('Add a channel in Research first.');
            var list = arr(c.transcripts);
            var selected = arr(c.selectedTranscripts).map(str);
            html += `<div class="ap-actions">${btn('transcripts-fetch', '<i data-lucide="refresh-cw" class="icon-xs"></i> Fetch transcripts')}${btn('transcripts-all', 'Select all')}${btn('transcripts-none', 'Clear')}<span class="ap-muted">${selected.length} of ${list.length} selected</span>${btn('transcripts-save', 'Save selection', 'btn btn-primary btn-sm')}</div>`;
            if (!list.length) html += empty('No transcripts found. Fetch them from the Research tab or run a forced research.');
            else html += `<div class="ap-check-list">${list.map(function (t, i) {
                var id = itemId(t, i);
                return `<label class="ap-check-row"><input type="checkbox" class="ap-transcript" value="${esc(id)}"${selected.indexOf(id) >= 0 ? ' checked' : ''} /><div><div class="ap-check-title">${esc(itemLabel(t, i))}</div><div class="ap-check-meta">${esc(itemMeta(t))}</div></div></label>`;
            }).join('')}</div>`;
            return html;
        },

        niche: function () {
            var c = this.currentChannel();
            var html = note('Suggest micro-niches or bends from the selected transcripts, then lock one in as the channel niche.');
            if (!c) return html + empty('Add a channel in Research first.');
            var angles = arr(c.angles);
            html += `<div class="ap-actions">${field('Angle count', input('ap-angle-count', 'number', 6, 'min="1" max="20"'))}${btn('angles-suggest', 'Micro niches', 'btn btn-ghost btn-sm', 'data-kind="micro"')}${btn('angles-suggest', 'Bends', 'btn btn-ghost btn-sm', 'data-kind="bend"')}${btn('angles-suggest', 'Same-niche angles', 'btn btn-ghost btn-sm', 'data-kind="same"')}</div>`;
            html += heading('Suggested angles');
            if (!angles.length) html += empty('No angles yet. Suggest some from the selected transcripts.');
            else html += `<div class="ap-check-list">${angles.map(function (a, i) {
                var id = itemId(a, i);
                return `<label class="ap-check-row"><input type="radio" name="ap-angle" class="ap-angle" value="${esc(id)}"${i === 0 ? ' checked' : ''} /><div><div class="ap-check-title">${esc(itemLabel(a, i))}</div><div class="ap-check-meta">${esc(itemMeta(a))}</div></div></label>`;
            }).join('')}</div>`;
            html += `<div class="ap-actions">${checkbox('ap-niche-create-child', false, 'Create a child channel for this niche')}${btn('niche-pick', 'Use selected angle', 'btn btn-primary btn-sm')}</div>`;
            html += heading('Current niche');
            html += c.niche ? `<dl class="ap-kv"><dt>Angle</dt><dd>${esc(typeof c.niche === 'object' ? itemLabel(c.niche, 0) : c.niche)}</dd><dt>Details</dt><dd>${esc(itemMeta(c.niche) || '—')}</dd></dl>` : empty('No niche chosen yet.');
            html += heading('Child channels');
            var children = arr(c.children);
            if (!children.length) html += empty('No child channels yet.');
            else html += table(['Child channel', 'Niche', 'Status', 'Actions'], children.map(function (ch, i) {
                return `<tr><td>${esc(itemLabel(ch, i))}</td><td>${esc(itemMeta(ch) || '—')}</td><td>${esc(ch.status || 'idle')}</td><td>${channelActions(ch)}</td></tr>`;
            }));
            return html;
        },

        template: function () {
            var c = this.currentChannel();
            var t = (c && c.template) || {};
            var html = note('Define how Autopilot writes scripts for this channel. The preview updates as you type.');
            if (!c) return html + empty('Add a channel in Research first.');
            html += `<div class="ap-grid ap-grid-2">${field('Tone', select('ap-tpl-tone', [['conversational', 'Conversational'], ['educational', 'Educational'], ['dramatic', 'Dramatic'], ['minimal', 'Minimal']], t.tone || 'conversational'))}${field('Structure', input('ap-tpl-structure', 'text', t.structure || 'hook → problem → payoff → CTA'))}${field('Hook', input('ap-tpl-hook', 'text', t.hook || ''))}${field('Call to action', input('ap-tpl-cta', 'text', t.cta || ''))}${field('Target length (seconds)', input('ap-tpl-length', 'number', num(t.length, 60), 'min="15" max="1800"'))}</div>`;
            html += field('Notes for the writer', textarea('ap-tpl-notes', t.notes || '', 4));
            html += `<div class="ap-actions">${btn('template-save', '<i data-lucide="save" class="icon-xs"></i> Save template', 'btn btn-primary btn-sm')}</div>`;
            html += heading('Preview');
            html += `<div class="ap-preview"><div class="ap-preview-title" id="ap-preview-template-title"></div><div class="ap-preview-sub" id="ap-preview-template-meta"></div></div>`;
            setTimeout(function () { selfPreview('template'); }, 0);
            return html;
        },

        ideas: function () {
            var c = this.currentChannel();
            var html = note('Generate ideas from the chosen niche, then approve the ones Autopilot should turn into videos.');
            if (!c) return html + empty('Add a channel in Research first.');
            var ideas = arr(c.ideas);
            html += `<div class="ap-actions">${field('How many', input('ap-ideas-count', 'number', 8, 'min="1" max="50"'))}${btn('ideas-generate', '<i data-lucide="sparkles" class="icon-xs"></i> Generate ideas', 'btn btn-ghost btn-sm')}</div>`;
            html += `<div class="ap-grid ap-grid-2">${field('New idea title', input('ap-idea-title', 'text', '', 'placeholder="Add an idea manually"'))}${field('Summary', input('ap-idea-summary', 'text', ''))}</div>`;
            html += `<div class="ap-actions">${btn('idea-add', 'Add idea', 'btn btn-ghost btn-sm')}</div>`;
            if (!ideas.length) html += empty('No ideas yet. Generate a batch or add one manually.');
            else html += table(['Title', 'Score', 'Status', 'Source', 'Summary', 'Actions'], ideas.map(function (idea, i) {
                var id = esc(itemId(idea, i));
                var status = str(idea.status || 'new');
                var opts = [['new', 'New'], ['approved', 'Approved'], ['used', 'Used'], ['archived', 'Archived']].map(function (o) {
                    return `<option value="${o[0]}"${o[0] === status ? ' selected' : ''}>${o[1]}</option>`;
                }).join('');
                return `<tr><td><strong>${esc(itemLabel(idea, i))}</strong></td><td>${esc(num(idea.score, 0))}</td><td><select class="form-select form-select-sm" data-ap-action="idea-status" data-id="${id}">${opts}</select></td><td>${esc(idea.source || '—')}</td><td>${esc(itemMeta(idea) || '—')}</td><td><div class="ap-actions">${btn('idea-approve', 'Approve', 'btn btn-ghost btn-sm', 'data-id="' + id + '"')}${btn('idea-archive', 'Archive', 'btn btn-ghost btn-sm', 'data-id="' + id + '"')}${btn('idea-delete', 'Delete', 'btn btn-ghost btn-sm', 'data-id="' + id + '"')}</div></td></tr>`;
            }));
            return html;
        },

        metadata: function () {
            var c = this.currentChannel();
            var m = (c && c.metadata) || {};
            var html = note('Titles, descriptions and tags Autopilot uses when it publishes a video.');
            if (!c) return html + empty('Add a channel in Research first.');
            html += `<div class="ap-grid ap-grid-2">${field('Title pattern', input('ap-meta-title', 'text', m.title || ''))}${field('Category', input('ap-meta-category', 'text', m.category || ''))}${field('Language', input('ap-meta-language', 'text', m.language || 'English'))}${field('CTA line', input('ap-meta-cta', 'text', m.cta || ''))}${field('Tags (comma separated)', input('ap-meta-tags', 'text', Array.isArray(m.tags) ? m.tags.join(', ') : (m.tags || '')))}</div>`;
            html += field('Description template', textarea('ap-meta-desc', m.description || '', 5));
            html += `<div class="ap-actions">${btn('metadata-save', '<i data-lucide="save" class="icon-xs"></i> Save metadata', 'btn btn-primary btn-sm')}</div>`;
            html += heading('Preview');
            html += `<div class="ap-preview"><div class="ap-preview-title" id="ap-preview-meta-title"></div><div class="ap-preview-sub" id="ap-preview-meta-desc"></div><div class="ap-preview-sub" id="ap-preview-meta-tags"></div></div>`;
            setTimeout(function () { selfPreview('metadata'); }, 0);
            return html;
        },

        thumbnails: function () {
            var c = this.currentChannel();
            var t = (c && c.thumbnails) || {};
            var html = note('A reusable thumbnail recipe for this channel. The preview is a text mock-up, not a rendered image.');
            if (!c) return html + empty('Add a channel in Research first.');
            html += `<div class="ap-grid ap-grid-2">${field('Style', select('ap-thumb-style', [['bold', 'Bold'], ['clean', 'Clean'], ['editorial', 'Editorial'], ['contrast', 'High contrast']], t.style || 'bold'))}${field('Palette', input('ap-thumb-palette', 'text', t.palette || PALETTES[this.paletteIndex]))}${field('Headline', input('ap-thumb-headline', 'text', t.headline || ''))}${field('Supporting line', input('ap-thumb-subline', 'text', t.subline || ''))}${field('Layout', select('ap-thumb-layout', [['left', 'Text left'], ['center', 'Centered'], ['right', 'Text right']], t.layout || 'left'))}${field('Logo text', input('ap-thumb-logo', 'text', t.logo || 'VidPulse'))}</div>`;
            html += `<div class="ap-actions">${btn('thumbnails-save', '<i data-lucide="save" class="icon-xs"></i> Save template', 'btn btn-primary btn-sm')}${btn('palette-cycle', 'Suggest palette', 'btn btn-ghost btn-sm')}</div>`;
            html += heading('Preview');
            html += `<div class="ap-preview" id="ap-preview-thumb"><div class="ap-preview-title" id="ap-preview-thumb-headline"></div><div class="ap-preview-sub" id="ap-preview-thumb-sub"></div></div>`;
            setTimeout(function () { selfPreview('thumbnails'); }, 0);
            return html;
        },

        channels: function () {
            var c = this.currentChannel();
            var html = note('Generate a brand for the selected niche, then create child channels from the best candidates.');
            if (!c) return html + empty('Add a channel in Research first.');
            html += `<div class="ap-actions">${field('Candidates', input('ap-brand-count', 'number', 6, 'min="1" max="20"'))}${field('Style', select('ap-brand-style', [['modern', 'Modern'], ['minimal', 'Minimal'], ['bold', 'Bold'], ['story', 'Story-driven']], 'modern'))}${btn('brand-generate', 'Brand name', 'btn btn-ghost btn-sm', 'data-step="name"')}${btn('brand-generate', 'Description', 'btn btn-ghost btn-sm', 'data-step="description"')}${btn('brand-generate', 'Logo ideas', 'btn btn-ghost btn-sm', 'data-step="logo"')}${btn('brand-generate', 'Banner ideas', 'btn btn-ghost btn-sm', 'data-step="banner"')}</div>`;
            html += heading('Generated candidates');
            html += '<div class="ap-candidates">';
            var any = false;
            ['name', 'description', 'logo', 'banner'].forEach(function (step) {
                arr(selfBrandResults(step)).slice(0, 12).forEach(function (item) {
                    any = true;
                    var text = typeof item === 'object' ? itemLabel(item, 0) : str(item);
                    html += `<button type="button" class="ap-candidate${text === this.pickedBrand ? ' is-selected' : ''}" data-ap-action="brand-pick" data-value="${esc(text)}">${esc(text)}</button>`;
                }, this);
            }, this);
            html += '</div>';
            if (!any) html += empty('No brand candidates yet. Generate a name or description above.');
            html += `<div class="ap-grid ap-grid-2">${field('Brand draft', input('ap-brand-draft', 'text', this.pickedBrand))}${field('Channels to create', input('ap-brand-howmany', 'number', 1, 'min="1" max="20"'))}</div>`;
            html += `<div class="ap-actions">${btn('brand-create', '<i data-lucide="plus" class="icon-xs"></i> Create channel(s)', 'btn btn-primary btn-sm')}</div>`;
            html += heading('Existing child channels');
            var children = arr(c.children);
            if (!children.length) html += empty('This channel has no child channels yet.');
            else html += table(['Name', 'Details', 'Status', 'Actions'], children.map(function (ch, i) {
                return `<tr><td>${esc(itemLabel(ch, i))}</td><td>${esc(itemMeta(ch) || '—')}</td><td>${esc(ch.status || 'idle')}</td><td>${channelActions(ch)}</td></tr>`;
            }));
            return html;
        },

        jobs: function () {
            var jobs = arr(this.state.jobs);
            var self = this;
            var filtered = jobs.filter(function (j) {
                if (self.jobsFilter === 'all') return true;
                if (self.jobsFilter === 'active') return !['done', 'completed', 'failed', 'error', 'cancelled'].includes(str(j.status).toLowerCase());
                return str(j.status).toLowerCase().indexOf(self.jobsFilter) >= 0;
            });
            var html = note('Videos currently generated by Autopilot. Start or stop the run from the overview above.');
            html += `<div class="ap-actions">${field('Filter', select('ap-jobs-filter', [['all', 'All jobs'], ['active', 'Active'], ['failed', 'Failed'], ['done', 'Done']], this.jobsFilter, 'data-ap-action="jobs-filter"'))}${btn('jobs-refresh', '<i data-lucide="refresh-cw" class="icon-xs"></i> Refresh', 'btn btn-ghost btn-sm')}</div>`;
            if (!filtered.length) html += empty(jobs.length ? 'No jobs match this filter.' : 'No jobs yet. Start an Autopilot run to create one.');
            else html += table(['Job', 'Channel', 'Title', 'Status', 'Stage', 'Error', 'Created'], filtered.slice(0, 100).map(function (j, i) {
                return `<tr><td>${esc(itemId(j, i))}</td><td>${esc(self.channelName(j.channelId))}</td><td>${esc(itemLabel(j, i))}</td><td><span class="badge" style="border:1px solid var(--border)">${esc(j.status || 'queued')}</span></td><td>${esc(j.stage || '—')}</td><td>${esc(j.error || '—')}</td><td>${esc(dateText(j.createdAt))}</td></tr>`;
            }));
            return html;
        },

        publishing: function () {
            var pub = this.state.publishing || {};
            var queue = arr(pub.queue);
            var calendar = arr(pub.calendar);
            var html = note('Autopilot publishing overview. Accounts, uploads and scheduling live in the YouTube Publishing pane.');
            html += `<div class="ap-stats"><div class="ap-stat"><span class="ap-stat-label">Publishing</span><span class="ap-stat-value">${pub.enabled ? 'on' : 'off'}</span></div><div class="ap-stat"><span class="ap-stat-label">Destinations</span><span class="ap-stat-value">${arr(pub.destinations).length}</span></div><div class="ap-stat"><span class="ap-stat-label">Queue</span><span class="ap-stat-value">${queue.length}</span></div><div class="ap-stat"><span class="ap-stat-label">Calendar</span><span class="ap-stat-value">${calendar.length}</span></div></div>`;
            html += `<div class="ap-actions">${btn('open-youtube', '<i data-lucide="youtube" class="icon-xs"></i> Open YouTube Publishing', 'btn btn-primary btn-sm')}${btn('publishing-refresh', '<i data-lucide="refresh-cw" class="icon-xs"></i> Refresh state', 'btn btn-ghost btn-sm')}</div>`;
            html += heading('Publishing queue');
            if (!queue.length) html += empty('The publishing queue is empty.');
            else html += table(['Video', 'Destination', 'State', 'Progress', 'Scheduled', 'Result'], queue.slice(0, 50).map(function (q, i) {
                return `<tr><td>${esc(itemLabel(q, i))}</td><td>${esc(q.destinationId || '—')}</td><td>${esc(q.state || 'queued')}</td><td>${esc(num(q.progress, 0))}%</td><td>${esc(dateText(q.scheduledAt))}</td><td>${esc(q.youtubeUrl || q.error || '—')}</td></tr>`;
            }));
            html += heading('Calendar');
            if (!calendar.length) html += empty('Nothing scheduled yet.');
            else html += `<div class="ap-check-list">${calendar.slice(0, 50).map(function (x, i) { return `<div class="ap-check-row" style="cursor:default"><div><div class="ap-check-title">${esc(itemLabel(x, i))}</div><div class="ap-check-meta">${esc(itemMeta(x) || dateText(x && x.scheduledAt))}</div></div></div>`; }).join('')}</div>`;
            return html;
        },

        history: function () {
            var data = this.historyData || arr(this.state.history);
            var html = note('A record of previous Autopilot runs stored on this device.');
            html += `<div class="ap-actions">${field('Rows', select('ap-history-limit', [['10', '10'], ['25', '25'], ['50', '50'], ['100', '100']], String(this.historyLimit)))}${btn('history-load', '<i data-lucide="history" class="icon-xs"></i> Load history', 'btn btn-ghost btn-sm')}</div>`;
            if (!data.length) html += empty('No runs recorded yet.');
            else html += table(['When', 'Status', 'Channel', 'Videos', 'Details'], data.slice(0, 100).map(function (h, i) {
                return `<tr><td>${esc(dateText(h && (h.finishedAt || h.startedAt || h.createdAt || h.date)))}</td><td>${esc(h && (h.status || 'done'))}</td><td>${esc(h && (h.channelName || h.channelId) || '—')}</td><td>${esc(h && (h.videos !== undefined ? h.videos : (h.count !== undefined ? h.count : '—')))}</td><td>${esc(itemMeta(h) || itemLabel(h, i))}</td></tr>`;
            }));
            return html;
        },

        daily: function () {
            var data = this.dailyData || arr(this.state.daily);
            var html = note('Daily roll-up of ideas, videos and runs.');
            html += `<div class="ap-actions">${field('Date', input('ap-daily-date', 'date', todayISO()))}${btn('daily-load', '<i data-lucide="calendar-days" class="icon-xs"></i> Load day', 'btn btn-ghost btn-sm')}</div>`;
            if (!data.length) html += empty('No daily entry for this date.');
            else html += table(['Date', 'Ideas', 'Videos', 'Runs', 'Notes'], data.slice(0, 100).map(function (d, i) {
                return `<tr><td>${esc(d && (d.date || d.day) || itemLabel(d, i))}</td><td>${esc(d && (d.ideas !== undefined ? d.ideas : '—'))}</td><td>${esc(d && (d.videos !== undefined ? d.videos : '—'))}</td><td>${esc(d && (d.runs !== undefined ? d.runs : '—'))}</td><td>${esc(itemMeta(d) || '—')}</td></tr>`;
            }));
            return html;
        },

        settings: function () {
            var s = this.state.settings || {};
            var pub = this.state.publishing || {};
            var c = this.currentChannel();
            var sched = (c && c.schedule) || {};
            var tz = str(s.timezone || (typeof Intl !== 'undefined' && Intl.DateTimeFormat ? Intl.DateTimeFormat().resolvedOptions().timeZone : '') || 'UTC');
            var html = note('Global Autopilot behavior and the schedule for the selected channel.');
            html += `<div class="ap-grid ap-grid-2">${field('Autopilot', checkbox('ap-set-enabled', !!this.state.enabled, 'Enable scheduled runs'))}${field('Parallelism', input('ap-set-parallelism', 'number', num(this.state.parallelism, 3), 'min="1" max="10"'))}${field('Publishing', checkbox('ap-set-publish', !!pub.enabled, 'Allow publishing after a run'))}${field('Default timezone', input('ap-set-timezone', 'text', tz))}</div>`;
            html += `<div class="ap-actions">${btn('settings-save', '<i data-lucide="save" class="icon-xs"></i> Save settings', 'btn btn-primary btn-sm')}${btn('test-all', '<i data-lucide="plug" class="icon-xs"></i> Run connection tests', 'btn btn-ghost btn-sm')}${btn('export-channel', '<i data-lucide="download" class="icon-xs"></i> Export channel', 'btn btn-ghost btn-sm')}</div>`;
            html += heading('Connection tests');
            html += '<div class="ap-check-list" id="ap-test-results"><div class="ap-muted">No tests run yet.</div></div>';
            html += heading('Selected channel schedule');
            if (!c) html += empty('Add a channel in Research first.');
            else {
                html += `<div class="ap-grid ap-grid-2">${field('Timezone', input('ap-sched-timezone', 'text', sched.timezone || tz))}${field('Videos per day', input('ap-sched-perday', 'number', num(sched.videosPerDay, 1), 'min="1" max="20"'))}${field('Days (Mon,Tue,...)', input('ap-sched-days', 'text', arr(sched.days).join(', ')))}${field('Times (HH:MM,...)', input('ap-sched-times', 'text', arr(sched.times).join(', ')))}</div>`;
                html += `<div class="ap-actions">${btn('schedule-save', 'Save schedule', 'btn btn-ghost btn-sm')}</div>`;
            }
            return html;
        }
    };

    // Preview helpers are called after panel HTML is inserted.
    function selfPreview(which) { if (AP.tab === which) AP.updatePreview(which); }
    function selfBrandResults(step) { return AP.brandResults[step] || []; }

    window.AutopilotUI = AP;

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', function () { AP.init(); AP.setTab('research'); });
    } else {
        AP.init();
        AP.setTab('research');
    }
})();
