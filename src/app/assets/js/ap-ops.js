/* VidPulse - Autopilot 2.0 operations panels (Jobs, Publishing, History, Daily, Settings)
 * Interface: window.AP2.<panel> = { render(state, helpers), bind(root, helpers) }
 * Autopilot mutations go through helpers.action(...). YouTube publishing uses only
 * the existing electronAPI.youtube* / listJobs bridges; this module never creates
 * or bypasses a publishing path.
 *
 * ROUND 55: Jobs, Publishing, Run history and Daily history follow the reference
 * information architecture and use scoped ar-* classes only. Controls handled by
 * this module carry data-ap2-local so the core action router dispatches once.
 */
(function () {
    'use strict';

    var AP2 = (window.AP2 = window.AP2 || {});

    /* ---------- primitives ---------- */
    function esc(v) {
        if (v === null || v === undefined) return '';
        if (typeof window.escapeHtml === 'function') return window.escapeHtml(String(v));
        return String(v).replace(/[&<>"']/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' }[c];
        });
    }
    function arr(v) { return Array.isArray(v) ? v : []; }
    function str(v) { return v === null || v === undefined ? '' : String(v); }
    function num(v, d) { var n = Number(v); return isFinite(n) ? n : (d === undefined ? 0 : d); }
    function attr(el, name) { return el ? str(el.getAttribute(name)) : ''; }
    function dateText(v) {
        if (v === null || v === undefined || v === '') return '-';
        var raw = str(v);
        /* Date-only values are calendar days: parse them in local time so a
           negative timezone cannot push them back to the previous evening. */
        var day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
        if (day) {
            var cal = new Date(Number(day[1]), Number(day[2]) - 1, Number(day[3]));
            if (!isNaN(cal.getTime())) return cal.toLocaleDateString();
        }
        var d = new Date(v);
        if (!isNaN(d.getTime())) return d.toLocaleString();
        var iso = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/.exec(raw);
        if (iso) {
            var local = new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]),
                Number(iso[4]), Number(iso[5]));
            if (!isNaN(local.getTime())) return local.toLocaleString();
        }
        return raw;
    }
    function dateCell(raw, fallback) {
        var value = raw === null || raw === undefined || raw === '' ? str(fallback || '') : str(raw);
        return '<td data-date="' + esc(value) + '">' + esc(dateText(value)) + '</td>';
    }
    function todayISO() {
        var d = new Date();
        return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    }
    function itemLabel(item, i) {
        if (item === null || item === undefined) return 'Item ' + (i + 1);
        if (typeof item !== 'object') return str(item);
        var keys = ['title', 'name', 'label', 'text', 'videoTitle', 'query', 'url', 'id'];
        for (var k = 0; k < keys.length; k++) if (item[keys[k]]) return str(item[keys[k]]);
        return 'Item ' + (i + 1);
    }
    function itemId(item, i) {
        if (item && typeof item === 'object') {
            var keys = ['id', 'jobId', 'videoId', 'url', 'title', 'name'];
            for (var k = 0; k < keys.length; k++) {
                if (item[keys[k]] !== undefined && item[keys[k]] !== null) return str(item[keys[k]]);
            }
        }
        return str(i);
    }
    function itemMeta(item) {
        if (!item || typeof item !== 'object') return '';
        var keys = ['description', 'summary', 'reason', 'notes', 'category', 'source', 'error'];
        var out = [];
        for (var k = 0; k < keys.length; k++) {
            if (item[keys[k]] !== undefined && item[keys[k]] !== null && item[keys[k]] !== '') out.push(str(item[keys[k]]));
        }
        return out.join(' | ');
    }
    function getPath(obj, path) {
        var cur = obj;
        var parts = str(path).split('.');
        for (var i = 0; i < parts.length; i++) {
            if (!cur || typeof cur !== 'object') return undefined;
            cur = cur[parts[i]];
        }
        return cur;
    }
    function setPath(obj, path, value) {
        var parts = str(path).split('.');
        var cur = obj;
        for (var i = 0; i < parts.length - 1; i++) {
            if (!cur[parts[i]] || typeof cur[parts[i]] !== 'object') cur[parts[i]] = {};
            cur = cur[parts[i]];
        }
        cur[parts[parts.length - 1]] = value;
    }
    function allChannels(state) {
        var out = [];
        arr(state && state.channels).forEach(function (c) {
            out.push(c);
            arr(c.children).forEach(function (child) { out.push(child); });
        });
        return out;
    }
    function channelName(state, id) {
        if (!id) return '-';
        var found = allChannels(state).filter(function (c) { return str(c.id) === str(id); })[0];
        return found ? str(found.name || found.id) : str(id);
    }
    function normalizeList(v) {
        if (Array.isArray(v)) return v;
        if (v && Array.isArray(v.items)) return v.items;
        return [];
    }
    function byId(root, id) {
        if (root && typeof root.querySelector === 'function') return root.querySelector('#' + id);
        return document.getElementById(id);
    }
    function val(root, id) {
        var el = byId(root, id);
        return el ? str(el.value) : '';
    }

    /* ---------- action plumbing ---------- */
    function call(helpers, name, payload) {
        if (!helpers || typeof helpers.action !== 'function') return undefined;
        try { return helpers.action(name, payload || {}); }
        catch (e) { return Promise.resolve({ ok: false, error: String(e && e.message || e) }); }
    }
    function settle(out, done) {
        if (!out || typeof out.then !== 'function') { done(out); return; }
        out.then(done).catch(function (e) { done({ ok: false, error: String(e && e.message || e) }); });
    }
    function actionResult(helpers, name, payload) {
        return new Promise(function (resolve) {
            settle(call(helpers, name, payload), function (res) { resolve(res || {}); });
        });
    }
    function refresh(helpers) {
        if (helpers && typeof helpers.refresh === 'function') { try { helpers.refresh(); } catch (e) {} }
    }
    function toast(helpers, kind, msg) {
        var T = (helpers && helpers.toast) || window.Toast;
        if (T && typeof T[kind] === 'function') { try { T[kind](msg); } catch (e) {} }
    }
    // ROUND 55: these are real in-app handoffs, not dead hash fragments.
    // The existing YouTube Publishing view is the single destination for
    // linking accounts and checking status; no external navigation is faked.
    function openYouTube(helpers) {
        if (typeof window.showView === 'function') {
            window.showView('youtube');
            return Promise.resolve({ ok: true });
        }
        toast(helpers, 'error', 'YouTube Publishing is unavailable in this view.');
        return Promise.resolve({ ok: false, code: 'navigation-unavailable' });
    }
    /* Every control in this file is stamped data-ap2-local. Delegated events stop
       propagation so the core router cannot dispatch the same control twice, and
       local selects are handled on change while buttons are handled on click. */
    function localFrom(target) {
        var el = target && target.closest ? target.closest('[data-ap2-local][data-ap2-action]') : null;
        return el && el.hasAttribute('data-ap2-local') ? el : null;
    }
    function delegate(root, ns, handler, helpers) {
        if (!root || typeof root.addEventListener !== 'function') return;
        var flag = '__ap2Ops_' + ns;
        if (root[flag]) return;
        root[flag] = true;
        function dispatch(el, ev) {
            var action = attr(el, 'data-ap2-action');
            if (!action) return;
            var out;
            try { out = handler(el, action, ev); }
            catch (e) { toast(helpers, 'error', String(e && e.message || e)); return; }
            settle(out, function (res) {
                if (res && res.ok === false && res.error) toast(helpers, 'error', str(res.error));
                refresh(helpers);
            });
        }
        root.addEventListener('click', function (ev) {
            var el = localFrom(ev.target);
            if (!el || (typeof root.contains === 'function' && !root.contains(el))) return;
            var tag = str(el.tagName).toUpperCase();
            if (tag === 'SELECT' || (tag === 'INPUT' && str(el.type).toLowerCase() !== 'checkbox')) return;
            ev.stopPropagation();
            if (tag !== 'INPUT') ev.preventDefault();
            dispatch(el, ev);
        });
        root.addEventListener('change', function (ev) {
            var el = localFrom(ev.target);
            if (!el || (typeof root.contains === 'function' && !root.contains(el))) return;
            ev.stopPropagation();
            var tag = str(el.tagName).toUpperCase();
            if (tag === 'INPUT' && str(el.type).toLowerCase() === 'checkbox') return;
            dispatch(el, ev);
        });
    }
    /* One request at a time per panel action: duplicate clicks never re-enter IPC. */
    function guarded(bag, key, run) {
        if (bag[key]) return Promise.resolve({ ok: false, error: 'Request already in progress.' });
        bag[key] = true;
        var out;
        try { out = run(); }
        catch (e) { bag[key] = false; return Promise.resolve({ ok: false, error: String(e && e.message || e) }); }
        return new Promise(function (resolve) {
            settle(out, function (res) { bag[key] = false; resolve(res || {}); });
        });
    }

    /* ---------- legacy markup helpers (Settings markup is intentionally unchanged) ---------- */
    function field(label, control) {
        var named = control.replace(/<(input|select|textarea)\b/, function (m, tag) {
            return '<' + tag + ' aria-label="' + esc(label) + '"';
        });
        return '<label class="ap-field ux-field"><span class="ux-label">' + esc(label) + '</span>' + named + '</label>';
    }
    function input(id, type, value, extra) {
        return '<input id="' + id + '" class="form-input ux-input" type="' + type + '" value="' +
            esc(value === null || value === undefined ? '' : value) + '" ' + (extra || '') + ' />';
    }
    function textarea(id, value, rows) {
        return '<textarea id="' + id + '" class="form-input ux-textarea" rows="' + (rows || 3) + '">' +
            esc(value === null || value === undefined ? '' : value) + '</textarea>';
    }
    function checkbox(id, isChecked, label) {
        return '<label class="ap-check ux-field"><input id="' + id + '" data-ap2-local type="checkbox" aria-label="' + esc(label) + '"' +
            (isChecked ? ' checked' : '') + ' /> ' + esc(label) + '</label>';
    }
    function select(id, options, value, extra) {
        var opts = options.map(function (o) {
            return '<option value="' + esc(o[0]) + '"' + (String(o[0]) === String(value) ? ' selected' : '') +
                '>' + esc(o[1]) + '</option>';
        }).join('');
        return '<select id="' + id + '" class="form-select ux-select" ' + (extra || '') + '>' + opts + '</select>';
    }
    function btn(action, label, cls, extra) {
        return '<button type="button" class="' + (cls || 'btn btn-ghost btn-sm') +
            '" data-ap2-local data-ap2-action="' + esc(action) + '" ' + (extra || '') + '>' + label + '</button>';
    }
    function err(msg) { return '<div class="ap-empty ux-state" role="alert">' + esc(msg) + '</div>'; }
    function heading(text) { return '<h4 class="ux-section-title">' + esc(text) + '</h4>'; }

    /* ---------- scoped ar-* markup helpers (ROUND 55 panels) ---------- */
    function arBtn(action, label, cls, extra) {
        return '<button type="button" class="ar-btn ' + esc(cls || 'ar-btn-ghost') +
            '" data-ap2-local data-ap2-action="' + esc(action) + '" ' + (extra || '') + '>' + label + '</button>';
    }
    function arBadge(text, kind) {
        return '<span class="ar-chip' + (kind ? ' ar-chip-' + esc(kind) : '') + '">' + esc(text) + '</span>';
    }
    function arNote(msg) { return '<p class="ar-hint">' + esc(msg) + '</p>'; }
    function arLede(msg) { return '<p class="ar-hint">' + esc(msg) + '</p>'; }
    function arEmpty(title, noteText) {
        return '<div class="ar-empty"><div class="ar-empty-title">' + esc(title) + '</div>' +
            (noteText ? '<div class="ar-empty-note">' + esc(noteText) + '</div>' : '') + '</div>';
    }
    function arError(msg) {
        return '<div class="ar-state ar-state-error" role="alert">' + esc(msg) + '</div>';
    }
    function arSuccess(msg) {
        return '<div class="ar-state ar-state-success" role="status">' + esc(msg) + '</div>';
    }
    function arStats(items) {
        return '<div class="ar-metrics">' + items.map(function (it) {
            return '<div class="ar-metric"><small>' + esc(it[0]) +
                '</small><strong>' + esc(it[1]) + '</strong></div>';
        }).join('') + '</div>';
    }
    function arTable(headers, rows, emptyText) {
        var head = headers.map(function (h) { return '<th>' + esc(h) + '</th>'; }).join('');
        var body = rows.length ? rows.join('') :
            '<tr><td colspan="' + headers.length + '">' + esc(emptyText || 'Nothing here yet.') + '</td></tr>';
        return '<div class="ar-table-scroll"><table class="ar-table"><thead><tr>' + head +
            '</tr></thead><tbody>' + body + '</tbody></table></div>';
    }
    function arSection(title, body, meta) {
        return '<section class="ar-section"><div class="ar-card-head"><h3 class="ar-section-title">' +
            esc(title) + '</h3>' + (meta || '') + '</div>' + body + '</section>';
    }
    function arField(label, control) {
        var named = control.replace(/<(input|select|textarea)\b/, function (m, tag) {
            return '<' + tag + ' aria-label="' + esc(label) + '"';
        });
        return '<label class="ar-field"><span class="ar-field-label">' + esc(label) + '</span>' + named + '</label>';
    }
    function arInput(id, type, value, extra) {
        return '<input id="' + id + '" class="ar-input" type="' + type + '" value="' +
            esc(value === null || value === undefined ? '' : value) + '" ' + (extra || '') + ' />';
    }
    function arSelect(id, options, value, extra) {
        var opts = options.map(function (o) {
            return '<option value="' + esc(o[0]) + '"' + (String(o[0]) === String(value) ? ' selected' : '') +
                '>' + esc(o[1]) + '</option>';
        }).join('');
        return '<select id="' + id + '" class="ar-select" ' + (extra || '') + '>' + opts + '</select>';
    }
    function arBar(value) {
        var pct = Math.max(0, Math.min(100, num(value, 0)));
        return '<div class="ar-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' +
            pct + '"><i style="width:' + pct + '%"></i></div>';
    }
    function safeYoutubeUrl(v) {
        var s = str(v);
        return /^https:\/\/(www\.)?(youtube\.com|youtu\.be)\//i.test(s) ? s : '';
    }

    /* ---------- local UI state ---------- */
    var S = {
        jobs: { selected: {}, error: '', channel: '', stage: 'all' },
        history: { limit: 25, data: null, error: '', busy: false },
        daily: { date: todayISO(), data: null, error: '', busy: false },
        publishing: {
            filter: 'all', status: null, queue: [], jobs: [], error: '', testResult: '',
            loaded: false, subscribed: false,
            busy: { load: false, test: false, toggle: false, queue: false }
        },
        settings: { tests: null, error: '', busy: { save: false, tests: false, export: false } }
    };

    /* ========================== Jobs ========================== */
    var JOB_GROUPS = [
        ['review', 'Waiting review'], ['writing', 'Writing scripts'], ['pending', 'Pending'],
        ['queued', 'Sent to the queue'], ['rendering', 'Rendering videos'],
        ['completed', 'Completed'], ['interrupted', 'Interrupted'], ['problems', 'Problems']
    ];
    var JOB_HINTS = {
        review: 'No scripts are waiting for approval.',
        writing: 'No scripts are being written.',
        pending: 'No videos are waiting their turn.',
        queued: 'Nothing is waiting in the render queue.',
        rendering: 'Nothing is rendering right now.',
        completed: 'No videos have finished yet.',
        interrupted: 'No videos were interrupted.',
        problems: 'No problems - everything is fine.'
    };
    function jobGroup(job) {
        var raw = str(job && job.stage || '').toLowerCase() || str(job && job.status || '').toLowerCase();
        var reviewable = raw === 'review' || ((raw === 'stopped' || raw === 'failed') && !!job.script);
        if (reviewable) return 'review';
        if (raw === 'script' || raw === 'writing') return 'writing';
        if (raw === 'metadata' || raw === 'waiting' || raw === 'ready' || raw === 'pending') return 'pending';
        if (raw === 'queued') return 'queued';
        if (raw === 'rendering' || raw === 'packaging' || raw === 'running' || raw === 'uploading') return 'rendering';
        if (raw === 'done' || raw === 'passed' || raw === 'completed' || raw === 'success' || raw === 'published') return 'completed';
        if (raw === 'stopped' || raw === 'cancelled' || raw === 'canceled') return 'interrupted';
        return 'problems';
    }
    function stageLabel(job) {
        var raw = str(job && job.stage || '').toLowerCase() || str(job && job.status || '').toLowerCase() || 'queued';
        var names = {
            review: 'Waiting review', script: 'Writing', writing: 'Writing', metadata: 'Preparing description',
            waiting: 'Waiting', ready: 'Up next', pending: 'Pending', queued: 'In queue', packaging: 'Packaging',
            rendering: 'Rendering', running: 'Rendering', uploading: 'Uploading', done: 'Finished', passed: 'Finished',
            completed: 'Finished', success: 'Finished', published: 'Finished', failed: 'Problem', error: 'Problem',
            stopped: 'Interrupted', cancelled: 'Cancelled', canceled: 'Cancelled'
        };
        return names[raw] || raw;
    }
    function selectedIds() {
        return Object.keys(S.jobs.selected).filter(function (k) { return S.jobs.selected[k]; });
    }
    function pruneSelection(root) {
        var live = {};
        arr(root && root.querySelectorAll && root.querySelectorAll('[data-ap2-action="jobs-select"]'))
            .forEach(function (cb) { live[attr(cb, 'data-id')] = true; });
        Object.keys(S.jobs.selected).forEach(function (id) { if (!live[id]) delete S.jobs.selected[id]; });
    }
    function api() { return (typeof window !== 'undefined' && window.electronAPI) || null; }
    function hasBridge(name) {
        var a = api();
        return !!(a && typeof a[name] === 'function');
    }
    function missingBridge(name) {
        return hasBridge(name) ? '' : 'disabled title="The desktop job bridge is not connected."';
    }
    function bridge(name, args) {
        if (!hasBridge(name)) return Promise.resolve({ ok: false, error: name + ' is not connected on this desktop build.' });
        var a = api();
        var out;
        try { out = a[name].apply(a, args || []); }
        catch (e) { return Promise.resolve({ ok: false, error: String(e && e.message || e) }); }
        return new Promise(function (resolve) {
            settle(out, function (res) {
                if (res === false) resolve({ ok: false, error: 'Job state does not allow this action.' });
                else resolve({ ok: true });
            });
        });
    }
    function jobOp(op, ids) {
        var list = arr(ids).filter(Boolean);
        if (!list.length) return Promise.resolve({ ok: false, error: 'No jobs selected.' });
        var name = op === 'retry' ? 'retryJob' : 'removeJob';
        if (!hasBridge(name)) return Promise.resolve({ ok: false, error: name + ' is not connected on this desktop build.' });
        return Promise.all(list.map(function (id) { return bridge(name, [id]); })).then(function (rs) {
            var failed = rs.filter(function (r) { return r.ok === false; }).length;
            if (failed) return { ok: false, error: failed + ' job(s) could not be ' + (op === 'retry' ? 'retried' : 'removed') + '.' };
            return { ok: true };
        });
    }
    function finishedIds(root) {
        return arr(root.querySelectorAll && root.querySelectorAll('[data-ar-bucket="completed"] [data-ap2-action="jobs-select"]'))
            .map(function (cb) { return attr(cb, 'data-id'); }).filter(Boolean);
    }
    function jobCard(job, i, state, bucket) {
        var id = itemId(job, i);
        var key = esc(id);
        var checked = !!S.jobs.selected[id];
        var label = itemLabel(job, i);
        var meta = [channelName(state, job && job.channelId), stageLabel(job),
            dateText(job && (job.createdAt || job.finishedAt))].join(' | ');
        var errText = str(job && (job.error || job.errorMessage));
        return '<article class="ar-job" data-ar-bucket="' + esc(bucket) + '">' +
            '<div class="ar-job-head"><label class="ar-check"><input type="checkbox" data-ap2-local ' +
            'data-ap2-action="jobs-select" data-id="' + key + '"' + (checked ? ' checked' : '') +
            ' aria-label="Select ' + esc(label) + '" /> <span class="ar-job-title">' + esc(label) + '</span></label>' +
            arBadge(stageLabel(job)) + '</div>' +
            '<div class="ar-job-meta">' + esc(meta) + '</div>' +
            (errText ? '<div class="ar-state ar-state-error" role="alert">' + esc(errText) + '</div>' : '') +
            '<div class="ar-actions ar-job-actions">' +
            arBtn('jobs-retry', 'Retry', 'ar-btn-ghost', 'data-id="' + key + '" ' + missingBridge('retryJob')) +
            arBtn('jobs-delete', 'Delete', 'ar-btn-ghost ar-btn-danger', 'data-id="' + key + '" ' + missingBridge('removeJob')) +
            '</div></article>';
    }

    AP2.jobs = {
        render: function (state, helpers) {
            state = state || {};
            var all = arr(state.jobs);
            var run = state.run || {};
            var counts = { review: 0, writing: 0, pending: 0, queued: 0, rendering: 0, completed: 0, interrupted: 0, problems: 0 };
            all.forEach(function (j) { counts[jobGroup(j)] += 1; });
            var groups = {};
            JOB_GROUPS.forEach(function (g) { groups[g[0]] = []; });
            all.forEach(function (job, i) {
                var bucket = jobGroup(job);
                if (S.jobs.stage !== 'all' && S.jobs.stage !== bucket) return;
                if (S.jobs.channel && str(job && job.channelId) !== S.jobs.channel) return;
                groups[bucket].push({ job: job, i: i });
            });
            var selCount = selectedIds().length;
            var channelOpts = [['', 'All channels']].concat(allChannels(state).map(function (c) {
                return [str(c.id), str(c.name || c.id)];
            }));
            var stageOpts = [['all', 'All states']].concat(JOB_GROUPS.map(function (g) {
                return [g[0], g[1] + ' (' + counts[g[0]] + ')'];
            }));
            var html = arNote('Autopilot prepares videos locally. Start or control a run, then review, retry or remove individual jobs.');
            html += arStats([
                ['All', all.length], ['Working', counts.queued + counts.rendering],
                ['Pending', counts.review + counts.writing + counts.pending],
                ['Finished', counts.completed], ['Problems', counts.problems + counts.interrupted]
            ]);
            html += '<div class="ar-actions ar-toolbar">' +
                arBtn('run-start', 'Start run', 'ar-btn-primary') +
                arBtn('run-control', 'Pause', 'ar-btn-ghost', 'data-run="pause"') +
                arBtn('run-control', 'Resume', 'ar-btn-ghost', 'data-run="resume"') +
                arBtn('run-control', 'Stop', 'ar-btn-ghost ar-btn-danger', 'data-run="stop"') +
                '<span class="ar-note">Run status: ' + esc(str(run.status || 'idle')) + '</span></div>';
            html += arSection('Filters', '<div class="ar-actions ar-toolbar">' +
                arField('Channel', arSelect('ap2-jobs-channel', channelOpts, S.jobs.channel,
                    'data-ap2-local data-ap2-action="jobs-filter"')) +
                arField('State', arSelect('ap2-jobs-stage', stageOpts, S.jobs.stage,
                    'data-ap2-local data-ap2-action="jobs-filter"')) +
                arBtn('jobs-filter-reset', 'Reset filters', 'ar-btn-ghost') + '</div>');
            if (!all.length) {
                html += arEmpty('No jobs yet.', 'Start a run above; jobs appear here as their state changes.');
            } else {
                JOB_GROUPS.forEach(function (g) {
                    var list = groups[g[0]];
                    var body = list.length
                        ? '<div class="ar-board-list">' + list.slice(0, 60).map(function (e) {
                            return jobCard(e.job, e.i, state, g[0]);
                        }).join('') + '</div>'
                        : '<div class="ar-board-empty">' + esc(JOB_HINTS[g[0]]) + '</div>';
                    html += arSection(g[1], body, arBadge(String(list.length)));
                });
            }
            html += arSection('Bulk actions', '<div class="ar-actions ar-toolbar">' +
                arBtn('jobs-select-all', 'Select all', 'ar-btn-ghost') +
                arBtn('jobs-select-none', 'Clear selection', 'ar-btn-ghost') +
                arBtn('jobs-bulk-retry', 'Retry selected', 'ar-btn-ghost', missingBridge('retryJob')) +
                arBtn('jobs-bulk-delete', 'Delete selected', 'ar-btn-ghost ar-btn-danger', missingBridge('removeJob')) +
                arBtn('jobs-clear-finished', 'Clear finished', 'ar-btn-ghost ar-btn-danger', missingBridge('removeJob')) +
                '<span class="ar-chip" role="status">' + selCount + ' selected</span></div>');
            if (S.jobs.error) html += arError(S.jobs.error);
            return html;
        },
        bind: function (root, helpers) {
            delegate(root, 'jobs', function (el, action) {
                var id = attr(el, 'data-id');
                switch (action) {
                    case 'run-start': return call(helpers, 'run-start', {});
                    case 'run-control': return call(helpers, 'run-control', { action: attr(el, 'data-run') });
                    case 'jobs-select': S.jobs.selected[id] = !!el.checked; return undefined;
                    case 'jobs-retry': return jobOp('retry', [id]);
                    case 'jobs-delete': return jobOp('delete', [id]);
                    case 'jobs-bulk-retry': pruneSelection(root); return jobOp('retry', selectedIds());
                    case 'jobs-bulk-delete': pruneSelection(root); return jobOp('delete', selectedIds());
                    case 'jobs-clear-finished': {
                        var done = finishedIds(root);
                        if (!done.length) return Promise.resolve({ ok: false, error: 'No finished jobs to clear.' });
                        return jobOp('delete', done);
                    }
                    case 'jobs-select-all':
                        arr(root.querySelectorAll && root.querySelectorAll('[data-ap2-action="jobs-select"]'))
                            .forEach(function (cb) { cb.checked = true; S.jobs.selected[attr(cb, 'data-id')] = true; });
                        return undefined;
                    case 'jobs-select-none':
                        arr(root.querySelectorAll && root.querySelectorAll('[data-ap2-action="jobs-select"]'))
                            .forEach(function (cb) { cb.checked = false; });
                        S.jobs.selected = {};
                        return undefined;
                    case 'jobs-filter': {
                        var c = byId(root, 'ap2-jobs-channel');
                        var s = byId(root, 'ap2-jobs-stage');
                        if (c) S.jobs.channel = str(c.value);
                        if (s) S.jobs.stage = str(s.value);
                        return undefined;
                    }
                    case 'jobs-filter-reset':
                        S.jobs.channel = '';
                        S.jobs.stage = 'all';
                        return undefined;
                }
                return undefined;
            }, helpers);
        }
    };

    /* ========================== Publishing ========================== */
    function pubApi() { return api(); }
    function pubCall(name, args) {
        var a = pubApi();
        if (!a || typeof a[name] !== 'function') {
            return Promise.resolve({ ok: false, error: 'The YouTube publishing bridge is not connected.' });
        }
        var out;
        try { out = a[name].apply(a, args || []); }
        catch (e) { return Promise.resolve({ ok: false, error: String(e && e.message || e) }); }
        return new Promise(function (resolve) {
            settle(out, function (res) {
                if (res === undefined) resolve({ ok: false, error: 'No response from YouTube Publishing.' });
                else if (res === false) resolve({ ok: false, error: 'YouTube Publishing rejected the request.' });
                else resolve(res);
            });
        });
    }
    function listOf(res, key) {
        if (Array.isArray(res)) return res;
        if (!res || res.ok === false) return [];
        return arr(res[key] || res.items || res.rows || res.data);
    }
    function loadPublishing(helpers) {
        return guarded(S.publishing.busy, 'load', function () {
            var a = pubApi();
            if (!a) {
                S.publishing.error = 'The YouTube publishing bridge is not connected.';
                return Promise.resolve();
            }
            var tasks = [pubCall('youtubeStatus'), pubCall('youtubeQueue')];
            tasks.push(typeof a.listJobs === 'function' ? pubCall('listJobs') : Promise.resolve([]));
            return Promise.all(tasks).then(function (rs) {
                var st = rs[0], q = rs[1], jobs = rs[2];
                S.publishing.error = '';
                if (st && st.ok === false) S.publishing.error = str(st.error || 'Could not read YouTube status.');
                else S.publishing.status = st;
                if (q && q.ok === false) {
                    S.publishing.error = S.publishing.error || str(q.error || 'Could not read the upload queue.');
                } else {
                    S.publishing.queue = listOf(q, 'items');
                }
                S.publishing.jobs = listOf(jobs, 'jobs').filter(function (j) {
                    return str(j && j.status).toLowerCase() === 'completed';
                });
            }).catch(function (e) {
                S.publishing.error = String(e && e.message || e);
            });
        });
    }
    function connectedDestinations(status) {
        return arr(status && status.destinations).filter(function (d) { return d && d.connected; });
    }
    function linkStatusCopy(status, enabled) {
        if (!status) return 'YouTube connection status has not loaded yet. Refresh to check the link.';
        if (status.enabled === false) {
            return 'Google sign-in is not configured yet. Link a YouTube channel under YouTube Publishing.';
        }
        var connected = connectedDestinations(status);
        if (!connected.length) {
            return 'No YouTube account is connected yet. Link one under YouTube Publishing before uploading.';
        }
        if (!status.ready) {
            return connected.length + ' account(s) found, but the connection is not ready. Check them under YouTube Publishing.';
        }
        return connected.length + ' YouTube account(s) connected. ' + (enabled
            ? 'Publishing is on, so completed videos can be queued for upload.'
            : 'Publishing is off, so runs only prepare videos locally.');
    }
    function pubStateLabel(s) {
        var labels = {
            queued: 'Queued', validating: 'Checking', uploading: 'Uploading', processing: 'Processing on YouTube',
            scheduled: 'Scheduled', done: 'Published', published: 'Published', held: 'Waiting for approval',
            retrying: 'Trying again', failed: 'Problem', cancelled: 'Cancelled'
        };
        return labels[s] || s || 'Queued';
    }
    var PUB_FILTERS = [
        ['all', 'Everything'], ['queued', 'Queued'], ['uploading', 'Uploading now'],
        ['scheduled', 'Scheduled'], ['done', 'Published'], ['problem', 'Problems']
    ];
    function pubInFilter(row, filter) {
        var s = str(row && row.state || 'queued').toLowerCase();
        if (filter === 'all') return true;
        if (filter === 'uploading') return s === 'uploading' || s === 'retrying' || s === 'validating';
        if (filter === 'problem') return s === 'failed' || s === 'cancelled';
        return s === filter;
    }
    function togglePublishing(helpers) {
        var cur = (helpers && typeof helpers.state === 'function') ? helpers.state() : null;
        var enabled = !!(cur && cur.publishing && cur.publishing.enabled);
        return guarded(S.publishing.busy, 'toggle', function () {
            S.publishing.error = '';
            return actionResult(helpers, 'settings-update', { patch: { publishing: { enabled: !enabled } } })
                .then(function (res) {
                    if (res && res.ok === false) S.publishing.error = str(res.error || 'Could not change publishing state.');
                    return loadPublishing(helpers);
                });
        });
    }
    function testUpload(helpers, root) {
        var jobId = val(root, 'ap2-pub-job');
        var destinationId = val(root, 'ap2-pub-dest');
        var title = val(root, 'ap2-pub-title').trim();
        if (!jobId) { S.publishing.error = 'Choose a completed video from My Jobs first.'; return Promise.resolve(); }
        if (!title) { S.publishing.error = 'Give the test video a title first.'; return Promise.resolve(); }
        return guarded(S.publishing.busy, 'test', function () {
            S.publishing.error = '';
            S.publishing.testResult = '';
            return pubCall('youtubeTestUpload', [{
                jobId: jobId,
                destinationId: destinationId || 'default',
                metadata: {
                    title: title,
                    description: val(root, 'ap2-pub-description').trim(),
                    tags: '',
                    visibility: val(root, 'ap2-pub-visibility') || 'private',
                    categoryId: '22',
                    thumbnailPath: ''
                }
            }]).then(function (res) {
                if (res && res.ok === false) {
                    S.publishing.error = str(res.error || 'Test upload failed.');
                } else {
                    var url = safeYoutubeUrl(res && res.upload && res.upload.youtubeUrl);
                    S.publishing.testResult = 'Test upload complete. The test video is private by default.' +
                        (url ? ' Open: ' + url : '');
                }
                return loadPublishing(helpers);
            });
        });
    }
    function queueAction(helpers, id, action) {
        if (!id || !action) return Promise.resolve({ ok: false, error: 'Queue item and action are required.' });
        return guarded(S.publishing.busy, 'queue', function () {
            S.publishing.error = '';
            return pubCall('youtubeQueueAction', [{ id: id, action: action }]).then(function (res) {
                if (res && res.ok === false) S.publishing.error = str(res.error || 'Queue action failed.');
                return loadPublishing(helpers);
            });
        });
    }

    AP2.publishing = {
        render: function (state, helpers) {
            state = state || {};
            var cur = (helpers && typeof helpers.state === 'function') ? helpers.state() : null;
            var pub = state.publishing || {};
            var enabled = !!pub.enabled;
            var status = S.publishing.status;
            var queue = S.publishing.queue;
            var jobs = S.publishing.jobs;
            var dests = connectedDestinations(status);
            var html = arNote('Autopilot prepares videos locally. Linking, test uploads and scheduling are handled by the existing YouTube Publishing engine.');
            html += '<div class="ar-card ar-pub-head"><div class="ar-card-head">' +
                '<h3 class="ar-section-title">Publishing to YouTube</h3>' +
                arBtn('publish-toggle', enabled ? 'YouTube publishing is ON' : 'YouTube publishing is OFF',
                    enabled ? 'ar-btn-primary' : 'ar-btn-ghost',
                    'aria-pressed="' + (enabled ? 'true' : 'false') + '"') + '</div>' +
                arLede(linkStatusCopy(status, enabled)) +
                '<div class="ar-actions ar-toolbar">' +
                arBtn('youtube-open', 'Link or check a YouTube channel', 'ar-btn-primary') +
                arBtn('publish-refresh', 'Refresh status', 'ar-btn-ghost') + '</div></div>';
            var counts = { queued: 0, uploading: 0, scheduled: 0, done: 0, problem: 0 };
            queue.forEach(function (q) {
                var s = str(q && q.state || '').toLowerCase();
                if (s === 'queued') counts.queued += 1;
                else if (s === 'uploading' || s === 'retrying' || s === 'validating') counts.uploading += 1;
                else if (s === 'scheduled') counts.scheduled += 1;
                else if (s === 'done' || s === 'published') counts.done += 1;
                else if (s === 'failed' || s === 'cancelled') counts.problem += 1;
            });
            html += arStats([
                ['Connected accounts', dests.length], ['Queued', counts.queued], ['Uploading', counts.uploading],
                ['Scheduled', counts.scheduled], ['Published', counts.done], ['Problems', counts.problem]
            ]);
            if (S.publishing.error) html += arError(S.publishing.error);
            if (S.publishing.testResult) html += arSuccess(S.publishing.testResult);

            var jobOpts = [['', jobs.length ? 'Choose a completed video' : 'No completed videos in My Jobs yet']]
                .concat(jobs.map(function (j, i) { return [str(j.id), str(j.title || itemLabel(j, i))]; }));
            var destOpts = [['', dests.length ? 'Choose a connected account' : 'No connected account']]
                .concat(dests.map(function (d) {
                    return [str(d.id), str(d.name || d.id) + (d.email ? ' (' + d.email + ')' : '')];
                }));
            var noTestReason = !jobs.length ? 'No completed videos in My Jobs yet.'
                : (!dests.length ? 'Connect a YouTube account first.' : '');
            html += arSection('Test upload', '<div class="ar-grid ar-grid-2">' +
                arField('Completed video', arSelect('ap2-pub-job', jobOpts, '', 'data-ap2-local')) +
                arField('YouTube account', arSelect('ap2-pub-dest', destOpts, '', 'data-ap2-local')) +
                arField('Title', arInput('ap2-pub-title', 'text', '', 'data-ap2-local maxlength="100"')) +
                arField('Visibility', arSelect('ap2-pub-visibility',
                    [['private', 'Private'], ['unlisted', 'Unlisted'], ['public', 'Public']],
                    'private', 'data-ap2-local')) + '</div>' +
                arField('Description', '<textarea id="ap2-pub-description" class="ar-input" rows="2" data-ap2-local></textarea>') +
                '<div class="ar-actions ar-toolbar">' +
                arBtn('publish-test', 'Upload test video', 'ar-btn-primary',
                    noTestReason ? 'disabled title="' + esc(noTestReason) + '"' : '') +
                '<span class="ar-note">' + esc(noTestReason || 'The test video is uploaded as private.') + '</span>' +
                '</div>');

            var filterBar = '<div class="ar-actions ar-toolbar">' + PUB_FILTERS.map(function (f) {
                var n = queue.filter(function (q) { return pubInFilter(q, f[0]); }).length;
                return arBtn('publish-filter', f[1] + ' (' + n + ')',
                    S.publishing.filter === f[0] ? 'ar-btn-primary' : 'ar-btn-ghost',
                    'data-filter="' + esc(f[0]) + '" aria-pressed="' +
                    (S.publishing.filter === f[0] ? 'true' : 'false') + '"');
            }).join('') + '</div>';
            var rows = queue.filter(function (q) { return pubInFilter(q, S.publishing.filter); })
                .slice(0, 50).map(function (q, i) {
                    var s = str(q && q.state || 'queued').toLowerCase();
                    var url = safeYoutubeUrl(q && q.youtubeUrl);
                    var rawError = q && q.error;
                    var errText = rawError ? str(rawError.plain || rawError.message || rawError) : '';
                    var result = url
                        ? '<a href="' + esc(url) + '" target="_blank" rel="noopener">Open on YouTube</a>'
                        : (errText ? esc(errText) : '-');
                    var idKey = esc(itemId(q, i));
                    var actions = '';
                    if (s === 'queued') actions += arBtn('publish-queue-action', 'Start', 'ar-btn-ghost',
                        'data-id="' + idKey + '" data-queue-action="start"');
                    if (s === 'failed' || s === 'retrying') actions += arBtn('publish-queue-action', 'Retry', 'ar-btn-ghost',
                        'data-id="' + idKey + '" data-queue-action="retry"');
                    if (s !== 'done' && s !== 'published' && s !== 'cancelled') actions += arBtn('publish-queue-action', 'Cancel',
                        'ar-btn-ghost ar-btn-danger', 'data-id="' + idKey + '" data-queue-action="cancel"');
                    return '<tr><td>' + esc(itemLabel(q, i)) + '</td><td>' +
                        esc(str(q && q.destinationId || '-')) + '</td><td>' + arBadge(pubStateLabel(s)) +
                        '</td><td>' + arBar(q && q.progress) + '</td><td>' +
                        esc(dateText(q && q.scheduledAt)) + '</td><td>' + result + '</td><td>' +
                        '<div class="ar-actions">' + actions + '</div></td></tr>';
                });
            html += arSection('Upload queue', filterBar + arTable(
                ['Video', 'Destination', 'State', 'Progress', 'Scheduled', 'Result', 'Actions'],
                rows, 'No uploads match this filter.'));

            var scheduled = queue.filter(function (q) { return q && q.scheduledAt; })
                .sort(function (a, b) { return str(a.scheduledAt).localeCompare(str(b.scheduledAt)); });
            var days = {};
            scheduled.forEach(function (q) {
                var key = str(q.scheduledAt).slice(0, 10) || 'Unscheduled';
                (days[key] = days[key] || []).push(q);
            });
            var calBody = Object.keys(days).sort().map(function (d) {
                return '<div class="ar-cal-day"><h4>' + esc(d) + '</h4>' + days[d].map(function (q, i) {
                    return '<div class="ar-cal-item"><strong>' + esc(itemLabel(q, i)) + '</strong>' +
                        '<span class="ar-job-meta">' + esc(str(q.destinationId || '-') + ' | ' +
                        pubStateLabel(str(q.state))) + '</span></div>';
                }).join('') + '</div>';
            }).join('');
            html += arSection('Publishing calendar',
                calBody || arEmpty('Nothing scheduled yet.', 'Reserved upload dates appear here from the YouTube upload queue.'));
            return html;
        },
        bind: function (root, helpers) {
            delegate(root, 'publishing', function (el, action) {
                switch (action) {
                    case 'youtube-open': return openYouTube(helpers);
                    case 'publish-refresh': return loadPublishing(helpers);
                    case 'publish-toggle': return togglePublishing(helpers);
                    case 'publish-test': return testUpload(helpers, root);
                    case 'publish-filter':
                        S.publishing.filter = attr(el, 'data-filter') || 'all';
                        return undefined;
                    case 'publish-queue-action':
                        return queueAction(helpers, attr(el, 'data-id'), attr(el, 'data-queue-action'));
                }
                return undefined;
            }, helpers);
            root.addEventListener('change', function (ev) {
                var t = ev.target;
                if (!t || t.id !== 'ap2-pub-job') return;
                var job = S.publishing.jobs.filter(function (j) { return str(j.id) === str(t.value); })[0];
                if (!job) return;
                var title = byId(root, 'ap2-pub-title');
                var desc = byId(root, 'ap2-pub-description');
                if (title && !str(title.value).trim()) title.value = str(job.title || '');
                if (desc && !str(desc.value).trim()) {
                    desc.value = str(job.description || (job.metadata && job.metadata.description) || '');
                }
            });
            var a = pubApi();
            if (a && typeof a.onYoutubeProgress === 'function' && !S.publishing.subscribed) {
                S.publishing.subscribed = true;
                try {
                    a.onYoutubeProgress(function () {
                        if (!S.publishing.busy.load) {
                            loadPublishing(helpers).then(function () { refresh(helpers); });
                        }
                    });
                } catch (e) { S.publishing.subscribed = false; }
            }
            if (!S.publishing.loaded && !S.publishing.busy.load) {
                S.publishing.loaded = true;
                loadPublishing(helpers).then(function () { refresh(helpers); });
            }
        }
    };

    /* ========================== Run history ========================== */
    function loadHistory(helpers) {
        return guarded(S.history, 'busy', function () {
            S.history.error = '';
            return actionResult(helpers, 'run-history', { limit: S.history.limit }).then(function (res) {
                if (res && res.ok === false) {
                    S.history.error = str(res.error || 'Could not load history.');
                    S.history.data = [];
                    return;
                }
                S.history.data = normalizeList(res && (res.history || res.runs || res.data || res.rows));
            });
        });
    }
    function historyBadgeKind(status) {
        var s = str(status).toLowerCase();
        if (s === 'idle' || s === 'done' || s === 'passed' || s === 'completed') return 'success';
        if (s === 'stopped' || s === 'paused') return 'warning';
        if (s === 'failed' || s === 'error') return 'error';
        return '';
    }
    AP2.history = {
        render: function (state, helpers) {
            state = state || {};
            var data = S.history.data || arr(state.history);
            var html = arNote('Previous Autopilot runs stored on this device.');
            html += '<div class="ar-actions ar-toolbar">' +
                arField('Rows', arSelect('ap2-history-limit',
                    [['10', '10'], ['25', '25'], ['50', '50'], ['100', '100']], String(S.history.limit))) +
                arBtn('history-load', 'Refresh', 'ar-btn-ghost',
                    S.history.busy ? 'disabled title="Loading..."' : '') + '</div>';
            if (S.history.error) html += arError(S.history.error);
            if (!data.length) {
                html += arEmpty('No runs recorded yet.', 'Start a run in Jobs, then refresh here to see its report.');
            } else {
                html += arTable(['When', 'Status', 'Jobs', 'Finished', 'Queued', 'Channels', 'Details'],
                    data.slice(0, 100).map(function (h, i) {
                        var channels = arr(h && h.channelIds).map(function (id) { return channelName(state, id); });
                        return '<tr>' + dateCell(h && (h.finishedAt || h.startedAt || h.createdAt || h.date)) +
                            '<td>' + arBadge(str(h && h.status || 'done'), historyBadgeKind(h && h.status)) + '</td><td>' +
                            esc(str(h && (h.jobs !== undefined ? h.jobs : (h.videos !== undefined ? h.videos : '-')))) +
                            '</td><td>' + esc(str(h && (h.finished !== undefined ? h.finished : '-'))) +
                            '</td><td>' + esc(str(h && (h.queued !== undefined ? h.queued : '-'))) +
                            '</td><td>' + esc(channels.length ? channels.join(', ') : str(h && h.channelName || '-')) +
                            '</td><td>' + esc(str(h && h.id || itemMeta(h) || itemLabel(h, i))) + '</td></tr>';
                    }), 'No runs recorded yet.');
            }
            return html;
        },
        bind: function (root, helpers) {
            delegate(root, 'history', function (el, action) {
                if (action !== 'history-load') return undefined;
                var elLimit = byId(root, 'ap2-history-limit');
                if (elLimit) S.history.limit = num(elLimit.value, 25);
                return loadHistory(helpers);
            }, helpers);
        }
    };

    /* ========================== Daily history ========================== */
    function loadDaily(helpers) {
        return guarded(S.daily, 'busy', function () {
            S.daily.error = '';
            return actionResult(helpers, 'daily-history', { date: S.daily.date }).then(function (res) {
                if (res && res.ok === false) {
                    S.daily.error = str(res.error || 'Could not load this day.');
                    S.daily.data = [];
                    return;
                }
                S.daily.data = normalizeList(res && (res.daily || res.days || res.data || res.rows));
            });
        });
    }
    function dayValue(row, keys) {
        for (var i = 0; i < keys.length; i++) {
            if (row && row[keys[i]] !== undefined && row[keys[i]] !== null) return str(row[keys[i]]);
        }
        return '-';
    }
    AP2.daily = {
        render: function (state, helpers) {
            state = state || {};
            var data = S.daily.data || arr(state.daily);
            var html = arNote('Daily roll-up of jobs, finished videos and run outcomes.');
            html += '<div class="ar-actions ar-toolbar">' +
                arField('Date', arInput('ap2-daily-date', 'date', S.daily.date, 'data-ap2-local')) +
                arBtn('daily-load', 'Refresh', 'ar-btn-ghost',
                    S.daily.busy ? 'disabled title="Loading..."' : '') + '</div>';
            if (S.daily.error) html += arError(S.daily.error);
            if (!data.length) {
                html += arEmpty('No daily entry for this date.',
                    'Pick a date above and refresh; day reports appear after a run completes.');
            } else {
                html += arTable(['Date', 'Status', 'Jobs', 'Finished', 'Queued', 'Run', 'Details'],
                    data.slice(0, 100).map(function (d, i) {
                        return '<tr>' + dateCell(d && (d.date || d.day) || '', itemLabel(d, i)) +
                            '<td>' + arBadge(str(d && d.status || 'done'), historyBadgeKind(d && d.status)) + '</td><td>' +
                            esc(dayValue(d, ['jobs', 'videos', 'runs'])) + '</td><td>' +
                            esc(dayValue(d, ['finished', 'ideas'])) + '</td><td>' +
                            esc(dayValue(d, ['queued', 'failures'])) + '</td><td>' +
                            esc(str(d && d.runId || '-')) + '</td><td>' +
                            esc(str(d && d.at || itemMeta(d) || itemLabel(d, i))) + '</td></tr>';
                    }), 'No daily entry for this date.');
            }
            return html;
        },
        bind: function (root, helpers) {
            delegate(root, 'daily', function (el, action) {
                if (action !== 'daily-load') return undefined;
                var elDate = byId(root, 'ap2-daily-date');
                if (elDate && elDate.value) S.daily.date = str(elDate.value);
                return loadDaily(helpers);
            }, helpers);
        }
    };

    /* ========================== Settings (unchanged markup) ========================== */
    var SETTINGS_CARDS = [
        { title: 'Automation', desc: 'Global run defaults.', fields: [
            { key: 'enabled', label: 'Enable Autopilot', type: 'check', path: 'enabled' },
            { key: 'parallelism', label: 'Parallelism', type: 'number', path: 'parallelism', def: 3, extra: 'min="1" max="10"' }
        ] },
        { title: 'Schedule', desc: 'Default timezone and cadence for new runs.', fields: [
            { key: 'timezone', label: 'Timezone', type: 'text', path: 'settings.timezone', def: 'UTC' },
            { key: 'days', label: 'Days (Mon,Tue,...)', type: 'list', path: 'settings.schedule.days', def: [] },
            { key: 'times', label: 'Times (HH:MM,...)', type: 'list', path: 'settings.schedule.times', def: [] },
            { key: 'perday', label: 'Videos per day', type: 'number', path: 'settings.schedule.videosPerDay', def: 1, extra: 'min="1" max="20"' }
        ] },
        { title: 'Publishing', desc: 'Allow publishing after a run; accounts are managed separately.', fields: [
            { key: 'publish', label: 'Publish completed videos', type: 'check', path: 'publishing.enabled' }
        ], extra: function () {
            return '<div class="ap-actions ux-actions"><button type="button" ' +
                'class="btn btn-ghost btn-sm ux-btn ux-btn-secondary" data-ap2-local ' +
                'data-ap2-action="youtube-open">Manage YouTube destinations</button></div>';
        } },
        { title: 'Research defaults', desc: 'Applied when a channel is added.', fields: [
            { key: 'scope', label: 'Scan scope', type: 'select', path: 'settings.research.scope', def: 'latest30',
                opts: [['latest30', 'Latest 30'], ['all', 'All videos']] },
            { key: 'transcriptLimit', label: 'Transcript limit', type: 'number', path: 'settings.research.transcriptLimit', def: 20, extra: 'min="1"' },
            { key: 'voice', label: 'Default voice', type: 'text', path: 'settings.research.voice', def: '' }
        ] },
        { title: 'Content templates', desc: 'Script and palette defaults.', fields: [
            { key: 'templateId', label: 'Script template', type: 'text', path: 'settings.content.templateId', def: '' },
            { key: 'palette', label: 'Palette', type: 'select', path: 'settings.content.palette', def: 'Lime on graphite',
                opts: [['Lime on graphite', 'Lime on graphite'], ['Sunset amber', 'Sunset amber'],
                    ['Electric blue', 'Electric blue'], ['Mono contrast', 'Mono contrast'], ['Warm cream', 'Warm cream']] }
        ] },
        { title: 'Metadata defaults', desc: 'Used for generated video metadata.', fields: [
            { key: 'language', label: 'Language', type: 'text', path: 'settings.metadata.language', def: 'en' },
            { key: 'visibility', label: 'Visibility', type: 'select', path: 'settings.metadata.visibility', def: 'private',
                opts: [['private', 'Private'], ['unlisted', 'Unlisted'], ['public', 'Public']] },
            { key: 'category', label: 'Category', type: 'text', path: 'settings.metadata.category', def: 'Entertainment' }
        ] },
        { title: 'Thumbnail style', desc: 'Default thumbnail direction and logo.', fields: [
            { key: 'thumbStyle', label: 'Style', type: 'select', path: 'settings.thumbnails.style', def: 'Auto',
                opts: [['Auto', 'Auto'], ['Cinematic', 'Cinematic'], ['Bright', 'Bright'], ['Minimal', 'Minimal']] },
            { key: 'thumbLogo', label: 'Logo path', type: 'text', path: 'settings.thumbnails.logo', def: '' }
        ] },
        { title: 'Export quality', desc: 'Resolution, frame rate and bitrate for renders.', fields: [
            { key: 'resolution', label: 'Resolution', type: 'select', path: 'settings.export.resolution', def: '1080p',
                opts: [['720p', '720p'], ['1080p', '1080p'], ['4K', '4K']] },
            { key: 'fps', label: 'Frame rate', type: 'select', path: 'settings.export.fps', def: '30',
                opts: [['24', '24 fps'], ['30', '30 fps'], ['60', '60 fps']] },
            { key: 'bitrate', label: 'Bitrate (kbps)', type: 'number', path: 'settings.export.bitrate', def: 8000, extra: 'min="1000"' }
        ] },
        { title: 'Notifications', desc: 'Local alerts for run outcomes.', fields: [
            { key: 'notifyFail', label: 'Notify on failure', type: 'check', path: 'settings.notify.onFail' },
            { key: 'notifyEmail', label: 'Email (optional)', type: 'text', path: 'settings.notify.email', def: '' }
        ] },
        { title: 'Retry & limits', desc: 'Failure handling and operator notes.', fields: [
            { key: 'retryLimit', label: 'Retry limit', type: 'number', path: 'settings.advanced.retryLimit', def: 3, extra: 'min="0"' },
            { key: 'timeout', label: 'Step timeout (s)', type: 'number', path: 'settings.advanced.timeout', def: 120, extra: 'min="10"' },
            { key: 'notes', label: 'Operator notes', type: 'textarea', path: 'settings.advanced.notes', def: '' }
        ] },
        { title: 'Data & diagnostics', desc: 'Export a channel package and check connections.', fields: [
            { key: 'loglevel', label: 'Log level', type: 'select', path: 'settings.advanced.logLevel', def: 'info',
                opts: [['error', 'Errors only'], ['info', 'Info'], ['debug', 'Verbose']] }
        ], extra: function (state) {
            var opts = allChannels(state).map(function (c) { return [str(c.id), str(c.name || c.id)]; });
            if (!opts.length) opts = [['', 'No channels yet']];
            return '<div class="ap-actions ux-actions">' +
                select('ap2-set-export-channel', opts, '', 'aria-label="Channel to export"') +
                btn('export-channel', '<i data-lucide="download" class="icon-xs"></i> Export channel',
                    'btn btn-ghost btn-sm ux-btn ux-btn-secondary',
                    S.settings.busy.export ? 'disabled title="Exporting..."' : '') +
                '</div>';
        } }
    ];
    function renderField(f, state) {
        var id = 'ap2-set-' + f.key;
        var value = getPath(state, f.path);
        if (value === undefined || value === null || value === '') value = f.def;
        var control;
        switch (f.type) {
            case 'check': control = checkbox(id, !!value, f.label); break;
            case 'number': control = input(id, 'number', num(value, f.def || 0), f.extra || ''); break;
            case 'list': control = input(id, 'text', arr(value).join(', '), f.extra || ''); break;
            case 'select': control = select(id, f.opts || [], value, f.extra || ''); break;
            case 'textarea': control = textarea(id, value, f.rows || 3); break;
            default: control = input(id, 'text', value, f.extra || '');
        }
        return f.type === 'check' ? '<div class="ap-field">' + control + '</div>' : field(f.label, control);
    }
    function buildPatch(root) {
        var patch = {};
        SETTINGS_CARDS.forEach(function (card) {
            card.fields.forEach(function (f) {
                var el = byId(root, 'ap2-set-' + f.key);
                if (!el) return;
                var value;
                switch (f.type) {
                    case 'check': value = !!el.checked; break;
                    case 'number': value = num(el.value, f.def || 0); break;
                    case 'list': value = str(el.value).split(',').map(function (x) { return x.trim(); }).filter(Boolean); break;
                    default: value = str(el.value);
                }
                setPath(patch, f.path, value);
            });
        });
        return patch;
    }
    var SETTINGS_GROUPS = [
        { title: 'Automation & Schedule', cards: ['Automation', 'Schedule', 'Publishing', 'Notifications'] },
        { title: 'Output & Research', cards: ['Research defaults', 'Content templates', 'Metadata defaults', 'Thumbnail style', 'Export quality'] },
        { title: 'Diagnostics', cards: ['Retry & limits', 'Data & diagnostics'] }
    ];
    function renderSettingsCard(card, state) {
        var out = '<div class="ap-preview ux-card"><div class="ap-preview-title ux-card-title">' +
            esc(card.title) + '</div>' +
            (card.desc ? '<div class="ap-preview-sub ux-card-note">' + esc(card.desc) + '</div>' : '') +
            '<div class="ap-grid ap-grid-2 ux-grid">' + card.fields.map(function (f) {
                return renderField(f, state);
            }).join('') + '</div>';
        if (card.extra) out += card.extra(state);
        return out + '</div>';
    }
    AP2.settings = {
        render: function (state, helpers) {
            state = state || {};
            var html = '<div class="ap-note ux-note">Global Autopilot defaults. Save sends one nested patch to the local store.</div>';
            var byTitle = {};
            SETTINGS_CARDS.forEach(function (card) { byTitle[card.title] = card; });
            SETTINGS_GROUPS.forEach(function (group) {
                html += '<section class="ux-section"><h3 class="ux-section-title">' + esc(group.title) + '</h3>' +
                    '<div class="ap-grid ap-grid-2 ux-settings-grid">' +
                    group.cards.map(function (title) {
                        return renderSettingsCard(byTitle[title], state);
                    }).join('') + '</div></section>';
            });
            html += '<div class="ap-actions ux-actions ux-sticky-actions">' +
                btn('settings-save', '<i data-lucide="save" class="icon-xs"></i> Save settings',
                    'btn btn-primary btn-sm ux-btn ux-btn-primary',
                    S.settings.busy.save ? 'disabled title="Saving..."' : '') +
                '</div>';
            if (S.settings.error) html += err(S.settings.error);
            html += '<section class="ux-section"><div class="ux-card-head">' + heading('Connection tests') +
                btn('test-all', '<i data-lucide="plug" class="icon-xs"></i> Run connection tests',
                    'btn btn-ghost btn-sm ux-btn ux-btn-secondary',
                    S.settings.busy.tests ? 'disabled title="Testing..."' : '') +
                '</div>';
            if (!S.settings.tests) html += '<div class="ap-empty ux-empty">' +
                '<div class="ux-empty-title">No tests run yet.</div>' +
                '<div class="ux-empty-note">Use Run connection tests above to verify accounts and services.</div></div>';
            else html += '<div class="ap-check-list">' + S.settings.tests.map(function (r) {
                return '<div class="ap-check-row ux-card"><div><div class="ap-check-title">' +
                    esc(str(r && r.step || 'Test')) + '</div><div class="ap-check-meta">' +
                    esc(str(r && r.message || (r && r.ok ? 'OK' : 'Failed'))) + '</div></div>' +
                    '<span class="badge ux-chip">' + (r && r.ok ? 'Pass' : 'Fail') + '</span></div>';
            }).join('') + '</div>';
            return html + '</section>';
        },
        bind: function (root, helpers) {
            delegate(root, 'settings', function (el, action) {
                if (action === 'settings-save') {
                    return guarded(S.settings.busy, 'save', function () {
                        S.settings.error = '';
                        return actionResult(helpers, 'settings-update', { patch: buildPatch(root) }).then(function (res) {
                            if (res && res.ok === false) S.settings.error = str(res.error || 'Could not save settings.');
                        });
                    });
                }
                if (action === 'test-all') {
                    return guarded(S.settings.busy, 'tests', function () {
                        S.settings.error = '';
                        return actionResult(helpers, 'test-all', {}).then(function (res) {
                            if (res && res.ok === false) { S.settings.error = str(res.error || 'Tests failed.'); return; }
                            S.settings.tests = arr(res && res.results);
                        });
                    });
                }
                if (action === 'export-channel') {
                    var sel = byId(root, 'ap2-set-export-channel');
                    var id = sel ? str(sel.value) : '';
                    if (!id) { toast(helpers, 'error', 'Select a channel to export.'); return undefined; }
                    return guarded(S.settings.busy, 'export', function () {
                        return actionResult(helpers, 'export-channel', { id: id }).then(function (res) {
                            if (res && res.ok === false) S.settings.error = str(res.error || 'Export failed.');
                            else if (res && res.path) toast(helpers, 'success', 'Exported to ' + str(res.path));
                        });
                    });
                }
                return undefined;
            }, helpers);
        }
    };
})();
