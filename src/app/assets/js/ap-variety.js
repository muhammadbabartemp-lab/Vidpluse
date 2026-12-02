/* VidPulse - Autopilot v2: Add Variety tab.
 * Contract: window.AP2.variety = { render(state, helpers), bind(root, helpers) }.
 * All mutations go through helpers.action (contract actions). No direct bridge
 * calls, no polling, no inline handlers. Draft values live in the module-scoped
 * `ui` object so they survive the wholesale re-render performed by v2 core.
 *
 * ROUND 12: markup-only redesign. The composed page uses av-* presentation
 * classes alongside the frozen ap-variety-* selectors so both the new design
 * layer and the existing contract styles continue to apply.
 */
(function () {
    'use strict';

    var AP2 = window.AP2 || (window.AP2 = {});

    // ROUND 24: exactly the five Create Video sources. Old mode values are
    // normalized by autopilotEngine; none of them are offered as options.
    var VISUAL_MODES = [
        ['web', 'Web Images'],
        ['stock_images', 'Stock Images'],
        ['videos', 'HD Stock Videos'],
        ['ai_images', 'AI Images'],
        ['ai_videos', 'AI Videos']
    ];

    // Draft/UI memory only. Autopilot data always comes from render(state).
    var ui = {
        draft: {
            source: '', many: '', importText: '', scope: 'latest30',
            transcriptLimit: 3, videosToStudy: 30, voiceMode: 'automatic',
            voiceGender: 'man', visualMode: 'web', avatar: false,
            uniqueVoice: true
        },
        busy: false,
        lastError: '',
        recycleSlots: [],
        lastState: null
    };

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
    function clamp(n, lo, hi) { return Math.max(lo, Math.min(hi, Math.round(n))); }
    function bool(v, d) { return v === null || v === undefined ? !!d : !!v; }
    function val(root, id) {
        var e = root && root.querySelector ? root.querySelector('#' + id) : null;
        return e ? e.value : '';
    }
    function checked(root, id) {
        var e = root && root.querySelector ? root.querySelector('#' + id) : null;
        return !!(e && e.checked);
    }

    function fld(esc, text, control, cls) {
        return '<label class="ap2-field ap-variety-field av-field' + (cls ? ' ' + cls : '') + '">' +
            '<span class="ap2-label ap-variety-field-label av-field-label">' + esc(text) + '</span>' +
            control + '</label>';
    }
    function inp(esc, id, type, value, extra) {
        return '<input id="' + esc(id) + '" class="ap2-input av-input" type="' + esc(type) +
            '" value="' + esc(value === null || value === undefined ? '' : value) +
            '" data-ap2-action="variety-field" ' + (extra || '') + ' />';
    }
    function ta(esc, id, value, rows, extra) {
        return '<textarea id="' + esc(id) + '" class="ap2-input av-input ap-variety-textarea" rows="' +
            (rows || 3) + '" data-ap2-action="variety-field" ' + (extra || '') + '>' +
            esc(value === null || value === undefined ? '' : value) + '</textarea>';
    }
    function sel(esc, id, options, value, extra) {
        var opts = options.map(function (o) {
            return '<option value="' + esc(o[0]) + '"' + (String(o[0]) === String(value) ? ' selected' : '') +
                '>' + esc(o[1]) + '</option>';
        }).join('');
        return '<select id="' + esc(id) + '" class="ap2-select av-select" data-ap2-action="variety-field" ' +
            (extra || '') + '>' + opts + '</select>';
    }
    function btn(esc, action, text, cls, extra) {
        return '<button type="button" class="' + (cls || 'ap2-btn ap2-btn-sm av-btn') +
            '" data-ap2-action="' + esc(action) + '" ' + (extra || '') + '>' + esc(text) + '</button>';
    }
    function group(esc, label, inner) {
        return '<div class="av-group"><div class="av-section-label">' + esc(label) + '</div>' +
            inner + '</div>';
    }
    function switchField(esc, id, label, on) {
        return '<label class="av-switch">' +
            '<input id="' + esc(id) + '" type="checkbox" class="av-switch-input" data-ap2-action="variety-field"' +
            (on ? ' checked' : '') + ' />' +
            '<span class="av-switch-track" aria-hidden="true"><span class="av-switch-thumb"></span></span>' +
            '<span class="av-switch-label">' + esc(label) + '</span>' +
            '</label>';
    }
    function toggleBtn(esc, action, id, on, label) {
        return '<button type="button" role="switch" aria-checked="' + (on ? 'true' : 'false') +
            '" aria-label="' + esc(label) + '" class="av-switch ap2-btn ap2-btn-sm ap-variety-toggle ap-variety-chip ' +
            (on ? 'ap-variety-toggle-on ap-variety-chip-active' : 'ap-variety-toggle-off') +
            '" data-ap2-action="' + esc(action) + '" data-id="' + esc(id) +
            '"><span class="av-switch-label">' + (on ? 'On' : 'Off') + '</span></button>';
    }
    function deleteBtn(esc, id) {
        return '<button type="button" class="av-btn-icon ap2-btn ap2-btn-sm av-btn av-btn-danger ap-variety-delete"' +
            ' data-ap2-action="variety-delete" data-id="' + esc(id) + '" aria-label="Delete">' +
            '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true" focusable="false" ' +
            'fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" ' +
            'stroke-linejoin="round"><path d="M6 7h12M10 7V5h4v2m-8 0 1 13h10l1-13" /></svg></button>';
    }
    function emptyCard(esc, text) {
        return '<div class="ap2-empty ap-variety-empty av-empty">' +
            '<div class="ap2-empty-title ap-variety-empty-title">' + esc(text) + '</div>' +
            '<div class="ap-variety-field-hint ap-variety-empty-hint">' +
            esc('Add your first channel to see its lineup here.') + '</div>' +
            btn(esc, 'variety-focus-source', 'Add channel',
                'ap2-btn ap2-btn-sm ap2-btn-primary av-btn av-btn-primary av-empty-cta') +
            '</div>';
    }

    function recycleSlotsOf(state) {
        var out = [];
        // The engine moves deleted channels into state.deletedChannels; that is
        // the authoritative recycle bin. The older state.recycle / deletedAt
        // shapes are still accepted for compatibility with saved states.
        [['recycle', state && state.recycle], ['deletedChannels', state && state.deletedChannels]].forEach(function (entry) {
            arr(entry[1]).forEach(function (x) {
                if (typeof x === 'string') out.push(x);
                else if (x && typeof x === 'object') out.push(str(x.recycleSlot || x.id));
            });
        });
        arr(state && state.channels).forEach(function (c) {
            if (c && c.deletedAt) out.push(str(c.recycleSlot || c.id));
        });
        return out.filter(function (x, i, all) { return x && all.indexOf(x) === i; });
    }

    /* ---------------------------------------------------------------- render */
    function header(esc, count) {
        return '<header class="av-header">' +
            '<div class="av-heading">' +
            '<span class="av-header-icon" aria-hidden="true">' +
            '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" ' +
            'stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">' +
            '<path d="M4 6h9M4 12h15M4 18h6" /><circle cx="18" cy="6" r="2" />' +
            '<circle cx="15" cy="18" r="2" /></svg></span>' +
            '<div><h2 class="av-title">Add Variety</h2>' +
            '<p class="av-subtitle">Build a varied lineup and tune each channel once.</p></div>' +
            '</div>' +
            '<span class="ap2-chip ap-variety-chip ap-variety-chip-active ap-variety-count-badge av-count-chip">' +
            esc(count) + (count === 1 ? ' channel' : ' channels') + '</span>' +
            '</header>';
    }

    function formCard(esc) {
        var d = ui.draft;
        var source = group(esc, 'Channel source',
            fld(esc, 'Channel URL, @handle, or channel ID',
                inp(esc, 'ap2-var-source', 'text', d.source,
                    'placeholder="Channel URL, @handle, or channel ID"'),
                'av-field-wide ap-variety-field-wide') +
            '<p class="av-hint ap-variety-field-hint">Paste a link, an @handle, or a channel ID to get started.</p>');

        var defaults = group(esc, 'New channel defaults',
            '<div class="ap2-grid ap2-grid-2 ap-variety-form-grid av-field-grid">' +
            fld(esc, 'Videos to study', sel(esc, 'ap2-var-scope',
                [['latest30', 'Latest 30'], ['all', 'All public videos']], d.scope)) +
            fld(esc, 'Transcripts to download', inp(esc, 'ap2-var-limit', 'number', d.transcriptLimit,
                'min="1" max="20"')) +
            fld(esc, 'Videos to study count', inp(esc, 'ap2-var-count', 'number', d.videosToStudy,
                'min="1" max="500"')) +
            fld(esc, 'Voice', sel(esc, 'ap2-var-voicemode',
                [['automatic', 'Automatic'], ['manual', 'Manual']], d.voiceMode)) +
            fld(esc, 'Voice gender', sel(esc, 'ap2-var-gender',
                [['man', 'Man'], ['woman', 'Woman']], d.voiceGender)) +
            fld(esc, 'Visual sources', sel(esc, 'ap2-var-visual', VISUAL_MODES, d.visualMode)) +
            '</div>');

        var options = group(esc, 'Options',
            '<div class="av-option-list">' +
            switchField(esc, 'ap2-var-avatar', 'Avatar', d.avatar) +
            switchField(esc, 'ap2-var-unique', 'Unique voice for new channels', d.uniqueVoice) +
            '</div>');

        // One filled primary per section; the alternate add paths stay ghost.
        var actions = '<div class="av-actions ap-variety-form-actions">' +
            btn(esc, 'variety-add', 'Add channel',
                'ap2-btn ap2-btn-sm ap2-btn-primary av-btn av-btn-primary') +
            btn(esc, 'variety-add-many', 'Add many',
                'ap2-btn ap2-btn-sm av-btn av-btn-text') +
            btn(esc, 'variety-import', 'Import channel',
                'ap2-btn ap2-btn-sm av-btn av-btn-text') +
            '<input id="ap2-var-file" class="ap2-hidden ap-variety-file-input av-file-input" ' +
            'type="file" accept=".json,.txt,.zip" data-ap2-action="variety-file" />' +
            '</div>';

        var advanced = '<details class="av-advanced">' +
            '<summary class="av-advanced-summary">Add many / Import JSON</summary>' +
            '<div class="av-advanced-body">' +
            fld(esc, 'Add many (one URL per line)', ta(esc, 'ap2-var-many', d.many, 3),
                'av-field-wide ap-variety-field-wide') +
            fld(esc, 'Import JSON text', ta(esc, 'ap2-var-import', d.importText, 3),
                'av-field-wide ap-variety-field-wide') +
            '</div></details>';

        var foot = '<div class="av-form-foot ap-variety-form-actions">' +
            '<span class="av-hint ap-variety-field-hint">' +
            esc('New channels inherit these defaults; change them per channel later.') + '</span>' +
            '<span class="av-foot-actions">' +
            btn(esc, 'variety-assign-voices', 'Assign unique voices',
                'ap2-btn ap2-btn-sm av-btn av-btn-text') +
            btn(esc, 'variety-test-all', 'Test mode all channels',
                'ap2-btn ap2-btn-sm av-btn av-btn-text') +
            '</span></div>';

        return '<section class="ap2-card ap-variety-form-card av-card av-card-compose">' +
            '<div class="ap2-card-head av-card-head">' +
            '<div class="ap2-card-title av-card-title">Add a YouTube channel</div>' +
            '<div class="ap2-card-hint ap-variety-field-hint av-card-subtitle">' +
            esc('Add one channel, paste many, or import JSON. Each channel keeps its own settings.') +
            '</div></div>' +
            '<div class="ap2-card-body av-card-body">' +
            source + defaults + options + actions + advanced + foot +
            '</div></section>';
    }

    function pickBar(esc) {
        var restore = ui.recycleSlots.length ? '' : ' disabled';
        return '<div class="av-toolbar ap2-variety-pickbar ap-variety-bulkbar ap-variety-bulk-toolbar ' +
            'ap-variety-bulk-actions">' +
            btn(esc, 'variety-select-all', 'Select all', 'ap2-btn ap2-btn-sm av-btn') +
            btn(esc, 'variety-clear-all', 'Clear all', 'ap2-btn ap2-btn-sm av-btn') +
            btn(esc, 'variety-clear-work-with', 'Clear work with', 'ap2-btn ap2-btn-sm av-btn') +
            btn(esc, 'variety-delete-selected', 'Delete selected',
                'ap2-btn ap2-btn-sm av-btn av-btn-danger') +
            btn(esc, 'variety-restore', 'Restore', 'ap2-btn ap2-btn-sm av-btn av-btn-text', restore) +
            '</div>';
    }

    function tableCard(esc, state) {
        var list = arr(state && state.channels).filter(function (c) { return c && !c.deletedAt; });
        var headers = ['Channel name', 'Voice', 'Voice gender', 'Videos', 'Visual sources', 'Test mode', 'Avatar'];
        var head = headers.map(function (h) { return '<th>' + esc(h) + '</th>'; }).join('');
        var rows = list.map(function (c, i) {
            var id = str(c.id || i);
            var eid = esc(id);
            var name = str(c.name || c.handle || c.url || c.id);
            var sub = str(c.handle || c.url || '');
            var voiceMode = str(c.voiceMode || 'automatic');
            var gender = str(c.voiceGender || 'man');
            var videos = clamp(num(c.videosToStudy, 30), 1, 500);
            var visual = str(c.visualMode || 'web');
            if (VISUAL_MODES.map(function (m) { return m[0]; }).indexOf(visual) < 0) visual = 'web';
            var testOn = !!c.testMode;
            var avatarOn = !!c.avatar;
            var selected = c.selected !== false;
            var voiceSel = '<select class="ap2-select av-select" data-ap2-action="variety-row-field" ' +
                'data-field="voiceMode" data-id="' + eid + '"><option value="automatic"' +
                (voiceMode === 'automatic' ? ' selected' : '') + '>Automatic</option>' +
                '<option value="manual"' + (voiceMode === 'manual' ? ' selected' : '') +
                '>Manual</option></select>';
            var genderSel = '<select class="ap2-select av-select" data-ap2-action="variety-row-field" ' +
                'data-field="voiceGender" data-id="' + eid + '"><option value="man"' +
                (gender === 'man' ? ' selected' : '') + '>Man</option><option value="woman"' +
                (gender === 'woman' ? ' selected' : '') + '>Woman</option></select>';
            var visualSel = '<select class="ap2-select av-select" data-ap2-action="variety-row-field" ' +
                'data-field="visualMode" data-id="' + eid + '">' + VISUAL_MODES.map(function (m) {
                    return '<option value="' + esc(m[0]) + '"' + (visual === m[0] ? ' selected' : '') +
                        '>' + esc(m[1]) + '</option>';
                }).join('') + '</select>';
            var videosInp = '<input class="ap2-input av-input" type="number" min="1" max="500" value="' +
                esc(videos) + '" data-ap2-action="variety-row-field" data-field="videosToStudy" data-id="' +
                eid + '" />';
            var nameCell = '<td class="ap-variety-check-col"><span class="av-row-main">' +
                '<input type="checkbox" data-ap2-action="variety-row-select" data-id="' + eid + '"' +
                (selected ? ' checked' : '') + ' />' +
                '<span class="ap-variety-name">' + esc(name) + '</span></span>' +
                (sub && sub !== name ? '<span class="av-row-sub">' + esc(sub) + '</span>' : '') +
                '</td>';
            return '<tr' + (selected ? ' class="ap-variety-row-selected av-row"' : ' class="av-row"') + '>' +
                nameCell +
                '<td>' + voiceSel + '</td>' +
                '<td>' + genderSel + '</td>' +
                '<td class="ap-variety-num">' + videosInp + '</td>' +
                '<td>' + visualSel + '</td>' +
                '<td>' + toggleBtn(esc, 'variety-row-testmode', id, testOn, 'Test mode') + '</td>' +
                '<td><span class="av-row-actions">' +
                toggleBtn(esc, 'variety-row-avatar', id, avatarOn, 'Avatar') +
                deleteBtn(esc, id) + '</span></td>' +
                '</tr>';
        }).join('');
        var table = '<div class="av-table-wrap ap2-table-wrap ap-variety-table-wrap">' +
            '<table class="data-table ap-variety-table"><thead><tr>' + head +
            '</tr></thead><tbody>' + rows + '</tbody></table></div>';
        var body = pickBar(esc) + (rows ? table : emptyCard(esc, 'No channels yet. Add one above to get started.'));
        return '<section class="ap2-card av-card av-card-channels">' +
            '<div class="ap2-card-head av-card-head">' +
            '<div class="ap2-card-title av-card-title">Channels</div>' +
            '<div class="ap2-card-hint ap-variety-field-hint av-card-subtitle">' +
            esc('Pick channels with the checkboxes, then use the actions above.') + '</div></div>' +
            '<div class="ap2-card-body av-card-body">' + body + '</div></section>';
    }

    function render(state, helpers) {
        var esc = escOf(helpers);
        ui.lastState = state;
        ui.recycleSlots = recycleSlotsOf(state);
        var count = arr(state && state.channels).filter(function (c) { return c && !c.deletedAt; }).length;
        var html = '<div class="ap-variety-panel av-page">' +
            header(esc, count) +
            '<div class="av-grid">' + formCard(esc) + tableCard(esc, state) + '</div>' +
            (ui.lastError
                ? '<div class="ap2-note ap2-variety-error ap-variety-error av-snackbar">' +
                  esc(ui.lastError) + '</div>'
                : '') +
            '</div>';
        return html;
    }

    /* --------------------------------------------------------------- actions */
    function capture(root) {
        var d = ui.draft;
        d.source = val(root, 'ap2-var-source');
        d.many = val(root, 'ap2-var-many');
        d.importText = val(root, 'ap2-var-import');
        d.scope = val(root, 'ap2-var-scope') || 'latest30';
        d.transcriptLimit = clamp(num(val(root, 'ap2-var-limit'), 3), 1, 20);
        d.videosToStudy = clamp(num(val(root, 'ap2-var-count'), 30), 1, 500);
        d.voiceMode = val(root, 'ap2-var-voicemode') || 'automatic';
        d.voiceGender = val(root, 'ap2-var-gender') || 'man';
        d.visualMode = val(root, 'ap2-var-visual') || 'web';
        d.avatar = checked(root, 'ap2-var-avatar');
        d.uniqueVoice = checked(root, 'ap2-var-unique');
    }

    function setDisabled(root, on) {
        if (!root || !root.querySelectorAll) return;
        Array.prototype.forEach.call(root.querySelectorAll('button, input, select, textarea'), function (el) {
            el.disabled = !!on;
            if (el.classList) el.classList.toggle('ap-variety-disabled', !!on);
        });
        var box = root.querySelector('.ap2-variety-loading');
        if (on) {
            if (!box) {
                box = document.createElement('div');
                box.className = 'ap2-variety-loading ap2-loading ap-variety-inflight';
                box.textContent = 'Working…';
                root.appendChild(box);
            }
        } else if (box && box.parentNode) {
            box.parentNode.removeChild(box);
        }
    }

    // Local-only state that core re-render cannot convey through disabled form
    // controls. Restore is only available when something is in the recycle bin.
    function syncLocalStates(root) {
        if (!root || !root.querySelector) return;
        var restore = root.querySelector('[data-ap2-action="variety-restore"]');
        if (restore) restore.disabled = ui.recycleSlots.length === 0;
    }

    function runAction(root, helpers, res) {
        ui.busy = true;
        ui.lastError = '';
        setDisabled(root, true);
        var finish = function (r) {
            ui.busy = false;
            if (r && r.ok === false) {
                var msg = str(r.error || 'Action failed.');
                ui.lastError = msg;
                helpers.toast.error(msg);
                setDisabled(root, false);
                syncLocalStates(root);
            }
            return r;
        };
        if (res && typeof res.then === 'function') {
            return res.then(finish, function (err) {
                return finish({ ok: false, error: str((err && err.message) || 'Action failed.') });
            });
        }
        return finish(res);
    }

    function addPayload(extra) {
        var d = ui.draft;
        var p = {
            source: str(d.source).trim(),
            scope: d.scope,
            transcriptLimit: clamp(num(d.transcriptLimit, 3), 1, 20),
            videosToStudy: clamp(num(d.videosToStudy, 30), 1, 500),
            voiceMode: d.voiceMode,
            voiceGender: d.voiceGender,
            voiceId: '',
            visualMode: d.visualMode,
            testMode: false,
            avatar: !!d.avatar,
            uniqueVoice: !!d.uniqueVoice
        };
        if (extra && extra.source) p.source = str(extra.source).trim();
        if (extra && Array.isArray(extra.sources)) p.sources = extra.sources;
        return p;
    }

    function submitAdd(root, helpers, extra) {
        capture(root);
        var payload = addPayload(extra);
        if (!payload.source && !(payload.sources && payload.sources.length)) {
            helpers.toast.error('Enter a channel URL, @handle, or channel ID.');
            return undefined;
        }
        return runAction(root, helpers, helpers.action('variety-add', payload));
    }

    function parseSources(text) {
        var data;
        try { data = JSON.parse(String(text)); } catch (_) { return []; }
        var raw = [];
        if (Array.isArray(data)) raw = data;
        else if (data && typeof data === 'object') {
            if (Array.isArray(data.sources)) raw = data.sources;
            else if (Array.isArray(data.channels)) raw = data.channels;
            else if (Array.isArray(data.items)) raw = data.items;
            else if (data.source) raw = [data.source];
            else if (data.url) raw = [data.url];
            else if (data.handle) raw = [data.handle];
        } else if (typeof data === 'string') raw = [data];
        var out = [];
        raw.forEach(function (x) {
            var s = '';
            if (typeof x === 'string') s = x;
            else if (x && typeof x === 'object') s = x.url || x.source || x.handle || x.channelUrl || x.link || '';
            s = str(s).trim();
            if (s && out.indexOf(s) < 0) out.push(s);
        });
        return out;
    }

    function importText(root, helpers, text) {
        if (str(text).slice(0, 2) === 'PK') {
            helpers.toast.error('Invalid payload: ZIP import is not supported (invalid-payload). Paste JSON text instead.');
            ui.lastError = 'Invalid payload: ZIP import is not supported (invalid-payload). Paste JSON text instead.';
            return undefined;
        }
        var sources = parseSources(text);
        if (!sources.length) {
            helpers.toast.error('No channels found in the imported JSON.');
            ui.lastError = 'No channels found in the imported JSON.';
            return undefined;
        }
        return submitAdd(root, helpers, { sources: sources });
    }

    function handleFile(root, helpers, file) {
        if (!file) return;
        var name = str(file.name).toLowerCase();
        if (name.slice(-4) === '.zip' || str(file.type).indexOf('zip') >= 0) {
            helpers.toast.error('Invalid payload: ZIP import is not supported (invalid-payload). Paste JSON text instead.');
            ui.lastError = 'Invalid payload: ZIP import is not supported (invalid-payload). Paste JSON text instead.';
            return;
        }
        if (typeof FileReader === 'undefined') {
            helpers.toast.error('File import is unavailable in this browser.');
            return;
        }
        var reader = new FileReader();
        reader.onload = function () { importText(root, helpers, reader.result); };
        reader.onerror = function () { helpers.toast.error('Could not read the imported file.'); };
        reader.readAsText(file);
    }

    function allIds(state) {
        return arr(state && state.channels).filter(function (c) { return c && !c.deletedAt; })
            .map(function (c) { return str(c.id); }).filter(Boolean);
    }

    /* ----------------------------------------------------------------- bind */
    function bind(root, helpers) {
        if (!root || root.__ap2VarietyBound) return;
        root.__ap2VarietyBound = true;

        root.addEventListener('click', function (e) {
            var t = e.target && e.target.closest ? e.target.closest('[data-ap2-action]') : null;
            if (!t || t.tagName !== 'BUTTON') return;
            var name = t.getAttribute('data-ap2-action');
            var id = str(t.getAttribute('data-id') || '');
            e.preventDefault();
            if (name === 'variety-focus-source') {
                // Local-only affordance: never call helpers.action or the bridge.
                var source = root.querySelector('#ap2-var-source');
                if (source) {
                    source.focus();
                    if (typeof source.scrollIntoView === 'function') source.scrollIntoView({ block: 'center' });
                }
            } else if (name === 'variety-add') {
                submitAdd(root, helpers, null);
            } else if (name === 'variety-add-many') {
                capture(root);
                var lines = str(ui.draft.many).split(/\r?\n/).map(function (s) { return s.trim(); }).filter(Boolean);
                if (!lines.length) { helpers.toast.error('Paste at least one URL per line.'); return; }
                submitAdd(root, helpers, { sources: lines });
            } else if (name === 'variety-import') {
                capture(root);
                if (str(ui.draft.importText).trim()) {
                    importText(root, helpers, ui.draft.importText);
                } else {
                    var file = root.querySelector('#ap2-var-file');
                    if (file && typeof file.click === 'function') file.click();
                    else helpers.toast.error('Choose a JSON file or paste JSON text.');
                }
            } else if (name === 'variety-assign-voices') {
                runAction(root, helpers, helpers.action('variety-bulk', { operation: 'assign-unique-voices' }));
            } else if (name === 'variety-test-all') {
                runAction(root, helpers, helpers.action('variety-bulk', {
                    operation: 'test-mode-all', value: true, ids: allIds(ui.lastState)
                }));
            } else if (name === 'variety-select-all') {
                runAction(root, helpers, helpers.action('variety-bulk', { operation: 'select-all' }));
            } else if (name === 'variety-clear-all') {
                runAction(root, helpers, helpers.action('variety-bulk', { operation: 'clear-all' }));
            } else if (name === 'variety-clear-work-with') {
                runAction(root, helpers, helpers.action('variety-bulk', { operation: 'clear-work-with' }));
            } else if (name === 'variety-delete-selected') {
                runAction(root, helpers, helpers.action('variety-bulk', { operation: 'delete-selected' }));
            } else if (name === 'variety-restore') {
                if (!ui.recycleSlots.length) { helpers.toast.info('Nothing to restore.'); return; }
                runAction(root, helpers, helpers.action('variety-restore', { slots: ui.recycleSlots }));
            } else if (name === 'variety-row-testmode') {
                var onOff = str(t.textContent).trim() === 'On';
                runAction(root, helpers, helpers.action('variety-update', { id: id, patch: { testMode: !onOff } }));
            } else if (name === 'variety-row-avatar') {
                var avatarOn = str(t.textContent).trim() === 'On';
                runAction(root, helpers, helpers.action('variety-update', { id: id, patch: { avatar: !avatarOn } }));
            } else if (name === 'variety-delete') {
                if (!id) return;
                runAction(root, helpers, helpers.action('variety-delete', { ids: [id] }));
            }
        });

        root.addEventListener('change', function (e) {
            var t = e.target;
            var el = t && t.closest ? t.closest('[data-ap2-action]') : null;
            if (!el) return;
            var name = el.getAttribute('data-ap2-action');
            if (name === 'variety-field') {
                capture(root);
            } else if (name === 'variety-row-select') {
                var id = str(el.getAttribute('data-id') || '');
                if (id) runAction(root, helpers, helpers.action('variety-update', { id: id, patch: { selected: !!t.checked } }));
            } else if (name === 'variety-row-field') {
                var rid = str(el.getAttribute('data-id') || '');
                var field = str(el.getAttribute('data-field') || '');
                if (!rid || !field) return;
                var value = field === 'videosToStudy'
                    ? clamp(num(t.value, 30), 1, 500) : field === 'visualMode' ? str(t.value)
                        : field === 'voiceMode' ? str(t.value) : field === 'voiceGender' ? str(t.value) : str(t.value);
                var patch = {};
                patch[field] = value;
                runAction(root, helpers, helpers.action('variety-update', { id: rid, patch: patch }));
            } else if (name === 'variety-file') {
                handleFile(root, helpers, t.files && t.files[0]);
            }
        });

        root.addEventListener('input', function (e) {
            var t = e.target;
            var el = t && t.closest ? t.closest('[data-ap2-action="variety-field"]') : null;
            if (el) capture(root);
        });
    }

    window.AP2.variety = AP2.variety = { render: render, bind: bind };
})();
