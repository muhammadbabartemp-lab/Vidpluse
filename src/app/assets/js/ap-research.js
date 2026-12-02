/*
 * AP2 Research + Transcripts panels (ROUND 55 reference-parity rebuild).
 *
 * Pure render contract:
 *   window.AP2.research.render(state, helpers)    -> HTML string for #ap2-panel-research
 *   window.AP2.research.bind(root, helpers)       -> delegated listeners, cleanup fn
 *   window.AP2.transcripts.render(state, helpers) -> HTML string for #ap2-panel-transcripts
 *   window.AP2.transcripts.bind(root, helpers)    -> delegated listeners, cleanup fn
 *
 * Engine actions dispatched through helpers.action only:
 *   channels-add        { source, ... }
 *   channels-research   { id, force?, full? }
 *   transcripts-select  { id, transcriptIds, use? }
 * No new IPC. No polling. No local stage animation: the shared autopilot-event
 * tracker owned by ap-home.js displays Analyze progress. Every locally handled
 * control carries data-ap2-local so autopilot-v2.js never routes it twice.
 * Styling uses only ar-* classes supplied by control-room.css (ar-hint,
 * ar-metrics, ar-metric, ar-table-scroll) plus the pre-existing ux-* / ap2-*
 * scoped classes. No global CSS is created here.
 *
 * All remote text is escaped through helpers.esc(). Exports use saved data only.
 */
