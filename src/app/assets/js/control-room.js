/* VidPulse ROUND 55 - Autopilot Control Room scoped helpers.
 * Small, dependency-free helpers only: canonical stage list, tab reveal,
 * tracker DOM markup/update, status text and reduced-motion detection.
 * All selectors are scoped to #ap2-root.ar-control-room / ar-* classes.
 */
(function () {
    'use strict';

    // Canonical order and labels from CONTRACT.md ROUND 55.
    var ANALYSIS_STAGES = [
        { key: 'research', label: 'Researching channel' },
        { key: 'transcripts', label: 'Preparing transcripts' },
        { key: 'script_template', label: 'Generating script template' },
        { key: 'video_ideas', label: 'Generating video ideas' },
        { key: 'metadata', label: 'Generating metadata' },
        { key: 'thumbnail_template', label: 'Building thumbnail template' },
        { key: 'channel_creation', label: 'Preparing channel draft' },
        { key: 'saved', label: 'Saving workspace' }
    ];

    function str(v) { return (v === null || v === undefined) ? '' : String(v); }
    function esc(v) {
        return str(v).replace(/[&<>"']/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' }[c];
        });
    }
    function pct(v) {
        var n = Number(v);
        if (!isFinite(n) || n < 0) return 0;
        return n > 100 ? 100 : n;
    }
    function stepState(s) {
        var v = str(s && s.status).toLowerCase();
        if (v === 'complete' || v === 'done' || v === 'ok' || v === 'success') return 'is-done';
        if (v === 'running' || v === 'active' || v === 'in_progress') return 'is-active';
        if (v === 'failed' || v === 'error') return 'is-done is-failed';
        return 'is-pending';
    }
    function isDoneStatus(v) {
        var status = str(v && v.status).toLowerCase();
        return status === 'complete' || status === 'done' || status === 'ok' || status === 'success';
    }
    function doneCount(state) {
        var steps = (state && state.steps) || {};
        // Only a contiguous prefix is trustworthy. A completion below an
        // unfinished step is out-of-order evidence and must not be counted.
        var done = 0;
        for (var i = 0; i < ANALYSIS_STAGES.length; i++) {
            if (!isDoneStatus(steps[ANALYSIS_STAGES[i].key])) break;
            done++;
        }
        return done;
    }
    function activeIndex(state) {
        var steps = (state && state.steps) || {};
        var start = doneCount(state);
        for (var i = start; i < ANALYSIS_STAGES.length; i++) {
            var status = str(steps[ANALYSIS_STAGES[i].key] && steps[ANALYSIS_STAGES[i].key].status).toLowerCase();
            if (status === 'running' || status === 'active' || status === 'in_progress') return i;
        }
        // Some stages emit only a terminal event. While the run is active,
        // highlight the next unfinished step so progress is always visible.
        if (state && state.active && !state.finished && !state.failed && start < ANALYSIS_STAGES.length) {
            return start;
        }
        return -1;
    }

    var ControlRoom = {
        ANALYSIS_STAGES: ANALYSIS_STAGES,

        /* ---------- tabs ---------- */
        tabs: {
            keys: ['research', 'transcripts', 'niche', 'template', 'ideas', 'metadata',
                'thumbnails', 'channels', 'jobs', 'publishing', 'history', 'daily', 'settings'],
            reveal: function (key) {
                var root = document.getElementById('ap2-root');
                if (!root || !root.classList.contains('ar-control-room')) return false;
                var tab = root.querySelector('[data-ap2-tab="' + str(key) + '"]');
                var strip = document.getElementById('ap2-tabs');
                if (!tab || !strip || typeof strip.scrollTo !== 'function') return false;
                var left = tab.offsetLeft - (strip.clientWidth - tab.offsetWidth) / 2;
                try { strip.scrollTo({ left: Math.max(0, left), behavior: 'auto' }); } catch (_) {
                    strip.scrollLeft = Math.max(0, left);
                }
                return true;
            }
        },

        /* ---------- tracker DOM ---------- */
        tracker: {
            markup: function (state) {
                var s = state || {};
                var steps = s.steps || {};
                var active = activeIndex(s);
                var visibleDone = doneCount(s);
                var items = ANALYSIS_STAGES.map(function (stage, i) {
                    var v = steps[stage.key] || {};
                    var label = str(v.label || stage.label);
                    var detail = str(v.detail || '');
                    var cls = stepState(v);
                    if (s.active && cls === 'is-done' && i >= visibleDone) cls = 'is-pending';
                    // Only one row may be active. Stale/parallel `running`
                    // events are rendered as pending so the tracker never
                    // shows two spinners for one action.
                    if (cls === 'is-active' && i !== active) cls = 'is-pending';
                    if (i === active && cls === 'is-pending') cls = 'is-active';
                    return '<li class="' + cls + '" data-stage="' + esc(stage.key) + '">' +
                        '<span class="ar-step-dot" aria-hidden="true">' +
                        '<b class="ar-step-num">' + (i + 1) + '</b>' +
                        '<span class="ar-step-spin"></span>' +
                        '<i data-lucide="check" class="ar-step-check"></i>' +
                        '<i data-lucide="alert-circle" class="ar-step-fail"></i>' +
                        '</span>' +
                        '<span class="ar-step-label">' + esc(label) + '</span>' +
                        (detail ? '<span class="ar-step-detail">' + esc(detail) + '</span>' : '') +
                        '</li>';
                }).join('');
                var mode = s.failed ? 'failed' : (s.finished ? 'done' : (s.active ? 'running' : 'waiting'));
                return '<div class="ar-tracker" data-ar-tracker="1" data-state="' + mode + '" role="status" aria-live="polite">' +
                    '<div class="ar-tracker-head"><span class="ar-tracker-title">Autopilot progress</span>' +
                    '<span class="ar-tracker-count">' + doneCount(s) + '/' + ANALYSIS_STAGES.length + '</span></div>' +
                    '<div class="ar-bar" role="presentation"><i style="width:' + pct(s.progress) + '%"></i></div>' +
                    '<ol class="ar-track">' + items + '</ol>' +
                    '<div class="ar-progress-msg">' + esc(ControlRoom.status.text(s)) + '</div>' +
                    '</div>';
            },

            // In-place update: never rebuild the tracker DOM during a run.
            update: function (el, state) {
                if (!el || !el.getAttribute || el.getAttribute('data-ar-tracker') !== '1') return false;
                var s = state || {};
                var bar = el.querySelector('.ar-bar > i');
                if (bar) bar.style.width = pct(s.progress) + '%';
                var count = el.querySelector('.ar-tracker-count');
                if (count) count.textContent = doneCount(s) + '/' + ANALYSIS_STAGES.length;
                var steps = s.steps || {};
                var active = activeIndex(s);
                var visibleDone = doneCount(s);
                var rows = el.querySelectorAll('.ar-track > li[data-stage]');
                for (var i = 0; i < rows.length; i++) {
                    var row = rows[i];
                    var v = steps[row.getAttribute('data-stage')] || {};
                    var cls = stepState(v);
                    if (s.active && cls === 'is-done' && i >= visibleDone) cls = 'is-pending';
                    if (cls === 'is-active' && i !== active) cls = 'is-pending';
                    row.className = (i === active && cls === 'is-pending') ? 'is-active' : cls;
                    var label = row.querySelector('.ar-step-label');
                    if (label && v.label) label.textContent = str(v.label);
                    var detail = row.querySelector('.ar-step-detail');
                    if (detail) detail.textContent = str(v.detail || '');
                }
                var msg = el.querySelector('.ar-progress-msg');
                if (msg) msg.textContent = ControlRoom.status.text(s);
                var mode = s.failed ? 'failed' : (s.finished ? 'done' : (s.active ? 'running' : 'waiting'));
                el.setAttribute('data-state', mode);
                return true;
            }
        },

        /* ---------- status text ---------- */
        status: {
            text: function (state) {
                var s = state || {};
                var message = str(s.message);
                if (s.failed) return message ? 'Failed: ' + message : 'Autopilot stopped.';
                if (s.finished) return message || 'Autopilot finished.';
                if (s.active) return message || 'Autopilot running...';
                return message || 'Waiting to start.';
            }
        },

        /* ---------- reduced motion ---------- */
        motion: {
            reduced: function () {
                return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
            },
            onChange: function (fn) {
                if (typeof fn !== 'function' || !window.matchMedia) return function () {};
                var mq = window.matchMedia('(prefers-reduced-motion: reduce)');
                if (typeof mq.addEventListener === 'function') {
                    mq.addEventListener('change', fn);
                    return function () { mq.removeEventListener('change', fn); };
                }
                if (typeof mq.addListener === 'function') {
                    mq.addListener(fn);
                    return function () { mq.removeListener(fn); };
                }
                return function () {};
            }
        }
    };

    window.ControlRoom = ControlRoom;
}());
