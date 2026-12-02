/*!
 * ap-settings-stage.js — ROUND 62 Settings stage for saved-channel View 13.
 *
 * Ports the reference a-b-v4 Settings tab (avatar, test length, voice, schedule,
 * visuals, dubbing, settings care, portability, Prompts Studio, test-all,
 * freshness, diagnostics) into the live Autopilot Home stage. Every persisted
 * change goes through helpers.action; no engine, IPC or research code is
 * touched. Controls carry data-ap2-local="1" so the shell router ignores them.
 *
 * Exposes window.AP2.settingsStage and a CommonJS export for Node harnesses.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module && module.exports) module.exports = api;
  if (root) {
    root.AP2 = root.AP2 || {};
    root.AP2.settingsStage = api;
  }
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
  'use strict';

  /* The ten reference keys and labels are kept byte-for-byte. Prompts are
   * written to channel.prompts through the existing channels-update allow-list
   * because stage 8 (Channel draft) and the engine read that map; writing to
   * state.settings.prompts would produce a saved-looking no-op. */
  var PROMPT_TABS = [
    ['angle_micro', '3 · Micro niche'],
    ['angle_bend', '3 · Niche bending'],
    ['phase1', '4 · Script template'],
    ['phase2', '5 · Video ideas'],
    ['phase3', '6 · Metadata'],
    ['thumbnail', '7 · Thumbnail analysis'],
    ['brand_names', '8 · Channel names'],
    ['brand_description', '8 · Description'],
    ['brand_logo', '8 · Logo 1:1'],
    ['brand_banner', '8 · Banner 16:9']
  ];
  var BUILTIN_PROMPTS = {
    angle_micro: 'ANGLE: A narrow, repeatable subject for this channel.\nSCORE: 1-10 for demand, originality and fit.\nTITLES: Three specific titles.\n',
    angle_bend: 'ANGLE: An unexpected but credible bend of the niche.\nSCORE: 1-10 for demand, originality and fit.\nTITLES: Three specific titles.\n',
    phase1: 'Write a narration script for {VIDEO_TITLE}.\nSummary: {VIDEO_SUMMARY}\nOpen with a hook, then deliver three distinct sections and a clean close.',
    phase2: 'Suggest ten video ideas for {VIDEO_TITLE}.\nContext: {VIDEO_SUMMARY}\nEach idea needs a title, an angle and a reason it will be watched.',
    phase3: 'Write metadata for {VIDEO_TITLE}.\nSummary: {VIDEO_SUMMARY}\nReturn a description, tags and formatting rules.',
    thumbnail: 'Design three thumbnail layouts for {VIDEO_TITLE}.\nUse the summary: {VIDEO_SUMMARY}\nGround every claim in: {SPECIFIC_QUOTATIONS}\n',
    brand_names: 'NAME: A short channel name.\nBEST: The single best name and why.',
    brand_description: 'Write a channel description for {CHANNEL_NAME}. Keep it specific and under 300 words.',
    brand_logo: 'Design a 1:1 logo for {CHANNEL_NAME}. describe shapes, colours and text clearly.',
    brand_banner: 'Design a 16:9 banner for {CHANNEL_NAME}. Keep key elements inside the safe area.'
  };
  /* The Channel draft module owns the four brand prompt defaults. Read them
   * at use time so Settings and stage 8 can never drift apart. */
  function builtinPrompt(key) {
    var cdi = typeof window !== 'undefined' ? window.ChannelDraftIntelligence : null;
    var live = cdi && cdi.DEFAULT_PROMPTS ? str(cdi.DEFAULT_PROMPTS[key]) : '';
    return live || str(BUILTIN_PROMPTS[key] || '');
  }
  var DUB_LANGS = [
    'English', 'Spanish', 'French', 'German', 'Japanese', 'Urdu', 'Hindi',
    'Arabic', 'Portuguese', 'Italian', 'Chinese', 'Korean', 'Russian',
    'Turkish', 'Indonesian'
  ];
  var VISUAL_MODES = [
    ['web', 'Web Images'], ['stock_images', 'Stock Images'],
    ['videos', 'HD Stock Videos'], ['ai_images', 'AI Images'], ['ai_videos', 'AI Videos']
  ];
  var WEEK_DAYS = [['mon', 'Mon'], ['tue', 'Tue'], ['wed', 'Wed'], ['thu', 'Thu'],
    ['fri', 'Fri'], ['sat', 'Sat'], ['sun', 'Sun']];
  var DEFAULTS = {
    testLengthMinutes: 1, voiceMode: 'automatic', voiceGender: 'male',
    videosPerDay: 1, targetLengthMin: '', targetLengthMax: '', weekPlan: {},
    visualModeInherit: true, videoBuildMode: 'full_visuals',
    dubbingFollowMain: true, dubbingLanguages: [], weeklyRefresh: false,
    avatarThumbnails: false, avatarPromptSaved: false, avatarPromptSavedAt: ''
  };
  var LIMIT = { short: 120, text: 2000, prompt: 20000, guide: 2000, list: 50, log: 60, json: 2000000, download: 2000000, depth: 12 };

  /* Module memory: drafts survive shell refreshes; ui holds non-persisted
   * stage state. Both are keyed by channel so switching channels never leaks. */
  var mem = { drafts: {}, ui: {}, ctx: null, timers: {} };

  /* ------------------------------------------------------------- utilities */
  function str(v) { return v === null || v === undefined ? '' : String(v); }
  function arr(v) { return Array.isArray(v) ? v : []; }
  function obj(v) { return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; }
  function num(v, fallback) {
    var n = typeof v === 'number' ? v : parseFloat(v);
    return Number.isFinite(n) ? n : (fallback === undefined ? 0 : fallback);
  }
  function intIn(v, fallback, lo, hi) {
    return Math.max(lo, Math.min(hi, Math.round(num(v, fallback))));
  }
  function text(v, max) { return str(v).slice(0, max || LIMIT.text); }
  function finiteText(v) {
    var n = Number(v);
    return Number.isFinite(n) ? String(n) : '';
  }
  function escHtml(v) {
    return str(v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' }[c];
    });
  }
  function escOf(helpers) {
    return helpers && typeof helpers.esc === 'function' ? helpers.esc : escHtml;
  }
  function okRes(res) { return !!res && res.ok !== false; }
  function say(helpers, good, msg) {
    if (!helpers || !helpers.toast) return;
    if (good && typeof helpers.toast.success === 'function') helpers.toast.success(msg);
    else if (!good && typeof helpers.toast.error === 'function') helpers.toast.error(msg);
  }
  function confirmYes(msg) {
    try { return typeof window === 'undefined' || typeof window.confirm !== 'function' || window.confirm(msg); }
    catch (_) { return true; }
  }
  function nowISO() {
    try { return new Date().toISOString(); } catch (_) { return ''; }
  }
  function daysSince(value) {
    var t = new Date(value);
    if (!value || isNaN(t.getTime())) return Infinity;
    return (Date.now() - t.getTime()) / 86400000;
  }
  function ageLabel(value) {
    var days = daysSince(value);
    if (!Number.isFinite(days)) return 'never';
    if (days < 1) return 'today';
    return Math.floor(days) + 'd ago';
  }
  function safeJson(value, limit) {
    var out;
    try { out = JSON.stringify(value, null, 2); } catch (_) { out = '{}'; }
    return str(out).slice(0, limit || LIMIT.json);
  }
  function pickText(src, keys, fallback) {
    var o = obj(src);
    for (var i = 0; i < keys.length; i++) if (o[keys[i]] !== undefined && o[keys[i]] !== null && str(o[keys[i]])) return text(o[keys[i]], LIMIT.short);
    return fallback || '';
  }
  function listOf(value, max, len) {
    return arr(value).slice(0, max || LIMIT.list).map(function (v) { return text(v, len || LIMIT.short); }).filter(Boolean);
  }
  function keyOf(cid, field, extra) {
    return str(cid) + '::' + field + (extra ? '::' + str(extra) : '');
  }
  function draft(cid, field, fallback, extra) {
    var k = keyOf(cid, field, extra);
    return Object.prototype.hasOwnProperty.call(mem.drafts, k) ? mem.drafts[k] : fallback;
  }
  function setDraft(cid, field, value, extra) { mem.drafts[keyOf(cid, field, extra)] = text(value, LIMIT.prompt); }
  function clearDraft(cid, field, extra) { delete mem.drafts[keyOf(cid, field, extra)]; }
  function uiState(cid) {
    if (!mem.ui[keyOf(cid, 'ui')]) {
      mem.ui[keyOf(cid, 'ui')] = {
        promptTab: 'phase1', diagnostics: '', testResults: [],
        exportPath: '', perDaySavedAt: 0, freshnessAt: ''
      };
    }
    return mem.ui[keyOf(cid, 'ui')];
  }
  function channelsOf(state) {
    var out = [];
    arr(obj(state).channels).forEach(function (c) {
      if (!c || c.deletedAt) return;
      out.push(c);
      arr(c.children).forEach(function (k) { if (k && !k.deletedAt) out.push(k); });
    });
    return out;
  }
  function findChannel(state, cid) {
    var list = channelsOf(state);
    for (var i = 0; i < list.length; i++) if (str(obj(list[i]).id) === str(cid)) return list[i];
    return null;
  }
  function settingsOf(state) { return obj(obj(state).settings); }
  function extrasOf(state, cid) { return obj(obj(settingsOf(state).channels)[str(cid)]); }
  function extraValue(state, cid, key, fallback) {
    var e = extrasOf(state, cid);
    return e[key] === undefined || e[key] === null ? fallback : e[key];
  }
  function voiceObject(channel) {
    var v = obj(channel).voice;
    if (typeof v === 'string') return { name: v };
    return obj(v);
  }
  function voiceText(channel) {
    var v = voiceObject(channel);
    return str(v.name || v.text || v.voice || v.id);
  }
  function voiceOf(channel) {
    var v = voiceObject(channel);
    return { name: voiceText(channel), mode: str(v.mode || 'automatic'), gender: str(v.gender || 'male') };
  }
  /* The engine's variety-update allow-list uses woman/man, while this stage
   * exposes Man/Woman as male/female. Translate at the write boundary. */
  function engineGender(value) {
    return str(value).toLowerCase() === 'female' || str(value).toLowerCase() === 'woman' ? 'woman' : 'man';
  }
  function insight(channel, key) { return obj(obj(channel).insights)[key]; }

  /* ----------------------------------------------------------- data helpers */
  function testMinutes(channel, state, cid) {
    var raw = draft(cid, 'testLength', extraValue(state, cid, 'testLengthMinutes', 1));
    var n = parseFloat(raw);
    if (!Number.isFinite(n) || n <= 0) n = 1;
    return n < 1 ? 0.5 : Math.min(60, Math.floor(n));
  }
  /* Pure reference-equivalent helpers used by the QA harness. */
  function pureTestMinutes(value) {
    var n = parseFloat(value);
    if (!Number.isFinite(n) || n <= 0) return 1;
    if (n < 1) return 0.5;
    return Math.min(60, Math.floor(n));
  }
  function testBandLabel(value) {
    var n = pureTestMinutes(value);
    if (n === 0.5) return '30 seconds (67–82 words)';
    if (n === 1) return '1 minute (100–150 words)';
    return n + ' minutes (' + Math.round(n * 135).toLocaleString() + '–' + Math.round(n * 165).toLocaleString() + ' words)';
  }
  function buildModeLabel(mode) {
    return mode === 'audio_static_thumbnail' ? 'Audio + one static thumbnail'
      : 'Full visuals (script → scenes → video)';
  }
  function testBand(channel, state, cid) {
    var s = state || { settings: { channels: { '': { testLengthMinutes: obj(channel).testLengthMinutes } } } };
    return testBandLabel(testMinutes(channel, s, cid || ''));
  }
  function freshnessStaleCount(value) {
    return freshnessRows(value).filter(function (r) { return r.stale === true; }).length;
  }
  function promptLint(tab, value) {
    var body = str(value);
    return tokensFor(tab).map(function (token) { return { token: token, ok: body.indexOf(token) >= 0 }; });
  }
  function summaryRows(value, kind) {
    if (Array.isArray(value)) {
      return value.slice(0, LIMIT.list).map(function (row) {
        return row && typeof row === 'object' ? careValue(row, 0) : text(row, LIMIT.text);
      });
    }
    var root = obj(value);
    if (root.settings && typeof root.settings === 'object') root = obj(root.settings);
    var care = obj(root.care);
    var nested = obj(kind === 'changes'
      ? (root.changes || root.changeLog || care.changes || care.changeLog)
      : (root.summaries || root.summary || care.summaries || care.summary));
    var rows = Array.isArray(nested.rows) ? nested.rows
      : (Array.isArray(nested) ? nested
        : (Array.isArray(root.rows) ? root.rows : (Array.isArray(root) ? root : [])));
    return rows.slice(0, LIMIT.list).map(function (row) {
      if (row && typeof row === 'object' && !Array.isArray(row)) {
        var out = {};
        Object.keys(row).slice(0, 12).forEach(function (k) { out[text(k, LIMIT.short)] = careValue(row[k], 0); });
        return out;
      }
      return text(row, LIMIT.text);
    });
  }
  function settingsSummary(value) { return summaryRows(value, 'summaries'); }
  function changeLogRows(value) { return summaryRows(value, 'changes'); }
  function pinnedLangs(channel) {
    const c = obj(channel);
    const langs = c.dubbingLanguages !== undefined ? c.dubbingLanguages : c.dubbing_languages;
    return Array.isArray(langs) ? listOf(langs, LIMIT.list, LIMIT.short) : null;
  }
  function dubbingPinned(channel) { return pinnedLangs(channel) !== null; }
  function dubbingEffective(channel, mainLanguages) {
    const pinned = pinnedLangs(channel);
    return pinned !== null ? pinned : listOf(mainLanguages, LIMIT.list, LIMIT.short);
  }
  function freshnessRows(state) {
    /* Harnesses and imported diagnostics may hand us a plain freshness row
     * array (or {rows:[...]}); accept that shape without losing the stale
     * flag, while the live stage keeps passing the full app state. */
    var src = state && Array.isArray(state.rows) ? state.rows : state;
    if (Array.isArray(src)) {
      return src.slice(0, LIMIT.list).map(function (row) {
        var r = obj(row);
        return {
          id: str(r.id), name: str(r.name || r.channel || r.id),
          researchedAt: str(r.researchedAt || r.age_label || r.insights_age),
          ageLabel: str(r.ageLabel || r.age_label || ageLabel(r.researchedAt)),
          videos: arr(r.videos).length || num(r.videos, 0),
          transcripts: arr(r.transcripts).length || num(r.transcripts, 0),
          ideas: arr(r.ideas).length || num(r.ideas, 0),
          snapshots: arr(r.snapshots).length || num(r.snapshots, 0),
          stale: r.stale === true
        };
      });
    }
    return channelsOf(state).map(function (c) {
      var research = obj(arr(obj(c).research)[0]);
      var at = obj(c).researchedAt || research.researchedAt || research.createdAt || research.generatedAt || obj(c).lastResearchAt;
      var days = daysSince(at);
      return {
        id: str(obj(c).id), name: str(obj(c).name || obj(c).handle || obj(c).id),
        researchedAt: str(at), ageLabel: ageLabel(at),
        videos: arr(research.videos).length,
        transcripts: arr(obj(c).transcripts).length + arr(research.transcripts).length,
        ideas: arr(obj(c).ideas).length,
        snapshots: arr(obj(c).researchSnapshots).length,
        stale: !Number.isFinite(days) || days > 7
      };
    });
  }
  function effectiveLangs(channel, state, cid) {
    var follow = !!extraValue(state, cid, 'dubbingFollowMain', DEFAULTS.dubbingFollowMain);
    if (!follow) return listOf(extraValue(state, cid, 'dubbingLanguages', []), LIMIT.list, LIMIT.short);
    return listOf(obj(channel).dubbingLanguages, LIMIT.list, LIMIT.short);
  }
  function tokensFor(tab) {
    if (tab === 'thumbnail') return ['{VIDEO_TITLE}', '{VIDEO_SUMMARY}', '{SPECIFIC_QUOTATIONS}'];
    if (tab === 'angle_micro' || tab === 'angle_bend') return ['ANGLE:', 'SCORE:', 'TITLES:'];
    if (tab === 'brand_names') return ['NAME:', 'BEST:'];
    if (str(tab).indexOf('brand_') === 0) return ['{CHANNEL_NAME}'];
    return ['{VIDEO_TITLE}', '{VIDEO_SUMMARY}'];
  }
  function promptValue(state, channel, cid, tab) {
    // The live consumer (stage 8 Channel draft) reads channel.prompts through
    // autopilotEngine's channels-update allow-list. state.settings.prompts was
    // write-only here, so edits appeared saved but never reached a generation.
    var fallback = tab === 'thumbnail' ? str(obj(channel).thumbnailPromptInstructions)
      : str(obj(obj(channel).prompts)[tab]);
    return draft(cid, 'prompt', fallback, tab);
  }
  function buildModeOf(state, cid) {
    var v = str(extraValue(state, cid, 'videoBuildMode', DEFAULTS.videoBuildMode));
    return v === 'audio_static_thumbnail' ? v : 'full_visuals';
  }
  function settingsPatch(state, cid, patch, what) {
    var s = settingsOf(state);
    var channels = obj(s.channels);
    var next = Object.assign({}, channels);
    next[str(cid)] = Object.assign({}, obj(next[str(cid)]), patch);
    var log = arr(s.changeLog).slice(-(LIMIT.log - 1));
    log.push({ at: nowISO(), channelId: str(cid), what: text(what, LIMIT.short) });
    // autopilotEngine's settings-update reads `payload.patch`. Omitting the
    // wrapper returns ok() but writes nothing, which is worse than a failure.
    return { patch: { settings: { channels: next, changeLog: log } } };
  }
  /* Bounded, depth-limited copy used only for pasted JSON. The engine's plain()
   * is a structural copy, not a length guard, so string/list limits live here. */
  function careValue(value, depth) {
    var d = num(depth, 0);
    // Four levels silently destroyed legitimate settings snapshots (weekPlan,
    // savedSets.extras.channels...). Keep a hard bound, but deep enough for
    // real exports; string/list caps still prevent payload bombs.
    if (d > LIMIT.depth) return null;
    if (Array.isArray(value)) return value.slice(0, LIMIT.list).map(function (v) { return careValue(v, d + 1); });
    if (value && typeof value === 'object') {
      var out = {};
      Object.keys(value).slice(0, 60).forEach(function (k) { out[text(k, LIMIT.short)] = careValue(value[k], d + 1); });
      return out;
    }
    if (typeof value === 'string') return text(value, LIMIT.prompt);
    if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
    if (typeof value === 'boolean') return value;
    return null;
  }
  /* Prompts Studio, bundle-import and stage 8 all consume one shape: the ten
   * canonical tab keys, each a LIMIT.prompt string, stored on channel.prompts.
   * Care import/export must use the same normalization instead of inventing a
   * second prompt shape or writing the dead state.settings.prompts map. */
  function carePrompts(value) {
    var src = obj(value);
    var out = {};
    PROMPT_TABS.forEach(function (p) {
      var k = p[0];
      if (typeof src[k] === 'string') out[k] = text(str(src[k]), LIMIT.prompt);
    });
    return out;
  }
  /* All ten tabs in one bounded bundle. thumbnail lives on its own channel
   * field, so read it through promptValue exactly like Prompts Studio does. */
  function carePromptBundle(state, channel, cid) {
    var out = {};
    PROMPT_TABS.forEach(function (p) {
      out[p[0]] = text(str(promptValue(state, channel, cid, p[0])), LIMIT.prompt);
    });
    return out;
  }
  /* Mirror bundle-import: nine keys go to channel.prompts, thumbnail goes to
   * the allow-listed thumbnailPromptInstructions field in the SAME patch. */
  function carePromptPatch(value) {
    var normalized = carePrompts(value);
    var prompts = {};
    var patch = {};
    PROMPT_TABS.forEach(function (p) {
      var k = p[0];
      if (!Object.prototype.hasOwnProperty.call(normalized, k)) return;
      if (k === 'thumbnail') patch.thumbnailPromptInstructions = normalized[k];
      else prompts[k] = normalized[k];
    });
    if (Object.keys(prompts).length) patch.prompts = prompts;
    return patch;
  }
  function settingsPatchAll(state, cids, patches, what) {
    var s = settingsOf(state);
    var channels = Object.assign({}, obj(s.channels));
    arr(cids).forEach(function (cid, i) {
      channels[str(cid)] = Object.assign({}, obj(channels[str(cid)]), obj(patches[i]));
    });
    var log = arr(s.changeLog).slice(-(LIMIT.log - 1));
    log.push({ at: nowISO(), channelId: '', what: text(what, LIMIT.short) });
    return { patch: { settings: { channels: channels, changeLog: log } } };
  }

  /* ---------------------------------------------------------------- markup */
  function btn(esc, action, label, extra, cls) {
    return '<button type="button" class="ahs-btn ' + str(cls || 'ahs-btn-ghost') +
      '" data-ap2-local="1" data-ahs-action="' + esc(action) + '"' + (extra ? ' ' + extra : '') +
      '>' + esc(label) + '</button>';
  }
  function input(esc, action, type, value, field, extra, cls) {
    return '<input type="' + esc(type) + '" class="ahs-input ' + str(cls || '') +
      '" data-ap2-local="1" data-ahs-action="' + esc(action) + '" data-ahs-field="' +
      esc(field) + '" value="' + esc(value) + '"' + (extra ? ' ' + extra : '') + ' />';
  }
  function select(esc, action, options, chosen, extra) {
    return '<select class="ahs-select" data-ap2-local="1" data-ahs-action="' + esc(action) + '"' +
      (extra ? ' ' + extra : '') + '>' + options.map(function (o) {
        return '<option value="' + esc(o[0]) + '"' + (str(chosen) === str(o[0]) ? ' selected' : '') +
          '>' + esc(o[1]) + '</option>';
      }).join('') + '</select>';
  }
  function check(esc, action, field, on, label, extra) {
    return '<label class="ahs-check"><input type="checkbox" data-ap2-local="1" data-ahs-action="' +
      esc(action) + '" data-ahs-field="' + esc(field) + '"' + (on ? ' checked' : '') +
      (extra ? ' ' + extra : '') + ' /><span>' + esc(label) + '</span></label>';
  }
  function field(esc, label, control, hint) {
    return '<label class="ahs-field"><span class="ahs-label">' + esc(label) + '</span>' + control +
      (hint ? '<small class="ahs-hint">' + esc(hint) + '</small>' : '') + '</label>';
  }
  function card(name, body, note) {
    return '<section class="ahs-card" data-ahs-card="' + escHtml(name) + '"><h4>' + escHtml(name) +
      '</h4>' + body + (note ? '<p class="ahs-hint">' + escHtml(note) + '</p>' : '') + '</section>';
  }
  function area(esc, action, fieldName, value, extra, cls) {
    return '<textarea class="ahs-textarea ' + str(cls || '') + '" data-ap2-local="1" data-ahs-action="' +
      esc(action) + '" data-ahs-field="' + esc(fieldName) + '"' + (extra ? ' ' + extra : '') + '>' +
      esc(value) + '</textarea>';
  }

  function avatarCard(esc, cid, channel, state) {
    var hasClip = !!str(obj(channel).avatarPath);
    var on = !!obj(channel).avatarOn;
    var thumbs = !!extraValue(state, cid, 'avatarThumbnails', false);
    var saved = !!extraValue(state, cid, 'avatarPromptSaved', false);
    var guide = draft(cid, 'avatarGuide', str(obj(channel).avatarPrompt || BUILTIN_PROMPTS.thumbnail));
    var others = channelsOf(state).filter(function (c) { return str(obj(c).id) !== str(cid); });
    var options = [['', 'Copy prompt from another channel…']].concat(others.map(function (c) {
      return [str(obj(c).id), str(obj(c).name || obj(c).id) +
        (obj(obj(settingsOf(state).channels)[str(obj(c).id)]).avatarPromptSaved ? ' (saved)' : '')];
    }));
    var body = '<p class="ahs-hint">This channel\'s own clip is trimmed to 4 seconds and stamped every 40 seconds. ' +
      'Its audio stays muted; the video\'s own audio keeps playing.</p>' +
      '<div class="ahs-row">' + btn(esc, 'avatar-pick', hasClip ? 'Replace clip' : 'Add clip', '', 'ahs-btn-primary') +
      (hasClip ? btn(esc, 'avatar-remove', 'Remove clip') : '') +
      btn(esc, 'avatar-toggle', on ? 'Overlay: On' : 'Overlay: Off', '', on ? 'ahs-btn-primary' : '') + '</div>' +
      check(esc, 'avatar-thumb', 'avatarThumbnails', thumbs, 'Avatar person in thumbnails (Flow reference)') +
      '<p class="ahs-hint">Status: ' + esc(!hasClip ? 'No clip yet — overlay counts as Off' : (on ? 'Overlay ON' : 'Clip saved but overlay OFF')) +
      (thumbs ? (hasClip ? ' · person in thumbnails ON' : ' · person in thumbnails ticked but treated OFF (no clip)') : '') + '</p>' +
      '<div class="ahs-subhead">Avatar thumbnail prompt</div>' +
      '<p class="ahs-hint">Sent with every thumbnail while the option above is on. ' +
      (saved ? 'Saved custom prompt (' + esc(text(extraValue(state, cid, 'avatarPromptSavedAt', ''), 40)) + ').' : 'Default prompt — nothing saved for this channel yet.') + '</p>' +
      area(esc, 'avatar-guide-input', 'avatarGuide', guide, 'rows="6" spellcheck="false"') +
      '<div class="ahs-row">' + btn(esc, 'avatar-guide-save', 'Save prompt', '', 'ahs-btn-primary') +
      select(esc, 'avatar-guide-copy', options, '', 'data-ahs-copy="1" aria-label="Copy avatar thumbnail prompt from another channel"') +
      btn(esc, 'avatar-guide-reset', 'Reset to default') + '</div>';
    return card('Avatar for this channel', body);
  }

  function testCard(esc, cid, channel, state) {
    var n = testMinutes(channel, state, cid);
    var quick = [0.5, 1, 5, 7, 10, 20].map(function (v) {
      return btn(esc, 'test-quick', v === 0.5 ? '30s' : v + ' min', 'data-value="' + v + '" aria-pressed="' + (n === v ? 'true' : 'false') + '"',
        n === v ? 'ahs-btn-primary' : '');
    }).join('');
    var body = '<p class="ahs-hint">Narration length when Test mode is on. Type minutes (0.5–60), press Save, or tap a quick choice.</p>' +
      '<div class="ahs-row">' + input(esc, 'test-length-input', 'number', finiteText(n), 'testLength',
        'min="0.5" max="60" step="0.5"', 'ahs-input-sm') +
      '<span class="ahs-unit">minutes</span>' + btn(esc, 'test-save', 'Save', '', 'ahs-btn-primary') + '</div>' +
      '<div class="ahs-row">' + quick + '</div>' +
      '<p class="ahs-hint">Now: ' + esc(testBand(channel, state, cid)) + '. Test mode is ' + (obj(channel).testMode ? 'ON' : 'OFF') +
      ' — switch it with the test chip on the channel card.</p>';
    return card('Test mode length', body);
  }

  function voiceCard(esc, cid, channel, state) {
    var v = voiceOf(channel);
    var name = draft(cid, 'voiceText', v.name || pickText(obj(state).settings, ['defaultVoice'], ''));
    var mode = str(extraValue(state, cid, 'voiceMode', v.mode || DEFAULTS.voiceMode));
    var gender = str(extraValue(state, cid, 'voiceGender', v.gender || DEFAULTS.voiceGender));
    if (['automatic', 'manual'].indexOf(mode) < 0) mode = 'automatic';
    if (['male', 'female'].indexOf(gender) < 0) gender = 'male';
    var body = '<p class="ahs-hint">Every video of this channel is spoken with this voice.</p>' +
      field(esc, 'Voice text', input(esc, 'voice-input', 'text', name, 'voiceText', 'maxlength="' + LIMIT.short + '"')) +
      '<div class="ahs-row">' +
      field(esc, 'Voice mode', select(esc, 'voice-mode', [['automatic', 'Automatic'], ['manual', 'Manual']], mode)) +
      field(esc, 'Voice gender', select(esc, 'voice-gender', [['male', 'Man'], ['female', 'Woman']], gender)) + '</div>' +
      '<div class="ahs-row">' + btn(esc, 'voice-save', 'Save voice', '', 'ahs-btn-primary') + '</div>' +
      '<p class="ahs-hint">Now: ' + esc(name || 'default') + ' · ' + esc(mode) + ' · ' + esc(gender) + '.</p>';
    return card('Voice for this channel', body);
  }

  function perDayCard(esc, cid, channel, state) {
    var sched = obj(obj(channel).schedule);
    var per = intIn(draft(cid, 'perDay', num(sched.videosPerDay, 1)), num(sched.videosPerDay, 1), 0, 50);
    var savedAt = uiState(cid).perDaySavedAt;
    var week = obj(extraValue(state, cid, 'weekPlan', {}));
    var todayKey = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'][new Date().getDay()];
    var paused = [];
    if (week[todayKey] !== undefined) paused.push('today\'s weekday plan');
    if (num(obj(channel).dailyCap, 0) > 0) paused.push('the daily cap');
    var body = '<p class="ahs-hint">How many finished videos this channel produces each day. Videos per day is in charge of today\'s plan.</p>' +
      '<div class="ahs-row">' + btn(esc, 'perday-step', '−', 'data-delta="-1"', 'ahs-btn-step') +
      input(esc, 'perday-input', 'number', per, 'perDay', 'min="0" max="50"', 'ahs-input-sm') +
      btn(esc, 'perday-step', '+', 'data-delta="1"', 'ahs-btn-step') +
      btn(esc, 'perday-save', 'Save', '', 'ahs-btn-primary') +
      '<span class="ahs-stamp"' + (Date.now() - savedAt < 2500 ? '' : ' hidden') + '>✓ Saved</span></div>' +
      '<p class="ahs-hint">' + esc(text(obj(channel).todayLabel || obj(channel).today_label, LIMIT.short)) + '</p>' +
      (paused.length ? '<p class="ahs-hint">ℹ ' + esc(paused.join(' and ')) + ' saved but paused — Videos per day decides today\'s plan.</p>' : '');
    return card('Videos per day', body);
  }

  function lengthCard(esc, cid, channel, state) {
    var lo = draft(cid, 'lenMin', str(extraValue(state, cid, 'targetLengthMin', '')));
    var hi = draft(cid, 'lenMax', str(extraValue(state, cid, 'targetLengthMax', '')));
    var body = '<p class="ahs-hint">Match the competitor (' + esc(text(insight(channel, 'length_range_label') || 'research the channel first', LIMIT.short)) + '). Leave empty to follow research.</p>' +
      '<div class="ahs-row">' +
      input(esc, 'length-input', 'number', lo, 'lenMin', 'min="0" max="600" placeholder="' + esc(finiteText(insight(channel, 'length_min_minutes'))) + '"') +
      '<span class="ahs-unit">to</span>' +
      input(esc, 'length-input', 'number', hi, 'lenMax', 'min="0" max="600" placeholder="' + esc(finiteText(insight(channel, 'length_max_minutes'))) + '"') +
      '<span class="ahs-unit">minutes</span>' + btn(esc, 'length-save', 'Save', '', 'ahs-btn-primary') + '</div>' +
      '<p class="ahs-hint">Short scripts are lengthened automatically, not rewritten.</p>';
    return card('Video length', body);
  }

  function weekCard(esc, cid, state) {
    var plan = obj(extraValue(state, cid, 'weekPlan', {}));
    var cells = WEEK_DAYS.map(function (d) {
      var v = plan[d[0]];
      return field(esc, d[1], input(esc, 'week-input', 'number', draft(cid, 'week-' + d[0], v === undefined ? '' : finiteText(v)),
        'week-' + d[0], 'min="0" max="50" data-day="' + esc(d[0]) + '"', 'ahs-input-sm'));
    }).join('');
    var body = '<p class="ahs-hint">Paused: Videos per day is in charge. These numbers stay stored as an optional extra.</p>' +
      '<div class="ahs-week">' + cells + '</div>' +
      '<div class="ahs-row">' + btn(esc, 'week-save', 'Save week plan', '', 'ahs-btn-primary') + '</div>';
    return card('Plan for each weekday', body);
  }

  /* The engine resolves inherit to web at job time and does not re-read main
   * settings. Resolve the live main-page choice here and store the concrete
   * mode so the saved channel and the rendered videos agree. */
  function mainVisualMode(state) {
    var raw = str(pickText(settingsOf(state), ['visualMode'], '')).toLowerCase();
    var parts = raw.split(',').map(function (v) { return str(v).trim(); });
    var aliases = {
      ai: 'ai_images', images: 'stock_images', stock_images: 'stock_images',
      video: 'videos', videos: 'videos', stock_videos: 'videos', hd_stock_videos: 'videos',
      inherit: 'web', web: 'web'
    };
    for (var i = 0; i < parts.length; i++) {
      var mode = aliases[parts[i]] || parts[i];
      if (VISUAL_MODES.some(function (m) { return m[0] === mode; })) return mode;
    }
    return 'web';
  }
  function visualsCard(esc, cid, channel, state) {
    var inherit = !!extraValue(state, cid, 'visualModeInherit', true);
    var mainMode = mainVisualMode(state);
    var mode = inherit ? 'inherit' : str(obj(channel).visualMode || mainMode);
    var options = [['inherit', 'Follow main page (' + mainMode + ')']]
      .concat(VISUAL_MODES.map(function (m) { return [m[0], m[1]]; }));
    var build = buildModeOf(state, cid);
    var style = pickText(settingsOf(state), ['imageStyle', 'image_style', 'visualStyle', 'defaultImageStyle'], 'Main page choice');
    var body = field(esc, 'Image style (read-only)', '<div class="ahs-readonly">' + esc(style) + '</div>',
      'Set on the main page; Autopilot follows on the next run.') +
      field(esc, 'Visual sources', select(esc, 'visual-change', options, mode)) +
      '<p class="ahs-hint">Now using: ' + esc(inherit ? mainMode + ' (main page choice saved for this channel)' : mode) + '.</p>' +
      field(esc, 'How this channel builds videos', select(esc, 'build-change', [
        ['full_visuals', 'Full visuals (script → scenes → video)'],
        ['audio_static_thumbnail', 'Audio + one static thumbnail (TTS only)']
      ], build)) +
      '<div class="ahs-subhead">Output package</div>' +
      '<p class="ahs-hint">' + esc(build === 'audio_static_thumbnail'
        ? '1 thumbnail + metadata.md + <Video Title>.mp4' : '3 thumbnails + metadata.md + <Video Title>.mp4') +
        ', each in its own generated_videos folder.</p>';
    return card('Visuals for this channel', body);
  }

  function dubbingCard(esc, cid, channel, state) {
    var follow = !!extraValue(state, cid, 'dubbingFollowMain', true);
    var picked = effectiveLangs(channel, state, cid);
    var grid = '<div class="ahs-lang-grid">' + DUB_LANGS.map(function (name) {
      return check(esc, 'dub-lang', 'dub-lang', picked.indexOf(name) >= 0, name,
        'data-lang="' + esc(name) + '"');
    }).join('') + '</div>';
    var body = '<p class="ahs-hint">Each finished video gets a dubbed version in every ticked language.</p>' +
      check(esc, 'dub-follow', 'dubbingFollowMain', follow, 'Follow main page (untick to choose for this channel only)') +
      grid + '<div class="ahs-row">' + btn(esc, 'dub-save', 'Save languages', '', 'ahs-btn-primary') + '</div>' +
      '<p class="ahs-hint">Now: ' + esc(picked.length ? picked.join(', ') : 'no dubbing') + '.</p>';
    return card('Dubbing languages', body);
  }

  function careCard(esc, cid, channel, state) {
    var s = settingsOf(state);
    var all = channelsOf(state).slice(0, 20);
    var rows = all.map(function (c) {
      var id = str(obj(c).id);
      var e = extrasOf(state, id);
      return '<div class="ahs-care-row"><div><strong>' + esc(str(obj(c).name || id)) + '</strong>' +
        '<span class="ahs-hint">' + esc('videos/day ' + num(obj(obj(c).schedule).videosPerDay, 1) +
          ' · test ' + testMinutes(c, state, id) + 'm · ' + (e.videoBuildMode || 'full_visuals')) + '</span></div>' +
        btn(esc, 'care-reset', 'Sensible defaults', 'data-id="' + esc(id) + '"') + '</div>';
    }).join('') || '<p class="ahs-hint">No channels yet.</p>';
    var risks = [];
    if (intIn(num(obj(obj(channel).schedule).videosPerDay, 1), 1, 0, 50) > 20) risks.push('Videos per day above 20 may exhaust the daily quota.');
    if (testMinutes(channel, state, cid) > 20) risks.push('Test narration longer than 20 minutes is slow and costly.');
    if (obj(channel).avatarOn && !str(obj(channel).avatarPath)) risks.push('Avatar overlay is on but no clip is saved.');
    if (effectiveLangs(channel, state, cid).length > 8) risks.push('Many dubbing languages will multiply render time.');
    if (!arr(obj(channel).research).length) risks.push('This channel has no research yet; freshness is stale.');
    var sets = arr(s.savedSets).slice(0, 20).map(function (set) {
      var name = text(obj(set).name, LIMIT.short);
      return '<div class="ahs-care-row"><span>' + esc(name + ' · ' + num(obj(set).channels, 0) + ' channel(s)') + '</span>' +
        btn(esc, 'set-use', 'Use this set', 'data-name="' + esc(name) + '"') + '</div>';
    }).join('') || '<p class="ahs-hint">No saved sets yet.</p>';
    var changes = arr(s.changeLog).slice(-20).reverse().map(function (row) {
      return '<div class="ahs-change">' + esc(text(obj(row).at, 24)) + ' · ' +
        esc(text(obj(row).what, LIMIT.short)) + '</div>';
    }).join('') || '<p class="ahs-hint">No changes recorded in this session.</p>';
    var body = '<p class="ahs-hint">Local settings care: summary, warnings, saved sets and a change log kept in state.settings.</p>' +
      (risks.length ? '<div class="ahs-warn">' + risks.map(function (r) {
        return '<div>⚠ ' + esc(r) + '</div>';
      }).join('') + '</div>' : '') +
      '<div class="ahs-care-grid">' + rows + '</div>' +
      '<div class="ahs-row">' + btn(esc, 'care-reset-all', 'Defaults everywhere') + '</div>' +
      '<div class="ahs-subhead">Saved sets</div>' +
      '<div class="ahs-row">' + input(esc, 'set-name-input', 'text', draft(cid, 'setName', ''), 'setName',
        'maxlength="60" placeholder="Name this set"') + btn(esc, 'set-save', 'Save as a set', '', 'ahs-btn-primary') + '</div>' +
      sets +
      '<div class="ahs-subhead">Copy settings from another channel</div>' +
      field(esc, 'Copy from', select(esc, 'copy-from', [['', 'Choose a channel…']].concat(
        all.filter(function (c) { return str(obj(c).id) !== str(cid); }).map(function (c) {
          return [str(obj(c).id), str(obj(c).name || obj(c).id)];
        })), '', 'data-ahs-field="copyFrom"')) +
      '<div class="ahs-row">' + btn(esc, 'copy-settings', 'Copy settings', '', 'ahs-btn-primary') + '</div>' +
      '<div class="ahs-subhead">Changes you made</div>' + changes +
      '<div class="ahs-subhead">Local file import / export</div>' +
      '<p class="ahs-hint">This build has no settings-care endpoints: Save to a file downloads a JSON snapshot; Read a file back pastes that JSON below.</p>' +
      '<div class="ahs-row">' + btn(esc, 'care-export', 'Save to a file') + '</div>' +
      area(esc, 'care-import-input', 'careImport', draft(cid, 'careImport', ''), 'rows="4" placeholder="Paste settings JSON here"') +
      '<div class="ahs-row">' + btn(esc, 'care-import', 'Read a file back', '', 'ahs-btn-primary') + '</div>';
    return card('Settings you can trust', body);
  }

  function portabilityCard(esc, cid, channel) {
    var ui = uiState(cid);
    var body = '<p class="ahs-hint">Export this channel as local JSON (settings, research, ideas, transcripts and channel data). ' +
      'This is <b>not</b> the reference ZIP bundle and includes no API keys, cookies or tokens.</p>' +
      '<div class="ahs-row">' + btn(esc, 'export', 'Export this channel', '', 'ahs-btn-primary') + '</div>' +
      (ui.exportPath ? '<pre class="ahs-pre">' + esc(ui.exportPath) + '</pre>' : '');
    return card('Portability', body);
  }

  function promptsCard(esc, cid, channel, state) {
    var ui = uiState(cid);
    var known = PROMPT_TABS.some(function (p) { return p[0] === ui.promptTab; });
    if (!known) ui.promptTab = 'phase1';
    var tab = ui.promptTab;
    var value = promptValue(state, channel, cid, tab);
    var builtIn = builtinPrompt(tab);
    var fromState = tab === 'thumbnail' ? str(obj(channel).thumbnailPromptInstructions)
      : str(obj(obj(channel).prompts)[tab]);
    var diff = builtIn && fromState !== builtIn;
    var lint = tokensFor(tab).map(function (token) {
      var on = value.indexOf(token) >= 0;
      return '<span class="ahs-chip ' + (on ? 'ahs-good' : 'ahs-bad') + '" data-token="' + esc(token) + '">' +
        esc(token + (on ? ' ✓' : ' missing')) + '</span>';
    }).join('');
    var tabs = PROMPT_TABS.map(function (p) {
      return btn(esc, 'prompt-tab', p[1], 'data-tab="' + esc(p[0]) + '" aria-pressed="' + (p[0] === tab ? 'true' : 'false') + '"',
        p[0] === tab ? 'ahs-btn-primary' : 'ahs-btn-tab');
    }).join('');
    var body = '<p class="ahs-hint">All ten editable prompts in one place, with placeholder lint, a diff against built-in defaults, resets and bundle import / export. ' +
      'The editor saves when you click outside the box.</p>' +
      '<div class="ahs-tabs">' + tabs + '</div>' +
      '<div class="ahs-row">' + lint + '<span class="ahs-count">' + esc(value.length) + ' chars</span></div>' +
      '<div class="ahs-row">' + btn(esc, 'prompt-defaults', 'Load built-in defaults') +
      btn(esc, 'prompt-reset', 'Reset this prompt') +
      btn(esc, 'bundle-export', 'Export bundle') + '</div>' +
      area(esc, 'prompt-blur', 'prompt', value,
        'data-tab="' + esc(tab) + '" rows="10" spellcheck="false"', 'ahs-mono') +
      '<div class="ahs-hint">' + esc(!builtIn ? 'No built-in default for this prompt.'
        : (diff ? 'Edited from the built-in default.' : 'Exactly the built-in default.')) + '</div>' +
      '<div class="ahs-subhead">Import prompt bundle (JSON)</div>' +
      area(esc, 'bundle-import-input', 'bundleImport', draft(cid, 'bundleImport', ''), 'rows="4" placeholder="Paste prompt bundle JSON here"') +
      '<div class="ahs-row">' + btn(esc, 'bundle-import', 'Import bundle', '', 'ahs-btn-primary') + '</div>';
    return card('Prompts Studio', body);
  }

  function testAllCard(esc, cid) {
    var ui = uiState(cid);
    var rows = arr(ui.testResults).slice(0, 40);
    var pass = rows.filter(function (r) { return str(obj(r).status) === 'pass'; }).length;
    var list = rows.length ? '<div class="ahs-test-list">' + rows.map(function (r) {
      var status = ['pass', 'fail', 'skip'].indexOf(str(obj(r).status)) >= 0 ? str(obj(r).status) : 'unknown';
      return '<div class="ahs-test-row" data-status="' + esc(status) + '">' +
        '<span class="ahs-chip">' + esc(status) + '</span><strong>' + esc(text(obj(r).name, LIMIT.short)) + '</strong>' +
        '<span>' + esc(text(obj(r).detail, 400)) + '</span>' +
        '<span>' + esc(num(obj(r).elapsed_ms, 0) + ' ms') + '</span></div>';
    }).join('') + '</div>' : '<p class="ahs-hint">No run yet. Runs are read-only and take well under a second.</p>';
    var body = '<p class="ahs-hint">Runs the local 13-check inspection for this channel. Nothing is written to any channel.</p>' +
      '<div class="ahs-row">' + btn(esc, 'test-all', 'Run all checks', '', 'ahs-btn-primary') +
      (rows.length ? btn(esc, 'test-copy', 'Copy report') : '') +
      (rows.length ? '<span class="ahs-chip">' + esc(pass + ' / ' + rows.length + ' passed') + '</span>' : '') + '</div>' + list;
    return card('Test all', body);
  }

  function freshnessCard(esc, cid, channel, state) {
    var ui = uiState(cid);
    var rows = freshnessRows(state);
    var stale = rows.filter(function (r) { return r.stale; }).length;
    var weekly = !!extraValue(state, cid, 'weeklyRefresh', false);
    var table = '<div class="ahs-table-wrap"><table class="ahs-table"><thead><tr><th>Channel</th><th>Researched</th>' +
      '<th>Videos</th><th>Transcripts</th><th>Ideas</th><th>State</th></tr></thead><tbody>' +
      rows.slice(0, 80).map(function (r) {
        return '<tr><td>' + esc(r.name) + '</td><td>' + esc(r.ageLabel) + '</td><td>' + esc(r.videos) +
          '</td><td>' + esc(r.transcripts) + '</td><td>' + esc(r.ideas) + '</td><td><span class="ahs-chip ' +
          (r.stale ? 'ahs-bad' : 'ahs-good') + '">' + (r.stale ? 'stale' : 'fresh') + '</span></td></tr>';
      }).join('') + '</tbody></table></div>';
    var body = '<p class="ahs-hint">Computed locally from saved research, transcripts and ideas — Check all makes no network calls.</p>' +
      '<div class="ahs-row">' + check(esc, 'weekly-refresh', 'weeklyRefresh', weekly, 'Refresh research every week') +
      btn(esc, 'freshness-reload', 'Reload table') +
      btn(esc, 'freshness-check-all', 'Check all channels') +
      btn(esc, 'freshness-refresh', 'Refresh this channel') + '</div>' +
      '<div class="ahs-row"><span class="ahs-chip ' + (stale ? 'ahs-bad' : 'ahs-good') + '">' +
      esc(stale + ' stale / ' + rows.length + ' channels') + '</span>' +
      (ui.freshnessAt ? '<span class="ahs-hint">Checked ' + esc(ui.freshnessAt) + '</span>' : '') + '</div>' + table;
    return card('Research freshness', body);
  }

  function diagnosticsCard(esc, cid, channel, state) {
    var ui = uiState(cid);
    var provider = obj(state).provider;
    var health = obj(state).systemHealth || obj(state).system_health;
    var kpis = [
      ['Writer', pickText(provider, ['name', 'provider'], '—')],
      ['Model', pickText(provider, ['model'], '—')],
      ['Storage', pickText(state, ['storageProblem', 'storage_problem'], 'OK')],
      ['Duplicate folders', String(arr(state.duplicateChannelFolders || state.duplicate_channel_folders).length)]
    ].map(function (k) {
      return '<div class="ahs-kpi"><span>' + esc(k[0]) + '</span><strong>' + esc(k[1]) + '</strong></div>';
    }).join('');
    var buttons = [
      ['change-log', 'Settings change log'], ['whats-wrong', 'What’s wrong'],
      ['run-safety', 'Run safety'], ['channel-health', 'Channel health']
    ].map(function (b) {
      return btn(esc, 'diag', b[1], 'data-kind="' + esc(b[0]) + '"');
    }).join('');
    var body = '<p class="ahs-hint">Local diagnostics: no server calls. System health: ' +
      esc(pickText(health, ['status', 'label'], 'computed locally')) + '</p>' +
      '<div class="ahs-kpis">' + kpis + '</div><div class="ahs-row">' + buttons + '</div>' +
      (ui.diagnostics ? '<pre class="ahs-pre">' + esc(ui.diagnostics) + '</pre>' : '');
    return card('Diagnostics home', body);
  }

  /* ----------------------------------------------------------------- render */
  function render(escArg, channel, stateArg, helpers) {
    var esc = typeof escArg === 'function' ? escArg : escOf(helpers);
    var state = stateArg || (helpers && typeof helpers.state === 'function' ? helpers.state() : {}) || {};
    var c = obj(channel);
    var cid = str(c.id);
    var ui = uiState(cid);
    var head = '<div class="ahs-head"><h4>Settings for ' + esc(str(c.name || c.handle || cid || 'this channel')) +
      '</h4><p class="ahs-hint">These choices belong to this channel only and survive a restart.</p></div>';
    if (!cid) {
      return '<div class="ahs-root" data-channel=""><div class="ahs-empty">Open a saved channel to edit its settings.</div></div>';
    }
    var html = '<div class="ahs-root" data-channel="' + esc(cid) + '">' + head +
      '<div class="ahs-grid">' +
      avatarCard(esc, cid, c, state) + testCard(esc, cid, c, state) + voiceCard(esc, cid, c, state) +
      perDayCard(esc, cid, c, state) + lengthCard(esc, cid, c, state) + weekCard(esc, cid, state) +
      visualsCard(esc, cid, c, state) + dubbingCard(esc, cid, c, state) +
      careCard(esc, cid, c, state) + portabilityCard(esc, cid, c) + promptsCard(esc, cid, c, state) +
      testAllCard(esc, cid) + freshnessCard(esc, cid, c, state) + diagnosticsCard(esc, cid, c, state) +
      '</div></div>';
    /* Non-persisted UI values are only read here so lint/diff stay truthful. */
    void ui;
    return html;
  }

  /* --------------------------------------------------------- DOM / actions */
  function captureScroll() {
    var out = [];
    if (typeof document === 'undefined' || !document.querySelectorAll) return out;
    ['.ah-detail', '[id^="ap2-panel-"]'].forEach(function (sel) {
      var nodes = document.querySelectorAll(sel);
      for (var i = 0; i < nodes.length; i++) out.push({ el: nodes[i], top: nodes[i].scrollTop || 0 });
    });
    return out;
  }
  function restoreScroll(saved) {
    arr(saved).forEach(function (item) {
      if (item.el && item.el.isConnected !== false) {
        try { item.el.scrollTop = item.top; } catch (_) { /* detached node */ }
      }
    });
  }
  function rerender(ctx) {
    if (!ctx || !ctx.root || !ctx.root.parentNode) return;
    var helpers = ctx.helpers;
    var state = (helpers && typeof helpers.state === 'function' ? helpers.state() : null) || ctx.state || {};
    var channel = findChannel(state, ctx.cid) || ctx.channel || {};
    var saved = captureScroll();
    var parent = ctx.root.parentNode;
    if (!parent) return;
    ctx.root.outerHTML = render(ctx.esc, channel, state, helpers);
    var next = parent.querySelector('.ahs-root[data-channel="' + ctx.cid.replace(/["\\]/g, '') + '"]');
    if (next) {
      mem.ctx = { root: next, helpers: helpers, esc: ctx.esc, cid: ctx.cid, channel: channel, state: state };
      bind(next, helpers);
    }
    restoreScroll(saved);
  }
  function refreshShell(helpers) {
    if (!helpers || typeof helpers.refresh !== 'function') return;
    var saved = captureScroll();
    try { helpers.refresh(); } catch (_) { /* keep the stage alive */ }
    restoreScroll(saved);
    setTimeout(function () { restoreScroll(saved); }, 0);
  }
  function mutate(ctx, action, payload, success, failure) {
    var helpers = ctx.helpers;
    if (!helpers || typeof helpers.action !== 'function') {
      say(helpers, false, failure || 'This action is unavailable in this build.');
      return Promise.resolve(null);
    }
    return Promise.resolve(helpers.action(action, payload || {})).then(function (res) {
      if (!okRes(res)) { say(helpers, false, failure || 'Could not save that change.'); return null; }
      if (success) say(helpers, true, success);
      return res;
    }).catch(function () {
      say(helpers, false, failure || 'Could not save that change.');
      return null;
    });
  }
  function valueOf(ctx, field, fallback) {
    var node = ctx.root.querySelector('[data-ahs-field="' + field + '"]');
    return node && node.value !== undefined ? node.value : (fallback === undefined ? '' : fallback);
  }
  function homeAvatar(ctx, name) {
    var home = typeof window !== 'undefined' && window.AP2 ? window.AP2.home : null;
    if (!home || typeof home.onAction !== 'function') {
      say(ctx.helpers, false, 'Avatar actions are not available in this build.');
      return;
    }
    Promise.resolve(home.onAction(name, null, ctx.helpers, { id: ctx.cid })).catch(function () {});
  }
  function currentState(ctx) {
    return (ctx.helpers && typeof ctx.helpers.state === 'function' ? ctx.helpers.state() : null) || ctx.state || {};
  }
  function cloneExtras(state, cid) {
    return Object.assign({}, DEFAULTS, obj(extrasOf(state, cid)));
  }
  /* "Sensible defaults" must clear channel-level overrides too. Resetting only
   * state.settings.channels left the old voice, avatar prompt, thumbnail
   * prompt, channel prompts and test flag active while the UI showed defaults. */
  function channelResetPatch(channel, state) {
    var c = obj(channel);
    var schedule = Object.assign({}, obj(c.schedule));
    schedule.videosPerDay = 1;
    return {
      voice: '',
      schedule: schedule,
      visualMode: mainVisualMode(state),
      avatarOn: false,
      avatarPrompt: '',
      thumbnailPromptInstructions: '',
      prompts: {},
      testMode: false
    };
  }
  function logWhat(kind) { return text(kind, LIMIT.short); }

  async function handleClick(ctx, action, el) {
    var cid = ctx.cid, helpers = ctx.helpers, state = currentState(ctx);
    var channel = findChannel(state, cid) || ctx.channel || {};
    var ui = uiState(cid);
    var v;
    switch (action) {
      case 'avatar-pick': homeAvatar(ctx, 'home-avatar-pick'); break;
      case 'avatar-toggle': homeAvatar(ctx, 'home-avatar-toggle'); break;
      case 'avatar-remove': homeAvatar(ctx, 'home-avatar-remove'); break;
      case 'avatar-thumb':
        v = el && el.checked !== undefined ? !!el.checked : !extraValue(state, cid, 'avatarThumbnails', false);
        await mutate(ctx, 'settings-update', settingsPatch(state, cid, { avatarThumbnails: v }, 'Avatar in thumbnails ' + (v ? 'on' : 'off')),
          v ? 'Avatar person in thumbnails ON.' : 'Avatar person in thumbnails OFF.');
        refreshShell(helpers); break;
      case 'avatar-guide-save': {
        v = text(valueOf(ctx, 'avatarGuide', '').trim(), LIMIT.guide);
        var extra = { avatarPromptSaved: !!v, avatarPromptSavedAt: v ? nowISO() : '' };
        var a = await mutate(ctx, 'channels-update', { id: cid, patch: { avatarPrompt: v } }, null, 'Could not save the avatar thumbnail prompt.');
        if (a) {
          await mutate(ctx, 'settings-update', settingsPatch(state, cid, extra, 'Avatar thumbnail prompt ' + (v ? 'saved' : 'cleared')),
            v ? 'Avatar thumbnail prompt saved for this channel.' : 'Saved copy cleared — the default is used again.');
          clearDraft(cid, 'avatarGuide'); refreshShell(helpers);
        }
        break;
      }
      case 'avatar-guide-reset': {
        if (!confirmYes('Reset this channel to the shared avatar thumbnail prompt?')) break;
        var b = await mutate(ctx, 'channels-update', { id: cid, patch: { avatarPrompt: '' } }, null, 'Could not reset the avatar thumbnail prompt.');
        if (b) {
          await mutate(ctx, 'settings-update', settingsPatch(state, cid, { avatarPromptSaved: false, avatarPromptSavedAt: '' }, 'Avatar thumbnail prompt reset'),
            'Reset — the shared default prompt is used again.');
          clearDraft(cid, 'avatarGuide'); refreshShell(helpers);
        }
        break;
      }
      case 'test-quick': {
        var q = num(el && el.dataset ? el.dataset.value : 1, 1);
        setDraft(cid, 'testLength', finiteText(q));
        var inputEl = ctx.root.querySelector('[data-ahs-field="testLength"]');
        if (inputEl) inputEl.value = finiteText(q);
        await handleClick(ctx, 'test-save', null);
        break;
      }
      case 'test-save': {
        var minutes = testMinutes(channel, state, cid);
        var res = await mutate(ctx, 'settings-update', settingsPatch(state, cid, { testLengthMinutes: minutes }, 'Test length ' + minutes),
          'Test mode length set to ' + (minutes === 0.5 ? '30 seconds' : minutes + ' minute(s)') + '.');
        if (res) { clearDraft(cid, 'testLength'); refreshShell(helpers); }
        break;
      }
      case 'voice-save': {
        var voiceName = text(valueOf(ctx, 'voiceText', '').trim(), LIMIT.short);
        var modeSel = ctx.root.querySelector('[data-ahs-action="voice-mode"]');
        var genderSel = ctx.root.querySelector('[data-ahs-action="voice-gender"]');
        var mode = modeSel && ['automatic', 'manual'].indexOf(modeSel.value) >= 0 ? modeSel.value : 'automatic';
        var gender = genderSel && ['male', 'female'].indexOf(genderSel.value) >= 0 ? genderSel.value : 'male';
        var r1 = await mutate(ctx, 'variety-update', { id: cid, patch: {
          voice: voiceName, voiceMode: mode, voiceGender: engineGender(gender)
        } }, null, 'Could not save the voice.');
        if (r1) {
          await mutate(ctx, 'settings-update', settingsPatch(state, cid, { voiceMode: mode, voiceGender: gender }, 'Voice ' + mode + '/' + gender),
            'Voice saved for this channel.');
          clearDraft(cid, 'voiceText'); refreshShell(helpers);
        }
        break;
      }
      case 'perday-step': {
        var box = ctx.root.querySelector('[data-ahs-field="perDay"]');
        var delta = intIn(el && el.dataset ? el.dataset.delta : 0, 0, -50, 50);
        var next = intIn(box ? box.value : 0, 1, 0, 50) + delta;
        next = Math.max(0, Math.min(50, next));
        if (box) box.value = String(next);
        setDraft(cid, 'perDay', String(next));
        await handleClick(ctx, 'perday-save', null);
        break;
      }
      case 'perday-save': {
        var per = intIn(valueOf(ctx, 'perDay', 1), 1, 0, 50);
        var sched = Object.assign({}, obj(obj(channel).schedule));
        sched.videosPerDay = per;
        var r2 = await mutate(ctx, 'channels-update', { id: cid, patch: { schedule: sched } },
          'Videos per day saved: ' + per + '.');
        if (r2) {
          clearDraft(cid, 'perDay'); ui.perDaySavedAt = Date.now();
          refreshShell(helpers);
          setTimeout(function () { if (mem.ctx && mem.ctx.cid === cid) rerender(mem.ctx); }, 2600);
        }
        break;
      }
      case 'length-save': {
        var lo = finiteText(valueOf(ctx, 'lenMin', ''));
        var hi = finiteText(valueOf(ctx, 'lenMax', ''));
        var r3 = await mutate(ctx, 'settings-update',
          settingsPatch(state, cid, { targetLengthMin: lo, targetLengthMax: hi }, 'Video length ' + lo + '–' + hi),
          'Video length saved.', 'Could not save the video length.');
        if (r3) { clearDraft(cid, 'lenMin'); clearDraft(cid, 'lenMax'); refreshShell(helpers); }
        break;
      }
      case 'week-save': {
        var plan = {};
        WEEK_DAYS.forEach(function (d) {
          var raw = valueOf(ctx, 'week-' + d[0], '').trim();
          if (raw) plan[d[0]] = intIn(raw, 0, 0, 50);
        });
        var r4 = await mutate(ctx, 'settings-update', settingsPatch(state, cid, { weekPlan: plan }, 'Weekday plan saved'),
          'Weekday plan saved (paused).');
        if (r4) {
          WEEK_DAYS.forEach(function (d) { clearDraft(cid, 'week-' + d[0]); });
          refreshShell(helpers);
        }
        break;
      }
      case 'visual-change': break; // handled on change
      case 'build-change': break;
      case 'dub-follow': break;
      case 'dub-lang': break;
      case 'dub-save': {
        var langs = collectLangs(ctx);
        var followBox = ctx.root.querySelector('[data-ahs-action="dub-follow"]');
        var followMain = followBox ? !!followBox.checked : false;
        var r5 = await mutate(ctx, 'settings-update',
          settingsPatch(state, cid, { dubbingLanguages: langs, dubbingFollowMain: followMain }, 'Dubbing languages saved'),
          'Dubbing languages saved.');
        if (r5) refreshShell(helpers);
        break;
      }
      case 'care-reset': {
        var rid = str(el && el.dataset ? el.dataset.id : cid);
        var resetChannel = findChannel(state, rid);
        if (!resetChannel) { say(helpers, false, 'That channel is no longer available.'); break; }
        if (!confirmYes('Put ' + (rid === cid ? 'this channel' : 'that channel') + ' back to sensible defaults?')) break;
        var r6 = await mutate(ctx, 'settings-update',
          settingsPatch(state, rid, Object.assign({}, DEFAULTS), 'Sensible defaults'),
          null, 'Could not reset the saved settings.');
        if (!r6) break;
        var r6b = await mutate(ctx, 'channels-update',
          { id: rid, patch: channelResetPatch(resetChannel, state) },
          null, 'Could not reset channel fields.');
        if (r6b) {
          await mutate(ctx, 'variety-update', { id: rid, patch: {
            voice: '', voiceMode: 'automatic', voiceGender: 'man'
          } }, null, 'Could not reset the voice mode.');
          ['testLength', 'voiceText', 'perDay', 'lenMin', 'lenMax', 'avatarGuide'].forEach(function (f) { clearDraft(rid, f); });
          PROMPT_TABS.forEach(function (p) { clearDraft(rid, 'prompt', p[0]); });
          say(helpers, true, 'Channel reset to sensible defaults.');
          refreshShell(helpers);
        }
        break;
      }
      case 'care-reset-all': {
        if (!confirmYes('Put every channel back to sensible defaults?')) break;
        var allChannels = channelsOf(state);
        var ids = allChannels.map(function (c) { return str(obj(c).id); });
        var r7 = await mutate(ctx, 'settings-update',
          settingsPatchAll(state, ids, ids.map(function () { return Object.assign({}, DEFAULTS); }), 'Defaults everywhere'),
          null, 'Could not reset the saved settings.');
        if (!r7) break;
        var channelResults = [];
        for (var ci = 0; ci < allChannels.length; ci++) {
          channelResults.push(await mutate(ctx, 'channels-update',
            { id: ids[ci], patch: channelResetPatch(allChannels[ci], state) },
            null, 'Could not reset channel fields for ' + ids[ci] + '.'));
        }
        if (channelResults.length && channelResults.every(function (r) { return !!r; })) {
          for (var vi = 0; vi < ids.length; vi++) {
            await mutate(ctx, 'variety-update', { id: ids[vi], patch: {
              voice: '', voiceMode: 'automatic', voiceGender: 'man'
            } }, null, 'Could not reset the voice mode for ' + ids[vi] + '.');
          }
          ids.forEach(function (id) {
            ['testLength', 'voiceText', 'perDay', 'lenMin', 'lenMax', 'avatarGuide'].forEach(function (f) { clearDraft(id, f); });
            PROMPT_TABS.forEach(function (p) { clearDraft(id, 'prompt', p[0]); });
          });
          say(helpers, true, 'Every channel reset to sensible defaults.');
          refreshShell(helpers);
        }
        break;
      }
      case 'set-save': {
        var name = text(valueOf(ctx, 'setName', '').trim(), 60);
        if (!name) { say(helpers, false, 'Name this set first.'); break; }
        var snapshot = Object.assign({}, DEFAULTS, obj(extrasOf(state, cid)));
        var sets = arr(settingsOf(state).savedSets).slice(-19).concat([{
          name: name, channels: channelsOf(state).length, savedAt: nowISO(), extras: snapshot
        }]);
        var r8 = await mutate(ctx, 'settings-update', { patch: { settings: { savedSets: sets } } }, 'Settings set saved.');
        if (r8) { clearDraft(cid, 'setName'); refreshShell(helpers); }
        break;
      }
      case 'set-use': {
        var setName = text(el && el.dataset ? el.dataset.name : '', 60);
        var found = arr(settingsOf(state).savedSets).filter(function (s) { return str(obj(s).name) === setName; })[0];
        if (!found) { say(helpers, false, 'That saved set is no longer available.'); break; }
        if (!confirmYes('Use the set "' + setName + '" on this channel?')) break;
        var r9 = await mutate(ctx, 'settings-update',
          settingsPatch(state, cid, Object.assign({}, DEFAULTS, obj(found.extras)), 'Loaded set ' + setName),
          'Saved set applied.');
        if (r9) refreshShell(helpers);
        break;
      }
      case 'copy-settings': {
        var fromId = text(valueOf(ctx, 'copyFrom', ''), 120);
        if (!fromId || fromId === cid) { say(helpers, false, 'Choose a different channel to copy from.'); break; }
        var sourceChannel = findChannel(state, fromId);
        if (!sourceChannel) { say(helpers, false, 'That channel is no longer available.'); break; }
        if (!confirmYes('Copy every setting onto this channel?')) break;
        var srcExtras = cloneExtras(state, fromId);
        var copiedBundle = carePromptBundle(state, sourceChannel, fromId);
        var copiedPrompts = {};
        PROMPT_TABS.forEach(function (p) { if (p[0] !== 'thumbnail') copiedPrompts[p[0]] = copiedBundle[p[0]]; });
        var cp = await mutate(ctx, 'channels-update', { id: cid, patch: {
          voice: voiceText(sourceChannel),
          schedule: Object.assign({}, obj(obj(sourceChannel).schedule)),
          visualMode: obj(sourceChannel).visualMode === 'inherit' ? mainVisualMode(state)
            : (str(obj(sourceChannel).visualMode) || mainVisualMode(state)),
          thumbnailPromptInstructions: copiedBundle.thumbnail,
          avatarPrompt: text(obj(sourceChannel).avatarPrompt, LIMIT.guide),
          avatarOn: !!obj(sourceChannel).avatarOn, testMode: !!obj(sourceChannel).testMode,
          prompts: copiedPrompts
        } }, null, 'Could not copy channel settings.');
        if (cp) {
          await mutate(ctx, 'variety-update', { id: cid, patch: {
            voice: voiceText(sourceChannel),
            voiceMode: str(srcExtras.voiceMode) === 'manual' ? 'manual' : 'automatic',
            voiceGender: engineGender(srcExtras.voiceGender || obj(sourceChannel).voiceGender)
          } }, null, 'Could not copy the voice mode.');
          await mutate(ctx, 'settings-update', settingsPatch(state, cid, srcExtras, 'Copied settings from ' + fromId),
            'Settings copied from that channel.');
          ['testLength', 'voiceText', 'perDay', 'lenMin', 'lenMax', 'avatarGuide'].forEach(function (f) { clearDraft(cid, f); });
          refreshShell(helpers);
        }
        break;
      }
      case 'care-export': {
        var snapshot = Object.assign({}, settingsOf(state));
        delete snapshot.prompts; // all ten prompts travel in the top-level bundle
        downloadJson(helpers, 'autopilot-settings-' + cid + '.json', {
          settings: snapshot,
          prompts: carePromptBundle(state, channel, cid),
          exportedAt: nowISO(), note: 'Local JSON settings snapshot (not a ZIP). Includes all 10 bounded prompts.'
        });
        break;
      }
      case 'care-import': {
        var rawImport = text(valueOf(ctx, 'careImport', ''), LIMIT.json);
        if (!confirmYes('Read this JSON back and replace the matching saved settings for this channel?')) break;
        var parsed;
        try { parsed = JSON.parse(rawImport); } catch (_) { parsed = null; }
        var root = obj(parsed);
        var incoming = obj(root.settings ? root.settings : root);
        var clean = {};
        ['channels', 'savedSets', 'changeLog'].forEach(function (k) {
          if (incoming[k] !== undefined) clean[k] = careValue(incoming[k], 0);
        });
        // Split prompts out: state.settings.prompts is a dead write. New exports
        // carry a top-level bundle; legacy files used settings.prompts.
        var promptSource = root.prompts !== undefined ? root.prompts : incoming.prompts;
        var channelPatch = carePromptPatch(promptSource);
        var hasChannelPatch = Object.keys(channelPatch).length > 0;
        if (!Object.keys(clean).length && !hasChannelPatch) { say(helpers, false, 'No settings found in that JSON.'); break; }
        // Merge bounded keys into existing settings. Replacing the whole
        // state.settings object would wipe unrelated channel prompts/sets, and
        // never carry the dead `prompts` key into a settings-update payload.
        var mergedSettings = Object.assign({}, settingsOf(state));
        delete mergedSettings.prompts;
        Object.keys(clean).forEach(function (k) {
          if (k !== 'channels') { mergedSettings[k] = careValue(clean[k], 0); return; }
          // Merge channel extras by id. A file exported with only one channel
          // must not wipe every other channel's saved settings, and a pasted
          // file cannot inject ids that do not exist in this workspace.
          var mergedChannels = Object.assign({}, obj(mergedSettings.channels));
          var knownIds = {};
          channelsOf(state).forEach(function (c) { knownIds[str(obj(c).id)] = true; });
          var incomingChannels = obj(clean.channels);
          Object.keys(incomingChannels).forEach(function (cid) {
            if (!knownIds[cid] || !incomingChannels[cid]) return;
            mergedChannels[cid] = Object.assign({}, obj(mergedChannels[cid]), obj(incomingChannels[cid]));
          });
          mergedSettings.channels = mergedChannels;
        });
        var settingsRes = Object.keys(clean).length
          ? await mutate(ctx, 'settings-update', { patch: { settings: mergedSettings } }, null, 'Could not read that JSON back.')
          : null;
        if (Object.keys(clean).length && !okRes(settingsRes)) break;
        var promptsRes = hasChannelPatch
          ? await mutate(ctx, 'channels-update', { id: cid, patch: channelPatch }, null, 'Could not read prompts back.')
          : null;
        if (hasChannelPatch && !okRes(promptsRes)) break;
        say(helpers, true, 'Settings read back.');
        clearDraft(cid, 'careImport');
        refreshShell(helpers);
        break;
      }
      case 'export': {
        var ex = await mutate(ctx, 'export-channel', { id: cid }, 'Channel exported as local JSON.', 'Could not export this channel.');
        if (ex) { ui.exportPath = text(ex.path, 1000); rerender(ctx); }
        break;
      }
      case 'prompt-tab': {
        ui.promptTab = text(el && el.dataset ? el.dataset.tab : 'phase1', 60);
        rerender(ctx); break;
      }
      case 'prompt-defaults': {
        setDraft(cid, 'prompt', builtinPrompt(ui.promptTab), ui.promptTab);
        say(helpers, true, 'Built-in default loaded into the draft — press outside the box to save.');
        rerender(ctx); break;
      }
      case 'prompt-reset': {
        if (!confirmYes('Reset this prompt to the built-in default?')) break;
        var pt = ui.promptTab;
        clearDraft(cid, 'prompt', pt);
        if (pt === 'thumbnail') {
          var r11 = await mutate(ctx, 'channels-update', { id: cid, patch: { thumbnailPromptInstructions: '' } },
            'Thumbnail prompt reset.', 'Could not reset this prompt.');
          if (r11) refreshShell(helpers);
        } else {
          var prompts = Object.assign({}, obj(obj(channel).prompts));
          delete prompts[pt];
          var r12 = await mutate(ctx, 'channels-update', { id: cid, patch: { prompts: prompts } },
            'Prompt reset to the built-in default.', 'Could not reset this prompt.');
          if (r12) refreshShell(helpers);
        }
        break;
      }
      case 'prompt-blur': break; // handled on blur
      case 'bundle-export': {
        var defaults = {};
        PROMPT_TABS.forEach(function (p) { defaults[p[0]] = builtinPrompt(p[0]); });
        var bundle = { prompts: {}, defaults: defaults, exportedAt: nowISO() };
        PROMPT_TABS.forEach(function (p) { bundle.prompts[p[0]] = promptValue(state, channel, cid, p[0]); });
        downloadJson(helpers, 'autopilot-prompt-bundle-' + cid + '.json', bundle);
        break;
      }
      case 'bundle-import': {
        var bundleText = text(valueOf(ctx, 'bundleImport', ''), LIMIT.json);
        if (!confirmYes('Import this bundle and replace the saved prompts?')) break;
        var bparsed;
        try { bparsed = JSON.parse(bundleText); } catch (_) { bparsed = null; }
        var imported = obj(obj(bparsed).prompts);
        var keys = PROMPT_TABS.map(function (p) { return p[0]; }).filter(function (k) { return typeof imported[k] === 'string'; });
        if (!keys.length) { say(helpers, false, 'No prompts found in that bundle.'); break; }
        var channelPatch = {};
        if (typeof imported.thumbnail === 'string') {
          channelPatch.thumbnailPromptInstructions = text(str(imported.thumbnail), LIMIT.prompt);
        }
        var channelPrompts = Object.assign({}, obj(obj(channel).prompts));
        var hasChannelPrompts = false;
        keys.forEach(function (k) {
          if (k === 'thumbnail') return;
          channelPrompts[k] = text(str(imported[k]), LIMIT.prompt);
          hasChannelPrompts = true;
        });
        if (hasChannelPrompts) channelPatch.prompts = channelPrompts;
        var importedRes = Object.keys(channelPatch).length
          ? await mutate(ctx, 'channels-update', { id: cid, patch: channelPatch },
            'Imported ' + keys.length + ' prompt(s).', 'Could not import prompts.')
          : null;
        if (okRes(importedRes)) {
          clearDraft(cid, 'bundleImport');
          keys.forEach(function (k) { clearDraft(cid, 'prompt', k); });
          refreshShell(helpers);
        }
        break;
      }
      case 'test-all': {
        var tr = await mutate(ctx, 'test-all', { id: cid }, null, 'Test-all could not run.');
        if (tr) {
          ui.testResults = listOfTestResults(tr.results);
          say(helpers, true, passCount(ui.testResults) + ' of ' + ui.testResults.length + ' checks passed.');
          rerender(ctx);
        }
        break;
      }
      case 'test-copy': {
        copyText(helpers, safeJson(ui.testResults, 20000));
        break;
      }
      case 'freshness-reload':
      case 'freshness-check-all': {
        ui.freshnessAt = nowISO().slice(11, 19);
        say(helpers, true, 'Freshness recomputed locally — no network calls.');
        rerender(ctx); break;
      }
      case 'freshness-refresh': {
        var rr = await mutate(ctx, 'channels-research', { id: cid, force: true },
          'Research refresh requested for this channel.', 'Could not refresh this channel.');
        if (rr) refreshShell(helpers);
        break;
      }
      case 'weekly-refresh': break;
      case 'diag': {
        var kind = text(el && el.dataset ? el.dataset.kind : '', 60);
        ui.diagnostics = safeJson(diagnostics(kind, ctx), 6000);
        rerender(ctx); say(helpers, true, 'Diagnostics loaded.');
        break;
      }
      default: break;
    }
  }
  function collectLangs(ctx) {
    var boxes = ctx.root.querySelectorAll('[data-ahs-action="dub-lang"]');
    var out = [];
    for (var i = 0; i < boxes.length; i++) if (boxes[i].checked) out.push(text(boxes[i].getAttribute('data-lang') || '', LIMIT.short));
    return out.filter(function (v) { return DUB_LANGS.indexOf(v) >= 0; }).slice(0, LIMIT.list);
  }
  function listOfTestResults(results) {
    return arr(results).slice(0, 40).map(function (r) {
      return {
        name: text(obj(r).name, 60),
        detail: text(obj(r).detail, 400),
        elapsed_ms: intIn(num(obj(r).elapsed_ms, 0), 0, 0, 600000),
        status: ['pass', 'fail', 'skip'].indexOf(str(obj(r).status)) >= 0 ? str(obj(r).status) : 'unknown'
      };
    });
  }
  function passCount(rows) { return arr(rows).filter(function (r) { return str(obj(r).status) === 'pass'; }).length; }
  function downloadJson(helpers, filename, payload) {
    if (typeof document === 'undefined' || !document.createElement) {
      say(helpers, false, 'File download is unavailable here; copy the JSON from the import box instead.');
      return;
    }
    try {
      var blob = new Blob([safeJson(payload, LIMIT.download)], { type: 'application/json' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url; a.download = text(filename, 120);
      document.body.appendChild(a); a.click();
      if (a.parentNode) a.parentNode.removeChild(a);
      setTimeout(function () { try { URL.revokeObjectURL(url); } catch (_) {} }, 0);
      say(helpers, true, 'JSON file downloaded.');
    } catch (_) { say(helpers, false, 'File download is unavailable here.'); }
  }
  function copyText(helpers, value) {
    if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      Promise.resolve(navigator.clipboard.writeText(value)).then(function () { say(helpers, true, 'Report copied.'); })
        .catch(function () { say(helpers, false, 'Clipboard is unavailable here.'); });
      return;
    }
    if (typeof document !== 'undefined' && document.createElement) {
      try {
        var ta = document.createElement('textarea');
        ta.value = value; document.body.appendChild(ta); ta.select();
        var done = document.execCommand && document.execCommand('copy');
        if (ta.parentNode) ta.parentNode.removeChild(ta);
        say(helpers, !!done, done ? 'Report copied.' : 'Clipboard is unavailable here.');
        return;
      } catch (_) { /* fall through */ }
    }
    say(helpers, false, 'Clipboard is unavailable here.');
  }
  function diagnostics(kind, ctx) {
    var state = currentState(ctx), cid = ctx.cid;
    if (kind === 'change-log') return { changes: arr(settingsOf(state).changeLog).slice(-20), channelId: cid };
    if (kind === 'whats-wrong') {
      var issues = [];
      var c = findChannel(state, cid) || {};
      if (!arr(obj(c).research).length) issues.push('No research saved for this channel.');
      if (!arr(obj(c).transcripts).length) issues.push('No transcripts saved for this channel.');
      if (!arr(obj(c).ideas).length) issues.push('No video ideas saved.');
      if (freshnessRows(state).filter(function (r) { return r.id === cid && r.stale; }).length) issues.push('Research is older than 7 days.');
      return { issues: issues, count: issues.length };
    }
    if (kind === 'run-safety') {
      return {
        autopilotEnabled: !!state.enabled, parallelism: intIn(num(state.parallelism, 3), 3, 1, 20),
        channels: channelsOf(state).length, jobsQueued: arr(state.jobs).filter(function (j) {
          return str(obj(j).status) === 'queued';
        }).length
      };
    }
    var ch = findChannel(state, cid) || {};
    return {
      id: cid, name: str(obj(ch).name), status: str(obj(ch).status || 'idle'),
      videosPerDay: intIn(num(obj(obj(ch).schedule).videosPerDay, 1), 1, 0, 50),
      transcriptCount: arr(obj(ch).transcripts).length, ideaCount: arr(obj(ch).ideas).length,
      avatar: !!str(obj(ch).avatarPath), buildMode: buildModeOf(state, cid)
    };
  }

  function onFieldInput(ctx, el) {
    var fieldName = str(el.getAttribute('data-ahs-field'));
    var value = el.value === undefined ? '' : el.value;
    setDraft(ctx.cid, fieldName, value, str(el.getAttribute('data-tab') || ''));
    if (fieldName === 'prompt') {
      var cardEl = el.closest ? el.closest('.ahs-card') : null;
      if (cardEl) {
        var counter = cardEl.querySelector('.ahs-count');
        if (counter) counter.textContent = String(value.length) + ' chars';
        var tokens = tokensFor(str(el.getAttribute('data-tab') || ''));
        var chips = cardEl.querySelectorAll('[data-token]');
        for (var i = 0; i < chips.length; i++) {
          var token = str(chips[i].getAttribute('data-token'));
          var on = value.indexOf(token) >= 0;
          chips[i].className = 'ahs-chip ' + (on ? 'ahs-good' : 'ahs-bad');
          chips[i].textContent = token + (on ? ' ✓' : ' missing');
        }
      }
    }
  }

  function onFieldBlur(ctx, el) {
    if (str(el.getAttribute('data-ahs-field')) !== 'prompt') return;
    var tab = text(el.getAttribute('data-tab') || '', 60);
    if (!PROMPT_TABS.some(function (p) { return p[0] === tab; })) return;
    var raw = text(el.value || '', LIMIT.prompt);
    var state = currentState(ctx);
    var channel = findChannel(state, ctx.cid) || {};
    var stored = tab === 'thumbnail' ? str(obj(channel).thumbnailPromptInstructions)
      : str(obj(obj(channel).prompts)[tab]);
    if (raw === stored) { clearDraft(ctx.cid, 'prompt', tab); return; }
    var actionDone;
    if (tab === 'thumbnail') {
      actionDone = mutate(ctx, 'channels-update', { id: ctx.cid, patch: { thumbnailPromptInstructions: raw } },
        'Thumbnail prompt saved.', 'Could not save this prompt.');
    } else {
      var prompts = Object.assign({}, obj(obj(channel).prompts));
      prompts[tab] = raw;
      actionDone = mutate(ctx, 'channels-update', { id: ctx.cid, patch: { prompts: prompts } },
        'Prompt saved.', 'Could not save this prompt.');
    }
    Promise.resolve(actionDone).then(function (res) {
      if (okRes(res)) { clearDraft(ctx.cid, 'prompt', tab); refreshShell(ctx.helpers); }
    });
  }

  function bind(stageRoot, helpers) {
    var stage = stageRoot && stageRoot.classList && stageRoot.classList.contains('ahs-root')
      ? stageRoot
      : (stageRoot && stageRoot.querySelector ? stageRoot.querySelector('.ahs-root') : null);
    if (!stage || !stage.dataset || stage.dataset.ahsBound === '1') return;
    stage.dataset.ahsBound = '1';
    var cid = str(stage.getAttribute('data-channel') || '');
    var state = (helpers && typeof helpers.state === 'function' ? helpers.state() : null) || {};
    var ctx = { root: stage, helpers: helpers, esc: escOf(helpers), cid: cid,
      channel: findChannel(state, cid) || {}, state: state };
    mem.ctx = ctx;

    function targetOf(e) {
      var t = e && e.target;
      if (!t || !t.closest) return null;
      var el = t.closest('[data-ahs-action]');
      return el && stage.contains(el) ? el : null;
    }
    stage.addEventListener('click', function (e) {
      var el = targetOf(e);
      if (!el || el.tagName === 'INPUT' || el.tagName === 'SELECT' || el.tagName === 'TEXTAREA') return;
      var action = str(el.getAttribute('data-ahs-action'));
      if (action) Promise.resolve(handleClick(ctx, action, el)).catch(function () {});
    });
    stage.addEventListener('change', function (e) {
      var el = targetOf(e);
      if (!el) return;
      var action = str(el.getAttribute('data-ahs-action'));
      var c = currentState(ctx);
      var v;
      if (action === 'avatar-guide-copy') {
        var srcId = str(el.value || '');
        var src = findChannel(c, srcId);
        var ta = stage.querySelector('[data-ahs-field="avatarGuide"]');
        if (src && ta) {
          ta.value = str(obj(src).avatarPrompt || BUILTIN_PROMPTS.thumbnail);
          setDraft(cid, 'avatarGuide', ta.value);
          el.value = '';
          say(helpers, true, 'Prompt loaded — press Save prompt to use it for this channel.');
        }
        return;
      }
      if (action === 'visual-change') {
        v = str(el.value || 'web');
        var inherit = v === 'inherit';
        var savedMode = inherit ? mainVisualMode(c) : v;
        Promise.resolve(mutate(ctx, 'channels-update', { id: cid, patch: { visualMode: savedMode } },
          null, 'Could not save visual sources.')).then(function (res) {
          if (!res) return;
          return mutate(ctx, 'settings-update', settingsPatch(c, cid, { visualModeInherit: inherit }, 'Visual sources ' + v),
            'Visual sources saved.');
        }).then(function (res) { if (res) refreshShell(helpers); });
        return;
      }
      if (action === 'build-change') {
        v = str(el.value || 'full_visuals');
        Promise.resolve(mutate(ctx, 'settings-update',
          settingsPatch(c, cid, { videoBuildMode: v }, 'Video build mode ' + v),
          v === 'audio_static_thumbnail' ? 'Audio + static thumbnail enabled.' : 'Full visuals enabled.'))
          .then(function (res) { if (res) refreshShell(helpers); });
        return;
      }
      if (action === 'dub-follow') {
        v = !!el.checked;
        Promise.resolve(mutate(ctx, 'settings-update', settingsPatch(c, cid, { dubbingFollowMain: v }, 'Dubbing follow main ' + v),
          v ? 'Dubbing follows the main page.' : 'Dubbing pinned to this channel.'))
          .then(function (res) { if (res) refreshShell(helpers); });
        return;
      }
      if (action === 'dub-lang') {
        // Reference saves each checkbox change; debounce so a burst of ticks
        // is one write and one shell refresh instead of many.
        clearTimeout(mem.timers.dubLang);
        mem.timers.dubLang = setTimeout(function () {
          Promise.resolve(handleClick(ctx, 'dub-save', el)).catch(function () {});
        }, 250);
        return;
      }
      if (action === 'weekly-refresh') {
        v = !!el.checked;
        Promise.resolve(mutate(ctx, 'settings-update', settingsPatch(c, cid, { weeklyRefresh: v }, 'Weekly refresh ' + v),
          v ? 'Weekly refresh on.' : 'Weekly refresh off.'))
          .then(function (res) { if (res) refreshShell(helpers); });
        return;
      }
      if (action === 'avatar-thumb') { Promise.resolve(handleClick(ctx, 'avatar-thumb', el)).catch(function () {}); return; }
      if (el.hasAttribute('data-ahs-field')) onFieldInput(ctx, el);
    });
    stage.addEventListener('input', function (e) {
      var el = targetOf(e);
      if (el && el.hasAttribute('data-ahs-field')) onFieldInput(ctx, el);
    });
    stage.addEventListener('blur', function (e) {
      var el = e && e.target;
      if (!el || !el.getAttribute || !stage.contains(el)) return;
      if (el.getAttribute('data-ahs-action') === 'prompt-blur') onFieldBlur(ctx, el);
    }, true);
  }

  var EXPORT_DEFAULTS = Object.assign({}, BUILTIN_PROMPTS);
  PROMPT_TABS.forEach(function (p) { EXPORT_DEFAULTS[p[0]] = builtinPrompt(p[0]); });

  return {
    render: render,
    bind: bind,
    /* Pure helpers are exported for Node harnesses. */
    /* Reference-equivalent pure surface used by the verification harness. */
    testMinutes: pureTestMinutes,
    testBandLabel: testBandLabel,
    buildModeLabel: buildModeLabel,
    freshnessRows: freshnessRows,
    freshnessStaleCount: freshnessStaleCount,
    promptTokens: tokensFor,
    promptLint: promptLint,
    settingsSummary: settingsSummary,
    changeLogRows: changeLogRows,
    dubbingPinned: dubbingPinned,
    dubbingEffective: dubbingEffective,
    /* State-aware variants retained for this module's own callers. */
    effectiveTestMinutes: testMinutes,
    testBand: testBand,
    tokensFor: tokensFor,
    settingsPatch: settingsPatch,
    channelResetPatch: channelResetPatch,
    careValue: careValue,
    carePrompts: carePrompts,
    carePromptBundle: carePromptBundle,
    carePromptPatch: carePromptPatch,
    safeJson: safeJson,
    listOfTestResults: listOfTestResults,
    passCount: passCount,
    PROMPT_TABS: PROMPT_TABS,
    DUB_LANGS: DUB_LANGS,
    DEFAULT_PROMPTS: EXPORT_DEFAULTS
  };
});
