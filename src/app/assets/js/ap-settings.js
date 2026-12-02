/* VidPulse - ROUND 55 Autopilot Control Room: per-channel Settings and the
 * Test-all-13-steps card. Owns window.AP2.settings after ap-ops.js so the
 * generic router sees exactly one handler. All mutations use helpers.action();
 * every control carries data-ap2-local. Presentation classes are ar-* only.
 */
(function () {
    'use strict';

    var AP2 = window.AP2 || (window.AP2 = {});

    var ui = {
        state: null,
        notice: '',
        noticeKind: 'error',
        tests: null,
        testElapsed: null,
        bound: false
    };

    var DAYS = [['mon', 'Mon'], ['tue', 'Tue'], ['wed', 'Wed'], ['thu', 'Thu'],
        ['fri', 'Fri'], ['sat', 'Sat'], ['sun', 'Sun']];
    var PROVIDERS = [['bing', 'Bing images'], ['google_images', 'Google Images']];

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
    function errorText(res, fallback) {
        if (!res) return fallback || 'The action could not be completed.';
        if (typeof res === 'string') return res;
        var msg = str(res.message || res.error || '');
        var code = str(res.code || '');
        if (code && msg) return code + ': ' + msg;
        return msg || fallback || 'The action could not be completed.';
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
    function val(id) { var e = document.getElementById(id); return e ? e.value : ''; }
    function isChecked(id) { var e = document.getElementById(id); return !!(e && e.checked); }
    function refresh(helpers) { if (helpers && typeof helpers.refresh === 'function') helpers.refresh(); }
    function setNotice(msg, kind) { ui.notice = str(msg); ui.noticeKind = kind || 'error'; }
    function noticeHtml(esc) {
        if (!ui.notice) return '';
        return '<div class="ar-notice ar-notice-' + esc(ui.noticeKind) + '"' +
            (ui.noticeKind === 'error' ? ' role="alert"' : ' role="status"') + '>' + esc(ui.notice) + '</div>';
    }
    function runAct(helpers, name, payload, onOk, onFail) {
        setNotice('');
        var res;
        try { res = helpers && typeof helpers.action === 'function' ? helpers.action(name, payload) : null; }
        catch (e) {
            setNotice('Action failed: ' + (e && e.message ? e.message : 'unknown error'));
            refresh(helpers);
            return null;
        }
        function settle(r) {
            if (!r || r.ok === false) {
                setNotice(errorText(r, name + ' failed.'));
                if (onFail) onFail(r);
                refresh(helpers);
                return;
            }
            if (onOk) onOk(r);
        }
        if (res && typeof res.then === 'function') {
            return res.then(settle).catch(function (e) {
                setNotice('Action failed: ' + (e && e.message ? e.message : 'unknown error'));
                if (onFail) onFail(null);
                refresh(helpers);
            });
        }
        settle(res);
        return res;
    }

    /* --------------------------------------------------------------- html kit */
    function icon(name) { return '<i data-lucide="' + escOf(null)(name) + '" aria-hidden="true"></i>'; }
    function fld(esc, text, control) {
        var labelText = esc(text);
        var labelled = control.replace(/^<(input|select|textarea)\b/i, function (tag) {
            return tag + ' aria-label="' + labelText + '"';
        });
        return '<label class="ar-field"><span class="ar-label">' + labelText + '</span>' + labelled + '</label>';
    }
    function inp(esc, id, type, value, extra) {
        return '<input id="' + esc(id) + '" class="ar-input" type="' + esc(type) + '" value="' +
            esc(value === null || value === undefined ? '' : value) + '" ' + (extra || '') + ' />';
    }
    function ta(esc, id, value, rows) {
        return '<textarea id="' + esc(id) + '" class="ar-textarea" rows="' + rows + '">' +
            esc(value === null || value === undefined ? '' : value) + '</textarea>';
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
    function card(title, hint, body) {
        var esc = escOf(null);
        return '<section class="ar-card"><div class="ar-card-head"><h3 class="ar-card-title">' + esc(title) + '</h3>' +
            '<p class="ar-card-hint">' + esc(hint) + '</p></div><div class="ar-card-body">' + body + '</div></section>';
    }
    function pageHead(title, lede, actions) {
        var esc = escOf(null);
        return '<header class="ar-head"><div><h2 class="ar-title">' + esc(title) + '</h2>' +
            '<p class="ar-lede">' + esc(lede) + '</p></div>' +
            (actions ? '<div class="ar-actions">' + actions + '</div>' : '') + '</header>';
    }
    function label(item, i) {
        if (item === null || item === undefined) return 'Channel ' + (i + 1);
        if (typeof item !== 'object') return str(item);
        var keys = ['name', 'title', 'handle', 'url', 'id'];
        for (var k = 0; k < keys.length; k++) if (item[keys[k]]) return str(item[keys[k]]);
        return 'Channel ' + (i + 1);
    }

    /* ------------------------------------------------------------ settings data */
    function scheduleOf(c) {
        var s = c && c.schedule && typeof c.schedule === 'object' ? c.schedule : {};
        return { timezone: str(s.timezone || 'UTC'), days: arr(s.days).map(str),
            times: arr(s.times).map(str), videosPerDay: num(s.videosPerDay, 1) };
    }
    function globalSettings(state) {
        return (state && state.settings && typeof state.settings === 'object') ? state.settings : {};
    }
    function perChannelPatch(c) {
        var s = scheduleOf(c);
        var days = DAYS.filter(function (d) { return isChecked('ap2-s-day-' + d[0]); }).map(function (d) { return d[0]; });
        var times = str(val('ap2-s-times')).split(',').map(function (x) { return x.trim(); })
            .filter(function (x) { return /^([01]\d|2[0-3]):[0-5]\d$/.test(x); });
        var providers = PROVIDERS.filter(function (p) { return isChecked('ap2-s-prov-' + p[0]); }).map(function (p) { return p[0]; });
        return {
            avatarOn: isChecked('ap2-s-avatar-on'),
            avatarName: str(val('ap2-s-avatar-name')).trim(),
            avatarPath: str(val('ap2-s-avatar-path')).trim(),
            avatarPrompt: str(val('ap2-s-avatar-prompt')).trim(),
            voice: str(val('ap2-s-voice')).trim(),
            testMode: isChecked('ap2-s-test-mode'),
            visualMode: str(val('ap2-s-visual')) || 'inherit',
            aspectRatio: ['16:9', '9:16', '1:1'].indexOf(str(val('ap2-s-aspect'))) >= 0 ? str(val('ap2-s-aspect')) : '16:9',
            webProviders: providers,
            schedule: { timezone: val('ap2-s-timezone') || s.timezone, days: days, times: times,
                videosPerDay: Math.max(1, Math.min(50, num(val('ap2-s-per-day'), 1))) }
        };
    }
    function globalPatch() {
        return {
            enabled: isChecked('ap2-g-enabled'),
            parallelism: Math.max(1, Math.min(20, num(val('ap2-g-parallelism'), 3))),
            testModeLength: Math.max(1, Math.min(60, num(val('ap2-g-test-length'), 10))),
            settings: {
                defaultVoice: str(val('ap2-g-voice')).trim(),
                visualMode: str(val('ap2-g-visual')) || 'inherit',
                aspectRatio: ['16:9', '9:16', '1:1'].indexOf(str(val('ap2-g-aspect'))) >= 0 ? str(val('ap2-g-aspect')) : '16:9',
                videosPerDay: Math.max(1, Math.min(50, num(val('ap2-g-per-day'), 1)))
            }
        };
    }

    /* ---------------------------------------------------------- test-all rows */
    function statusOf(row) {
        var raw = str(row && row.status || '').toLowerCase();
        if (raw === 'pass' || raw === 'passed' || raw === 'ok' || raw === 'success') return 'pass';
        if (raw === 'fail' || raw === 'failed' || raw === 'error') return 'fail';
        if (raw === 'skip' || raw === 'skipped') return 'skip';
        if (row && row.ok === true) return 'pass';
        if (row && row.ok === false) return 'fail';
        return 'unknown';
    }
    function testRowsHtml(esc, rows) {
        if (!rows || !rows.length) {
            return emptyCompact(esc, 'No checks reported yet. Run the diagnostic to see real results.');
        }
        return '<div class="ar-test-list">' + rows.map(function (row, i) {
            var st = statusOf(row);
            var elapsed = row && row.elapsed_ms;
            var timing = (typeof elapsed === 'number' && isFinite(elapsed)) ? (Math.round(elapsed) + ' ms') : '—';
            var name = str(row && (row.name || row.step || row.label || row.title) || ('Check ' + (i + 1)));
            var detail = str(row && (row.detail || row.message || row.error || ''));
            return '<div class="ar-test-row" data-status="' + esc(st) + '">' +
                '<span class="ar-test-status">' + icon(st === 'pass' ? 'check-circle' : st === 'fail' ? 'x-circle' :
                    st === 'skip' ? 'minus-circle' : 'circle') + esc(st) + '</span>' +
                '<span class="ar-test-name">' + esc(name) + '</span>' +
                '<span class="ar-test-detail">' + esc(detail || 'No detail reported.') + '</span>' +
                '<span class="ar-test-time">' + esc(timing) + '</span></div>';
        }).join('') + '</div>';
    }
    function testSummaryHtml(esc, rows, elapsed) {
        if (!rows || !rows.length) return '';
        var pass = rows.filter(function (r) { return statusOf(r) === 'pass'; }).length;
        var fail = rows.filter(function (r) { return statusOf(r) === 'fail'; }).length;
        var unknown = rows.length - pass - fail;
        return '<div class="ar-row">' +
            '<span class="ar-chip ar-chip-active">' + esc(pass) + ' pass</span>' +
            '<span class="ar-chip' + (fail ? ' ar-chip-error' : '') + '">' + esc(fail) + ' fail</span>' +
            (unknown ? '<span class="ar-chip ar-chip-warn">' + esc(unknown) + ' not reported</span>' : '') +
            '<span class="ar-chip">' + esc(rows.length) + ' / 13 checks returned</span>' +
            (typeof elapsed === 'number' ? '<span class="ar-chip">' + esc(Math.round(elapsed)) + ' ms total</span>' : '') +
            '</div>' + (rows.some(function (r) { return typeof r.elapsed_ms !== 'number'; })
                ? '<p class="ar-meta">This build does not report per-check timing; dash means no elapsed_ms was returned.</p>' : '');
    }

    function render(state, helpers) {
        var esc = escOf(helpers);
        ui.state = state || {};
        var c = currentOf(ui.state, helpers);
        var cid = c ? str(c.id) : '';
        var all = channelsOf(ui.state, helpers);
        var s = scheduleOf(c);
        var g = globalSettings(ui.state);
        var global = ui.state && typeof ui.state.enabled === 'boolean' ? ui.state.enabled : g.enabled !== false;
        var parallelism = num(ui.state && ui.state.parallelism, num(g.parallelism, 3));
        var selectedVoice = str(c && (c.voice || c.voiceId) || g.defaultVoice || '');

        var pickerOpts = all.map(function (x, i) { return [str(x && x.id), label(x, i)]; });
        var picker = pickerOpts.length
            ? fld(esc, 'Working channel', sel(esc, 'ap2-set-current', pickerOpts, cid,
                'data-ap2-action="set-current" data-ap2-local'))
            : emptyCompact(esc, 'No channels yet. Add one in Channel creation.');

        var html = '<div class="ar-page">' + pageHead('Settings',
            'Settings for this channel are saved with one update. They apply on the next run, not to jobs already queued.') +
            noticeHtml(esc) + card('Working channel', 'Per-channel cards below apply to this channel.', picker);

        var avatarCard = '<div class="ar-card ar-card-inset"><div class="ar-row"><strong>' + icon('user') + ' Avatar for this channel</strong></div>' +
            '<p class="ar-meta">Overlay only when enabled. The image path stays on this PC.</p>' +
            '<label class="ar-field"><input id="ap2-s-avatar-on" type="checkbox"' + (c && c.avatarOn ? ' checked' : '') +
            ' /> Use an avatar overlay</label>' +
            fld(esc, 'Presenter name', inp(esc, 'ap2-s-avatar-name', 'text', c && c.avatarName || '')) +
            fld(esc, 'Local image path', inp(esc, 'ap2-s-avatar-path', 'text', c && c.avatarPath || '')) +
            fld(esc, 'Avatar thumbnail prompt', ta(esc, 'ap2-s-avatar-prompt', c && c.avatarPrompt || '', 3)) + '</div>';

        var testCard = '<div class="ar-card ar-card-inset"><div class="ar-row"><strong>' + icon('timer') + ' Test mode length</strong></div>' +
            '<p class="ar-meta">Stored as a preference. Test renders in this build queue one 30-second video per channel.</p>' +
            fld(esc, 'Minutes', inp(esc, 'ap2-g-test-length', 'number', num(g.testModeLength, 10), 'min="1" max="60"')) +
            '<label class="ar-field"><input id="ap2-s-test-mode" type="checkbox"' + (c && c.testMode ? ' checked' : '') +
            ' /> Enable test mode for this channel</label>' +
            '<div class="ar-row"><span class="ar-chip">7 min</span><span class="ar-chip">10 min</span><span class="ar-chip ar-chip-active">30 min</span></div></div>';

        var voiceCard = '<div class="ar-card ar-card-inset"><div class="ar-row"><strong>' + icon('mic') + ' Voice for this channel</strong></div>' +
            fld(esc, 'Voice id', inp(esc, 'ap2-s-voice', 'text', selectedVoice, 'placeholder="Preferred voice id"')) +
            fld(esc, 'Default voice', inp(esc, 'ap2-g-voice', 'text', g.defaultVoice || '', 'placeholder="Global fallback"')) + '</div>';

        var perDayCard = '<div class="ar-card ar-card-inset"><div class="ar-row"><strong>' + icon('video') + ' Videos per day</strong></div>' +
            fld(esc, 'Per day', inp(esc, 'ap2-s-per-day', 'number', s.videosPerDay, 'min="1" max="50"')) +
            fld(esc, 'Global default', inp(esc, 'ap2-g-per-day', 'number', num(g.videosPerDay, 1), 'min="1" max="50"')) +
            '<p class="ar-meta">The run queues up to this many approved ideas per channel.</p></div>';

        var weeklyCard = '<div class="ar-card ar-card-inset"><div class="ar-row"><strong>' + icon('calendar-days') + ' Weekly plan</strong></div>' +
            '<div class="ar-row">' + DAYS.map(function (d) {
                return '<label class="ar-field ar-day"><input id="ap2-s-day-' + esc(d[0]) + '" type="checkbox"' +
                    (s.days.indexOf(d[0]) >= 0 ? ' checked' : '') + ' /> ' + esc(d[1]) + '</label>';
            }).join('') + '</div>' +
            fld(esc, 'Publish times (HH:MM, comma separated)', inp(esc, 'ap2-s-times', 'text', s.times.join(', '),
                'placeholder="09:00, 18:00"')) +
            fld(esc, 'Timezone', inp(esc, 'ap2-s-timezone', 'text', s.timezone)) + '</div>';

        var outputCard = '<div class="ar-card ar-card-inset"><div class="ar-row"><strong>' + icon('image') + ' Visual mode and aspect ratio</strong></div>' +
            fld(esc, 'Visual mode', sel(esc, 'ap2-s-visual', [['inherit', 'Inherit'], ['web', 'Web images'],
                ['ai', 'AI images']], c && c.visualMode || 'inherit')) +
            fld(esc, 'Aspect ratio', sel(esc, 'ap2-s-aspect', [['16:9', '16:9'], ['9:16', '9:16'], ['1:1', '1:1']],
                c && c.aspectRatio || '16:9')) +
            '<div class="ar-row">' + PROVIDERS.map(function (p) {
                var chosen = arr(c && c.webProviders).indexOf(p[0]) >= 0;
                return '<label class="ar-field"><input id="ap2-s-prov-' + esc(p[0]) + '" type="checkbox"' +
                    (chosen ? ' checked' : '') + ' /> ' + esc(p[1]) + '</label>';
            }).join('') + '</div></div>';

        html += card('Channel settings', 'Saved with channels-update. Only channel options change; identity and drafts are untouched.',
            '<div class="ar-card-grid">' + avatarCard + testCard + voiceCard + perDayCard + weeklyCard + outputCard + '</div>' +
            '<div class="ar-toolbar">' + button(esc, 'channels-update', 'Save channel settings',
                'ar-btn ar-btn-primary', c ? '' : 'disabled aria-disabled="true"', 'save') + '</div>');

        var globalCard = '<div class="ar-card ar-card-inset"><div class="ar-row"><strong>' + icon('sliders-horizontal') + ' Global defaults</strong></div>' +
            '<label class="ar-field"><input id="ap2-g-enabled" type="checkbox"' + (global ? ' checked' : '') + ' /> Autopilot enabled</label>' +
            fld(esc, 'Parallelism', inp(esc, 'ap2-g-parallelism', 'number', parallelism, 'min="1" max="20"')) +
            fld(esc, 'Global visual mode', sel(esc, 'ap2-g-visual', [['inherit', 'Inherit'], ['web', 'Web images'],
                ['ai', 'AI images']], g.visualMode || 'inherit')) +
            fld(esc, 'Global aspect ratio', sel(esc, 'ap2-g-aspect', [['16:9', '16:9'], ['9:16', '9:16'], ['1:1', '1:1']],
                g.aspectRatio || '16:9')) + '</div>';
        html += card('Global Autopilot defaults', 'Saved with settings-update; untouched keys keep their current values.',
            globalCard + '<div class="ar-toolbar">' + button(esc, 'settings-update', 'Save defaults',
                'ar-btn ar-btn-secondary', '', 'save') + '</div>');

        var exportOpts = pickerOpts.length ? pickerOpts : [['', 'No channel to export']];
        html += card('Export a channel', 'Writes the channel package to the local exports folder.',
            '<div class="ar-toolbar">' + sel(esc, 'ap2-set-export-channel', exportOpts, cid,
                'aria-label="Channel to export"') +
            button(esc, 'export-channel', 'Export channel', 'ar-btn ar-btn-secondary', '', 'download') + '</div>');

        var tests = ui.tests;
        html += card('Test all 13 steps',
            'Runs the real self-test on an in-memory view. It changes no saved data.',
            '<div class="ar-toolbar">' + button(esc, 'test-all', 'Run all checks',
                'ar-btn ar-btn-primary', '', 'plug') + '</div>' +
            testSummaryHtml(esc, tests, ui.testElapsed) + testRowsHtml(esc, tests));

        return html + '</div>';
    }

    function bind(root, helpers) {
        // A fresh inner wrapper is created on every render; bind it once each.
        if (!root || root.__ap2SettingsBound) return;
        root.__ap2SettingsBound = true;
        ui.bound = true;
        root.addEventListener('click', function (e) {
            var t = e.target;
            if (!t || !t.closest) return;
            var el = t.closest('[data-ap2-action]');
            if (!el || el.tagName !== 'BUTTON') return;
            e.preventDefault();
            var name = str(el.getAttribute('data-ap2-action'));
            var c = currentOf(ui.state, helpers);
            var cid = c ? str(c.id) : '';
            if (name === 'set-current') return;
            if (name === 'channels-update') {
                if (!cid) { setNotice('Select a channel before saving settings.'); refresh(helpers); return; }
                var patch = perChannelPatch(c);
                runAct(helpers, name, { id: cid, patch: patch }, function (res) {
                    var stored = res && res.channel || {};
                    if (str(val('ap2-s-avatar-prompt')) && stored.avatarPrompt === undefined) {
                        setNotice('Settings saved, but the avatar prompt was not stored. Refresh and try again.', 'warn');
                    } else {
                        setNotice('Channel settings saved.', 'success');
                    }
                    refresh(helpers);
                });
                return;
            }
            if (name === 'settings-update') {
                runAct(helpers, name, { patch: globalPatch() }, function () {
                    setNotice('Global defaults saved.', 'success');
                    refresh(helpers);
                });
                return;
            }
            if (name === 'test-all') {
                var started = Date.now();
                ui.testElapsed = null;
                runAct(helpers, name, { id: cid }, function (res) {
                    ui.tests = arr(res && res.results);
                    ui.testElapsed = Date.now() - started;
                    setNotice('Self-test finished. See the reported rows below.', 'success');
                    refresh(helpers);
                }, function (res) {
                    ui.tests = null;
                    ui.testElapsed = Date.now() - started;
                });
                return;
            }
            if (name === 'export-channel') {
                var pick = document.getElementById('ap2-set-export-channel');
                var id = pick ? str(pick.value) : cid;
                if (!id) { setNotice('Select a channel to export.'); refresh(helpers); return; }
                runAct(helpers, name, { id: id }, function (res) {
                    setNotice('Exported to ' + str(res && res.path || 'local exports folder'), 'success');
                    refresh(helpers);
                });
            }
        });
        root.addEventListener('change', function (e) {
            var t = e.target;
            if (!t || !t.closest) return;
            var picker = t.closest('[data-ap2-action="set-current"]');
            if (picker) {
                if (helpers && typeof helpers.setCurrent === 'function') helpers.setCurrent(picker.value);
            }
        });
    }

    var settings = { render: render, bind: bind };
    AP2.settings = settings;
    // ap-ops.js also defines AP2.settings; re-assert ours once all scripts are in.
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', function () { AP2.settings = settings; });
    } else {
        AP2.settings = settings;
    }
})();
