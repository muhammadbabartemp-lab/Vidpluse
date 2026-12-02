/* VidPulse — Channel Draft Intelligence (reference a-b-v4 Tab 8 parity).
 * Pure, browser-side port of:
 *   Brain/Autopilot/channel_creation.py  (styles, parse_names, with_name,
 *       handle_of, is_channel_style, suggest_channel_style,
 *       apply_style_suggestions)
 *   Brain/Autopilot/autopilot.py:672-720 (brand_* prompt defaults)
 *   templates/index.html:16488-16590,16873-16935 (draft fields / handle UI)
 *   src/engine/autopilotStore.js:319-327 (brand field bounds)
 * No DOM at import time, no IPC, no network, no require, no ES modules.
 * Every export is defensive: malformed input yields bounded, empty-ish values
 * and never throws. All text is treated as untrusted.
 */
(function () {
    'use strict';

    var root = typeof window !== 'undefined' ? window
        : (typeof globalThis !== 'undefined' ? globalThis : this);
    var CDI = root.ChannelDraftIntelligence || (root.ChannelDraftIntelligence = {});

    /* ------------------------------------------------------------- helpers */
    function str(v) { return v === null || v === undefined ? '' : String(v); }
    function truthyStr(v) { return v ? String(v) : ''; } /* python str(v or "") */
    function bool(v) { return !!v; }
    function int(v, fallback) {
        var n = Number(v);
        return isFinite(n) ? Math.round(n) : fallback;
    }
    function clamp(n, lo, hi) { return Math.min(hi, Math.max(lo, n)); }
    function arr(v) { return Array.isArray(v) ? v : []; }
    function obj(v) { return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; }
    function copy(row) {
        var out = {}, k;
        for (k in row) if (Object.prototype.hasOwnProperty.call(row, k)) out[k] = row[k];
        return out;
    }
    /* autopilotStore str(value,max): String + trim + slice. */
    function bounded(v, max) { return str(v).trim().slice(0, max); }
    /* Wrap every public function so adversarial input can never throw. */
    function def(fn, fallback) {
        return function () {
            try { return fn.apply(null, arguments); }
            catch (e) { return fallback; }
        };
    }

    /* -------------------------------------------------------------- styles */
    var STYLE_CHOICES = [
        { value: 'auto', title: 'Auto', sub: "AI matches every scene's words" },
        { value: 'documentary', title: 'Documentary', sub: 'Locked calm, realistic, no flashy effects' },
        { value: 'clean', title: 'Clean Modern', sub: 'Crisp modern documentary look' },
        { value: 'vintage', title: 'Vintage / Archival', sub: 'Sepia, film grain, Ken Burns' },
        { value: 'cinematic', title: 'Cinematic Emotional', sub: 'Grades and slow moves for feeling' },
        { value: 'data', title: 'Data & Explainer', sub: 'Charts, counters, clean layouts' },
        { value: 'paper', title: 'Paper Storytelling', sub: 'Polaroids, notes, old maps' }
    ];
    var VALID_STYLES = STYLE_CHOICES.map(function (c) { return c.value; });

    /* Ordered keyword families — ties go to the earlier family. */
    var KEYWORDS = [
        ['vintage', ['history', 'historical', 'ancient', 'empire', 'war', 'medieval', 'mystery', 'crime',
            'cold case', 'unsolved', 'archival', 'vintage', 'retro', 'classic', 'kingdom',
            'dynasty', '1900', '1800']],
        ['cinematic', ['emotion', 'emotional', 'story', 'storytelling', 'biography', 'biopic', 'life',
            'inspire', 'inspiring', 'motivation', 'travel', 'cinematic', 'luxury', 'drama',
            'journey', 'human']],
        ['data', ['data', 'finance', 'business', 'tech', 'technology', 'ai', 'science', 'economy',
            'market', 'stocks', 'crypto', 'statistics', 'numbers', 'facts', 'explainer',
            'engineering', 'space', 'rocket']],
        ['paper', ['study', 'studies', 'notes', 'education', 'exam', 'learn', 'learning', 'tutorial',
            'handwriting', 'diary', 'journal', 'school', 'college', 'upsc', 'paper']],
        ['clean', ['news', 'politics', 'health', 'review', 'modern', 'minimal', 'vlog', 'commentary',
            'analysis', 'explained', 'opinion', 'daily', 'breaking', 'podcast']]
    ];

    /* ------------------------------------------------------- prompt defaults */
    var DEFAULT_PROMPTS = {
        brand_names: [
            'You are naming a brand-new YouTube channel that will compete in the same niche as the competitor channel in INPUT DATA.',
            'Study the competitor\'s name, description, top titles and audience. Suggest the requested number of NEW channel names that:',
            '- are short (1 to 3 words, under 20 characters), easy to say, spell and remember, and sound like a real channel in this niche;',
            '- hint at the niche or the promise without copying or closely imitating the competitor\'s name or any famous brand;',
            '- work as an @handle (letters and numbers only when joined) and look good on a round logo;',
            '- are all different from each other in style (some descriptive, some brandable, some with a strong word).',
            'Output format is strict and machine read. One line per name:',
            'NAME: <name> | WHY: <one short reason>',
            'After the names write exactly one final line with the strongest pick for a channel whose first video must go viral:',
            'BEST: <name>'
        ].join('\n'),
        brand_description: [
            'You are writing the About description of a brand-new YouTube channel called {CHANNEL_NAME}.',
            'INPUT DATA gives the competitor channel this new channel competes with, and STYLE_CHANNEL: the channel whose description style must be copied (often the same channel).',
            'Copy the STYLE_CHANNEL description\'s structure, length, line breaks, tone, emoji use, upload-promise line and call to action exactly, but write all new words for {CHANNEL_NAME} and its niche. Never copy sentences, names or links from it.',
            'The first 150 characters must say clearly what the channel is about and for whom, with the niche\'s main search keywords, because YouTube shows them in search and in the channel card. Mention how often new videos come out when the style channel does. No links, no e-mail addresses, no hashtags unless the style channel uses them.',
            'Return only the finished description text.'
        ].join('\n'),
        brand_logo: [
            'Write one image-generation prompt for the round YouTube profile logo of a new channel called {CHANNEL_NAME} in the niche described in INPUT DATA.',
            'The logo must read at 48 pixels: one bold simple symbol or monogram that fits the niche, centred, flat or lightly shaded, 2 to 3 strong colours that match the niche\'s thumbnail palette, high contrast on a plain background, square 1:1, nothing important near the edges (YouTube crops it to a circle), no small text, no real brand marks, no copy of the competitor\'s logo.',
            'Return only the prompt, one paragraph, no commentary.'
        ].join('\n'),
        brand_banner: [
            'Write one image-generation prompt for the YouTube channel banner of a new channel called {CHANNEL_NAME} in the niche described in INPUT DATA.',
            'Size 2560x1440 (16:9). Everything important (the channel name {CHANNEL_NAME} in large clean letters and a short promise line of at most 6 words) sits in the centre safe area of 1546x423 pixels so it shows on phones, TVs and computers. A strong niche-themed background that matches the logo colours and the niche\'s thumbnail palette, cinematic, uncluttered, no real brand marks, no copy of the competitor\'s banner. Spell every word exactly.',
            'Return only the prompt, one paragraph, no commentary.'
        ].join('\n')
    };

    /* ----------------------------------------------------------- regexes */
    /* Leading bullets / numbers / markdown (reference: ^[\s*\-\d.)]+, plus
       quotes, hashes and underscores for friendly LLM output). */
    var LEAD = /^[\s*\-.\d)"'\u2018\u2019\u201c\u201d#_•]+/;
    var NAME_LINE = /^NAME:\s*([^|]+?)(?:\s*\|\s*WHY:\s*(.+))?$/i;
    var BEST_LINE = /^BEST:\s*(.+)$/i;
    var EDGE = /^["'\u2018\u2019\u201c\u201d*]+|["'\u2018\u2019\u201c\u201d*.]+$/g;
    var NON_ALNUM = /[^A-Za-z0-9]/g;
    /* Built-in prompts document their output format with examples such as
       `NAME: <name> | WHY: <one short reason>`. An edited prompt can be echoed
       into the engine's `text` payload, so those placeholders must never be
       promoted into real suggestions. */
    var PLACEHOLDER = /^<[^<>]*>$/;

    function cleanName(v) {
        var out = truthyStr(v).replace(EDGE, '').trim().slice(0, 60);
        return PLACEHOLDER.test(out) ? '' : out;
    }
    function cleanWhy(v) {
        var out = truthyStr(v).replace(EDGE, '').trim().slice(0, 300);
        return PLACEHOLDER.test(out) ? '' : out;
    }
    function limitOf(v) { return clamp(int(v, 30), 0, 30); }
    function lower(v) { return str(v).toLowerCase(); }
    function uniquePush(out, name, why) {
        var key = lower(name), i;
        for (i = 0; i < out.length; i++) if (lower(out[i].name) === key) return false;
        out.push({ name: name, why: why });
        return true;
    }

    /* ------------------------------------------------------------ exports */
    CDI.STYLE_CHOICES = STYLE_CHOICES;
    CDI.VALID_STYLES = VALID_STYLES;

    CDI.isChannelStyle = def(function (value) {
        return typeof value === 'string' && VALID_STYLES.indexOf(value) >= 0;
    }, false);

    CDI.DEFAULT_PROMPTS = DEFAULT_PROMPTS;

    CDI.parseNames = def(function (text, limit) {
        var lim = limitOf(limit);
        /* Accept a raw string as before, or the engine bridge payload
           {names:[{name,why}], best, text}. Both shapes are deduped together. */
        var src = text && typeof text === 'object' ? obj(text) : null;
        var names = [], best = src ? (cleanName(src.best) || null) : null;
        if (src) {
            arr(src.names).forEach(function (item) {
                if (names.length >= lim) return;
                var name = typeof item === 'string' ? cleanName(item) : cleanName(obj(item).name);
                if (!name) return;
                uniquePush(names, name, typeof item === 'string' ? '' : cleanWhy(obj(item).why));
            });
        }
        var lines = str(src ? src.text : text).split(/\r\n|\n|\r/);
        for (var i = 0; i < lines.length; i++) {
            var line = lines[i].replace(LEAD, '').trim();
            var bm = BEST_LINE.exec(line);
            if (bm) { if (!best) best = cleanName(bm[1]) || null; continue; }
            var nm = NAME_LINE.exec(line);
            if (nm) {
                var name = cleanName(nm[1]);
                if (name && names.length < lim) uniquePush(names, name, cleanWhy(nm[2]));
            }
        }
        if (best && !names.some(function (n) { return lower(n.name) === lower(best); })) {
            names.unshift({ name: best, why: 'Best pick' });
        }
        if (names.length > lim) names = names.slice(0, lim);
        return { names: names, best: best || (names.length ? names[0].name : null) };
    }, { names: [], best: null });

    CDI.withName = def(function (prompt, name) {
        return str(prompt).split('{CHANNEL_NAME}').join(str(name));
    }, '');

    var UNAVAILABLE_HANDLE = '\u2014';
    CDI.handleOf = def(function (name) {
        var raw = str(name);
        var text = raw;
        try { if (typeof text.normalize === 'function') text = text.normalize('NFKD'); }
        catch (e) { text = raw; }
        var s = text.replace(NON_ALNUM, '');
        return s ? '@' + s : UNAVAILABLE_HANDLE;
    }, UNAVAILABLE_HANDLE);

    /* Single source of truth for the handle that is actually persisted on a
       child channel. `handleOf` stays display-oriented (NFKD, em-dash when no
       Latin characters survive); the engine needs a plain string and an empty
       value instead of the display sentinel. Callers that preview and callers
       that save MUST use the same helper, otherwise "Cafe Lab" and "Café Lab"
       drift apart. */
    CDI.persistedHandleOf = def(function (name) {
        var handle = CDI.handleOf(name);
        if (handle === UNAVAILABLE_HANDLE) return '';
        /* Preserve the engine's historical 30-alphanumeric cap: '@' + 30. */
        return str(handle).slice(0, 31);
    }, '');

    CDI.suggestChannelStyle = def(function (text) {
        /* Reference tokenisation: non-alphanumerics become spaces, collapse,
           pad with one space at each end so keyword families can scan. */
        var lowered = str(text).toLowerCase();
        var mapped = lowered.replace(/[^a-z0-9]/g, ' ').replace(/\s+/g, ' ').trim();
        var hay = ' ' + mapped + ' ';
        var best = 'clean', bestHits = 0;
        for (var i = 0; i < KEYWORDS.length; i++) {
            var hits = 0, words = KEYWORDS[i][1];
            for (var j = 0; j < words.length; j++) {
                if (hay.indexOf(' ' + words[j]) >= 0) hits++;
            }
            if (hits > bestHits) { best = KEYWORDS[i][0]; bestHits = hits; }
        }
        return best;
    }, 'clean');

    CDI.applyStyleSuggestions = def(function (channels, niche) {
        return arr(channels).map(function (row) {
            if (!row || typeof row !== 'object' || Array.isArray(row)) return row;
            var manual = function (v) {
                return typeof v === 'string' && v !== 'auto' && VALID_STYLES.indexOf(v) >= 0;
            };
            /* A hand-picked style (either key spelling) is never replaced. */
            if (manual(row.template_style) || manual(row.templateStyle)) return row;
            var hay = [str(row.name), str(niche), str(row.description)].join(' ');
            var suggested = CDI.suggestChannelStyle(hay);
            var updated = copy(row);
            updated.template_style = suggested;
            /* Mirror the camelCase spelling only when it was already present,
               so the function stays additive. */
            if (Object.prototype.hasOwnProperty.call(row, 'templateStyle')) {
                updated.templateStyle = suggested;
            }
            return updated;
        });
    }, []);

    CDI.normalizeDraft = def(function (src) {
        var s = obj(src);
        return {
            name: bounded(s.name, 120),
            description: bounded(s.description, 20000),
            logo_prompt: bounded(s.logo_prompt !== undefined ? s.logo_prompt
                : (s.logoPrompt !== undefined ? s.logoPrompt : s.logo), 20000),
            banner_prompt: bounded(s.banner_prompt !== undefined ? s.banner_prompt
                : (s.bannerPrompt !== undefined ? s.bannerPrompt : s.banner), 20000)
        };
    }, { name: '', description: '', logo_prompt: '', banner_prompt: '' });

    /* Manual (user-edited) draft state — reference apV437Sync / apV437SaveManual
       in templates/index.html. Parent and child drafts never share state; the
       caller keys them with manualDraftKey(parentId, childId). */
    CDI.manualDraftKey = def(function (parentId, childId) {
        return str(parentId).trim() + '::' + str(childId).trim();
    }, '::');

    CDI.normalizeManualDraft = def(function (src) {
        var s = obj(src), d = obj(s.draft), names = [];
        arr(s.names).forEach(function (item) {
            if (names.length >= 30) return;
            var name = bounded(typeof item === 'string' ? item : obj(item).name, 80);
            if (!name) return;
            /* 500 matches autopilotStore's persisted `why` cap so the store
               never truncates a value the UI already accepted. */
            var why = typeof item === 'string' ? '' : bounded(obj(item).why, 500);
            uniquePush(names, name, why);
        });
        var best = bounded(s.best !== undefined ? s.best : s.best_name, 80);
        var selected = bounded(s.selected_name !== undefined ? s.selected_name : s.selectedName, 80);
        /* BEST is always the first suggestion; dedupe is case-insensitive. */
        if (best) {
            var idx = -1, i;
            for (i = 0; i < names.length; i++) {
                if (lower(names[i].name) === lower(best)) { idx = i; break; }
            }
            if (idx > 0) names.unshift(names.splice(idx, 1)[0]);
            else if (idx < 0) names.unshift({ name: best, why: 'Best pick' });
        }
        if (names.length > 30) names = names.slice(0, 30);
        return {
            names: names,
            best: best,
            selected_name: selected,
            draft: {
                name: bounded(d.name !== undefined ? d.name
                    : (s.name !== undefined ? s.name : (selected || best)), 80),
                description: bounded(d.description, 20000),
                logo_prompt: bounded(d.logo_prompt !== undefined ? d.logo_prompt
                    : (d.logoPrompt !== undefined ? d.logoPrompt : d.logo), 20000),
                banner_prompt: bounded(d.banner_prompt !== undefined ? d.banner_prompt
                    : (d.bannerPrompt !== undefined ? d.bannerPrompt : d.banner), 20000)
            },
            generated_at: bounded(s.generated_at !== undefined ? s.generated_at : s.generatedAt, 60),
            source: bounded(s.source, 80)
        };
    }, {
        names: [], best: '', selected_name: '',
        draft: { name: '', description: '', logo_prompt: '', banner_prompt: '' },
        generated_at: '', source: ''
    });

    CDI.normalizeNames = def(function (list, limit) {
        var lim = limitOf(limit), out = [];
        arr(list).forEach(function (item) {
            if (out.length >= lim) return;
            var name = typeof item === 'string' ? cleanName(item)
                : cleanName(obj(item).name);
            if (!name) return;
            var why = typeof item === 'string' ? '' : cleanWhy(obj(item).why);
            uniquePush(out, name, why);
        });
        return out;
    }, []);

    CDI.toChannelBrand = def(function (draft) {
        var d = CDI.normalizeDraft(draft);
        return {
            name: d.name,
            description: d.description,
            handleHint: bounded(CDI.handleOf(d.name), 80),
            logo: d.logo_prompt,
            banner: d.banner_prompt
        };
    }, { name: '', description: '', handleHint: '', logo: '', banner: '' });

    /* Node consumers (engine, harnesses) can require this module directly;
       the browser keeps using window.ChannelDraftIntelligence. The guard has
       no DOM/IPC/network dependency and is inert when `module` is absent. */
    if (typeof module !== 'undefined' && module && module.exports) module.exports = CDI;

    CDI.splitCreateNames = def(function (first, names, used, howMany) {
        var count = clamp(int(howMany, 1), 1, 10);
        var taken = {};
        arr(used).forEach(function (u) {
            var key = lower(typeof u === 'string' ? cleanName(u) : cleanName(obj(u).name));
            if (key) taken[key] = true;
        });
        var out = [];
        function add(value) {
            if (out.length >= count) return;
            var name = cleanName(value);
            if (!name) return;
            var key = lower(name);
            if (taken[key] || out.some(function (n) { return lower(n) === key; })) return;
            taken[key] = true;
            out.push(name);
        }
        add(first);
        arr(names).forEach(function (n) {
            add(typeof n === 'string' ? n : obj(n).name);
        });
        return out;
    }, []);
}());