(function () {
    'use strict';

    window.AP2 = window.AP2 || {};

    /* ---------------------------------------------------------------- helpers */

    function defaultEsc(v) {
        if (v === null || v === undefined) return '';
        return String(v)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#039;');
    }

    function esc(helpers, v) {
        var fn = helpers && helpers.esc;
        if (typeof fn !== 'function') fn = (typeof window !== 'undefined' && typeof window.escapeHtml === 'function') ? window.escapeHtml : defaultEsc;
        try { return String(fn(v)); } catch (e) { return defaultEsc(v); }
    }

    function resolved(v) { return typeof v === 'function' ? v() : v; }

    function arr(v) { return Array.isArray(v) ? v : []; }

    function allChannels(state, helpers) {
        var v = resolved(helpers && helpers.allChannels);
        if (Array.isArray(v)) return v;
        if (state && Array.isArray(state.allChannels)) return state.allChannels;
        if (state && Array.isArray(state.channels)) return state.channels;
        return [];
    }

    function currentChannel(state, helpers) {
        var v = resolved(helpers && helpers.currentChannel);
        var list = allChannels(state, helpers);
        if (v && typeof v === 'object') return v;
        if (v !== null && v !== undefined) {
            var byId = list.filter(function (c) { return String(c && c.id) === String(v); })[0];
            if (byId) return byId;
        }
        if (state && state.currentChannel && typeof state.currentChannel === 'object') return state.currentChannel;
        var id = (state && state.currentChannelId !== undefined) ? state.currentChannelId : resolved(helpers && helpers.currentChannelId);
        if (id !== null && id !== undefined) {
            var hit = list.filter(function (c) { return String(c && c.id) === String(id); })[0];
            if (hit) return hit;
        }
        return list.length ? list[0] : null;
    }

    function researchOf(channel) {
        if (!channel) return null;
        var r = channel.research;
        if (Array.isArray(r)) r = r[0];
        return (r && typeof r === 'object') ? r : null;
    }

    function transcriptList(channel, research) {
        var t = (channel && channel.transcripts) || (research && research.transcripts);
        return arr(t);
    }

    function selectedSet(channel) {
        var out = {};
        arr(channel && (channel.selectedTranscripts || channel.selected_transcripts)).forEach(function (id) { out[String(id)] = true; });
        return out;
    }

    // The engine keys selectedTranscripts by the transcript's own id (tr-*).
    // videoId only identifies the source video and must never be dispatched.
    function tid(t) {
        if (!t) return '';
        if (t.id !== undefined && t.id !== null && String(t.id)) return String(t.id);
        if (t.videoId !== undefined && t.videoId !== null) return String(t.videoId);
        if (t.video_id !== undefined && t.video_id !== null) return String(t.video_id);
        return '';
    }

    function videoIdOf(t) {
        if (!t) return '';
        if (t.videoId !== undefined && t.videoId !== null) return String(t.videoId);
        if (t.video_id !== undefined && t.video_id !== null) return String(t.video_id);
        return String(t.id || '');
    }

    // Only https URLs, @handles and plain channel ids are safe sources.
    function validSource(v) {
        var s = String(v === null || v === undefined ? '' : v).trim();
        if (!s || /\s/.test(s)) return false;
        if (/^@[A-Za-z0-9._-]{1,30}$/.test(s)) return true;
        if (/^[A-Za-z0-9_-]{2,100}$/.test(s)) return true;
        return httpsOnly(s);
    }

    // Links must be absolute https URLs; a bare channel id is a valid source
    // but a broken relative href.
    function httpsOnly(v) {
        var s = String(v === null || v === undefined ? '' : v).trim();
        if (!s || /\s/.test(s)) return false;
        try { return new URL(s).protocol === 'https:'; }
        catch (e) { return false; }
    }

    // Handles and channel IDs are valid research sources but not URLs; keep
    // Copy source working even where the Async Clipboard API is unavailable.
    function copyTextLocal(value) {
        var text = String(value === null || value === undefined ? '' : value);
        if (typeof document === 'undefined' || !document.body) return false;
        var field = document.createElement('textarea');
        field.value = text;
        field.setAttribute('readonly', '');
        field.style.position = 'fixed';
        field.style.opacity = '0';
        document.body.appendChild(field);
        try { field.select(); return !!document.execCommand('copy'); }
        catch (e) { return false; }
        finally { if (field.parentNode) field.parentNode.removeChild(field); }
    }

    function num(v, fallback) {
        var n = Number(v);
        return Number.isFinite(n) ? n : (fallback || 0);
    }

    function fmt(v) {
        var n = num(v);
        if (Math.abs(n) >= 1000000) return (n / 1000000).toFixed(1) + 'M';
        if (Math.abs(n) >= 1000) return (n / 1000).toFixed(1) + 'K';
        return String(Math.round(n));
    }

    function fmtDateTime(v) {
        if (v === null || v === undefined || v === '') return 'not recorded';
        var d = (v instanceof Date) ? v : new Date(v);
        if (isNaN(d.getTime())) return 'not recorded';
        try {
            return d.toLocaleString(undefined, {
                year: 'numeric', month: 'short', day: 'numeric',
                hour: '2-digit', minute: '2-digit'
            });
        } catch (e) {
            return d.toDateString() + ' ' + d.toTimeString().slice(0, 5);
        }
    }

    function wordCount(text) {
        var s = String(text || '').trim();
        return s ? s.split(/\s+/).length : 0;
    }

    function heatGrid(videos, weighted) {
        var days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
        var grid = days.map(function () { return new Array(24).fill(0); });
        var total = 0;
        arr(videos).forEach(function (v) {
            var raw = v.publishedAt || v.published_at || v.date || v.uploadedAt;
            if (!raw) return;
            var d = new Date(raw);
            if (isNaN(d.getTime())) return;
            var amount = weighted ? Math.max(0, num(v.views !== undefined ? v.views : v.view_count)) : 1;
            grid[d.getDay()][d.getHours()] += amount;
            total += amount;
        });
        var max = 0;
        grid.forEach(function (row) { row.forEach(function (n) { if (n > max) max = n; }); });
        return { days: days, grid: grid, max: max, total: total, weighted: !!weighted };
    }

    function bestSlot(videos) {
        var h = heatGrid(videos);
        var best = null;
        h.grid.forEach(function (row, d) {
            row.forEach(function (n, hour) {
                if (!n) return;
                var views = 0;
                arr(videos).forEach(function (v) {
                    var raw = v.publishedAt || v.published_at || v.date;
                    if (!raw) return;
                    var dt = new Date(raw);
                    if (!isNaN(dt.getTime()) && dt.getDay() === d && dt.getHours() === hour) views += num(v.views || v.view_count);
                });
                if (!best || n > best.n || (n === best.n && views > best.views)) best = { d: d, hour: hour, n: n, views: views };
            });
        });
        return { heat: h, best: best };
    }

    /* -------------------------------------------------- transcript state logic */

    // Rate-limit detection reads only real saved status / error fields.
    function rateLimitedText(v) {
        if (v === null || v === undefined) return false;
        if (typeof v === 'object') {
            return rateLimitedText(v.code) || rateLimitedText(v.message) ||
                rateLimitedText(v.error) || rateLimitedText(v.reason);
        }
        var s = String(v);
        return /(^|[^0-9])429([^0-9]|$)|rate.?limit|quota|too many requests|resource_exhausted|AG_BUSY/i.test(s);
    }

    function transcriptState(t) {
        if (!t || typeof t !== 'object') return 'unavailable';
        var status = String(t.status || '').toLowerCase();
        var source = String(t.source || '');
        if (status === 'ready') return String(t.text || '').trim() ? 'ready' : 'unavailable';
        if (status === 'derived' || /derived|metadata/.test(source.toLowerCase())) return 'derived';
        if (status.indexOf('rate') >= 0 || rateLimitedText(t.status) || rateLimitedText(t.error)) return 'rate-limited';
        return 'unavailable';
    }

    function channelKey(channel) { return channel ? String(channel.id || '') : ''; }

    // A click on a research action is a real in-flight action; this flag only
    // changes status COPY, never progress width or a fake stage animation.
    var pendingResearch = Object.create(null);

    function recoveryInfo(channel, research) {
        var list = transcriptList(channel, research);
        var counts = { ready: 0, derived: 0, 'rate-limited': 0, unavailable: 0 };
        list.forEach(function (t) { counts[transcriptState(t)]++; });

        var pending = channel ? !!pendingResearch[channelKey(channel)] : false;
        var automationRunning = !!(channel && channel.automation &&
            String(channel.automation.status || '').toLowerCase() === 'running');
        var researchRunning = !!(channel && String(channel.status || '').toLowerCase() === 'researching');
        var errors = channel ? arr(channel.researchErrors) : [];
        var errorText = String((channel && channel.error) || '') + ' ' + errors.map(function (e) {
            return (e && (e.code || e.message)) || '';
        }).join(' ');

        if (pending || automationRunning || researchRunning) {
            return { kind: 'researching', label: 'Researching…',
                note: 'Stage progress is shown by the Analyze tracker, not by this panel.' };
        }
        if (counts['rate-limited'] > 0 || rateLimitedText(errorText)) {
            return { kind: 'rate-limited', label: 'Rate limited — retry research',
                note: 'Captions could not be fetched while the provider was rate limited. Saved evidence is unchanged.' };
        }
        if (counts.ready > 0) {
            return { kind: 'ready', label: 'Transcripts ready',
                note: counts.ready + ' real caption transcript(s) saved in this snapshot.' };
        }
        if (counts.derived > 0) {
            return { kind: 'derived', label: 'Transcripts derived from metadata',
                note: counts.derived + ' row(s) came from channel metadata, not captions.' };
        }
        return { kind: 'none', label: 'No transcript evidence yet',
            note: 'Run Analyze channel to collect public captions.' };
    }

    function recoveryMarkup(helpers, channel, research) {
        var info = recoveryInfo(channel, research);
        var retry = (info.kind === 'rate-limited' && channel)
            ? '<button type="button" class="ux-btn ux-btn-ghost"' +
              actionAttrs(helpers, 'channels-research', { id: String(channel.id), force: true }) +
              ' data-ar-recovery-retry>Retry research</button>'
            : '';
        return '<div class="ux-state ar-hint" data-ar-recovery data-state="' + esc(null, info.kind) + '" role="status">' +
            '<strong>' + esc(helpers, info.label) + '</strong> ' +
            '<span>' + esc(helpers, info.note) + '</span>' + retry + '</div>';
    }

    /* ----------------------------------------------------------- attr helpers */

    function actionAttrs(helpers, name, payload) {
        var json = JSON.stringify(payload || {});
        return ' data-ap2-local="1" data-ap2-action="' + esc(helpers, name) +
            '" data-ap2-payload="' + esc(helpers, json) + '"';
    }

    function uiAttrs(kind, value) {
        return ' data-ap2-local="1" data-ap2-ui="' + esc(null, kind) + '"' +
            (value === undefined ? '' : ' data-ap2-value="' + esc(null, value) + '"');
    }

    function readPayload(el) {
        var raw = el.getAttribute('data-ap2-payload') || '{}';
        try { return JSON.parse(raw); } catch (e) { return {}; }
    }

    function notify(helpers, message, level) {
        var t = helpers && helpers.toast;
        var kind = level || 'info';
        try {
            if (t && typeof t === 'object' && typeof t[kind] === 'function') { t[kind](message); return; }
            if (typeof t === 'function') { t(message, kind); return; }
        } catch (e) {}
    }

    function setChannel(helpers, id) {
        var fn = helpers && (typeof helpers.setCurrent === 'function' ? helpers.setCurrent : helpers.selectChannel);
        if (typeof fn === 'function') { try { fn(id); } catch (e) {} }
        else notify(helpers, 'Channel switching is handled by the shell.', 'info');
    }

    function dispatchAction(helpers, name, payload, onSettled) {
        if (name === 'channels-add' && !validSource(payload && payload.source)) {
            notify(helpers, 'Use an https URL, an @handle, or a plain channel id.', 'error');
            if (onSettled) onSettled();
            return;
        }
        if (name !== 'channels-add' && name !== 'channels-research' && name !== 'transcripts-select') {
            if (onSettled) onSettled();
            return;
        }
        if (typeof helpers.action !== 'function') {
            if (onSettled) onSettled();
            return;
        }
        var done = function () { if (onSettled) onSettled(); };
        try {
            var res = helpers.action(name, payload);
            if (res && typeof res.then === 'function') {
                return res.then(function (r) { done(); return r; }, function (e) { done(); throw e; });
            }
            done();
            return res;
        } catch (err) {
            notify(helpers, 'Action failed: ' + (err && err.message ? err.message : 'unknown error'), 'error');
            done();
        }
    }

    function bindOnce(store, root, attach) {
        var prev = store && store.get ? store.get(root) : root.__ap2Cleanup;
        if (typeof prev === 'function') return prev;
        var off = attach();
        var cleanup = function () {
            off();
            if (store && store.delete) store.delete(root); else delete root.__ap2Cleanup;
        };
        if (store && store.set) store.set(root, cleanup); else root.__ap2Cleanup = cleanup;
        return cleanup;
    }

    function empty(helpers, text, note) {
        return '<div class="ux-empty" role="status">' +
            '<div class="ux-empty-title">' + esc(helpers, text) + '</div>' +
            (note ? '<div class="ux-empty-note">' + esc(helpers, note) + '</div>' : '') +
            '</div>';
    }

    function panelHead(helpers, title, lede, actions) {
        return '<div class="ux-page-head" aria-label="' + esc(helpers, title) + '">' +
            '<p class="ar-hint ux-lede">' + esc(helpers, lede) + '</p>' +
            (actions ? '<div class="ux-actions">' + actions + '</div>' : '') +
            '</div>';
    }

    // Compact metric rail: ar-metrics / ar-metric are supplied by control-room.css.
    function metricRail(items) {
        return '<div class="ar-metrics ap2-stats ux-stat-row" role="group" aria-label="Evidence metrics">' +
            items.map(function (it) {
                return '<div class="ar-metric ap2-stat ux-stat"' +
                    (it.tone ? ' data-tone="' + esc(null, it.tone) + '"' : '') + '>' +
                    '<small class="ux-stat-label">' + esc(null, it.label) + '</small>' +
                    '<strong class="ux-stat-value">' + it.value + '</strong>' +
                    (it.note ? '<small>' + esc(null, it.note) + '</small>' : '') +
                    '</div>';
            }).join('') + '</div>';
    }

    function card(title, body, chip) {
        return '<section class="ux-card">' +
            '<div class="ux-card-head"><h4 class="ux-card-title">' + esc(null, title) + '</h4>' +
            (chip ? '<span class="ux-chip">' + esc(null, chip) + '</span>' : '') + '</div>' +
            '<div class="ux-card-body">' + body + '</div></section>';
    }

    /* ------------------------------------------------------ local file export */

    function csvCell(v) {
        var s = (v === null || v === undefined) ? '' : String(v);
        // Neutralise spreadsheet formula injection from saved remote text.
        if (/^[=+\-@]/.test(s)) s = "'" + s;
        if (/[",\r\n]/.test(s)) s = '"' + s.replace(/"/g, '""') + '"';
        return s;
    }

    function csvText(rows) {
        return rows.map(function (row) { return row.map(csvCell).join(','); }).join('\r\n');
    }

    function downloadLocal(helpers, filename, text, mime) {
        try {
            if (typeof document === 'undefined' || !document.createElement) return false;
            var blob = new Blob([String(text || '')], { type: mime || 'text/plain;charset=utf-8' });
            var URLApi = window.URL || window.webkitURL;
            if (!URLApi || typeof URLApi.createObjectURL !== 'function') return false;
            var url = URLApi.createObjectURL(blob);
            var a = document.createElement('a');
            a.href = url;
            a.download = String(filename || 'export.txt');
            a.style.display = 'none';
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            Promise.resolve().then(function () {
                if (typeof URLApi.revokeObjectURL === 'function') URLApi.revokeObjectURL(url);
            });
            notify(helpers, 'Downloaded ' + a.download, 'success');
            return true;
        } catch (e) {
            notify(helpers, 'Download failed: ' + (e && e.message ? e.message : 'unknown error'), 'error');
            return false;
        }
    }

    function safeFilePart(v) {
        return String(v || 'channel').replace(/[^A-Za-z0-9_-]+/g, '_').slice(0, 60) || 'channel';
    }

    function researchCsv(channel, research) {
        var r = research || {};
        var rows = [['Channel', 'Snapshot', 'Source type', 'Rank', 'Video title', 'Views', 'Published', 'Video URL']];
        arr(r.videos).forEach(function (v, i) {
            rows.push([
                String((channel && channel.name) || ''), String(r.at || ''), String(r.sourceType || ''),
                String(v.rank || i + 1), String(v.title || ''),
                (v.views === null || v.views === undefined) ? 'not supplied' : String(v.views),
                String(v.publishedAt || ''), String(v.url || '')
            ]);
        });
        if (rows.length === 1) rows.push(['No saved videos in this research snapshot.']);
        return csvText(rows);
    }

    function transcriptCsv(channel, research, rows) {
        var sel = selectedSet(channel);
        var out = [['Rank', 'Title', 'State', 'Source', 'Words', 'Views', 'Selected', 'Detail']];
        rows.forEach(function (r) {
            var state = transcriptState(r.t);
            out.push([
                String(r.rank), String(r.t.title || ''), state, String(r.t.source || ''),
                String(r.words), String(r.views), sel[r.id] ? 'yes' : 'no',
                String(state === 'ready' ? '' : (r.t.error || 'no saved caption text'))
            ]);
        });
        if (out.length === 1) out.push(['No transcript rows match this view.']);
        return csvText(out);
    }

    function transcriptBundle(channel, research, rows) {
        var parts = rows.map(function (r) {
            var state = transcriptState(r.t);
            return '='.repeat(70) + '\n#' + r.rank + ' ' + String(r.t.title || '') +
                '\nstate: ' + state + '\nsource: ' + String(r.t.source || '') +
                '\n\n' + String(r.t.text || r.t.error || '');
        });
        return parts.length ? parts.join('\n\n') : 'No transcript rows match this view.';
    }

    /* ================================================================ RESEARCH */

    var researchUiByKey = Object.create(null);
    var trUiByKey = Object.create(null);
    var researchBoundByRoot = (typeof WeakMap !== 'undefined') ? new WeakMap() : null;
    var trBoundByRoot = (typeof WeakMap !== 'undefined') ? new WeakMap() : null;

    function uiKey(helpers, channel) {
        var panel = helpers && (helpers.panelId || helpers.panel) ? String(helpers.panelId || helpers.panel) : '';
        return panel + '|' + (channel ? String(channel.id) : '');
    }

    function getUi(bucket, key, defaults) {
        if (!bucket[key]) bucket[key] = defaults();
        return bucket[key];
    }

    function paintRecovery(root, helpers) {
        if (!root) return;
        var box = root.querySelector('[data-ar-recovery]');
        if (!box) return;
        var ch = currentChannel({}, helpers);
        box.outerHTML = recoveryMarkup(helpers, ch, researchOf(ch));
    }

    function heatGridMarkup(helpers, data, hours, weighted) {
        var e = function (v) { return esc(helpers, v); };
        var cell = function (n, d, h) {
            var level = n === 0 ? 0 : n <= Math.ceil(data.max / 4) ? 1 : n <= Math.ceil(data.max / 2) ? 2 : n <= Math.ceil(data.max * 0.75) ? 3 : 4;
            var when = data.days[d] + ' ' + String(h).padStart(2, '0') + ':00';
            var label = (weighted ? fmt(n) + ' view(s)' : n + ' upload(s)') + ' - ' + when;
            var safe = e(label);
            return '<span class="ap2-heat-cell ap2-heat-' + level +
                ' ux-heat-cell ux-heat-cell-' + level +
                '" role="img" aria-label="' + safe + '" title="' + safe + '"></span>';
        };
        return '<div class="ap2-heat-wrap ux-heat" role="group" aria-label="' +
            e(weighted ? 'Views by weekday and hour' : 'Uploads by weekday and hour') + '">' +
            '<div class="ap2-heat-corner ux-heat-corner" aria-hidden="true"></div>' +
            data.days.map(function (day) {
                return '<div class="ap2-heat-day ux-heat-day">' + e(day) + '</div>';
            }).join('') +
            hours.map(function (h) {
                return '<div class="ap2-heat-hour ux-heat-hour">' +
                    (h % 3 === 0 ? String(h).padStart(2, '0') : '') + '</div>' +
                    data.days.map(function (_, d) { return cell(data.grid[d][h], d, h); }).join('');
            }).join('') + '</div>';
    }

    function heatInner(helpers, channel, research, mode) {
        var videos = arr(research && research.videos);
        var weighted = mode === 'views';
        var data = heatGrid(videos, weighted);
        if (!data.total) return empty(helpers, weighted
            ? 'No view counts for dated uploads in this research snapshot yet.'
            : 'No dated uploads in this research snapshot yet.',
            'Run Analyze channel above after new uploads are published to build this view.');
        var allHours = Array.from({ length: 24 }, function (_, h) { return h; });
        var active = allHours.filter(function (h) {
            return data.grid.some(function (row) { return num(row[h]) > 0; });
        });
        var collapsed = active.length > 0 && active.length < allHours.length;
        var legend = '<div class="ux-legend" aria-hidden="true"><span>Less</span>' +
            [0, 1, 2, 3, 4].map(function (n) {
                return '<i class="ux-heat-cell ux-heat-cell-' + n + '"></i>';
            }).join('') + '<span>More</span></div>';
        return heatGridMarkup(helpers, data, collapsed ? active : allHours, weighted) +
            (collapsed
                ? '<details class="ap2-details ux-details"><summary class="ux-chip">Show all 24 hours</summary>' +
                  heatGridMarkup(helpers, data, allHours, weighted) + '</details>'
                : '') +
            legend +
            '<p class="ap2-caption ux-note">' + esc(helpers,
                (weighted ? fmt(data.total) + ' views across dated uploads - view-weighted by publish slot' : data.total + ' dated uploads - upload count') +
                ' - browser local time') + '</p>';
    }

    function evidenceRows(helpers, channel, research) {
        var e = function (v) { return esc(helpers, v); };
        var videos = arr(research && research.videos);
        if (!videos.length) return empty(helpers, 'No videos in this snapshot.',
            'Analyze channel collects the channel public upload list here.');
        var shown = videos.slice(0, 12);
        var body = shown.map(function (v, i) {
            var rank = String(v.rank || i + 1);
            var views = (v.views === null || v.views === undefined) ? 'not supplied' : fmt(v.views);
            var url = String(v.url || '');
            var link = httpsOnly(url)
                ? '<a class="ap2-link" href="' + e(url) + '" target="_blank" rel="noopener">Open</a>'
                : '<span class="ux-note">&mdash;</span>';
            return '<tr data-ap2-video="' + e(String(v.id || '')) + '">' +
                '<td>#' + e(rank) + '</td>' +
                '<td>' + e(v.title || 'Untitled') + '</td>' +
                '<td>' + e(views) + '</td>' +
                '<td>' + e(fmtDateTime(v.publishedAt)) + '</td>' +
                '<td>' + link + '</td></tr>';
        }).join('');
        return '<div class="ar-table-scroll ux-table-wrap"><table class="ux-table">' +
            '<thead><tr><th scope="col">#</th><th scope="col">Video</th><th scope="col">Views</th>' +
            '<th scope="col">Published</th><th scope="col">Source</th></tr></thead>' +
            '<tbody>' + body + '</tbody></table></div>' +
            (videos.length > shown.length
                ? '<p class="ux-note">Showing ' + shown.length + ' of ' + videos.length + ' saved videos.</p>'
                : '');
    }

    function channelSelect(helpers, channels, channel) {
        var e = function (v) { return esc(helpers, v); };
        var id = channel ? String(channel.id) : '';
        return '<div class="ap2-toolbar ux-toolbar">' +
            '<label class="ux-field"><span class="ux-label">Channel</span>' +
            '<select class="ap2-select ux-select" data-ap2-channel-select aria-label="Channel">' +
            (channels.length ? channels.map(function (c) {
                return '<option value="' + e(c.id) + '"' + (channel && String(c.id) === id ? ' selected' : '') + '>' +
                    e(c.name || c.url || c.id) + '</option>';
            }).join('') : '<option value="">No channels yet</option>') +
            '</select></label></div>';
    }

    function researchBody(helpers, channel, research, heatMode) {
        var e = function (v) { return esc(helpers, v); };
        var channels = allChannels(null, helpers);
        var id = channel ? String(channel.id) : '';
        var status = channel ? String(channel.status || 'idle') : 'none';

        var sourceValue = channel && channel.url ? String(channel.url) : '';
        var sourceCopyButton = '<button type="button" class="ux-btn ux-btn-ghost"' +
            uiAttrs('copy-source', sourceValue) + ' data-ar-copy-url>Copy source</button>';
        var source = sourceValue
            ? '<div class="ux-note"><span class="ap2-label">Source</span>' +
              (httpsOnly(sourceValue)
                ? '<a class="ap2-link" href="' + e(sourceValue) + '" target="_blank" rel="noopener">' + e(sourceValue) + '</a>' +
                  sourceCopyButton
                : '<span class="ap2-link" title="' + e(validSource(sourceValue)
                    ? 'Handle or channel ID is kept for research; no live link is generated.'
                    : 'Source is kept for research; no live link is generated.') + '">' +
                  e(sourceValue) + '</span>' + sourceCopyButton) + '</div>'
            : '<p class="ux-note">Created channels share their parent research; no source URL of their own.</p>';

        var actions = channel
            ? '<button type="button" class="ux-btn ux-btn-primary"' +
              actionAttrs(helpers, 'channels-research', { id: id, force: true, full: true }) +
              '>Analyze channel</button>' +
              '<button type="button" class="ux-btn ux-btn-secondary"' +
              actionAttrs(helpers, 'channels-research', { id: id, force: true }) +
              '>Refresh research only</button>' +
              '<button type="button" class="ux-btn ux-btn-ghost"' +
              uiAttrs('export-research-csv') + '>Export CSV</button>'
            : '<span class="ux-note">Add a channel to enable research actions.</span>';

        var head = panelHead(helpers, 'Research',
            'Public videos and available captions saved for this channel. Every figure below comes from the saved snapshot.',
            actions) + channelSelect(helpers, channels, channel) + (channel ? source : '');

        var shell = function (body) {
            return '<div class="ap2-panel-body ap2-research ux-page" data-ar-panel="research">' +
                head + recoveryMarkup(helpers, channel, research) + body + '</div>';
        };

        if (!channel) return shell(empty(helpers, 'No channel to research yet.',
            'Pick a channel in the selector above, then run Analyze channel to see its saved research.'));
        if (status === 'researching') return shell(empty(helpers, 'Research is in progress.',
            'The Analyze tracker shows the live stage. This panel refreshes when the saved snapshot changes.'));
        if (channel.error) {
            return shell('<div class="ux-state ux-state-error" role="alert">' +
                '<strong>' + e('Research could not complete') + '</strong>' +
                '<span>' + e(channel.error) + '</span>' +
                '<button type="button" class="ux-btn ux-btn-secondary"' +
                actionAttrs(helpers, 'channels-research', { id: id, force: true }) + '>Retry research</button></div>');
        }
        if (!research) return shell(empty(helpers, 'Nothing researched for this channel yet.',
            'Use Analyze channel above to collect videos, upload patterns and transcript evidence.'));

        var videos = arr(research.videos);
        var insights = research.insights && typeof research.insights === 'object' ? research.insights : {};
        var transcripts = transcriptList(channel, research);
        var counts = { ready: 0, derived: 0, 'rate-limited': 0, unavailable: 0 };
        transcripts.forEach(function (t) { counts[transcriptState(t)]++; });
        var slot = bestSlot(videos);
        var common = insights.knownTopics || research.topics || [];

        var rail = metricRail([
            { label: 'Videos studied', value: e(String(videos.length)) },
            { label: 'Transcripts ready', value: e(counts.ready + ' / ' + transcripts.length),
                tone: counts.ready ? 'ok' : 'warn' },
            { label: 'Avg views', value: (insights.averageViews === null || insights.averageViews === undefined)
                ? e('not supplied') : e(fmt(insights.averageViews)) },
            { label: 'Confidence', value: e(fmt(insights.confidence) + '%') },
            { label: 'Best upload slot', value: slot.best
                ? e(slot.heat.days[slot.best.d] + ' ' + String(slot.best.hour).padStart(2, '0') + ':00')
                : e('not enough data') },
            { label: 'Snapshot', value: e(fmtDateTime(research.at)) }
        ]);

        var modeChips = ['count', 'views'].map(function (m) {
            var on = heatMode === m;
            return '<button type="button" class="ux-chip' + (on ? ' ux-chip-active' : '') +
                '" aria-pressed="' + (on ? 'true' : 'false') + '"' + uiAttrs('heat-mode', m) + '>' +
                e(m === 'count' ? 'Uploads' : 'Views') + '</button>';
        }).join('');

        var insightBody = '<div class="ap2-badges">' + arr(common).slice(0, 8).map(function (t) {
            return '<span class="ap2-badge">' + e(t) + '</span>';
        }).join('') + '</div>' +
            '<p class="ux-note">' + e(insights.brief || 'No written brief in this research snapshot.') + '</p>' +
            '<div class="ap2-kv"><div>Hooks<br><b>' + e(arr(insights.hooks).slice(0, 4).join(', ') || 'none saved') + '</b></div>' +
            '<div>Breakouts<br><b>' + e(arr(insights.breakouts).slice(0, 3).join(', ') || 'none saved') + '</b></div></div>';

        var heatBody = '<div class="ap2-toolbar ux-toolbar">' + modeChips + '</div>' +
            '<div data-ap2-heat-body>' + heatInner(helpers, channel, research, heatMode) + '</div>';

        var cadenceBody = '<div class="ap2-kv">' +
            '<div>Scope<br><b>' + e(research.name || channel.name || 'not recorded') + '</b></div>' +
            '<div>Source type<br><b>' + e(research.sourceType || 'not recorded') + '</b></div>' +
            '<div>Transcript coverage<br><b>' + e(videos.length
                ? Math.round(counts.ready / videos.length * 100) + '%' : 'not enough data') + '</b></div>' +
            '<div>Refresh type<br><b>' + e(research.forced ? 'forced' : 'cached') + '</b></div></div>' +
            '<p class="ux-note">All figures are formatted from the saved research snapshot; nothing is fetched here.</p>';

        return shell(rail +
            '<div class="ux-grid ux-grid-cards">' +
            card('Evidence: most-viewed uploads', evidenceRows(helpers, channel, research), videos.length + ' saved') +
            card('Audience insights', insightBody) +
            card('7x24 upload pattern', heatBody) +
            card('Cadence and coverage', cadenceBody) +
            '</div>');
    }

    window.AP2.research = {
        render: function (state, helpers) {
            var h = helpers || {};
            var ch = currentChannel(state || {}, h);
            var ui = getUi(researchUiByKey, uiKey(h, ch), function () { return { heatMode: 'count' }; });
            return researchBody(h, ch, researchOf(ch), ui.heatMode === 'views' ? 'views' : 'count');
        },
        bind: function (root, helpers) {
            if (!root) return function () {};
            helpers = helpers || {};
            return bindOnce(researchBoundByRoot, root, function () {
                var ch = currentChannel({}, helpers);
                var ui = getUi(researchUiByKey, uiKey(helpers, ch), function () { return { heatMode: 'count' }; });

                function paintHeat() {
                    var body = root.querySelector('[data-ap2-heat-body]');
                    if (!body) return;
                    var current = currentChannel({}, helpers);
                    body.innerHTML = heatInner(helpers, current, researchOf(current), ui.heatMode);
                    Array.prototype.forEach.call(root.querySelectorAll('[data-ap2-ui="heat-mode"]'), function (b) {
                        var on = b.getAttribute('data-ap2-value') === ui.heatMode;
                        b.classList.toggle('ux-chip-active', on);
                        b.setAttribute('aria-pressed', on ? 'true' : 'false');
                    });
                }

                function onClick(ev) {
                    var t = ev.target;
                    if (!t || !t.closest) return;
                    var actionBtn = t.closest('[data-ap2-action]');
                    if (actionBtn && root.contains(actionBtn)) {
                        var name = actionBtn.getAttribute('data-ap2-action');
                        var payload = readPayload(actionBtn);
                        if (actionBtn.hasAttribute('data-ap2-retry') && payload.id !== undefined) {
                            payload.transcriptId = actionBtn.getAttribute('data-ap2-retry');
                        }
                        var current = currentChannel({}, helpers);
                        var settled = function () {
                            if (current) delete pendingResearch[channelKey(current)];
                            paintRecovery(root, helpers);
                        };
                        if (name === 'channels-research' && current) {
                            pendingResearch[channelKey(current)] = true;
                            paintRecovery(root, helpers);
                        }
                        dispatchAction(helpers, name, payload, settled);
                        return;
                    }
                    var uiBtn = t.closest('[data-ap2-ui]');
                    if (!uiBtn || !root.contains(uiBtn)) return;
                    var kind = uiBtn.getAttribute('data-ap2-ui');
                    var value = uiBtn.getAttribute('data-ap2-value');
                    if (kind === 'heat-mode') {
                        ui.heatMode = value === 'views' ? 'views' : 'count';
                        paintHeat();
                        return;
                    }
                    if (kind === 'copy-source') {
                        var copied = function () { notify(helpers, 'Source copied', 'success'); };
                        if (navigator.clipboard && navigator.clipboard.writeText) {
                            navigator.clipboard.writeText(value || '').then(copied, function () {
                                if (copyTextLocal(value)) copied();
                            });
                        } else if (copyTextLocal(value)) copied();
                        return;
                    }
                    if (kind === 'export-research-csv') {
                        var c = currentChannel({}, helpers);
                        downloadLocal(helpers, safeFilePart(c && c.name) + '_research.csv',
                            researchCsv(c, researchOf(c)), 'text/csv;charset=utf-8');
                    }
                }

                function onChange(ev) {
                    var el = ev.target;
                    if (!el || !el.matches || !el.matches('[data-ap2-channel-select]')) return;
                    setChannel(helpers, el.value);
                }

                root.addEventListener('click', onClick);
                root.addEventListener('change', onChange);
                return function () {
                    root.removeEventListener('click', onClick);
                    root.removeEventListener('change', onChange);
                };
            });
        }
    };

    /* ============================================================= TRANSCRIPTS */

    function transcriptRows(channel, research, ui, helpers) {
        var list = transcriptList(channel, research);
        var sel = selectedSet(channel);
        var videos = {};
        arr(research && research.videos).forEach(function (v) { videos[String(v.id || v.video_id || '')] = v; });
        var q = String(ui.query || '').trim().toLowerCase();

        var rows = list.map(function (t, i) {
            var id = tid(t);
            var v = videos[videoIdOf(t)] || {};
            return {
                t: t, id: id, rank: i + 1, v: v,
                selected: !!sel[id],
                state: transcriptState(t),
                words: wordCount(t.text),
                views: num(v.views !== undefined ? v.views : v.view_count)
            };
        });
        if (ui.filter === 'ready') rows = rows.filter(function (r) { return r.state === 'ready'; });
        else if (ui.filter === 'derived') rows = rows.filter(function (r) { return r.state === 'derived'; });
        else if (ui.filter === 'rate-limited') rows = rows.filter(function (r) { return r.state === 'rate-limited'; });
        else if (ui.filter === 'unavailable') rows = rows.filter(function (r) { return r.state === 'unavailable'; });
        else if (ui.filter === 'selected') rows = rows.filter(function (r) { return r.selected; });
        if (q) rows = rows.filter(function (r) {
            return String(r.t.title || '').toLowerCase().indexOf(q) >= 0 ||
                String(r.t.text || '').toLowerCase().indexOf(q) >= 0;
        });
        if (ui.sort === 'words') rows.sort(function (a, b) { return b.words - a.words; });
        else if (ui.sort === 'views') rows.sort(function (a, b) { return b.views - a.views; });
        else rows.sort(function (a, b) { return a.rank - b.rank; });
        return rows;
    }

    function highlight(helpers, text, q) {
        var safe = esc(helpers, text || '');
        var term = String(q || '').trim();
        if (term.length < 2) return safe;
        var pattern = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        try { return safe.replace(new RegExp(pattern, 'gi'), function (m) { return '<mark>' + m + '</mark>'; }); }
        catch (e) { return safe; }
    }

    function stateChip(helpers, state) {
        var labels = {
            ready: 'ready', derived: 'derived from metadata',
            'rate-limited': 'rate limited', unavailable: 'unavailable'
        };
        return '<span class="ux-chip" data-state="' + esc(null, state) + '">' +
            esc(helpers, labels[state] || state) + '</span>';
    }

    function cardsInner(helpers, channel, research, ui) {
        var rows = transcriptRows(channel, research, ui, helpers);
        if (!rows.length) return empty(helpers, 'No transcripts match this filter or search.',
            'Clear the search field or switch the filter above to All.');
        var id = channel ? String(channel.id) : '';
        return rows.map(function (r) {
            var t = r.t;
            var state = r.state;
            var metrics = state === 'ready'
                ? '<div class="ap2-badges">' +
                    '<span class="ap2-badge">' + esc(helpers, r.words + ' words') + '</span>' +
                    '<span class="ap2-badge">' + esc(helpers, fmt(r.views) + ' views') + '</span>' +
                    '<span class="ap2-badge">' + esc(helpers, String(t.source || 'transcript')) + '</span>' +
                    (r.selected ? '<span class="ap2-badge ap2-badge-on">in use</span>' : '') + '</div>'
                : '<div class="ap2-badges"><span class="ap2-badge">' +
                    esc(helpers, String(t.error || (state === 'derived'
                        ? 'Built from channel metadata, not captions.'
                        : 'No saved caption text.'))) + '</span></div>';

            var raw = String(state === 'ready' ? (t.text || '') : (t.error || ''));
            var preview = raw.slice(0, 240) + (raw.length > 240 ? '...' : '');
            var full = state === 'ready'
                ? '<details class="ap2-details ux-details"' + (ui.open[r.id] ? ' open' : '') +
                  '><summary class="ux-chip">Full text and search</summary>' +
                  '<div class="ap2-fulltext">' + highlight(helpers, t.text || '', ui.query) + '</div></details>'
                : '';

            var primary;
            if (state === 'ready') {
                primary = '<button type="button" class="ux-btn ux-btn-secondary"' +
                    actionAttrs(helpers, 'transcripts-select', { id: id, transcriptIds: [r.id], use: !r.selected }) + '>' +
                    esc(helpers, r.selected ? 'Exclude from analysis' : 'Use as reference') + '</button>';
            } else {
                primary = '<button type="button" class="ux-btn ux-btn-secondary"' +
                    actionAttrs(helpers, 'channels-research', { id: id, force: true }) +
                    ' data-ap2-retry="' + esc(helpers, r.id) + '">Retry research</button>';
            }

            var actions = '<div class="ap2-toolbar ux-transcript-actions">' +
                '<button type="button" class="ux-btn ux-btn-ghost"' +
                uiAttrs('copy-transcript', r.id) + ' data-ar-copy-transcript>Copy</button>' +
                '<button type="button" class="ux-btn ux-btn-ghost"' +
                uiAttrs('download-transcript', r.id) + '>Download .txt</button>' + primary + '</div>';

            return '<article class="ap2-tcard ux-card ux-transcript-card" data-state="' + esc(null, state) +
                '" data-ap2-vid="' + esc(helpers, r.id) + '">' +
                '<div class="ux-card-head"><div class="ux-card-title">#' + r.rank +
                ' - ' + esc(helpers, t.title || 'Untitled') + '</div>' + stateChip(helpers, state) + '</div>' +
                '<div class="ux-card-body"><div class="ux-card-note">' + metrics + '</div>' +
                '<p class="ux-transcript-preview">' + highlight(helpers, preview, ui.query) + '</p>' +
                full + actions + '</div></article>';
        }).join('');
    }

    function transcriptsBody(helpers, channel, research, ui) {
        var e = function (v) { return esc(helpers, v); };
        var channels = allChannels(null, helpers);
        var list = transcriptList(channel, research);
        var counts = { ready: 0, derived: 0, 'rate-limited': 0, unavailable: 0 };
        list.forEach(function (t) { counts[transcriptState(t)]++; });
        var id = channel ? String(channel.id) : '';

        var top = channel ? transcriptRows(channel, research,
            { filter: 'ready', query: '', sort: 'rank', open: {} }, helpers).slice(0, 3).map(function (r) { return r.id; }) : [];
        var canSelect = !!channel && top.length > 0 && !channel.error &&
            String(channel.status || '') !== 'researching';
        var primary = canSelect
            ? '<button type="button" class="ux-btn ux-btn-primary"' +
              actionAttrs(helpers, 'transcripts-select', { id: id, transcriptIds: top, use: true }) +
              '>Select top 3 ready</button>'
            : '';

        var head = panelHead(helpers, 'Transcripts',
            'Caption evidence saved with this channel research. Derived rows and rate limits are labelled, never presented as real captions.',
            primary + (channel
                ? '<button type="button" class="ux-btn ux-btn-secondary"' +
                  actionAttrs(helpers, 'channels-research', { id: id, force: true }) + '>Refresh research</button>' +
                  '<button type="button" class="ux-btn ux-btn-ghost"' +
                  uiAttrs('export-transcript-csv') + '>Report CSV</button>' +
                  '<button type="button" class="ux-btn ux-btn-ghost"' +
                  uiAttrs('export-transcript-bundle') + '>All .txt</button>'
                : '')) + channelSelect(helpers, channels, channel);

        var shell = function (body) {
            return '<div class="ap2-panel-body ap2-transcripts ux-page" data-ar-panel="transcripts">' +
                head + recoveryMarkup(helpers, channel, research) + body + '</div>';
        };

        if (!channel) return shell(empty(helpers, 'No channel selected yet.',
            'Pick a channel in the selector above to inspect its saved transcripts.'));
        if (String(channel.status || '') === 'researching') {
            return shell(empty(helpers, 'Transcripts arrive with research.',
                'The Analyze tracker shows the live stage. This list refreshes when the saved snapshot changes.'));
        }
        if (channel.error && !rateLimitedText(channel.error)) {
            return shell('<div class="ux-state ux-state-error" role="alert">' +
                '<strong>' + e('Transcripts unavailable') + '</strong><span>' + e(channel.error) + '</span></div>');
        }
        if (!list.length) return shell(empty(helpers, 'No transcripts saved for this channel.',
            'Open the Research tab and run Analyze channel to collect transcript evidence.'));

        var avgWords = Math.round(list.reduce(function (s, t) { return s + wordCount(t.text); }, 0) / list.length);
        var rail = metricRail([
            { label: 'Ready', value: e(counts.ready + ' / ' + list.length), tone: counts.ready ? 'ok' : 'warn' },
            { label: 'Derived', value: e(String(counts.derived)), tone: counts.derived ? 'warn' : '' },
            { label: 'Rate limited', value: e(String(counts['rate-limited'])),
                tone: counts['rate-limited'] ? 'error' : '' },
            { label: 'Coverage of videos', value: (counts.ready && research && arr(research.videos).length)
                ? e(Math.round(counts.ready / arr(research.videos).length * 100) + '%') : e('not enough data') },
            { label: 'Avg words', value: e(String(avgWords)) },
            { label: 'Selected', value: e(String(Object.keys(selectedSet(channel)).length)) }
        ]);

        var filters = [['all', 'All'], ['ready', 'Ready'], ['derived', 'Derived'],
            ['rate-limited', 'Rate limited'], ['unavailable', 'Unavailable'],
            ['selected', 'Selected']].map(function (f) {
            var on = ui.filter === f[0];
            return '<button type="button" class="ux-chip' + (on ? ' ux-chip-active' : '') +
                '" aria-pressed="' + (on ? 'true' : 'false') + '"' + uiAttrs('tr-filter', f[0]) + '>' +
                e(f[1]) + '</button>';
        }).join('');

        var toolbar = '<div class="ap2-toolbar ux-toolbar">' +
            '<div class="ap2-chips">' + filters + '</div>' +
            '<select class="ap2-select ux-select" data-ap2-tr-sort aria-label="Sort transcripts">' +
            [['rank', 'Rank'], ['words', 'Words'], ['views', 'Views']].map(function (o) {
                return '<option value="' + o[0] + '"' + (ui.sort === o[0] ? ' selected' : '') + '>' + e(o[1]) + '</option>';
            }).join('') + '</select>' +
            '<input class="ap2-input ux-input" type="search" placeholder="Search transcript text" ' +
            'aria-label="Search transcript text" value="' + e(ui.query) + '" data-ap2-tr-search>' +
            '</div>';

        return shell(rail + toolbar +
            '<div class="ux-card-head"><h4 class="ux-card-title">Transcript evidence</h4>' +
            '<span class="ux-chip">' + e(counts.ready + ' ready') + '</span></div>' +
            '<div class="ux-grid ux-grid-cards" data-ap2-tr-list>' +
            cardsInner(helpers, channel, research, ui) + '</div>' +
            '<p class="ux-note">Use, Exclude and Retry write documented engine actions. ' +
            'Copy and downloads use only the text saved in this snapshot.</p>');
    }

    window.AP2.transcripts = {
        render: function (state, helpers) {
            var h = helpers || {};
            var ch = currentChannel(state || {}, h);
            var ui = getUi(trUiByKey, uiKey(h, ch), function () {
                return { filter: 'all', sort: 'rank', query: '', open: {} };
            });
            return transcriptsBody(h, ch, researchOf(ch), ui);
        },
        bind: function (root, helpers) {
            if (!root) return function () {};
            helpers = helpers || {};
            return bindOnce(trBoundByRoot, root, function () {
                var ch = currentChannel({}, helpers);
                var ui = getUi(trUiByKey, uiKey(helpers, ch), function () {
                    return { filter: 'all', sort: 'rank', query: '', open: {} };
                });

                function paintCards() {
                    var box = root.querySelector('[data-ap2-tr-list]');
                    if (!box) return;
                    var current = currentChannel({}, helpers);
                    box.innerHTML = cardsInner(helpers, current, researchOf(current), ui);
                }

                function syncChips() {
                    Array.prototype.forEach.call(root.querySelectorAll('[data-ap2-ui="tr-filter"]'), function (b) {
                        var on = b.getAttribute('data-ap2-value') === ui.filter;
                        b.classList.toggle('ux-chip-active', on);
                        b.setAttribute('aria-pressed', on ? 'true' : 'false');
                    });
                }

                function onClick(ev) {
                    var t = ev.target;
                    if (!t || !t.closest) return;
                    var toggle = t.closest('details.ap2-details');
                    if (toggle && root.contains(toggle)) {
                        var vidEl = toggle.closest('[data-ap2-vid]');
                        if (vidEl) {
                            var key = vidEl.getAttribute('data-ap2-vid');
                            if (toggle.open) ui.open[key] = true; else delete ui.open[key];
                        }
                    }
                    var actionBtn = t.closest('[data-ap2-action]');
                    if (actionBtn && root.contains(actionBtn)) {
                        var name = actionBtn.getAttribute('data-ap2-action');
                        var payload = readPayload(actionBtn);
                        if (actionBtn.hasAttribute('data-ap2-retry') && payload.id !== undefined) {
                            payload.transcriptId = actionBtn.getAttribute('data-ap2-retry');
                        }
                        var current = currentChannel({}, helpers);
                        var settled = function () {
                            if (current) delete pendingResearch[channelKey(current)];
                            paintRecovery(root, helpers);
                        };
                        if (name === 'channels-research' && current) {
                            pendingResearch[channelKey(current)] = true;
                            paintRecovery(root, helpers);
                        }
                        dispatchAction(helpers, name, payload, settled);
                        return;
                    }
                    var uiBtn = t.closest('[data-ap2-ui]');
                    if (!uiBtn || !root.contains(uiBtn)) return;
                    var kind = uiBtn.getAttribute('data-ap2-ui');
                    var value = uiBtn.getAttribute('data-ap2-value');
                    if (kind === 'tr-filter') {
                        ui.filter = value || 'all';
                        syncChips();
                        paintCards();
                        return;
                    }
                    var currentCh = currentChannel({}, helpers);
                    var research = researchOf(currentCh);
                    var rows = transcriptRows(currentCh, research, ui, helpers);
                    if (kind === 'export-transcript-csv') {
                        downloadLocal(helpers, safeFilePart(currentCh && currentCh.name) + '_transcripts.csv',
                            transcriptCsv(currentCh, research, rows), 'text/csv;charset=utf-8');
                        return;
                    }
                    if (kind === 'export-transcript-bundle') {
                        downloadLocal(helpers, safeFilePart(currentCh && currentCh.name) + '_transcripts.txt',
                            transcriptBundle(currentCh, research, rows), 'text/plain;charset=utf-8');
                        return;
                    }
                    if (kind === 'copy-transcript' || kind === 'download-transcript') {
                        var found = transcriptList(currentCh, research).filter(function (x) { return tid(x) === value; })[0];
                        var text = found ? (found.text || found.error || '') : '';
                        if (kind === 'download-transcript') {
                            downloadLocal(helpers, safeFilePart(value) + '.txt', text, 'text/plain;charset=utf-8');
                            return;
                        }
                        var copied = function () { notify(helpers, 'Transcript copied', 'success'); };
                        if (navigator.clipboard && navigator.clipboard.writeText) {
                            navigator.clipboard.writeText(text).then(copied, function () {
                                if (copyTextLocal(text)) copied();
                            });
                        } else if (copyTextLocal(text)) copied();
                    }
                }

                function onInput(ev) {
                    var el = ev.target;
                    if (!el || !el.matches || !el.matches('[data-ap2-tr-search]')) return;
                    ui.query = el.value || '';
                    paintCards();
                }

                function onChange(ev) {
                    var el = ev.target;
                    if (!el || !el.matches) return;
                    if (el.matches('[data-ap2-tr-sort]')) { ui.sort = el.value || 'rank'; paintCards(); return; }
                    if (el.matches('[data-ap2-channel-select]')) setChannel(helpers, el.value);
                }

                root.addEventListener('click', onClick);
                root.addEventListener('input', onInput);
                root.addEventListener('change', onChange);
                return function () {
                    root.removeEventListener('click', onClick);
                    root.removeEventListener('input', onInput);
                    root.removeEventListener('change', onChange);
                };
            });
        }
    };
})();
