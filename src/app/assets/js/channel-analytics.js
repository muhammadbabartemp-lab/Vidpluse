/* VidPulse — Analytics view. Renderer-only dashboard over existing IPC.
 * Reads autopilot state, real jobs and the YouTube upload queue. No polling.
 */
(function () {
    'use strict';

    var rootId = 'analytics-root';
    var loadSeq = 0;

    function str(v) { return v === null || v === undefined ? '' : String(v); }
    function arr(v) { return Array.isArray(v) ? v : []; }
    function obj(v) { return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; }
    function esc(v) {
        return str(v).replace(/[&<>"']/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' }[c];
        });
    }
    function ico(name) { return '<i data-lucide="' + esc(name) + '" aria-hidden="true"></i>'; }
    function dayKey(v) {
        var d = new Date(v);
        return isNaN(d.getTime()) ? '' : d.toDateString();
    }
    function dateText(v) {
        var d = new Date(v);
        if (isNaN(d.getTime())) return '—';
        return d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    }
    function num(v) {
        var n = Number(v);
        return Number.isFinite(n) ? n : 0;
    }
    function friendlyError(v) {
        return str(v).replace(/^Error invoking remote method '[^']+':\s*(Error:\s*)?/i, '');
    }
    function allChannels(state) {
        var out = [];
        arr(obj(state).channels).forEach(function (c) {
            if (!c || c.deletedAt) return;
            out.push(c);
            arr(c.children).forEach(function (k) { if (k && !k.deletedAt) out.push(k); });
        });
        return out;
    }
    // Mirror youtubePublishEngine.normalizeVisibility: only exact whitelist
    // values are accepted; missing/invalid means private.
    function visibility(row) {
        var v = str(obj(obj(row).metadata).visibility);
        return v === 'public' || v === 'unlisted' ? v : 'private';
    }
    // youtubePublishEngine forces private only while publishAt is still in the
    // future (uploadVideo, lines 789-796). A past scheduledAt stays on the row
    // after the upload and must not change the saved metadata visibility.
    function effectiveVisibility(row) {
        var t = Date.parse(obj(row).scheduledAt);
        return Number.isFinite(t) && t > Date.now() ? 'private' : visibility(row);
    }
    function isDone(row) { return /done|complete|success|published/i.test(str(obj(row).state)); }
    function newestFirst(rows, timeOf) {
        function time(row) {
            var t = Date.parse(timeOf(row));
            return Number.isFinite(t) ? t : 0;
        }
        return arr(rows).slice().sort(function (a, b) { return time(b) - time(a); });
    }

    function stat(label, value, note, glyph, tone) {
        return '<article class="an-stat ' + str(tone || '') + '"><div class="an-stat-top">' + ico(glyph) +
            '<span>' + esc(label) + '</span></div><strong>' + esc(value) + '</strong><small>' + esc(note) + '</small></article>';
    }
    function table(headers, rows, emptyText, label) {
        return '<div class="an-table-wrap" tabindex="0" role="region" aria-label="' + esc(label || 'Scrollable table') + '">' +
            '<table class="an-table"><thead><tr>' +
            headers.map(function (h) { return '<th scope="col">' + esc(h) + '</th>'; }).join('') + '</tr></thead><tbody>' +
            (rows.length ? rows.map(function (row) {
                return '<tr>' + row.map(function (cell) { return '<td>' + esc(cell) + '</td>'; }).join('') + '</tr>';
            }).join('') : '<tr><td class="an-empty-cell" colspan="' + headers.length + '">' + esc(emptyText) + '</td></tr>') +
            '</tbody></table></div>';
    }

    function render(data) {
        var host = document.getElementById(rootId);
        if (!host) return;
        var state = obj(data.state);
        var jobs = arr(data.jobs);
        var queue = arr(data.queue);
        var status = obj(data.status);
        var channels = allChannels(state);
        var today = dayKey(new Date());
        var todayJobs = jobs.filter(function (j) { return dayKey(obj(j).createdAt) === today; });
        // Completion/failure belongs to the day the terminal state was written,
        // not the day the job was created. jobQueue summaries expose updatedAt.
        function terminalDay(j) {
            var job = obj(j);
            return dayKey(job.updatedAt || job.finishedAt || job.completedAt || job.createdAt);
        }
        var completedToday = jobs.filter(function (j) {
            return /completed|done/i.test(str(obj(j).status)) && terminalDay(j) === today;
        });
        var failedToday = jobs.filter(function (j) {
            return /failed/i.test(str(obj(j).status)) && terminalDay(j) === today;
        });
        var published = queue.filter(function (r) {
            return isDone(r) && effectiveVisibility(r) === 'public';
        });
        var unlisted = queue.filter(function (r) { return isDone(r) && effectiveVisibility(r) === 'unlisted'; });
        var privateUploads = queue.filter(function (r) { return isDone(r) && effectiveVisibility(r) === 'private'; });
        var waiting = queue.filter(function (r) { return /queued|scheduled/i.test(str(obj(r).state)); });
        var uploading = queue.filter(function (r) { return /uploading/i.test(str(obj(r).state)); });
        var failed = queue.filter(function (r) { return /failed|cancelled/i.test(str(obj(r).state)); });

        function rowChannelId(r) {
            var direct = str(obj(r).channelId);
            if (direct) return direct;
            var fromMeta = str(obj(obj(r).metadata).channelId);
            if (fromMeta) return fromMeta;
            var dest = arr(obj(status).destinations).find(function (d) {
                return str(obj(d).id) === str(obj(r).destinationId);
            });
            return dest ? str(obj(obj(dest).settings).channelId) : '';
        }
        // Autopilot's own job records carry channelId; jobQueue summaries do
        // not. Count both sources but dedupe by id so a job is never counted twice.
        function channelJobCount(id) {
            var seen = Object.create(null);
            return arr(state.jobs).concat(jobs).filter(function (j) {
                if (str(obj(j).channelId) !== id) return false;
                var key = str(obj(j).id) || 'title:' + str(obj(j).title) + ':' + str(obj(j).createdAt);
                if (seen[key]) return false;
                seen[key] = true;
                return true;
            }).length;
        }
        // A done upload whose channel id is empty, deleted or unknown cannot be
        // credited to a visible row. Count it explicitly instead of losing it.
        var visibleChannelIds = Object.create(null);
        channels.forEach(function (c) { visibleChannelIds[str(c.id)] = true; });
        var unattributedUploads = queue.filter(function (r) {
            if (!isDone(r)) return false;
            var id = rowChannelId(r);
            return !id || !visibleChannelIds[id];
        }).length;
        var channelRows = channels.map(function (c) {
            var id = str(c.id);
            return [
                str(c.name || c.handle || c.url),
                str(c.status || 'ready'),
                String(arr(obj(c).research && arr(obj(c).research)[0] && obj(arr(obj(c).research)[0]).videos).length),
                String(arr(c.ideas).length),
                String(channelJobCount(id)),
                String(queue.filter(function (r) { return isDone(r) && rowChannelId(r) === id; }).length)
            ];
        });

        // Engine history/daily counts are numbers, not arrays (autopilotEngine.js:854-861).
        var historyRows = newestFirst(state.history, function (h) {
            return obj(h).finishedAt || obj(h).startedAt;
        }).slice(0, 20).map(function (h) {
            return [dateText(obj(h).finishedAt || obj(h).startedAt), str(obj(h).status),
                String(num(obj(h).jobs)), String(arr(obj(h).channelIds).length)];
        });
        var dailyRows = newestFirst(state.daily, function (d) {
            return obj(d).at || obj(d).date;
        }).slice(0, 20).map(function (d) {
            return [dateText(obj(d).at || obj(d).date), str(obj(d).date), str(obj(d).status),
                String(num(obj(d).jobs)), String(num(obj(d).queued))];
        });
        var queueRows = newestFirst(queue, function (r) {
            return obj(r).createdAt;
        }).slice(0, 25).map(function (r) {
            return [str(obj(r).title), str(obj(r).state), effectiveVisibility(r), dateText(obj(r).createdAt), str(obj(r).error || '')];
        });

        host.innerHTML = '<div class="an-root">' +
            '<header class="an-head"><div><h2 class="an-title">Channel performance</h2>' +
            '<p class="an-lede">One view of every channel, today’s work and YouTube upload states.</p></div>' +
            '<div class="an-actions">' +
            '<button type="button" class="an-btn" data-analytics-action="open-autopilot">' + ico('bot') + '<span>Autopilot</span></button>' +
            '<button type="button" class="an-btn an-btn-primary" data-analytics-action="refresh">' + ico('refresh-cw') + '<span>Refresh</span></button>' +
            '</div></header>' +
            '<section class="an-stats">' +
            stat('Channels added', channels.length, 'across all saved channels', 'users') +
            stat('Videos today', todayJobs.length, 'jobs created today', 'video') +
            stat('Completed today', completedToday.length, 'ready MP4s', 'circle-check', 'an-good') +
            stat('Published', published.length, 'public YouTube uploads', 'send', 'an-good') +
            stat('Unlisted', unlisted.length, 'link-only uploads', 'link') +
            stat('Private', privateUploads.length, 'private uploads', 'lock') +
            stat('Waiting', waiting.length + uploading.length, 'queued, scheduled or uploading', 'clock', 'an-wait') +
            stat('Failed', failed.length + failedToday.length, 'failed or cancelled', 'circle-alert', 'an-bad') +
            '</section>' +
            '<section class="an-card"><div class="an-subhead"><h3>Channels</h3>' +
            '<span>' + esc(channels.length) + ' total' +
                (unattributedUploads ? ' · ' + unattributedUploads + ' unattributed uploads' : '') + '</span></div>' +
            table(['Channel', 'Status', 'Videos studied', 'Ideas', 'Jobs', 'Uploads'], channelRows, 'No channels added yet.', 'Channels table') +
            '</section>' +
            '<section class="an-grid">' +
            '<article class="an-card"><div class="an-subhead"><h3>Run history</h3><span>latest 20</span></div>' +
            table(['When', 'Status', 'Jobs', 'Channels'], historyRows, 'No runs recorded yet.', 'Run history table') + '</article>' +
            '<article class="an-card"><div class="an-subhead"><h3>Daily history</h3><span>latest 20 runs</span></div>' +
            table(['When', 'Date', 'Status', 'Jobs', 'Queued'], dailyRows, 'No daily runs recorded yet.', 'Daily history table') + '</article>' +
            '</section>' +
            '<section class="an-card"><div class="an-subhead"><h3>YouTube queue</h3>' +
            '<span>' + esc(str(status.queueCounts && status.queueCounts.total !== undefined
                ? status.queueCounts.total : queue.length)) + ' rows</span></div>' +
            table(['Video', 'State', 'Visibility', 'Created', 'Error'], queueRows, 'Nothing is queued for upload.', 'YouTube queue table') +
            '</section></div>';

        bindActions(host);
        createIcons();
    }

    function createIcons() {
        if (window.lucide && typeof window.lucide.createIcons === 'function') window.lucide.createIcons();
    }

    function bindActions(host) {
        host.onclick = function (e) {
            var b = e.target && e.target.closest ? e.target.closest('[data-analytics-action]') : null;
            if (!b) return;
            var action = b.getAttribute('data-analytics-action');
            if (action === 'refresh') load();
            if (action === 'open-autopilot' && typeof window.showView === 'function') window.showView('autopilot');
        };
    }

    function renderError(message, host) {
        host.innerHTML = '<div class="an-error" role="alert">' +
            '<h3>Analytics could not load</h3><p>' + esc(message) + '</p>' +
            '<button type="button" class="an-btn an-btn-primary" data-analytics-action="refresh">' +
            ico('refresh-cw') + '<span>Retry</span></button></div>';
        bindActions(host);
        createIcons();
    }

    async function load() {
        var host = document.getElementById(rootId);
        if (!host) return;
        var seq = ++loadSeq;
        host.innerHTML = '<div class="an-loading" role="status" aria-live="polite">' +
            ico('loader-circle') + '<span>Loading analytics…</span></div>';
        createIcons();
        var api = window.electronAPI || {};
        var calls = [
            ['Autopilot state', api.autopilotState],
            ['Jobs', api.listJobs],
            ['YouTube status', api.youtubeStatus],
            ['YouTube queue', api.youtubeQueue]
        ];
        // Catch per call: a rejected invoke must not leave the spinner up or
        // escape as an unhandled rejection from the click handler.
        var results = await Promise.all(calls.map(function (call) {
            if (typeof call[1] !== 'function') {
                return Promise.resolve({ __error: call[0] + ' is unavailable' });
            }
            return Promise.resolve().then(call[1]).catch(function (e) {
                return { __error: call[0] + ': ' + friendlyError(e && e.message || e) };
            });
        }));
        if (seq !== loadSeq) return; // a newer load already owns this view
        for (var i = 0; i < results.length; i++) {
            var r = results[i];
            if (r && r.__error) { renderError(r.__error, host); return; }
            if (r && r.ok === false) {
                renderError(friendlyError(r.error || r.message || r.code || calls[i][0] + ' read failed'), host);
                return;
            }
        }
        var ap = obj(results[0]);
        render({
            state: obj(ap.state),
            jobs: Array.isArray(results[1]) ? results[1] : obj(results[1]).jobs,
            status: obj(results[2]),
            queue: arr(obj(results[3]).items)
        });
    }

    window.ChannelAnalytics = { load: load, render: render };
}());
