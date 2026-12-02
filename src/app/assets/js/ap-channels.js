/* VidPulse - ROUND 55 Autopilot Control Room: niche choice, script template,
 * channel creation. Every mutation goes through helpers.action(); the generic
 * autopilot-v2 router skips our controls because they carry data-ap2-local.
 * All new presentation classes are scoped ar-*. No hard-coded generation.
 */
(function () {
    'use strict';

    var AP2 = window.AP2 || (window.AP2 = {});

    // Local UI memory only. Autopilot data always comes from render(state).
    var ui = {
        state: null,
        prompt: {},          // channelId -> editable prompt draft
        versions: {},        // channelId -> [{label, prompt}]
        pickedAngle: {},     // channelId -> angle id
        hiddenAngles: {},    // channelId -> {id:true}
        strategy: {},        // channelId -> micro|bend|same
        brand: {},           // channelId -> {name:[],description:[],logo:[],banner:[],selected:''}
        autoApprove: {},     // channelId -> checkbox state
        formula: 0,
        confirmDelete: '',
        notice: {},          // panel -> message
        noticeKind: {},      // panel -> error|warn|success
        tracker: null,       // live script-template generation tracker
        stageSub: null,
        bound: {}
    };

    var STRATEGIES = [
        ['same', 'Same niche', 'Copy the proven market and format as it is. Safest, most competition.'],
        ['micro', 'Micro niche', 'A narrow slice of this market for one clear audience. Less competition, loyal viewers.'],
        ['bend', 'Niche bending', "Keep this channel's winning format and move it into a different market where it is rare."]
    ];
    // CONTRACT.md ROUND 45/55: exactly four recognized placeholders.
    var PLACEHOLDERS = ['topic', 'audience', 'hook', 'cta'];
    var FORMULAS = [
        'Open with a curiosity gap: name the question the viewer must answer.',
        'Insert a pattern interrupt every 8-12 seconds to hold retention.',
        'Deliver the payoff before the call to action, then loop back to the hook.',
        'Stack one concrete result, one contrast and one stakes line in the first 15 seconds.'
    ];
    var BRAND_STEPS = [
        ['name', 'Channel name'], ['description', 'About'],
        ['logo', 'Logo prompt'], ['banner', 'Banner prompt']
    ];
    var STAGES = [
        ['research', 'Researching channel'],
        ['transcripts', 'Preparing transcripts'],
        ['script_template', 'Generating script template'],
        ['video_ideas', 'Generating video ideas'],
        ['metadata', 'Generating metadata'],
        ['thumbnail_template', 'Building thumbnail template'],
        ['channel_creation', 'Preparing channel draft'],
        ['saved', 'Saving workspace']
    ];

    /* ------------------------------------------------------------------ utils */
    function escOf(helpers) {
        if (helpers && typeof helpers.esc === 'function') return helpers.esc;
        return function (v) {
            if (v === null || v === undefined) return '';
            return String(v).replace(/[&<>"']/g, function (c) {
                return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' }[c];
            });
        };
    }
    function arr(v) { return Array.isArray(v) ? v : []; }
    function str(v) { return v === null || v === undefined ? '' : String(v); }
    function num(v, d) { var n = Number(v); return isFinite(n) ? n : (d || 0); }
    function label(item, i) {
        if (item === null || item === undefined) return 'Item ' + (i + 1);
        if (typeof item !== 'object') return str(item);
        var keys = ['title', 'name', 'label', 'text', 'angle', 'headline', 'query', 'phrase', 'url', 'id'];
        for (var k = 0; k < keys.length; k++) if (item[keys[k]]) return str(item[keys[k]]);
        return 'Item ' + (i + 1);
    }
    function itemId(item, i) {
        if (item && typeof item === 'object') {
            var keys = ['id', 'angleId', 'videoId', 'url', 'title', 'name', 'text'];
            for (var k = 0; k < keys.length; k++) {
                if (item[keys[k]] !== null && item[keys[k]] !== undefined) return str(item[keys[k]]);
            }
        }
        return str(i);
    }
    function meta(item) {
        if (!item || typeof item !== 'object') return '';
        var keys = ['description', 'summary', 'reason', 'why', 'notes', 'category', 'source'];
        var out = [];
        for (var k = 0; k < keys.length; k++) {
            if (item[keys[k]] !== null && item[keys[k]] !== undefined && item[keys[k]] !== '') out.push(str(item[keys[k]]));
        }
        return out.join(' · ');
    }
    function channelsOf(state, helpers) {
        if (helpers && typeof helpers.allChannels === 'function') return arr(helpers.allChannels(state));
        var out = [];
        arr(state && state.channels).forEach(function (c) {
            out.push(c);
            arr(c.children).forEach(function (child) { out.push(child); });
        });
        return out;
    }
    function currentOf(state, helpers) {
        var c = null;
        if (helpers && typeof helpers.currentChannel === 'function') c = helpers.currentChannel();
        if (typeof c === 'string') {
            var found = channelsOf(state, helpers).filter(function (x) { return str(x && x.id) === c; });
            c = found[0] || null;
        }
        return c || channelsOf(state, helpers)[0] || null;
    }
    function selectChannel(helpers, id) {
        if (helpers && typeof helpers.setCurrent === 'function') helpers.setCurrent(id);
    }
    function action(helpers, name, payload) {
        if (!helpers || typeof helpers.action !== 'function') return undefined;
        return helpers.action(name, payload);
    }
    function refresh(helpers) {
        if (helpers && typeof helpers.refresh === 'function') helpers.refresh();
    }
    function val(id) { var e = document.getElementById(id); return e ? e.value : ''; }
    function isChecked(id) { var e = document.getElementById(id); return !!(e && e.checked); }
    function errorText(res, fallback) {
        if (!res) return fallback || 'The action could not be completed.';
        if (typeof res === 'string') return res;
        var msg = str(res.message || res.error || '');
        var code = str(res.code || '');
        if (code && msg) return code + ': ' + msg;
        return msg || fallback || 'The action could not be completed.';
    }
    function setNotice(key, msg, kind) {
        ui.notice[key] = str(msg);
        ui.noticeKind[key] = kind || 'error';
    }
    function noticeHtml(esc, key) {
        var msg = ui.notice[key];
        if (!msg) return '';
        var kind = ui.noticeKind[key] || 'error';
        var role = kind === 'error' ? ' role="alert"' : ' role="status"';
        return '<div class="ar-notice ar-notice-' + esc(kind) + '"' + role + '>' + esc(msg) + '</div>';
    }
    function runAct(helpers, key, name, payload, onOk, onFail) {
        setNotice(key, '');
        var res;
        try { res = action(helpers, name, payload); }
        catch (e) {
            setNotice(key, 'Action failed: ' + (e && e.message ? e.message : 'unknown error'));
            if (onFail) onFail(null);
            refresh(helpers);
            return null;
        }
        function settle(r) {
            if (!r || r.ok === false) {
                setNotice(key, errorText(r, name + ' failed.'), 'error');
                if (onFail) onFail(r);
                refresh(helpers);
                return;
            }
            if (onOk) onOk(r);
        }
        if (res && typeof res.then === 'function') {
            return res.then(settle).catch(function (e) {
                setNotice(key, 'Action failed: ' + (e && e.message ? e.message : 'unknown error'));
                if (onFail) onFail(null);
                refresh(helpers);
            });
        }
        settle(res);
        return res;
    }

    /* --------------------------------------------------------------- html kit */
    function icon(name) {
        return '<i data-lucide="' + escOf(null)(name) + '" aria-hidden="true"></i>';
    }
    function fld(esc, text, control) {
        var labelText = esc(text);
        var labelled = control.replace(/^<(input|select|textarea)\b/i, function (tag) {
            return tag + ' aria-label="' + labelText + '"';
        });
        return '<label class="ar-field"><span class="ar-label">' + labelText + '</span>' + labelled + '</label>';
    }
    function inp(esc, id, type, value, extra, cls) {
        return '<input id="' + esc(id) + '" class="ar-input' + (cls ? ' ' + esc(cls) : '') + '" type="' + esc(type) +
            '" value="' + esc(value === null || value === undefined ? '' : value) + '" ' + (extra || '') + ' />';
    }
    function ta(esc, id, value, rows, extra, cls) {
        return '<textarea id="' + esc(id) + '" class="ar-textarea' + (cls ? ' ' + esc(cls) : '') + '" rows="' + (rows || 4) +
            '" ' + (extra || '') + '>' + esc(value === null || value === undefined ? '' : value) + '</textarea>';
    }
    function sel(esc, id, options, value, extra) {
        var opts = options.map(function (o) {
            return '<option value="' + esc(o[0]) + '"' + (String(o[0]) === String(value) ? ' selected' : '') + '>' + esc(o[1]) + '</option>';
        }).join('');
        return '<select id="' + esc(id) + '" class="ar-select" ' + (extra || '') + '>' + opts + '</select>';
    }
    function button(esc, name, text, cls, extra, glyphName) {
        return '<button type="button" class="' + (cls || 'ar-btn') + '" data-ap2-action="' + esc(name) +
            '" data-ap2-local ' + (extra || '') + '>' + (glyphName ? icon(glyphName) : '') + esc(text) + '</button>';
    }
    function emptyCompact(esc, text) {
        return '<div class="ar-empty">' + icon('info') + '<span>' + esc(text) + '</span></div>';
    }
    function scoreChip(esc, value) {
        if (value === null || value === undefined || value === '') return '<span class="ar-chip">unscored</span>';
        var n = num(value, 0);
        if (n > 0 && n <= 1) n = Math.round(n * 100);
        n = Math.max(0, Math.min(100, Math.round(n)));
        return '<span class="ar-chip' + (n >= 80 ? ' ar-chip-active' : '') + '">' + esc(n) + '/100</span>';
    }
    function statusChip(esc, value) {
        return '<span class="ar-chip">' + esc(value || 'idle') + '</span>';
    }
    function channelPicker(esc, state, helpers, current) {
        var list = channelsOf(state, helpers);
        if (!list.length) return '';
        var options = list.map(function (c, i) {
            var name = label(c, i);
            if (c && c.parentId) {
                var parent = list.filter(function (p) { return str(p && p.id) === str(c.parentId); })[0];
                if (parent) name = label(parent, 0) + ' / ' + name;
            }
            return [str(c && c.id), name];
        });
        return fld(esc, 'Working channel', sel(esc, 'ap2-channels-current', options,
            current ? str(current.id) : '', 'data-ap2-action="set-current" data-ap2-local'));
    }
    function card(title, hint, body, extraClass) {
        var esc = escOf(null);
        return '<section class="ar-card' + (extraClass ? ' ' + esc(extraClass) : '') + '">' +
            '<div class="ar-card-head"><h3 class="ar-card-title">' + esc(title) + '</h3>' +
            '<p class="ar-card-hint">' + esc(hint) + '</p></div>' +
            '<div class="ar-card-body">' + body + '</div></section>';
    }
    function pageHead(title, lede, actions) {
        var esc = escOf(null);
        return '<header class="ar-head"><div><h2 class="ar-title">' + esc(title) + '</h2>' +
            '<p class="ar-lede">' + esc(lede) + '</p></div>' +
            (actions ? '<div class="ar-actions">' + actions + '</div>' : '') + '</header>';
    }
    function disableControls(html) {
        // Controls stay in the DOM with their actions intact; they are only inert.
        return html.replace(/<(button|input|select|textarea)\b/g, '<$1 disabled aria-disabled="true"');
    }
    function step(n, title, enabled, body) {
        var esc = escOf(null);
        return '<section class="ar-step' + (enabled ? '' : ' is-disabled') + '"' +
            (enabled ? '' : ' aria-disabled="true"') + ' aria-label="' + esc('Step ' + n + ': ' + title) + '">' +
            '<header class="ar-step-head"><span class="ar-step-number" aria-hidden="true">' + n + '</span>' +
            '<h3 class="ar-step-title">' + esc(title) + '</h3></header>' +
            '<div class="ar-step-body">' + (enabled ? body : disableControls(body)) + '</div></section>';
    }

    /* ------------------------------------------------------- live stage tracker */
    function ensureStageSub(helpers) {
        if (ui.stageSub) return;
        var api = helpers && typeof helpers.api === 'function' ? helpers.api() : null;
        if (!api || typeof api.onAutopilotEvent !== 'function') return;
        try {
            var un = api.onAutopilotEvent(function (evt) { onStageEvent(evt); });
            if (typeof un === 'function') ui.stageSub = un;
        } catch (e) { /* stage events are optional */ }
    }
    function trackerBar(tr) {
        var done = 0;
        STAGES.forEach(function (s) {
            var e = tr.list[s[0]];
            if (e && e.status === 'complete') done++;
        });
        var pct = Math.round(done / STAGES.length * 100);
        return pct > tr.bar ? pct : tr.bar;
    }
    function onStageEvent(evt) {
        var tr = ui.tracker;
        if (!tr || !evt || typeof evt !== 'object' || str(evt.type) !== 'stage') return;
        // A queued event must never rewind a terminal tracker.
        if (tr.status === 'complete' || tr.status === 'failed') return;
        if (str(evt.channelId) && str(evt.channelId) !== tr.cid) return;
        var aid = str(evt.actionId);
        if (aid && tr.actionId && aid !== tr.actionId) return;
        if (aid && !tr.actionId) tr.actionId = aid;
        var key = str(evt.stage);
        if (!key) return;
        var prev = tr.list[key] || {};
        var status = ['running', 'complete', 'failed'].indexOf(str(evt.status)) >= 0 ? str(evt.status) : 'running';
        // Progress is monotonic: running never rewinds a terminal stage, and
        // a failed stage is terminal. A late validation failure may follow a
        // complete event, so complete -> failed remains a real state change.
        if (prev.status === 'complete' && status === 'running') status = 'complete';
        if (prev.status === 'failed' && status !== 'failed') return;
        var entry = {
            status: status,
            label: str(evt.label || prev.label || key),
            detail: str(evt.detail || prev.detail || ''),
            completed: num(evt.completed, prev.completed || 0),
            total: num(evt.total, prev.total || STAGES.length),
            error: evt.error && typeof evt.error === 'object' ? evt.error : (prev.error || null)
        };
        tr.list[key] = entry;
        tr.bar = trackerBar(tr);
        if (status === 'failed') {
            tr.status = 'failed';
            tr.msg = entry.detail || (entry.error && entry.error.message) || 'Autopilot failed at ' + entry.label + '.';
        } else {
            var allDone = STAGES.every(function (s) { return tr.list[s[0]] && tr.list[s[0]].status === 'complete'; });
            tr.status = allDone ? 'complete' : 'running';
            tr.msg = entry.detail || entry.label;
        }
        paintTracker();
    }
    function trackerHtml(esc) {
        var tr = ui.tracker;
        if (!tr || !tr.cid) return '';
        var active = -1, failed = null;
        STAGES.forEach(function (s, i) {
            var e = tr.list[s[0]];
            if (!e || (e.status !== 'complete' && e.status !== 'failed')) { if (active < 0) active = i; }
            if (e && e.status === 'failed' && !failed) failed = e;
        });
        var rows = STAGES.map(function (s, i) {
            var e = tr.list[s[0]] || {};
            var state = e.status === 'complete' ? 'is-done' : e.status === 'failed' ? 'is-failed' :
                (i === active && tr.status === 'running' ? 'is-active' : 'is-pending');
            return '<li class="' + state + '" data-stage="' + esc(s[0]) + '">' +
                '<span class="ar-step-num" aria-hidden="true">' + (i + 1) + '</span>' +
                '<span class="ar-step-label">' + esc(e.label || s[1]) + '</span>' +
                (e.status === 'complete' ? icon('check') : e.status === 'failed' ? icon('alert-circle') :
                    (i === active && tr.status === 'running' ? icon('loader-circle') : '')) + '</li>';
        }).join('');
        var pct = trackerBar(tr);
        return '<div class="ar-tracker" id="ap2-tpl-tracker" role="status" aria-live="polite">' +
            '<div class="ar-tracker-head"><strong>' + esc(tr.title) + '</strong>' +
            '<span class="ar-chip' + (tr.status === 'failed' ? ' ar-chip-error' : tr.status === 'complete' ? ' ar-chip-active' : '') + '">' +
            esc(tr.status) + '</span></div>' +
            '<div class="ar-bar"><i style="width:' + esc(pct) + '%"></i></div>' +
            '<ol class="ar-track">' + rows + '</ol>' +
            '<div class="ar-progress-msg">' + esc(tr.msg || 'Starting Autopilot research…') + '</div>' +
            (failed && failed.error && failed.error.code
                ? '<div class="ar-notice ar-notice-error">' + esc(failed.error.code + ': ' + (failed.error.message || '')) + '</div>' : '') +
            '</div>';
    }
    function paintTracker() {
        var host = document.getElementById('ap2-tpl-tracker-host');
        if (!host) return;
        host.innerHTML = trackerHtml(escOf(null));
        try {
            if (window.lucide && typeof window.lucide.createIcons === 'function') window.lucide.createIcons();
        } catch (e) { /* icons are optional */ }
    }
    function startTracker(helpers, cid) {
        ensureStageSub(helpers);
        ui.tracker = {
            cid: str(cid), actionId: '', title: 'Generating script template', list: {},
            bar: 0, status: 'running', msg: 'Starting Autopilot research…'
        };
        // The panel tracker is driven by typed stage events from the shared
        // bridge. No synthetic DOM event is needed.
        paintTracker();
    }
    function finishTracker(res, helpers) {
        var tr = ui.tracker;
        if (!tr || !tr.cid) return;
        var failedDetail = '';
        STAGES.forEach(function (spec) {
            var key = str(spec[0]);
            var found = null;
            arr(res && res.stages).forEach(function (s) {
                if (s && str(s.key || s.stage) === key) found = s;
            });
            var prev = tr.list[key] || {};
            var status = str((found && found.status) || prev.status || 'pending').toLowerCase();
            if (status === 'done' || status === 'ok' || status === 'success') status = 'complete';
            if (status === 'error') status = 'failed';
            // Unreported stages stay pending; a failed run must not show 7/8
            // green rows for work that never happened.
            if (status !== 'complete' && status !== 'failed') status = 'pending';
            if (status === 'failed' && !failedDetail) {
                failedDetail = str((found && found.detail) || prev.detail || spec[1]);
            }
            tr.list[key] = {
                status: status,
                label: str(prev.label || (found && found.label) || spec[1]),
                detail: str((found && found.detail) || prev.detail || ''),
                completed: status === 'complete' ? STAGES.length : 0,
                total: STAGES.length,
                error: (found && found.error) || prev.error || null
            };
        });
        tr.bar = Math.max(tr.bar, trackerBar(tr));
        var failed = res && res.ok === false;
        var pending = 0;
        STAGES.forEach(function (spec) {
            var e = tr.list[str(spec[0])];
            if (e && e.status === 'failed') failed = true;
            if (e && e.status === 'pending') pending++;
        });
        // A response without a complete stage report is not a successful run.
        tr.status = failed ? 'failed' : (pending ? 'pending' : 'complete');
        tr.msg = failed
            ? (failedDetail || errorText(res, 'Autopilot failed.'))
            : (pending
                ? 'Autopilot finished, but ' + pending + ' stage(s) were not reported.'
                : 'Autopilot finished for this channel.');
        paintTracker();
        refresh(helpers);
    }

    /* ------------------------------------------------------------------ niche */
    function strategyOf(c) {
        var want = str(c && c.niche && c.niche.kind || '');
        if (want === 'micro' || want === 'bend') return want;
        return 'same';
    }
    function anglesOf(cid, c) {
        // angles is the engine-owned persisted suggestion set; angleSuggestions
        // is the additive ROUND 55 field. Prefer the engine's live value.
        var list = arr(c && c.angles).length ? arr(c.angles) : arr(c && c.angleSuggestions);
        var hidden = ui.hiddenAngles[cid] || {};
        return list.filter(function (a, i) { return !hidden[itemId(a, i)]; });
    }
    function safeSettingsOf(src) {
        // CONTRACT.md ROUND 55: identity and generated content are never copied.
        var s = src || {};
        var schedule = s.schedule && typeof s.schedule === 'object' ? s.schedule : {};
        var patch = {
            avatarOn: !!s.avatarOn,
            avatarName: str(s.avatarName || ''),
            avatarPath: str(s.avatarPath || ''),
            voice: str(s.voice || s.voiceId || ''),
            testMode: !!s.testMode,
            visualMode: str(s.visualMode || 'inherit'),
            aspectRatio: ['16:9', '9:16', '1:1'].indexOf(str(s.aspectRatio)) >= 0 ? str(s.aspectRatio) : '16:9',
            webProviders: arr(s.webProviders).length ? arr(s.webProviders).map(str) :
                (Array.isArray(s.template && s.template.webProviders) ? arr(s.template.webProviders).map(str) : []),
            schedule: {
                timezone: str(schedule.timezone || 'UTC'),
                days: arr(schedule.days).map(str),
                times: arr(schedule.times).map(str),
                videosPerDay: num(schedule.videosPerDay, 1)
            }
        };
        return patch;
    }
    function renderNiche(state, helpers) {
        var esc = escOf(helpers);
        ui.state = state;
        var c = currentOf(state, helpers);
        var cid = c ? str(c.id) : '';
        var picker = channelPicker(esc, state, helpers, c);
        var all = channelsOf(state, helpers);
        var suggested = anglesOf(cid, c);
        var saved = arr(c && c.savedAngleSets);
        var kids = arr(c && c.children);
        var niche = c && c.niche;
        var strategy = cid ? (ui.strategy[cid] || strategyOf(c)) : 'same';
        var suggestLabel = strategy === 'bend' ? 'Suggest niche bends' :
            strategy === 'micro' ? 'Suggest micro niches' : 'Suggest same-niche angles';

        var html = '<div class="ar-page">' +
            pageHead('Niche choice',
                "How this channel works. Every later step follows it. Making a new channel from a suggestion never changes this.") +
            noticeHtml(esc, 'niche') +
            (picker ? card('Working channel', 'These steps apply to the selected channel.', picker) : '');

        var approach = '<div class="ar-strategy-grid">' + STRATEGIES.map(function (s) {
            var on = s[0] === strategy;
            return '<button type="button" class="ar-strategy' + (on ? ' is-active' : '') +
                '" data-ap2-strategy="' + esc(s[0]) + '" aria-pressed="' + (on ? 'true' : 'false') + '">' +
                '<span class="ar-strategy-icon">' + icon(on ? 'check-square' : 'square') + '</span>' +
                '<strong>' + esc(s[1]) + '</strong><span class="ar-strategy-note">' + esc(s[2]) + '</span></button>';
        }).join('') + '</div>';
        html += card("This channel's approach", 'Pick the strategy used for the next suggestion batch.', approach);

        var candidateHtml = suggested.length ? '<div class="ar-candidate-grid">' + suggested.map(function (a, i) {
            var id = itemId(a, i);
            var picked = (ui.pickedAngle[cid] || (suggested[0] ? itemId(suggested[0], 0) : '')) === id;
            return '<label class="ar-candidate"><div class="ar-row">' +
                '<input type="radio" name="ap2-angle" value="' + esc(id) + '"' + (picked ? ' checked' : '') +
                ' aria-label="' + esc('Angle: ' + label(a, i)) + '" />' +
                '<strong>' + esc(label(a, i)) + '</strong>' + scoreChip(esc, a && a.score) +
                '<button type="button" class="ar-btn ar-btn-ghost ar-btn-xs" data-ap2-angle-hide="' + esc(id) +
                '" aria-label="' + esc('Hide ' + label(a, i) + ' for this session') + '">' + icon('x') + '</button></div>' +
                (meta(a) ? '<div class="ar-meta">' + esc(meta(a)) + '</div>' : '') + '</label>';
        }).join('') + '</div>' : emptyCompact(esc, 'No suggestions yet. Run a strategy above.');

        var savedHtml = saved.length ? '<div class="ar-row">' + saved.map(function (set, i) {
            return '<button type="button" class="ar-chip" data-ap2-angle-restore="' + esc(String(i)) +
                '" aria-label="' + esc('Restore saved suggestion set ' + (i + 1)) + '">' + icon('rotate-ccw') +
                esc(set && set.label ? set.label : 'Saved set ' + (i + 1)) + '</button>';
        }).join('') + '</div>' : '<span class="ar-meta">No saved batches yet.</span>';

        var sourceOpts = all.filter(function (x) { return str(x && x.id) !== cid; }).map(function (x, i) {
            return [str(x && x.id), label(x, i)];
        });
        if (!sourceOpts.length) sourceOpts = [['', 'No other channel to copy from']];

        var suggestions = '<div class="ar-row"><span class="ar-chip ar-chip-active">' + esc(kids.length) + ' created</span>' +
            '<span class="ar-chip">What to suggest: ' + esc(strategy === 'bend' ? 'Niche bending' : strategy === 'micro' ? 'Micro niche' : 'Same niche') + '</span></div>' +
            '<div class="ar-toolbar">' +
            fld(esc, 'How many suggestions', inp(esc, 'ap2-angle-count', 'number', 10, 'min="1" max="20"')) +
            button(esc, 'angles-suggest', suggestLabel, 'ar-btn ar-btn-primary',
                'data-kind="' + esc(strategy) + '"', 'sparkles') +
            button(esc, 'channels-update', 'Save batch', 'ar-btn ar-btn-secondary',
                'data-copy="save-batch"', 'save') + '</div>' +
            '<p class="ar-meta">New suggestions add to the existing ones — nothing is removed. Hide a card for this session, then restore a saved batch.</p>' +
            '<div class="ar-card ar-card-inset"><div class="ar-row"><strong>' + esc((STRATEGIES.filter(function (s) { return s[0] === strategy; })[0] || STRATEGIES[0])[1]) + ' suggestions</strong>' +
            '<span class="ar-meta">' + esc(suggested.length) + ' card(s)</span></div>' + candidateHtml + '</div>' +
            '<div class="ar-card ar-card-inset"><strong>Saved batches</strong>' + savedHtml + '</div>' +
            '<div class="ar-card ar-card-inset"><strong>Copy settings from…</strong>' +
            '<p class="ar-meta">Copies only avatar, voice, videos/day, weekdays, times, test mode, visual mode, aspect ratio and providers. No identity or generated content is copied.</p>' +
            '<div class="ar-toolbar">' + sel(esc, 'ap2-copy-from', sourceOpts, '', 'aria-label="Channel to copy settings from"') +
            button(esc, 'channels-update', 'Copy safe settings', 'ar-btn ar-btn-secondary',
                'data-copy="settings"', 'copy') + '</div></div>';
        html += card('Suggestions for new channels in this niche',
            'A new channel shares research, transcripts, script template, metadata and thumbnail template. It never changes this channel.',
            suggestions);

        var step2 = '<div class="ar-toolbar"><span class="ar-meta">' +
            esc(suggested.length ? 'Choose one of the ' + suggested.length + ' suggested angles above.' : 'Suggest angles first.') +
            '</span>' + button(esc, 'niche-pick', 'Use selected angle', 'ar-btn ar-btn-primary', '', 'check') + '</div>' +
            '<label class="ar-field"><input id="ap2-niche-child" type="checkbox" /> Create a child channel for this niche</label>' +
            '<div class="ar-inspector"><div class="ar-inspector-row"><span>Angle</span><strong>' +
            esc(niche ? label(niche, 0) : 'None') + '</strong></div>' +
            '<div class="ar-inspector-row"><span>Details</span><span>' + esc(niche ? (meta(niche) || 'None') : 'No niche chosen yet.') + '</span></div></div>';
        html += step(2, 'Lock the niche', suggested.length > 0, step2);

        var kidHtml = kids.length ? '<div class="ar-card-grid">' + kids.map(function (k, i) {
            var kidId = esc(str(k && k.id));
            return '<article class="ar-draft-card"><div class="ar-row"><strong>' + esc(label(k, i)) + '</strong>' +
                statusChip(esc, k && k.status) + '</div>' +
                '<div class="ar-meta">' + esc(meta(k) || 'No niche details') + '</div>' +
                '<div class="ar-row">' +
                '<button type="button" class="ar-btn ar-btn-ghost ar-btn-xs" data-ap2-select="' + kidId + '">' + icon('external-link') + 'Open</button> ' +
                button(esc, 'channels-research', 'Research', 'ar-btn ar-btn-secondary ar-btn-xs', 'data-id="' + kidId + '"', 'radar') +
                '</div></article>';
        }).join('') + '</div>' : emptyCompact(esc, 'No child channels yet.');
        html += step(3, 'Child channels', true,
            card('Child channels', 'Children inherit the father channel’s research.', kidHtml));
        return html + '</div>';
    }

    /* ------------------------------------------------------------ template */
    function lintPrompt(prompt) {
        var found = [], unknown = [], m;
        var re = /\{([A-Za-z0-9_]+)\}/g;
        while ((m = re.exec(prompt)) !== null) {
            if (PLACEHOLDERS.indexOf(m[1]) >= 0) { if (found.indexOf(m[1]) < 0) found.push(m[1]); }
            else if (unknown.indexOf(m[1]) < 0) unknown.push(m[1]);
        }
        return {
            found: found, unknown: unknown,
            missing: PLACEHOLDERS.filter(function (p) { return found.indexOf(p) < 0; })
        };
    }
    function lintHtml(prompt, autoApprove) {
        var esc = escOf(null);
        var lint = lintPrompt(prompt);
        var clean = lint.unknown.length === 0 && lint.missing.length === 0;
        var html = '<div class="ar-row">' +
            '<span class="ar-chip' + (clean ? ' ar-chip-active' : ' ar-chip-warn') + '">' + esc(lint.found.length) + '/4 recognized</span>' +
            '<span class="ar-chip' + (lint.missing.length ? ' ar-chip-error' : ' ar-chip-active') + '">' + esc(lint.missing.length) + ' missing</span>' +
            '<span class="ar-chip' + (lint.unknown.length ? ' ar-chip-warn' : '') + '">' + esc(lint.unknown.length) + ' unknown</span>' +
            (autoApprove && clean ? '<span class="ar-chip ar-chip-active">Auto-approved</span>' : '') + '</div>';
        if (lint.missing.length) {
            html += '<div class="ar-notice ar-notice-error">Required: ' +
                esc(lint.missing.map(function (x) { return '{' + x + '}'; }).join(', ')) + '</div>';
        }
        if (lint.unknown.length) {
            html += '<div class="ar-notice ar-notice-warn">Unknown placeholders: ' +
                esc(lint.unknown.map(function (x) { return '{' + x + '}'; }).join(', ')) + '</div>';
        }
        return html;
    }
    function promptFor(cid, t) {
        if (ui.prompt[cid] !== undefined) return ui.prompt[cid];
        return t && t.prompt ? str(t.prompt) : '';
    }
    function autoOf(cid, t) {
        if (ui.autoApprove[cid] !== undefined) return !!ui.autoApprove[cid];
        return t.autoApprove !== false;
    }
    function structureParts(value) {
        var parts = str(value).split(/→|,|\|/).map(function (x) { return x.trim(); }).filter(Boolean);
        return [parts[0] || 'hook', parts[1] || 'problem', parts[2] || 'payoff', parts[3] || 'CTA'];
    }
    function generatedHtml(esc, t) {
        var generated = str(t && (t.prompt || t.body || ''));
        var head = '<div class="ar-row"><strong>Generated result</strong>' +
            (t && t.generatedBy ? '<span class="ar-chip">' + esc(t.generatedBy) + '</span>' : '') + '</div>' +
            '<p class="ar-meta">Written by Autopilot. Edit the prompt, then save it — nothing is generated locally in this view.</p>';
        var body = generated
            ? '<textarea class="ar-textarea ar-result" id="ap2-tpl-result" rows="10" readonly aria-label="Generated script template">' + esc(generated) + '</textarea>'
            : emptyCompact(esc, 'No generated template yet. Generate template runs the real Autopilot chain and writes the result here.');
        return head + body + (t && str(t.script) ? '<details class="ar-inline"><summary>Sample script</summary><pre>' + esc(t.script) + '</pre></details>' : '');
    }
    function renderTemplate(state, helpers) {
        var esc = escOf(helpers);
        ui.state = state;
        var c = currentOf(state, helpers);
        var cid = c ? str(c.id) : '';
        var t = (c && c.template) || {};
        var picker = channelPicker(esc, state, helpers, c);
        var prompt = promptFor(cid, t);
        var versions = ui.versions[cid] || arr(t.versions);
        var parts = structureParts(t.structure || 'hook → problem → payoff → CTA');

        var html = '<div class="ar-page">' + pageHead('Script template',
            'Define how Autopilot writes scripts. The prompt lints as you type; generation runs the real research chain.',
            button(esc, 'template-save', 'Save template', 'ar-btn ar-btn-primary',
                c ? '' : 'disabled aria-disabled="true"', 'save')) +
            noticeHtml(esc, 'template') +
            (picker ? card('Working channel', 'The template is saved for this channel.', picker) : '');

        var genControls = '<div class="ar-toolbar">' +
            '<button type="button" class="ar-btn ar-btn-primary" data-ap2-template-action="generate">' +
            icon('wand-sparkles') + 'Generate template</button>' +
            '<button type="button" class="ar-btn ar-btn-secondary" data-ap2-template-action="regenerate">' +
            icon('refresh-cw') + 'Regenerate template</button>' +
            '<button type="button" class="ar-btn ar-btn-ghost" data-ap2-template-action="copy">' + icon('copy') + 'Copy prompt</button>' +
            '<button type="button" class="ar-btn ar-btn-ghost" data-ap2-template-action="reset">' + icon('rotate-ccw') + 'Reset prompts</button>' +
            '</div><div id="ap2-tpl-tracker-host">' + trackerHtml(esc) + '</div>';
        html += card('Generate with Autopilot',
            'Generating saves the real artifact for this channel. A channel must be selected first.', genControls);

        html += card('Template settings', 'Values are inserted into the prompt when you generate it.',
            '<div class="ar-grid">' +
            fld(esc, 'Tone', sel(esc, 'ap2-tpl-tone', [['conversational', 'Conversational'], ['educational', 'Educational'],
                ['dramatic', 'Dramatic'], ['minimal', 'Minimal']], t.tone || 'conversational')) +
            fld(esc, 'Structure / beats', inp(esc, 'ap2-tpl-structure', 'text',
                t.structure || 'hook → problem → payoff → CTA', '', 'ar-input-wide')) +
            fld(esc, 'Target length (seconds)', inp(esc, 'ap2-tpl-length', 'number', num(t.length, 60), 'min="15" max="1800"')) +
            '</div>' + fld(esc, 'Notes for the writer', ta(esc, 'ap2-tpl-notes', t.notes || '', 3)));

        var promptBody = '<div class="ar-prompt"><div class="ar-grid">' +
            fld(esc, 'Hook', inp(esc, 'ap2-tpl-hook', 'text', t.hook || '', '', 'ar-input-wide')) +
            fld(esc, 'Problem', inp(esc, 'ap2-tpl-problem', 'text', parts[1], '', 'ar-input-wide')) +
            fld(esc, 'Payoff', inp(esc, 'ap2-tpl-payoff', 'text', parts[2], '', 'ar-input-wide')) +
            fld(esc, 'CTA', inp(esc, 'ap2-tpl-cta', 'text', t.cta || '', '', 'ar-input-wide')) +
            '</div>' +
            fld(esc, 'Script prompt', ta(esc, 'ap2-tpl-prompt', prompt, 10, '', 'ar-input-wide')) +
            '<div id="ap2-tpl-lint">' + lintHtml(prompt, autoOf(cid, t)) + '</div></div>';
        html += card('Editable prompt', 'Use {topic}, {audience}, {hook} and {cta}. Unknown placeholders are flagged.', promptBody);

        html += card('Generated result', 'The real artifact from the last Autopilot generation.', generatedHtml(esc, t));

        html += card('Automatic approval', 'Auto-approve scripts when every placeholder is recognized.',
            '<label class="ar-field"><input id="ap2-tpl-auto" type="checkbox"' +
            (autoOf(cid, t) ? ' checked' : '') + ' /> Approve generated scripts automatically</label>');

        var formulas = FORMULAS.map(function (f, i) {
            var active = ui.formula === i;
            return '<button type="button" class="ar-chip' + (active ? ' ar-chip-active' : '') +
                '" data-ap2-formula="' + esc(String(i)) + '" aria-pressed="' + (active ? 'true' : 'false') +
                '">' + icon('sparkles') + ' F' + (i + 1) + '</button>';
        }).join('');
        html += card('Retention formulas', 'Optional local edits appended to the prompt before saving.',
            '<div class="ar-row">' + formulas + '</div>' +
            '<div class="ar-meta">' + esc(FORMULAS[ui.formula % FORMULAS.length]) + '</div>');

        if (versions.length) {
            var vHtml = versions.map(function (v, i) {
                return '<button type="button" class="ar-chip" data-ap2-version="' + esc(String(i)) + '">' +
                    icon('history') + esc(v && v.label ? v.label : 'v' + (i + 1)) + '</button>';
            }).join('');
            html += card('Version history', 'Restore an earlier prompt.', '<div class="ar-row">' + vHtml + '</div>');
        }
        return html + '</div>';
    }

    /* ------------------------------------------------------------ channels */
    function candidatesOf(v) {
        if (Array.isArray(v)) return v.map(function (x) { return label(x, 0); }).filter(Boolean);
        if (v && typeof v === 'object') {
            var list = arr(v.names || v.suggestions || v.items);
            if (list.length) return list.map(function (x) { return label(x, 0); }).filter(Boolean);
            var one = label(v, 0);
            return one ? [one] : [];
        }
        return str(v) ? [str(v)] : [];
    }
    function brandFor(cid, state, c) {
        var b = ui.brand[cid] || (ui.brand[cid] = { name: [], description: [], logo: [], banner: [], selected: '' });
        var auto = (c && c.brandAuto) || (c && c.brand) || {};
        var plan = (c && c.channelPlan && c.channelPlan.suggestions) || {};
        BRAND_STEPS.forEach(function (s) {
            if (b[s[0]].length) return;
            var candidates = candidatesOf(plan[s[0]]);
            if (!candidates.length) candidates = candidatesOf(auto[s[0]]);
            if (candidates.length) b[s[0]] = candidates.slice(0, 12);
        });
        return b;
    }
    function storeBrand(cid, step, res) {
        var b = ui.brand[cid] || (ui.brand[cid] = { name: [], description: [], logo: [], banner: [], selected: '' });
        var found;
        if (step === 'name') found = res && (res.names || res.name || res.best || res.text);
        else found = res && (res.text || res.result || res[step]);
        var list = candidatesOf(found);
        if (list.length) b[step] = list.slice(0, 12);
    }
    function draftValue(key, fallback, b) {
        var field = document.getElementById('ap2-brand-' + key);
        var v = field ? str(field.value).trim() : '';
        return v || str(fallback || (arr(b[key])[0] || ''));
    }
    function brandDraftOf(c, b) {
        return {
            name: draftValue('draft', b.selected || arr(b.name)[0], b),
            description: draftValue('about', arr(b.description)[0], b),
            logo: draftValue('logo', arr(b.logo)[0], b),
            banner: draftValue('banner', arr(b.banner)[0], b)
        };
    }
    function treeNode(esc, ch, current, depth) {
        var cid = str(ch && ch.id);
        var active = current && str(current.id) === cid;
        var confirm = ui.confirmDelete === cid;
        var name = label(ch, depth);
        var initial = str(name).replace(/^\s+/, '').charAt(0).toUpperCase() || '?';
        return '<div class="ar-tree-row' + (active ? ' is-active' : '') + '">' +
            '<span class="ar-tree-avatar" aria-hidden="true">' + esc(initial) + '</span>' +
            '<span class="ar-tree-label">' + esc(name) + '</span>' +
            statusChip(esc, ch && ch.status) + scoreChip(esc, ch && ch.score) +
            '<label class="ar-inline"><input type="checkbox" data-ap2-action="channels-update" data-ap2-local data-id="' + esc(cid) + '"' +
            (ch && ch.auto !== false ? ' checked' : '') + ' aria-label="' + esc('Auto-run ' + name) + '" /> Auto</label>' +
            '<button type="button" class="ar-btn ar-btn-ghost ar-btn-xs" data-ap2-select="' + esc(cid) + '">' + icon('external-link') + 'Open</button> ' +
            button(esc, 'channels-research', 'Research', 'ar-btn ar-btn-secondary ar-btn-xs', 'data-id="' + esc(cid) + '"', 'radar') + ' ' +
            button(esc, 'channels-delete', confirm ? 'Confirm delete' : 'Delete',
                'ar-btn ar-btn-danger ar-btn-xs' + (confirm ? ' ar-btn-primary' : ''),
                'data-id="' + esc(cid) + '" aria-label="' + esc('Delete ' + name) + '"', 'trash-2') + '</div>';
    }
    function renderChannels(state, helpers) {
        var esc = escOf(helpers);
        ui.state = state;
        var c = currentOf(state, helpers);
        var cid = c ? str(c.id) : '';
        var picker = channelPicker(esc, state, helpers, c);
        var html = '<div class="ar-page">' + pageHead('Channel creation',
            'Create a local brand draft for this niche, then turn the best drafts into channel drafts.') +
            noticeHtml(esc, 'channels') +
            (picker ? card('Working channel', 'Branding drafts apply to this channel.', picker) : '');

        var parents = arr(state && state.channels);
        var treeHtml = parents.length ? '<div class="ar-tree">' + parents.map(function (p, i) {
            return treeNode(esc, p, c, i) +
                (arr(p.children).length ? '<div class="ar-tree-children">' + arr(p.children).map(function (k, j) {
                    return treeNode(esc, k, c, i + j + 1);
                }).join('') + '</div>' : '');
        }).join('') + '</div>' : emptyCompact(esc, 'No channels yet. Add one below.');
        html += card('Father / child channels', 'Click a channel to select it for the other panels.', treeHtml);

        html += card('Add or import channels', 'Paste a URL or @handle, or import one per line.',
            '<div class="ar-grid">' +
            fld(esc, 'Channel URL or handle', inp(esc, 'ap2-ch-source', 'text', '',
                'placeholder="https://youtube.com/@channel"', 'ar-input-wide')) +
            fld(esc, 'Scope', sel(esc, 'ap2-ch-scope', [['latest30', 'Latest 30 videos'], ['all', 'All videos']], 'latest30')) +
            fld(esc, 'Transcript limit', inp(esc, 'ap2-ch-limit', 'number', 3, 'min="1" max="20"')) +
            fld(esc, 'Voice', inp(esc, 'ap2-ch-voice', 'text', '', 'placeholder="Preferred voice id"')) + '</div>' +
            '<div class="ar-toolbar"><label class="ar-field"><input id="ap2-ch-auto" type="checkbox" checked /> Auto-run this channel</label>' +
            button(esc, 'channels-add', 'Add new channel', 'ar-btn ar-btn-primary', '', 'plus') + '</div>' +
            '<div class="ar-divider"></div>' +
            fld(esc, 'Import list (one URL or handle per line)', ta(esc, 'ap2-ch-import', '', 3, '', 'ar-input-wide')) +
            '<div class="ar-toolbar">' + button(esc, 'channels-add', 'Add channel drafts',
                'ar-btn ar-btn-secondary', 'data-mode="import"', 'upload') + '</div>');

        if (!c) return html + emptyCompact(esc, 'Select a channel to draft a brand.') + '</div>';
        var b = brandFor(cid, state, c);
        var draft = brandDraftOf(c, b);

        var nameCard = '<div class="ar-card ar-card-inset"><div class="ar-row"><strong>1. Channel name</strong>' +
            '<span class="ar-meta">Short, easy to say, and different from the competitor.</span></div>' +
            '<div class="ar-toolbar">' + inp(esc, 'ap2-brand-count', 'number', 10, 'min="1" max="20"') +
            sel(esc, 'ap2-brand-style', [['modern', 'Modern'], ['minimal', 'Minimal'],
                ['bold', 'Bold'], ['story', 'Story-driven']], 'modern') +
            button(esc, 'brand-generate', 'Suggest names', 'ar-btn ar-btn-primary', 'data-step="name"', 'sparkles') +
            '</div><div class="ar-row">' + (arr(b.name).length ? arr(b.name).map(function (name) {
                var active = b.selected === name;
                return '<button type="button" class="ar-chip' + (active ? ' ar-chip-active' : '') +
                    '" data-ap2-brand-pick="' + esc(name) + '" data-step="name" aria-pressed="' + (active ? 'true' : 'false') + '">' +
                    icon('check') + esc(name) + '</button>';
            }).join('') : '<span class="ar-meta">None generated yet.</span>') + '</div>' +
            fld(esc, 'Or type your own name', inp(esc, 'ap2-brand-draft', 'text', draft.name, '', 'ar-input-wide')) + '</div>';

        var promptCard = '<div class="ar-card ar-card-inset"><div class="ar-row"><strong>2. Branding: About, logo and banner</strong></div>' +
            fld(esc, 'About', ta(esc, 'ap2-brand-about', draft.description, 4, '', 'ar-input-wide')) +
            '<div class="ar-toolbar">' + button(esc, 'brand-generate', 'Generate About', 'ar-btn ar-btn-secondary', 'data-step="description"', 'sparkles') + '</div>' +
            '<div class="ar-row">' + (arr(b.description).length ? arr(b.description).map(function (x) {
                return '<button type="button" class="ar-chip" data-ap2-brand-pick="' + esc(x) + '" data-step="description">' + esc(x.slice(0, 80)) + '</button>';
            }).join('') : '<span class="ar-meta">None generated.</span>') + '</div>' +
            fld(esc, 'Logo prompt', ta(esc, 'ap2-brand-logo', draft.logo, 3, '', 'ar-input-wide')) +
            '<div class="ar-toolbar">' + button(esc, 'brand-generate', 'Generate logo prompt', 'ar-btn ar-btn-secondary', 'data-step="logo"', 'sparkles') + '</div>' +
            '<div class="ar-row">' + (arr(b.logo).length ? arr(b.logo).map(function (x) {
                return '<button type="button" class="ar-chip" data-ap2-brand-pick="' + esc(x) + '" data-step="logo">' + esc(x.slice(0, 80)) + '</button>';
            }).join('') : '<span class="ar-meta">None generated.</span>') + '</div>' +
            fld(esc, 'Banner prompt', ta(esc, 'ap2-brand-banner', draft.banner, 3, '', 'ar-input-wide')) +
            '<div class="ar-toolbar">' + button(esc, 'brand-generate', 'Generate banner prompt', 'ar-btn ar-btn-secondary', 'data-step="banner"', 'sparkles') + '</div>' +
            '<div class="ar-row">' + (arr(b.banner).length ? arr(b.banner).map(function (x) {
                return '<button type="button" class="ar-chip" data-ap2-brand-pick="' + esc(x) + '" data-step="banner">' + esc(x.slice(0, 80)) + '</button>';
            }).join('') : '<span class="ar-meta">None generated.</span>') + '</div></div>';

        html += card('Brand draft', 'Generate real branding from research, or type your own. Each part is editable.', nameCard + promptCard);

        html += card('Create channel drafts', 'Creates local child drafts only. No live YouTube channel is created and no account sign-in happens here.',
            '<div class="ar-toolbar">' + inp(esc, 'ap2-brand-howmany', 'number', 1, 'min="1" max="10"') +
            button(esc, 'brand-create', 'Create local channel draft(s)', 'ar-btn ar-btn-primary', '', 'plus') +
            '</div><p class="ar-meta">Draft names: ' + esc(arr(b.name).slice(0, 10).join(', ') || 'Generate names first') + '</p>');

        var kids = arr(c.children);
        html += card('Channel drafts for this channel',
            'Structured local drafts. Research is real; no live channel is created.',
            kids.length ? '<div class="ar-card-grid">' + kids.map(function (k, i) {
                var kb = k.brand || {};
                return '<article class="ar-draft-card"><div class="ar-row"><strong>' + esc(label(k, i)) + '</strong>' + statusChip(esc, k.status) + '</div>' +
                    '<div class="ar-field"><span class="ar-label">About</span><p>' + esc(kb.description || meta(k) || 'None') + '</p></div>' +
                    '<div class="ar-field"><span class="ar-label">Logo prompt</span><p>' + esc(kb.logo || 'None') + '</p></div>' +
                    '<div class="ar-field"><span class="ar-label">Banner prompt</span><p>' + esc(kb.banner || 'None') + '</p></div>' +
                    '<div class="ar-row"><button type="button" class="ar-btn ar-btn-ghost ar-btn-xs" data-ap2-select="' + esc(str(k.id)) + '">Open</button> ' +
                    button(esc, 'channels-research', 'Research', 'ar-btn ar-btn-secondary ar-btn-xs', 'data-id="' + esc(str(k.id)) + '"', 'radar') +
                    '</div></article>';
            }).join('') + '</div>' : emptyCompact(esc, 'No local channel drafts yet.'));
        return html + '</div>';
    }

    /* -------------------------------------------------------------- binding */
    function syncPartsIntoStructure() {
        var field = document.getElementById('ap2-tpl-structure');
        if (!field) return;
        var parts = structureParts(field.value);
        var problem = val('ap2-tpl-problem'), payoff = val('ap2-tpl-payoff');
        field.value = [parts[0], problem || parts[1], payoff || parts[2], parts[3]].join(' → ');
    }
    function syncStructureIntoParts() {
        var parts = structureParts(val('ap2-tpl-structure'));
        var problem = document.getElementById('ap2-tpl-problem');
        var payoff = document.getElementById('ap2-tpl-payoff');
        if (problem) problem.value = parts[1];
        if (payoff) payoff.value = parts[2];
    }
    function repaintTemplate(helpers) {
        var c = currentOf(ui.state, helpers);
        var cid = c ? str(c.id) : '';
        var prompt = val('ap2-tpl-prompt');
        ui.prompt[cid] = prompt;
        var box = document.getElementById('ap2-tpl-lint');
        if (box) box.innerHTML = lintHtml(prompt, isChecked('ap2-tpl-auto'));
    }
    function pushVersion(cid, prompt) {
        var versions = ui.versions[cid] || (ui.versions[cid] = []);
        versions.unshift({ label: 'v' + (versions.length + 1), prompt: prompt });
        if (versions.length > 8) versions.length = 8;
    }
    function handleTemplateLocal(name, el, helpers) {
        var c = currentOf(ui.state, helpers);
        var cid = c ? str(c.id) : '';
        var t = (c && c.template) || {};
        var promptBox = document.getElementById('ap2-tpl-prompt');
        var current = promptBox ? promptBox.value : '';
        if (name === 'generate' || name === 'regenerate') {
            if (!c) {
                setNotice('template', 'No channel could be resolved. Select a channel before generating a template.', 'error');
                refresh(helpers);
                return;
            }
            if (name === 'regenerate') {
                ui.formula = (ui.formula + 1) % FORMULAS.length;
                if (current) pushVersion(cid, current);
            } else if (current && current !== str(t.prompt || '')) pushVersion(cid, current);
            delete ui.prompt[cid];
            startTracker(helpers, cid);
            runAct(helpers, 'template', 'research-start', { id: cid, force: true }, function (res) {
                finishTracker(res, helpers);
            }, function (res) {
                finishTracker(res || { ok: false, message: 'Autopilot action failed.' }, helpers);
            });
            return;
        }
        if (name === 'copy') {
            try {
                if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(current);
                else if (promptBox) { promptBox.select(); document.execCommand('copy'); }
            } catch (e) { setNotice('template', 'Clipboard access was blocked; select the prompt and copy manually.', 'warn'); refresh(helpers); }
            return;
        }
        if (name === 'reset') {
            delete ui.prompt[cid];
            refresh(helpers);
            return;
        }
        if (el && el.hasAttribute('data-ap2-formula')) {
            var i = num(el.getAttribute('data-ap2-formula'), 0);
            ui.formula = i % FORMULAS.length;
            if (promptBox) promptBox.value = (promptBox.value ? promptBox.value + '\n' : '') + FORMULAS[ui.formula];
            var chips = document.querySelectorAll('[data-ap2-formula]');
            Array.prototype.forEach.call(chips, function (x) {
                x.setAttribute('aria-pressed', num(x.getAttribute('data-ap2-formula'), 0) === ui.formula ? 'true' : 'false');
                x.classList.toggle('ar-chip-active', x === el);
            });
            repaintTemplate(helpers);
            return;
        }
        if (el && el.hasAttribute('data-ap2-version')) {
            var versions = ui.versions[cid] || arr(t.versions);
            var v = versions[num(el.getAttribute('data-ap2-version'), 0)];
            if (v && promptBox) {
                promptBox.value = typeof v === 'string' ? v : str(v.prompt || '');
                repaintTemplate(helpers);
            }
        }
    }
    function handleAction(name, el, helpers) {
        var c = currentOf(ui.state, helpers);
        var cid = c ? str(c.id) : '';
        var id = el ? str(el.getAttribute('data-id') || '') : cid;
        if (name === 'angles-suggest') {
            if (!cid) { setNotice('niche', 'Select a channel before suggesting angles.', 'error'); refresh(helpers); return; }
            var kind = str(el && el.getAttribute('data-kind') || 'micro');
            runAct(helpers, 'niche', name, { id: cid, kind: kind, count: num(val('ap2-angle-count'), 10) }, function (res) {
                ui.strategy[cid] = kind;
                ui.hiddenAngles[cid] = {};
                if (res && Array.isArray(res.angles) && !res.angles.length) {
                    setNotice('niche', 'The engine returned no angles for this strategy.', 'warn');
                }
                refresh(helpers);
            });
        } else if (name === 'niche-pick') {
            if (!cid) { setNotice('niche', 'Select a channel before locking a niche.', 'error'); refresh(helpers); return; }
            var chosen = document.querySelector('input[name="ap2-angle"]:checked');
            var angleId = chosen ? chosen.value : str(ui.pickedAngle[cid] || '');
            if (!angleId) { setNotice('niche', 'Pick a suggested angle first.', 'error'); refresh(helpers); return; }
            runAct(helpers, 'niche', name, { id: cid, angleId: angleId, createChild: isChecked('ap2-niche-child') });
        } else if (name === 'template-save') {
            if (!cid) { setNotice('template', 'Select a channel before saving a template.', 'error'); refresh(helpers); return; }
            var prompt = val('ap2-tpl-prompt');
            var lint = lintPrompt(prompt);
            if (lint.missing.length || lint.unknown.length) {
                setNotice('template', 'Fix the prompt first: ' +
                    (lint.missing.length ? 'missing ' + lint.missing.map(function (x) { return '{' + x + '}'; }).join(', ') + '. ' : '') +
                    (lint.unknown.length ? 'unknown ' + lint.unknown.map(function (x) { return '{' + x + '}'; }).join(', ') + '.' : ''), 'error');
                refresh(helpers);
                return;
            }
            runAct(helpers, 'template', name, { id: cid, patch: {
                tone: val('ap2-tpl-tone'), structure: val('ap2-tpl-structure'), hook: val('ap2-tpl-hook'),
                cta: val('ap2-tpl-cta'), length: num(val('ap2-tpl-length'), 60), notes: val('ap2-tpl-notes'),
                prompt: prompt, autoApprove: isChecked('ap2-tpl-auto'), versions: ui.versions[cid] || []
            } }, function () {
                delete ui.prompt[cid];
                refresh(helpers);
            });
        } else if (name === 'channels-add') {
            var source = val('ap2-ch-source').trim();
            var importMode = !!(el && el.getAttribute('data-mode') === 'import');
            var sources = importMode ? val('ap2-ch-import').split(/[\n,]+/).map(function (s) { return s.trim(); }).filter(Boolean) : [];
            if (importMode && !sources.length) {
                setNotice('channels', 'Add at least one URL or @handle to import.', 'error'); refresh(helpers); return;
            }
            if (!importMode && !source) {
                setNotice('channels', 'Add a YouTube URL, @handle or channel name first.', 'error'); refresh(helpers); return;
            }
            var payloadFor = function (one) {
                return { source: one, sources: sources, scope: val('ap2-ch-scope') || 'latest30',
                    transcriptLimit: num(val('ap2-ch-limit'), 3), voice: val('ap2-ch-voice').trim(),
                    auto: isChecked('ap2-ch-auto') };
            };
            if (importMode) {
                var failed = [];
                var tasks = sources.map(function (one) {
                    return Promise.resolve(action(helpers, name, payloadFor(one))).then(function (res) {
                        if (!res || res.ok === false) failed.push(one + ' (' + errorText(res, 'failed') + ')');
                    }).catch(function (e) {
                        failed.push(one + ' (' + (e && e.message ? e.message : 'action failed') + ')');
                    });
                });
                Promise.all(tasks).then(function () {
                    if (failed.length) setNotice('channels', 'Could not add: ' + failed.join('; '), 'error');
                    refresh(helpers);
                });
            } else {
                runAct(helpers, 'channels', name, payloadFor(source || sources[0]));
            }
        } else if (name === 'channels-update') {
            if (!id) return;
            var mode = el ? str(el.getAttribute('data-copy') || '') : '';
            if (mode === 'settings') {
                var fromId = val('ap2-copy-from');
                var src = channelsOf(ui.state, helpers).filter(function (x) { return str(x && x.id) === fromId; })[0];
                if (!src) { setNotice('niche', 'Select a channel to copy settings from.', 'error'); refresh(helpers); return; }
                runAct(helpers, 'niche', name, { id: id, patch: safeSettingsOf(src) });
            } else if (mode === 'save-batch') {
                if (!c) return;
                var sets = arr(c.savedAngleSets).concat([{
                    label: 'Batch ' + (arr(c.savedAngleSets).length + 1),
                    angles: arr(c.angleSuggestions).length ? arr(c.angleSuggestions) : arr(c.angles),
                    savedAt: new Date().toISOString()
                }]);
                runAct(helpers, 'niche', name, { id: cid, patch: { savedAngleSets: sets } }, function (res) {
                    var stored = arr(res && res.channel && res.channel.savedAngleSets);
                    if (stored.length < sets.length) {
                        setNotice('niche', 'The saved batch was not stored. Try again after refreshing channel settings.', 'error');
                    }
                    refresh(helpers);
                });
            } else if (el && el.tagName === 'INPUT') {
                runAct(helpers, 'channels', name, { id: id, patch: { auto: !!el.checked } });
            } else {
                runAct(helpers, 'channels', name, { id: id, patch: {} });
            }
        } else if (name === 'channels-delete') {
            if (!id) return;
            if (ui.confirmDelete !== id) { ui.confirmDelete = id; refresh(helpers); return; }
            ui.confirmDelete = '';
            runAct(helpers, 'channels', name, { id: id });
        } else if (name === 'channels-research') {
            if (!id) return;
            runAct(helpers, 'channels', name, { id: id, force: false });
        } else if (name === 'brand-generate') {
            if (!cid || !el) return;
            var step = str(el.getAttribute('data-step') || 'name');
            runAct(helpers, 'channels', name, { id: cid, step: step,
                count: num(val('ap2-brand-count'), 10), styleId: val('ap2-brand-style') }, function (res) {
                storeBrand(cid, step, res);
                if (step === 'name' && !arr(res && res.names).length) {
                    setNotice('channels', 'The engine returned no name suggestions.', 'warn');
                }
                refresh(helpers);
            });
        } else if (name === 'brand-create') {
            if (!cid) return;
            var b = brandFor(cid, ui.state, c);
            var picked = [];
            var root = document.getElementById('ap2-panel-channels');
            if (!root) root = document.querySelector('[data-ap2-panel="channels"]');
            if (root) {
                Array.prototype.forEach.call(root.querySelectorAll('.ar-chip-active[data-ap2-brand-pick][data-step="name"]'), function (x) {
                    picked.push(x.getAttribute('data-ap2-brand-pick'));
                });
            }
            if (!picked.length) picked = arr(b.name).slice(0, num(val('ap2-brand-howmany'), 1));
            runAct(helpers, 'channels', name, { id: cid, draft: brandDraftOf(c, b),
                howMany: num(val('ap2-brand-howmany'), 1), names: picked, styleId: val('ap2-brand-style') });
        }
    }
    function bindPanel(key, root, helpers) {
        var panel = root;
        if (!panel) return;
        if (panel.__ap2ChannelsBound) return;
        panel.__ap2ChannelsBound = true;
        ui.bound[key] = helpers;
        panel.addEventListener('click', function (e) {
            var t = e.target;
            if (!t || !t.closest) return;
            var tpl = t.closest('[data-ap2-template-action]');
            if (tpl) { e.preventDefault(); handleTemplateLocal(tpl.getAttribute('data-ap2-template-action'), tpl, helpers); return; }
            var formula = t.closest('[data-ap2-formula]');
            if (formula) { e.preventDefault(); handleTemplateLocal('formula', formula, helpers); return; }
            var version = t.closest('[data-ap2-version]');
            if (version) { e.preventDefault(); handleTemplateLocal('version', version, helpers); return; }
            var pick = t.closest('[data-ap2-brand-pick]');
            if (pick) {
                e.preventDefault();
                var c = currentOf(ui.state, helpers);
                var b = brandFor(c ? str(c.id) : '', ui.state, c);
                var chosen = pick.getAttribute('data-ap2-brand-pick');
                var step = str(pick.getAttribute('data-step') || 'name');
                if (step !== 'name') {
                    var field = document.getElementById('ap2-brand-' + (step === 'description' ? 'about' : step));
                    if (field) field.value = chosen;
                } else {
                    // Only the name chip may change the channel name draft.
                    b.selected = chosen;
                    var draft = document.getElementById('ap2-brand-draft');
                    if (draft) draft.value = chosen;
                }
                Array.prototype.forEach.call(panel.querySelectorAll('[data-ap2-brand-pick]'), function (x) {
                    var on = x === pick;
                    x.classList.toggle('ar-chip-active', on);
                    x.setAttribute('aria-pressed', on ? 'true' : 'false');
                });
                return;
            }
            var hide = t.closest('[data-ap2-angle-hide]');
            if (hide) {
                e.preventDefault();
                var cur = currentOf(ui.state, helpers);
                if (cur) {
                    var keyId = str(cur.id);
                    ui.hiddenAngles[keyId] = ui.hiddenAngles[keyId] || {};
                    ui.hiddenAngles[keyId][hide.getAttribute('data-ap2-angle-hide')] = true;
                    refresh(helpers);
                }
                return;
            }
            var restore = t.closest('[data-ap2-angle-restore]');
            if (restore) {
                e.preventDefault();
                var cc = currentOf(ui.state, helpers);
                if (cc) {
                    var set = arr(cc.savedAngleSets)[num(restore.getAttribute('data-ap2-angle-restore'), 0)];
                    if (set) {
                        runAct(helpers, 'niche', 'channels-update', { id: str(cc.id), patch: {
                            angles: arr(set.angles), angleSuggestions: arr(set.angles)
                        } }, function (res) {
                            var got = arr(res && res.channel && res.channel.angleSuggestions);
                            if (!got.length) setNotice('niche', 'The suggestion set was not restored. Refresh and try again.', 'error');
                            ui.hiddenAngles[str(cc.id)] = {};
                            refresh(helpers);
                        });
                    }
                }
                return;
            }
            var strategy = t.closest('[data-ap2-strategy]');
            if (strategy) {
                e.preventDefault();
                var ch = currentOf(ui.state, helpers);
                if (ch) {
                    ui.strategy[str(ch.id)] = strategy.getAttribute('data-ap2-strategy');
                    refresh(helpers);
                }
                return;
            }
            var selectEl = t.closest('[data-ap2-select]');
            if (selectEl) { e.preventDefault(); selectChannel(helpers, selectEl.getAttribute('data-ap2-select')); return; }
            var el = t.closest('[data-ap2-action]');
            if (el && el.tagName === 'BUTTON') {
                e.preventDefault();
                if (el.getAttribute('data-ap2-action') === 'set-current') return;
                handleAction(el.getAttribute('data-ap2-action'), el, helpers);
            }
        });
        panel.addEventListener('change', function (e) {
            var t = e.target;
            if (!t || !t.closest) return;
            var selectEl = t.closest('[data-ap2-action="set-current"]');
            if (selectEl) { selectChannel(helpers, selectEl.value); return; }
            var angle = t.closest('input[name="ap2-angle"]');
            if (angle) {
                var c = currentOf(ui.state, helpers);
                if (c) ui.pickedAngle[str(c.id)] = angle.value;
                return;
            }
            if (t.id === 'ap2-tpl-auto') {
                var cc = currentOf(ui.state, helpers);
                if (cc) ui.autoApprove[str(cc.id)] = !!t.checked;
                repaintTemplate(helpers);
                return;
            }
            if (t.id === 'ap2-tpl-tone') { repaintTemplate(helpers); return; }
            var actionEl = t.closest('[data-ap2-action="channels-update"]');
            if (actionEl) { handleAction('channels-update', actionEl, helpers); }
        });
        panel.addEventListener('input', function (e) {
            var t = e.target;
            if (!t || !t.id) return;
            var watched = ['ap2-tpl-prompt', 'ap2-tpl-problem', 'ap2-tpl-payoff', 'ap2-tpl-structure',
                'ap2-tpl-hook', 'ap2-tpl-cta', 'ap2-tpl-tone', 'ap2-tpl-length'];
            if (watched.indexOf(t.id) < 0) return;
            if (t.id === 'ap2-tpl-problem' || t.id === 'ap2-tpl-payoff') syncPartsIntoStructure();
            else if (t.id === 'ap2-tpl-structure') syncStructureIntoParts();
            repaintTemplate(helpers);
        });
    }

    AP2.niche = {
        render: function (state, helpers) { return renderNiche(state, helpers); },
        bind: function (root, helpers) { bindPanel('niche', root, helpers); }
    };
    AP2.template = {
        render: function (state, helpers) { return renderTemplate(state, helpers); },
        bind: function (root, helpers) { bindPanel('template', root, helpers); }
    };
    AP2.channels = {
        render: function (state, helpers) { return renderChannels(state, helpers); },
        bind: function (root, helpers) { bindPanel('channels', root, helpers); }
    };
})();
