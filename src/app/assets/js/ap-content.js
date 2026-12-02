/* VidPulse - AP2 content panels: Video ideas, Metadata, Thumbnail Template.
 * ROUND 55 rebuild. Contract: window.AP2.ideas / .metadata / .thumbnails, each
 *   { render(state, helpers) -> HTML string, bind(root, helpers) -> void }
 * The shell owns each #ap2-panel-* element; this module only builds markup and
 * delegates events. Every mutation goes through helpers.action(name, payload).
 * Every control handled here carries data-ap2-local so the shell router cannot
 * dispatch it a second time. New visual classes are scoped ar-* only.
 */
(function () {
    'use strict';

    var AP2 = window.AP2 = window.AP2 || {};

    /* ------------------------------------------------------------------ *
     * Shared, dependency-free helpers
     * ------------------------------------------------------------------ */
    function esc(v) {
        if (v === null || v === undefined) return '';
        if (typeof window.escapeHtml === 'function') {
            try { return window.escapeHtml(v); } catch (e) { /* fall through */ }
        }
        return String(v).replace(/[&<>"']/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' }[c];
        });
    }
    function arr(v) { return Array.isArray(v) ? v : []; }
    function str(v) { return v === null || v === undefined ? '' : String(v); }
    function num(v, fallback) { var n = Number(v); return isFinite(n) ? n : (fallback || 0); }
    function isObj(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }
    function get(o, camel, snake, fallback) {
        if (!isObj(o)) return fallback;
        if (o[camel] !== undefined && o[camel] !== null) return o[camel];
        if (snake && o[snake] !== undefined && o[snake] !== null) return o[snake];
        return fallback;
    }
    function q(root, id) {
        if (!root || !root.querySelectorAll) return null;
        var nodes = root.querySelectorAll('[data-ap2-id]');
        for (var i = 0; i < nodes.length; i++) if (nodes[i].getAttribute('data-ap2-id') === str(id)) return nodes[i];
        return null;
    }
    function fieldVal(root, id) { var e = q(root, id); return e ? e.value : ''; }
    function toast(helpers, kind, msg) {
        var T = helpers && helpers.toast;
        if (T && typeof T[kind] === 'function') { try { T[kind](msg); } catch (e) {} }
    }
    function act(helpers, name, payload) {
        if (!helpers || typeof helpers.action !== 'function') {
            toast(helpers, 'error', 'Actions are unavailable in this view.');
            return Promise.resolve(null);
        }
        var out;
        try { out = helpers.action(name, payload || {}); }
        catch (e) { toast(helpers, 'error', (e && e.message) || 'Action failed.'); return Promise.resolve(null); }
        if (out && typeof out.then === 'function') {
            return out.catch(function (e) { toast(helpers, 'error', (e && e.message) || 'Action failed.'); return null; });
        }
        return Promise.resolve(out || null);
    }
    function icons() {
        try { if (window.lucide && typeof window.lucide.createIcons === 'function') window.lucide.createIcons(); } catch (e) {}
    }
    function ico(name) { return '<i data-lucide="' + esc(name) + '" aria-hidden="true"></i>'; }
    function note(msg) { return '<div class="ar-note ux-note">' + esc(msg) + '</div>'; }
    function heading(text) { return '<h4 class="ux-section-title ar-section-title">' + esc(text) + '</h4>'; }
    function fmtNum(v) {
        var n = num(v, 0);
        return Math.round(n * 10) / 10 === n ? String(n) : n.toFixed(1);
    }
    function hasValue(v) { var s = str(v).trim(); return !!s && s !== '-'; }

    // All buttons in this module have a local listener; the marker prevents
    // the shell from routing the same control again.
    function btn(name, label, cls, extra) {
        var c = cls || 'btn btn-ghost btn-sm';
        var ux = ' ux-btn' + (/\bbtn-primary\b/.test(c) ? ' ux-btn-primary'
            : /\bbtn-danger\b/.test(c) ? ' ux-btn-danger'
            : /\bbtn-ghost\b/.test(c) ? ' ux-btn-ghost' : ' ux-btn-secondary');
        return '<button type="button" data-ap2="' + esc(name) + '" data-ap2-local="1" class="ar-btn ' + esc(c + ux) + '" ' + (extra || '') + '>' + label + '</button>';
    }
    function chip(text, tone, title) {
        var cls = 'ar-chip ux-chip' + (tone === 'good' ? ' ar-chip-ok ux-chip-active'
            : tone === 'warn' ? ' ar-chip-warn ux-warn' : tone === 'bad' ? ' ar-chip-bad' : '');
        return '<span class="' + cls + '"' + (title ? ' title="' + esc(title) + '"' : '') + '>' + esc(text) + '</span>';
    }
    function pill(text, tone) { return chip(text, tone); }
    function input(id, type, value, extra, cls) {
        return '<input data-ap2-id="' + esc(id) + '" class="form-input ux-input' + (cls ? ' ' + esc(cls) : '') +
            '" type="' + esc(type) + '" value="' + esc(value === null || value === undefined ? '' : value) + '" ' + (extra || '') + ' />';
    }
    function textarea(id, value, rows, extra, cls) {
        return '<textarea data-ap2-id="' + esc(id) + '" class="form-input ux-textarea' + (cls ? ' ' + esc(cls) : '') +
            '" rows="' + (rows || 4) + '" ' + (extra || '') + '>' + esc(value === null || value === undefined ? '' : value) + '</textarea>';
    }
    // The visible label is the accessible name for every field-wrapped control.
    function field(label, control) {
        if (!/\baria-label\s*=/.test(control)) {
            control = control.replace(/^(<input\b|<textarea\b|<select\b)/, '$1 aria-label="' + esc(label) + '"');
        }
        return '<label class="ap-field ux-field ar-field"><span class="ux-label">' + esc(label) + '</span>' + control + '</label>';
    }
    function viewHead(title, lede, iconName) {
        return '<div class="ar-view-head ux-page-head">' +
            '<h3 class="ar-view-title ux-page-head-main">' + (iconName ? ico(iconName) : '') + esc(title) + '</h3>' +
            (lede ? '<p class="ar-view-lede ux-lede">' + esc(lede) + '</p>' : '') + '</div>';
    }
    function metricRail(metrics) {
        var rows = arr(metrics).filter(Boolean);
        if (!rows.length) return '';
        var cols = 'grid-template-columns:repeat(auto-fit,minmax(120px,1fr))';
        return '<div class="ar-metric-rail ux-grid ap-stats" style="' + cols + '" role="group" aria-label="Workspace metrics">' +
            rows.map(function (m) {
                return '<div class="ar-metric ux-stat" title="' + esc(m.title || '') + '">' +
                    '<span class="ar-metric-label ux-stat-label">' + esc(m.label) + '</span>' +
                    '<span class="ar-metric-value ux-stat-value">' + esc(m.value) + '</span></div>';
            }).join('') + '</div>';
    }
    function panel(key, title, subtitle, actionsHtml, bodyHtml) {
        return '<section class="ar-panel ux-section ar-panel-' + esc(key) + '">' +
            '<div class="ar-panel-head"><div class="ar-panel-heading">' +
            '<h4 class="ar-panel-title ux-section-title">' + esc(title) + '</h4>' +
            (subtitle ? '<div class="ar-panel-sub ux-note">' + esc(subtitle) + '</div>' : '') +
            '</div>' + (actionsHtml ? '<div class="ar-panel-actions ap-actions ux-actions">' + actionsHtml + '</div>' : '') +
            '</div><div class="ar-panel-body">' + bodyHtml + '</div></section>';
    }
    function stateBox(kind, text, actionsHtml) {
        var cls = kind === 'error' ? 'ar-state-error ux-warn'
            : kind === 'busy' ? 'ar-state-busy ux-note'
            : kind === 'success' ? 'ar-state-success ux-state' : 'ar-state-empty ux-empty';
        return '<div class="' + cls + '" role="status"><span class="ar-state-text">' + esc(text) + '</span>' +
            (actionsHtml ? '<div class="ap-actions ux-actions">' + actionsHtml + '</div>' : '') + '</div>';
    }
    function runStatus(key) {
        var r = ui[key] && ui[key].run;
        if (!r) return '';
        return stateBox(r.kind, r.msg);
    }
    function empty(title, noteText) {
        return '<div class="ar-state-empty ux-empty" role="status">' +
            '<div class="ux-empty-title">' + esc(title) + '</div>' +
            (noteText ? '<div class="ux-empty-note">' + esc(noteText) + '</div>' : '') + '</div>';
    }

    /* ------------------------------------------------------------------ *
     * State / channel resolution (camelCase and snake_case)
     * ------------------------------------------------------------------ */
    function findChannel(state, id) {
        var all = arr(state && state.channels);
        for (var i = 0; i < all.length; i++) {
            if (str(get(all[i], 'id', 'id', '')) === str(id)) return all[i];
            var kids = arr(get(all[i], 'children', 'children', []));
            for (var j = 0; j < kids.length; j++) {
                if (str(get(kids[j], 'id', 'id', '')) === str(id)) return kids[j];
            }
        }
        return null;
    }
    function currentChannel(state, helpers) {
        state = isObj(state) ? state : {};
        if (helpers) {
            if (typeof helpers.currentChannel === 'function') {
                try { var c = helpers.currentChannel(); if (c) return c; } catch (e) {}
            }
            if (isObj(helpers.channel)) return helpers.channel;
            var hid = get(helpers, 'channelId', 'selectedId', '');
            if (hid) { var hc = findChannel(state, hid); if (hc) return hc; }
        }
        var id = get(state, 'selectedChannelId', 'selected_channel_id',
            get(state, 'activeChannelId', 'active_channel_id',
                get(state, 'currentChannelId', 'current_channel_id',
                    get(state, 'channelId', 'channel_id', ''))));
        if (id) { var found = findChannel(state, id); if (found) return found; }
        var channels = arr(state.channels);
        return channels.length ? channels[0] : null;
    }
    function channelId(state, helpers) {
        var c = currentChannel(state, helpers);
        return c ? str(get(c, 'id', 'id', '')) : '';
    }
    function ideasOf(state, helpers) {
        var c = currentChannel(state, helpers);
        var ideas = (c && get(c, 'ideas', 'ideas', null)) || get(state, 'ideas', 'ideas', []);
        return arr(ideas).filter(function (i) { return isObj(i); });
    }
    function metaOf(state, helpers) {
        var c = currentChannel(state, helpers);
        return (c && get(c, 'metadata', 'metadata', null)) || {};
    }
    function thumbOf(state, helpers) {
        var c = currentChannel(state, helpers);
        return (c && get(c, 'thumbnails', 'thumbnails', null)) || {};
    }
    function itemLabel(item, i) {
        if (!isObj(item)) return 'Item ' + (i + 1);
        var keys = ['title', 'name', 'label', 'text', 'headline', 'videoTitle', 'video_title', 'query', 'id'];
        for (var k = 0; k < keys.length; k++) if (get(item, keys[k], keys[k], '')) return str(get(item, keys[k], keys[k], ''));
        return 'Item ' + (i + 1);
    }
    function itemId(item, i) {
        if (isObj(item)) {
            var keys = ['id', 'ideaId', 'idea_id', 'url', 'title'];
            for (var k = 0; k < keys.length; k++) {
                var v = get(item, keys[k], keys[k], null);
                if (v !== null && v !== undefined) return str(v);
            }
        }
        return str(i);
    }
    function statusOf(idea) { return str(get(idea, 'status', 'status', 'new') || 'new'); }
    function badgeOf(idea) { return get(idea, 'badges', 'badges', null) || get(idea, 'badge', 'badge', {}) || {}; }
    function worldOf(idea) { return get(idea, 'worldClass', 'world_class', {}) || {}; }
    function scoreOf(idea) {
        var viral = get(idea, 'viralProbability', 'viral_probability', null);
        if (viral !== null) return Math.round(num(viral, 0));
        var w = worldOf(idea), total = get(w, 'total', 'total', null);
        if (total !== null && num(total, 0) > 0) {
            var t = num(total, 0);
            return Math.round(t <= 10 ? t * 10 : t);
        }
        return Math.round(num(get(idea, 'score', 'score', 0), 0));
    }
    // A hand-added idea leads in BOTH views, no matter how it was stamped.
    // Accept origin/source/manual so legacy and reference records both match.
    function isManualIdea(idea) {
        if (!isObj(idea)) return false;
        return str(get(idea, 'origin', 'origin', '')).toLowerCase() === 'manual' ||
            str(get(idea, 'source', 'source', '')).toLowerCase() === 'manual' ||
            idea.manual === true;
    }
    // ROUND 59 audit: clamp to the same 2100 timestamp ceiling the engine
    // uses, so a corrupt stored value cannot outrank every later import.
    function manualBatchOf(idea) {
        return Math.min(4102444800000, Math.max(0, num(get(idea, 'manualBatch', 'manual_batch', 0), 0)));
    }
    function manualPosOf(idea) { return num(get(idea, 'manualPos', 'manual_pos', 0), 0); }
    // Rows carry {idea, i}. Manual rows lead: newest batch first, then their
    // paste position. Generated rows keep incoming order in My order; pinned
    // generated ideas lead the generated tail in BOTH sort modes.
    function sortIdeaRows(rows, sortGenerated) {
        var manual = [], generated = [];
        rows.forEach(function (r) { (isManualIdea(r.idea) ? manual : generated).push(r); });
        manual.sort(function (a, b) {
            return manualBatchOf(b.idea) - manualBatchOf(a.idea) ||
                manualPosOf(a.idea) - manualPosOf(b.idea) || a.i - b.i;
        });
        // Inline pin check keeps this function self-contained for the R59 VM
        // harness, which evaluates it without the rest of the module.
        function pinRank(r) {
            var v = get(r.idea, 'pinned', 'pinned', false);
            return (v === true || v === 1 || v === 'true') ? 0 : 1;
        }
        generated.sort(function (a, b) {
            return pinRank(a) - pinRank(b) ||
                (sortGenerated ? scoreOf(b.idea) - scoreOf(a.idea) : 0) || a.i - b.i;
        });
        return manual.concat(generated);
    }
    function pinnedOf(idea) {
        var v = get(idea, 'pinned', 'pinned', false);
        return v === true || v === 1 || v === 'true';
    }

    /* ------------------------------------------------------------------ *
     * Transient per-panel UI state and self re-render
     * ------------------------------------------------------------------ */
    var ui = {
        ideas: { query: '', min: 0, sort: 'best', selected: {}, why: '', run: null },
        metadata: { run: null },
        thumbnails: { style: '', open: '', removed: {}, approved: {}, run: null }
    };
    var cache = {};
    function remember(panel, root, state, helpers) { cache[panel] = { root: root, state: state, helpers: helpers }; }
    function rerender(panel) {
        var c = cache[panel];
        if (!c || !c.root) return;
        c.root.innerHTML = API[panel].render(c.state, c.helpers);
        API[panel].bind(c.root, c.helpers);
        icons();
    }
    function setRun(panel, kind, msg) {
        if (!ui[panel]) ui[panel] = {};
        ui[panel].run = { kind: kind, msg: msg };
    }
    // ROUND 55: the only generation path. research-start is the real engine
    // chain and emits typed stage events consumed by the shared tracker. There
    // is no local text generator and no unavailable-in-this-view message here.
    function generateWithAi(panel, msg, done) {
        var c = cache[panel];
        if (!c) return;
        var hp = c.helpers, cid = channelId(c.state, hp);
        if (!cid) {
            setRun(panel, 'error', 'Select a channel before generating.');
            rerender(panel);
            return;
        }
        setRun(panel, 'busy', msg);
        rerender(panel);
        var p = act(hp, 'research-start', { id: cid, force: true });
        if (p && typeof p.then === 'function') {
            p.then(function (res) {
                if (!res || res.ok === false) {
                    setRun(panel, 'error', (res && res.message) ? str(res.message) : 'Generation failed.');
                } else {
                    setRun(panel, 'success', 'Generated by the channel AI chain. The result below is updated from saved data.');
                    if (typeof done === 'function') done(res);
                }
                rerender(panel);
            });
        }
    }

    /* ------------------------------------------------------------------ *
     * Small visual pieces
     * ------------------------------------------------------------------ */
    var RADAR_KEYS = ['promise', 'specificity', 'emotion', 'truthfulness', 'fit', 'freshness', 'thumbnail', 'researchDepth', 'watchTime'];
    function radarValue(w, k) {
        var snake = k.replace(/[A-Z]/g, function (m) { return '_' + m.toLowerCase(); });
        return Math.max(0, Math.min(10, num(get(w, k, snake, 0), 0)));
    }
    function hasRadar(w) {
        for (var i = 0; i < RADAR_KEYS.length; i++) if (radarValue(w, RADAR_KEYS[i]) > 0) return true;
        return false;
    }
    function radar(w) {
        if (!hasRadar(w)) return '';
        var cx = 48, cy = 48, R = 34, n = RADAR_KEYS.length;
        function pt(i, v) {
            var a = -Math.PI / 2 + i * 2 * Math.PI / n, r = R * v / 10;
            return [Math.round(cx + r * Math.cos(a)), Math.round(cy + r * Math.sin(a))].join(',');
        }
        var grid = [3, 6, 10].map(function (lvl) {
            return '<polygon class="ux-radar-grid ar-radar-grid" points="' + RADAR_KEYS.map(function (k, i) { return pt(i, lvl); }).join(' ') + '" fill="none" stroke-width="1"></polygon>';
        }).join('');
        var poly = RADAR_KEYS.map(function (k, i) { return pt(i, radarValue(w, k)); }).join(' ');
        var total = num(get(w, 'total', 'total', 0), 0);
        return '<svg class="ar-radar" viewBox="0 0 96 96" width="74" height="74" role="img" aria-label="World-class score radar">' + grid +
            '<polygon points="' + poly + '" fill="var(--ap2-accent-glow, var(--primary))" stroke="var(--primary)" stroke-width="2"></polygon>' +
            '<text x="48" y="52" text-anchor="middle" fill="var(--text-primary)" font-size="14" font-weight="700">' + esc(Math.round(total)) + '</text></svg>';
    }
    function visualSources() {
        var names = ['Web Images', 'Stock Images', 'HD Stock Videos', 'AI Images', 'AI Videos'];
        return '<div class="ar-sources ap-actions ux-actions">' + names.map(function (n) {
            return '<span class="ar-chip ux-chip" title="' + esc(n) + ' - available visual source">' + esc(n) + '</span>';
        }).join('') + '</div>';
    }
    function safeImage(url) {
        var s = str(url || '');
        return /^(https?:\/\/|data:image\/)/i.test(s) ? s : '';
    }
    function copyText(helpers, text, okMsg) {
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text).then(function () { toast(helpers, 'success', okMsg); }, function () { toast(helpers, 'error', 'Copy blocked.'); });
        } else toast(helpers, 'error', 'Clipboard unavailable.');
    }
    var FLOW_NOTE = 'Opens Create Video (Generate view) with your prompt prefilled. Google Flow creates images there; nothing is generated in this panel.';
    function openFlow(prompt) {
        var doc = typeof document !== 'undefined' ? document : null;
        var did = false;
        if (doc && prompt) {
            var script = doc.getElementById('script-input');
            if (script) {
                try {
                    script.value = prompt;
                    script.dispatchEvent(new (typeof Event === 'function' ? Event : doc.createEvent('Event'))('input', { bubbles: true }));
                    did = true;
                } catch (e) {}
            }
            var extra = doc.getElementById('json-custom-prompt');
            if (extra) {
                try {
                    extra.value = prompt;
                    extra.dispatchEvent(new (typeof Event === 'function' ? Event : doc.createEvent('Event'))('input', { bubbles: true }));
                    did = true;
                } catch (e) {}
            }
            var card = doc.querySelector('#visual-source-cards .visual-source-btn[data-source="ai_images"]');
            if (card && typeof card.click === 'function') { try { card.click(); did = true; } catch (e) {} }
            var hidden = doc.getElementById('image-source-select');
            if (hidden) { try { hidden.value = 'ai_images'; did = true; } catch (e) {} }
        }
        if (typeof window.showView === 'function') { try { window.showView('generate'); did = true; } catch (e) {} }
        return did;
    }
    function flowNotice(root, opened) {
        if (!root) return;
        var slot = root.querySelector('[data-ap2-slot="flow-notice"]');
        if (!slot) return;
        slot.innerHTML = stateBox('success', opened
            ? 'Create Video opened with your prompt prefilled. Generate the image there with Google Flow; nothing was generated in this panel.'
            : 'No Create Video view was available to open. ' + FLOW_NOTE) +
            '<div class="ap-actions ux-actions">' + btn('flow-open', ico('external-link') + 'Open Create Video', 'btn btn-secondary btn-sm') + '</div>';
        icons();
    }
    function handoff(prompt, hp, rt) {
        var opened = openFlow(prompt);
        flowNotice(rt, opened);
        toast(hp, 'info', opened
            ? 'Opened Create Video with your prompt prefilled. Generate there with Google Flow; nothing was generated in this panel.'
            : FLOW_NOTE);
    }
    function testResultsHtml(res) {
        var rows = arr(res && (res.results || res.tests || res.items || res.checks));
        if (!rows.length) {
            return stateBox('empty', 'Connection tests finished. No per-test details were returned; check the activity log. No image generation was tested.');
        }
        return '<div class="ar-validation ap-actions ux-actions">' + rows.map(function (r) {
            var ok = !!(r && (r.ok === true || r.ok === 'ok' || r.pass === true || r.status === 'ok'));
            var label = isObj(r) ? itemLabel(r, 0) : str(r);
            var detail = isObj(r) ? str(get(r, 'message', 'message', get(r, 'detail', 'detail', ''))) : '';
            return chip((ok ? 'PASS ' : 'FAIL ') + label + (detail ? ' - ' + detail : ''), ok ? 'good' : 'warn');
        }).join('') + '</div>' + note('Connection checks only; no image generation was tested.');
    }

    /* ------------------------------------------------------------------ *
     * PANEL 1 - Video ideas / Idea Studio
     * ------------------------------------------------------------------ */
    function filteredIdeas(ideas) {
        var rows = ideas.map(function (idea, i) { return { idea: idea, id: itemId(idea, i), i: i }; });
        var query = str(ui.ideas.query).trim().toLowerCase();
        if (query) {
            rows = rows.filter(function (r) {
                return str(get(r.idea, 'title', 'title', '')).toLowerCase().indexOf(query) >= 0 ||
                    str(get(r.idea, 'summary', 'summary', '')).toLowerCase().indexOf(query) >= 0;
            });
        }
        if (num(ui.ideas.min, 0) > 0) rows = rows.filter(function (r) { return scoreOf(r.idea) >= num(ui.ideas.min, 0); });
        // Hard invariant: manual ideas run first in Best and My order alike.
        // Only the generated tail is score-sorted in Best mode.
        return sortIdeaRows(rows, ui.ideas.sort !== 'manual');
    }
    function collectIdeas(state, helpers) { return arr(ideasOf(state, helpers)).slice(); }
    function ideaPatch(state, helpers, ideas) {
        var payload = { ideas: ideas };
        var cid = channelId(state, helpers);
        if (cid) payload.id = cid;
        return payload;
    }
    // A metric is rendered only when the underlying field exists on at least
    // one real idea. No fabricated world-class or curiosity values.
    function ideaMetrics(ideas) {
        var out = [];
        out.push({ label: 'Fresh stock', value: String(ideas.filter(function (i) { return statusOf(i) === 'new'; }).length),
            title: 'Ideas still waiting to be approved' });
        var script = [];
        ideas.forEach(function (i) {
            var v = get(i, 'scriptPath', 'script_path', null);
            if (v === null) v = get(i, 'script', 'script', null);
            if (v === null && typeof i.hasScript === 'boolean') v = i.hasScript;
            if (v !== null) script.push(v ? 1 : 0);
        });
        if (script.length) out.push({ label: 'With script', value: String(script.reduce(function (a, b) { return a + b; }, 0)), title: 'Ideas linked to a script' });
        var wc = [];
        ideas.forEach(function (i) { var t = get(worldOf(i), 'total', 'total', null); if (t !== null && num(t, 0) > 0) wc.push(num(t, 0)); });
        if (wc.length) out.push({ label: 'Avg world-class', value: fmtNum(wc.reduce(function (a, b) { return a + b; }, 0) / wc.length) + '/10', title: 'Average of recorded world-class totals' });
        var cu = [];
        ideas.forEach(function (i) { var c = get(badgeOf(i), 'curiosity', 'curiosity', null); if (c !== null) cu.push(num(c, 0)); });
        if (cu.length) out.push({ label: 'Avg curiosity', value: fmtNum(cu.reduce(function (a, b) { return a + b; }, 0) / cu.length), title: 'Average of recorded curiosity badges' });
        var risk = [];
        ideas.forEach(function (i) { var r = get(badgeOf(i), 'adRisk', 'ad_risk', null); if (r !== null) risk.push(arr(r).length ? 1 : 0); });
        if (risk.length) out.push({ label: 'Ad-risk titles', value: String(risk.reduce(function (a, b) { return a + b; }, 0)), title: 'Ideas flagged for ad risk' });
        return out;
    }
    // Stock near the KPI rail: only real saved numbers. The target comes from
    // the selected channel schedule (with a state-level schedule fallback);
    // stock counts stored ideas that are still new or approved.
    function ideaStockChip(state, helpers, ideas) {
        var channel = currentChannel(state, helpers) || {};
        var sched = get(channel, 'schedule', 'schedule', {}) || {};
        var globalSched = get(state, 'schedule', 'schedule', {}) || {};
        var target = num(get(sched, 'videosPerDay', 'videos_per_day',
            get(globalSched, 'videosPerDay', 'videos_per_day', 0)), 0);
        var stock = arr(ideas).filter(function (i) {
            var s = statusOf(i);
            return s === 'new' || s === 'approved';
        }).length;
        var tail = target > 0 ? ' for a ' + target + '/day target' : '';
        if (target > 0 && stock < target) {
            return '<div class="ar-stock-row ap-actions ux-actions">' +
                chip('Idea stock low: ' + stock + ' new / approved' + tail, 'warn',
                    'Generate or approve more ideas to cover one day of this channel schedule') + '</div>';
        }
        return '<div class="ar-stock-row ap-actions ux-actions">' +
            chip('Idea stock ready: ' + stock + ' new / approved' + tail, '',
                'Number of saved ideas still new or approved') + '</div>';
    }
    function packagingPatterns(state, helpers) {
        var c = currentChannel(state, helpers) || {};
        var patterns = get(c, 'viralPackagingPatterns', 'viral_packaging_patterns', null);
        if (!arr(patterns).length) {
            var research = arr(get(c, 'research', 'research', []))[0] || {};
            patterns = get(research, 'viralPackagingPatterns', 'viral_packaging_patterns', null);
        }
        if (!arr(patterns).length) {
            var research2 = arr(get(c, 'research', 'research', []))[0] || {};
            patterns = get(research2, 'patterns', 'patterns', []);
        }
        return arr(patterns).map(function (p) {
            return isObj(p) ? itemLabel(p, 0) : str(p);
        }).filter(Boolean).slice(0, 4);
    }
    function ideaFacts(idea) {
        var w = worldOf(idea), out = [];
        var total = get(w, 'total', 'total', null);
        if (total !== null && num(total, 0) > 0) {
            var line = 'World-class ' + fmtNum(total) + '/10';
            var conf = get(w, 'confidence', 'confidence', null);
            if (conf !== null) line += ' - confidence ' + fmtNum(conf) + '%';
            var strongest = str(get(w, 'strongest', 'strongest', ''));
            var weakest = str(get(w, 'weakest', 'weakest', ''));
            if (hasValue(strongest)) line += ' - strongest ' + strongest;
            if (hasValue(weakest)) line += ' - weakest ' + weakest;
            out.push(line);
        }
        var repair = str(get(w, 'repair', 'repair', ''));
        if (hasValue(repair)) out.push('Repair: ' + repair);
        var viewer = str(get(w, 'viewerQuestion', 'viewer_question', ''));
        if (hasValue(viewer)) out.push('Viewer question: ' + viewer);
        return out;
    }
    function ideaBadges(idea) {
        var b = badgeOf(idea), out = [];
        if (isManualIdea(idea)) out.push(chip('Manually added', 'good'));
        var viral = get(idea, 'viralLabel', 'viral_label', null);
        if (viral !== null) out.push(chip('Viral ' + str(viral) + ' ' + scoreOf(idea), 'warn'));
        var format = get(b, 'format', 'format', null);
        if (format !== null) out.push(chip(str(format)));
        out.push(chip('Score ' + scoreOf(idea)));
        var curiosity = get(b, 'curiosity', 'curiosity', null);
        if (curiosity !== null) out.push(chip('Curiosity ' + fmtNum(curiosity)));
        var evergreen = get(b, 'evergreen', 'evergreen', null);
        if (evergreen !== null) out.push(chip(evergreen ? 'Evergreen' : 'Trending'));
        var chars = get(b, 'chars', 'chars', null);
        if (chars !== null) out.push(chip(fmtNum(chars) + ' chars'));
        var risk = get(b, 'adRisk', 'ad_risk', null);
        if (risk !== null && arr(risk).length) out.push(chip('Ads: ' + arr(risk).join(', '), 'warn'));
        return out;
    }
    // The Why panel keeps the research facts visible and adds a note that can
    // be saved back onto the idea (see H['idea-why-save']).
    function whyPanel(r, idea) {
        var w = worldOf(idea);
        var evidence = arr(get(w, 'evidence', 'evidence', []));
        var repair = str(get(w, 'repair', 'repair', ''));
        var note = str(get(idea, 'why', 'why', '')) || repair;
        return '<div class="ar-why ux-note ux-state" data-ap2-local="1">' +
            '<div class="ar-why-summary">' + esc(repair || 'No repair advice from research yet.') +
            ' - Promise alignment ' + esc(num(get(w, 'promiseAlignment', 'promise_alignment', 0), 0)) +
            '% - evidence: ' + esc(evidence.join(' - ') || 'no linked evidence') + '</div>' +
            '<div class="ar-why-edit">' +
            textarea('idea-why-note-' + r.id, note, 3, 'aria-label="Why this idea note" data-ap2-local="1"', 'ux-input-wide ar-why-note') +
            '<div class="ap-actions ux-actions">' +
            btn('idea-why-save', 'Save note', 'btn btn-secondary btn-sm', 'data-id="' + esc(r.id) + '"') +
            '</div></div></div>';
    }
    function ideaCard(r, index) {
        var idea = r.idea, id = esc(r.id), w = worldOf(idea);
        var summary = str(get(idea, 'summary', 'summary', '') || 'No summary yet.');
        var words = summary.split(/\s+/);
        var short = words.slice(0, 45).join(' ') + (words.length > 45 ? '...' : '');
        var variants = get(w, 'variants', 'variants', {}) || {};
        var status = statusOf(idea);
        var pinned = pinnedOf(idea);
        var facts = ideaFacts(idea);
        var evidence = arr(get(w, 'evidence', 'evidence', []));
        var variantButtons = Object.keys(variants).map(function (k) {
            return btn('idea-variant', 'Use ' + esc(k) + ' title', 'btn btn-ghost btn-sm', 'data-id="' + id + '"');
        }).join('');
        return '<article class="ar-idea-card ap-set-card ux-card" draggable="true" data-ap2-card="' + id + '">' +
            '<div class="ar-idea-head ux-card-head ap-actions">' +
            '<span class="ar-chip ux-chip" title="Drag to reorder">' + ico('grip-vertical') + esc(index + 1) + '</span>' +
            (index === 0 ? chip('Runs first', 'good') : '') + chip(status, status === 'approved' ? 'good' : status === 'rejected' ? 'warn' : '') +
            '<input type="checkbox" data-ap2="idea-tick" data-ap2-local="1" data-id="' + id + '" aria-label="Select idea ' + esc(index + 1) + ' for bulk actions" title="Tick for bulk actions"' + (ui.ideas.selected[r.id] ? ' checked' : '') + ' />' +
            '</div>' +
            '<div class="ar-idea-body ux-card-body"><div class="ar-idea-detail">' +
            input('idea-title-' + r.id, 'text', get(idea, 'title', 'title', ''), 'aria-label="Idea title" title="Edit title - saves on change"', 'ux-input-wide ar-idea-title') +
            '<div class="ar-idea-summary ux-note">' + esc(short) + '</div>' +
            (facts.length ? '<div class="ar-idea-facts">' + facts.map(function (f) { return '<div class="ux-note">' + esc(f) + '</div>'; }).join('') + '</div>' : '') +
            (evidence.length ? '<div class="ux-note ar-idea-evidence">Evidence: ' + esc(evidence.join(' - ')) + '</div>' : '') +
            '<div class="ar-badges ap-actions ux-actions">' + ideaBadges(idea).join('') + '</div>' +
            '</div>' + radar(w) + '</div>' +
            '<div class="ar-idea-actions ap-actions ux-actions">' +
            btn('ideas-approve', ico('check') + 'Approve', 'btn btn-ghost btn-sm', 'data-id="' + id + '"') +
            btn('idea-reject', ico('x') + 'Reject', 'btn btn-ghost btn-sm', 'data-id="' + id + '"') +
            btn('idea-archive', ico('archive') + 'Archive', 'btn btn-ghost btn-sm', 'data-id="' + id + '"') +
            btn('idea-pin', ico(pinned ? 'pin-off' : 'pin') + (pinned ? 'Unpin' : 'Pin'),
                'btn btn-ghost btn-sm' + (pinned ? ' is-selected' : ''),
                'data-id="' + id + '" aria-pressed="' + (pinned ? 'true' : 'false') + '" title="' +
                (pinned ? 'Unpin this idea' : 'Pin this idea above other generated ideas') + '"') +
            btn('idea-why', ico('help-circle') + 'Why this idea?', 'btn btn-ghost btn-sm', 'data-id="' + id + '"') +
            btn('idea-write-script', ico('pen-line') + 'Write script now', 'btn btn-ghost btn-sm', 'data-id="' + id + '"') + variantButtons +
            btn('idea-remove', ico('trash-2') + 'Remove', 'btn btn-ghost btn-sm', 'data-id="' + id + '"') +
            '</div>' +
            (ui.ideas.why === r.id ? whyPanel(r, idea) : '') +
            '</article>';
    }
    /* ROUND 59 B5: only the idea list changes while the user types in the
       search box. Re-rendering the entire studio would replace the input and
       lose focus/caret (and break IME composition), so the list has its own
       stable slot and this function produces just its inner markup. */
    function ideaListHtml(state, helpers) {
        var ideas = ideasOf(state, helpers);
        var rows = filteredIdeas(ideas);
        var zero = ideas.length === 0;
        if (rows.length) {
            return '<div class="ar-idea-list ux-table-wrap"><div class="ux-table" id="ap2-idea-list">' +
                rows.map(function (r, i) { return ideaCard(r, i); }).join('') + '</div></div>';
        }
        return '<div class="ar-state-empty ux-empty ap-empty" id="ap2-idea-list" role="status">' +
            '<div class="ux-empty-title">' + ico(zero ? 'lightbulb' : 'filter-x') +
            (zero ? 'No ideas yet' : 'No ideas match these filters') + '</div>' +
            '<div class="ux-empty-note">' + (zero
                ? 'Use Generate ideas for a fresh set, or Add / import ideas to paste your own titles. Approve an idea to run it first.'
                : 'Use Clear filters to reset the search and score, or lower the minimum score to bring your ideas back.') + '</div>' +
            '<div class="ap-actions ux-actions">' + (zero ? btn('ideas-generate', ico('sparkles') + 'Generate ideas', 'btn btn-secondary btn-sm') : btn('idea-clear-filters', 'Clear filters', 'btn btn-secondary btn-sm')) + '</div></div>';
    }
    function refreshIdeaList() {
        var root = cache.ideas ? cache.ideas.root : null;
        if (!root) return;
        var slot = root.querySelector('[data-ap2-slot="idea-list"]');
        if (!slot) { rerender('ideas'); return; }
        slot.innerHTML = ideaListHtml(cache.ideas.state, cache.ideas.helpers);
        icons();
    }
    function renderIdeas(state, helpers) {
        var ideas = ideasOf(state, helpers);
        var rows = filteredIdeas(ideas);
        var zero = ideas.length === 0;
        var quiet = zero ? ' hidden' : '';
        var patterns = packagingPatterns(state, helpers);
        var approved = ideas.filter(function (i) { return statusOf(i) === 'approved'; }).length;
        var bestOn = ui.ideas.sort !== 'manual';
        var html = '<div class="ar-content ar-content-ideas">';
        html += viewHead('Idea Studio',
            'Find ideas: the best packaging matched to this niche sits on top. Ideas you add yourself run first. Drag a card to set production order; the top approved idea runs next.',
            'lightbulb');
        html += '<div class="ar-count-row ap-actions ux-actions">' + chip(ideas.length + ' ideas', '') + '</div>';
        html += runStatus('ideas');
        html += metricRail(ideaMetrics(ideas));
        html += ideaStockChip(state, helpers, ideas);
        html += '<div class="ar-toolbar ar-toolbar-generate ap-actions ux-actions" role="toolbar" aria-label="Generate ideas">' +
            chip(zero ? 'No ideas yet - generate a set to start' : ideas.filter(function (i) { return statusOf(i) === 'new'; }).length + ' ready ideas - generate more anytime', zero ? 'warn' : 'good') +
            field('How many ideas', input('idea-count', 'number', 10, 'min="1" max="100"', 'ux-input-wide')) +
            btn('ideas-generate', ico('sparkles') + 'Generate ideas', 'btn btn-secondary btn-sm') +
            btn('idea-refill', ico('rotate-ccw') + 'Refill ideas', 'btn btn-ghost btn-sm') +
            btn('idea-import-toggle', ico('plus') + 'Add / import ideas', 'btn btn-ghost btn-sm') +
            btn('idea-paste-toggle', ico('clipboard') + 'Paste ideas', 'btn btn-ghost btn-sm') +
            btn('idea-export-csv', ico('download') + 'Export CSV', 'btn btn-ghost btn-sm',
                'title="Download the currently filtered idea rows as CSV"') +
            btn('idea-clear-used', ico('eraser') + 'Clear used', 'btn btn-ghost btn-sm',
                'title="Remove ideas already used or linked to a script"') +
            '</div>';
        html += '<div class="ar-toolbar ar-toolbar-filters ap-actions ux-actions"' + quiet + ' role="toolbar" aria-label="Filter ideas">' +
            input('idea-search', 'search', ui.ideas.query, 'data-ap2="idea-search" data-ap2-local="1" placeholder="Search titles and summaries" aria-label="Search idea titles and summaries"', 'ux-input-wide') +
            field('Min score', input('idea-min', 'number', ui.ideas.min, 'data-ap2="idea-min" data-ap2-local="1" min="0" max="100"', 'ux-input-wide')) +
            btn('idea-sort-best', ico('arrow-down-wide-narrow') + 'Best first', 'btn btn-ghost btn-sm ux-chip' + (bestOn ? ' ux-chip-active is-selected' : ''), 'aria-pressed="' + (bestOn ? 'true' : 'false') + '"') +
            btn('idea-sort-manual', ico('grip-vertical') + 'My order', 'btn btn-ghost btn-sm ux-chip' + (!bestOn ? ' ux-chip-active is-selected' : ''), 'aria-pressed="' + (!bestOn ? 'true' : 'false') + '"') +
            btn('idea-clear-filters', 'Clear filters', 'btn btn-ghost btn-sm') +
            '</div>';
        html += '<div class="ar-toolbar ar-toolbar-bulk ap-actions ux-actions"' + quiet + ' role="toolbar" aria-label="Bulk idea actions">' +
            chip(Object.keys(ui.ideas.selected).length + ' ticked') +
            btn('idea-select-all', 'Select all', 'btn btn-ghost btn-sm') +
            btn('idea-clear-ticks', 'Clear ticks', 'btn btn-ghost btn-sm') +
            btn('idea-delete-ticked', ico('trash-2') + 'Delete ticked', 'btn btn-ghost btn-sm') +
            btn('idea-remove-all', ico('trash-2') + 'Remove all', 'btn btn-ghost btn-sm') +
            btn('ideas-run-order', ico('play') + 'Run in this order', 'btn btn-ghost btn-sm', 'title="Saves the current order and starts a run for approved ideas"') +
            chip(approved + ' approved', 'good') +
            '</div>';
        html += '<div data-ap2-slot="import" hidden>' +
            textarea('idea-import-text', '', 5, 'aria-label="Ideas to import" placeholder="One title per line (optionally: Title | Summary)"') +
            '<div class="ap-actions ux-actions">' + btn('idea-import-save', 'Import ideas', 'btn btn-secondary btn-sm') + '</div></div>';
        if (patterns.length) {
            html += '<div class="ar-patterns ap-actions ux-actions">' + chip('Viral packaging in this niche (' + patterns.length + '):', 'good') +
                patterns.map(function (p) { return chip(p, '', 'Derived from saved channel research'); }).join('') + '</div>';
        }
        html += '<div data-ap2-slot="idea-list">' + ideaListHtml(state, helpers) + '</div>';
        html += '</div>';
        return html;
    }

    /* ------------------------------------------------------------------ *
     * PANEL 2 - Metadata Command Center
     * ------------------------------------------------------------------ */
    var REQUIRED_PLACEHOLDERS = ['{VIDEO_TITLE}', '{VIDEO_SUMMARY}'];
    var OPTIONAL_PLACEHOLDERS = ['{SPECIFIC_QUOTATIONS}'];
    var PLACEHOLDERS = REQUIRED_PLACEHOLDERS.concat(OPTIONAL_PLACEHOLDERS);
    var PLACEHOLDER_LABELS = {
        '{VIDEO_TITLE}': 'video title',
        '{VIDEO_SUMMARY}': 'video summary',
        '{SPECIFIC_QUOTATIONS}': 'specific quotations'
    };
    var META_PROMPT_DEFAULT = 'Write the metadata package for one video on this channel. Use the channel data, title, description and tags. Keep the {VIDEO_TITLE} and {VIDEO_SUMMARY} placeholders exactly as written; they are replaced at runtime. Return a description template, a title formula and up to 15 tags. One paragraph per section, plain text only.';
    var VALIDATION_BLANK = stateBox('empty', 'Nothing to validate yet. Write the prompt and a few tags; validation checks placeholders as you type.');
    function validationList(items) {
        return '<div class="ar-validation ux-field ap-actions ux-actions">' + items.map(function (it) {
            return chip((it.ok ? 'OK: ' : 'Fix: ') + it.text, it.ok ? 'good' : 'warn');
        }).join('') + '</div>';
    }
    function unknownPlaceholders(text) {
        var found = text.match(/\{[A-Z0-9_]+\}/g) || [];
        var known = {}, out = [];
        PLACEHOLDERS.forEach(function (p) { known[p] = true; });
        found.forEach(function (p) { if (!known[p] && out.indexOf(p) < 0) out.push(p); });
        return out;
    }
    // Only the description template / prompt (`desc`) may satisfy a runtime
    // placeholder, but unknown placeholders are reported across every user
    // editable field (`text` = desc + tags + rules). A required placeholder
    // pasted into tags/rules must NOT count (R59 audit).
    function validationItems(text, desc, tagsCsv) {
        var items = REQUIRED_PLACEHOLDERS.map(function (p) {
            var ok = desc.indexOf(p) >= 0;
            var label = PLACEHOLDER_LABELS[p] || 'placeholder';
            return { text: ok ? p + ' is ready for runtime replacement' : 'Add the ' + label + ' placeholder (' + p + ')', ok: ok };
        });
        OPTIONAL_PLACEHOLDERS.forEach(function (p) {
            if (desc.indexOf(p) >= 0) items.push({ text: p + ' is ready for runtime replacement', ok: true });
        });
        if (!str(desc).trim()) items.push({ text: 'Write a prompt to start validating', ok: false });
        var list = str(tagsCsv).split(',').map(function (t) { return t.trim(); }).filter(Boolean);
        if (!list.length) items.push({ text: 'Add a few tags to complete the template', ok: false });
        else if (list.length > 15) items.push({ text: 'Trim the tag list to 15 or fewer', ok: false });
        else items.push({ text: 'Tags look good - ' + list.length + ' added', ok: true });
        var unknown = unknownPlaceholders(text || desc);
        if (unknown.length) items.push({ text: 'Unknown placeholders: ' + unknown.join(', '), ok: false });
        return items;
    }
    function promptOf(root) { return fieldVal(root, 'meta-prompt') || fieldVal(root, 'meta-description'); }
    function validationHtml(root) {
        if (!root) return '';
        var desc = promptOf(root);
        var tags = fieldVal(root, 'meta-tags');
        var rules = fieldVal(root, 'meta-rules');
        var blank = !str(desc).trim() && !str(tags).trim() && !str(rules).trim();
        return blank ? VALIDATION_BLANK : validationList(validationItems(str(desc) + '\n' + str(tags) + '\n' + str(rules), desc, tags));
    }
    function validationFromState(m) {
        var desc = get(m, 'promptInstructions', 'prompt_instructions',
            get(m, 'descriptionTemplate', 'description_template', get(m, 'description', 'description', '')));
        var tags = get(m, 'tags', 'tags', '');
        if (Array.isArray(tags)) tags = tags.join(', ');
        var rules = get(m, 'formattingRules', 'formatting_rules', '');
        if (!str(desc).trim() && !str(tags).trim() && !str(rules).trim()) return VALIDATION_BLANK;
        return validationList(validationItems(str(desc) + '\n' + str(tags) + '\n' + str(rules), desc, tags));
    }
    function metaMetrics(m) {
        var out = [];
        var title = str(get(m, 'title', 'title', ''));
        if (title) out.push({ label: 'Title chars', value: String(title.length), title: 'Characters in the saved title' });
        var tags = get(m, 'tags', 'tags', null);
        if (tags !== null) out.push({ label: 'Tags', value: String(arr(tags).length || (str(tags).trim() ? str(tags).split(',').length : 0)), title: 'Saved tags' });
        var prompt = str(get(m, 'promptInstructions', 'prompt_instructions', get(m, 'descriptionTemplate', 'description_template', '')));
        if (prompt) {
            var found = PLACEHOLDERS.filter(function (p) { return prompt.indexOf(p) >= 0; });
            out.push({ label: 'Placeholders', value: String(found.length), title: 'Recognized placeholders found in the prompt' });
        }
        var by = get(m, 'generatedBy', 'generated_by', null);
        if (by !== null) out.push({ label: 'Generated by', value: str(by), title: 'Source of the generated metadata' });
        return out;
    }
    function renderMetadata(state, helpers) {
        var m = metaOf(state, helpers);
        var prompt = str(get(m, 'promptInstructions', 'prompt_instructions',
            get(m, 'descriptionTemplate', 'description_template', get(m, 'description', 'description', META_PROMPT_DEFAULT))));
        var tags = get(m, 'tags', 'tags', '');
        if (Array.isArray(tags)) tags = tags.join(', ');
        var rules = get(m, 'formattingRules', 'formatting_rules', '');
        var generated = get(m, 'generated', 'generated', null) || {};
        // Per-field fallback: a partially saved generated object must not blank
        // out values that are already stored at the top level.
        var resultTitle = str(get(generated, 'title', 'title', get(m, 'title', 'title', '')));
        var resultDesc = str(get(generated, 'description', 'description', get(m, 'description', 'description', '')));
        var resultTags = get(generated, 'tags', 'tags', get(m, 'tags', 'tags', ''));
        if (Array.isArray(resultTags)) resultTags = resultTags.join(', ');
        var hasResult = !!(resultTitle || resultDesc || str(resultTags).trim());
        var oneOff = get(m, 'oneOff', 'one_off', {}) || {};
        var oneTitle = str(get(oneOff, 'title', 'title', '')) || str(get(m, 'custom', 'custom', {}).briefTitle, '', '');
        var oneSummary = str(get(oneOff, 'summary', 'summary', '')) || str(get(m, 'custom', 'custom', {}).briefSummary, '', '');
        var custom = get(m, 'custom', 'custom', {}) || {};
        var customResult = get(custom, 'result', 'result', {}) || {};
        var customTags = get(customResult, 'tags', 'tags', []);
        if (Array.isArray(customTags)) customTags = customTags.join(', ');
        var hasCustom = !!(str(get(customResult, 'title', 'title', '')).trim() ||
            str(get(customResult, 'description', 'description', '')).trim() || str(customTags).trim());
        var html = '<div class="ar-content ar-content-metadata">';
        html += viewHead('Metadata Command Center',
            'Write the metadata package for one video on this channel. Generate with the channel AI chain, refine the result, then save it.',
            'file-text');
        html += runStatus('metadata');
        html += metricRail(metaMetrics(m));
        html += '<div class="ar-toolbar ar-toolbar-generate ap-actions ux-actions" role="toolbar" aria-label="Metadata actions">' +
            btn('metadata-generate', ico('sparkles') + 'Regenerate metadata', 'btn btn-primary btn-sm') +
            btn('metadata-copy', ico('copy') + 'Copy prompt', 'btn btn-ghost btn-sm') +
            btn('metadata-reset', ico('rotate-ccw') + 'Reset prompts', 'btn btn-ghost btn-sm') +
            '</div>';
        var promptBody = field('Editable prompt', textarea('meta-prompt', prompt, 9,
            'aria-label="Editable metadata prompt" placeholder="Describe the video and keep {VIDEO_TITLE} and {VIDEO_SUMMARY} exactly as written"', 'ux-prompt ux-input-wide ar-prompt'));
        promptBody += '<input type="hidden" data-ap2-id="meta-description" value="' + esc(prompt) + '" />';
        promptBody += note('Required placeholders are replaced at runtime; unknown placeholders are reported below.');
        promptBody += '<details class="ar-details"><summary>Advanced fields (tags and formatting rules)</summary>' +
            field('Tags (comma separated)', textarea('meta-tags', tags, 3, 'data-ap2-validate="1" aria-label="Tags"', 'ux-input-wide')) +
            field('Formatting rules', textarea('meta-rules', rules, 4, 'data-ap2-validate="1" aria-label="Formatting rules"', 'ux-input-wide')) +
            '</details>';
        promptBody += '<div class="ap-actions ux-actions">' +
            btn('metadata-save', ico('save') + 'Save template', 'btn btn-secondary btn-sm') + '</div>';
        html += panel('prompt', 'Editable prompt', 'The prompt is saved with Save template and used by the real AI chain.', '', promptBody);
        var validationBody = '<div data-ap2-slot="validation">' + validationFromState(m) + '</div>';
        html += panel('validation', 'Validation', 'Checked as you type. No result is saved until placeholders are valid.', '', validationBody);
        var resultBody = hasResult ? '' : stateBox('empty', 'No metadata generated yet. Press Regenerate metadata to run the channel AI chain.', btn('metadata-generate', ico('sparkles') + 'Regenerate metadata', 'btn btn-secondary btn-sm'));
        resultBody += '<div class="ar-result-fields">' +
            field('Title', input('meta-result-title', 'text', resultTitle, 'aria-label="Generated title"', 'ux-input-wide')) +
            field('Description', textarea('meta-result-desc', resultDesc, 5, 'aria-label="Generated description"', 'ux-input-wide')) +
            field('Tags', textarea('meta-result-tags', resultTags, 2, 'aria-label="Generated tags"', 'ux-input-wide')) + '</div>';
        resultBody += '<div class="ap-actions ux-actions">' +
            btn('metadata-save-result', ico('save') + 'Save result', 'btn btn-secondary btn-sm') +
            btn('metadata-copy-result', ico('copy') + 'Copy result', 'btn btn-ghost btn-sm') + '</div>';
        resultBody += '<div class="ar-preview ux-preview"><div class="ar-preview-title ap-preview-title" id="ap2-meta-preview-title"></div>' +
            '<div class="ar-preview-sub ap-preview-sub ux-note" id="ap2-meta-preview-desc"></div>' +
            '<div class="ar-preview-sub ap-preview-sub ux-note" id="ap2-meta-preview-tags"></div></div>';
        html += panel('result', 'Generated result', 'Editable - refine it here, then Save result or Copy result.', chip('Editable', 'good'), resultBody);
        var oneBody = '<div class="ar-grid-2 ux-grid ap-grid ap-grid-2">' +
            field('Video topic', input('meta-one-title', 'text', oneTitle, 'aria-label="Video topic" placeholder="Video topic (required)"', 'ux-input-wide')) +
            field('Summary / script', input('meta-one-summary', 'text', oneSummary, 'aria-label="Summary or script" placeholder="Optional summary or script"', 'ux-input-wide')) + '</div>';
        oneBody += note(oneTitle
            ? 'Saved brief on this channel: "' + oneTitle + '". It stays saved across regeneration and reaches the AI chain.'
            : 'The brief is saved on the channel and reaches the AI chain; no metadata text is invented locally.');
        oneBody += '<div class="ap-actions ux-actions">' +
            btn('metadata-oneoff', ico('sparkles') + 'Generate one-off metadata', 'btn btn-ghost btn-sm') + '</div>';
        if (hasCustom) {
            oneBody += '<div class="ar-custom-result ux-preview">' + heading('Saved custom-video metadata') +
                field('Custom title', input('meta-custom-title', 'text', str(get(customResult, 'title', 'title', '')), 'readonly aria-label="Saved custom title"', 'ux-input-wide')) +
                field('Custom description', textarea('meta-custom-desc', str(get(customResult, 'description', 'description', '')), 4, 'readonly aria-label="Saved custom description"', 'ux-input-wide')) +
                field('Custom tags', input('meta-custom-tags', 'text', str(customTags), 'readonly aria-label="Saved custom tags"', 'ux-input-wide')) +
                '<div class="ap-actions ux-actions">' + btn('metadata-copy-custom', ico('copy') + 'Copy all metadata', 'btn btn-secondary btn-sm') + '</div></div>';
        }
        html += panel('oneoff', 'Custom video - one-off metadata', 'A saved brief plus a real AI run; no local placeholder text.', '', oneBody);
        html += '</div>';
        return html;
    }
    function updatePreview(root) {
        if (!root) return;
        var t = q(root, 'meta-result-title'), d = q(root, 'meta-result-desc'), g = q(root, 'meta-result-tags');
        var pt = root.querySelector('#ap2-meta-preview-title'), pd = root.querySelector('#ap2-meta-preview-desc'), pg = root.querySelector('#ap2-meta-preview-tags');
        if (pt) pt.textContent = (t && t.value) || 'Untitled video';
        if (pd) pd.textContent = ((d && d.value) || 'Description preview appears here.').slice(0, 240);
        if (pg) pg.textContent = (g && g.value) || '';
    }

    /* ------------------------------------------------------------------ *
     * PANEL 3 - Thumbnail Template
     * ------------------------------------------------------------------ */
    var PROMPT_DEFAULT = 'Study the competitor thumbnails and write a reusable recipe.\nKeep {VIDEO_TITLE}, {VIDEO_SUMMARY} and {SPECIFIC_QUOTATIONS} exactly.\nReturn: observed_thumbnails, overlay text, font, colour, box, position, layout formula and click rules.';
    var STYLE_PRESETS = ['Bold', 'Clean', 'Editorial', 'High contrast', 'Story-driven'];
    function shelfOf(state, helpers) {
        return get(thumbOf(state, helpers), 'packagingShelf', 'packaging_shelf', null) || {};
    }
    function shelfVariants(state, helpers) {
        return arr(get(shelfOf(state, helpers), 'variants', 'variants', [])).filter(function (v, i) {
            return !ui.thumbnails.removed[itemId(v, i)];
        });
    }
    function deriveVariants(state, helpers) {
        var c = currentChannel(state, helpers) || {};
        var research = arr(get(c, 'research', 'research', []))[0] || {};
        var patterns = get(c, 'viralPackagingPatterns', 'viral_packaging_patterns', null);
        if (!arr(patterns).length) patterns = get(research, 'viralPackagingPatterns', 'viral_packaging_patterns', null);
        if (!arr(patterns).length) patterns = get(research, 'patterns', 'patterns', []);
        var observed = arr(get(thumbOf(state, helpers), 'observedPatterns', 'observed_patterns', []));
        var rows = arr(patterns).concat(observed).map(function (p) {
            if (isObj(p)) { var l = itemLabel(p, 0); return l ? str(l) : ''; }
            return str(p).trim();
        }).filter(Boolean);
        if (!rows.length) return null;
        var stamp = Date.now();
        return rows.slice(0, 3).map(function (p, i) {
            return {
                id: 'derived-' + stamp + '-' + i,
                title: 'Variant ' + (i + 1) + ': ' + p.slice(0, 90),
                summary: 'Derived from channel research pattern: ' + p.slice(0, 240),
                kind: i === 0 ? 'proven' : 'derived',
                source: 'channel-research',
                enabled: true,
                createdAt: new Date().toISOString()
            };
        });
    }
    function thumbMetrics(state, helpers) {
        var t = thumbOf(state, helpers), out = [];
        if (get(t, 'packagingShelf', 'packaging_shelf', null) !== null || get(shelfOf(state, helpers), 'variants', 'variants', null) !== null) {
            out.push({ label: 'Packaging variants', value: String(shelfVariants(state, helpers).length), title: 'Saved variants on the packaging shelf' });
        }
        var observed = get(t, 'observedPatterns', 'observed_patterns', null);
        if (observed !== null) out.push({ label: 'Observed patterns', value: String(arr(observed).length), title: 'Patterns observed in channel research' });
        var style = get(t, 'style', 'style', null);
        if (style !== null) out.push({ label: 'Style', value: str(style), title: 'Saved thumbnail style' });
        var by = get(t, 'generatedBy', 'generated_by', null);
        if (by !== null) out.push({ label: 'Template source', value: str(by), title: 'Source of the saved thumbnail template' });
        return out;
    }
    function renderThumbnails(state, helpers) {
        var t = thumbOf(state, helpers);
        var prompt = str(get(t, 'promptInstructions', 'prompt_instructions',
            get(t, 'promptTemplate', 'prompt_template', get(t, 'prompt', 'prompt', PROMPT_DEFAULT))));
        var headline = get(t, 'headline', 'headline', '');
        var subline = get(t, 'subline', 'subline', '');
        var style = ui.thumbnails.style || get(t, 'style', 'style', 'Bold');
        var variants = arr(get(t, 'variants', 'variants', []));
        var shelf = shelfVariants(state, helpers);
        var observed = arr(get(t, 'observedPatterns', 'observed_patterns', []));
        var by = get(t, 'generatedBy', 'generated_by', null);
        var html = '<div class="ar-content ar-content-thumbnails">';
        html += viewHead('Thumbnail Template',
            'Build a reusable thumbnail recipe from channel research. Image generation runs in Create Video with Google Flow; this view prepares the prompt and packaging variants.',
            'image');
        html += runStatus('thumbnails');
        html += metricRail(thumbMetrics(state, helpers));
        html += '<div class="ar-toolbar ar-toolbar-generate ap-actions ux-actions" role="toolbar" aria-label="Thumbnail template actions">' +
            btn('thumb-style-toggle', ico('sliders-horizontal') + 'Modify aesthetic', 'btn btn-ghost btn-sm') +
            btn('thumb-regenerate', ico('sparkles') + 'Regenerate template', 'btn btn-primary btn-sm') +
            btn('thumb-copy-prompt', ico('copy') + 'Copy prompt', 'btn btn-ghost btn-sm') +
            btn('thumb-reset-prompt', ico('rotate-ccw') + 'Reset prompt', 'btn btn-ghost btn-sm') +
            '</div>';
        html += '<div data-ap2-slot="test-result"></div><div data-ap2-slot="flow-notice"></div>';
        var autoBody = stateBox(by !== null ? 'success' : 'empty',
            by !== null ? 'Template generated by the channel AI chain (' + str(by) + ').'
                : 'No AI thumbnail template yet. Regenerate template runs the channel AI chain.',
            btn('thumbnails-save', ico('save') + 'Save', 'btn btn-secondary btn-sm'));
        autoBody += '<div class="ar-validation ap-actions ux-actions">' +
            chip((by !== null ? 'Autothumbnail test: template present' : 'Autothumbnail test: pending generation'), by !== null ? 'good' : 'warn') +
            chip((observed.length ? 'Pattern check: ' + observed.length + ' observed pattern(s)' : 'Pattern check: no observed patterns yet'), observed.length ? 'good' : 'warn') +
            '</div>' + note('Use ON to run the client autotester; three image variants are returned there.');
        html += panel('auto-test', 'Automatic thumbnail test', 'Honest statuses derived from saved channel data.', '', autoBody);
        var testBody = note('Pick a packaging variant and generate a YouTube thumbnail via Google Flow Image. This opens Create Video with your prompt prefilled; nothing is generated in this panel.');
        testBody += '<div class="ap-actions ux-actions">' +
            btn('thumb-test', ico('external-link') + 'Test thumbnail template in Create Video', 'btn btn-secondary btn-sm') +
            btn('thumb-generate', ico('external-link') + 'Generate variants in Create Video', 'btn btn-ghost btn-sm') + '</div>';
        html += panel('test', 'Test thumbnail template', 'Handoff only - the image is created in Create Video with Google Flow.', '', testBody);
        var oneBody = '<div class="ar-grid-2 ux-grid ap-grid ap-grid-2">' +
            field('Video topic', input('thumb-one-title', 'text', '', 'aria-label="Video topic" placeholder="Video topic (required)"', 'ux-input-wide')) +
            field('Summary / script', input('thumb-one-summary', 'text', '', 'aria-label="Summary or script" placeholder="Optional summary"', 'ux-input-wide')) + '</div>';
        oneBody += '<div class="ap-actions ux-actions">' +
            btn('thumb-oneoff', ico('external-link') + 'Generate thumbnail for this video', 'btn btn-ghost btn-sm') + '</div>' +
            note('Opens Create Video (Generate view) with this brief prefilled; Google Flow creates the image there.');
        html += panel('oneoff', 'Custom video - one-off thumbnail', 'A single-video handoff, not a local image generator.', '', oneBody);
        var modelBody = note('Connection checks use saved services. No image generation is tested by Run tests.');
        modelBody += '<div class="ap-actions ux-actions">' + btn('test-all', ico('plug') + 'Test connection', 'btn btn-ghost btn-sm') + '</div>';
        html += panel('model', 'Model connection', 'Connection diagnostics only.', '', modelBody);
        var promptBody = '<div class="ar-prompt-count ux-note">' + prompt.length + ' characters</div>' +
            textarea('thumb-prompt', prompt, 9, 'aria-label="Editable thumbnail design prompt"', 'ux-prompt ux-input-wide ar-prompt') +
            note('Keep the exact placeholders {VIDEO_TITLE}, {VIDEO_SUMMARY} and {SPECIFIC_QUOTATIONS}.') +
            '<div class="ap-actions ux-actions">' + btn('thumbnails-save', ico('save') + 'Save template', 'btn btn-secondary btn-sm') + '</div>';
        html += '<details class="ar-details ar-design-prompt"' + (ui.thumbnails.open === 'design' ? ' open' : '') + '>' +
            '<summary>' + btn('thumb-design-toggle', ico('chevron-right') + 'Editable design prompt', 'btn btn-ghost btn-sm') + '</summary>' + promptBody + '</details>';
        html += '<div class="ar-sources-row">' + heading('Visual sources') + visualSources() + '</div>';
        html += '<div class="ar-style-row">' + heading('Style presets') +
            '<div class="ar-candidates ap-actions ux-actions">' + STYLE_PRESETS.map(function (s) {
                var on = s === style;
                return '<button type="button" data-ap2="thumb-style" data-ap2-local="1" data-value="' + esc(s) + '" class="ar-chip ux-chip' + (on ? ' ux-chip-active is-selected' : '') + '" aria-pressed="' + (on ? 'true' : 'false') + '">' + esc(s) + '</button>';
            }).join('') + '</div>' +
            '<div class="ar-grid-2 ux-grid ap-grid ap-grid-2">' +
            field('Headline', input('thumb-headline', 'text', headline, 'aria-label="Headline"', 'ux-input-wide')) +
            field('Supporting line', input('thumb-subline', 'text', subline, 'aria-label="Supporting line"', 'ux-input-wide')) + '</div></div>';
        var genBody = variants.length ? '<div class="ar-grid-cards ux-grid ux-grid-cards">' + variants.map(function (v, i) {
            var url = safeImage(get(v, 'imageUrl', 'image_url', get(v, 'url', 'url', '')));
            var label = itemLabel(v, i);
            var vid = itemId(v, i);
            return '<figure class="ar-thumb-card ux-card">' +
                '<div class="ar-preview ux-preview">' +
                (url ? '<img src="' + esc(url) + '" alt="' + esc(label) + '" />' : '<div class="ux-empty-note">Image appears after generation in Create Video.</div>') +
                '</div><figcaption class="ux-card-body"><div class="ux-card-title">' + esc(label) + '</div>' +
                '<div class="ar-validation ap-actions ux-actions">' + chip(get(v, 'layout', 'layout', 'variant ' + (i + 1))) +
                (get(v, 'approved', 'approved', false) || ui.thumbnails.approved[vid] ? chip('Approved', 'good') : '') + '</div>' +
                '<div class="ap-actions ux-actions">' +
                btn('thumb-approve', ico('check') + 'Approve', 'btn btn-ghost btn-sm', 'data-id="' + esc(vid) + '"') +
                btn('thumb-regenerate-variant', ico('external-link') + 'Open Create Video', 'btn btn-ghost btn-sm', 'data-id="' + esc(vid) + '"') +
                '</div></figcaption></figure>';
        }).join('') + '</div>' : stateBox('empty', 'No thumbnails yet. Use Generate variants in Create Video to hand off your prompt; images appear here after you generate them there.');
        html += panel('generated', 'Generated thumbnails', 'Images are created in Create Video with Google Flow.', '', genBody);
        var shelfBody = '<div class="ap-actions ux-actions">' +
            btn('thumb-derive', ico('sparkles') + 'Derive variants from my niche', 'btn btn-secondary btn-sm') +
            chip(shelf.filter(function (v, i) {
                var sid = itemId(v, i);
                return get(v, 'enabled', 'enabled', true);
            }).length + ' enabled') + '</div>';
        shelfBody += shelf.length ? '<div class="ar-shelf">' + shelf.map(function (v, i) {
            var id = itemId(v, i), open = ui.thumbnails.open === id;
            var kind = get(v, 'kind', 'kind', '') === 'proven' ? 'proven packaging' : 'derived style';
            var source = str(get(v, 'source', 'source', 'channel-research'));
            var approved = get(v, 'approved', 'approved', false);
            var enabled = get(v, 'enabled', 'enabled', true);
            var body = open ? '<div class="ux-card-body ar-shelf-body"><div class="ux-note">' + esc(get(v, 'summary', 'summary', '')) + '</div>' +
                '<div class="ar-validation ap-actions ux-actions">' + chip(source) + chip(enabled ? 'Enabled' : 'Disabled', enabled ? 'good' : 'warn') + (approved ? chip('Approved', 'good') : '') + '</div>' +
                '<div class="ap-actions ux-actions">' +
                btn('thumb-variant-approve', approved ? 'Approved (saved)' : 'Approve as template', 'btn btn-ghost btn-sm', 'data-id="' + esc(id) + '"') +
                btn('thumb-variant-enable', enabled ? 'Disable' : 'Enable', 'btn btn-ghost btn-sm', 'data-id="' + esc(id) + '"') +
                btn('thumb-variant-remove', 'Remove from list', 'btn btn-ghost btn-sm', 'data-id="' + esc(id) + '"') +
                '</div></div>' : '';
            return '<div class="ar-shelf-item ux-card">' +
                '<button type="button" data-ap2="thumb-toggle" data-ap2-local="1" data-id="' + esc(id) + '" class="ar-shelf-toggle ux-btn ux-btn-ghost ux-card-head" aria-expanded="' + (open ? 'true' : 'false') + '">' +
                ico(open ? 'chevron-down' : 'chevron-right') +
                '<span class="ux-card-title">' + esc(itemLabel(v, i)) + '</span> ' + chip(kind) + (approved ? chip('Approved', 'good') : '') + '</button>' + body + '</div>';
        }).join('') + '</div>' : stateBox('empty', 'No packaging variants yet. Derive variants from my niche builds a shelf from saved channel research.',
            btn('thumb-derive', ico('sparkles') + 'Derive variants from my niche', 'btn btn-secondary btn-sm'));
        html += panel('shelf', 'Niche packaging variants', 'Derived from saved channel research and persisted on the channel.', '', shelfBody);
        html += '</div>';
        return html;
    }

    /* ------------------------------------------------------------------ *
     * Event delegation
     * ------------------------------------------------------------------ */
    function bindOnce(panel, root, handlers) {
        if (!root) return;
        root.__ap2Bound = root.__ap2Bound || {};
        if (root.__ap2Bound[panel]) return;
        root.__ap2Bound[panel] = true;
        function delegate(e) {
            var el = e.target && e.target.closest ? e.target.closest('[data-ap2]') : null;
            if (!el || !root.contains(el)) return;
            var name = el.getAttribute('data-ap2');
            if (handlers[name]) handlers[name](e, el);
        }
        root.addEventListener('click', delegate);
        root.addEventListener('change', delegate);
        root.addEventListener('input', delegate);
    }

    /* ---- Ideas handlers ---- */
    function makeIdeaHandlers() {
        var H = {};
        function st() { return cache.ideas ? cache.ideas.state : {}; }
        function hp() { return cache.ideas ? cache.ideas.helpers : null; }
        function rt() { return cache.ideas ? cache.ideas.root : null; }
        function update(fn, msg) {
            var ideas = collectIdeas(st(), hp());
            var next = fn(ideas);
            if (!next) return;
            act(hp(), 'ideas-update', ideaPatch(st(), hp(), next));
            if (msg) toast(hp(), 'success', msg);
        }
        H['ideas-generate'] = function () {
            var payload = { count: Math.min(100, Math.max(1, num(fieldVal(rt(), 'idea-count'), 10))) };
            var cid = channelId(st(), hp());
            if (cid) payload.id = cid;
            act(hp(), 'ideas-generate', payload);
        };
        H['idea-refill'] = function () {
            var target = Math.min(100, Math.max(1, num(fieldVal(rt(), 'idea-count'), 10)));
            var have = collectIdeas(st(), hp()).length;
            var count = Math.max(1, target - have);
            var payload = { count: count };
            var cid = channelId(st(), hp());
            if (cid) payload.id = cid;
            act(hp(), 'ideas-generate', payload);
        };
        H['idea-import-toggle'] = function () {
            var slot = rt().querySelector('[data-ap2-slot="import"]');
            if (slot) slot.hidden = !slot.hidden;
        };
        H['idea-paste-toggle'] = H['idea-import-toggle'];
        function cleanImportLine(s) { return str(s).replace(/\s+/g, ' ').trim(); }
        // Strip pasted bullets, bold marks and numbering: "**1. Title**" -> "Title".
        function cleanManualTitle(raw) {
            return cleanImportLine(raw)
                .replace(/^[*+\-\u2013\u2014]\s*/, '')
                .replace(/^\**\s*(?:\d+[.)])?\s*/, '')
                .replace(/[*_`]+$/, '')
                .trim().slice(0, 200);
        }
        // Reference parser: title/summary pairs on alternating non-empty
        // lines, with the legacy "Title | Summary" single-line form accepted.
        function parseManualIdeas(text, knownTitles) {
            var lines = str(text).split(/\r?\n/).map(cleanImportLine).filter(Boolean);
            var known = {};
            arr(knownTitles).forEach(function (t) {
                // Use the same normalizer as the pasted title, otherwise
                // "**1. Title**" would be imported twice.
                var k = cleanManualTitle(t).toLowerCase();
                if (k) known[k] = true;
            });
            var rows = [], i = 0;
            while (i < lines.length) {
                var titleText, summaryText;
                if (lines[i].indexOf(' | ') >= 0) {
                    var parts = lines[i].split(' | ');
                    titleText = parts.shift();
                    summaryText = parts.join(' | ');
                    i += 1;
                } else {
                    titleText = lines[i];
                    summaryText = i + 1 < lines.length ? lines[i + 1] : '';
                    i += 2;
                }
                var title = cleanManualTitle(titleText), key = title.toLowerCase();
                if (!title || known[key]) continue;
                known[key] = true;
                rows.push({ title: title, summary: cleanImportLine(summaryText).slice(0, 2000) });
            }
            return rows;
        }
        function importIdeas() {
            var text = fieldVal(rt(), 'idea-import-text');
            if (!str(text).trim()) { toast(hp(), 'error', 'Paste at least one idea title.'); return; }
            var existing = collectIdeas(st(), hp());
            var known = existing.map(function (i) { return get(i, 'title', 'title', ''); });
            var rows = parseManualIdeas(text, known);
            if (!rows.length) { toast(hp(), 'error', 'No new ideas found.'); return; }
            var batch = Date.now(), stamp = new Date(batch).toISOString(), cid = channelId(st(), hp());
            var fresh = rows.map(function (row, pos) {
                return {
                    id: 'manual-' + batch + '-' + pos + '-' + Math.random().toString(36).slice(2, 8),
                    channelId: cid, title: row.title, summary: row.summary,
                    score: 0, status: 'new', origin: 'manual', source: 'manual',
                    manualBatch: batch, manualPos: pos, createdAt: stamp, why: ''
                };
            });
            // New hand-added ideas go to the FRONT of the saved list.
            act(hp(), 'ideas-update', ideaPatch(st(), hp(), fresh.concat(existing)));
            toast(hp(), 'success', fresh.length + ' idea(s) added; they run first.');
        }
        H['idea-import-save'] = importIdeas;
        H['ideas-import'] = importIdeas;
        function setStatus(id, status) {
            update(function (ideas) {
                return ideas.map(function (idea, i) {
                    if (itemId(idea, i) !== str(id)) return idea;
                    var copy = Object.assign({}, idea);
                    copy.status = status;
                    return copy;
                });
            }, 'Idea updated.');
        }
        H['ideas-approve'] = function (e, el) { setStatus(el.getAttribute('data-id'), 'approved'); };
        H['idea-approve'] = H['ideas-approve'];
        H['idea-reject'] = function (e, el) { setStatus(el.getAttribute('data-id'), 'rejected'); };
        H['idea-archive'] = function (e, el) { setStatus(el.getAttribute('data-id'), 'archived'); };
        H['idea-remove'] = function (e, el) {
            update(function (ideas) { return ideas.filter(function (idea, i) { return itemId(idea, i) !== str(el.getAttribute('data-id')); }); }, 'Idea removed.');
        };
        H['idea-variant'] = function (e, el) {
            var id = el.getAttribute('data-id');
            var kind = str(el.textContent).replace(/^Use\s+/, '').replace(/\s+title$/, '');
            update(function (ideas) {
                return ideas.map(function (idea, i) {
                    if (itemId(idea, i) !== str(id)) return idea;
                    var v = get(worldOf(idea), 'variants', 'variants', {}) || {};
                    var text = get(v, kind, kind, null);
                    if (!text) return idea;
                    var copy = Object.assign({}, idea);
                    copy.title = text;
                    return copy;
                });
            }, 'Title updated.');
        };
        H['idea-why'] = function (e, el) {
            var id = el.getAttribute('data-id');
            ui.ideas.why = ui.ideas.why === id ? '' : id;
            rerender('ideas');
        };
        H['idea-why-save'] = function (e, el) {
            var id = str(el.getAttribute('data-id'));
            var note = fieldVal(rt(), 'idea-why-note-' + id);
            var found = false;
            update(function (ideas) {
                return ideas.map(function (idea, i) {
                    if (itemId(idea, i) !== id) return idea;
                    var copy = Object.assign({}, idea);
                    copy.why = note;
                    var w = worldOf(idea);
                    // Only touch worldClass.repair when the research field
                    // already exists; never fabricate a world-class field.
                    if (isObj(w) && Object.prototype.hasOwnProperty.call(w, 'repair')) {
                        var wc = Object.assign({}, w);
                        wc.repair = note;
                        if (isObj(get(idea, 'worldClass', 'worldClass', null))) copy.worldClass = wc;
                        else copy.world_class = wc;
                    }
                    found = true;
                    return copy;
                });
            });
            if (found) toast(hp(), 'success', 'Why note saved.');
        };
        H['idea-write-script'] = function (e, el) {
            var id = str(el.getAttribute('data-id'));
            var found = collectIdeas(st(), hp()).filter(function (idea, i) { return itemId(idea, i) === id; })[0];
            var prompt = found ? str(get(found, 'title', 'title', '')) + '\n\n' + str(get(found, 'summary', 'summary', '')) : '';
            handoff(prompt, hp(), rt());
        };
        H['idea-tick'] = function (e, el) {
            if (e.type !== 'change') return;
            var id = el.getAttribute('data-id');
            if (el.checked) ui.ideas.selected[id] = true; else delete ui.ideas.selected[id];
            rerender('ideas');
        };
        H['idea-select-all'] = function () {
            filteredIdeas(ideasOf(st(), hp())).forEach(function (r) { ui.ideas.selected[r.id] = true; });
            rerender('ideas');
        };
        H['idea-clear-ticks'] = function () { ui.ideas.selected = {}; rerender('ideas'); };
        H['idea-delete-ticked'] = function () {
            var ids = ui.ideas.selected;
            update(function (ideas) { return ideas.filter(function (idea, i) { return !ids[itemId(idea, i)]; }); }, 'Ticked ideas deleted.');
            ui.ideas.selected = {};
        };
        H['idea-remove-all'] = function () { update(function () { return []; }, 'All ideas removed.'); };
        H['idea-pin'] = function (e, el) {
            var id = str(el.getAttribute('data-id'));
            var current = collectIdeas(st(), hp()).filter(function (idea, i) { return itemId(idea, i) === id; })[0];
            if (!current) { toast(hp(), 'error', 'Idea not found.'); return; }
            var next = !pinnedOf(current);
            update(function (ideas) {
                return ideas.map(function (idea, i) {
                    if (itemId(idea, i) !== id) return idea;
                    var copy = Object.assign({}, idea);
                    copy.pinned = next;
                    return copy;
                });
            }, next ? 'Idea pinned.' : 'Idea unpinned.');
        };
        function ideaIsUsed(idea) {
            return statusOf(idea) === 'used' || hasValue(str(get(idea, 'scriptPath', 'script_path', '')));
        }
        H['idea-clear-used'] = function () {
            var used = collectIdeas(st(), hp()).filter(ideaIsUsed);
            if (!used.length) { toast(hp(), 'error', 'No used ideas to clear.'); return; }
            update(function (ideas) { return ideas.filter(function (idea) { return !ideaIsUsed(idea); }); },
                used.length + ' used idea(s) cleared.');
        };
        H['idea-export-csv'] = function () {
            var rows = filteredIdeas(collectIdeas(st(), hp()));
            if (!rows.length) { toast(hp(), 'error', 'No ideas to export.'); return; }
            function cell(v) {
                var text = str(v === null || v === undefined ? '' : v);
                // A quoted CSV cell is still evaluated as a formula by Excel
                // and Sheets when it starts with one of these characters.
                if (/^[=+\-@\t\r]/.test(text)) text = "'" + text;
                return '"' + text.replace(/"/g, '""') + '"';
            }
            var header = ['title', 'summary', 'status', 'score', 'origin', 'why'].map(cell).join(',');
            var body = rows.map(function (r) {
                var idea = r.idea;
                return [
                    get(idea, 'title', 'title', ''), get(idea, 'summary', 'summary', ''),
                    statusOf(idea), scoreOf(idea),
                    get(idea, 'origin', 'origin', get(idea, 'source', 'source', '')),
                    get(idea, 'why', 'why', '')
                ].map(cell).join(',');
            }).join('\r\n');
            var csv = header + '\r\n' + body + '\r\n';
            try {
                var W = typeof window !== 'undefined' ? window : {};
                var D = typeof document !== 'undefined' ? document : null;
                var BlobCtor = W.Blob || (typeof Blob !== 'undefined' ? Blob : null);
                var urlApi = W.URL || (typeof URL !== 'undefined' ? URL : null);
                if (!D || !D.body || typeof BlobCtor !== 'function' || !urlApi ||
                    typeof urlApi.createObjectURL !== 'function') throw new Error('Download unsupported');
                var url = urlApi.createObjectURL(new BlobCtor([csv], { type: 'text/csv;charset=utf-8' }));
                var a = D.createElement('a');
                a.href = url;
                a.download = 'idea-studio-ideas.csv';
                D.body.appendChild(a);
                a.click();
                D.body.removeChild(a);
                setTimeout(function () { urlApi.revokeObjectURL(url); }, 0);
                toast(hp(), 'success', rows.length + ' idea(s) exported to CSV.');
            } catch (e) {
                toast(hp(), 'error', 'CSV export failed: ' + ((e && e.message) || 'unknown error'));
            }
        };
        H['ideas-run-order'] = function () {
            var ideas = collectIdeas(st(), hp());
            if (!ideas.some(function (i) { return statusOf(i) === 'approved'; })) {
                toast(hp(), 'error', 'Approve at least one idea before starting a run.');
                return;
            }
            // Same hard invariant as the view: hand-added ideas lead, then
            // (in Best mode) generated ideas are score-sorted behind them.
            var ordered = sortIdeaRows(ideas.map(function (idea, i) { return { idea: idea, i: i }; }),
                ui.ideas.sort !== 'manual').map(function (r) { return r.idea; });
            var cid = channelId(st(), hp());
            var save = act(hp(), 'ideas-update', ideaPatch(st(), hp(), ordered));
            var start = function () {
                var payload = cid ? { channelIds: [cid] } : {};
                act(hp(), 'run-start', payload);
                toast(hp(), 'info', 'Production order saved; run requested for approved ideas.');
            };
            if (save && typeof save.then === 'function') save.then(function (res) { if (!res || res.ok !== false) start(); });
            else start();
        };
        H['idea-sort-best'] = function () { ui.ideas.sort = 'best'; rerender('ideas'); };
        H['idea-sort-manual'] = function () { ui.ideas.sort = 'manual'; rerender('ideas'); };
        H['idea-clear-filters'] = function () { ui.ideas.query = ''; ui.ideas.min = 0; ui.ideas.sort = 'best'; rerender('ideas'); };
        H['idea-search'] = function (e, el) {
            if (e.type !== 'input') return;
            ui.ideas.query = el.value;
            // Keep the input node in place: no focus or caret restoration is
            // needed, and IME composition is not interrupted mid-word.
            refreshIdeaList();
        };
        H['idea-min'] = function (e, el) {
            if (e.type !== 'input' && e.type !== 'change') return;
            ui.ideas.min = num(el.value, 0);
            refreshIdeaList();
        };
        return H;
    }
    function attachIdeaExtras() {
        var root = cache.ideas ? cache.ideas.root : null;
        if (!root) return;
        root.__ap2IdeaExtras = root.__ap2IdeaExtras || {};
        if (root.__ap2IdeaExtras.bound) return;
        root.__ap2IdeaExtras.bound = true;
        root.addEventListener('change', function (e) {
            var el = e.target;
            if (!el || !el.getAttribute) return;
            var id = el.getAttribute('data-ap2-id');
            if (!id || id.indexOf('idea-title-') !== 0) return;
            var ideaId = id.replace('idea-title-', '');
            var ideas = collectIdeas(cache.ideas.state, cache.ideas.helpers);
            var next = ideas.map(function (idea, i) {
                if (itemId(idea, i) !== ideaId) return idea;
                var copy = Object.assign({}, idea);
                copy.title = el.value;
                return copy;
            });
            act(cache.ideas.helpers, 'ideas-update', ideaPatch(cache.ideas.state, cache.ideas.helpers, next));
        });
        var dragId = null;
        root.addEventListener('dragstart', function (e) {
            var card = e.target && e.target.closest ? e.target.closest('[data-ap2-card]') : null;
            if (!card) return;
            dragId = card.getAttribute('data-ap2-card');
            try { e.dataTransfer.setData('text/plain', dragId); e.dataTransfer.effectAllowed = 'move'; } catch (err) {}
        });
        root.addEventListener('dragover', function (e) { if (dragId) e.preventDefault(); });
        root.addEventListener('drop', function (e) {
            var card = e.target && e.target.closest ? e.target.closest('[data-ap2-card]') : null;
            if (!card || !dragId) return;
            e.preventDefault();
            var target = card.getAttribute('data-ap2-card'), from = dragId;
            dragId = null;
            if (!from || from === target) return;
            var ideas = collectIdeas(cache.ideas.state, cache.ideas.helpers);
            var ids = filteredIdeas(ideas).map(function (r) { return r.id; });
            var a = ids.indexOf(from), b = ids.indexOf(target);
            if (a < 0 || b < 0) return;
            ids.splice(b, 0, ids.splice(a, 1)[0]);
            var byId = {};
            ideas.forEach(function (idea, i) { byId[itemId(idea, i)] = idea; });
            ui.ideas.sort = 'manual';
            act(cache.ideas.helpers, 'ideas-update', ideaPatch(cache.ideas.state, cache.ideas.helpers, ids.map(function (id) { return byId[id]; }).filter(Boolean)));
        });
        root.addEventListener('dragend', function () { dragId = null; });
    }

    /* ---- Metadata handlers ---- */
    function makeMetaHandlers() {
        var H = {};
        function st() { return cache.metadata ? cache.metadata.state : {}; }
        function hp() { return cache.metadata ? cache.metadata.helpers : null; }
        function rt() { return cache.metadata ? cache.metadata.root : null; }
        function tagList(v, limit) {
            var list = str(v).split(',').map(function (t) { return t.trim(); }).filter(Boolean);
            // The Metadata Command Center allows up to 15 tags. Cap at the
            // save boundary so a hand-edited result cannot persist more than
            // the generator/normalizer would allow.
            return typeof limit === 'number' ? list.slice(0, limit) : list;
        }
        function tooManyTags(v) { return tagList(v).length > 15; }
        function savePayload(p) {
            var payload = { patch: p };
            var cid = channelId(st(), hp());
            if (cid) payload.id = cid;
            return payload;
        }
        function patch(extra) {
            return savePayload(Object.assign({
                promptInstructions: promptOf(rt()),
                descriptionTemplate: promptOf(rt()),
                tags: fieldVal(rt(), 'meta-tags'),
                formattingRules: fieldVal(rt(), 'meta-rules')
            }, extra || {}));
        }
        // Template save and regenerate share this validation because they
        // persist the editable prompt and advanced tag list. One-off and Save
        // result use savePayload() with only their own fields, so they must
        // not be blocked by unrelated unsaved template state.
        function blockInvalidSave(root, extraErrors) {
            var prompt = promptOf(root);
            var errors = REQUIRED_PLACEHOLDERS.filter(function (p) { return prompt.indexOf(p) < 0; })
                .map(function (p) { return 'Add the missing ' + (PLACEHOLDER_LABELS[p] || 'placeholder') + ' placeholder'; });
            if (tooManyTags(fieldVal(root, 'meta-tags'))) errors.push('Use 15 tags or fewer');
            errors = errors.concat(extraErrors || []);
            if (!errors.length) return false;
            toast(hp(), 'error', errors.join('; ') + '.');
            var slot = root && root.querySelector ? root.querySelector('[data-ap2-slot="validation"]') : null;
            if (slot) slot.innerHTML = validationHtml(root);
            icons();
            return true;
        }
        // act() always resolves. A resolved {ok:false} is still a failure and
        // must not be mistaken for a successful save.
        function afterSave(res, runMsg) {
            if (!res || res.ok === false) {
                var msg = res && str(res.message).trim() ? str(res.message) : 'Could not save metadata.';
                setRun('metadata', 'error', msg);
                rerender('metadata');
                return false;
            }
            setRun('metadata', 'busy', runMsg);
            return true;
        }
        H['metadata-save'] = function () {
            if (blockInvalidSave(rt())) return;
            act(hp(), 'metadata-save', patch());
        };
        // Real generation: capture the edited fields FIRST. Re-rendering from
        // the cached (stale) state before patch() would silently discard them.
        H['metadata-generate'] = function () {
            var cid = channelId(st(), hp());
            if (!cid) { setRun('metadata', 'error', 'Select a channel before generating.'); rerender('metadata'); return; }
            if (blockInvalidSave(rt())) return;
            var p = patch();
            setRun('metadata', 'busy', 'Saving the prompt and running the channel AI chain...');
            act(hp(), 'metadata-save', p).then(function (res) {
                if (!afterSave(res, 'Generating metadata with the channel AI chain...')) return;
                // The saved oneOff brief is picked up by the real chain through
                // the channel's stored metadata (main.js metadataBrief).
                generateWithAi('metadata', 'Generating metadata with the channel AI chain...');
            });
        };
        H['metadata-save-result'] = function () {
            var root = rt();
            var title = fieldVal(root, 'meta-result-title');
            var desc = fieldVal(root, 'meta-result-desc');
            var tagsCsv = fieldVal(root, 'meta-result-tags');
            if (!str(title).trim() && !str(desc).trim() && !str(tagsCsv).trim()) {
                toast(hp(), 'error', 'Nothing to save: refine the generated result first.');
                return;
            }
            if (tooManyTags(tagsCsv)) {
                toast(hp(), 'error', 'Use 15 tags or fewer before saving the edited result.');
                return;
            }
            var tags = tagList(tagsCsv, 15);
            // Mirror the edited result to top-level fields as well: stage 6's
            // read-only view and downstream video creation read those, not
            // only metadata.generated.
            act(hp(), 'metadata-save', savePayload({
                title: title,
                description: desc,
                tags: tags,
                generated: { title: title, description: desc, tags: tags }
            })).then(function (res) {
                if (res && res.ok !== false) toast(hp(), 'success', 'Edited result saved.');
            });
        };
        H['metadata-copy'] = function () {
            var text = promptOf(rt()) + '\n\nTAGS:\n' + fieldVal(rt(), 'meta-tags') + '\n\nFORMATTING RULES:\n' + fieldVal(rt(), 'meta-rules');
            copyText(hp(), text, 'Prompt copied.');
        };
        H['metadata-copy-result'] = function () {
            var text = fieldVal(rt(), 'meta-result-title') + '\n\n' + fieldVal(rt(), 'meta-result-desc') + '\n\nTAGS:\n' + fieldVal(rt(), 'meta-result-tags');
            copyText(hp(), text, 'Result copied.');
        };
        H['metadata-reset'] = function () {
            var root = rt();
            var box = q(root, 'meta-prompt');
            if (!box) return;
            box.value = META_PROMPT_DEFAULT;
            var mirror = q(root, 'meta-description');
            if (mirror) mirror.value = META_PROMPT_DEFAULT;
            var slot = root.querySelector('[data-ap2-slot="validation"]');
            if (slot) slot.innerHTML = validationHtml(root);
            updatePreview(root);
            icons();
            toast(hp(), 'success', 'Prompt reset - press Save template to keep it.');
        };
        H['metadata-oneoff'] = function () {
            var root = rt();
            var title = fieldVal(root, 'meta-one-title').trim();
            if (!title) { toast(hp(), 'error', 'Enter a video topic first.'); return; }
            var cid = channelId(st(), hp());
            if (!cid) { setRun('metadata', 'error', 'Select a channel before generating.'); rerender('metadata'); return; }
            var brief = { title: title, summary: fieldVal(root, 'meta-one-summary') };
            // Persist the brief first so it survives generation, is editable on
            // the next render, and reaches the channel AI chain as saved data.
            var p = savePayload({ oneOff: brief });
            setRun('metadata', 'busy', 'Saving the one-off brief...');
            act(hp(), 'metadata-save', p).then(function (res) {
                if (!afterSave(res, 'Generating custom metadata for one video...')) return;
                setRun('metadata', 'busy', 'Generating custom metadata for one video...');
                // A dedicated real AI action for one video - not the full
                // channel chain, and no locally fabricated metadata text.
                act(hp(), 'metadata-oneoff', { id: cid, brief: brief }).then(function (out) {
                    if (!out || out.ok === false) {
                        setRun('metadata', 'error', (out && out.error) ? str(out.error) : 'One-off metadata generation failed.');
                    } else {
                        setRun('metadata', 'success', 'Custom metadata generated and saved for this video.');
                    }
                    rerender('metadata');
                });
            });
        };
        H['metadata-copy-custom'] = function () {
            var root = rt();
            var text = fieldVal(root, 'meta-custom-title') + '\n\n' + fieldVal(root, 'meta-custom-desc') +
                '\n\nTAGS:\n' + fieldVal(root, 'meta-custom-tags');
            copyText(hp(), text, 'Custom metadata copied.');
        };
        return H;
    }

    /* ---- Thumbnail handlers ---- */
    function makeThumbHandlers() {
        var H = {};
        function st() { return cache.thumbnails ? cache.thumbnails.state : {}; }
        function hp() { return cache.thumbnails ? cache.thumbnails.helpers : null; }
        function rt() { return cache.thumbnails ? cache.thumbnails.root : null; }
        function patch(extra) {
            var p = Object.assign({
                promptInstructions: fieldVal(rt(), 'thumb-prompt'),
                headline: fieldVal(rt(), 'thumb-headline'),
                subline: fieldVal(rt(), 'thumb-subline'),
                style: ui.thumbnails.style || get(thumbOf(st(), hp()), 'style', 'style', 'Bold')
            }, extra || {});
            var payload = { patch: p };
            var cid = channelId(st(), hp());
            if (cid) payload.id = cid;
            return payload;
        }
        H['thumbnails-save'] = function () { act(hp(), 'thumbnails-save', patch()); };
        // Regeneration uses the real AI chain, not a local recipe string.
        H['thumb-regenerate'] = function () {
            var cid = channelId(st(), hp());
            if (!cid) { setRun('thumbnails', 'error', 'Select a channel before regenerating.'); rerender('thumbnails'); return; }
            var saved = act(hp(), 'thumbnails-save', patch());
            if (saved && typeof saved.then === 'function') saved.then(function () {
                generateWithAi('thumbnails', 'Regenerating the thumbnail template with the channel AI chain...');
            });
        };
        // Image work stays an explicit handoff to the app's own Create Video.
        H['thumb-generate'] = function () { handoff(fieldVal(rt(), 'thumb-prompt'), hp(), rt()); };
        H['thumb-test'] = function () { handoff(fieldVal(rt(), 'thumb-prompt'), hp(), rt()); };
        H['flow-open'] = function () { handoff(fieldVal(rt(), 'thumb-prompt'), hp(), rt()); };
        H['thumb-oneoff'] = function () {
            var title = fieldVal(rt(), 'thumb-one-title').trim();
            if (!title) { toast(hp(), 'error', 'Enter a video topic first.'); return; }
            handoff(title + '\n' + fieldVal(rt(), 'thumb-one-summary') + '\n' + fieldVal(rt(), 'thumb-prompt'), hp(), rt());
        };
        H['thumb-style-toggle'] = function () {
            var box = rt().querySelector('.ar-style-row');
            if (box && box.scrollIntoView) box.scrollIntoView({ block: 'nearest' });
        };
        H['thumb-design-toggle'] = function (e, el) {
            if (e && typeof e.preventDefault === 'function') e.preventDefault();
            var d = el.closest ? el.closest('details') : null;
            if (d) { ui.thumbnails.open = d.open ? '' : 'design'; rerender('thumbnails'); }
        };
        H['thumb-style'] = function (e, el) { ui.thumbnails.style = el.getAttribute('data-value'); rerender('thumbnails'); };
        H['thumb-copy-prompt'] = function () { copyText(hp(), fieldVal(rt(), 'thumb-prompt'), 'Prompt copied.'); };
        H['thumb-reset-prompt'] = function () {
            var box = q(rt(), 'thumb-prompt');
            if (box) { box.value = PROMPT_DEFAULT; toast(hp(), 'success', 'Prompt reset - press Save template to keep it.'); }
        };
        H['test-all'] = function () {
            var slot = rt().querySelector('[data-ap2-slot="test-result"]');
            if (slot) slot.innerHTML = stateBox('busy', 'Running connection tests...');
            var done = function (res) {
                if (slot) slot.innerHTML = testResultsHtml(res);
                icons();
            };
            var cid = channelId(st(), hp());
            var p = act(hp(), 'test-all', cid ? { id: cid } : {});
            if (p && typeof p.then === 'function') p.then(done, function () { done(null); });
            else done(p);
        };
        function persistShelf(next, msg) {
            var t = thumbOf(st(), hp());
            t.packagingShelf = { variants: next };
            act(hp(), 'thumbnails-save', patch({ packagingShelf: { variants: next } }));
            if (msg) toast(hp(), 'success', msg);
            rerender('thumbnails');
        }
        function persistVariants(next, msg) {
            var t = thumbOf(st(), hp());
            t.variants = next;
            act(hp(), 'thumbnails-save', patch({ variants: next }));
            if (msg) toast(hp(), 'success', msg);
            rerender('thumbnails');
        }
        // Derivation reads real saved research and persists through the
        // existing thumbnails-save action; no fabricated pattern text.
        H['thumb-derive'] = function () {
            var next = deriveVariants(st(), hp());
            if (!next) {
                setRun('thumbnails', 'error', 'No research patterns are saved for this channel yet. Analyze the channel first, then derive variants.');
                rerender('thumbnails');
                return;
            }
            var existing = shelfVariants(st(), hp()).filter(function (v) { return str(get(v, 'source', 'source', '')) !== 'channel-research'; });
            persistShelf(existing.concat(next), next.length + ' packaging variant(s) derived from channel research and saved.');
        };
        H['thumb-approve'] = function (e, el) {
            var id = str(el.getAttribute('data-id'));
            var rows = arr(get(thumbOf(st(), hp()), 'variants', 'variants', []));
            if (!rows.length) {
                setRun('thumbnails', 'error', 'No saved thumbnail variants to approve. Generate variants in Create Video first.');
                rerender('thumbnails');
                return;
            }
            persistVariants(rows.map(function (v, i) {
                if (itemId(v, i) !== id) return v;
                var copy = Object.assign({}, v); copy.approved = true; return copy;
            }), 'Thumbnail approved and saved.');
        };
        H['thumb-regenerate-variant'] = function () { handoff(fieldVal(rt(), 'thumb-prompt'), hp(), rt()); };
        H['thumb-toggle'] = function (e, el) {
            var id = el.getAttribute('data-id');
            ui.thumbnails.open = ui.thumbnails.open === id ? '' : id;
            rerender('thumbnails');
        };
        H['thumb-variant-approve'] = function (e, el) {
            var id = str(el.getAttribute('data-id'));
            persistShelf(shelfVariants(st(), hp()).map(function (v, i) {
                if (itemId(v, i) !== id) return v;
                var copy = Object.assign({}, v); copy.approved = true; return copy;
            }), 'Variant approved and saved.');
        };
        H['thumb-variant-enable'] = function (e, el) {
            var id = str(el.getAttribute('data-id'));
            persistShelf(shelfVariants(st(), hp()).map(function (v, i) {
                if (itemId(v, i) !== id) return v;
                var copy = Object.assign({}, v); copy.enabled = !get(v, 'enabled', 'enabled', true); return copy;
            }), 'Variant state saved.');
        };
        H['thumb-variant-remove'] = function (e, el) {
            var id = str(el.getAttribute('data-id'));
            persistShelf(shelfVariants(st(), hp()).filter(function (v, i) { return itemId(v, i) !== id; }), 'Variant removed and saved.');
        };
        return H;
    }

    /* ------------------------------------------------------------------ *
     * Public API - render must be called before bind so the cache is warm
     * ------------------------------------------------------------------ */
    var API = {
        ideas: {
            render: function (state, helpers) {
                var c = cache.ideas || {};
                remember('ideas', c.root, state, helpers);
                return renderIdeas(state, helpers);
            },
            bind: function (root, helpers) {
                var c = cache.ideas || {};
                remember('ideas', root, c.state, helpers);
                bindOnce('ideas', root, makeIdeaHandlers());
                attachIdeaExtras();
            }
        },
        metadata: {
            render: function (state, helpers) {
                var c = cache.metadata || {};
                remember('metadata', c.root, state, helpers);
                return renderMetadata(state, helpers);
            },
            bind: function (root, helpers) {
                var c = cache.metadata || {};
                remember('metadata', root, c.state, helpers);
                bindOnce('metadata', root, makeMetaHandlers());
                if (!root.__ap2MetaInput) {
                    root.__ap2MetaInput = true;
                    root.addEventListener('input', function (e) {
                        var t = e.target;
                        if (t && t.getAttribute) {
                            var id = t.getAttribute('data-ap2-id');
                            if (id === 'meta-prompt') {
                                var mirror = q(root, 'meta-description');
                                if (mirror) mirror.value = t.value;
                            }
                            if (t.getAttribute('data-ap2-validate') || id === 'meta-prompt') {
                                var slot = root.querySelector('[data-ap2-slot="validation"]');
                                if (slot) slot.innerHTML = validationHtml(root);
                                icons();
                            }
                        }
                        updatePreview(root);
                    });
                }
                updatePreview(root);
            }
        },
        thumbnails: {
            render: function (state, helpers) {
                var c = cache.thumbnails || {};
                remember('thumbnails', c.root, state, helpers);
                return renderThumbnails(state, helpers);
            },
            bind: function (root, helpers) {
                var c = cache.thumbnails || {};
                remember('thumbnails', root, c.state, helpers);
                bindOnce('thumbnails', root, makeThumbHandlers());
            }
        }
    };

    AP2.ideas = API.ideas;
    AP2.metadata = API.metadata;
    AP2.thumbnails = API.thumbnails;
    icons();
})();
