/* VidPulse — Autopilot home: Analyze channel / Saved channels / Channel detail.
 * Contract: window.AP2.home = { render(state, helpers), bind(root, helpers), onAction(...) }.
 * All mutations go through helpers.action. No polling, no direct bridge access.
 */
(function () {
    'use strict';

    var AP2 = window.AP2 || (window.AP2 = {});
    var ui = {
        tab: 'analyze',            // analyze | saved | detail
        detailSection: 'research', // active stage card in the saved-channel View (see DETAIL_SECTIONS)
        selectedId: '',
        draft: {
            source: '', transcripts: 3, videos: 30, perDay: 1, visualMode: 'web', aspectRatio: '16:9',
            testMode: false, webProviders: ['bing', 'google_images']
        },
        busy: false,
        step: '',
        error: '',
        success: '',
        avatarBusy: '',
        avatarError: '',
        confirmDelete: '',
        showAllIdeas: false,
        templateCategory: 'shot_layouts',
        templateQuery: '',
        templateLimit: 12,
        templateChoices: {},       // channelId -> category -> template
        // ROUND 56: live channel preview under the Analyze input (ytDataChannelLookup),
        // plus local show-full-text state for transcript and script samples.
        preview: { status: 'hidden', source: '', title: '', handle: '', avatar: '', subscribers: '', videoCount: '', message: '' },
        openTranscripts: {},       // transcript id -> true (full caption text shown)
        // Transcript Intelligence workspace state (reference a-b-v4 tab 2).
        // Keyed per channel id so switching stages/channels never leaks filters.
        tr: {
            channelId: '', filter: 'all', sort: 'rank', query: '',
            compare: ['', ''], summary: null
        },
        // ROUND 62: stage-8 Channel draft workspace state, keyed by channel
        // id. Never persisted to disk; durable fields live on channel.brand.
        cd: {},
        openScripts: {},           // 'script' -> true (full sample script shown)
        // ROUND 59: research-only UI state. Never persisted to disk.
        researchHeatMode: 'count',
        researchSlot: '',
        researchFolds: {},
        lastState: null,
        // ROUND 45: one-click Autopilot stage feedback. The engine returns the
        // full stage list in `stages`; we never poll or chain actions here.
        stages: [],                // [{key,label,status,detail}] from last completed action
        stageChannel: '',          // channel id the current stage list belongs to ('': draft/analyze flow)
        startBusyId: '',           // channel whose per-channel Start action is in flight
        // ROUND 55: live stage tracker state. It survives helpers.refresh()
        // and is only replaced when a new Analyze / Start begins.
        live: {
            active: false, finished: false, failed: false, actionId: '', channelId: '',
            progress: 0, steps: {}, seen: {}, message: ''
        },
        lastHelpers: null
    };

    /* ROUND 55 convention: `data-ap2-local` marks a control handled by a
       module's own delegated listener. AP2.home routes all of its controls
       through onAction, so it marks none; the marker is documented here for
       other builders whose modules own a local listener. */
    var FALLBACK_STAGES = [
        { key: 'research', label: 'Researching channel' },
        { key: 'transcripts', label: 'Preparing transcripts' },
        { key: 'script_template', label: 'Generating script template' },
        { key: 'video_ideas', label: 'Generating video ideas' },
        { key: 'metadata', label: 'Generating metadata' },
        { key: 'thumbnail_template', label: 'Building thumbnail template' },
        { key: 'channel_creation', label: 'Preparing channel draft' },
        { key: 'saved', label: 'Saving workspace' }
    ];
    var stageSubscribed = false;
    // ROUND 56: one debounce timer and one sequence guard for the preview card.
    var previewTimer = null;
    var previewSeq = 0;

    // ROUND 24: the same five sources as Create Video, with the same names.
    // No separate legacy visual-mode vocabulary is offered anywhere in Autopilot.
    var VISUAL_SOURCES = [
        ['web', 'Web Images', 'Editorial photos from Bing and Google Images'],
        ['stock_images', 'Stock Images', 'Wikimedia Commons and NASA photos'],
        ['videos', 'HD Stock Videos', 'Wikimedia Commons and Archive.org footage'],
        ['ai_images', 'AI Images', 'Ultra-fast bulk visuals for every scene'],
        ['ai_videos', 'AI Videos', 'A 5-second AI clip for each scene']
    ];
    var VISUAL_VALUES = VISUAL_SOURCES.map(function (s) { return s[0]; });
    // ROUND 31: the output frame is a channel-level production setting. It
    // travels with Autopilot's Create Video handoff and controls media search.
    var ASPECT_RATIOS = [
        ['16:9', '16:9 Landscape', 'YouTube / landscape — media must match this frame'],
        ['9:16', '9:16 Vertical', 'Shorts / Reels / TikTok — media is scaled to fit'],
        ['1:1', '1:1 Square', 'Square feed — media is scaled to fit']
    ];
    var ASPECT_VALUES = ASPECT_RATIOS.map(function (r) { return r[0]; });
    // Legacy Autopilot modes are normalised on read; none of them are offered
    // as options any more. This mirrors autopilotEngine.normalizeVisualMode so
    // stored data and the inspector always agree.
    var LEGACY_VISUAL = {
        web: 'web', web_images: 'web', images: 'web',
        stock_images: 'stock_images', stock: 'stock_images',
        videos: 'videos', stock_videos: 'videos',
        ai_images: 'ai_images', ai_videos: 'ai_videos', ai: 'ai_images',
        youtube_clips: 'web', flow_vids_yt: 'web', flow_yt_vids: 'web',
        perchance_yt_vids: 'web', flow_vids: 'web', flow: 'web',
        perchance: 'web', vids: 'web', youtube: 'web'
    };

    var TEMPLATE_GLYPHS = {
        shot_layouts: 'scan', map_animations: 'map', film_looks: 'palette', camera_motion: 'move',
        titles: 'type', on_screen_text: 'text-cursor', transitions: 'shuffle', animated_graphics: 'sparkles'
    };

    var TEMPLATE_FIELDS = {
        shotLayout: 'Shot layouts', filmLook: 'Film looks', cameraMotion: 'Camera motion',
        titleStyle: 'Titles', textStyle: 'On-screen text', transition: 'Transitions', graphic: 'Animated graphics'
    };

    /* ------------------------------------------------------------- utilities */
    function escOf(helpers) {
        if (helpers && typeof helpers.esc === 'function') return helpers.esc;
        return function (v) {
            return String(v === null || v === undefined ? '' : v)
                .replace(/[&<>"']/g, function (c) {
                    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' }[c];
                });
        };
    }
    function str(v) { return v === null || v === undefined ? '' : String(v); }
    function arr(v) { return Array.isArray(v) ? v : []; }
    function obj(v) { return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; }
    function num(v, d) { var n = Number(v); return isFinite(n) ? n : (d || 0); }
    function ico(name) { return '<i data-lucide="' + str(name) + '" aria-hidden="true"></i>'; }
    /* ROUND 56: 12345 -> "12.3K", 1234567 -> "1.2M"; empty for absent counts. */
    function compactCount(value) {
        var n = Number(value);
        if (!isFinite(n) || n <= 0) return '';
        if (n >= 1000000) return (Math.round(n / 100000) / 10) + 'M';
        if (n >= 1000) return (Math.round(n / 100) / 10) + 'K';
        return String(n);
    }
    function wordsOf(text) {
        return str(text).trim().split(/\s+/).filter(Boolean).length;
    }

    /* ---- visual-source normalisation -------------------------------- */
    function normalizeVisualSources(value) {
        var raw = Array.isArray(value) ? value : str(value).split(',');
        var out = [];
        raw.forEach(function (part) {
            var v = str(part).trim().toLowerCase();
            if (!v || v === 'inherit' || v === 'default') return;
            var mapped = LEGACY_VISUAL[v];
            if (!mapped && /^yt[_-]/.test(v)) mapped = 'web';
            if (!mapped) mapped = 'web'; // unknown legacy value -> web
            if (VISUAL_VALUES.indexOf(mapped) < 0) mapped = 'web';
            if (out.indexOf(mapped) < 0) out.push(mapped);
        });
        return out.length ? out : ['web'];
    }
    function visualModeString(value) { return normalizeVisualSources(value).join(','); }
    function visualSourceLabel(value) {
        for (var i = 0; i < VISUAL_SOURCES.length; i++) if (VISUAL_SOURCES[i][0] === value) return VISUAL_SOURCES[i][1];
        return str(value);
    }
    function visualLabels(value) {
        return normalizeVisualSources(value).map(visualSourceLabel).join(', ');
    }
    function normalizeAspectRatio(value) {
        var v = str(value).trim();
        return ASPECT_VALUES.indexOf(v) >= 0 ? v : '16:9';
    }
    function aspectLabel(value) {
        var ratio = normalizeAspectRatio(value);
        for (var i = 0; i < ASPECT_RATIOS.length; i++) if (ASPECT_RATIOS[i][0] === ratio) return ASPECT_RATIOS[i][1];
        return ratio;
    }
    function channelAspect(channel) {
        return normalizeAspectRatio(obj(channel).aspectRatio || obj(channel).aspect_ratio);
    }
    function templatesEnabled(channel) { return !!obj(obj(channel).template).shotTemplatesEnabled; }
    function catalogueCount() {
        var shared = window.ShotTemplateUI;
        if (shared && typeof shared.count === 'function') return shared.count();
        var data = window.SHOT_TEMPLATES;
        return data && Array.isArray(data.templates) ? data.templates.length : 0;
    }
    /* A catalogue-derived direction: one deterministic representative per
       category. The pipeline still resolves the actual template per scene. */
    function autoShotDirection() {
        var data = catalog();
        var out = [];
        (data.categories || []).forEach(function (cat) {
            var found = (data.templates || []).filter(function (t) { return t && t.category === cat.id; })[0];
            out.push(categoryLabel(cat.id) + ': ' + (found ? str(found.name || found.id) : 'Auto'));
        });
        return out.join(' · ');
    }
    function shotDirectionFor(channel) { return templatesEnabled(channel) ? autoShotDirection() : ''; }

    function allChannels(state) {
        var out = [];
        arr(state && state.channels).forEach(function (c) {
            if (!c || c.deletedAt) return;
            out.push(c);
            arr(c.children).forEach(function (k) { if (k && !k.deletedAt) out.push(k); });
        });
        return out;
    }
    function findChannel(state, id) {
        var list = allChannels(state);
        for (var i = 0; i < list.length; i++) if (str(list[i].id) === str(id)) return list[i];
        return null;
    }
    function channelName(c) { return str(obj(c).name || obj(c).handle || obj(c).url || 'Untitled channel'); }
    function initial(name) { return (name.trim().charAt(0) || 'C').toUpperCase(); }
    function sourceHost(c) {
        var url = str(obj(c).url || obj(c).source);
        try { return new URL(url).hostname.replace(/^www\./, ''); } catch (_) { return url.slice(0, 40) || 'channel'; }
    }
    function researchOf(c) { return obj(arr(obj(c).research)[0]); }
    function ideasOf(c) {
        return arr(obj(c).ideas).slice().sort(function (a, b) {
            var sa = num(obj(a).score, 0), sb = num(obj(b).score, 0);
            if (sa !== sb) return sb - sa;
            return str(obj(a).createdAt).localeCompare(str(obj(b).createdAt));
        });
    }
    function dateText(v) {
        var d = new Date(v);
        if (isNaN(d.getTime())) return '—';
        try { return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' }).format(d); }
        catch (_) { return d.toISOString().slice(0, 10); }
    }
    function validSource(value) {
        var s = str(value || '').trim();
        if (!s) return 'Paste a YouTube channel URL, @handle or channel ID first.';
        if (/^https?:\/\//i.test(s)) {
            try {
                var u = new URL(s);
                if (!/youtube\.com|youtu\.be|youtube-nocookie\.com/i.test(u.hostname)) {
                    return 'Use a youtube.com or youtu.be link.';
                }
            } catch (_) { return 'That URL is not valid.'; }
        }
        return '';
    }
    function catalog() {
        var data = window.SHOT_TEMPLATES;
        if (!data || !Array.isArray(data.templates)) return { categories: [], templates: [] };
        return data;
    }
    function categoryLabel(id) {
        var list = catalog().categories || [];
        for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i].label;
        return id || 'Templates';
    }
    function choicesFor(c) {
        var id = str(obj(c).id);
        if (!ui.templateChoices[id]) {
            var saved = obj(obj(c).template).shotTemplates;
            ui.templateChoices[id] = saved && typeof saved === 'object' ? JSON.parse(JSON.stringify(saved)) : {};
        }
        return ui.templateChoices[id];
    }

    // Kept as the single direction helper used by the script/prefill path.
    // Manual per-category choices are no longer read; the string is derived
    // from the catalogue and only emitted when the channel switch is on.
    function templateDirection(channel) { return shotDirectionFor(channel); }
    function filteredTemplates() {
        var q = ui.templateQuery.toLowerCase().trim();
        return (catalog().templates || []).filter(function (t) {
            if (!t || t.category !== ui.templateCategory) return false;
            if (!q) return true;
            return (str(t.name) + ' ' + str(t.base) + ' ' + str(t.category)).toLowerCase().indexOf(q) >= 0;
        });
    }

    /* --------------------------------------------------------------- markup */
    function button(esc, action, label, cls, extra, glyph) {
        return '<button type="button" class="' + str(cls || 'ah-btn ah-btn-ghost') + '" data-ap2-action="' +
            esc(action) + '"' + (extra ? ' ' + extra : '') + '>' + (glyph ? ico(glyph) : '') +
            '<span>' + esc(label) + '</span></button>';
    }
    function chip(esc, text, cls) {
        return '<span class="ah-chip ' + str(cls || '') + '">' + esc(text) + '</span>';
    }
    /* ------------------------- ROUND 56: preview card + phase-section helpers */
    function blankPreview() {
        return { status: 'hidden', source: '', title: '', handle: '', avatar: '', subscribers: '', videoCount: '', message: '' };
    }
    function previewMarkup(esc) {
        var p = obj(ui.preview);
        var status = str(p.status || 'hidden');
        if (status === 'hidden') {
            return '<div id="ap2-channel-preview" class="ah-preview" data-status="hidden" hidden></div>';
        }
        var avatar = (status === 'ok' && str(p.avatar))
            ? '<span class="ah-preview-avatar"><span class="ah-preview-fallback" aria-hidden="true">' + ico('youtube') + '</span>' +
              '<img src="' + esc(p.avatar) + '" alt="" onerror="this.remove()" /></span>'
            : '<span class="ah-preview-avatar" aria-hidden="true"><span class="ah-preview-fallback">' + ico('youtube') + '</span></span>';
        var main;
        if (status === 'loading') {
            main = '<div class="ah-preview-main"><span class="ah-preview-spinner" aria-hidden="true"></span>' +
                '<span class="ah-preview-note">' + esc(str(p.message) || 'Looking up channel…') + '</span></div>';
        } else if (status === 'ok') {
            var bits = [str(p.handle), compactCount(p.subscribers) ? compactCount(p.subscribers) + ' subscribers' : '',
                compactCount(p.videoCount) ? compactCount(p.videoCount) + ' videos' : ''].filter(Boolean);
            main = '<div class="ah-preview-main"><b>' + esc(str(p.title)) + '</b>' +
                '<small>' + esc(bits.join(' · ')) + '</small></div>';
        } else {
            main = '<div class="ah-preview-main"><span class="ah-preview-note">' +
                esc(str(p.message) || 'Could not look up this channel yet. Analyze will still try.') + '</span></div>';
        }
        return '<div id="ap2-channel-preview" class="ah-preview is-on" data-status="' + esc(status) + '" role="status">' +
            avatar + main + '</div>';
    }
    /* In-place preview update: typing must not re-render the panel, or the
       input would lose focus and the caret mid-word. */
    function paintPreview() {
        var root = document.getElementById('ap2-root');
        var card = root ? root.querySelector('#ap2-channel-preview') : null;
        if (!card) return false;
        card.outerHTML = previewMarkup(escOf(ui.lastHelpers));
        // Icons inserted outside the panel render path (the fallback glyph)
        // are plain <i data-lucide> nodes until Lucide re-scans.
        try {
            if (window.lucide && typeof window.lucide.createIcons === 'function') window.lucide.createIcons();
        } catch (_) { /* icons are decorative */ }
        return true;
    }
    function schedulePreview() {
        if (previewTimer) clearTimeout(previewTimer);
        previewTimer = setTimeout(function () { lookupPreview(); }, 500);
    }
    async function lookupPreview() {
        var api = window.electronAPI || {};
        if (typeof api.ytDataChannelLookup !== 'function') return;
        var source = str(ui.draft.source || '').trim();
        if (!source) {
            if (str(ui.preview.status) !== 'hidden') { ui.preview = blankPreview(); paintPreview(); }
            return;
        }
        var seq = ++previewSeq;
        ui.preview = { status: 'loading', source: source, title: '', handle: '', avatar: '', subscribers: '', videoCount: '', message: 'Looking up channel…' };
        paintPreview();
        var res = null;
        try { res = await api.ytDataChannelLookup({ source: source }); } catch (_) { res = null; }
        if (seq !== previewSeq) return; // a newer lookup superseded this one
        var ch = obj(res && res.channel);
        if (res && res.ok !== false && str(ch.title)) {
            ui.preview = { status: 'ok', source: source, title: str(ch.title), handle: str(ch.handle),
                avatar: str(ch.thumbnail), subscribers: ch.subscribers, videoCount: ch.videoCount, message: '' };
        } else if (res && str(res.code) === 'missing') {
            ui.preview = blankPreview(); // no YouTube Data API key saved: stay silent
        } else {
            ui.preview = { status: 'error', source: source, title: '', handle: '', avatar: '', subscribers: '', videoCount: '',
                message: 'Could not look up this channel yet. Analyze will still try.' };
        }
        paintPreview();
    }
    /* One phase card in the channel detail. `key` is both a class suffix and
       a data attribute so the E2E harness can assert every section. */
    function secHead(esc, title, chipText) {
        return '<div class="ah-subhead"><h3 class="ah-section-title">' + esc(title) + '</h3>' +
            (chipText ? chip(esc, chipText, 'ah-chip-status') : '') +
            '</div>';
    }
    function kvRows(esc, rows) {
        var list = rows.filter(function (r) { return str(r[1]); });
        if (!list.length) return '';
        return '<div class="ah-kv">' + list.map(function (r) {
            return '<span>' + esc(r[0]) + '</span><p>' + esc(r[1]) + '</p>';
        }).join('') + '</div>';
    }
    function sameList(a, b) {
        var x = arr(a).map(function (v) { return str(v).toLowerCase(); }).filter(Boolean);
        var y = arr(b).map(function (v) { return str(v).toLowerCase(); }).filter(Boolean);
        if (!x.length || x.length !== y.length) return false;
        return x.every(function (v) { return y.indexOf(v) >= 0; });
    }    function chipsRow(esc, items) {
        var list = arr(items).map(function (t) { return str(t); }).filter(Boolean);
        if (!list.length) return '';
        return '<div class="ah-chips">' + list.map(function (t) { return chip(esc, t); }).join('') + '</div>';
    }
    function notGenerated(esc, cid) {
        return '<div class="ah-empty-inline">Not generated yet — run AI analysis.</div>' +
            button(esc, 'home-channel-start', 'Run AI analysis', 'ah-btn ah-btn-secondary ah-btn-sm',
                'data-id="' + esc(cid) + '"', 'sparkles');
    }
    function transcriptStatus(t) {
        var status = str(obj(t).status).toLowerCase();
        if (status === 'ready' || status === 'complete' || status === 'ok') return { label: 'Ready', cls: 'ah-chip-status' };
        if (status === 'derived') return { label: 'Derived from metadata', cls: 'ah-chip-status is-warn' };
        if (status === 'rate-limited' || status === 'rate_limited') {
            return { label: 'Rate limited', cls: 'ah-chip-status is-error' };
        }
        return { label: 'Unavailable', cls: 'ah-chip-status is-error' };
    }
    function visualSourcesField(esc, value) {
        var active = normalizeVisualSources(value);
        return '<div class="ah-field ah-visual-field" id="ap2-home-visual" role="group" aria-label="Visual sources">' +
            '<span class="ah-label">Visual sources</span>' +
            '<div class="ah-visual-grid">' + VISUAL_SOURCES.map(function (s) {
                var on = active.indexOf(s[0]) >= 0;
                return '<label class="ah-visual-option' + (on ? ' checked' : '') + '">' +
                    '<input type="checkbox" class="ah-visual-input" data-ap2-visual-source="' + esc(s[0]) + '"' +
                    (on ? ' checked' : '') + ' />' +
                    '<span class="ah-visual-box" aria-hidden="true">' + ico('check') + '</span>' +
                    '<span class="ah-visual-text"><strong>' + esc(s[1]) + '</strong><small>' + esc(s[2]) + '</small></span>' +
                    '</label>';
            }).join('') + '</div>' +
            '<p class="ah-hint">Pick one or more. These run in Create Video for every scene.</p></div>';
    }

    /* ROUND 45: compact stage list from the single completed engine action.
       Status values are normalised to a data-status for CSS and a single
       glyph so running/complete/failed/pending read at a glance. */
    function stageIcon(status) {
        var s = str(status).toLowerCase();
        if (s === 'complete' || s === 'done' || s === 'ok' || s === 'success') return 'check-circle-2';
        if (s === 'failed' || s === 'error') return 'circle-alert';
        if (s === 'running' || s === 'active' || s === 'in_progress') return 'loader-circle';
        if (s === 'skipped') return 'minus-circle';
        return 'circle';
    }
    function stageList(esc, stages) {
        var list = arr(stages);
        if (!list.length) return '';
        return '<ul class="ah-stage-list" role="list">' + list.map(function (s) {
            var stage = obj(s);
            var status = str(stage.status || 'pending').toLowerCase();
            return '<li class="ah-stage" data-status="' + esc(status) + '">' +
                ico(stageIcon(status)) +
                '<span class="ah-stage-label">' + esc(str(stage.label || stage.key || 'Stage')) + '</span>' +
                (stage.detail ? '<small class="ah-stage-detail">' + esc(str(stage.detail)) + '</small>' : '') +
                '</li>';
        }).join('') + '</ul>';
    }
    function stageBox(esc, id, busy) {
        var stages = ui.stageChannel === id ? ui.stages : [];
        if (!stages.length && !busy) return '';
        return '<div class="ah-stage-box">' + stageList(esc, stages) +
            (busy ? '<div class="ah-progress ah-stage-progress" role="status">' + ico('loader-circle') +
                '<span>Autopilot running…</span></div>' : '') + '</div>';
    }
    function stageSummary(stages) {
        var list = arr(stages);
        if (!list.length) return 'Idle';
        var failed = list.some(function (s) {
            var v = str(obj(s).status).toLowerCase();
            return v === 'failed' || v === 'error';
        });
        if (failed) return 'Failed';
        var complete = list.every(function (s) {
            var v = str(obj(s).status).toLowerCase();
            return v === 'complete' || v === 'done' || v === 'ok' || v === 'success' || v === 'skipped';
        });
        return complete ? 'Complete' : 'Running';
    }

    /* -------------------------------------------------- ROUND 55 live tracker */
    function canonicalStages() {
        var c = window.ControlRoom;
        return (c && Array.isArray(c.ANALYSIS_STAGES)) ? c.ANALYSIS_STAGES : FALLBACK_STAGES;
    }
    function canonicalStage(key) {
        var list = canonicalStages();
        for (var i = 0; i < list.length; i++) if (str(list[i].key) === str(key)) return list[i];
        return null;
    }
    // Progress must match the visible tracker: only the contiguous done
    // prefix counts. A later green row below an unfinished/failed stage is
    // out-of-order evidence and must not inflate the bar.
    function donePrefix(steps) {
        var all = canonicalStages();
        var src = obj(steps);
        var done = 0;
        for (var i = 0; i < all.length; i++) {
            var v = str(obj(src[str(all[i].key)]).status).toLowerCase();
            if (v !== 'complete' && v !== 'done' && v !== 'ok' && v !== 'success') break;
            done++;
        }
        return done;
    }
    function trackerMarkup(esc) {
        var c = window.ControlRoom;
        if (c && c.tracker && typeof c.tracker.markup === 'function') return c.tracker.markup(ui.live);
        // Honest minimal fallback if the scoped helper did not load.
        var text = c && c.status ? c.status.text(ui.live) : str(ui.live.message || 'Waiting to start.');
        return '<div class="ar-tracker" data-ar-tracker="1" role="status">' +
            '<div class="ar-progress-msg">' + esc(text) + '</div></div>';
    }
    function paintTracker() {
        var root = document.getElementById('ap2-root');
        var tracker = root ? root.querySelector('.ar-tracker') : null;
        var c = window.ControlRoom;
        if (tracker && c && c.tracker && typeof c.tracker.update === 'function') {
            c.tracker.update(tracker, ui.live);
            return true;
        }
        return false;
    }
    // One module-level subscription for the lifetime of the page. Every other
    // stage event is ignored unless it matches the active action/channel.
    function subscribeStageEvents() {
        if (stageSubscribed) return;
        var api = window.electronAPI;
        if (!api || typeof api.onAutopilotEvent !== 'function') return;
        stageSubscribed = true;
        try {
            api.onAutopilotEvent(function (evt) { onAutopilotStageEvent(evt); });
        } catch (_) {
            stageSubscribed = false;
        }
    }
    function onAutopilotStageEvent(evt) {
        if (!evt || typeof evt !== 'object') return;
        if (!(evt.type === 'stage')) return;
        var live = ui.live;
        // Late events can arrive after the awaited action resolved. The final
        // result is authoritative; never let a queued `running` event rewind it.
        if (!live || !live.active || live.finished) return;
        var key = str(evt.stage);
        var canonical = canonicalStage(key);
        if (!canonical) return;
        // A previous run can have a queued event delivered after this run has
        // begun. Its `at` stamp predates beginTracker(); adopting its ids would
        // lock the fresh tracker to the old action and freeze progress.
        var atMs = Date.parse(str(evt.at));
        if (live.startedAt && Number.isFinite(atMs) && atMs < live.startedAt) return;
        var actionId = str(evt.actionId);
        var channelId = str(evt.channelId);
        if (live.actionId && actionId && live.actionId !== actionId) return;
        if (live.channelId && channelId && live.channelId !== channelId) return;
        if (!live.actionId && actionId) live.actionId = actionId;
        if (!live.channelId && channelId) live.channelId = channelId;
        var status = str(evt.status).toLowerCase();
        if (status === 'done' || status === 'ok' || status === 'success') status = 'complete';
        if (status === 'error') status = 'failed';
        if (status !== 'running' && status !== 'complete' && status !== 'failed') status = 'running';
        var current = live.steps[key] && str(live.steps[key].status);
        // Progress is monotonic: running never rewinds a terminal stage, and
        // a failed stage is terminal. A real late failure may follow a
        // complete event (for example a validation failure after research),
        // so complete -> failed is allowed once and then stays terminal.
        if (current === 'complete' && status === 'running') return;
        if (current === 'failed' && status !== 'failed') return;
        var stamp = key + ':' + status;
        if (live.seen[stamp]) return; // dedupe by stage + status
        live.seen[stamp] = true;
        var detail = str(evt.detail || '');
        live.steps[key] = {
            status: status,
            label: str(evt.label || canonical.label),
            detail: detail
        };
        if (status === 'complete') {
            // Derive from the canonical stage states: the engine emits
            // completed:total for each complete event, so a raw division would
            // jump to 100% on the first stage. Counting done stages keeps the
            // bar monotonic and truthful.
            var total = canonicalStages().length;
            var done = donePrefix(live.steps);
            var p = Math.round((done / total) * 100);
            if (p > live.progress) live.progress = p; // monotonic
        }
        if (status === 'failed') {
            var err = obj(evt.error);
            live.failed = true;
            live.active = false;
            live.finished = true;
            live.message = str(err.message || detail || evt.label || canonical.label);
        } else {
            live.message = str(evt.label || canonical.label) + (detail ? ' - ' + detail : '');
        }
        // In-place paint: no DOM teardown during an awaited Analyze action.
        paintTracker();
    }
    function beginTracker(helpers, channelId, message) {
        ui.live = {
            active: true, finished: false, failed: false, actionId: '', channelId: str(channelId),
            startedAt: Date.now(),
            progress: 0, steps: {}, seen: {}, message: str(message || 'Starting Autopilot research...')
        };
        subscribeStageEvents();
        if (helpers && typeof helpers.refresh === 'function') helpers.refresh();
        paintTracker();
    }
    function finishTracker(helpers, message, resultStages, actionResult) {
        var live = ui.live;
        var list = arr(resultStages);
        var all = canonicalStages();
        var failedDetail = '';
        // The final action response is authoritative, but it must not invent
        // success for a stage the engine reported as failed.
        all.forEach(function (s) {
            var key = str(s.key);
            var found = null;
            for (var i = 0; i < list.length; i++) {
                var entry = obj(list[i]);
                if (str(entry.key || entry.stage) === key) { found = entry; break; }
            }
            var previous = obj(live.steps[key]);
            var status = str((found && found.status) || previous.status).toLowerCase();
            if (status === 'done' || status === 'ok' || status === 'success') status = 'complete';
            if (status === 'error') status = 'failed';
            // A stage with no result and no event did not run; never paint it
            // green. Only a terminal success response may fill missing rows,
            // and even then the stage must have been observed or reported.
            if (status !== 'complete' && status !== 'failed') status = 'pending';
            if (status === 'failed' && !failedDetail) {
                failedDetail = str((found && found.detail) || previous.detail || s.label);
            }
            live.steps[key] = {
                status: status,
                // Keep the canonical label delivered by live stage events; the
                // engine result uses short legacy labels ("Research", "Script").
                label: str(previous.label || (found && found.label) || s.label),
                detail: str((found && found.detail) || previous.detail || ''),
                error: (found && found.error) || previous.error || null
            };
            live.seen[key + ':' + status] = true;
        });
        var done = 0;
        var pending = 0;
        var failed = !!(actionResult && actionResult.ok === false);
        all.forEach(function (s) {
            var status = str(live.steps[s.key] && live.steps[s.key].status);
            if (status === 'complete') done++;
            if (status === 'pending') pending++;
            if (status === 'failed') failed = true;
        });
        // Use the contiguous prefix, not the raw done count, so the bar can
        // never show more progress than the tracker's first unfinished row.
        live.progress = Math.round((donePrefix(live.steps) / all.length) * 100);
        live.active = false;
        live.finished = true;
        // An unreported stage is pending, not a failure. Only a real failed
        // stage or a failed action response may mark the tracker failed.
        live.failed = failed;
        live.message = failed
            ? (failedDetail || str(message || 'Autopilot finished with a failed stage.'))
            : str(message || (pending
                ? 'Autopilot finished, but ' + pending + ' stage(s) were not reported.'
                : 'Autopilot finished.'));
        if (helpers && typeof helpers.refresh === 'function') helpers.refresh();
    }
    function failTracker(helpers, message) {
        ui.live.active = false;
        ui.live.finished = true;
        ui.live.failed = true;
        ui.live.message = str(message);
        if (helpers && typeof helpers.refresh === 'function') helpers.refresh();
    }
    function resetTracker() {
        ui.live = {
            active: false, finished: false, failed: false, actionId: '', channelId: '',
            progress: 0, steps: {}, seen: {}, message: 'Waiting to start.'
        };
    }
    // One authoritative banner/toast path: finishTracker decides the real
    // outcome first, then the UI reflects it. No green success may be painted
    // before the action result and stage events have been reconciled.
    function completeRun(helpers, successMessage, res, failureMessage) {
        finishTracker(helpers, successMessage, arr(res && res.stages), res);
        var text = str(successMessage);
        if (ui.live.failed) {
            ui.error = str(ui.live.message || failureMessage || 'Autopilot finished with a failed stage.');
            ui.success = '';
            if (helpers && typeof helpers.refresh === 'function') helpers.refresh();
            helpers.toast.error(ui.error);
            return false;
        }
        ui.error = '';
        ui.success = text;
        if (helpers && typeof helpers.refresh === 'function') helpers.refresh();
        helpers.toast.success(text);
        return true;
    }
    function focusAnalyze() {
        ui.tab = 'analyze';
        ui.error = '';
        ui.success = '';
        resetTracker();
        if (ui.lastHelpers && ui.lastHelpers.toast &&
            typeof ui.lastHelpers.toast.clearAutopilot === 'function') {
            ui.lastHelpers.toast.clearAutopilot();
        }
        if (ui.lastHelpers && typeof ui.lastHelpers.refresh === 'function') ui.lastHelpers.refresh();
    }
    function isRunning() { return !!(ui.live && ui.live.active); }

    function analyzeView(esc) {
        var d = ui.draft;
        return '<section class="ah-nc">' +
            '<div class="ah-nc-card">' +
            '<span class="ah-nc-eyebrow">YouTube channel to analyze</span>' +
            '<div class="ah-nc-row">' +
            '<input id="ap2-home-source" class="ah-nc-input" type="text" value="' + esc(d.source) +
            '" placeholder="https://www.youtube.com/@channelname" data-ap2-action="home-source" ' +
            (ui.busy ? 'disabled' : '') + ' aria-label="YouTube channel URL" />' +
            button(esc, 'home-analyze', ui.busy ? 'Analyzing…' : 'Analyze channel',
                'ah-nc-cta', ui.busy ? 'disabled aria-disabled="true"' : '', 'scan-search') +
            '</div>' +
            '<p class="ah-nc-hint">Reads the channel’s videos, transcripts and packaging on this computer. Takes about 1 to 3 minutes.</p>' +
            '</div>' +
            previewMarkup(esc) +
            (ui.error ? '<div class="ah-alert ah-alert-error" role="alert">' + ico('circle-alert') + '<span>' + esc(ui.error) + '</span></div>' : '') +
            (ui.success ? '<div class="ah-alert ah-alert-success" role="status">' + ico('check-circle-2') + '<span>' + esc(ui.success) + '</span></div>' : '') +
            (ui.step ? '<div class="ah-progress" role="status">' + ico('loader-circle') + '<span>' + esc(ui.step) + '</span></div>' : '') +
            // Niche-Copier parity: the stepper appears with the run, not as an
            // idle 0/8 panel above the fold.
            ((ui.live.active || ui.live.finished || ui.live.failed || ui.stages.length || ui.stageChannel)
                ? '<div class="ah-nc-progress">' + trackerMarkup(esc) + '</div>'
                : '') +
            '<details class="ah-advanced"><summary>Advanced setup defaults</summary>' +
            '<div class="ah-advanced-grid">' +
            '<label class="ah-field"><span class="ah-label">Videos to study</span><input id="ap2-home-videos" class="ah-input" type="number" min="1" max="15" value="' + esc(d.videos) + '" data-ap2-action="home-option" data-field="videos" /></label>' +
            '<label class="ah-field"><span class="ah-label">Transcripts</span><input id="ap2-home-transcripts" class="ah-input" type="number" min="1" max="5" value="' + esc(d.transcripts) + '" data-ap2-action="home-option" data-field="transcripts" /></label>' +
            '<label class="ah-field"><span class="ah-label">Videos per day</span><input id="ap2-home-perday" class="ah-input" type="number" min="1" max="10" value="' + esc(d.perDay) + '" data-ap2-action="home-option" data-field="perDay" /></label>' +
            '<label class="ah-field"><span class="ah-label">Video aspect ratio</span>' +
            '<select id="ap2-home-aspect" class="ah-input" data-ap2-action="home-option" data-field="aspectRatio">' +
            ASPECT_RATIOS.map(function (r) {
                return '<option value="' + esc(r[0]) + '"' + (normalizeAspectRatio(d.aspectRatio) === r[0] ? ' selected' : '') + '>' +
                    esc(r[1]) + '</option>';
            }).join('') + '</select></label>' +
            '<div class="ah-field ah-run-controls" id="ap2-home-run-controls" role="group" aria-label="Run defaults">' +
            '<span class="ah-label">Run defaults</span>' +
            '<label class="ah-run-option' + (d.testMode ? ' checked' : '') + '"><input type="checkbox" id="ap2-home-test-mode" class="ah-run-input" data-ap2-action="home-test-mode"' +
            (d.testMode ? ' checked' : '') + ' /> <span class="ah-run-text">Test mode — 30s video</span></label>' +
            '<label class="ah-run-option' + (d.webProviders.indexOf('bing') >= 0 ? ' checked' : '') + '"><input type="checkbox" id="ap2-home-provider-bing" class="ah-run-input" data-ap2-action="home-provider"' +
            (d.webProviders.indexOf('bing') >= 0 ? ' checked' : '') + ' /> <span class="ah-run-text">Bing images</span></label>' +
            '<label class="ah-run-option' + (d.webProviders.indexOf('google_images') >= 0 ? ' checked' : '') + '"><input type="checkbox" id="ap2-home-provider-google" class="ah-run-input" data-ap2-action="home-provider"' +
            (d.webProviders.indexOf('google_images') >= 0 ? ' checked' : '') + ' /> <span class="ah-run-text">Google Images</span></label>' +
            '<p class="ah-hint">Test mode queues one 30-second video. Image providers apply when web images are used.</p></div>' +
            visualSourcesField(esc, d.visualMode) +
            '</div></details>' +
            '</section>';
    }
    /* One saved channel = one row: artwork, identity, phase counts, and the
       two actions the reference tool exposes (View / re-run analysis). */
    function channelCard(esc, c, state) {
        var id = str(c.id);
        var research = researchOf(c);
        var ideas = ideasOf(c);
        var transcripts = arr(c.transcripts).length ? arr(c.transcripts) : arr(research.transcripts);
        var identity = obj(research.channelIdentity);
        var avatar = str(identity.thumbnail || '');
        var auto = str(obj(c.automation).status).toLowerCase();
        var deleting = ui.confirmDelete === id;
        var starting = ui.startBusyId === id;
        var hasWork = arr(research.videos).length > 0 || ideas.length > 0;
        var statusText = auto === 'complete' ? 'Ready'
            : (auto === 'failed' ? 'Needs attention' : (hasWork ? 'Ready' : 'Not analyzed yet'));
        var statusCls = 'ah-chip-status' + (auto === 'failed' ? ' is-error' : (hasWork ? '' : ' is-warn'));
        var metaBits = [str(c.handle || sourceHost(c))];
        if (compactCount(identity.subscribers)) metaBits.push(compactCount(identity.subscribers) + ' subscribers');
        if (hasWork) {
            metaBits.push(arr(research.videos).length + ' videos');
            metaBits.push(transcripts.length + ' transcripts');
            metaBits.push(ideas.length + ' ideas');
        }
        return '<article class="ah-channel-card" data-channel-id="' + esc(id) + '">' +
            '<div class="ah-channel-logo" aria-hidden="true">' +
            '<span class="ah-logo-fallback">' + esc(initial(channelName(c))) + '</span>' +
            (avatar
                ? '<img src="' + esc(avatar) + '" alt="" loading="lazy" onerror="this.remove()" />'
                : '') +
            '</div>' +
            '<div class="ah-channel-body"><div class="ah-channel-heading">' +
            '<h3 class="ah-channel-name">' + esc(channelName(c)) + '</h3>' +
            chip(esc, statusText, statusCls) + '</div>' +
            '<p class="ah-channel-meta">' + esc(metaBits.filter(Boolean).join(' · ')) + '</p>' +
            (deleting ? '<p class="ah-channel-meta">Delete this channel and all of its analysis?</p>' : '') +
            '</div>' +
            '<div class="ah-channel-actions">' +
            button(esc, 'home-view', 'View', 'ah-btn ah-btn-primary ah-btn-sm', 'data-id="' + esc(id) + '"', 'eye') +
            button(esc, 'home-research', 'Research', 'ah-btn ah-btn-secondary ah-btn-sm', 'data-id="' + esc(id) + '"', 'search') +
            button(esc, 'home-channel-start', starting ? 'Running…' : 'AI analysis',
                'ah-btn ah-btn-secondary ah-btn-sm' + (starting ? ' is-busy' : ''),
                'data-id="' + esc(id) + '"' + (starting ? ' disabled aria-disabled="true"' : ''), 'sparkles') +
            (deleting
                ? button(esc, 'home-delete-confirm', 'Confirm delete', 'ah-btn ah-btn-danger ah-btn-sm', 'data-id="' + esc(id) + '"', 'trash-2') +
                  button(esc, 'home-delete-cancel', 'Cancel', 'ah-btn ah-btn-ghost ah-btn-sm', '', 'x')
                : button(esc, 'home-delete', '', 'ah-btn ah-btn-ghost ah-btn-sm ah-icon-btn',
                    'data-id="' + esc(id) + '" aria-label="Delete channel" title="Delete channel"', 'trash-2')) +
            '</div>' +
            ((ui.startBusyId === id || (ui.live.channelId === id && ui.live.active)) ? trackerMarkup(esc) : '') +
            '</article>';
    }
    function savedView(esc, state, channels) {
        if (!channels.length) {
            return '<section class="ah-empty">' + ico('inbox') +
                '<h3>No saved channels yet</h3><p>Analyze one competitor channel to create your first ready-to-use channel.</p>' +
                button(esc, 'home-tab', 'Analyze a channel', 'ah-btn ah-btn-primary', 'data-key="analyze"', 'scan-search') +
                '</section>';
        }
        return '<section class="ah-saved-head"><div><h3 class="ah-section-title">' +
            esc(channels.length) + ' saved channel' + (channels.length === 1 ? '' : 's') + '</h3>' +
            '<p class="ah-hint">Each channel keeps its own research, transcripts, template, ideas and settings.</p></div>' +
            button(esc, 'home-analyze-open', 'Add channel', 'ah-btn ah-btn-primary ah-btn-sm', '', 'plus') + '</section>' +
            '<div class="ah-channel-list">' + channels.map(function (c) { return channelCard(esc, c, state); }).join('') + '</div>';
    }
    function inspector(esc, rows) {
        return '<div class="ah-inspector">' + rows.map(function (r) {
            return '<div class="ah-inspector-row"><span>' + esc(r[0]) + '</span><strong>' + esc(r[1] || '—') + '</strong></div>';
        }).join('') + '</div>';
    }
    function ideaCard(esc, idea, channel) {
        var title = str(obj(idea).title || 'Untitled idea');
        return '<article class="ah-idea-card"><div class="ah-idea-top">' +
            chip(esc, str(obj(idea).status || 'new'), 'ah-chip-status') +
            chip(esc, Math.round(num(obj(idea).score, 0)) + '/100', 'ah-chip-score') + '</div>' +
            '<h4>' + esc(title) + '</h4><p>' + esc(str(obj(idea).summary || '')) + '</p>' +
            '<div class="ah-idea-actions">' +
            button(esc, 'home-create', 'Create video', 'ah-btn ah-btn-secondary ah-btn-sm',
                'data-id="' + esc(obj(channel).id) + '" data-idea="' + esc(str(obj(idea).id)) + '"', 'plus') +
            '</div></article>';
    }
    function templateGallery(esc, channel) {
        var cid = str(obj(channel).id);
        var enabled = templatesEnabled(channel);
        var cats = catalog().categories || [];
        var list = filteredTemplates();
        var shown = list.slice(0, ui.templateLimit);
        var shared = window.ShotTemplateUI;
        if (shared) {
            // Preview-only scope: no manual selection state is fed to the gallery.
            shared.setScopeState('autopilot', {
                category: ui.templateCategory, query: ui.templateQuery, limit: ui.templateLimit,
                mode: 'preview', selected: {}
            });
        }
        var cards = shown.map(function (t) {
            var variant = Number(t.variant) || 0;
            var preview = shared && typeof shared.renderPreview === 'function'
                ? shared.renderPreview(t)
                : '<span class="stg-frame"><span class="stg-frame-media"></span></span>';
            return '<article class="ah-template-card stg-card stg-preview-only stg-v-' + (Math.abs(variant) % 5) +
                '" data-template="' + esc(t.id) + '" data-category="' + esc(t.category) + '">' +
                '<button type="button" class="ah-template-preview stg-preview-toggle" data-stg-action="preview" data-template="' + esc(t.id) +
                '" aria-label="Preview ' + esc(t.name) + '">' + preview +
                '<span class="stg-play" aria-hidden="true">' + ico('play') + '</span>' +
                '<span class="stg-pause" aria-hidden="true">' + ico('pause') + '</span></button>' +
                '<div class="stg-card-info"><strong title="' + esc(t.name) + '">' + esc(t.name) + '</strong>' +
                '<small>' + esc(categoryLabel(t.category)) + '</small></div></article>';
        }).join('');
        return '<section class="ah-card ah-gallery vp-source-gallery-card" data-template-enabled="' + (enabled ? 'true' : 'false') + '" data-channel="' + esc(cid) + '">' +
            '<div class="ah-subhead"><div><h3 class="ah-section-title">Shot template library</h3>' +
            '<p class="ah-hint">' + esc(catalogueCount()) + ' exact premade styles from the videosprint source. ' +
            'Preview any card, then use Auto or pick a style per category.</p></div>' +
            '<button type="button" class="ah-switch ah-template-switch" role="switch" aria-checked="' + (enabled ? 'true' : 'false') +
            '" aria-label="Use shot templates for this channel" data-ap2-action="home-template-toggle" data-id="' + esc(cid) + '">' +
            '<span class="ah-switch-track" aria-hidden="true"></span><span class="ah-switch-text">' + (enabled ? 'On' : 'Off') + '</span></button></div>' +
            '<div class="vp-source-gallery" data-vp-source-gallery="autopilot" data-channel="' + esc(cid) + '"></div>' +
            '<div class="vp-retention-gallery" data-vp-retention-gallery="autopilot" data-channel="' + esc(cid) + '"></div>' +
            '</section>';
    }

    function avatarCard(esc, channel) {
        var cid = str(obj(channel).id);
        var hasClip = !!str(channel.avatarPath);
        var on = !!channel.avatarOn;
        var name = str(channel.avatarName) || (hasClip ? str(channel.avatarPath).split(/[\\/]/).pop() : '');
        var state = !hasClip ? 'none' : (on ? 'on' : 'off');
        return '<section class="ah-card ah-avatar-card" data-avatar-state="' + state + '">' +
            '<div class="ah-subhead"><div><h3 class="ah-section-title">Presenter avatar</h3>' +
            '<p class="ah-hint">A short presenter clip beside each scene. Its audio is muted and it returns every 40 seconds.</p></div>' +
            chip(esc, hasClip ? (on ? 'On' : 'Off') : 'None', 'ah-chip-status') + '</div>' +
            '<div class="ah-avatar-body">' +
            '<div class="ah-avatar-media" aria-hidden="true">' + ico(hasClip ? 'video' : 'user-x') + '</div>' +
            '<div class="ah-avatar-info"><strong>' + esc(hasClip ? name : 'None') + '</strong>' +
            '<small>' + esc(!hasClip ? 'No clip saved for this channel' : (on ? 'Added to every Create Video job' : 'Saved, but switched off')) + '</small></div>' +
            '<div class="ah-avatar-actions">' +
            button(esc, 'home-avatar-pick', hasClip ? 'Replace clip' : 'Add clip', 'ah-btn ah-btn-secondary ah-btn-sm',
                'data-id="' + esc(cid) + '"', hasClip ? 'refresh-cw' : 'upload') +
            (hasClip
                ? '<button type="button" class="ah-switch ah-avatar-switch" role="switch" aria-checked="' + (on ? 'true' : 'false') +
                  '" aria-label="Presenter avatar on or off" data-ap2-action="home-avatar-toggle" data-id="' + esc(cid) + '">' +
                  '<span class="ah-switch-track" aria-hidden="true"></span><span class="ah-switch-text">' + (on ? 'On' : 'Off') + '</span></button>'
                : '') +
            (hasClip
                ? button(esc, 'home-avatar-remove', 'Remove', 'ah-btn ah-btn-ghost ah-btn-sm', 'data-id="' + esc(cid) + '"', 'trash-2')
                : '') +
            '</div></div>' +
            (ui.avatarBusy ? '<div class="ah-progress ah-avatar-progress" role="status">' + ico('loader-circle') +
                '<span>' + esc(ui.avatarBusy) + '</span></div>' : '') +
            (ui.avatarError ? '<div class="ah-alert ah-alert-error" role="alert">' + ico('circle-alert') +
                '<span>' + esc(ui.avatarError) + '</span></div>' : '') +
            '</section>';
    }
    /* ROUND 56c: the six operating phases used to be stand-alone tabs. They
       are per-channel here, read from the same state the tabs used. */
    function jobsForChannel(state, cid) {
        return arr(state && state.jobs).filter(function (j) { return str(obj(j).channelId) === str(cid); });
    }
    function historyForChannel(state, cid) {
        var all = arr(state && state.history);
        var mine = all.filter(function (h) {
            var ids = arr(obj(h).channelIds).map(str);
            if (ids.indexOf(str(cid)) >= 0) return true;
            return str(obj(h).channelId) === str(cid);
        });
        return mine.length ? mine : all.slice(0, 5);
    }
    function dailyForChannel(state) {
        return arr(state && state.daily).slice(0, 6);
    }
    function secNiche(esc, channel, cid) {
        var angles = arr(channel.angles);
        var picked = obj(channel.niche);
        var has = angles.length || str(picked.name);
        return '<section class="ah-card ah-sec ah-sec-niche" data-ah-sec="niche">' +
            secHead(esc, 'Niche choice', has ? (str(picked.name) ? 'Picked' : angles.length + ' angles') : '') +
            (has
                ? (str(picked.name)
                    ? '<div class="ah-picked-angle"><span class="ah-label">Chosen angle</span><strong>' + esc(str(picked.name)) + '</strong>' +
                      (str(picked.rationale) ? '<p class="ah-hint">' + esc(str(picked.rationale)) + '</p>' : '') + '</div>'
                    : '') +
                  (angles.length
                      ? '<div class="ah-angle-list">' + angles.map(function (a, i) {
                          var row = obj(a);
                          var on = str(row.name) === str(picked.name);
                          return '<div class="ah-angle-row' + (on ? ' is-picked' : '') + '">' +
                              '<span class="ah-video-rank">' + esc(i + 1) + '</span>' +
                              '<strong>' + esc(str(row.name)) + '</strong>' +
                              '<small>' + esc([str(row.kind), str(row.market),
                                  num(row.score, 0) + '/100'].filter(Boolean).join(' · ')) + '</small></div>';
                      }).join('') + '</div>'
                      : notGenerated(esc, cid))
                : notGenerated(esc, cid)) +
            '</section>';
    }
    function secJobs(esc, state, cid) {
        var jobs = jobsForChannel(state, cid);
        return '<section class="ah-card ah-sec ah-sec-jobs" data-ah-sec="jobs">' +
            secHead(esc, 'Jobs', jobs.length ? jobs.length + ' queued' : '') +
            (jobs.length
                ? '<div class="ah-video-table">' + jobs.slice(0, 12).map(function (j) {
                    var row = obj(j);
                    return '<div class="ah-video-row">' +
                        '<span class="ah-video-rank">' + ico('activity') + '</span>' +
                        '<div class="ah-video-main"><strong>' + esc(str(row.title || row.label || 'Untitled job')) + '</strong></div>' +
                        chip(esc, str(row.stage || row.status || 'queued'), 'ah-chip-status') +
                        '<span class="ah-video-date">' + esc(dateText(row.createdAt || row.finishedAt)) + '</span></div>';
                }).join('') + '</div>'
                : '<div class="ah-empty-inline">No video jobs for this channel yet. Create a video to queue one.</div>') +
            '</section>';
    }
    function secPublishing(esc, state, channel) {
        var pub = obj(state && state.publishing);
        var chPub = obj(channel.publishing);
        var enabled = !!pub.enabled || !!chPub.enabled;
        var queue = arr(pub.queue);
        return '<section class="ah-card ah-sec ah-sec-publishing" data-ah-sec="publishing">' +
            secHead(esc, 'Publishing', enabled ? 'Connected' : 'Not connected') +
            kvRows(esc, [
                ['YouTube publishing', enabled ? 'Enabled for this workspace' : 'Off'],
                ['Channel', str(pub.channelTitle || pub.channel || chPub.channelTitle)],
                ['Privacy', str(pub.privacy || chPub.privacy)],
                ['Schedule', str(pub.schedule || chPub.schedule)],
                ['Queued uploads', queue.length ? String(queue.length) : '']
            ]) +
            (queue.length
                ? chipsRow(esc, queue.slice(0, 8).map(function (q) { return str(obj(q).title || obj(q).name || 'Upload'); }))
                : '<p class="ah-hint">Publishing stays optional: the analysis and the ready-to-use script work without it.</p>') +
            '</section>';
    }
    function secHistory(esc, state, cid) {
        var rows = historyForChannel(state, cid);
        return '<section class="ah-card ah-sec ah-sec-history" data-ah-sec="history">' +
            secHead(esc, 'Run history', rows.length ? rows.length + ' runs' : '') +
            (rows.length
                ? '<div class="ah-video-table">' + rows.slice(0, 12).map(function (h) {
                    var row = obj(h);
                    return '<div class="ah-video-row">' +
                        '<span class="ah-video-rank">' + ico('history') + '</span>' +
                        '<div class="ah-video-main"><strong>' + esc(str(row.status || 'done')) + '</strong>' +
                        '<small class="ah-transcript-meta">' + esc([
                            row.jobs !== undefined ? row.jobs + ' jobs' : '',
                            row.finished !== undefined ? row.finished + ' finished' : '',
                            arr(row.channelIds).length ? arr(row.channelIds).length + ' channels' : ''
                        ].filter(Boolean).join(' · ')) + '</small></div>' +
                        '<span class="ah-video-date">' + esc(dateText(row.finishedAt || row.startedAt || row.date)) + '</span></div>';
                }).join('') + '</div>'
                : '<div class="ah-empty-inline">No Autopilot runs recorded on this device yet.</div>') +
            '</section>';
    }
    function secDaily(esc, state) {
        var rows = dailyForChannel(state);
        return '<section class="ah-card ah-sec ah-sec-daily" data-ah-sec="daily">' +
            secHead(esc, 'Daily history', rows.length ? rows.length + ' days' : '') +
            (rows.length
                ? '<div class="ah-video-table">' + rows.map(function (d) {
                    var row = obj(d);
                    return '<div class="ah-video-row">' +
                        '<span class="ah-video-rank">' + ico('calendar-days') + '</span>' +
                        '<div class="ah-video-main"><strong>' + esc(str(row.date || row.day || 'Today')) + '</strong>' +
                        '<small class="ah-transcript-meta">' + esc([
                            row.jobs !== undefined ? row.jobs + ' jobs' : '',
                            row.videos !== undefined ? row.videos + ' videos' : '',
                            row.finished !== undefined ? row.finished + ' finished' : ''
                        ].filter(Boolean).join(' · ')) + '</small></div>' +
                        chip(esc, str(row.status || 'ok'), 'ah-chip-status') + '</div>';
                }).join('') + '</div>'
                : '<div class="ah-empty-inline">No daily roll-up yet. It appears after the first run.</div>') +
            '</section>';
    }
    /* ROUND 62: the legacy summary and aspect buttons stay byte-for-byte for
       backward compatibility; the ported reference Settings UI is appended
       inside a scoped .ahs-root owned by AP2.settingsStage. */
    function secSettings(esc, channel, state, helpers) {
        var cid = str(channel.id);
        var sched = obj(channel.schedule);
        var stage = window.AP2 && window.AP2.settingsStage;
        var extra = stage && typeof stage.render === 'function'
            ? stage.render(esc, channel, state, helpers)
            : '<div class="ahs-root" data-channel="' + esc(cid) + '"><div class="ahs-empty">Settings module is not available.</div></div>';
        return '<section class="ah-card ah-sec ah-sec-settings" data-ah-sec="settings" data-channel="' + esc(cid) + '">' +
            secHead(esc, 'Settings', str(channel.aspectRatio || '16:9')) +
            kvRows(esc, [
                ['Channel URL', str(channel.url || channel.source)],
                ['Handle', str(channel.handle)],
                ['Voice', str(channel.voiceMode || 'automatic') + (channel.voiceGender ? ' · ' + str(channel.voiceGender) : '')],
                ['Videos per day', String(num(sched.videosPerDay, 1))],
                ['Visual sources', visualLabels(channel.visualMode)],
                ['Templates', templatesEnabled(channel) === false ? 'Off' : 'On'],
                ['Added', dateText(channel.createdAt)]
            ]) +
            '<div class="ah-format-grid">' + ASPECT_RATIOS.map(function (r) {
                var on = channelAspect(channel) === r[0];
                return button(esc, 'home-aspect', r[1], 'ah-btn ah-format-btn' + (on ? ' active' : ''),
                    'data-id="' + esc(cid) + '" data-ratio="' + esc(r[0]) + '" aria-pressed="' + (on ? 'true' : 'false') + '"', 'scan');
            }).join('') + '</div>' +
            '<p class="ah-hint">' + esc((ASPECT_RATIOS.filter(function (r) { return r[0] === channelAspect(channel); })[0] || ASPECT_RATIOS[0])[2]) + '</p>' +
            extra +
            '</section>';
    }

    /* ROUND 58: the saved-channel View is paged one stage at a time. This list
       is the single source of truth for the tab strip and for which
       [data-ah-sec] card is visible. Order/labels mirror the cards below. */
    var DETAIL_SECTIONS = [
        { key: 'research', label: '1. Research' },
        { key: 'transcripts', label: '2. Transcripts' },
        { key: 'niche', label: '3. Niche choice' },
        { key: 'template', label: '4. Script template' },
        { key: 'ideas', label: '5. Video ideas' },
        { key: 'metadata', label: '6. Metadata' },
        { key: 'thumbnail', label: '7. Thumbnail template' },
        { key: 'channel', label: '8. Channel draft' },
        { key: 'jobs', label: '9. Jobs' },
        { key: 'publishing', label: '10. Publishing' },
        { key: 'history', label: '11. Run history' },
        { key: 'daily', label: '12. Daily history' },
        { key: 'settings', label: '13. Settings' },
        { key: 'stages', label: '14. Run stages' }
    ];

    /* Every stage card stays in the DOM (existing tests query them); only the
       inactive ones get the hidden attribute, enforced by scoped CSS. */
    function stageCard(active, key, markup) {
        if (active === key) return str(markup);
        var html = str(markup);
        var attr = 'data-ah-sec="' + key + '"';
        // Phase cards carry data-ah-sec; the two utility cards below do not,
        // so they fall back to injecting hidden on the opening <section>.
        return html.indexOf(attr) >= 0
            ? html.replace(attr, attr + ' hidden')
            : html.replace(/^<section/, '<section hidden');
    }

    /* ---- Transcript Intelligence workspace (reference a-b-v4 tab 2) --------
       All rendering here is scoped to the Transcripts stage. Research markup,
       IPC and engine behaviour are deliberately untouched. */
    function trEngine() { return window.TranscriptIntelligence || null; }
    /* Single canonical status vocabulary, shared by the fallback metrics and
       every filter/select so `complete` / `ok` rows never disagree. */
    function trCanonicalStatus(t) {
        var raw = str(obj(t).status).toLowerCase().replace(/[_\s]+/g, '-');
        if (raw === 'ready' || raw === 'complete' || raw === 'ok') return 'ready';
        if (raw === 'derived') return 'derived';
        if (raw === 'rate-limited' || raw === 'ratelimited') return 'rate-limited';
        if (raw === 'unavailable') return 'unavailable';
        return raw || 'unavailable';
    }
    function trState(cid) {
        if (!ui.tr) ui.tr = { channelId: '', filter: 'all', sort: 'rank', query: '', compare: ['', ''], summary: null };
        if (ui.tr.channelId !== cid) {
            ui.tr.channelId = cid;
            ui.tr.filter = 'all';
            ui.tr.sort = 'rank';
            ui.tr.query = '';
            ui.tr.compare = ['', ''];
            ui.tr.summary = null;
        }
        return ui.tr;
    }
    function trMedian(values) {
        var a = arr(values).map(function (v) { return num(v); }).sort(function (x, y) { return x - y; });
        if (!a.length) return 0;
        var m = Math.floor(a.length / 2);
        return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
    }
    /* Fallback must be parity-complete: the cards still display these badges
       even when transcript-intelligence.js is absent, so zeroed placeholders
       would be false measured data. Mirrors Brain/Autopilot/insight_metrics.py. */
    function trFallbackMetrics(t, video, insights) {
        var status = trCanonicalStatus(t);
        var text = str(obj(t).text).replace(/\s+/g, ' ').trim().slice(0, 24000);
        var source = str(obj(t).source || 'yt-dlp subtitles');
        var blank = {
            wordCount: 0, wpm: 0, wpmDelta: 0, hook: '', hookOk: false, sentences: 0,
            avgSentence: 0, longestSentence: 0, questionsPer1000: 0, fillers: 0,
            openLoops: 0, pacingThirds: [0, 0, 0], repeatedRuns: [],
            preview: str(obj(t).error || 'Transcript unavailable').slice(0, 400),
            chars: 0, status: status, source: str(obj(t).source || 'yt-dlp (failed)')
        };
        if (status !== 'ready' || !text) return blank;
        var duration = num(obj(video).duration_seconds || obj(video).durationSeconds, 0);
        var target = num(obj(obj(insights).transcript_patterns).average_words_per_minute, 0);
        var wc = wordsOf(text);
        var wpm = duration > 0 ? Math.round(wc / (duration / 60) * 10) / 10 : 0;
        var sentences = (text.match(/[^.!?]+[.!?]+|[^.!?]+$/g) || [])
            .map(function (s) { return str(s).trim(); }).filter(Boolean);
        var lengths = sentences.map(function (s) { return wordsOf(s); })
            .filter(function (n) { return n > 0; }).slice(0, 5000);
        var thirds = [[], [], []];
        lengths.forEach(function (n, i) {
            thirds[Math.min(2, Math.floor(i / Math.max(1, lengths.length) * 3))].push(n);
        });
        var firstChars = Math.max(120, Math.floor(text.length * (30 / Math.max(60, duration || 600))));
        var hook = text.slice(0, Math.min(400, firstChars)) || text.slice(0, 400);
        var questions = (text.match(/\?/g) || []).length;
        var seen = {}, runs = [];
        var ws = text.toLowerCase().replace(/[^a-z0-9'\s]/g, ' ').split(/\s+/).filter(Boolean);
        for (var i = 0; i + 6 <= ws.length && runs.length < 8; i++) {
            var key = ws.slice(i, i + 6).join(' ');
            if (seen[key]) { if (runs.indexOf(key) < 0) runs.push(key); }
            else seen[key] = 1;
        }
        return {
            wordCount: wc,
            wpm: wpm,
            wpmDelta: target ? Math.round((wpm - target) * 10) / 10 : 0,
            source: source,
            hook: hook,
            hookOk: /^\s*(how|why|what|when|who|imagine|stop|never|secret|here's|did you know)\b/i.test(hook) ||
                hook.slice(0, 120).indexOf('?') >= 0 || wordsOf(hook) > 18,
            sentences: lengths.length,
            avgSentence: lengths.length ? Math.round((lengths.reduce(function (a, b) { return a + b; }, 0) /
                lengths.length) * 10) / 10 : 0,
            longestSentence: lengths.length ? Math.max.apply(null, lengths) : 0,
            questionsPer1000: wc ? Math.round(questions / wc * 1000 * 10) / 10 : 0,
            fillers: (text.match(/\b(um|uh|you know|basically|actually|sort of|kind of)\b/gi) || []).length,
            openLoops: (text.match(/\b(but first|stay tuned|coming up|in a moment|wait until|here's the thing|the secret is)\b/gi) || []).length,
            pacingThirds: thirds.map(function (x) {
                return x.length ? Math.round((x.reduce(function (a, b) { return a + b; }, 0) / x.length) * 10) / 10 : 0;
            }),
            repeatedRuns: runs,
            preview: text.slice(0, 400),
            chars: text.length,
            status: status
        };
    }
    function trCompute(channel, research, insights, tr) {
        var TIx = trEngine();
        var videos = arr(obj(research).videos);
        var list = arr(channel && channel.transcripts).length ? arr(channel.transcripts) : arr(research.transcripts);
        var chosen = (channel && (channel.selectedTranscripts || channel.selected_transcripts)) || [];
        if (!TIx) {
            var vmapF = {};
            videos.forEach(function (v) { vmapF[str(obj(v).id || obj(v).video_id)] = v; });
            var rowsF = list.map(function (t, i) {
                var rawId = str(obj(t).videoId || obj(t).video_id || obj(t).id).replace(/^tr-/, '');
                var m = trFallbackMetrics(t, vmapF[rawId], insights);
                return {
                    id: str(obj(t).id || obj(t).videoId || obj(t).video_id), videoId: rawId,
                    title: str(obj(t).title || 'Untitled'), text: str(obj(t).text), status: m.status,
                    source: str(obj(t).source || m.source), error: str(obj(t).error), rank: i + 1,
                    words: m.wordCount, wpm: m.wpm,
                    views: num(obj(vmapF[rawId]).view_count || obj(vmapF[rawId]).views, 0),
                    durationSeconds: num(obj(vmapF[rawId]).duration_seconds || obj(vmapF[rawId]).durationSeconds, 0),
                    metrics: m,
                    selected: arr(chosen).some(function (x) { return str(x) === rawId || str(x) === str(obj(t).id); })
                };
            });
            // KPIs must describe the same computed metrics the cards show.
            var fbReady = rowsF.filter(function (r) { return r.status === 'ready' && r.words > 0; });
            var fbHooks = fbReady.filter(function (r) { return !!r.metrics.hookOk; }).map(function (r) {
                return str(r.metrics.hook).trim().split(/\s+/).slice(0, 3).join(' ').toLowerCase();
            });
            var fbByVideo = {};
            rowsF.forEach(function (r) {
                fbByVideo[r.videoId] = r.metrics;
                fbByVideo[r.id] = r.metrics;
            });
            var filterF = tr.filter, queryF = str(tr.query).trim().toLowerCase();
            rowsF = rowsF.filter(function (r) {
                if (queryF && r.title.toLowerCase().indexOf(queryF) < 0 && r.text.toLowerCase().indexOf(queryF) < 0) return false;
                if (filterF === 'all') return true;
                if (filterF === 'selected') return r.selected;
                return r.status === filterF;
            });
            rowsF.sort(function (a, b) {
                if (tr.sort === 'words') return b.words - a.words;
                if (tr.sort === 'wpm') return b.wpm - a.wpm;
                if (tr.sort === 'views') return b.views - a.views;
                return a.rank - b.rank;
            });
            var speechF = obj(obj(insights).transcript_patterns);
            return {
                list: list, videos: videos, rows: rowsF.slice(0, 500),
                summary: {
                    ready: fbReady.length,
                    total: list.length,
                    coverage: videos.length ? Math.round(fbReady.length / videos.length * 100) : 0,
                    medianWpm: Math.round(trMedian(fbReady.map(function (r) { return r.wpm; })) * 10) / 10,
                    targetWpm: num(speechF.average_words_per_minute, 0),
                    wordsTarget: num(obj(insights).word_target, 0),
                    hooksOk: fbHooks.length,
                    hookDiversity: fbHooks.filter(function (h, i) { return !!h && fbHooks.indexOf(h) === i; }).length,
                    measured: num(speechF.transcripts_measured, 0) || fbReady.length,
                    metricsByVideo: fbByVideo
                }
            };
        }
        var s = TIx.summary(list, videos, insights);
        var rows = TIx.transcriptRows(list, {
            videos: videos, filter: tr.filter, sort: tr.sort, query: tr.query,
            selectedIds: chosen, metricsByVideo: s.metricsByVideo,
            benchmarkWpm: s.targetWpm
        });
        return { list: list, videos: videos, rows: rows, summary: s };
    }
    function trHtml(esc, value) {
        var TIx = trEngine();
        return TIx ? TIx.highlight(str(value), ui.tr.query) : esc(str(value));
    }
    function trBadge(esc, label, cls) {
        return '<span class="ah-ti-badge' + (cls ? ' ' + cls : '') + '">' + esc(label) + '</span>';
    }
    function trCardHtml(esc, row, tr) {
        var m = row.metrics || {};
        var status = transcriptStatus({ status: row.status });
        var tid = str(row.id || row.videoId);
        var open = !!ui.openTranscripts[tid];
        var text = str(row.text || '');
        var raw = str(row.text || row.error || '');
        var delta = num(m.wpmDelta, 0);
        var ready = row.status === 'ready';
        // Reference apTranscriptCards: non-ready rows show only source + the
        // failure reason. Never present zeroed metrics as if measured.
        var badges = ready ? [
            trBadge(esc, row.source || 'transcript', 'ah-ti-badge-source'),
            trBadge(esc, (num(m.wpm, 0) ? m.wpm + ' WPM' : 'WPM n/a') +
                (delta ? ' (' + (delta > 0 ? '+' : '') + delta + ' vs target)' : ''),
                Math.abs(delta) > 25 ? 'ah-ti-badge-warn' : ''),
            trBadge(esc, m.hookOk ? 'first 30s is a hook' : 'needs a stronger hook',
                m.hookOk ? 'ah-ti-badge-good' : 'ah-ti-badge-warn'),
            trBadge(esc, (m.wordCount || 0) + ' words'),
            trBadge(esc, (row.durationSeconds ? Math.round(row.durationSeconds / 60 * 10) / 10 : 0) + ' min'),
            trBadge(esc, (row.views ? compactCount(row.views) : '0') + ' views'),
            trBadge(esc, (m.avgSentence || 0) + ' words/sentence'),
            trBadge(esc, 'longest ' + (m.longestSentence || 0)),
            trBadge(esc, (m.questionsPer1000 || 0) + ' Q/1k'),
            trBadge(esc, (m.fillers || 0) + ' fillers'),
            trBadge(esc, (m.openLoops || 0) + ' open loops'),
            arr(m.repeatedRuns).length ? trBadge(esc, 'repeated runs: ' + arr(m.repeatedRuns).length) : ''
        ].join('') : [
            trBadge(esc, row.source || 'yt-dlp (failed)', 'ah-ti-badge-source'),
            trBadge(esc, row.error || (row.status === 'derived'
                ? 'Built from channel metadata, not captions.' : 'No subtitles available'), 'ah-ti-badge-warn')
        ].join('');
        var primary = row.status === 'ready'
            ? button(esc, row.selected ? 'home-tr-exclude' : 'home-tr-use',
                row.selected ? 'Exclude from analysis' : 'Use as reference',
                'ah-btn ah-btn-secondary ah-btn-sm', 'data-tid="' + esc(tid) + '"')
            // The engine only exposes research-only refresh; never promise a
            // per-caption retry that would re-download just this one video.
            : button(esc, 'home-tr-retry', 'Retry research', 'ah-btn ah-btn-secondary ah-btn-sm',
                'data-tid="' + esc(tid) + '"', 'rotate-cw');
        var detail = row.status === 'ready' && text
            ? '<details class="ah-ti-details"' + (open ? ' open' : '') + ' data-tid="' + esc(tid) + '">' +
              '<summary class="ah-chip">Full text &amp; search</summary>' +
              '<div class="ah-ti-full">' + trHtml(esc, text) + '</div></details>'
            : '';
        return '<article class="ah-transcript-item ah-ti-card" data-state="' + esc(row.status) +
            '" data-tid="' + esc(tid) + '" data-vid="' + esc(row.videoId) + '">' +
            '<div class="ah-transcript-head ah-ti-card-head">' + chip(esc, status.label, status.cls) +
            '<strong>#' + row.rank + ' — ' + esc(row.title) + '</strong></div>' +
            '<div class="ah-ti-badges">' + badges + '</div>' +
            '<p class="ah-transcript-text ah-ti-preview">' + trHtml(esc, raw.slice(0, 400)) + '</p>' +
            detail +
            '<div class="ah-ti-actions">' +
            button(esc, 'home-tr-copy', 'Copy', 'ah-btn ah-btn-ghost ah-btn-sm', 'data-tid="' + esc(tid) + '"', 'copy') +
            button(esc, 'home-tr-download', 'Download .txt', 'ah-btn ah-btn-ghost ah-btn-sm',
                'data-tid="' + esc(tid) + '"', 'download') + primary + '</div></article>';
    }
    function trCardsHtml(esc, computed, tr) {
        if (!computed.rows.length) {
            return '<div class="ah-empty-inline">No transcripts match this filter or search.</div>';
        }
        return computed.rows.map(function (row) { return trCardHtml(esc, row, tr); }).join('');
    }
    function trKpiHtml(esc, s) {
        var items = [
            ['Coverage of top videos', (s.coverage || 0) + '%'],
            ['Median WPM', String(s.medianWpm || 0)],
            ['Channel target', String(s.targetWpm || 0)],
            ['Words to aim for', String(s.wordsTarget || 0)],
            ['Hooks that work', String(s.hooksOk || 0)],
            ['Hook diversity', String(s.hookDiversity || 0)]
        ];
        return '<div class="ah-ti-kpis">' + items.map(function (x) {
            return '<div class="ah-ti-kpi"><small>' + esc(x[0]) + '</small><strong>' + esc(x[1]) + '</strong></div>';
        }).join('') + '</div>';
    }
    function trToolbarHtml(esc, tr) {
        var filters = [['all', 'All'], ['ready', 'Ready'], ['derived', 'Derived'],
            ['rate-limited', 'Rate limited'], ['unavailable', 'Unavailable'], ['selected', 'Selected']];
        return '<div class="ah-ti-toolbar">' +
            '<div class="ah-ti-chips">' + filters.map(function (f) {
                var on = tr.filter === f[0];
                return '<button type="button" class="ah-chip ah-ti-chip' + (on ? ' is-active' : '') +
                    '" aria-pressed="' + (on ? 'true' : 'false') + '" data-ap2-action="home-tr-filter" data-value="' +
                    esc(f[0]) + '">' + esc(f[1]) + '</button>';
            }).join('') + '</div>' +
            '<select class="ah-ti-select" aria-label="Sort transcripts" data-ap2-action="home-tr-sort">' +
            [['rank', 'Rank'], ['words', 'Words'], ['wpm', 'WPM'], ['views', 'Views']].map(function (o) {
                return '<option value="' + o[0] + '"' + (tr.sort === o[0] ? ' selected' : '') + '>' + esc(o[1]) + '</option>';
            }).join('') + '</select>' +
            '<input class="ah-ti-search" id="ap2-home-transcript-search" type="search" data-ap2-local="1" ' +
            'placeholder="Search all transcript text…" aria-label="Search all transcript text" value="' + esc(tr.query) + '" />' +
            '</div>';
    }
    function trHooksHtml(esc, computed) {
        var TIx = trEngine();
        var ready = computed.rows.filter(function (r) { return r.status === 'ready'; }).slice(0, 12);
        if (!ready.length) return '<div class="ah-empty-inline">No ready transcripts yet.</div>';
        return ready.map(function (r) {
            var m = r.metrics || {};
            var spark = TIx ? TIx.pacingSparkline(m.pacingThirds) : '';
            return '<div class="ah-ti-hook"><strong>' + esc(r.title) + '</strong>' +
                '<p>' + esc(str(m.hook || '').slice(0, 220)) + '</p>' +
                '<span class="ah-ti-spark">' + spark + '</span></div>';
        }).join('');
    }
    /* Minimal compare used only when transcript-intelligence.js is missing.
       Keeps the control functional instead of leaving a permanent empty state. */
    function trFallbackCompare(a, b, vmap) {
        function bag(s) {
            var out = {};
            str(s).toLowerCase().replace(/[^a-z0-9'\s]/g, ' ').split(/\s+/).forEach(function (w) {
                if (w.length > 3) out[w] = 1;
            });
            return out;
        }
        var A = bag(obj(a).text), B = bag(obj(b).text), keys = Object.keys(A), hit = 0;
        keys.forEach(function (k) { if (B[k]) hit++; });
        var wa = wordsOf(obj(a).text), wb = wordsOf(obj(b).text);
        function wpm(t, count) {
            var id = str(obj(t).videoId || obj(t).video_id || obj(t).id).replace(/^tr-/, '');
            var v = obj(vmap[id]);
            var d = num(v.duration_seconds || v.durationSeconds, 0);
            return d > 0 ? Math.round(count / (d / 60) * 10) / 10 : 0;
        }
        function runCount(text) {
            var ws = str(text).toLowerCase().replace(/[^a-z0-9'\s]/g, ' ').split(/\s+/).filter(Boolean);
            var seen = {}, out = [];
            for (var i = 0; i + 8 <= ws.length; i++) {
                var key = ws.slice(i, i + 8).join(' ');
                if (seen[key]) { if (out.indexOf(key) < 0) out.push(key); }
                else seen[key] = 1;
                if (out.length >= 8) break;
            }
            return out.length;
        }
        return {
            percent: keys.length ? Math.round(hit / keys.length * 100) : 0,
            wpmDelta: Math.round(wpm(a, wa) - wpm(b, wb)),
            wordsDelta: wa - wb,
            repeated8: runCount(str(obj(a).text) + ' ' + str(obj(b).text))
        };
    }
    function trCompareHtml(esc, computed) {
        var ready = computed.list.filter(function (t) { return trCanonicalStatus(t) === 'ready'; });
        var options = function (side) {
            return '<select class="ah-ti-select" aria-label="Pick transcript ' + (side ? 'B' : 'A') +
                '" data-ap2-action="home-tr-compare" data-side="' + side + '">' +
                '<option value="">Pick transcript ' + (side ? 'B' : 'A') + '</option>' +
                ready.map(function (t) {
                    var id = str(obj(t).id || obj(t).videoId || obj(t).video_id);
                    return '<option value="' + esc(id) + '"' + (ui.tr.compare[side] === id ? ' selected' : '') +
                        '>' + esc(str(obj(t).title || '').slice(0, 50)) + '</option>';
                }).join('') + '</select>';
        };
        var a = computed.list.filter(function (t) {
            return str(obj(t).id || obj(t).videoId || obj(t).video_id) === ui.tr.compare[0];
        })[0];
        var b = computed.list.filter(function (t) {
            return str(obj(t).id || obj(t).videoId || obj(t).video_id) === ui.tr.compare[1];
        })[0];
        var TIx = trEngine();
        function vidOf(t) {
            return TIx && TIx.videoIdOf ? TIx.videoIdOf(t)
                : str(obj(t).videoId || obj(t).video_id || obj(t).id).replace(/^tr-/, '');
        }
        var box = '<div class="ah-empty-inline">Pick two ready transcripts to compare.</div>';
        if (a && b) {
            var vmap = {};
            computed.videos.forEach(function (v) {
                vmap[str(obj(v).id || obj(v).video_id)] = obj(v);
            });
            var c = TIx ? TIx.compare(a, b, {
                durationA: num(obj(vmap[vidOf(a)]).duration_seconds || obj(vmap[vidOf(a)]).durationSeconds, 0),
                durationB: num(obj(vmap[vidOf(b)]).duration_seconds || obj(vmap[vidOf(b)]).durationSeconds, 0)
            }) : trFallbackCompare(a, b, vmap);
            box = '<div class="ah-ti-compare-grid">' +
                '<div class="ah-ti-compare-stats">' +
                '<span>Shared vocabulary % <strong>' + c.percent + '%</strong></span>' +
                '<span>WPM delta <strong>' + c.wpmDelta + '</strong></span>' +
                '<span>Words delta <strong>' + c.wordsDelta + '</strong></span>' +
                '<span>Repeated 8-word runs <strong>' + c.repeated8 + '</strong></span></div>' +
                '<p class="ah-ti-note ' + (c.percent > 60 ? 'is-warn' : 'is-good') + '">' +
                esc(c.percent > 60
                    ? '⚠ High overlap — these two scripts may feel derivative of each other.'
                    : 'Vocabulary overlap looks healthy — the two angles read differently.') + '</p></div>';
        }
        return '<div class="ah-ti-toolbar">' + options(0) + options(1) + '</div>' + box;
    }
    function trTranscriptsSection(esc, cid, channel, research, insights) {
        var tr = trState(cid);
        var computed = trCompute(channel, research, insights, tr);
        tr.summary = computed.summary;
        var s = computed.summary;
        var head = '<div class="ah-subhead"><h3 class="ah-section-title">Transcript Intelligence Workspace</h3>' +
            chip(esc, (s.ready || 0) + ' / ' + (s.total || 0) + ' ready', 'ah-chip-status') + '</div>' +
            '<p class="ah-ti-lead">Metrics are computed locally from the saved captions — ' +
            'the browser only formats. All transcript text is escaped before display.</p>';
        if (!computed.list.length) {
            return '<section class="ah-card ah-sec ah-sec-transcripts" data-ah-sec="transcripts">' + head +
                '<div class="ah-empty-inline">Research this channel to collect transcripts. Then each one gets a source, ' +
                'word count, WPM, hook verdict, pacing profile and searchable full text.</div>' +
                notGenerated(esc, cid) + '</section>';
        }
        return '<section class="ah-card ah-sec ah-sec-transcripts" data-ah-sec="transcripts">' + head +
            trKpiHtml(esc, s) +
            trToolbarHtml(esc, tr) +
            '<div class="ah-ti-actions ah-ti-top-actions">' +
            button(esc, 'home-tr-select-top', 'Select top 3', 'ah-btn ah-btn-secondary ah-btn-sm', '', 'list-checks') +
            button(esc, 'channels-research', 'Refresh research', 'ah-btn ah-btn-ghost ah-btn-sm',
                'data-id="' + esc(cid) + '" data-force="true"', 'refresh-cw') +
            button(esc, 'home-tr-csv', 'Report CSV', 'ah-btn ah-btn-ghost ah-btn-sm', '', 'file-down') +
            button(esc, 'home-tr-bundle', 'All .txt', 'ah-btn ah-btn-ghost ah-btn-sm', '', 'download') +
            '</div>' +
            '<div id="ap2-home-transcript-list" class="ah-ti-list">' + trCardsHtml(esc, computed, tr) + '</div>' +
            '<div class="ah-ti-panel"><h4 class="ah-ti-panel-title">🪝 Hooks &amp; pacing</h4>' +
            '<p class="ah-ti-lead">The first 30 seconds of each transcript, plus where the script slows down ' +
            '(words per sentence across thirds).</p>' +
            '<div id="ap2-home-tr-hooks">' + trHooksHtml(esc, computed) + '</div></div>' +
            '<div class="ah-ti-panel"><h4 class="ah-ti-panel-title">🔍 Compare two transcripts</h4>' +
            '<p class="ah-ti-lead">Shared vocabulary, WPM delta and repeated 8-word overlap — ' +
            'a derivative-risk signal before a script is written.</p>' +
            '<div id="ap2-home-tr-compare">' + trCompareHtml(esc, computed) + '</div></div>' +
            '</section>';
    }
    function trActiveChannel() {
        return findChannel(ui.lastState || {}, ui.selectedId) || null;
    }
    function trRepaint(helpers) {
        var root = typeof document !== 'undefined' ? (document.getElementById('ap2-root') || document) : null;
        var box = root && root.querySelector ? root.querySelector('#ap2-home-transcript-list') : null;
        var channel = trActiveChannel();
        if (!box || !channel) { if (helpers && helpers.refresh) helpers.refresh(); return; }
        var research = researchOf(channel);
        var tr = trState(str(channel.id));
        var computed = trCompute(channel, research, obj(research.insights), tr);
        tr.summary = computed.summary;
        box.innerHTML = trCardsHtml(escOf(helpers), computed, tr);
        var chips = root.querySelectorAll('[data-ap2-action="home-tr-filter"]');
        Array.prototype.forEach.call(chips, function (el) {
            var on = el.getAttribute('data-value') === tr.filter;
            el.classList.toggle('is-active', on);
            el.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
        var hooksBox = root.querySelector('#ap2-home-tr-hooks');
        if (hooksBox) hooksBox.innerHTML = trHooksHtml(escOf(helpers), computed);
        var compareBox = root.querySelector('#ap2-home-tr-compare');
        if (compareBox) compareBox.innerHTML = trCompareHtml(escOf(helpers), computed);
    }
    function trFindRow(tid) {
        var channel = trActiveChannel();
        if (!channel) return null;
        var research = researchOf(channel);
        var list = arr(channel.transcripts).length ? arr(channel.transcripts) : arr(research.transcripts);
        var id = str(tid);
        return list.filter(function (t) {
            return str(obj(t).id || obj(t).videoId || obj(t).video_id) === id ||
                str(obj(t).videoId || obj(t).video_id) === id;
        })[0] || null;
    }
    function trDownload(helpers, filename, text, mime) {
        try {
            var blob = new Blob([str(text)], { type: mime || 'text/plain;charset=utf-8' });
            var url = URL.createObjectURL(blob);
            var a = document.createElement('a');
            a.href = url;
            a.download = str(filename);
            document.body.appendChild(a);
            a.click();
            a.remove();
            setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
            if (helpers && helpers.toast) helpers.toast.success('Transcript download started.');
        } catch (e) {
            if (helpers && helpers.toast) helpers.toast.error('Could not download the transcript.');
        }
    }
    /* Header and RFC-4180 quoting must match transcript-intelligence.js even
       when the module is absent; a bare comma list is not a usable report. */
    function trFallbackCsv(list, videos, metricsByVideo, insights) {
        var map = obj(metricsByVideo), vmap = {};
        arr(videos).forEach(function (v) {
            var vv = obj(v), k = str(vv.id || vv.video_id || '');
            if (k) vmap[k] = vv;
        });
        function cell(value) {
            var s = str(value);
            return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
        }
        var lines = [['rank', 'video_id', 'title', 'status', 'source', 'words', 'wpm', 'wpm_delta',
            'sentences', 'avg_sentence', 'longest_sentence', 'questions_per_1000', 'fillers',
            'open_loops', 'hook_ok', 'views', 'duration_seconds'].join(',')];
        arr(list).forEach(function (t, i) {
            var tt = obj(t), id = str(obj(t).videoId || obj(t).video_id || obj(t).id).replace(/^tr-/, '');
            var v = obj(vmap[id]);
            var m = map[id] || map[str(tt.id)] || trFallbackMetrics(t, v, insights);
            lines.push([
                i + 1, id, tt.title, m.status, m.source, m.wordCount, m.wpm, m.wpmDelta,
                m.sentences, m.avgSentence, m.longestSentence, m.questionsPer1000, m.fillers,
                m.openLoops, m.hookOk ? 'yes' : 'no', v.view_count || v.views || '',
                v.duration_seconds || v.durationSeconds || ''
            ].map(cell).join(','));
        });
        return lines.join('\r\n');
    }
    function trLegacyCopy(value) {
        var ta = document.createElement('textarea');
        ta.value = value;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        var okCopy = false;
        try { okCopy = document.execCommand('copy'); } catch (_) {}
        ta.remove();
        return okCopy;
    }
    function trCopy(helpers, text) {
        var value = str(text);
        var done = function () { if (helpers && helpers.toast) helpers.toast.success('Transcript copied'); };
        var fail = function () { if (helpers && helpers.toast) helpers.toast.error('Could not copy the transcript.'); };
        if (!value) {
            if (helpers && helpers.toast) helpers.toast.info('Nothing to copy');
            return;
        }
        var nav = typeof navigator === 'undefined' ? null : navigator;
        if (nav && nav.clipboard && nav.clipboard.writeText && window.isSecureContext !== false) {
            nav.clipboard.writeText(value).then(done, function () {
                if (trLegacyCopy(value)) done(); else fail();
            });
        } else if (trLegacyCopy(value)) done();
        else fail();
    }
    async function trSaveSelection(helpers, ids, use) {
        var channel = trActiveChannel();
        if (!channel) return;
        // The engine applies `use` to every id in `transcriptIds` (adds when
        // true, deletes when false). Send only the affected ids and the real
        // flag; rebuilding the full set with use:true can never exclude.
        var res = await act(helpers, 'transcripts-select', {
            id: str(channel.id), transcriptIds: arr(ids).map(str), use: !!use
        });
        if (!ok(res)) { if (helpers.toast) helpers.toast.error('Could not save transcript selection.'); return; }
        if (helpers.toast) helpers.toast.success(use ? 'Transcript added to analysis.' : 'Transcript removed from analysis.');
        helpers.refresh();
    }

    /* ROUND 56: the View screen. One card per Analyze phase so a saved channel
       shows everything the chain produced without jumping to a workspace tab:
       research, transcripts, script template, ideas, metadata, thumbnail
       template, channel draft and the eight stage rows. */
    /* ---- ROUND 59: reference-parity Research phase (research only) -------- */
    var MODES59 = ['count', 'avg', 'median', 'perday', 'persub', 'engagement', 'shrunk'];
    // The app shell uses its own dark surface tokens; pass them to the pure
    // SVG helpers so labels stay readable there. The module's default palette
    // remains light for any other host.
    var R59_SVG_COLORS = {
        grid: '#2a2d34', empty: '#17191d', text: '#EDEFF2', muted: '#A3A8B1',
        accent: '#BEFF00', accentSoft: '#5e6b18', track: '#1c1e23', area: 'rgba(190,255,0,.13)'
    };
    function r59I() {
        var x = window.AP2 && window.AP2.researchInsights;
        return x && typeof x.slotMatrix === 'function' ? x : null;
    }
    function r59Num(v, d) { var n = Number(v); return isFinite(n) ? n : (d || 0); }
    function r59Fmt(v) {
        if (v === null || v === undefined || v === '') return 'not supplied';
        var n = r59Num(v, NaN);
        if (!isFinite(n)) return 'not supplied';
        if (Math.abs(n) >= 1000000) return (n / 1000000).toFixed(1) + 'M';
        if (Math.abs(n) >= 1000) return (n / 1000).toFixed(1) + 'K';
        return String(Math.round(n));
    }
    function r59Metric(v) { return (v === null || v === undefined || v === '') ? null : r59Num(v, NaN); }
    function r59Https(value) {
        var s = str(value).trim();
        if (!s || /\s/.test(s)) return '';
        try { return new URL(s).protocol === 'https:' ? s : ''; } catch (_) { return ''; }
    }
    function r59VideoUrl(video) {
        var direct = r59Https(obj(video).url || obj(video).videoUrl);
        if (direct) return direct;
        var id = str(obj(video).id || obj(video).videoId).replace(/^tr-/, '');
        return /^[A-Za-z0-9_-]{11}$/.test(id) ? 'https://www.youtube.com/watch?v=' + id : '';
    }
    function r59Copy(value) {
        var text = str(value);
        if (navigator && navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text).catch(function () {});
        }
    }
    function r59Download(filename, text, mime) {
        try {
            var blob = new Blob([str(text)], { type: mime || 'text/plain;charset=utf-8' });
            var url = (window.URL || window.webkitURL).createObjectURL(blob);
            var a = document.createElement('a');
            a.href = url; a.download = str(filename || 'export.txt'); a.style.display = 'none';
            document.body.appendChild(a); a.click(); document.body.removeChild(a);
            setTimeout(function () { (window.URL || window.webkitURL).revokeObjectURL(url); }, 1000);
        } catch (_) {}
    }
    function r59SafeCell(value) {
        var s = (value === null || value === undefined) ? '' : str(value);
        if (/^[=+\-@]/.test(s)) s = "'" + s;
        return s;
    }
    function r59Csv(rows) {
        var I = r59I();
        var safe = arr(rows).map(function (row) { return arr(row).map(r59SafeCell); });
        return I && typeof I.csv === 'function' ? I.csv(safe)
            : safe.map(function (row) { return row.join(','); }).join('\r\n');
    }
    function r59FilePart(value) {
        return str(value || 'channel').replace(/[^A-Za-z0-9_-]+/g, '_').slice(0, 60) || 'channel';
    }
    function r59Fold(esc, key, title, body, count) {
        var open = !!ui.researchFolds[key];
        return '<details class="ahr-fold"' + (open ? ' open' : '') + ' data-ahr-fold="' + esc(key) + '">' +
            '<summary class="ahr-fold-sum"><span>' + esc(title) + '</span>' +
            (count !== undefined && count !== null && count !== '' ? '<span class="ah-chip">' + esc(count) + '</span>' : '') +
            '</summary><div class="ahr-fold-body">' + body + '</div></details>';
    }
    function r59Age(research, channel) {
        var stamp = str(obj(research).at || obj(research).analysisAt || obj(channel).researchedAt);
        if (!stamp) return 'not researched yet';
        var t = Date.parse(stamp);
        if (!isFinite(t)) return 'not researched yet';
        var days = Math.max(0, Math.floor((Date.now() - t) / 86400000));
        if (days === 0) return 'researched today';
        if (days === 1) return 'researched yesterday';
        return 'researched ' + days + ' days ago';
    }
    function r59TimetableOf(research) {
        var rows = arr(obj(research).timetable || obj(research).schedule_patterns_timetable);
        if (rows.length) return rows;
        var days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
        return arr(obj(research).videos).filter(function (v) { return !!str(obj(v).publishedAt); })
            .map(function (v) {
                var t = Date.parse(str(obj(v).publishedAt));
                if (!isFinite(t)) return null;
                var d = new Date(t + 5 * 3600000);
                return {
                    videoId: str(obj(v).id), title: str(obj(v).title), weekday: days[d.getUTCDay()],
                    date: d.toISOString().slice(0, 10),
                    time: String(d.getUTCHours()).padStart(2, '0') + ':' + String(d.getUTCMinutes()).padStart(2, '0'),
                    gapHours: null
                };
            }).filter(Boolean).sort(function (a, b) { return (a.date + a.time).localeCompare(b.date + b.time); });
    }
    function r59Metrics(esc, channel, research, insights, videos, transcripts) {
        var I = r59I();
        var timetable = r59TimetableOf(research);
        var matrix = I ? I.slotMatrix(timetable, videos, {
            subscribers: r59Num(obj(obj(research).channel).subscriberCount, 0)
        }) : null;
        var best = matrix && I ? I.bestSlot(matrix, { minSamples: 2 }) : null;
        var ready = transcripts.filter(function (t) { return str(obj(t).status) === 'ready'; }).length;
        var avg = r59Metric(obj(insights).averageViews);
        var conf = r59Metric(obj(insights).confidence);
        var items = [
            ['Videos studied', String(videos.length)],
            ['Transcripts ready', ready + ' / ' + transcripts.length],
            ['Avg views', avg === null ? 'not supplied' : r59Fmt(avg)],
            ['Confidence', conf === null ? 'not supplied' : Math.round(conf) + '%'],
            ['Best upload slot', best && best.ok ? esc(best.label) + ' PKT' : 'not enough data'],
            ['Snapshot', dateText(obj(research).at || obj(research).analysisAt || obj(channel).researchedAt)]
        ];
        return '<div class="ahr-metrics">' + items.map(function (x) {
            return '<div class="ahr-metric"><small>' + esc(x[0]) + '</small><strong>' + x[1] + '</strong></div>';
        }).join('') + '</div>';
    }
    function r59SourceRow(esc, channel, research) {
        var raw = str(channel.url || channel.source || obj(research).source);
        var href = r59Https(raw);
        var label = href ? '<a href="' + esc(href) + '" target="_blank" rel="noopener">' + esc(raw) + '</a>'
            : '<span>' + esc(raw || 'No source URL saved for this channel.') + '</span>';
        return '<div class="ahr-source"><span class="ahr-source-label">YouTube channel</span>' + label +
            (raw ? button(esc, 'home-research-copy-source', 'Copy URL', 'ah-btn ah-btn-ghost ah-btn-sm',
                'data-value="' + esc(raw) + '"', 'copy') : '') + '</div>';
    }
    function r59Ranking(esc, channel, research) {
        var videos = arr(obj(research).rankedVideos || obj(research).ranked_videos || obj(research).videos);
        if (!videos.length) return '<div class="ah-empty-inline">No videos yet.</div>';
        var pinned = arr(obj(research).pinnedVideoIds || obj(research).pinned_video_ids).map(String);
        var excluded = arr(obj(research).excludedVideoIds || obj(research).excluded_video_ids).map(String);
        var notes = obj(obj(research).researchNotes || obj(research).research_notes);
        return '<div class="ahr-table-scroll"><table class="ahr-table"><thead><tr>' +
            '<th scope="col">#</th><th scope="col">Video</th><th scope="col">Views</th>' +
            '<th scope="col">Published</th><th scope="col">Source</th><th scope="col">Research</th></tr></thead><tbody>' +
            videos.slice(0, 30).map(function (v, i) {
                var id = str(obj(v).id);
                var href = r59VideoUrl(v);
                var views = r59Metric(obj(v).views !== undefined ? obj(v).views : obj(v).view_count);
                var note = str(notes[id]);
                return '<tr data-ahr-video="' + esc(id) + '">' +
                    '<td>#' + esc(obj(v).rank || i + 1) + '</td>' +
                    '<td>' + (href ? '<a href="' + esc(href) + '" target="_blank" rel="noopener">' + esc(str(obj(v).title)) + '</a>'
                        : esc(str(obj(v).title) || 'Untitled')) + '</td>' +
                    '<td>' + esc(r59Fmt(views)) + '</td>' +
                    '<td>' + esc(dateText(obj(v).publishedAt || obj(v).published_at)) + '</td>' +
                    '<td>' + (href ? '<a href="' + esc(href) + '" target="_blank" rel="noopener">Open</a>' : '—') + '</td>' +
                    '<td><div class="ahr-row-actions">' +
                    button(esc, 'home-research-video', pinned.indexOf(id) >= 0 ? 'Pinned' : 'Pin',
                        'ah-btn ah-btn-ghost ah-btn-sm' + (pinned.indexOf(id) >= 0 ? ' is-active' : ''),
                        'data-video-id="' + esc(id) + '" data-pinned="' + (pinned.indexOf(id) < 0 ? 'true' : 'false') + '"') +
                    button(esc, 'home-research-video', excluded.indexOf(id) >= 0 ? 'Excluded' : 'Exclude',
                        'ah-btn ah-btn-ghost ah-btn-sm' + (excluded.indexOf(id) >= 0 ? ' is-active' : ''),
                        'data-video-id="' + esc(id) + '" data-excluded="' + (excluded.indexOf(id) < 0 ? 'true' : 'false') + '"') +
                    button(esc, 'home-research-note', note ? 'Edit note' : 'Note',
                        'ah-btn ah-btn-ghost ah-btn-sm', 'data-video-id="' + esc(id) + '" data-note="' + esc(note) + '"') +
                    (note ? '<span class="ahr-note">' + esc(note) + '</span>' : '') +
                    '</div></td></tr>';
            }).join('') + '</tbody></table></div>' +
            (videos.length > 30 ? '<p class="ahr-note">Showing 30 of ' + videos.length + ' saved videos.</p>' : '');
    }
    function r59Timetable(esc, research) {
        var rows = r59TimetableOf(research);
        if (!rows.length) return '<div class="ah-empty-inline">No timetable yet.</div>';
        return '<div class="ahr-table-scroll"><table class="ahr-table"><thead><tr>' +
            '<th scope="col">Video</th><th scope="col">Date &amp; time</th><th scope="col">Day</th>' +
            '<th scope="col">Gap since last upload</th></tr></thead><tbody>' +
            rows.slice().reverse().slice(0, 40).map(function (row) {
                var gap = row.gapHours === undefined ? row.gap_hours : row.gapHours;
                return '<tr><td>' + esc(row.title) + '</td><td>' + esc(row.date + ' ' + row.time) + ' PKT</td>' +
                    '<td>' + esc(row.weekday) + '</td><td>' +
                    esc(gap === null || gap === undefined ? 'first upload' : Math.round(r59Num(gap) * 10) / 10 + ' h') +
                    '</td></tr>';
            }).join('') + '</tbody></table></div>';
    }
    function r59Pattern(esc, research) {
        var p = obj(obj(research).schedulePatterns || obj(research).schedule_patterns);
        var days = arr(p.commonWeekdays || p.common_weekdays);
        var hours = arr(p.commonHours || p.common_hours);
        var gap = r59Metric(p.averageGapHours !== undefined ? p.averageGapHours : p.average_gap_hours);
        return '<div class="ahr-kv"><div><span>Common days</span><strong>' +
            esc(days.map(function (x) { return str(arr(x)[0]) + ' ×' + r59Num(arr(x)[1], 0); }).join(', ') || 'not enough data') +
            '</strong></div><div><span>Common hours</span><strong>' +
            esc(hours.map(function (x) { return str(arr(x)[0]) + ':00 ×' + r59Num(arr(x)[1], 0); }).join(', ') || '—') +
            '</strong></div><div><span>Average gap</span><strong>' +
            esc(gap === null ? 'not enough data' : gap + ' hours') + '</strong></div></div>';
    }
    function r59Insights(esc, channel, research, insights) {
        var f = obj(research.insights && typeof research.insights === 'object' ? research.insights : insights);
        var topics = arr(f.topic_map || f.knownTopics || research.topics);
        var groups = arr(obj(f.title_performance).groups || f.titlePatterns);
        var outliers = arr(f.outliers);
        var warnings = arr(f.warnings);
        var rows = [
            ['Research age', r59Age(research, channel)],
            ['Videos studied', String(arr(research.videos).length)],
            ['Average views', r59Fmt(r59Metric(f.average_views !== undefined ? f.average_views : f.averageViews))],
            ['Average likes', r59Fmt(r59Metric(f.average_likes))],
            ['Average comments', r59Fmt(r59Metric(f.average_comments))],
            ['Typical length', str(f.typical_length_label || f.length_range_label || f.average_length_label || 'unknown')],
            ['Words to aim for', r59Metric(f.word_target) === null ? 'not supplied' : String(Math.round(r59Num(f.word_target)))],
            ['Videos per week', r59Metric(f.videos_per_week) === null ? 'not supplied' : String(f.videos_per_week)]
        ];
        var topicMarkup = topics.length ? '<div class="ahr-evidence-list">' + topics.slice(0, 8).map(function (t) {
            return '<div class="ahr-evidence"><strong>' + esc(str(obj(t).name)) + '</strong> · ' +
                esc(str(obj(t).momentum || 'topic')) + '<span>' +
                esc(r59Num(obj(t).videos, 0) + ' videos · ' + r59Fmt(r59Metric(obj(t).average_views)) + ' avg views') +
                '</span></div>';
        }).join('') + '</div>' : '';
        var titleMarkup = groups.length ? '<div class="ahr-evidence-list">' + groups.slice(0, 6).map(function (g) {
            return '<div class="ahr-evidence"><strong>' + esc(str(obj(g).label)) + '</strong><span>' +
                esc(r59Num(obj(g).videos, 0) + ' videos · ' + r59Fmt(r59Metric(obj(g).average_views)) + ' avg views') +
                '</span></div>';
        }).join('') + '</div>' : '';
        var outlierMarkup = outliers.length ? chipsRow(esc, outliers.slice(0, 5).map(function (o) {
            return str(obj(o).title) + ' · ' + r59Fmt(r59Metric(obj(o).views)) + ' views';
        })) : '';
        return '<div class="ahr-kv ahr-kv-grid">' + rows.map(function (r) {
            return '<div><span>' + esc(r[0]) + '</span><strong>' + esc(r[1]) + '</strong></div>';
        }).join('') + '</div>' +
            (warnings.length ? '<p class="ahr-warning">' + esc('⚠ ' + warnings.slice(0, 4).join(' · ')) + '</p>' : '') +
            '<div class="ahr-grid2">' +
            r59Fold(esc, 'topics', 'Topic map and evidence', topicMarkup || '<div class="ah-empty-inline">No topic map in this snapshot.</div>', topics.length) +
            r59Fold(esc, 'titles', 'Which title styles perform', titleMarkup || '<div class="ah-empty-inline">No title evidence in this snapshot.</div>', groups.length) +
            '</div>' +
            (outlierMarkup ? '<div class="ahr-subhead"><strong>Videos that beat the average</strong></div>' + outlierMarkup : '');
    }
    function r59Brief(esc, channel, research, insights) {
        var r = obj(obj(research).research_intelligence || obj(insights).researchIntelligence);
        var audience = obj(obj(insights).audience || r.audience);
        var brief = str(obj(insights).brief || r.opportunity_brief);
        var promises = arr(r.title_promises || r.titlePromises);
        var breakouts = arr(obj(insights).breakouts || r.breakouts);
        if (!brief && !str(audience.core_desire) && !promises.length && !breakouts.length) {
            return '<div class="ah-empty-inline">No written research brief in this snapshot.</div>';
        }
        return (brief ? '<p class="ahr-brief">' + esc(brief) + '</p>' : '') +
            '<div class="ahr-kv ahr-kv-grid">' +
            [['Audience wants', str(audience.core_desire)], ['Frustration', str(audience.strongest_frustration)],
             ['Sophistication', str(audience.sophistication || 'unknown')],
             ['Evidence confidence', r59Metric(audience.confidence) === null ? 'not supplied' : Math.round(r59Num(audience.confidence)) + '%']]
                .map(function (x) { return '<div><span>' + esc(x[0]) + '</span><strong>' + esc(x[1] || 'not supplied') + '</strong></div>'; }).join('') +
            '</div>' +
            (promises.length ? '<div class="ahr-subhead"><strong>Promises that earned attention</strong></div>' +
                '<div class="ahr-evidence-list">' + promises.slice(0, 6).map(function (p) {
                    return '<div class="ahr-evidence"><strong>' + esc(str(obj(p).title)) + '</strong><span>' +
                        esc(str(obj(p).mechanism || obj(p).promise)) + '</span></div>';
                }).join('') + '</div>' : '') +
            (breakouts.length ? '<div class="ahr-subhead"><strong>Breakout evidence</strong></div>' +
                chipsRow(esc, breakouts.slice(0, 5).map(function (b) {
                    return str(obj(b).title || b) + (obj(b).views ? ' · ' + r59Fmt(r59Metric(obj(b).views)) + ' views' : '');
                })) : '') +
            button(esc, 'home-research-snapshot', 'Save dated insight snapshot', 'ah-btn ah-btn-secondary ah-btn-sm',
                'data-id="' + esc(str(channel.id)) + '"', 'bookmark-plus');
    }
    function r59Collections(esc, channel, research, state) {
        var collections = arr(obj(research).researchCollections || obj(research).research_collections);
        var others = arr(state && state.channels).filter(function (c) {
            return c && str(c.id) !== str(channel.id) && arr(obj(arr(obj(c).research)[0]).videos).length;
        });
        return '<div class="ahr-collections">' +
            (collections.length ? '<div class="ahr-evidence-list">' + collections.map(function (c) {
                return '<div class="ahr-evidence"><strong>' + esc(str(obj(c).name)) + '</strong><span>' +
                    esc(arr(obj(c).videoIds || obj(c).video_ids).length + ' reference videos') + '</span></div>';
            }).join('') + '</div>' : '<div class="ah-empty-inline">No saved research collections.</div>') +
            '<div class="ahr-row-actions">' +
            button(esc, 'home-research-collect', 'Save pinned as collection', 'ah-btn ah-btn-secondary ah-btn-sm',
                'data-id="' + esc(str(channel.id)) + '"', 'layers') +
            (others.length ? '<select class="ahr-select" aria-label="Borrow research from" data-ahr-borrow>' +
                '<option value="">Borrow research from…</option>' + others.map(function (c) {
                    return '<option value="' + esc(str(c.id)) + '">' + esc(channelName(c)) + '</option>';
                }).join('') + '</select>' +
                button(esc, 'home-research-borrow', 'Borrow', 'ah-btn ah-btn-ghost ah-btn-sm', '', 'download')
                : '') + '</div></div>';
    }
    function r59Cockpit(esc, channel, research) {
        var I = r59I();
        if (!I) return '<div class="ah-empty-inline">Insight engine did not load. Refresh the page; no CDN is required.</div>';
        var timetable = r59TimetableOf(research);
        if (!timetable.length) return '<div class="ah-empty-inline">Research this channel first. The heatmap, best-slot decision card and cadence timeline are built from its upload timetable.</div>';
        var videos = arr(obj(research).videos);
        var matrix = I.slotMatrix(timetable, videos, {
            subscribers: r59Num(obj(obj(research).channel).subscriberCount, 0)
        });
        var best = I.bestSlot(matrix, { minSamples: 2 });
        var modes = [['count', 'Uploads'], ['avg', 'Avg views'], ['median', 'Median views'], ['perday', 'Views / day'],
            ['persub', 'Views / subscriber'], ['engagement', 'Engagement'], ['shrunk', 'Shrunk score']];
        var chips = modes.map(function (m) {
            var on = ui.researchHeatMode === m[0];
            return '<button type="button" class="ah-chip ahr-mode' + (on ? ' is-active' : '') +
                '" aria-pressed="' + (on ? 'true' : 'false') + '" data-ap2-action="home-research-heat" data-value="' +
                esc(m[0]) + '">' + esc(m[1]) + '</button>';
        }).join('');
        var bars = best.ok ? I.svgBars(best.ranked.slice(0, 10).map(function (s, i) {
            return { label: I.DAYS[s.day].slice(0, 3) + ' ' + String(s.hour).padStart(2, '0') + ':00',
                value: s.score, note: 'n=' + s.n, top: i === 0 };
        }), { limit: 10, colors: R59_SVG_COLORS }) : '<div class="ah-empty-inline">Not enough slot evidence yet.</div>';
        var gaps = I.gapStats(timetable.map(function (t) { return t.gapHours === undefined ? t.gap_hours : t.gapHours; }));
        var exploding = I.exploding(videos, 30).slice(0, 5);
        var bands = I.lengthBands(videos);
        var decision = best.ok
            ? '<div class="ahr-decision"><small>BEST SLOT · confidence ' + esc(str(best.confidence).toUpperCase()) +
                ' (n=' + best.best.n + ')</small><br><strong>' + esc(best.label) + ' PKT</strong>' +
                '<p>' + esc(str(best.why)) + '</p>' +
                '<p>Shrunk score ' + esc(r59Fmt(best.best.score)) + ' · median ' + esc(r59Fmt(best.best.medianViews)) + ' views' +
                (best.runnerUp ? ' · runner-up ' + esc(I.DAYS[best.runnerUp.day] + ' ' + String(best.runnerUp.hour).padStart(2, '0') + ':00') : '') +
                '</p><div class="ahr-row-actions">' +
                button(esc, 'home-research-slot-open', 'See the ' + best.best.n + ' videos', 'ah-btn ah-btn-ghost ah-btn-sm',
                    'data-value="' + esc(best.best.day + '_' + best.best.hour) + '"', 'eye') +
                button(esc, 'home-research-slot-csv', 'Export slot CSV', 'ah-btn ah-btn-ghost ah-btn-sm', '', 'download') +
                button(esc, 'home-research-copy-brief', 'Copy insight brief', 'ah-btn ah-btn-ghost ah-btn-sm', '', 'copy') +
                '</div></div>'
            : '<div class="ahr-decision"><strong>Not enough evidence yet</strong><p>No weekday/hour slot has 2+ uploads. A single video can be a fluke — research more of this channel before choosing a schedule.</p>' +
                button(esc, 'home-research-slot-csv', 'Export slot CSV', 'ah-btn ah-btn-ghost ah-btn-sm', '', 'download') + '</div>';
        var drawer = '';
        if (ui.researchSlot) {
            var parts = ui.researchSlot.split('_');
            var cell = matrix.cells[r59Num(parts[0], 0)] && matrix.cells[r59Num(parts[0], 0)][r59Num(parts[1], 0)];
            if (cell) {
                drawer = '<div class="ahr-drawer"><div class="ahr-subhead"><strong>Evidence · ' +
                    esc(I.DAYS[cell.day] + ' ' + String(cell.hour).padStart(2, '0') + ':00–' + String((cell.hour + 1) % 24).padStart(2, '0') + ':00 PKT') +
                    '</strong>' + button(esc, 'home-research-slot-close', 'Close', 'ah-btn ah-btn-ghost ah-btn-sm', '', 'x') + '</div>' +
                    (cell.videos.length ? cell.videos.map(function (v) {
                        var href = r59VideoUrl(v);
                        return '<div class="ahr-evidence"><strong>' + (href ? '<a href="' + esc(href) + '" target="_blank" rel="noopener">' + esc(v.title) + '</a>' : esc(v.title)) +
                            '</strong><span>' + esc(r59Fmt(v.views) + ' views · ' + r59Fmt(v.views_per_day) + ' views/day · ' + esc(v.date) + ' ' + esc(v.time) + ' PKT') + '</span></div>';
                    }).join('') : '<div class="ah-empty-inline">No videos in this slot.</div>') + '</div>';
            }
        }
        return '<div class="ahr-cockpit">' +
            '<div class="ahr-toolbar">' + chips + '</div>' +
            '<div class="ahr-heat">' + I.svgHeatmap(matrix, { metric: ui.researchHeatMode, colors: R59_SVG_COLORS }) + '</div>' +
            '<div class="ahr-grid2">' + decision + '<div><div class="ahr-subhead"><strong>Views by slot</strong></div>' + bars + '</div></div>' +
            drawer +
            '<div class="ahr-grid2"><div><div class="ahr-subhead"><strong>Cadence timeline</strong></div>' +
            '<p class="ahr-note">' + esc(gaps.rhythmLabel || gaps.rhythm_label || 'No cadence yet') + '</p>' +
            I.svgTimeline(r59Weekly(timetable), { colors: R59_SVG_COLORS }) + '<div class="ahr-kv ahr-kv-grid">' +
            [['Mean gap', r59Fmt(gaps.mean) + ' h'], ['Median gap', r59Fmt(gaps.median) + ' h'],
             ['Shortest', r59Fmt(gaps.shortest) + ' h'], ['Longest', r59Fmt(gaps.longest) + ' h'],
             ['Hiatuses', String(gaps.hiatuses || 0)]].map(function (x) {
                return '<div><span>' + esc(x[0]) + '</span><strong>' + esc(x[1]) + '</strong></div>';
            }).join('') + '</div></div>' +
            '<div><div class="ahr-subhead"><strong>Momentum &amp; length</strong></div>' +
            '<p class="ahr-note">Exploding now (last 30 days)</p>' +
            (exploding.length ? exploding.map(function (v) {
                return '<div class="ahr-evidence"><strong>' + esc(str(v.title)) + '</strong><span>' +
                    esc(r59Fmt(v.views_per_day) + ' views/day · ' + r59Fmt(v.views) + ' total') + '</span></div>';
            }).join('') : '<div class="ah-empty-inline">No recent uploads.</div>') +
            '<div class="ahr-chips">' + bands.map(function (b) {
                return chip(esc, str(b.label) + ' · ' + b.n + ' videos · ' + r59Fmt(b.avgViews));
            }).join('') + '</div></div></div></div>';
    }
    function r59ResearchBody(esc, state, channel, research, insights) {
        var videos = arr(obj(research).videos);
        var transcripts = arr(channel.transcripts).length ? arr(channel.transcripts) : arr(research.transcripts);
        var status = str(channel.status);
        if (status === 'researching') {
            return '<div class="ahr-state" role="status"><strong>Researching…</strong>' +
                '<span>The Analyze tracker shows the live stage. This panel refreshes when the saved snapshot changes.</span></div>';
        }
        if (str(channel.error)) {
            return '<div class="ahr-state ahr-state-error" role="alert"><strong>Research could not complete</strong>' +
                '<span>' + esc(str(channel.error)) + '</span>' +
                button(esc, 'channels-research', 'Retry research', 'ah-btn ah-btn-secondary ah-btn-sm',
                    'data-id="' + esc(str(channel.id)) + '" data-force="true"') + '</div>';
        }
        if (!arr(obj(research).videos).length) {
            return '<div class="ah-empty-inline">Nothing researched for this channel yet. Run “Refresh research only” to collect public videos, upload patterns and transcript evidence.</div>';
        }
        // CSV rows are built on demand by home-research-export; building them
        // here made every render walk all videos and URL-parse without use.
        var actions = button(esc, 'channels-research', 'Refresh research only', 'ah-btn ah-btn-primary ah-btn-sm',
            'data-id="' + esc(str(channel.id)) + '" data-force="true"', 'refresh-cw') +
            button(esc, 'home-research-export', 'Export research CSV', 'ah-btn ah-btn-ghost ah-btn-sm', '', 'download') +
            button(esc, 'home-research-copy-brief', 'Copy research brief', 'ah-btn ah-btn-ghost ah-btn-sm', '', 'copy');
        return r59SourceRow(esc, channel, research) +
            '<div class="ahr-actions">' + actions + '</div>' +
            r59Metrics(esc, channel, research, insights, videos, transcripts) +
            '<div class="ahr-grid2">' +
            '<section class="ahr-card"><h4>Most-viewed ranking</h4>' + r59Ranking(esc, channel, research) + '</section>' +
            '<section class="ahr-card"><h4>Upload timetable</h4>' + r59Timetable(esc, research) + '</section>' +
            '</div>' +
            '<section class="ahr-card"><h4>Channel insights</h4>' + r59Insights(esc, channel, research, insights) + '</section>' +
            '<section class="ahr-card"><h4>World-class research brief</h4>' + r59Brief(esc, channel, research, insights) + '</section>' +
            '<section class="ahr-card"><h4>Research sources</h4>' + r59Collections(esc, channel, research, state) + '</section>' +
            '<section class="ahr-card"><h4>🚀 Upload Intelligence Cockpit</h4>' + r59Cockpit(esc, channel, research) + '</section>' +
            r59Fold(esc, 'pattern', 'Upload pattern (Pakistan time)', r59Pattern(esc, research));
    }
    function r59Action(helpers, name, payload) {
        if (!helpers || typeof helpers.action !== 'function') return;
        Promise.resolve(helpers.action(name, payload || {})).catch(function () {});
    }
    function r59Weekly(timetable) {
        var buckets = [];
        arr(timetable).forEach(function (row) {
            var t = Date.parse(str(row.date || row.time));
            if (!isFinite(t)) return;
            var key = str(row.date).slice(0, 10);
            if (!key) return;
            var d = new Date(t);
            var day = (d.getUTCDay() + 6) % 7;
            var monday = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - day));
            var week = monday.toISOString().slice(0, 10);
            var found = buckets.filter(function (b) { return b.week === week; })[0];
            if (!found) { found = { week: week, value: 0 }; buckets.push(found); }
            found.value += 1;
        });
        return buckets.sort(function (a, b) { return a.week.localeCompare(b.week); }).slice(-12);
    }
    function r59BriefText(channel, research, insights) {
        var I = r59I();
        var timetable = r59TimetableOf(research);
        var matrix = I ? I.slotMatrix(timetable, arr(obj(research).videos), {
            subscribers: r59Num(obj(obj(research).channel).subscriberCount, 0)
        }) : null;
        var best = matrix && I ? I.bestSlot(matrix, { minSamples: 2 }) : null;
        var gaps = matrix && I ? I.gapStats(timetable.map(function (t) {
            return t.gapHours === undefined ? t.gap_hours : t.gapHours;
        })) : {};
        return [
            channelName(channel) + ' — upload intelligence brief',
            best && best.ok ? 'Best slot: ' + best.label + ' PKT (' + best.confidence + ', n=' + best.best.n + '). ' + best.why
                : 'Best slot: not enough evidence yet (no slot has 2+ uploads).',
            'Cadence: ' + (gaps.rhythmLabel || gaps.rhythm_label || 'no cadence yet') +
                '; median gap ' + r59Fmt(gaps.median) + ' h; ' + r59Fmt(gaps.hiatuses || 0) + ' hiatus(es).',
            'Competitor videos studied: ' + arr(obj(research).videos).length + '.',
            str(obj(insights).brief)
        ].filter(Boolean).join('\n');
    }

    /* ROUND 59: the saved-channel View's Video ideas stage reuses the real
       Idea Studio module. The two-tab Control Room has no global selected
       channel, so the helpers are scoped to the channel being viewed. */
    function ideaStudioHelpers(channel) {
        var c = obj(channel);
        var h = Object.assign({}, ui.lastHelpers || {});
        h.channel = c;
        h.channelId = str(c.id);
        h.currentChannel = function () { return c; };
        return h;
    }
    function ideaStudioMarkup(state, esc, channel) {
        var studio = window.AP2 && window.AP2.ideas;
        var cid = str(obj(channel).id);
        if (!studio || typeof studio.render !== 'function') {
            var ideas = ideasOf(channel);
            return secHead(esc, 'Video ideas', ideas.length ? ideas.length + ' original' : '', 'ideas', cid) +
                (ideas.length
                    ? '<div class="ah-idea-grid">' + ideas.map(function (idea) { return ideaCard(esc, idea, channel); }).join('') + '</div>'
                    : notGenerated(esc, cid));
        }
        return studio.render(state, ideaStudioHelpers(channel));
    }
    /* ROUND 59: saved-channel stage 6 hosts the real Metadata command center.
       Same channel-scoped helpers as Idea Studio; the old kvRows summary is
       kept only as a fallback when the module is unavailable. */
    function metadataFallbackMarkup(esc, channel) {
        var meta = obj(channel.metadata);
        var quality = obj(meta.quality);
        var cid = str(obj(channel).id);
        return secHead(esc, 'Metadata',
            str(meta.title) ? (quality.passed ? 'Quality ' + Math.round(num(quality.score, 0)) + '/100' : 'Needs review') : '',
            'metadata', cid) +
            (str(meta.title)
                ? kvRows(esc, [
                    ['Video title', str(meta.title)],
                    ['Description', str(meta.description)],
                    ['Audience', str(meta.audience)],
                    ['Formatting rules', str(meta.formattingRules)]
                  ]) + chipsRow(esc, arr(meta.tags))
                : notGenerated(esc, cid));
    }
    function contentMetadataMarkup(state, esc, channel) {
        var studio = window.AP2 && window.AP2.metadata;
        if (!studio || typeof studio.render !== 'function') {
            return metadataFallbackMarkup(esc, channel);
        }
        // Reuse the Idea Studio channel scope: AP2.metadata resolves the
        // channel through helpers.currentChannel()/channelId().
        return studio.render(state, ideaStudioHelpers(channel));
    }

    /* ---- Thumbnail Template workspace (saved-channel View stage 7) --------
       Port of a-b-v4 templates/index.html:16007-16155. The six reference cards
       are interactive here, but VidPulse has no local image generator: the
       test, derive and custom-image cards record honest Create Video / Google
       Flow handoffs and never claim that an image was produced in this panel. */
    function ttEngine() { return window.ThumbnailTemplateIntelligence || null; }
    function ttDefaultInstructions() {
        var T = ttEngine();
        var text = str(T && T.DEFAULT_INSTRUCTIONS).trim();
        return text || ('Study the saved competitor thumbnails, channel research, upload pattern and transcript ' +
            'evidence. Return observed_thumbnails, the exact overlay text with font, colour, box and position, ' +
            'the repeated layout formula, and the CLICK RULES the template must enforce. Keep the placeholders ' +
            '{VIDEO_TITLE}, {VIDEO_SUMMARY} and {SPECIFIC_QUOTATIONS}. Never copy real people.');
    }
    function ttShelf(channel) {
        var T = ttEngine();
        var raw = obj(obj(channel).packagingShelf);
        if (T && typeof T.cleanShelf === 'function') {
            try {
                var cleaned = obj(T.cleanShelf(raw));
                if (arr(cleaned.variants).length || arr(obj(cleaned.samples).items).length) {
                    // TTI's cleanShelf is deliberately narrower than our store
                    // shape; carry back the fields this stage owns so approval
                    // and per-variant template text survive a re-render.
                    var byId = {};
                    arr(raw.variants).forEach(function (rv, i) {
                        var r = obj(rv);
                        byId[str(r.id || ('shelf-' + i))] = r;
                    });
                    cleaned.variants = arr(cleaned.variants).map(function (v, i) {
                        var out = obj(v);
                        var original = byId[str(obj(v).id || ('shelf-' + i))] || {};
                        if (original.approved !== undefined) out.approved = !!original.approved;
                        if (original.template) out.template = obj(original.template);
                        return out;
                    });
                    return cleaned;
                }
            } catch (_) { /* use the local fallback below */ }
        }
        return {
            derived_at: str(raw.derived_at || raw.derivedAt),
            variants: arr(raw.variants).slice(0, 60).map(function (v) { return obj(v); }),
            samples: obj(raw.samples)
        };
    }
    function ttStatus(channel) {
        var c = obj(channel);
        var T = ttEngine();
        if (T && typeof T.statusOf === 'function') {
            try {
                // The TTI module reads the reference snake_case fields; map our
                // camelCase channel shape so "Approved" is not falsely reported.
                var probe = Object.assign({}, c, {
                    thumbnail_template_id: str(c.thumbnailTemplateId || c.thumbnail_template_id),
                    thumbnail_template_draft: c.thumbnailTemplateDraft || c.thumbnail_template_draft
                });
                var label = str(T.statusOf(probe, arr(c.thumbnail_tasks)));
                if (label && !/not generated/i.test(label)) return label;
            } catch (_) { /* fallback below */ }
        }
        return str(c.thumbnailTemplateId) ? 'Approved'
            : (arr(ttShelf(c).variants).length ? 'Draft ready' : 'Not generated');
    }
    function ttInstructions(channel) {
        var c = obj(channel);
        var key = str(c.id);
        var local = ui.ttPrompt && ui.ttPrompt[key];
        var saved = str(c.thumbnailPromptInstructions || obj(c.thumbnails).promptInstructions);
        return str(local !== undefined ? local : (saved || ttDefaultInstructions()));
    }
    function ttDraft(cid) {
        if (!ui.tt) ui.tt = {};
        var key = str(cid);
        if (!ui.tt[key]) ui.tt[key] = { title: '', summary: '' };
        return ui.tt[key];
    }
    function ttCard(esc, title, body, label) {
        return '<div class="tt-card"><div class="tt-card-head"><h4>' + esc(title) + '</h4>' +
            (label ? chip(esc, label, 'tt-pill') : '') + '</div>' + body + '</div>';
    }

    function ttAutoEnabled(channel) {
        var c = obj(channel);
        return c.autoThumbnailTest !== false && obj(c.thumbnails).autoThumbnailTest !== false;
    }
    function ttAutomaticCard(esc, cid, channel) {
        var saved = ttAutoEnabled(channel);
        var local = ui.ttAuto && ui.ttAuto[cid];
        var on = local === undefined ? saved : !!local;
        var body = '<p class="tt-note">Analyze now derives the packaging shelf and renders three Google Flow ' +
            'sample thumbnails when a Flow account is active. OFF keeps the shelf but renders no samples; ' +
            'the manual “Derive variants from my niche” action and the test card below always stay available. ' +
            'Images come from Google Flow — none are generated locally in this stage.</p>' +
            '<label class="tt-check"><input type="checkbox" data-ap2-action="tt-auto-toggle" data-id="' + esc(cid) + '"' +
            (on ? ' checked' : '') + ' /> Automatic thumbnail test — render the 3 sample thumbnails</label>' +
            '<div class="tt-actions">' +
            button(esc, 'tt-auto-save', 'Save automatic test', 'ah-btn ah-btn-secondary ah-btn-sm',
                'data-id="' + esc(cid) + '"', 'save') +
            '<span class="tt-note">Now: ' + esc(on ? 'ON — the shelf derives and 3 sample thumbnails render'
                : 'OFF — the shelf derives but no sample thumbnails render') + '</span></div>';
        return ttCard(esc, 'Automatic thumbnail test', body, on ? 'ON' : 'OFF');
    }

    function ttTestCard(esc, cid, channel, tasks) {
        var test = tasks.filter(function (t) {
            return !!obj(t).template_test || str(obj(t).mode).indexOf('test') >= 0;
        }).slice(-1)[0] || null;
        var active = !!test && ['queued', 'running'].indexOf(str(obj(test).status)) >= 0;
        var ready = arr(ttShelf(channel).variants).length > 0 || !!str(obj(channel).thumbnailTemplateId);
        var body = '<p class="tt-note">Tests one of this channel\'s video ideas against the packaging shelf. ' +
            'Image production is handed off to Create Video / Google Flow; this stage records the handoff and ' +
            'never generates an image locally.</p>' +
            '<div class="tt-actions">' +
            button(esc, 'tt-test-template', active ? 'Testing…' : 'Test thumbnail template',
                'ah-btn ah-btn-primary ah-btn-sm',
                'data-id="' + esc(cid) + '"' + (active || !ready ? ' disabled aria-disabled="true"' : ''), 'flask-conical') +
            (test ? button(esc, 'tt-test-cancel', 'Cancel test', 'ah-btn ah-btn-ghost ah-btn-sm',
                'data-id="' + esc(cid) + '" data-task="' + esc(str(obj(test).id)) + '"', 'x') : '') +
            '</div>' + (test ? '<p class="tt-note">' + esc(str(obj(test).message || obj(test).status || 'Handoff recorded')) +
                '</p>' : '');
        return ttCard(esc, 'Test thumbnail template', body,
            active ? 'Testing' : (test ? str(obj(test).status) : 'Ready'));
    }

    function ttCustomCard(esc, cid, channel, tasks) {
        var draft = ttDraft(cid);
        var title = str(obj(channel).thumbnail_video_title || draft.title);
        var summary = str(obj(channel).thumbnail_video_summary || draft.summary);
        var last = tasks.filter(function (t) { return str(obj(t).mode) === 'custom-handoff'; }).slice(-1)[0] || null;
        var body = '<p class="tt-note">Feed any video title plus an optional summary or full script. The image ' +
            'itself is produced by Create Video / Google Flow; this stage saves the brief and records the ' +
            'handoff only.</p>' +
            '<input id="ap2-tt-video-title" class="tt-input" type="text" maxlength="200" ' +
            'placeholder="Video title (required)" data-ap2-action="tt-custom-title" data-id="' + esc(cid) +
            '" value="' + esc(title) + '" />' +
            '<textarea id="ap2-tt-video-summary" class="tt-textarea tt-textarea-sm" rows="3" ' +
            'placeholder="Summary or full script (optional)" data-ap2-action="tt-custom-summary" data-id="' +
            esc(cid) + '">' + esc(summary) + '</textarea>' +
            '<div class="tt-actions">' +
            button(esc, 'tt-custom-handoff', 'Generate thumbnail for this video', 'ah-btn ah-btn-primary ah-btn-sm',
                'data-id="' + esc(cid) + '"', 'image') + '</div>' +
            (last ? '<p class="tt-note">Last handoff: ' + esc(str(obj(last).title || 'Untitled')) + ' — ' +
                esc(str(obj(last).status || 'handoff')) + '</p>' : '');
        return ttCard(esc, 'Custom video — one-off thumbnail', body, 'Create Video');
    }

    function ttConnectionCard(esc, cid) {
        var st = obj(ui.lastState);
        var provider = str(st.thumbnailVisionProvider || st.thumbnail_vision_provider || 'googleai');
        var model = str(st.thumbnailVisionModel || st.thumbnail_vision_model || 'provider default');
        var note = provider === 'google'
            ? 'Cookie-backed Gemini Chrome extension · no API key.'
            : 'Uses the vision provider configured in the Control Room (separate from the script writer).';
        var body = '<div class="tt-connection"><div><strong>' + esc('Model connection · ' + provider) + '</strong>' +
            '<p class="tt-note">' + esc(model) + ' · ' + esc(note) + '</p></div>' +
            chip(esc, provider === 'google' ? 'Extension' : 'Main-page key') + '</div>' +
            '<div class="tt-actions">' + button(esc, 'tt-connection-test', 'Test connection + image',
                'ah-btn ah-btn-secondary ah-btn-sm', 'data-id="' + esc(cid) + '"', 'plug-zap') + '</div>' +
            '<div id="ap2-tt-connection-result" class="tt-result" hidden></div>';
        return ttCard(esc, 'Model connection', body);
    }

    function ttPromptCard(esc, cid, channel) {
        var instructions = ttInstructions(channel);
        var body = '<p class="tt-note">The full prompt sent with competitor thumbnail images and channel ' +
            'evidence. It asks for observed_thumbnails, exact overlay text with font, colour, box and position, ' +
            'the repeated layout formula and the click rules the template must enforce.</p>' +
            '<textarea id="ap2-tt-prompt" class="tt-textarea tt-textarea-lg" rows="12" ' +
            'aria-label="Editable analysis prompt" data-ap2-action="tt-prompt-input" data-id="' + esc(cid) + '">' +
            esc(instructions) + '</textarea>' +
            '<div class="tt-actions">' +
            button(esc, 'tt-prompt-copy', 'Copy prompt', 'ah-btn ah-btn-ghost ah-btn-sm',
                'data-id="' + esc(cid) + '"', 'copy') +
            button(esc, 'tt-prompt-reset', 'Reset prompt', 'ah-btn ah-btn-ghost ah-btn-sm',
                'data-id="' + esc(cid) + '"', 'rotate-ccw') +
            button(esc, 'tt-prompt-save', 'Save prompt', 'ah-btn ah-btn-secondary ah-btn-sm',
                'data-id="' + esc(cid) + '"', 'save') +
            '<span class="tt-note tt-count">' + esc(instructions.length) + ' characters</span></div>' +
            (arr(obj(obj(channel).thumbnails).observedPatterns).length
                ? '<div class="tt-observed"><span class="tt-note">Observed patterns:</span>' +
                  chipsRow(esc, arr(obj(obj(channel).thumbnails).observedPatterns)) + '</div>'
                : '') +
            '<p class="tt-note">Keep the exact placeholders <code>{VIDEO_TITLE}</code>, ' +
            '<code>{VIDEO_SUMMARY}</code> and <code>{SPECIFIC_QUOTATIONS}</code>.</p>';
        return ttCard(esc, 'Editable analysis prompt', body);
    }

    /* Stage 7 sample gallery. thumb_path is a local file path supplied by the
       Create Video / Google Flow handoff. It is never interpolated into markup:
       it is normalised, segment-encoded into a file:/// URL, then escaped again
       at the attribute boundary. */
    function ttFileUrl(rawPath) {
        var p = str(rawPath).trim().replace(/\\/g, '/');
        var drive = '';
        var m = /^([A-Za-z]):\//.exec(p);
        if (m) {
            drive = m[1] + ':';
            p = p.slice(m[0].length - 1); // keep the leading "/"
        } else if (p.charAt(0) !== '/') {
            return ''; // relative or malformed: never render a broken image
        }
        var segs = p.split('/').filter(function (s) { return !!s; });
        var enc = [];
        for (var i = 0; i < segs.length; i++) {
            try { enc.push(encodeURIComponent(segs[i])); } catch (_) { return ''; }
        }
        if (!enc.length) return '';
        return 'file:///' + (drive ? drive + '/' : '') + enc.join('/');
    }

    function ttSampleGallery(esc, samples) {
        var s = obj(samples);
        var items = arr(s.items).filter(function (it) {
            return !!str(obj(it).thumb_path).trim();
        }).slice(0, 12);
        if (!items.length) return '';
        var tiles = [];
        items.forEach(function (it) {
            var sample = obj(it);
            var url = ttFileUrl(sample.thumb_path);
            if (!url) return;
            var name = str(sample.variant_name || 'Sample thumbnail');
            var kind = str(sample.kind);
            var caption = name + (kind ? ' · ' + kind : '');
            if (caption.length > 90) caption = caption.slice(0, 87) + '…';
            var alt = name + (kind ? ' — ' + kind : '') + ' sample thumbnail';
            if (alt.length > 160) alt = alt.slice(0, 157) + '…';
            tiles.push('<figure class="tt-sample">' +
                '<img src="' + esc(url) + '" alt="' + esc(alt) + '" loading="lazy" />' +
                '<figcaption>' + esc(caption) + '</figcaption></figure>');
        });
        if (!tiles.length) return '';
        var title = str(s.title);
        return '<div class="tt-sample-gallery">' +
            (title ? '<p class="tt-note tt-sample-title">' + esc(title) + '</p>' : '') +
            '<div class="tt-sample-grid">' + tiles.join('') + '</div></div>';
    }

    function ttPackagingCard(esc, cid, channel, tasks) {
        var shelf = ttShelf(channel);
        var variants = arr(shelf.variants);
        var deriveTask = tasks.filter(function (t) {
            return ['packaging_derive', 'packaging_samples'].indexOf(str(obj(t).mode)) >= 0 &&
                ['queued', 'running'].indexOf(str(obj(t).status)) >= 0;
        })[0] || null;
        var rows = variants.map(function (v, i) {
            var vv = obj(v);
            var vid = str(vv.id || ('v' + (i + 1)));
            var open = !!(ui.ttOpen && ui.ttOpen[vid]);
            var flag = vv.removed ? '🚫' : (vv.enabled !== false ? '✅' : '⛔');
            var kindLabel = str(vv.kind) === 'proven' ? 'proven packaging' : 'invented style';
            var row = '<div class="tt-variant"><button type="button" class="tt-variant-head" ' +
                'data-ap2-action="tt-variant-open" data-id="' + esc(cid) + '" data-vid="' + esc(vid) +
                '" aria-expanded="' + (open ? 'true' : 'false') + '"><strong>' +
                esc(flag + ' ' + str(vv.name || 'Unnamed variant')) + '</strong>' + chip(esc, kindLabel) + '</button>';
            if (open) {
                var T = ttEngine();
                var template = '';
                if (T && typeof T.templateText === 'function') {
                    try { template = str(T.templateText(obj(vv.template))); } catch (_) {}
                }
                if (!template) template = str(vv.summary || vv.method || '');
                row += '<div class="tt-variant-body">' +
                    '<p class="tt-note">' + esc(str(vv.summary || '')) + '</p>' +
                    (str(vv.method) ? '<details class="tt-fold"><summary>Method</summary><pre>' +
                        esc(str(vv.method)) + '</pre></details>' : '') +
                    (template ? '<details class="tt-fold"><summary>Template text</summary><pre>' +
                        esc(template) + '</pre></details>' : '') +
                    '<div class="tt-actions">' +
                    button(esc, 'tt-variant-toggle', vv.enabled === false ? 'Enable' : 'Disable',
                        'ah-btn ah-btn-ghost ah-btn-sm',
                        'data-id="' + esc(cid) + '" data-vid="' + esc(vid) + '"', 'toggle-right') +
                    button(esc, 'tt-variant-remove', vv.removed ? 'Return to list' : 'Remove from list',
                        'ah-btn ah-btn-ghost ah-btn-sm',
                        'data-id="' + esc(cid) + '" data-vid="' + esc(vid) + '"', 'ban') +
                    button(esc, 'tt-variant-approve', 'Save for future', 'ah-btn ah-btn-secondary ah-btn-sm',
                        'data-id="' + esc(cid) + '" data-vid="' + esc(vid) + '"', 'target') +
                    '</div></div>';
            }
            return row + '</div>';
        }).join('');
        var gallery = ttSampleGallery(esc, shelf.samples);
        var enabledCount = variants.filter(function (v) {
            return obj(v).enabled !== false && !obj(v).removed;
        }).length;
        var body = '<p class="tt-note">Analyze derives the packaging shelf from saved top competitor ' +
            'thumbnails: each distinct packaging becomes a template, and new styles are invented for the ' +
            'same audience. With an active Google Flow account, three sample thumbnails are rendered here ' +
            'from Google Flow; no images are generated locally in this stage. The manual “Derive variants ' +
            'from my niche” action and the test card remain available.</p>' +
            '<div class="tt-actions">' +
            button(esc, 'tt-packaging-derive', deriveTask ? 'Deriving…' : 'Derive variants from my niche',
                'ah-btn ah-btn-primary ah-btn-sm',
                'data-id="' + esc(cid) + '"' + (deriveTask ? ' disabled' : ''), 'layers') +
            (str(shelf.derived_at) ? '<span class="tt-note">Last derived: ' + esc(dateText(shelf.derived_at)) +
                '</span>' : '') + '</div>' +
            gallery +
            (variants.length ? '<div class="tt-variant-list">' + rows + '</div>'
                : '<p class="tt-note">No variants yet — press “Derive variants from my niche” to record the ' +
                  'handoff, then run AI analysis to refresh the shelf.</p>');
        return ttCard(esc, 'Niche packaging variants', body, enabledCount + ' enabled');
    }

    function ttWorkspace(esc, channel, cid) {
        var c = obj(channel);
        var tasks = arr(c.thumbnail_tasks);
        return '<div class="tt-workspace" data-channel="' + esc(str(cid)) + '">' +
            ttAutomaticCard(esc, str(cid), c) +
            ttTestCard(esc, str(cid), c, tasks) +
            ttCustomCard(esc, str(cid), c, tasks) +
            ttConnectionCard(esc, str(cid)) +
            ttPromptCard(esc, str(cid), c) +
            ttPackagingCard(esc, str(cid), c, tasks) +
            '</div>';
    }

    function ttSave(helpers, cid, patch, message) {
        if (!cid || !helpers || typeof helpers.action !== 'function') return;
        Promise.resolve(act(helpers, 'channels-update', { id: str(cid), patch: patch }))
            .then(function (res) {
                if (!ok(res)) { if (helpers.toast) helpers.toast.error('Could not save the thumbnail setting.'); return; }
                if (helpers.toast) helpers.toast.success(message);
                if (typeof helpers.refresh === 'function') helpers.refresh();
            })
            .catch(function () {
                if (helpers.toast) helpers.toast.error('Could not save the thumbnail setting.');
            });
    }
    function ttCopy(helpers, text) {
        var value = str(text);
        var done = function () { if (helpers && helpers.toast) helpers.toast.success('Thumbnail prompt copied.'); };
        var fail = function () { if (helpers && helpers.toast) helpers.toast.error('Could not copy the prompt.'); };
        try {
            if (typeof navigator !== 'undefined' && navigator.clipboard &&
                typeof navigator.clipboard.writeText === 'function') {
                Promise.resolve(navigator.clipboard.writeText(value)).then(done, fail);
            } else {
                var ta = document.createElement('textarea');
                ta.value = value;
                ta.style.position = 'fixed';
                ta.style.opacity = '0';
                document.body.appendChild(ta);
                ta.select();
                var copied = false;
                try { copied = !!(document.execCommand && document.execCommand('copy')); } catch (_) {}
                ta.remove();
                if (copied) done(); else fail();
            }
        } catch (_) { fail(); }
    }
    function ttResolveChannel(state, cid) {
        // Thumbnail writes must never fall back to a different channel. When
        // the requested id is stale, the caller bails instead of mutating the
        // currently selected channel with another channel's payload.
        var key = str(cid || ui.selectedId);
        return key ? findChannel(state, key) : null;
    }
    function ttTemplateFromVariant(variant, conversion) {
        // Approval turns a shelf design into a reusable template row. When the
        // main process converted it with Antigravity (`conversion`), those
        // fields win; otherwise this deterministic row is the template.
        var v = obj(variant);
        var c = obj(conversion);
        var t = obj(c.template);
        var name = str(c.name || v.name || 'Approved packaging').slice(0, 120);
        var recipe = str(v.method || v.summary || 'Bold, readable packaging').slice(0, 4000);
        var id = 'tt-tpl-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6);
        var maxWords = Math.max(1, Math.min(20, Number(t.max_words) || 4));
        var avoid = arr(t.avoid).map(function (x) { return str(x).slice(0, 500); }).filter(Boolean).slice(0, 19);
        // Defence in depth: a converted template must never allow a duration
        // badge, even if the model omitted the rule.
        var hasNoBadge = avoid.some(function (x) { return /time-?stamp|duration badge/i.test(x); });
        if (!hasNoBadge) avoid.push('never draw a YouTube time-stamp or duration badge');
        return {
            id: id, name: name,
            description: str(c.summary || v.summary || 'Approved packaging from the niche shelf.').slice(0, 1000),
            prompt_template: '16:9 YouTube thumbnail for {VIDEO_TITLE}. Show {VIDEO_SUMMARY}. ' +
                'Use {SPECIFIC_QUOTATIONS} only when it is real source text. Packaging recipe: ' + recipe + '. ' +
                'One clear focal subject, mobile-readable overlay text, no copied logos or people.',
            style_prompt: recipe,
            layout: str(t.layout).slice(0, 600) ||
                'One clear focal subject with a single mobile-readable overlay text band',
            max_words: maxWords, subject_count: 1, focal_hierarchy: 'subject then overlay text',
            safe_zone: 'center 80%',
            palette: arr(t.palette).map(function (x) { return str(x).slice(0, 400); }).filter(Boolean).slice(0, 12),
            text_style: str(t.text_style).slice(0, 600) || 'bold condensed uppercase',
            composition_rules: arr(t.composition_rules).map(function (x) { return str(x).slice(0, 400); })
                .filter(Boolean).slice(0, 20),
            visual_motifs: arr(t.visual_motifs).map(function (x) { return str(x).slice(0, 400); })
                .filter(Boolean).slice(0, 20),
            emotional_signal: str(t.emotional_signal).slice(0, 300),
            lighting: str(t.lighting).slice(0, 300),
            background: str(t.background).slice(0, 300),
            mobile_readability: (function () {
                var list = arr(t.mobile_readability).map(function (x) { return str(x).slice(0, 400); })
                    .filter(Boolean).slice(0, 20);
                return list.length ? list : ['4 words max'];
            })(),
            avoid: avoid.length ? avoid : ['never draw a YouTube time-stamp or duration badge'],
            observed_thumbnails: [], text_examples: [],
            kind: 'thumbnail', status: 'published',
            generatedBy: c.template ? 'antigravity-approval' : 'packaging-shelf'
        };
    }
    function ttLogTask(helpers, state, cid, entry, message) {
        var target = ttResolveChannel(state, cid);
        if (!target) { if (helpers.toast) helpers.toast.error('Open a saved channel first.'); return; }
        var tasks = arr(target.thumbnail_tasks).slice(-199);
        tasks.push(Object.assign({ id: 'tt-' + Date.now(), channel_id: str(target.id),
            created_at: new Date().toISOString(), status: 'handoff' }, entry || {}));
        ttSave(helpers, str(target.id), { thumbnail_tasks: tasks }, message);
    }
    function channelFromUi() {
        return (ui.lastState && findChannel(ui.lastState, ui.selectedId)) || null;
    }
    function ttVariantAction(helpers, state, cid, vid, mutate, message) {
        var target = ttResolveChannel(state, cid);
        if (!target || !vid) return false;
        var shelf = ttShelf(target);
        var list = arr(shelf.variants);
        var index = -1;
        for (var i = 0; i < list.length; i++) {
            if (str(obj(list[i]).id) === str(vid)) { index = i; break; }
        }
        if (index < 0) return false;
        if (mutate(obj(list[index])) === false) return false;
        shelf.variants = list.slice(0, 60);
        ttSave(helpers, str(target.id), { packagingShelf: shelf }, message);
        return true;
    }

    /* ---- ROUND 62: Channel draft workspace (reference a-b-v4 Tab 8) -------
       Local-only port. All durable writes go through channels-update /
       brand-generate / brand-create. Research, transcripts, settings and the
       other stage cards are deliberately untouched. */
    function cdEngine() { return window.ChannelDraftIntelligence || null; }
    /* A saved-but-empty prompt is a deliberate value, not a missing one.
       Truthiness checks collapse it into the default and the save cannot stick. */
    function cdHas(obj, key) { return !!obj && Object.prototype.hasOwnProperty.call(obj, key); }
    function cdStyleHay(channel) {
        var c = obj(channel), niche = obj(c.niche);
        return [str(c.name), str(c.notes), str(niche.name), str(niche.kind), str(niche.description)].join(' ');
    }
    /* The shared num(v,d) helper ignores its third/fourth arguments. Stage 8
     * must clamp before any value reaches an IPC payload or the engine. */
    function cdNum(v, d, lo, hi) {
        var n = Number(v);
        if (!isFinite(n)) n = Number(d) || 0;
        return Math.max(lo, Math.min(hi, Math.round(n)));
    }
    function cdFail(helpers, prefix, res) {
        var code = str(res && res.code).slice(0, 60);
        var detail = str(res && res.message).slice(0, 300);
        /* Surface the engine's typed detail, not just a generic prefix: e.g.
           brand-create returns `not-enough-names` with the available count. */
        var message = prefix + (detail ? ': ' + detail : '') + (code ? ' (' + code + ')' : '');
        if (!detail && !code && message.charAt(message.length - 1) !== '.') message += '.';
        // Stage 8 has its own inline error slot. Keep it in sync with the page
        // banner so a failed generate/create is visible where the user works.
        if (ui.cd && ui.cd[str(ui.selectedId)]) ui.cd[str(ui.selectedId)].error = message;
        ui.error = message;
        ui.success = '';
        helpers.refresh();
    }
    function cdState(cid, channel) {
        if (!ui.cd) ui.cd = {};
        var st = ui.cd[cid];
        if (st && st.channelId === cid) return st;
        var CDI = cdEngine();
        var brand = obj(obj(channel).brand);
        var manual = CDI && typeof CDI.normalizeManualDraft === 'function'
            ? CDI.normalizeManualDraft(brand) : null;
        var namesObj = manual && manual.names ? manual.names : brand.names;
        var draftSrc = manual && manual.draft ? manual.draft : obj(brand.draft);
        var names = (CDI && typeof CDI.normalizeNames === 'function'
            ? CDI.normalizeNames(namesObj, 30) : arr(namesObj).slice(0, 30));
        var best = str(manual ? manual.best : brand.best);
        var selected = str(manual ? manual.selected_name : brand.selectedName);
        var first = str(draftSrc.name || brand.name);
        var donorId = str(brand.styleId);
        var legacyStyleWord = !!(CDI && typeof CDI.isChannelStyle === 'function' &&
            CDI.isChannelStyle(donorId));
        st = {
            channelId: cid,
            names: names,
            best: best,
            selectedName: str(selected || brand.selectedName || first),
            draft: {
                name: first,
                description: str(draftSrc.description || brand.description),
                logo_prompt: str(draftSrc.logo_prompt || draftSrc.logoPrompt || brand.logo),
                banner_prompt: str(draftSrc.banner_prompt || draftSrc.bannerPrompt || brand.banner)
            },
            nameCount: 10,
            howMany: 1,
            // brand.styleId is a DONOR CHANNEL id in the engine
            // (autopilotEngine.js brandGenerate → findChannel(styleId)). A
            // visual style choice must never overwrite it. Legacy rows that
            // stored a style word here are migrated back to this channel.
            styleId: donorId && !legacyStyleWord ? donorId : str(cid),
            templateStyle: legacyStyleWord ? donorId
                : str(brand.templateStyle || obj(channel).templateStyle || 'auto'),
            busy: '',
            error: '',
            selected: [],
            confirmDelete: '',
            confirmBulk: false,
            prompts: {},
            autoSelected: ''
        };
        if (CDI && typeof CDI.isChannelStyle === 'function' && !CDI.isChannelStyle(st.templateStyle)) {
            st.templateStyle = 'auto';
        }
        ui.cd[cid] = st;
        return st;
    }
    function cdPrompt(esc, channel, key) {
        var savedPrompts = obj(obj(channel).prompts);
        /* Presence, not truthiness: a deliberately cleared prompt must render
           empty after save/reload instead of silently regrowing the default. */
        if (cdHas(savedPrompts, key)) return str(savedPrompts[key]);
        var CDI = cdEngine();
        return CDI && CDI.DEFAULT_PROMPTS ? str(CDI.DEFAULT_PROMPTS[key]) : '';
    }
    function cdPromptOpts(cid, channel, key, el) {
        var CDI = cdEngine();
        var defaults = CDI && CDI.DEFAULT_PROMPTS ? obj(CDI.DEFAULT_PROMPTS) : {};
        var localPrompts = obj(ui.cd && ui.cd[cid] && ui.cd[cid].prompts);
        var savedPrompts = obj(obj(channel || channelFromUi()).prompts);
        var live = '', livePresent = false;
        var scope = el && typeof el.closest === 'function' ? el.closest('.ah-sec-channel') : null;
        var nodes = scope && typeof scope.querySelectorAll === 'function'
            ? scope.querySelectorAll('[data-cd-prompt]') : [];
        for (var i = 0; i < nodes.length; i++) {
            if (str(nodes[i].getAttribute('data-cd-prompt')) === key) {
                live = str(nodes[i].value);
                livePresent = true;
                break;
            }
        }
        var prompt;
        if (livePresent) prompt = live;
        else if (cdHas(localPrompts, key)) prompt = str(localPrompts[key]);
        else if (cdHas(savedPrompts, key)) prompt = str(savedPrompts[key]);
        else prompt = str(defaults[key]);
        /* All built-in prompts are non-empty, so an empty saved value is a
           genuine custom override and is passed through as `custom: true`. */
        return { prompt: prompt, custom: prompt !== str(defaults[key]) };
    }
    function cdBrandPatch(st) {
        var CDI = cdEngine();
        var name = str(st.selectedName || st.draft.name);
        return {
            name: name,
            description: str(st.draft.description),
            logo: str(st.draft.logo_prompt),
            banner: str(st.draft.banner_prompt),
            handleHint: CDI && typeof CDI.persistedHandleOf === 'function'
                ? str(CDI.persistedHandleOf(name)).slice(0, 80) : '',
            names: arr(st.names).slice(0, 30).map(function (n) {
                return { name: str(obj(n).name).slice(0, 80), why: str(obj(n).why).slice(0, 500) };
            }),
            best: str(st.best).slice(0, 80),
            selectedName: name.slice(0, 80),
            draft: {
                name: str(st.draft.name).slice(0, 80),
                description: str(st.draft.description).slice(0, 20000),
                logo_prompt: str(st.draft.logo_prompt).slice(0, 20000),
                banner_prompt: str(st.draft.banner_prompt).slice(0, 20000)
            },
            styleId: str(st.styleId).slice(0, 80),
            templateStyle: str(st.templateStyle).slice(0, 80),
            updatedAt: new Date().toISOString().slice(0, 60)
        };
    }
    function cdSnapshot(cid) {
        var st = ui.cd && ui.cd[cid];
        return st ? JSON.parse(JSON.stringify(st)) : null;
    }
    async function cdSaveBrand(helpers, cid, patch, message, snapshot) {
        var res = await act(helpers, 'channels-update', { id: cid, patch: patch });
        if (!ok(res)) {
            // Keep the failure next to the editor as well as in the page alert:
            // a failed save must not look applied just because the stage scrolled.
            if (snapshot && ui.cd) {
                ui.cd[cid] = snapshot;
                ui.cd[cid].error = 'Could not save the Channel draft.';
            } else if (ui.cd && ui.cd[cid]) {
                ui.cd[cid].error = 'Could not save the Channel draft.';
            }
            ui.error = 'Could not save the Channel draft.';
            ui.success = '';
            helpers.refresh();
            return false;
        }
        if (ui.cd && ui.cd[cid]) ui.cd[cid].error = '';
        ui.error = '';
        // An internal/silent save must not announce success while the next
        // chained step is still pending.
        ui.success = str(message || '');
        helpers.refresh();
        if (message && helpers.toast && typeof helpers.toast.success === 'function') {
            helpers.toast.success(str(message));
        }
        return true;
    }
    function cdCopy(helpers, text) {
        var value = str(text);
        var done = function () { if (helpers && helpers.toast) helpers.toast.success('Copied to clipboard.'); };
        var fail = function () { if (helpers && helpers.toast) helpers.toast.error('Could not copy the text.'); };
        try {
            if (typeof navigator !== 'undefined' && navigator.clipboard &&
                typeof navigator.clipboard.writeText === 'function') {
                Promise.resolve(navigator.clipboard.writeText(value)).then(done, fail);
                return;
            }
            var ta = document.createElement('textarea');
            ta.value = value;
            ta.style.position = 'fixed';
            ta.style.opacity = '0';
            document.body.appendChild(ta);
            ta.select();
            var copied = false;
            try { copied = document.execCommand('copy'); } catch (_) {}
            ta.remove();
            if (copied) done(); else fail();
        } catch (_) { fail(); }
    }
    async function cdSuggest(helpers, cid, el) {
        var st = cdState(cid, channelFromUi());
        var snap = cdSnapshot(cid);
        st.busy = 'name';
        helpers.refresh();
        var namePrompt = cdPromptOpts(cid, channelFromUi(), 'brand_names', el);
        var res = await act(helpers, 'brand-generate', {
            id: cid, step: 'name', count: cdNum(st.nameCount, 10, 3, 30), styleId: st.styleId,
            prompt: namePrompt.prompt, custom: namePrompt.custom
        });
        st.busy = '';
        if (!ok(res)) { cdFail(helpers, 'Could not suggest channel names', res); return; }
        var CDI = cdEngine();
        var parsed = CDI && typeof CDI.parseNames === 'function'
            ? CDI.parseNames(res) : { names: arr(res && res.names), best: str(res && res.best) };
        var styleHay = cdStyleHay(channelFromUi());
        st.names = CDI && typeof CDI.applyStyleSuggestions === 'function'
            ? arr(CDI.applyStyleSuggestions(parsed.names, styleHay)).slice(0, 30)
            : arr(parsed.names).slice(0, 30);
        st.best = str(parsed.best || (st.names[0] && st.names[0].name));
        if (!str(st.draft.name)) st.draft.name = st.best;
        st.selectedName = str(st.draft.name);
        st.autoSelected = '';
        await cdSaveBrand(helpers, cid, { brand: cdBrandPatch(st) }, 'Channel name suggestions saved.', snap);
    }
    async function cdWriteStep(helpers, cid, step, el, keepBusy) {
        var st = cdState(cid, channelFromUi());
        var name = str(st.selectedName || st.draft.name);
        if (!name) {
            cdFail(helpers, 'Pick or type a channel name first', null);
            return false;
        }
        var writeSnap = cdSnapshot(cid);
        // `keepBusy` is set by Write all three: clearing busy between steps
        // re-enabled every other control and dropped the progress label.
        st.busy = keepBusy || step;
        helpers.refresh();
        var saved = await cdSaveBrand(helpers, cid, { brand: cdBrandPatch(st) }, '', writeSnap);
        if (!saved) { st.busy = keepBusy || ''; helpers.refresh(); return false; }
        var promptKey = step === 'description' ? 'brand_description'
            : (step === 'logo' ? 'brand_logo' : 'brand_banner');
        var promptOpts = cdPromptOpts(cid, channelFromUi(), promptKey, el);
        var res = await act(helpers, 'brand-generate', {
            id: cid, step: step, count: cdNum(st.nameCount, 10, 3, 30), styleId: st.styleId,
            prompt: promptOpts.prompt, custom: promptOpts.custom
        });
        st.busy = keepBusy || '';
        if (!ok(res)) {
            cdFail(helpers, 'Could not write the ' + step + ' text', res);
            return false;
        }
        var field = step === 'description' ? 'description' : (step === 'logo' ? 'logo_prompt' : 'banner_prompt');
        st.draft[field] = str(res && res.text);
        await cdSaveBrand(helpers, cid, { brand: cdBrandPatch(st) }, step + ' written.', writeSnap);
        return true;
    }
    async function cdWriteAll(helpers, cid, el) {
        var st = cdState(cid, channelFromUi());
        st.busy = 'all';
        helpers.refresh();
        for (var i = 0; i < ['description', 'logo', 'banner'].length; i++) {
            var step = ['description', 'logo', 'banner'][i];
            var done = await cdWriteStep(helpers, cid, step, el, 'all');
            if (!done) { st.busy = ''; helpers.refresh(); return; }
        }
        st.busy = '';
        helpers.refresh();
        if (helpers.toast && typeof helpers.toast.success === 'function') {
            helpers.toast.success('Description, logo prompt and banner prompt written.');
        }
    }
    async function cdCreate(helpers, cid) {
        var st = cdState(cid, channelFromUi());
        var channel = channelFromUi();
        // The suggested-name list is the creation pool. `st.selected` holds
        // created child ids for the bulk actions below, never name candidates.
        var picked = st.names.map(function (n) { return str(obj(n).name); });
        var CDI = cdEngine();
        var names = CDI && typeof CDI.splitCreateNames === 'function'
            ? CDI.splitCreateNames(st.selectedName || st.draft.name, picked, arr(obj(channel).children), cdNum(st.howMany, 1, 1, 10))
            : [str(st.selectedName || st.draft.name)].filter(Boolean);
        if (!names.length) { cdFail(helpers, 'Pick or type a channel name first', null); return; }
        var createSnap = cdSnapshot(cid);
        st.busy = 'create';
        helpers.refresh();
        var res = await act(helpers, 'brand-create', {
            id: cid,
            draft: {
                name: names[0],
                description: str(st.draft.description),
                logo: str(st.draft.logo_prompt),
                banner: str(st.draft.banner_prompt)
            },
            howMany: cdNum(st.howMany, 1, 1, 10),
            names: names,
            styleId: st.styleId,
            // The chosen visual style must reach the created children, or the
            // dropdown persists a value nothing ever reads.
            templateStyle: str(st.templateStyle).slice(0, 80)
        });
        st.busy = '';
        if (!ok(res)) { cdFail(helpers, 'Could not create the channel drafts', res); return; }
        // Clear the source draft after a real handoff so a second Create click
        // cannot duplicate the same children. Prompts and style survive.
        st.names = [];
        st.best = '';
        st.selectedName = '';
        st.autoSelected = '';
        st.selected = [];
        st.draft = { name: '', description: '', logo_prompt: '', banner_prompt: '' };
        var clearRes = await act(helpers, 'channels-update', { id: cid, patch: { brand: cdBrandPatch(st) } });
        if (!ok(clearRes)) {
            // The drafts were created, but leaving local state cleared would
            // diverge from disk and let a reload resurrect the source draft.
            if (createSnap && ui.cd) ui.cd[cid] = createSnap;
            cdFail(helpers, 'Channels created but the draft could not be cleared', clearRes);
            return;
        }
        if (ui.cd && ui.cd[cid]) ui.cd[cid].error = '';
        ui.error = '';
        ui.success = 'Created ' + names.length + ' local channel draft(s). Draft cleared for the next run.';
        helpers.refresh();
        if (helpers.toast && typeof helpers.toast.success === 'function') helpers.toast.success(ui.success);
    }
    function cdField(esc, key, value, label, rows) {
        var attrs = 'data-cd-field="' + esc(key) + '" data-ap2-action="cd-field-save"';
        var body = rows
            ? '<textarea class="cd-textarea" rows="' + esc(String(rows)) + '" ' + attrs + '>' + esc(str(value)) + '</textarea>'
            : '<input class="cd-input" type="text" ' + attrs + ' value="' + esc(str(value)) + '">';
        return '<label class="cd-field"><span>' + esc(label) + '</span>' + body + '</label>';
    }
    function cdPromptBox(esc, channel, cid, key, label) {
        var localPrompts = obj(ui.cd[cid] && ui.cd[cid].prompts);
        var value = cdHas(localPrompts, key) ? str(localPrompts[key]) : cdPrompt(esc, channel, key);
        return '<div class="cd-prompt"><div class="cd-prompt-head"><strong>' + esc(label) + '</strong>' +
            '<span>Editable prompt. Save to keep it.</span>' +
            button(esc, 'cd-prompt-reset', 'Reset', 'ah-btn ah-btn-ghost ah-btn-xs',
                'data-key="' + esc(key) + '"', 'rotate-ccw') +
            button(esc, 'cd-prompt-save', 'Save', 'ah-btn ah-btn-secondary ah-btn-xs',
                'data-key="' + esc(key) + '"', 'save') +
            '</div><textarea class="cd-textarea cd-prompt-box" rows="4" data-cd-prompt="' + esc(key) +
            '" data-ap2-action="cd-prompt-input">' + esc(value) + '</textarea></div>';
    }
    function cdTextCard(esc, st, key, label, rows) {
        var value = str(st.draft[key]);
        var step = key === 'description' ? 'description' : (key === 'logo_prompt' ? 'logo' : 'banner');
        return cdField(esc, key, value, label, rows) +
            '<div class="cd-toolbar">' +
            button(esc, 'cd-write', st.busy === step ? 'Writing…' : 'Write', 'ah-btn ah-btn-secondary ah-btn-xs',
                'data-step="' + esc(step) + '"' + (st.busy ? ' disabled' : ''), 'sparkles') +
            button(esc, 'cd-copy', 'Copy', 'ah-btn ah-btn-ghost ah-btn-xs', 'data-field="' + esc(key) + '"', 'copy') +
            '</div>';
    }
    function cdWorkspace(esc, channel, cid) {
        var st = cdState(cid, channel);
        var CDI = cdEngine();
        var brand = obj(channel.brand);
        var auto = obj(brand.auto || channel.brandAuto);
        var autoNames = arr(auto.names);
        var children = arr(channel.children);
        // Display the handle that brand-create actually persists, including
        // its 31-character cap. Keep the display-only em dash when the name
        // has no Latin characters; the persisted value itself stays empty.
        var persistedHandle = CDI && typeof CDI.persistedHandleOf === 'function'
            ? str(CDI.persistedHandleOf(st.selectedName || st.draft.name)) : '';
        var handle = persistedHandle || '—';
        var autoHtml = autoNames.length
            ? '<div class="cd-auto"><div class="cd-card-head"><div><h4>Automatic channel draft</h4>' +
              '<p>Written by AI analysis. Click a name to rewrite the description, logo and banner for it.</p></div>' +
              button(esc, 'cd-suggest', st.busy === 'name' ? 'Working…' : 'Re-run suggestions',
                  'ah-btn ah-btn-ghost ah-btn-xs', 'data-id="' + esc(cid) + '"' + (st.busy ? ' disabled' : ''), 'refresh-cw') + '</div>' +
              '<div class="cd-names">' + autoNames.map(function (n, i) {
                  var nm = str(obj(n).name);
                  var on = str(st.autoSelected || auto.selected_name) === nm;
                  return '<button type="button" class="cd-name' + (on ? ' is-active' : '') +
                      '" data-ap2-action="cd-auto-pick" data-name="' + esc(nm) + '"><strong>' + esc(nm) + '</strong>' +
                      (str(obj(n).why) ? '<small>' + esc(str(obj(n).why)) + '</small>' : '') + '</button>';
              }).join('') + '</div></div>'
            : '';
        var namesHtml = st.names.length
            ? '<div class="cd-names">' + st.names.map(function (n, i) {
                var nm = str(obj(n).name);
                var on = nm === str(st.selectedName);
                var row = obj(n);
                var styleLabel = str(row.template_style || row.templateStyle);
                if (CDI && typeof CDI.isChannelStyle === 'function' && !CDI.isChannelStyle(styleLabel)) styleLabel = '';
                return '<button type="button" class="cd-name' + (on ? ' is-active' : '') +
                    '" data-ap2-action="cd-name-pick" data-name="' + esc(nm) + '" aria-pressed="' +
                    (on ? 'true' : 'false') + '"><span class="cd-rank">' + esc(String(i + 1)) + '</span>' +
                    '<strong>' + esc(nm) + '</strong>' +
                    (nm === st.best ? '<span class="cd-badge">Best pick</span>' : '') +
                    (str(obj(n).why) ? '<small>' + esc(str(obj(n).why)) + '</small>' : '') +
                    (styleLabel ? '<small class="cd-style-tag">Style: ' + esc(styleLabel) + '</small>' : '') +
                    '</button>';
            }).join('') + '</div>'
            : '<p class="cd-hint">No suggestions yet. Use Suggest names, or type your own name.</p>';
        var childHtml = children.length
            ? '<div class="cd-toolbar">' +
              button(esc, 'cd-child-all', 'Select all', 'ah-btn ah-btn-ghost ah-btn-xs', '', 'check-check') +
              button(esc, 'cd-child-none', 'Clear all', 'ah-btn ah-btn-ghost ah-btn-xs', '', 'check-x') +
              button(esc, 'cd-child-confirm', 'Confirm selection', 'ah-btn ah-btn-secondary ah-btn-xs', '', 'check') +
              button(esc, 'cd-child-delete-selected', st.confirmBulk ? 'Confirm delete selected' : 'Delete selected',
                  'ah-btn ah-btn-danger ah-btn-xs', '', 'trash-2') + '</div>' +
              '<div class="cd-children">' + children.map(function (k, i) {
                  var kid = str(obj(k).id);
                  var kb = obj(obj(k).brand);
                  var on = arr(st.selected).indexOf(kid) >= 0;
                  return '<article class="cd-child">' +
                      '<label class="cd-child-pick"><input type="checkbox" data-ap2-action="cd-child-select" data-id="' +
                      esc(kid) + '"' + (on ? ' checked' : '') + '><span>' + esc(str(obj(k).name || kid)) + '</span></label>' +
                      '<p>' + esc(str(kb.description || 'No description yet.')) + '</p>' +
                      '<div class="cd-toolbar">' +
                      button(esc, 'cd-child-open', 'Open', 'ah-btn ah-btn-ghost ah-btn-xs', 'data-id="' + esc(kid) + '"', 'external-link') +
                      button(esc, 'cd-child-delete', st.confirmDelete === kid ? 'Confirm delete' : 'Delete',
                          'ah-btn ah-btn-danger ah-btn-xs', 'data-id="' + esc(kid) + '"', 'trash-2') +
                      '</div></article>';
              }).join('') + '</div>'
            : '<p class="cd-hint">No local channel drafts yet.</p>';
        var researchReady = arr(researchOf(channel).videos).length > 0;
        var researchHint = researchReady ? '' :
            '<p class="cd-hint">Research this channel first before asking the writer for names or brand text.</p>';
        var suggestedStyle = CDI && typeof CDI.suggestChannelStyle === 'function'
            ? str(CDI.suggestChannelStyle(cdStyleHay(channel))) : '';
        var styleChoices = CDI && arr(CDI.STYLE_CHOICES).length ? arr(CDI.STYLE_CHOICES)
            : [{ value: 'auto', title: 'Auto', sub: 'AI matches every scene' }];
        var styleHtml = '<div class="cd-section"><div class="cd-card-head"><div><h5>Visual style</h5>' +
            '<p>Choose the scene style used for drafts made from this workspace.</p></div>' +
            (suggestedStyle
                ? '<p class="cd-style-suggestion">Suggested style: ' + esc(suggestedStyle) + '</p>'
                : '') +
            button(esc, 'cd-style-reset', 'Auto', 'ah-btn ah-btn-ghost ah-btn-xs', '', 'rotate-ccw') + '</div>' +
            '<div class="cd-toolbar"><label class="cd-count">Style <select class="cd-select" ' +
            'data-ap2-action="cd-style-save">' + styleChoices.map(function (choice) {
                var val = str(obj(choice).value || 'auto');
                return '<option value="' + esc(val) + '"' + (val === st.templateStyle ? ' selected' : '') + '>' +
                    esc(str(obj(choice).title || val)) + ' — ' + esc(str(obj(choice).sub || '')) + '</option>';
            }).join('') + '</select></label></div></div>';
        return '<div class="cd-workspace">' +
            secHead(esc, 'Channel draft', st.draft.name ? 'Ready' : '') +
            (st.error ? '<div class="cd-error" role="alert">' + esc(st.error) + '</div>' : '') +
            researchHint + autoHtml + styleHtml +
            '<div class="cd-card"><div class="cd-card-head"><div><h4>Create your channel</h4>' +
            '<p>Make a short, memorable name, then write the About text, 1:1 logo prompt and 16:9 banner prompt. Everything saves locally.</p></div>' +
            '<span class="ah-chip ah-chip-status">' + esc(String(children.length)) + ' created</span></div>' +
            '<div class="cd-section"><div class="cd-card-head"><h5>1. Channel name</h5></div>' +
            cdPromptBox(esc, channel, cid, 'brand_names', '8. Channel names') +
            '<div class="cd-toolbar"><label class="cd-count">Suggestions ' +
            '<input class="cd-number" type="number" min="3" max="30" value="' + esc(String(cdNum(st.nameCount, 10, 3, 30))) +
            '" data-ap2-action="cd-name-count"></label>' +
            button(esc, 'cd-suggest', st.busy === 'name' ? 'Working…' : 'Suggest names',
                'ah-btn ah-btn-primary ah-btn-xs', st.busy ? ' disabled' : '', 'sparkles') +
            button(esc, 'cd-clear', 'Clear draft', 'ah-btn ah-btn-ghost ah-btn-xs', '', 'trash-2') + '</div>' +
            cdField(esc, 'name', st.draft.name, 'Or type your own name') +
            '<p class="cd-hint">Handle preview: <strong>' + esc(handle) + '</strong></p>' + namesHtml + '</div>' +
            '<div class="cd-section"><div class="cd-card-head"><div><h5>2–4. Description, logo and banner</h5>' +
            '<p>Each step has its own editable prompt. {CHANNEL_NAME} is filled in automatically.</p></div>' +
            button(esc, 'cd-write-all', st.busy === 'all' ? 'Writing all three…' : 'Write all three at once',
                'ah-btn ah-btn-primary ah-btn-xs', st.busy ? ' disabled' : '', 'sparkles') + '</div>' +
            '<div class="cd-grid">' +
            cdPromptBox(esc, channel, cid, 'brand_description', '8. Channel description') +
            cdTextCard(esc, st, 'description', 'About description', 4) +
            cdPromptBox(esc, channel, cid, 'brand_logo', '8. Channel logo (1:1)') +
            cdTextCard(esc, st, 'logo_prompt', 'Logo picture prompt (1:1)', 3) +
            cdPromptBox(esc, channel, cid, 'brand_banner', '8. Channel banner (16:9)') +
            cdTextCard(esc, st, 'banner_prompt', 'Banner picture prompt (16:9)', 3) +
            '</div></div>' +
            '<div class="cd-section"><div class="cd-card-head"><h5>Create channel drafts</h5></div>' +
            '<div class="cd-toolbar"><label class="cd-count">How many ' +
            '<input class="cd-number" type="number" min="1" max="10" value="' + esc(String(cdNum(st.howMany, 1, 1, 10))) +
            '" data-ap2-action="cd-how-many"></label>' +
            button(esc, 'cd-create', 'Create local channel draft(s)', 'ah-btn ah-btn-primary ah-btn-xs',
                st.busy ? ' disabled' : '', 'plus') + '</div>' +
            '<p class="cd-hint">Creates local drafts only. No live YouTube channel is created.</p></div>' +
            '<div class="cd-section"><div class="cd-card-head"><h5>Created channel drafts</h5></div>' + childHtml + '</div>' +
            '</div>' +
            (children.length || st.draft.name
                ? kvRows(esc, [
                    ['Voice', str(channel.voiceMode || 'automatic') + (channel.voiceGender ? ' · ' + channel.voiceGender : '')],
                    ['Videos / day', String(num(obj(channel.schedule).videosPerDay, 1))],
                    ['Visual sources', visualLabels(channel.visualMode)],
                    ['Added', dateText(channel.createdAt)]
                ])
                : notGenerated(esc, cid)) +
            '</div>';
    }

    function detailView(esc, state, channel) {
        var cid = str(channel.id);
        var research = researchOf(channel);
        var ideas = ideasOf(channel);
        var tpl = obj(channel.template);
        var brand = obj(channel.brand);
        var auto = obj(channel.automation);
        var autoStatus = str(auto.status).toLowerCase();
        var analyzed = autoStatus === 'complete' || arr(research.videos).length > 0;
        var identity = obj(research.channelIdentity);
        var avatar = str(identity.thumbnail || '');
        var insights = obj(research.insights);
        var transcripts = arr(channel.transcripts).length ? arr(channel.transcripts) : arr(research.transcripts);
        var angles = arr(channel.angles);
        var templatesOn = templatesEnabled(channel);
        var tplPrompt = str(tpl.prompt);
        var tplScript = str(tpl.script);
        var scriptOpen = !!ui.openScripts.script;

        // ROUND 58: fall back to Research if a stale/unknown stage key survived.
        var activeSection = DETAIL_SECTIONS.some(function (s) { return s.key === ui.detailSection; })
            ? ui.detailSection : 'research';

        var head = '<header class="ah-page-head"><div class="ah-page-head-main">' +
            (avatar
                ? '<span class="ah-page-avatar"><img src="' + esc(avatar) + '" alt="" onerror="this.remove()" /></span>'
                : '<span class="ah-page-avatar" aria-hidden="true">' + esc(initial(channelName(channel))) + '</span>') +
            '<div><h2 class="ah-title">' + esc(channelName(channel)) + '</h2>' +
            '<p class="ah-lede">' + esc(str(channel.handle || sourceHost(channel))) + '</p></div></div>' +
            '<div class="ah-actions">' +
            button(esc, 'home-analyze-open', 'Analyze another channel', 'ah-btn ah-btn-ghost ah-btn-sm', '', 'scan-search') +
            button(esc, 'home-channel-start', ui.startBusyId === cid ? 'Running…' : 'AI analysis',
                'ah-btn ah-btn-secondary' + (ui.startBusyId === cid ? ' is-busy' : ''),
                'data-id="' + esc(cid) + '"' + (ui.startBusyId === cid ? ' disabled aria-disabled="true"' : ''), 'sparkles') +
            button(esc, 'home-create', 'Create video', 'ah-btn ah-btn-primary', 'data-id="' + esc(cid) + '"', 'plus') +
            button(esc, 'home-run', 'Start daily run', 'ah-btn ah-btn-secondary', 'data-id="' + esc(cid) + '"', 'play') +
            '</div></header>';

        var trackerCard = (ui.live.channelId === cid || ui.stageChannel === cid || autoStatus === 'failed')
            ? '<section class="ah-card ah-autopilot-card"><div class="ah-subhead">' +
              '<h3 class="ah-section-title">Autopilot stages</h3>' +
              chip(esc, ui.live.failed ? 'Failed' : (ui.live.active ? 'Running' :
                  (ui.live.finished ? 'Complete' : 'Waiting')), 'ah-chip-status') + '</div>' +
              trackerMarkup(esc) + '</section>'
            : '';

        var videos = arr(research.videos);
        var secResearch = '<section class="ah-card ah-sec ah-sec-research" data-ah-sec="research">' +
            secHead(esc, 'Research', analyzed ? (str(insights.source) === 'antigravity' ? 'AI insights' : 'Researched') : '') +
            r59ResearchBody(esc, state, channel, research, insights) +
            '</section>';

        var secTranscripts = trTranscriptsSection(esc, cid, channel, research, insights);

        var secTemplate = '<section class="ah-card ah-sec ah-sec-template" data-ah-sec="template">' +
            secHead(esc, 'Script template',
                str(tpl.generatedBy) === 'antigravity' ? 'AI' : (tplPrompt ? 'Saved' : ''), 'template', cid) +
            (tplPrompt
                ? '<p class="ah-template-text ah-prewrap">' + esc(tplPrompt) + '</p>' +
                  kvRows(esc, [
                      ['Structure', str(tpl.structure)],
                      ['Style', str(tpl.style)],
                      ['Visual sources', arr(tpl.webProviders).map(visualSourceLabel).join(', ')]
                  ]) +
                  (tplScript
                      ? '<p class="ah-script-sample' + (scriptOpen ? ' is-open' : '') + '">' +
                        esc(scriptOpen ? tplScript : tplScript.slice(0, 800)) +
                        (scriptOpen || tplScript.length <= 800 ? '' : '…') + '</p>' +
                        (tplScript.length > 800
                            ? button(esc, 'home-script-toggle', scriptOpen ? 'Show less' : 'Show full sample script',
                                'ah-btn ah-btn-ghost ah-btn-sm', '', scriptOpen ? 'chevron-up' : 'chevron-down')
                            : '')
                      : '')
                : notGenerated(esc, cid)) +
            '</section>';

        var secIdeas = '<section class="ah-card ah-sec ah-sec-ideas" data-ah-sec="ideas" data-channel="' + esc(cid) + '">' +
            ideaStudioMarkup(state, esc, channel) +
            '</section>';

        var secMetadata = '<section class="ah-card ah-sec ah-sec-metadata" data-ah-sec="metadata" data-channel="' + esc(cid) + '">' +
            contentMetadataMarkup(state, esc, channel) +
            '</section>';

        var secThumbnail = '<section class="ah-card ah-sec ah-sec-thumbnail" data-ah-sec="thumbnail">' +
            secHead(esc, 'Thumbnail template', ttStatus(channel)) +
            ttWorkspace(esc, channel, cid) +
            '</section>';
        /* Thumbnail Template workspace cards (reference templates/index.html:16007-16155):
           Automatic thumbnail test, Test thumbnail template, Custom video — one-off thumbnail,
           Model connection, Editable analysis prompt, Niche packaging variants.
           Editable prompt placeholders: {VIDEO_TITLE}, {VIDEO_SUMMARY}, {SPECIFIC_QUOTATIONS}. */

        var secChannel = '<section class="ah-card ah-sec ah-sec-channel" data-ah-sec="channel" data-channel="' + esc(cid) + '">' +
            cdWorkspace(esc, channel, cid) +
            '</section>';

        var stageRows = canonicalStages().map(function (s) {
            var key = str(s.key);
            var row = obj(obj(channel.stageStatus)[key]);
            var status = str(row.status).toLowerCase();
            if (!status) {
                var legacy = arr(auto.stages).filter(function (x) { return str(obj(x).key) === key; })[0] || {};
                row = { label: str(legacy.label || s.label), status: str(legacy.status || 'pending'),
                    detail: str(legacy.detail || ''), at: str(legacy.at || '') };
                status = str(row.status).toLowerCase();
                if (!status) status = 'pending';
            }
            return { key: key, label: str(row.label) || str(s.label), status: status,
                detail: str(row.detail || ''), at: str(row.at || '') };
        });
        var secStages = '<section class="ah-card ah-sec ah-sec-stages" data-ah-sec="stages">' +
            secHead(esc, 'Run stages',
                autoStatus === 'complete' ? 'Complete' : (autoStatus === 'failed' ? 'Failed'
                    : (autoStatus === 'running' ? 'Running' : '')), '', cid) +
            '<ul class="ah-stage-list" role="list">' + stageRows.map(function (r) {
                return '<li class="ah-stage" data-status="' + esc(r.status) + '">' + ico(stageIcon(r.status)) +
                    '<span class="ah-stage-label">' + esc(r.label) + '</span>' +
                    '<small class="ah-stage-detail">' + esc(r.detail + (r.at ? ' — ' + dateText(r.at) : '')) + '</small>' +
                    '</li>';
            }).join('') + '</ul></section>';

        var formatCard = '<section class="ah-card ah-format-card"><div class="ah-subhead"><h3 class="ah-section-title">Output format</h3>' +
            '<span class="ah-hint">Applied to Create Video and to every web/stock visual search.</span></div>' +
            '<div class="ah-format-grid">' + ASPECT_RATIOS.map(function (r) {
                var on = channelAspect(channel) === r[0];
                return button(esc, 'home-aspect', r[1], 'ah-btn ah-format-btn' + (on ? ' active' : ''),
                    'data-id="' + esc(cid) + '" data-ratio="' + esc(r[0]) + '" aria-pressed="' + (on ? 'true' : 'false') + '"', 'scan');
            }).join('') + '</div>' +
            '<p class="ah-hint">' + esc((ASPECT_RATIOS.filter(function (r) { return r[0] === channelAspect(channel); })[0] || ASPECT_RATIOS[0])[2]) + '</p></section>';

        // ROUND 58: numbered per-stage tabs. A distinct class inside .ah-detail
        // keeps the legacy .ah-tabs strip and its :has() hide rule untouched.
        var detailTabs = '<div class="ah-stage-tabs">' +
            '<div class="ah-stage-tabs-grid" role="tablist" aria-label="Analysis stages">' +
            DETAIL_SECTIONS.map(function (s) {
                var on = s.key === activeSection;
                return button(esc, 'home-detail-section', s.label,
                    'ah-tab ah-stage-tab' + (on ? ' active' : ''),
                    'data-key="' + esc(s.key) + '" role="tab" aria-selected="' + (on ? 'true' : 'false') + '"', '');
            }).join('') + '</div></div>';

        return '<div class="ah-detail">' +
            '<div class="ah-detail-back">' + button(esc, 'home-tab', 'Back to saved channels', 'ah-btn ah-btn-ghost ah-btn-sm', 'data-key="saved"', 'arrow-left') + '</div>' +
            detailTabs +
            head + trackerCard +
            stageCard(activeSection, 'research', secResearch) +
            stageCard(activeSection, 'transcripts', secTranscripts) +
            stageCard(activeSection, 'niche', secNiche(esc, channel, cid)) +
            stageCard(activeSection, 'template', secTemplate) +
            stageCard(activeSection, 'ideas', secIdeas) +
            stageCard(activeSection, 'metadata', secMetadata) +
            stageCard(activeSection, 'thumbnail', secThumbnail) +
            stageCard(activeSection, 'channel', secChannel) +
            stageCard(activeSection, 'jobs', secJobs(esc, state, cid)) +
            stageCard(activeSection, 'publishing', secPublishing(esc, state, channel)) +
            stageCard(activeSection, 'history', secHistory(esc, state, cid)) +
            stageCard(activeSection, 'daily', secDaily(esc, state)) +
            stageCard(activeSection, 'settings', secSettings(esc, channel, state, ui.lastHelpers)) +
            stageCard(activeSection, 'stages', secStages) +
            stageCard(activeSection, 'template', templateGallery(esc, channel)) +
            stageCard(activeSection, 'settings', avatarCard(esc, channel)) +
            (ui.success ? '<div class="ah-alert ah-alert-success" role="status">' + ico('check-circle-2') + '<span>' + esc(ui.success) + '</span></div>' : '') +
            (ui.error ? '<div class="ah-alert ah-alert-error" role="alert">' + ico('circle-alert') + '<span>' + esc(ui.error) + '</span></div>' : '') +
            '</div>';
    }

    /* ROUND 56: the two visible landing tabs render one home view each. The
       real tab strip is the navigation, so no page head or inner tab bar is
       drawn here. */
    function renderView(key, state, helpers) {
        var esc = escOf(helpers);
        ui.lastState = state;
        ui.lastHelpers = helpers;
        var channels = allChannels(state);
        var channel = findChannel(state, ui.selectedId) || null;
        if (ui.tab === 'detail' && !channel) ui.tab = 'saved';
        var body;
        if (key === 'analyze') body = analyzeView(esc);
        else body = (ui.tab === 'detail' && channel)
            ? detailView(esc, state, channel)
            : savedView(esc, state, channels);
        return '<div class="ah-root">' + body + '</div>';
    }
    /* The shell tells the module which view its tab must draw before it
       renders: Analyze always the form; Saved keeps an open detail. */
    function setView(key) {
        if (key === 'analyze') { ui.tab = 'analyze'; return; }
        if (key === 'saved' && ui.tab !== 'detail') ui.tab = 'saved';
    }
    function showSavedList() { ui.tab = 'saved'; }
    function openDetail(id) {
        ui.selectedId = str(id);
        ui.tab = 'detail';
        // Every entry into a channel View starts on Research, including the
        // shell's rail/workspace paths that bypass the home-view action.
        ui.detailSection = 'research';
    }

    /* ------------------------------------------------------------ behaviour */
    function paintLint(esc, value) { return '<span>' + esc(value) + '</span>'; }

    function setError(helpers, message) {
        ui.error = str(message);
        ui.success = '';
        ui.busy = false;
        ui.step = '';
        helpers.refresh();
    }
    function act(helpers, name, payload) {
        return helpers.action(name, payload || {});
    }
    function ok(res) { return res && res.ok !== false; }
    /* ROUND 55: every success banner/toast below is emitted only after the
       awaited mutation resolves. A failed IPC result must not look applied. */
    async function deleteChannel(helpers, id) {
        var res = await act(helpers, 'channels-delete', { id: id });
        if (!ok(res)) { setError(helpers, 'Could not delete the channel.'); return; }
        if (ui.selectedId === id) { ui.selectedId = ''; ui.tab = 'saved'; }
        ui.confirmDelete = '';
        ui.success = 'Channel deleted.';
        ui.error = '';
        helpers.refresh();
        helpers.toast.success('Channel deleted.');
    }
    async function queueChannelRun(helpers, id) {
        var res = await act(helpers, 'run-start', { channelIds: [id] });
        if (!ok(res)) { helpers.toast.error('Could not queue the daily run.'); return; }
        helpers.toast.success('Daily run queued for this channel.');
    }
    async function setAspectRatio(helpers, channel, ratio) {
        var res = await act(helpers, 'channels-update', {
            id: str(channel.id), patch: { aspectRatio: ratio }
        });
        if (!ok(res)) {
            ui.error = 'Could not save the output format.';
            ui.success = '';
            helpers.refresh();
            helpers.toast.error('Could not save the output format.');
            return;
        }
        ui.success = 'Output format set to ' + aspectLabel(ratio) + ' for ' + channelName(channel) + '.';
        ui.error = '';
        helpers.refresh();
        helpers.toast.success('Output format saved. Create Video will use ' + ratio + '.');
    }
    /* ROUND 45 BUG-774: both entry points share one stage display, so both
       in-flight flags must be released together on every exit path. */
    function clearRunFlags() {
        ui.busy = false;
        ui.startBusyId = '';
    }

    async function analyze(helpers) {
        if (ui.busy || ui.startBusyId) return;
        var problem = validSource(ui.draft.source);
        if (problem) { setError(helpers, problem); return; }
        ui.busy = true;
        ui.error = '';
        ui.success = '';
        ui.stages = [];
        ui.stageChannel = '';
        ui.step = '';
        beginTracker(helpers, '', 'Starting Autopilot research...');
        try {
            // ROUND 45: one awaited engine action owns the entire chain. The
            // renderer must never re-implement or chain the seven steps, and
            // the engine returns the full stage list in `stages` on completion.
            var res = await act(helpers, 'channel-research-start', {
                source: ui.draft.source.trim(),
                transcriptLimit: num(ui.draft.transcripts, 3),
                videosToStudy: num(ui.draft.videos, 30),
                scope: 'latest30',
                testMode: !!ui.draft.testMode,
                webProviders: ui.draft.webProviders.slice(),
                visualMode: visualModeString(ui.draft.visualMode),
                aspectRatio: normalizeAspectRatio(ui.draft.aspectRatio)
            });
            if (!ok(res)) {
                clearRunFlags();
                failTracker(helpers, str((res && (res.error || res.message)) || 'Autopilot research could not be started.'));
                return;
            }
            clearRunFlags();
            ui.step = '';
            ui.stages = arr(res.stages);
            var id = str(obj(res.channel).id);
            if (id) {
                ui.stageChannel = id;
                ui.selectedId = id;
                ui.tab = 'detail';
                helpers.setCurrent(id);
                // ROUND 56: land on the analyzed channel's View inside Saved
                // channels, exactly like the Niche Copier returns to its list.
                if (typeof helpers.setTab === 'function') helpers.setTab('saved');
            } else {
                ui.stageChannel = '';
            }
            completeRun(helpers,
                'Autopilot finished — research, real transcripts, script template, original AI ideas, metadata, thumbnail and channel plan are ready.',
                res, 'Autopilot finished with a failed stage.');
        } catch (e) {
            clearRunFlags();
            failTracker(helpers, 'Autopilot stopped: ' + (e && e.message ? e.message : 'unknown error'));
        }
    }

    async function startChannel(helpers, id) {
        if (!id || ui.busy || ui.startBusyId) return;
        var channel = findChannel(helpers.state() || ui.lastState || {}, id);
        if (!channel) { setError(helpers, 'That channel no longer exists.'); return; }
        ui.startBusyId = id;
        ui.stageChannel = id;
        ui.stages = [];
        ui.error = '';
        ui.success = '';
        ui.step = '';
        // ROUND 56: show the detail (and its tracker) while the AI analysis
        // runs, so the phase rows are visible where the user clicked.
        ui.selectedId = id;
        ui.tab = 'detail';
        helpers.setCurrent(id);
        beginTracker(helpers, id, 'Starting Autopilot for ' + channelName(channel) + '...');
        try {
            var res = await act(helpers, 'research-start', { id: id, force: true });
            clearRunFlags();
            if (!ok(res)) {
                failTracker(helpers, str((res && (res.error || res.message)) || 'Autopilot could not start for this channel.'));
                return;
            }
            ui.stages = arr(res.stages);
            completeRun(helpers, 'Autopilot finished for ' + channelName(channel) + '.', res,
                'Autopilot finished for ' + channelName(channel) + ' with a failed stage.');
        } catch (e) {
            clearRunFlags();
            failTracker(helpers, 'Autopilot stopped: ' + (e && e.message ? e.message : 'unknown error'));
        }
    }

    function buildScript(channel, idea) {
        var title = str(obj(idea).title || channelName(channel) + ' video');
        var summary = str(obj(idea).summary || 'A focused short-form video for this channel.');
        var research = arr(obj(channel).research)[0];
        var topics = arr(obj(research).topics);
        var topic = str(topics[0]) || channelName(channel);
        var direction = templateDirection(channel);
        return title + '\n\n' + summary + '\n\nFocus on ' + topic + '. ' +
            'Keep the narration conversational and end with one clear takeaway.' +
            (direction ? '\n\nVisual direction: ' + direction + '.' : '');
    }

    function openCreateVideo(channel, idea, source) {
        var doc = document;
        var ideaTitle = str(obj(idea).title || '');
        var title = ideaTitle || channelName(channel) + ' video';
        var script = buildScript(channel, idea || { title: title });
        var scriptBtn = doc.getElementById('mode-script-btn');
        if (scriptBtn && typeof scriptBtn.click === 'function') scriptBtn.click();
        var scriptInput = doc.getElementById('script-input');
        if (scriptInput) {
            scriptInput.value = script;
            scriptInput.dispatchEvent(new Event('input', { bubbles: true }));
        }
        var titleInput = doc.getElementById('video-title-input');
        if (titleInput) {
            titleInput.value = title.slice(0, 100);
            titleInput.dispatchEvent(new Event('input', { bubbles: true }));
        }
        var extra = doc.getElementById('json-custom-prompt');
        var enabled = templatesEnabled(channel);
        var direction = enabled ? templateDirection(channel) : '';
        var templateToggle = doc.getElementById('shot-templates-enabled');
        if (templateToggle) {
            templateToggle.checked = enabled;
            // BUG-707: a programmatic checked write fires no change event, so
            // Dashboard's motion-policy handler never ran on this handoff.
            // Dispatch before restoring the direction: that handler clears
            // #shot-direction-input on every toggle change.
            templateToggle.dispatchEvent(new Event('change', { bubbles: true }));
        }
        // AI motion is a separate opt-in; restore only an explicit true.
        var aiMotionToggle = doc.getElementById('ai-motion-enabled');
        if (aiMotionToggle) aiMotionToggle.checked = obj(channel).aiMotionEnabled === true;
        if (extra) {
            extra.value = enabled ? direction : '';
            extra.dispatchEvent(new Event('input', { bubbles: true }));
        }
        var shotInput = doc.getElementById('shot-direction-input');
        if (shotInput) {
            shotInput.value = direction;
            shotInput.dispatchEvent(new Event('input', { bubbles: true }));
        }
        var directionSource = doc.getElementById('shot-direction-source');
        if (directionSource) directionSource.value = direction;
        var step3 = doc.getElementById('wizard-step-3');
        if (step3) step3.dispatchEvent(new Event('change', { bubbles: true }));

        // Restore the channel's output frame visibly in Create Video. The
        // hidden input and Dashboard state are kept in sync so both the wizard
        // and the desktop adapter send the same ratio to media search.
        var wantedRatio = channelAspect(channel);
        var ratioInput = doc.getElementById('selected-aspect-ratio-input');
        if (ratioInput) ratioInput.value = wantedRatio;
        var ratioButtons = doc.querySelectorAll('.aspect-ratio-selector .ratio-btn');
        for (var r = 0; r < ratioButtons.length; r++) {
            ratioButtons[r].classList.toggle('active', str(ratioButtons[r].getAttribute('data-ratio')) === wantedRatio);
        }
        if (window.Dashboard) window.Dashboard.selectedRatio = wantedRatio;
        var recapRatio = doc.getElementById('recap-ratio');
        if (recapRatio) recapRatio.textContent = aspectLabel(wantedRatio);

        // Every saved visual source becomes an active Create Video card.
        var wanted = source ? str(source) : visualModeString(obj(channel).visualMode);
        var wantedList = normalizeVisualSources(wanted);
        var hidden = doc.getElementById('image-source-select');
        if (hidden) {
            hidden.value = wantedList.join(',');
            // AiImages listens for this change to refresh its styles / Flow /
            // character-lock panel; a bare value assignment leaves it hidden.
            hidden.dispatchEvent(new Event('change', { bubbles: true }));
        }
        var cards = doc.querySelectorAll('#visual-source-cards .visual-source-btn');
        for (var i = 0; i < cards.length; i++) {
            var on = wantedList.indexOf(str(cards[i].getAttribute('data-source'))) >= 0;
            cards[i].classList.toggle('active', on);
            var badge = cards[i].querySelector('.source-check-badge');
            if (badge) badge.classList.toggle('hidden', !on);
        }

        // Restore the channel's saved presenter, or clear a stale one so a
        // channel with no clip never inherits the previous channel's avatar.
        if (window.AvatarPicker && typeof window.AvatarPicker.applyChannelAvatar === 'function') {
            try {
                if (channel && obj(channel).avatarOn && obj(channel).avatarPath) {
                    window.AvatarPicker.applyChannelAvatar({
                        path: str(channel.avatarPath),
                        name: str(channel.avatarName) || str(channel.avatarPath).split(/[\\/]/).pop(),
                        enabled: true
                    });
                } else {
                    window.AvatarPicker.applyChannelAvatar({ enabled: false });
                }
            } catch (_) { /* avatar restore is best-effort */ }
        }

        if (typeof window.showView === 'function') window.showView('generate');
        return true;
    }

    async function applyTemplates(helpers, channel, id) {
        var choices = choicesFor(channel);
        var picked = Object.keys(choices).filter(function (k) { return choices[k] && choices[k].id; });
        if (!picked.length) { ui.error = 'Pick at least one template before applying.'; helpers.refresh(); return; }
        var tpl = obj(channel.template);
        var direction = picked.map(function (k) { return categoryLabel(k) + ': ' + str(choices[k].name); }).join(' · ');
        var patch = {
            shotTemplates: JSON.parse(JSON.stringify(choices)),
            // Applying templates is an explicit opt-in: turn the switch on so
            // the chosen direction actually reaches Create Video and the job.
            shotTemplatesEnabled: true,
            shotLayout: str(choices.shot_layouts && choices.shot_layouts.name),
            filmLook: str(choices.film_looks && choices.film_looks.name),
            cameraMotion: str(choices.camera_motion && choices.camera_motion.name),
            titleStyle: str(choices.titles && choices.titles.name),
            textStyle: str(choices.on_screen_text && choices.on_screen_text.name),
            transition: str(choices.transitions && choices.transitions.name),
            graphic: str(choices.animated_graphics && choices.animated_graphics.name),
            tone: str(tpl.tone || 'conversational'),
            structure: str(tpl.structure || 'hook → problem → payoff → CTA'),
            length: num(tpl.length, 60),
            prompt: str(tpl.prompt || 'Write a 60-second conversational script about {topic} for {audience}.'),
            notes: 'Shot direction: ' + direction,
            updatedAt: new Date().toISOString()
        };
        var res = await act(helpers, 'template-save', { id: id, patch: patch });
        if (!ok(res)) {
            ui.error = 'Could not apply the selected templates.';
            ui.success = '';
            helpers.refresh();
            helpers.toast.error('Could not apply the selected templates.');
            return;
        }
        ui.success = 'Templates applied to ' + channelName(channel) + '. Create Video will carry this shot direction.';
        ui.error = '';
        helpers.refresh();
        helpers.toast.success('Templates applied.');
    }

    async function toggleTemplates(helpers, channel, next) {
        if (!channel) return;
        var tpl = obj(channel.template);
        // Spread every existing template field so nothing is lost on save.
        var patch = Object.assign({}, tpl, {
            shotTemplatesEnabled: !!next,
            updatedAt: new Date().toISOString()
        });
        var res = await helpers.action('template-save', { id: str(channel.id), patch: patch });
        if (ok(res)) {
            ui.success = 'Shot templates switched ' + (next ? 'on' : 'off') + ' for ' + channelName(channel) + '.';
            ui.error = '';
            helpers.refresh();
            helpers.toast.success('Shot templates ' + (next ? 'enabled' : 'disabled') + '.');
        } else {
            ui.error = 'Could not save the shot template setting.';
            helpers.refresh();
            helpers.toast.error('Could not save the shot template setting.');
        }
    }

    function avatarFail(helpers, message) {
        ui.avatarBusy = '';
        ui.avatarError = str(message);
        helpers.refresh();
        helpers.toast.error(str(message));
    }

    async function pickAvatar(helpers, channel) {
        if (!channel) return;
        var api = window.electronAPI || {};
        if (typeof api.selectVideoFile !== 'function') {
            avatarFail(helpers, 'Open a readable video file from the desktop app.'); return;
        }
        var file;
        try { file = await api.selectVideoFile(); }
        catch (_) { avatarFail(helpers, 'A clip could not be selected.'); return; }
        if (!file) return; // user cancelled
        ui.avatarError = '';
        ui.avatarBusy = 'Checking the presenter clip…';
        helpers.refresh();
        try {
            if (typeof api.avatarProbe === 'function') {
                var info = await api.avatarProbe(file);
                if (!info || info.error || info.hasVideo === false) {
                    avatarFail(helpers, 'That file is not a readable video.'); return;
                }
            }
            ui.avatarBusy = 'Saving the presenter clip…';
            helpers.refresh();
            if (typeof api.saveChannelAvatar !== 'function') {
                avatarFail(helpers, 'Presenter clips can be saved from the desktop app.'); return;
            }
            var saved = await api.saveChannelAvatar({ id: str(channel.id), path: file });
            if (!saved || saved.ok === false || !saved.path) {
                avatarFail(helpers, 'The presenter clip could not be saved.'); return;
            }
            var name = str(file).split(/[\\/]/).pop();
            ui.avatarBusy = '';
            var res = await helpers.action('channels-update', { id: str(channel.id), patch: {
                avatarPath: str(saved.path), avatarOn: true, avatarName: name
            } });
            if (!ok(res)) {
                avatarFail(helpers, 'The clip was saved but could not be attached to this channel.'); return;
            }
            ui.success = 'Presenter clip saved for ' + channelName(channel) + '.';
            helpers.refresh();
            helpers.toast.success('Presenter clip saved.');
        } catch (e) {
            avatarFail(helpers, 'Presenter clip failed: ' + (e && e.message ? e.message : 'unknown error'));
        }
    }

    async function toggleAvatar(helpers, channel) {
        if (!channel) return;
        var next = !!!channel.avatarOn;
        var res = await helpers.action('channels-update', { id: str(channel.id), patch: { avatarOn: next } });
        if (ok(res)) {
            ui.avatarError = '';
            helpers.toast.success('Presenter avatar switched ' + (next ? 'on' : 'off') + '.');
        } else {
            helpers.toast.error('Could not change the presenter avatar.');
        }
        helpers.refresh();
    }

    async function removeAvatar(helpers, channel) {
        if (!channel) return;
        var res = await helpers.action('channels-update', { id: str(channel.id), patch: {
            avatarPath: '', avatarOn: false, avatarName: ''
        } });
        if (ok(res)) {
            ui.avatarError = '';
            ui.success = 'Presenter clip removed from ' + channelName(channel) + '.';
            helpers.toast.success('Presenter clip removed.');
        } else {
            helpers.toast.error('Could not remove the presenter clip.');
        }
        helpers.refresh();
    }

    function collectVisualSources(root) {
        var boxes = root && root.querySelectorAll ? root.querySelectorAll('[data-ap2-visual-source]') : [];
        var out = [];
        for (var i = 0; i < boxes.length; i++) {
            if (boxes[i].checked) out.push(str(boxes[i].getAttribute('data-ap2-visual-source')));
        }
        return out.length ? out.join(',') : 'web';
    }
    // ROUND 40: the two keyless web image providers. Only 'bing' and
    // 'google_images' are accepted by the engine for this run.
    function collectWebProviders(root) {
        var bing = root && root.querySelector ? root.querySelector('#ap2-home-provider-bing') : null;
        var google = root && root.querySelector ? root.querySelector('#ap2-home-provider-google') : null;
        var out = [];
        if (!root) return ['bing', 'google_images'];
        if (bing && bing.checked) out.push('bing');
        if (google && google.checked) out.push('google_images');
        return out;
    }

    async function onAction(name, el, helpers, payload) {
        var state = helpers.state() || ui.lastState || {};
        var channel = findChannel(state, ui.selectedId);
        var id = str(payload.id || (el && el.dataset && el.dataset.id) || '');
        switch (name) {
            case 'home-tab': {
                var tabKey = str(payload.key || (el && el.dataset && el.dataset.key) || 'analyze');
                ui.error = '';
                ui.success = '';
                // ROUND 56: from a saved panel, "Analyze a channel" is a real
                // strip-tab switch, not an in-panel view swap.
                if (tabKey === 'analyze' && typeof helpers.setTab === 'function') {
                    ui.tab = 'analyze';
                    helpers.setTab('analyze');
                    break;
                }
                ui.tab = tabKey;
                helpers.refresh();
                break;
            }
            case 'home-source':
                ui.draft.source = el && el.value !== undefined ? el.value : '';
                break;
            case 'home-option':
                ui.draft[str(payload.field || (el && el.dataset && el.dataset.field) || '')] = el && el.value !== undefined ? el.value : '';
                break;
            case 'home-visual-source':
                ui.draft.visualMode = collectVisualSources(el && el.closest ? el.closest('#ap2-home-visual') : null);
                break;
            case 'home-test-mode':
                ui.draft.testMode = !!(el && el.checked);
                break;
            case 'home-provider':
                ui.draft.webProviders = collectWebProviders(el && el.closest ? el.closest('#ap2-home-run-controls') : null);
                break;
            case 'home-analyze':
                analyze(helpers);
                break;
            case 'home-channel-start':
                startChannel(helpers, id);
                break;
            case 'home-analyze-open':
                ui.tab = 'analyze';
                ui.draft.source = '';
                ui.preview = blankPreview();
                ui.success = '';
                ui.error = '';
                resetTracker();
                if (helpers.toast && typeof helpers.toast.clearAutopilot === 'function') {
                    helpers.toast.clearAutopilot();
                }
                if (typeof helpers.setTab === 'function') helpers.setTab('analyze');
                else helpers.refresh();
                break;
            case 'home-view':
                ui.selectedId = id;
                ui.tab = 'detail';
                ui.detailSection = 'research';
                ui.showAllIdeas = false;
                ui.error = '';
                ui.success = '';
                helpers.setCurrent(id);
                helpers.refresh();
                break;
            case 'home-research':
                ui.selectedId = id;
                ui.tab = 'detail';
                ui.detailSection = 'research';
                ui.showAllIdeas = false;
                ui.error = '';
                ui.success = '';
                ui.researchSlot = '';
                helpers.setCurrent(id);
                helpers.refresh();
                break;
            case 'home-research-copy-source':
                r59Copy(payload.value || (el && el.dataset && el.dataset.value) || '');
                break;
            case 'home-research-export': {
                var exportChannel = findChannel(state, id) || channel;
                var exportResearch = researchOf(exportChannel);
                var exportRows = [['Channel', 'Snapshot', 'Rank', 'Video title', 'Views', 'Published', 'Video URL']];
                arr(exportResearch.videos).forEach(function (v, i) {
                    exportRows.push([channelName(exportChannel), str(exportResearch.at || exportResearch.analysisAt),
                        r59Num(obj(v).rank, i + 1), str(obj(v).title),
                        r59Metric(obj(v).views) === null ? 'not supplied' : r59Num(obj(v).views),
                        str(obj(v).publishedAt), r59VideoUrl(v)]);
                });
                r59Download(r59FilePart(channelName(exportChannel)) + '_research.csv', r59Csv(exportRows), 'text/csv;charset=utf-8');
                break;
            }
            case 'home-research-copy-brief': {
                var briefChannel = findChannel(state, id) || channel;
                r59Copy(r59BriefText(briefChannel, researchOf(briefChannel), obj(researchOf(briefChannel).insights)));
                break;
            }
            case 'home-research-heat': {
                var mode = str(payload.value || (el && el.dataset && el.dataset.value));
                ui.researchHeatMode = MODES59.indexOf(mode) >= 0 ? mode : 'count';
                helpers.refresh();
                break;
            }
            case 'home-research-slot-open':
                ui.researchSlot = str(payload.value || (el && el.dataset && el.dataset.value));
                helpers.refresh();
                break;
            case 'home-research-slot-close':
                ui.researchSlot = '';
                helpers.refresh();
                break;
            case 'home-research-slot-csv': {
                var csvChannel = findChannel(state, id) || channel;
                var csvResearch = researchOf(csvChannel);
                var Ix = r59I();
                var matrix = Ix ? Ix.slotMatrix(r59TimetableOf(csvResearch), arr(csvResearch.videos), {}) : null;
                var rowsCsv = [['Weekday', 'Hour', 'Uploads', 'Avg views', 'Median views', 'Shrunk score', 'Video IDs']];
                if (matrix) matrix.cells.forEach(function (row) {
                    row.forEach(function (c) {
                        if (!c.n) return;
                        rowsCsv.push([Ix.DAYS[c.day], String(c.hour).padStart(2, '0') + ':00', c.n, c.avgViews,
                            c.medianViews, c.shrunkScore || 0, arr(c.videoIds).join(' ')]);
                    });
                });
                r59Download(r59FilePart(channelName(csvChannel)) + '_upload_slots.csv', r59Csv(rowsCsv), 'text/csv;charset=utf-8');
                break;
            }
            case 'home-research-video': {
                var patch = { id: id, videoId: str(payload.videoId || (el && el.dataset && el.dataset.videoId)) };
                if (payload.pinned !== undefined) patch.pinned = str(payload.pinned) === 'true';
                if (payload.excluded !== undefined) patch.excluded = str(payload.excluded) === 'true';
                r59Action(helpers, 'channels-research-video', patch);
                break;
            }
            case 'home-research-note': {
                if (typeof window.prompt !== 'function') break;
                var noteVideo = str(payload.videoId || (el && el.dataset && el.dataset.videoId));
                var oldNote = str(payload.note || (el && el.dataset && el.dataset.note));
                var nextNote = window.prompt('Note for this reference video:', oldNote);
                if (nextNote === null) break;
                r59Action(helpers, 'channels-research-video', { id: id, videoId: noteVideo, note: nextNote });
                break;
            }
            case 'home-research-collect': {
                var collectChannel = findChannel(state, id) || channel;
                var collectResearch = researchOf(collectChannel);
                var pinnedIds = arr(collectResearch.pinnedVideoIds || collectResearch.pinned_video_ids).map(String);
                if (!pinnedIds.length || typeof window.prompt !== 'function') break;
                var collectionName = window.prompt('Name this research collection:', 'Saved research');
                if (!collectionName) break;
                r59Action(helpers, 'channels-research-collection', { id: id, name: collectionName, videoIds: pinnedIds });
                break;
            }
            case 'home-research-borrow': {
                var select = el && el.parentNode ? el.parentNode.querySelector('[data-ahr-borrow]') : null;
                var sourceId = select ? str(select.value) : '';
                if (sourceId) r59Action(helpers, 'channels-research-borrow', { id: id, sourceChannelId: sourceId });
                break;
            }
            case 'home-research-snapshot':
                r59Action(helpers, 'channels-research-snapshot', { id: id });
                break;
            case 'channels-research':
                r59Action(helpers, 'channels-research', { id: id, force: true });
                break;
            case 'home-detail-section': {
                var sectionKey = str(payload.key || (el && el.dataset && el.dataset.key) || 'research');
                if (DETAIL_SECTIONS.some(function (s) { return s.key === sectionKey; })) {
                    ui.detailSection = sectionKey;
                    helpers.refresh();
                    // refresh() replaces the tab strip, so the clicked tab loses
                    // focus. Restore it on the new node (whitelisted key only).
                    if (typeof document !== 'undefined') {
                        var tabRoot = document.getElementById('ap2-root') || document;
                        var nextTab = tabRoot.querySelector('[data-ap2-action="home-detail-section"][data-key="' + sectionKey + '"]');
                        if (nextTab && typeof nextTab.focus === 'function') nextTab.focus();
                    }
                }
                break;
            }
            case 'home-delete':
                ui.confirmDelete = id;
                helpers.refresh();
                break;
            case 'home-delete-cancel':
                ui.confirmDelete = '';
                helpers.refresh();
                break;
            case 'home-delete-confirm':
                deleteChannel(helpers, id);
                break;
            case 'home-create':
                channel = findChannel(state, id) || channel;
                if (!channel) { setError(helpers, 'That channel no longer exists.'); break; }
                var idea = arr(channel.ideas).filter(function (x) { return str(obj(x).id) === str(payload.idea); })[0] || null;
                openCreateVideo(channel, idea, payload.source);
                helpers.toast.info('Opened Create Video with the script, title and visual source prefilled.');
                break;
            case 'home-show-more':
                ui.showAllIdeas = !ui.showAllIdeas;
                helpers.refresh();
                break;
            case 'home-transcript-toggle': {
                var tid = str(payload.tid || (el && el.dataset && el.dataset.tid) || '');
                if (tid) ui.openTranscripts[tid] = !ui.openTranscripts[tid];
                helpers.refresh();
                break;
            }
            case 'home-script-toggle':
                ui.openScripts.script = !ui.openScripts.script;
                helpers.refresh();
                break;
            /* ---- Transcripts stage only: reference-parity workspace controls */
            case 'home-tr-filter': {
                var trF = trState(ui.tr.channelId || str(channel && channel.id || id));
                trF.filter = str(payload.value || (el && el.dataset && el.dataset.value) || 'all');
                trRepaint(helpers);
                break;
            }
            case 'home-tr-sort': {
                var trS = trState(ui.tr.channelId || str(channel && channel.id || id));
                trS.sort = str((el && el.value !== undefined ? el.value : payload.value) || 'rank');
                trRepaint(helpers);
                break;
            }
            case 'home-tr-search': {
                var trQ = trState(ui.tr.channelId || str(channel && channel.id || id));
                trQ.query = str(el && el.value !== undefined ? el.value : payload.query);
                trRepaint(helpers);
                break;
            }
            case 'home-tr-compare': {
                var trC = trState(ui.tr.channelId || str(channel && channel.id || id));
                var side = num(payload.side || (el && el.dataset && el.dataset.side), 0) ? 1 : 0;
                trC.compare[side] = str(el && el.value !== undefined ? el.value : payload.value);
                trRepaint(helpers);
                break;
            }
            case 'home-tr-use':
            case 'home-tr-exclude': {
                var trSel = trState(ui.tr.channelId || str(channel && channel.id || id));
                var selId = str(payload.tid || (el && el.dataset && el.dataset.tid) || '');
                trSaveSelection(helpers, [selId], name === 'home-tr-use');
                break;
            }
            case 'home-tr-select-top': {
                var trTop = trState(ui.tr.channelId || str(channel && channel.id || id));
                var topChannel = trActiveChannel();
                if (topChannel) {
                    var topResearch = researchOf(topChannel);
                    var topComputed = trCompute(topChannel, topResearch, obj(topResearch.insights), {
                        filter: 'ready', sort: 'rank', query: '', selectedIds: []
                    });
                    // The engine store expects the local `tr-...` entry id.
                    var topIds = topComputed.rows.slice(0, 3).map(function (r) { return str(r.id); });
                    if (topIds.length) trSaveSelection(helpers, topIds, true);
                    else if (helpers.toast) helpers.toast.info('No ready transcripts to select.');
                }
                break;
            }
            case 'home-tr-copy': {
                var copyT = trFindRow(payload.tid || (el && el.dataset && el.dataset.tid));
                if (copyT) trCopy(helpers, str(copyT.text || copyT.error || ''));
                break;
            }
            case 'home-tr-download': {
                var dlT = trFindRow(payload.tid || (el && el.dataset && el.dataset.tid));
                if (dlT) {
                    // Reference /channels/<id>/transcripts/<vid>.txt shape.
                    var txt = 'title: ' + str(obj(dlT).title || '') +
                        '\nsource: ' + str(obj(dlT).source || '') +
                        '\nstatus: ' + str(obj(dlT).status || '') +
                        '\n\n' + str(obj(dlT).text || obj(dlT).error || '');
                    trDownload(helpers, str(payload.tid || 'transcript').replace(/[^a-z0-9_-]+/gi, '_') + '.txt',
                        txt, 'text/plain;charset=utf-8');
                }
                break;
            }
            case 'home-tr-csv': {
                var csvChannel = trActiveChannel();
                if (csvChannel) {
                    var csvResearch = researchOf(csvChannel);
                    var csvList = arr(csvChannel.transcripts).length ? arr(csvChannel.transcripts) : arr(csvResearch.transcripts);
                    var csvComputed = trCompute(csvChannel, csvResearch, obj(csvResearch.insights), trState(str(csvChannel.id)));
                    var csvText = trEngine()
                        ? trEngine().reportCsv(csvList, csvComputed.summary.metricsByVideo, csvResearch.videos)
                        : trFallbackCsv(csvList, arr(csvResearch.videos),
                            csvComputed.summary.metricsByVideo, obj(csvResearch.insights));
                    trDownload(helpers, 'transcript_report.csv', csvText, 'text/csv;charset=utf-8');
                }
                break;
            }
            case 'home-tr-bundle': {
                var bunChannel = trActiveChannel();
                if (bunChannel) {
                    var bunResearch = researchOf(bunChannel);
                    // Reference apV43TranscriptBundle() exports the current
                    // filtered/sorted rows, not the unfiltered channel list.
                    var bunComputed = trCompute(bunChannel, bunResearch, obj(bunResearch.insights),
                        trState(str(bunChannel.id)));
                    var bunRows = bunComputed.rows;
                    var bunText = trEngine() ? trEngine().bundle(bunRows.map(function (r) {
                        return {
                            title: r.title, source: r.source, status: r.status,
                            text: r.text || r.error
                        };
                    })) : bunRows.map(function (r) {
                        return str(r.title) + '\n' + str(r.text || r.error);
                    }).join('\n\n');
                    trDownload(helpers, 'transcripts.txt', bunText, 'text/plain;charset=utf-8');
                }
                break;
            }
            case 'home-tr-retry': {
                var retryChannel = trActiveChannel();
                if (retryChannel) {
                    var resRetry = await act(helpers, 'channels-research', { id: str(retryChannel.id), force: true });
                    if (!ok(resRetry)) { if (helpers.toast) helpers.toast.error('Could not retry transcript research.'); }
                    else if (helpers.toast) helpers.toast.info('Refreshing transcripts…');
                }
                break;
            }
            case 'home-run':
                queueChannelRun(helpers, id);
                break;
            case 'home-template-category':
                ui.templateCategory = str(payload.category || (el && el.dataset && el.dataset.category) || 'shot_layouts');
                ui.templateLimit = 12;
                helpers.refresh();
                break;
            case 'home-template-search':
                ui.templateQuery = el && el.value !== undefined ? el.value : '';
                helpers.refresh();
                break;
            case 'home-template-more':
                ui.templateLimit += 12;
                helpers.refresh();
                break;
            case 'home-template-toggle':
                channel = findChannel(state, id) || channel;
                if (channel) toggleTemplates(helpers, channel, !templatesEnabled(channel));
                break;
            case 'home-aspect':
                channel = findChannel(state, id) || channel;
                if (channel) {
                    var ratio = normalizeAspectRatio(payload.ratio || (el && el.dataset && el.dataset.ratio));
                    setAspectRatio(helpers, channel, ratio);
                }
                break;
            case 'home-avatar-pick':
                channel = findChannel(state, id) || channel;
                if (channel) pickAvatar(helpers, channel);
                break;
            case 'home-avatar-toggle':
                channel = findChannel(state, id) || channel;
                if (channel && obj(channel).avatarPath) toggleAvatar(helpers, channel);
                break;
            case 'home-avatar-remove':
                channel = findChannel(state, id) || channel;
                if (channel) removeAvatar(helpers, channel);
                break;
            case 'home-template-pick':
                channel = findChannel(state, id) || channel;
                if (!channel) break;
                var cat = str(payload.category || (el && el.dataset && el.dataset.category) || ui.templateCategory);
                var tid = str(payload.template || (el && el.dataset && el.dataset.template) || '');
                var found = (catalog().templates || []).filter(function (t) { return str(t.id) === tid; })[0] || null;
                if (found) {
                    choicesFor(channel)[cat] = found;
                    helpers.refresh();
                } else if (!tid) {
                    delete choicesFor(channel)[cat];
                    helpers.refresh();
                }
                break;
            case 'home-apply-templates':
                channel = findChannel(state, id) || channel;
                if (channel) applyTemplates(helpers, channel, str(channel.id));
                break;

            /* ---- Thumbnail Template stage (stage 7 of the saved View) ----- */
            case 'tt-auto-toggle': {
                var ttToggleId = str(id || ui.selectedId);
                if (ttToggleId) {
                    if (!ui.ttAuto) ui.ttAuto = {};
                    ui.ttAuto[ttToggleId] = !!(el && el.checked);
                }
                break;
            }
            case 'tt-auto-save': {
                var ttAutoId = str(id || ui.selectedId);
                var ttAutoChannel = ttResolveChannel(state, ttAutoId);
                if (!ttAutoChannel) { if (helpers.toast) helpers.toast.error('Open a saved channel first.'); break; }
                var ttAutoToggled = !!(ui.ttAuto && ui.ttAuto[ttAutoId] !== undefined);
                var ttAutoOn = ttAutoToggled ? !!ui.ttAuto[ttAutoId] : ttAutoEnabled(ttAutoChannel);
                var ttAutoPatch = { autoThumbnailTest: ttAutoOn };
                if (ttAutoToggled) {
                    // The read predicate also vetoes on the legacy nested flag:
                    // an explicit toggle must persist to both places or a
                    // top-level-only save still renders OFF after reload.
                    ttAutoPatch.thumbnails = Object.assign({}, obj(ttAutoChannel.thumbnails),
                        { autoThumbnailTest: ttAutoOn });
                }
                ttSave(helpers, ttAutoId, ttAutoPatch,
                    ttAutoOn ? 'Automatic thumbnail test ON — sample thumbnails render after the derive.'
                        : 'Automatic thumbnail test OFF — the shelf derives but no samples render.');
                break;
            }
            case 'tt-test-template': {
                var ttTestId = str(id || ui.selectedId);
                var ttTestChannel = ttResolveChannel(state, ttTestId);
                if (!ttTestChannel) { if (helpers.toast) helpers.toast.error('Open a saved channel first.'); break; }
                var ttIdea = arr(ttTestChannel.ideas)[0];
                ttLogTask(helpers, state, ttTestId, {
                    mode: 'template_test', template_test: true, status: 'handoff',
                    title: str(obj(ttIdea).title) || channelName(ttTestChannel),
                    message: 'Handoff recorded — Create Video / Google Flow produces the test images.'
                }, 'Test handoff recorded — thumbnails are rendered in Create Video / Google Flow.');
                break;
            }
            case 'tt-test-cancel': {
                var ttCancelId = str(id || ui.selectedId);
                var ttCancelTask = str(payload.task || (el && el.dataset && el.dataset.task) || '');
                if (!ttCancelTask) break;
                var ttCancelChannel = ttResolveChannel(state, ttCancelId);
                if (!ttCancelChannel) break;
                var ttCancelTasks = arr(ttCancelChannel.thumbnail_tasks).map(function (t) {
                    if (str(obj(t).id) !== ttCancelTask) return t;
                    return Object.assign({}, obj(t), { status: 'cancelled' });
                });
                ttSave(helpers, ttCancelId, { thumbnail_tasks: ttCancelTasks }, 'Thumbnail test handoff cancelled.');
                break;
            }
            case 'tt-custom-title':
            case 'tt-custom-summary': {
                var ttDraftId = str(id || ui.selectedId);
                if (!ttDraftId) break;
                var ttValue = el && el.value !== undefined ? el.value : (payload.value || '');
                var ttField = name === 'tt-custom-title' ? 'title' : 'summary';
                ttDraft(ttDraftId)[ttField] = str(ttValue);
                break;
            }
            case 'tt-custom-handoff': {
                var ttHandoffId = str(id || ui.selectedId);
                var ttHandoffChannel = ttResolveChannel(state, ttHandoffId);
                if (!ttHandoffChannel) { if (helpers.toast) helpers.toast.error('Open a saved channel first.'); break; }
                var ttTitleInput = typeof document !== 'undefined' && typeof document.getElementById === 'function'
                    ? document.getElementById('ap2-tt-video-title') : null;
                var ttSummaryInput = typeof document !== 'undefined' && typeof document.getElementById === 'function'
                    ? document.getElementById('ap2-tt-video-summary') : null;
                var ttDraftRow = ttDraft(ttHandoffId);
                var ttTitle = str((ttTitleInput && ttTitleInput.value) || ttDraftRow.title ||
                    (ttHandoffChannel && obj(ttHandoffChannel).thumbnail_video_title) || '').trim();
                var ttSummary = str((ttSummaryInput && ttSummaryInput.value) || ttDraftRow.summary ||
                    (ttHandoffChannel && obj(ttHandoffChannel).thumbnail_video_summary) || '').trim();
                if (!ttTitle) {
                    if (helpers.toast) helpers.toast.warning('Enter a video title first.');
                    break;
                }
                ttDraftRow.title = ttTitle;
                ttDraftRow.summary = ttSummary;
                ttLogTask(helpers, state, ttHandoffId, {
                    mode: 'custom-handoff', status: 'handoff', title: ttTitle.slice(0, 200),
                    message: ttSummary.slice(0, 1000)
                }, 'Brief saved — create the thumbnail in Create Video / Google Flow. No image was generated here.');
                break;
            }
            case 'tt-connection-test': {
                var ttApi = window.electronAPI || {};
                if (ttApi && typeof ttApi.thumbnailVisionTest === 'function') {
                    try {
                        var ttProbe = await ttApi.thumbnailVisionTest();
                        if (ttProbe && ttProbe.ok !== false && helpers.toast) {
                            helpers.toast.success(str(ttProbe.message) || 'Vision connection working.');
                        } else if (helpers.toast) {
                            helpers.toast.error(str(ttProbe && (ttProbe.error || ttProbe.message)) || 'Connection check failed.');
                        }
                    } catch (_) {
                        if (helpers.toast) helpers.toast.error('Connection check failed.');
                    }
                } else if (helpers.toast) {
                    helpers.toast.info('The vision provider is configured in the Control Room. This stage has no local image generator to test.');
                }
                break;
            }
            case 'tt-prompt-input': {
                var ttPromptId = str(id || ui.selectedId);
                if (ttPromptId) {
                    if (!ui.ttPrompt) ui.ttPrompt = {};
                    ui.ttPrompt[ttPromptId] = str(el && el.value !== undefined ? el.value : payload.value);
                }
                break;
            }
            case 'tt-prompt-copy': {
                var ttCopyId = str(id || ui.selectedId);
                var ttCopyChannel = ttResolveChannel(state, ttCopyId);
                var ttCopyText = (ui.ttPrompt && ui.ttPrompt[ttCopyId] !== undefined)
                    ? ui.ttPrompt[ttCopyId] : ttInstructions(ttCopyChannel);
                ttCopy(helpers, ttCopyText);
                break;
            }
            case 'tt-prompt-reset': {
                var ttResetId = str(id || ui.selectedId);
                var ttResetText = ttDefaultInstructions();
                if (ui.ttPrompt) delete ui.ttPrompt[ttResetId];
                ttSave(helpers, ttResetId, { thumbnailPromptInstructions: ttResetText }, 'Thumbnail prompt reset.');
                break;
            }
            case 'tt-prompt-save': {
                var ttSaveId = str(id || ui.selectedId);
                var ttSaveChannel = ttResolveChannel(state, ttSaveId);
                if (!ttSaveChannel) { if (helpers.toast) helpers.toast.error('Open a saved channel first.'); break; }
                var ttSaveText = (ui.ttPrompt && ui.ttPrompt[ttSaveId] !== undefined)
                    ? ui.ttPrompt[ttSaveId] : ttInstructions(ttSaveChannel);
                var ttMissing = ['{VIDEO_TITLE}', '{VIDEO_SUMMARY}', '{SPECIFIC_QUOTATIONS}'].filter(function (token) {
                    return ttSaveText.indexOf(token) < 0;
                });
                ttSave(helpers, ttSaveId, { thumbnailPromptInstructions: ttSaveText },
                    ttMissing.length
                        ? 'Prompt saved, but it is missing: ' + ttMissing.join(', ') + '.'
                        : 'Analysis prompt saved.');
                break;
            }
            case 'tt-packaging-derive': {
                var ttDeriveId = str(id || ui.selectedId);
                var ttDeriveChannel = ttResolveChannel(state, ttDeriveId);
                if (!ttDeriveChannel || !arr(ttDeriveChannel.thumbnail_tasks).some(function (t) {
                    return ['queued', 'running'].indexOf(str(obj(t).status)) >= 0 &&
                        str(obj(t).mode).indexOf('packaging') === 0;
                })) {
                    ttLogTask(helpers, state, ttDeriveId, {
                        mode: 'packaging_derive', status: 'handoff',
                        message: 'Derivation handoff recorded — run AI analysis to refresh the shelf.'
                    }, 'Derivation handoff recorded — run AI analysis to refresh the packaging shelf.');
                }
                break;
            }
            case 'tt-variant-open': {
                var ttOpenId = str(payload.vid || (el && el.dataset && el.dataset.vid) || '');
                if (ttOpenId) {
                    if (!ui.ttOpen) ui.ttOpen = {};
                    ui.ttOpen[ttOpenId] = !ui.ttOpen[ttOpenId];
                    helpers.refresh();
                }
                break;
            }
            case 'tt-variant-toggle': {
                var ttVariantId = str(id || ui.selectedId);
                var ttVid = str(payload.vid || (el && el.dataset && el.dataset.vid) || '');
                ttVariantAction(helpers, state, ttVariantId, ttVid, function (v) {
                    v.enabled = v.enabled === false;
                }, 'Packaging variant enabled/disabled.');
                break;
            }
            case 'tt-variant-remove': {
                var ttRemoveId = str(id || ui.selectedId);
                var ttRemoveVid = str(payload.vid || (el && el.dataset && el.dataset.vid) || '');
                ttVariantAction(helpers, state, ttRemoveId, ttRemoveVid, function (v) {
                    v.removed = !v.removed;
                }, 'Packaging variant removed from the list; it stays on the shelf.');
                break;
            }
            case 'tt-variant-approve': {
                var ttApproveId = str(id || ui.selectedId);
                var ttApproveVid = str(payload.vid || (el && el.dataset && el.dataset.vid) || '');
                var ttApproveChannel = ttResolveChannel(state, ttApproveId);
                if (!ttApproveChannel) { if (helpers.toast) helpers.toast.error('Open a saved channel first.'); break; }
                var ttApproveShelf = ttShelf(ttApproveChannel);
                var ttApproveIndex = -1;
                arr(ttApproveShelf.variants).forEach(function (v, i) {
                    if (str(obj(v).id) === ttApproveVid) ttApproveIndex = i;
                });
                if (ttApproveIndex < 0) break;
                var ttApproveVariant = obj(ttApproveShelf.variants[ttApproveIndex]);
                // ROUND 63: let Antigravity convert the design into a reusable
                // template. Any failure keeps the deterministic template below,
                // so approval always succeeds.
                var ttConversion = null;
                try {
                    var ttConvRes = await act(helpers, 'thumbnail-variant-approve',
                        { id: ttApproveId, vid: ttApproveVid });
                    if (ok(ttConvRes) && ttConvRes.template) ttConversion = ttConvRes;
                } catch (_) { ttConversion = null; }
                var ttApproveTemplate = ttTemplateFromVariant(ttApproveVariant, ttConversion);
                ttApproveShelf.variants[ttApproveIndex] = Object.assign({}, ttApproveVariant, {
                    kind: 'proven', template_id: ttApproveTemplate.id, approved: true,
                    // Store the approved design on the variant itself, so the next
                    // Analyze renders this variant from its own template instead of
                    // the channel default.
                    template: ttApproveTemplate,
                    template_prompt: str(ttApproveTemplate.prompt_template).slice(0, 8000),
                    method: str(ttApproveVariant.method || ttApproveTemplate.style_prompt)
                });
                ttSave(helpers, ttApproveId, {
                    packagingShelf: ttApproveShelf,
                    thumbnailTemplateId: ttApproveTemplate.id,
                    thumbnailTemplate: ttApproveTemplate
                }, ttConversion
                    ? 'Design converted into a reusable template and saved for future videos.'
                    : 'Design approved and saved for future videos.');
                break;
            }
            /* ---- ROUND 62: Channel draft workspace (stage 8 only) ---- */
            case 'cd-field-save': {
                var cdCid = str(id || ui.selectedId);
                var cdTarget = findChannel(state, cdCid) || channelFromUi();
                if (!cdTarget) break;
                var cdSt = cdState(cdCid, cdTarget);
                // The markup uses data-cd-field, so the shell's generic payload
                // exposes `cdField` (not `field`). Accept both spellings, or a
                // native change on a manual field silently never saves.
                var cdKey = str(payload.field || payload.cdField ||
                    (el && el.dataset && (el.dataset.field || el.dataset.cdField)) || '');
                var cdValue = el && el.value !== undefined ? el.value : payload.value;
                if (['name', 'description', 'logo_prompt', 'banner_prompt'].indexOf(cdKey) < 0) break;
                var cdSnap = cdSnapshot(cdCid);
                cdSt.draft[cdKey] = str(cdValue);
                if (cdKey === 'name') cdSt.selectedName = str(cdValue);
                await cdSaveBrand(helpers, cdCid, { brand: cdBrandPatch(cdSt) }, 'Channel draft saved.', cdSnap);
                break;
            }
            case 'cd-name-count': {
                var cdCountCid = str(id || ui.selectedId);
                cdState(cdCountCid, findChannel(state, cdCountCid) || channelFromUi()).nameCount =
                    cdNum(el && el.value !== undefined ? el.value : payload.value, 10, 3, 30);
                helpers.refresh();
                break;
            }
            case 'cd-how-many': {
                var cdManyCid = str(id || ui.selectedId);
                cdState(cdManyCid, findChannel(state, cdManyCid) || channelFromUi()).howMany =
                    cdNum(el && el.value !== undefined ? el.value : payload.value, 1, 1, 10);
                helpers.refresh();
                break;
            }
            case 'cd-style-save':
            case 'cd-style-reset': {
                var cdStyleCid = str(id || ui.selectedId);
                var cdStyleSt = cdState(cdStyleCid, findChannel(state, cdStyleCid) || channelFromUi());
                var cdStyleSnap = cdSnapshot(cdStyleCid);
                var CDIStyle = cdEngine();
                var rawStyle = name === 'cd-style-reset' ? 'auto'
                    : str(el && el.value !== undefined ? el.value : payload.value);
                var nextStyle = CDIStyle && typeof CDIStyle.isChannelStyle === 'function' && !CDIStyle.isChannelStyle(rawStyle)
                    ? 'auto' : rawStyle;
                cdStyleSt.templateStyle = nextStyle;
                // Persist as brand.templateStyle (carried by the allowed
                // `brand` patch and normalized by the store). brand.styleId
                // stays a donor channel id and must not become a style word.
                var cdStyleRes = await cdSaveBrand(helpers, cdStyleCid,
                    { brand: cdBrandPatch(cdStyleSt) }, 'Visual style saved.', cdStyleSnap);
                if (!cdStyleRes) break;
                ui.error = '';
                helpers.refresh();
                break;
            }
            case 'cd-suggest':
                await cdSuggest(helpers, str(id || ui.selectedId), el);
                break;
            case 'cd-name-pick': {
                var cdPickCid = str(id || ui.selectedId);
                var cdPickSt = cdState(cdPickCid, findChannel(state, cdPickCid) || channelFromUi());
                var cdPickName = str(payload.name || (el && el.dataset && el.dataset.name) || '');
                if (!cdPickName) break;
                var cdPickSnap = cdSnapshot(cdPickCid);
                cdPickSt.selectedName = cdPickName;
                cdPickSt.draft.name = cdPickName;
                cdPickSt.autoSelected = '';
                await cdSaveBrand(helpers, cdPickCid, { brand: cdBrandPatch(cdPickSt) }, 'Name selected.', cdPickSnap);
                break;
            }
            case 'cd-auto-pick': {
                var cdAutoCid = str(id || ui.selectedId);
                var cdAutoSt = cdState(cdAutoCid, findChannel(state, cdAutoCid) || channelFromUi());
                var cdAutoName = str(payload.name || (el && el.dataset && el.dataset.name) || '');
                if (!cdAutoName) break;
                var cdAutoSnap = cdSnapshot(cdAutoCid);
                cdAutoSt.autoSelected = cdAutoName;
                cdAutoSt.selectedName = cdAutoName;
                cdAutoSt.draft.name = cdAutoName;
                var cdAutoSaved = await cdSaveBrand(helpers, cdAutoCid, { brand: cdBrandPatch(cdAutoSt) }, 'Name selected.', cdAutoSnap);
                if (cdAutoSaved) await cdWriteAll(helpers, cdAutoCid, el);
                break;
            }
            case 'cd-write':
                await cdWriteStep(helpers, str(id || ui.selectedId),
                    str(payload.step || (el && el.dataset && el.dataset.step) || 'description'), el);
                break;
            case 'cd-write-all':
                await cdWriteAll(helpers, str(id || ui.selectedId), el);
                break;
            case 'cd-copy': {
                var cdCopySt = cdState(str(id || ui.selectedId), channelFromUi());
                var cdCopyField = str(payload.field || (el && el.dataset && el.dataset.field) || '');
                cdCopy(helpers, cdCopySt.draft[cdCopyField] || '');
                break;
            }
            case 'cd-clear': {
                var cdClearCid = str(id || ui.selectedId);
                var cdClearSt = cdState(cdClearCid, findChannel(state, cdClearCid) || channelFromUi());
                var cdClearSnap = cdSnapshot(cdClearCid);
                cdClearSt.names = [];
                cdClearSt.best = '';
                cdClearSt.selectedName = '';
                cdClearSt.autoSelected = '';
                cdClearSt.selected = [];
                cdClearSt.draft = { name: '', description: '', logo_prompt: '', banner_prompt: '' };
                await cdSaveBrand(helpers, cdClearCid, { brand: cdBrandPatch(cdClearSt) }, 'Channel draft cleared.', cdClearSnap);
                break;
            }
            case 'cd-prompt-input': {
                var cdPromptCid = str(id || ui.selectedId);
                var cdPromptSt = cdState(cdPromptCid, findChannel(state, cdPromptCid) || channelFromUi());
                var cdPromptKey = str(payload.key || (el && el.dataset && el.dataset.cdPrompt) || '');
                if (cdPromptKey) cdPromptSt.prompts[cdPromptKey] = el && el.value !== undefined ? el.value : payload.value;
                break;
            }
            case 'cd-prompt-save': {
                var cdSaveCid = str(id || ui.selectedId);
                var cdSaveChannel = findChannel(state, cdSaveCid) || channelFromUi();
                var cdSaveSt = cdState(cdSaveCid, cdSaveChannel);
                var cdSaveSnap = cdSnapshot(cdSaveCid);
                var cdSaveKey = str(payload.key || (el && el.dataset && el.dataset.key) || '');
                var cdPrompts = Object.assign({}, obj(cdSaveChannel && cdSaveChannel.prompts), cdSaveSt.prompts);
                if (cdSaveKey) {
                    // `el` is the Save button, so its value is empty. Read the
                    // prompt textarea itself; local `input` state is the fallback.
                    var cdPromptText = str(cdSaveSt.prompts[cdSaveKey]);
                    // Both the Analyze and Saved panels render a detail view.
                    // Read the textarea in the same panel as the clicked Save
                    // button; a document-wide query can pick the stale copy.
                    var cdScope = el && typeof el.closest === 'function'
                        ? el.closest('.ah-sec-channel') : null;
                    var cdNodes = typeof document !== 'undefined'
                        ? (cdScope || document).querySelectorAll('[data-cd-prompt]') : [];
                    for (var pn = 0; pn < cdNodes.length; pn++) {
                        if (str(cdNodes[pn].getAttribute('data-cd-prompt')) === cdSaveKey) {
                            cdPromptText = str(cdNodes[pn].value);
                            break;
                        }
                    }
                    cdPrompts[cdSaveKey] = cdPromptText;
                }
                await cdSaveBrand(helpers, cdSaveCid, { prompts: cdPrompts }, 'Prompt saved.', cdSaveSnap);
                break;
            }
            case 'cd-prompt-reset': {
                var cdResetCid = str(id || ui.selectedId);
                var cdResetChannel = findChannel(state, cdResetCid) || channelFromUi();
                var cdResetSt = cdState(cdResetCid, cdResetChannel);
                var cdResetSnap = cdSnapshot(cdResetCid);
                var cdResetKey = str(payload.key || (el && el.dataset && el.dataset.key) || '');
                var cdResetPrompts = Object.assign({}, obj(cdResetChannel && cdResetChannel.prompts), cdResetSt.prompts);
                if (cdResetKey) delete cdResetPrompts[cdResetKey];
                delete cdResetSt.prompts[cdResetKey];
                await cdSaveBrand(helpers, cdResetCid, { prompts: cdResetPrompts }, 'Prompt reset to built-in.', cdResetSnap);
                break;
            }
            case 'cd-create':
                await cdCreate(helpers, str(id || ui.selectedId));
                break;
            case 'cd-child-select': {
                // `id` is the child id here; the workspace state belongs to
                // the currently open parent channel.
                var cdSelCid = str(ui.selectedId);
                var cdSelSt = cdState(cdSelCid, findChannel(state, cdSelCid) || channelFromUi());
                var cdSelId = str(payload.id || (el && el.dataset && el.dataset.id) || '');
                var cdAt = cdSelSt.selected.indexOf(cdSelId);
                if (cdAt >= 0) cdSelSt.selected.splice(cdAt, 1); else cdSelSt.selected.push(cdSelId);
                helpers.refresh();
                break;
            }
            case 'cd-child-all':
            case 'cd-child-none': {
                var cdAllCid = str(id || ui.selectedId);
                var cdAllSt = cdState(cdAllCid, findChannel(state, cdAllCid) || channelFromUi());
                cdAllSt.selected = name === 'cd-child-all'
                    ? arr(obj(findChannel(state, cdAllCid)).children).map(function (k) { return str(obj(k).id); }).filter(Boolean)
                    : [];
                helpers.refresh();
                break;
            }
            case 'cd-child-confirm': {
                var cdConfirmCid = str(id || ui.selectedId);
                var cdConfirmSt = cdState(cdConfirmCid, findChannel(state, cdConfirmCid) || channelFromUi());
                if (!cdConfirmSt.selected.length) {
                    cdFail(helpers, 'Select at least one child draft first', null);
                    break;
                }
                // Only children that still exist can be confirmed. `auto`
                // defaults to true in the store, so patching it was a no-op;
                // `selected` is the field the daily run actually reads.
                var cdConfirmLive = {};
                arr(obj(findChannel(state, cdConfirmCid)).children).forEach(function (k) {
                    var kid = str(obj(k).id);
                    if (kid) cdConfirmLive[kid] = true;
                });
                cdConfirmSt.selected = cdConfirmSt.selected.filter(function (kid) { return !!cdConfirmLive[kid]; });
                if (!cdConfirmSt.selected.length) {
                    cdFail(helpers, 'Those child drafts no longer exist', null);
                    break;
                }
                var cdConfirmOk = true;
                for (var ci = 0; ci < cdConfirmSt.selected.length; ci++) {
                    var cdConfirmRes = await act(helpers, 'channels-update', {
                        id: cdConfirmSt.selected[ci], patch: { selected: true }
                    });
                    if (!ok(cdConfirmRes)) cdConfirmOk = false;
                }
                if (cdConfirmOk) {
                    if (ui.cd && ui.cd[cdConfirmCid]) ui.cd[cdConfirmCid].error = '';
                    ui.error = '';
                    ui.success = 'Selected child drafts confirmed for daily runs.';
                } else {
                    cdFail(helpers, 'Could not confirm every selected child draft', null);
                }
                helpers.refresh();
                if (cdConfirmOk && helpers.toast && typeof helpers.toast.success === 'function') {
                    helpers.toast.success(str(ui.success));
                }
                break;
            }
            case 'cd-child-open': {
                var cdOpenId = str(id || (el && el.dataset && el.dataset.id) || payload.id);
                if (cdOpenId && helpers.openLegacy) helpers.openLegacy('saved', cdOpenId);
                break;
            }
            case 'cd-child-delete': {
                // `id` is the child id; do not key parent workspace state by it.
                var cdDelCid = str(ui.selectedId);
                var cdDelSt = cdState(cdDelCid, findChannel(state, cdDelCid) || channelFromUi());
                var cdDelId = str(payload.id || (el && el.dataset && el.dataset.id) || '');
                if (!cdDelId) break;
                if (cdDelSt.confirmDelete !== cdDelId) { cdDelSt.confirmDelete = cdDelId; helpers.refresh(); break; }
                cdDelSt.confirmDelete = '';
                var cdDelRes = await act(helpers, 'channels-delete', { id: cdDelId });
                if (!ok(cdDelRes)) { cdFail(helpers, 'Could not delete the channel draft', cdDelRes); break; }
                cdDelSt.selected = cdDelSt.selected.filter(function (v) { return v !== cdDelId; });
                if (ui.cd && ui.cd[cdDelCid]) ui.cd[cdDelCid].error = '';
                ui.error = '';
                ui.success = 'Channel draft deleted.';
                helpers.refresh();
                if (helpers.toast && typeof helpers.toast.success === 'function') helpers.toast.success('Channel draft deleted.');
                break;
            }
            case 'cd-child-delete-selected': {
                var cdBulkCid = str(id || ui.selectedId);
                var cdBulkSt = cdState(cdBulkCid, findChannel(state, cdBulkCid) || channelFromUi());
                if (!cdBulkSt.selected.length) {
                    cdFail(helpers, 'Select at least one child draft first', null);
                    break;
                }
                if (!cdBulkSt.confirmBulk) { cdBulkSt.confirmBulk = true; helpers.refresh(); break; }
                cdBulkSt.confirmBulk = false;
                var cdBulkOk = true;
                for (var bi = 0; bi < cdBulkSt.selected.length; bi++) {
                    var cdBulkRes = await act(helpers, 'channels-delete', { id: cdBulkSt.selected[bi] });
                    if (!ok(cdBulkRes)) cdBulkOk = false;
                }
                if (cdBulkOk) cdBulkSt.selected = [];
                if (cdBulkOk) {
                    if (ui.cd && ui.cd[cdBulkCid]) ui.cd[cdBulkCid].error = '';
                    ui.error = '';
                    ui.success = 'Selected channel drafts deleted.';
                } else {
                    cdFail(helpers, 'Could not delete every selected child draft', null);
                }
                helpers.refresh();
                if (cdBulkOk && helpers.toast && typeof helpers.toast.success === 'function') {
                    helpers.toast.success(str(ui.success));
                }
                break;
            }
            default:
                break;
        }
    }

    function bind(root, helpers) {
        if (!root) return;
        // ROUND 62: Channel draft inputs update local state on `input` so the
        // document never re-renders mid-typing. The shell still routes the
        // native `change` event through onAction for the durable save.
        // Both Analyze and Saved render a detail view, so bind every stage-8
        // instance; otherwise typing in the second copy never reaches cdState.
        var cdStages = root.querySelectorAll('.ah-sec-channel');
        for (var csi = 0; csi < cdStages.length; csi++) {
            var cdStage = cdStages[csi];
            if (!cdStage || !cdStage.dataset || cdStage.dataset.cdBound === '1') continue;
            cdStage.dataset.cdBound = '1';
            (function (stage) {
                var cdCid = str(stage.getAttribute('data-channel') || ui.selectedId);
                stage.addEventListener('input', function (e) {
                    var t = e.target;
                    if (!t || !t.dataset) return;
                    var st = cdState(cdCid, findChannel(ui.lastState || {}, cdCid) || channelFromUi());
                    if (t.dataset.cdField) {
                        var field = str(t.dataset.cdField);
                        if (['name', 'description', 'logo_prompt', 'banner_prompt'].indexOf(field) >= 0) {
                            st.draft[field] = str(t.value);
                            if (field === 'name') st.selectedName = str(t.value);
                        }
                    } else if (t.dataset.cdPrompt) {
                        st.prompts[str(t.dataset.cdPrompt)] = str(t.value);
                    }
                });
            })(cdStage);
        }
        // Thumbnail Template: keep typing local so textarea/input focus and
        // caret survive. The shell's delegated onAction still receives the
        // change events; both paths write the same values.
        var ttStage = root.querySelector('.ah-sec-thumbnail');
        if (ttStage && ttStage.dataset && ttStage.dataset.ttBound !== '1') {
            ttStage.dataset.ttBound = '1';
            var cid = str(ttStage.getAttribute('data-channel') || ui.selectedId);
            var ttPrompt = ttStage.querySelector('#ap2-tt-prompt');
            if (ttPrompt) {
                ttPrompt.addEventListener('input', function (e) {
                    if (!ui.ttPrompt) ui.ttPrompt = {};
                    ui.ttPrompt[cid] = e.target.value || '';
                    var card = e.target.closest ? e.target.closest('.tt-card') : null;
                    var counter = card ? card.querySelector('.tt-count') : null;
                    if (counter) counter.textContent = String(ui.ttPrompt[cid]).length + ' characters';
                });
            }
            var ttTitle = ttStage.querySelector('#ap2-tt-video-title');
            if (ttTitle) {
                ttTitle.addEventListener('input', function (e) { ttDraft(cid).title = e.target.value || ''; });
            }
            var ttSummary = ttStage.querySelector('#ap2-tt-video-summary');
            if (ttSummary) {
                ttSummary.addEventListener('input', function (e) { ttDraft(cid).summary = e.target.value || ''; });
            }
            var ttAuto = ttStage.querySelector('[data-ap2-action="tt-auto-toggle"]');
            if (ttAuto) {
                ttAuto.addEventListener('change', function (e) {
                    if (!ui.ttAuto) ui.ttAuto = {};
                    ui.ttAuto[cid] = !!e.target.checked;
                });
            }
        }
        // ROUND 59: the Video ideas stage hosts the real Idea Studio. Scope it
        // to the open channel so generate/approve/import act on that channel
        // even though the shell no longer keeps a global selected channel.
        var ideasStage = root.querySelector('.ah-sec-ideas');
        if (ideasStage && window.AP2 && window.AP2.ideas &&
            typeof window.AP2.ideas.bind === 'function') {
            var ideasChannel = findChannel(ui.lastState, ideasStage.getAttribute('data-channel'));
            if (ideasChannel) window.AP2.ideas.bind(ideasStage, ideaStudioHelpers(ideasChannel));
        }
        // ROUND 59: stage 6 hosts the real Metadata command center. Scope it
        // to the open channel; AP2.metadata.bind uses bindOnce so repeated
        // home refreshes stay idempotent on the same stage element.
        var metaStage = root.querySelector('.ah-sec-metadata');
        if (metaStage && window.AP2 && window.AP2.metadata &&
            typeof window.AP2.metadata.bind === 'function') {
            var metaChannel = findChannel(ui.lastState, metaStage.getAttribute('data-channel'));
            if (metaChannel) window.AP2.metadata.bind(metaStage, ideaStudioHelpers(metaChannel));
        }
        // ROUND 62: stage 13 hosts the ported Settings workspace. Its own
        // delegation handles [data-ap2-local] controls so the shell router
        // never double-dispatches them.
        var settingsStage = root.querySelector('.ah-sec-settings .ahs-root');
        if (settingsStage && window.AP2 && window.AP2.settingsStage &&
            typeof window.AP2.settingsStage.bind === 'function') {
            window.AP2.settingsStage.bind(settingsStage, helpers);
        }
        // ROUND 56: the Analyze input feeds the draft as the user types and
        // refreshes the preview card in place (no panel re-render, so focus
        // and caret survive). Enter starts Analyze.
        var sourceGallery = root.querySelector('.vp-source-gallery');
        if (sourceGallery && window.VPSourceTemplates && typeof window.VPSourceTemplates.mount === 'function') {
            var galleryCid = str(sourceGallery.getAttribute('data-channel') || ui.selectedId);
            var sourceToLegacy = {
                layout: 'shot_layouts', map: 'map_animations', look: 'film_looks', motion: 'camera_motion',
                title: 'titles', text: 'on_screen_text', transition: 'transitions', graphic: 'animated_graphics'
            };
            var legacyToSource = {};
            Object.keys(sourceToLegacy).forEach(function (src) { legacyToSource[sourceToLegacy[src]] = src; });
            window.VPSourceTemplates.mount(sourceGallery, {
                initial: legacyToSource[ui.templateCategory] || 'layout',
                onCategory: function (cat) { ui.templateCategory = sourceToLegacy[cat] || ui.templateCategory; },
                onPick: function (cat, tid) {
                    ui.templateCategory = sourceToLegacy[cat] || ui.templateCategory;
                    helpers.action('home-template-pick', {
                        id: galleryCid,
                        category: sourceToLegacy[cat] || cat,
                        template: tid || ''
                    });
                }
            });
        }
        // ROUND 65: additive retention / sound templates on the Autopilot surface.
        var retentionHost = root.querySelector('.vp-retention-gallery');
        if (retentionHost && window.VPRetentionGallery && typeof window.VPRetentionGallery.mount === 'function') {
            window.VPRetentionGallery.mount(retentionHost, {
                onPick: function (family, id) {
                    // ROUND 65: the mount callback is outside the DOM action
                    // router, so write through the engine's channels-update.
                    var pickCid = str(retentionHost.getAttribute('data-channel') || galleryCid || ui.selectedId);
                    var channel = (helpers.allChannels ? helpers.allChannels() : []).filter(function (c) {
                        return c && str(c.id) === pickCid;
                    })[0] || null;
                    if (!channel || !/^(hook_packs|retention_devices|sound_design|sfx_cues)$/.test(family) ||
                        !/^[a-z0-9_-]{1,120}$/.test(str(id))) return;
                    var oldTpl = obj(channel.template);
                    var picks = Object.assign({}, oldTpl.retentionPicks || {});
                    picks[family] = id;
                    Promise.resolve(helpers.action('channels-update', {
                        id: channel.id,
                        patch: { template: Object.assign({}, oldTpl, {
                            retentionTemplatesEnabled: true,
                            retentionPicks: picks
                        }) }
                    })).catch(function () {});
                }
            });
        }
        var sourceInput = root.querySelector('#ap2-home-source');
        if (sourceInput && sourceInput.dataset.ahSourceBound !== '1') {
            sourceInput.dataset.ahSourceBound = '1';
            sourceInput.addEventListener('input', function (e) {
                ui.draft.source = e.target.value || '';
                schedulePreview();
            });
            sourceInput.addEventListener('keydown', function (e) {
                if (e && e.key === 'Enter') {
                    e.preventDefault();
                    analyze(helpers);
                }
            });
        }
        var visual = root.querySelector('#ap2-home-visual');
        if (visual && visual.dataset.ahVisualBound !== '1') {
            visual.dataset.ahVisualBound = '1';
            visual.addEventListener('change', function (e) {
                var box = e.target;
                if (!box || !box.hasAttribute || !box.hasAttribute('data-ap2-visual-source')) return;
                var label = box.closest ? box.closest('.ah-visual-option') : null;
                if (label) label.classList.toggle('checked', !!box.checked);
                ui.draft.visualMode = collectVisualSources(visual);
            });
        }
        // ROUND 40: keep run-default checkboxes in sync on both input and
        // change events; the controller's global change delegation also
        // routes these through onAction, and both paths are idempotent.
        var runControls = root.querySelector('#ap2-home-run-controls');
        if (runControls && runControls.dataset.ahRunBound !== '1') {
            runControls.dataset.ahRunBound = '1';
            var syncRun = function (e) {
                var box = e.target;
                if (!box || !box.classList || !box.classList.contains('ah-run-input')) return;
                var label = box.closest ? box.closest('.ah-run-option') : null;
                if (label) label.classList.toggle('checked', !!box.checked);
                if (box.id === 'ap2-home-test-mode') {
                    ui.draft.testMode = !!box.checked;
                } else {
                    ui.draft.webProviders = collectWebProviders(runControls);
                }
            };
            runControls.addEventListener('input', syncRun);
            runControls.addEventListener('change', syncRun);
        }
        var search = root.querySelector('#ap2-home-template-search');
        if (search && search.dataset.ahInputBound !== '1') {
            search.dataset.ahInputBound = '1';
            // Refresh from filteredTemplates() so matches past the first 12 render,
            // then restore focus/caret because _renderAll() replaces this input.
            search.addEventListener('input', function (e) {
                ui.templateQuery = e.target.value || '';
                var caret = e.target.selectionStart;
                helpers.refresh();
                var next = document.getElementById('ap2-home-template-search');
                if (next) {
                    next.focus();
                    if (caret !== null) { try { next.setSelectionRange(caret, caret); } catch (_) {} }
                }
            });
        }
        // Transcript Intelligence: keep typing and full-text expansion local so
        // the search field never loses focus/caret during a refresh.
        var trSearch = root.querySelector('#ap2-home-transcript-search');
        if (trSearch && trSearch.dataset.ahTrBound !== '1') {
            trSearch.dataset.ahTrBound = '1';
            trSearch.addEventListener('input', function (e) {
                var tr = trState((trActiveChannel() && str(trActiveChannel().id)) || '');
                tr.query = e.target.value || '';
                trRepaint(helpers);
            });
        }
        var trList = root.querySelector('#ap2-home-transcript-list');
        if (trList && trList.dataset.ahTrBound !== '1') {
            trList.dataset.ahTrBound = '1';
            trList.addEventListener('toggle', function (e) {
                var d = e.target;
                if (!d || !d.classList || !d.classList.contains('ah-ti-details')) return;
                var tid = str(d.getAttribute('data-tid') || '');
                if (tid) {
                    if (d.open) ui.openTranscripts[tid] = true;
                    else delete ui.openTranscripts[tid];
                }
            }, true);
        }
        // ROUND 59: research-only local interactions. These controls do not
        // carry data-ap2-action, so the shell never double-dispatches them.
        if (root.dataset && root.dataset.ahrBound !== '1') {
            root.dataset.ahrBound = '1';
            var slotFrom = function (target) {
                var node = target;
                while (node && node !== root) {
                    if (node.getAttribute && node.getAttribute('data-ap-slot')) return node.getAttribute('data-ap-slot');
                    node = node.parentNode;
                }
                return '';
            };
            root.addEventListener('click', function (e) {
                var slot = slotFrom(e.target);
                if (slot) { ui.researchSlot = slot; helpers.refresh(); }
            });
            root.addEventListener('keydown', function (e) {
                if (e.key !== 'Enter' && e.key !== ' ') return;
                var slot = slotFrom(e.target);
                if (slot) { e.preventDefault(); ui.researchSlot = slot; helpers.refresh(); }
            });
            root.addEventListener('toggle', function (e) {
                var d = e.target;
                if (!d || !d.getAttribute) return;
                var key = d.getAttribute('data-ahr-fold');
                if (!key) return;
                if (d.open) ui.researchFolds[key] = true; else delete ui.researchFolds[key];
            }, true);
        }
        if (window.ShotTemplateUI && typeof window.ShotTemplateUI.bindPreviews === 'function') {
            window.ShotTemplateUI.bindPreviews(root);
        }
    }

    AP2.home = {
        // The old overview render() is gone: analyze / saved / detail are the
        // only surfaces, each drawn by renderView(key).
        bind: bind, onAction: onAction,
        focusAnalyze: focusAnalyze, isRunning: isRunning,
        trackerState: function () { return ui.live; },
        // ROUND 56: one home module, three surfaces (analyze / saved / detail).
        renderView: renderView, setView: setView, showSavedList: showSavedList, openDetail: openDetail
    };
    /* Panel modules: the shell resolves every [data-ap2-action] inside
       #ap2-panel-analyze / #ap2-panel-saved by these names. */
    function panelModule(key) {
        return {
            render: function (state, helpers) { return renderView(key, state, helpers); },
            bind: bind,
            onAction: function (action, el, helpers, payload) { return onAction(action, el, helpers, payload || {}); }
        };
    }
    AP2.analyze = panelModule('analyze');
    AP2.saved = panelModule('saved');
}());
