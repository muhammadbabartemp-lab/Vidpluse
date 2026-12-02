'use strict';
/* Thumbnail Template Intelligence — pure browser/Node port of the reference
 * Brain/Autopilot/thumbnail_intelligence.py and thumbnail_packaging.py.
 *
 * No Electron, no network, no engine imports. Attaches
 * window.ThumbnailTemplateIntelligence and, when CommonJS is available,
 * module.exports. Every function is defensive: malformed AI replies and
 * partially saved channels must never throw into the page.
 */
(function (root) {
    'use strict';

    var TOKENS = ['{VIDEO_TITLE}', '{VIDEO_SUMMARY}', '{SPECIFIC_QUOTATIONS}'];
    var NO_TIMESTAMP_RULE =
        'NEVER draw a YouTube time-stamp, duration badge, progress bar, or any video-length ' +
        'overlay in the thumbnail. The duration badge visible on saved competitor screenshots ' +
        "is YouTube's own UI overlay baked into the screenshot, NOT part of the packaging — " +
        'it must not be analysed, copied or rendered.';

    var TEXT_SECTIONS = [
        ['NAME', 'name'], ['DESCRIPTION', 'description'], ['LAYOUT', 'layout'],
        ['MAX WORDS', 'max_words'], ['SUBJECT COUNT', 'subject_count'],
        ['FOCAL HIERARCHY', 'focal_hierarchy'], ['SAFE ZONE', 'safe_zone'],
        ['TEXT STYLE', 'text_style'], ['EMOTIONAL SIGNAL', 'emotional_signal'],
        ['LIGHTING', 'lighting'], ['BACKGROUND', 'background']
    ];
    var LIST_SECTIONS = [
        ['OBSERVED THUMBNAILS', 'observed_thumbnails'], ['TEXT EXAMPLES', 'text_examples'],
        ['PALETTE', 'palette'], ['COMPOSITION RULES', 'composition_rules'],
        ['VISUAL MOTIFS', 'visual_motifs'], ['MOBILE READABILITY', 'mobile_readability'],
        ['AVOID', 'avoid']
    ];
    var BLOCK_SECTIONS = [
        ['STYLE PROMPT', 'style_prompt'], ['PROMPT TEMPLATE', 'prompt_template']
    ];
    var SECTIONS = [];
    var SECTION_LABELS = Object.create(null);
    var LIST_KEYS = Object.create(null);
    TEXT_SECTIONS.forEach(function (p) { SECTIONS.push({ label: p[0], key: p[1], type: 'text' }); });
    LIST_SECTIONS.forEach(function (p) {
        SECTIONS.push({ label: p[0], key: p[1], type: 'list' });
        LIST_KEYS[p[1]] = true;
    });
    BLOCK_SECTIONS.forEach(function (p) { SECTIONS.push({ label: p[0], key: p[1], type: 'block' }); });
    SECTIONS.forEach(function (s) { SECTION_LABELS[s.label] = s.key; });

    var DEFAULT_INSTRUCTIONS =
        'Derive this channel\'s reusable YouTube thumbnail formula from the attached competitor ' +
        'thumbnails: reproduce the repeated layout and text system closely, but paint new artwork ' +
        'and never copy real logos or real people. In observed_thumbnails record every overlay word ' +
        'exactly as written with its font, colour, box and position. The prompt_template must read ' +
        'like a complete production brief and must contain the literal placeholders {VIDEO_TITLE}, ' +
        '{VIDEO_SUMMARY} and {SPECIFIC_QUOTATIONS}. Treat SPECIFIC_QUOTATIONS as optional source ' +
        'text and never invent a factual quotation. ' + NO_TIMESTAMP_RULE +
        ' Return ONLY one JSON object matching the supplied schema, with no markdown.';

    /* ------------------------------------------------------------ helpers */
    function isObj(v) { return v !== null && typeof v === 'object' && !Array.isArray(v); }
    function str(v) { return v === null || v === undefined ? '' : String(v); }
    function clip(v, n) { return str(v).slice(0, n); }
    function toInt(v, fallback) {
        var n = Number(v);
        if (!isFinite(n)) return fallback;
        return n < 0 ? Math.ceil(n) : Math.floor(n);
    }
    function clampInt(v, fallback, min, max) {
        var n = toInt(v, fallback);
        return Math.max(min, Math.min(max, n));
    }
    function nowIso() {
        try { return new Date().toISOString(); } catch (e) { return ''; }
    }
    var idSeq = 0;
    var idSeed = (typeof Date !== 'undefined' ? Date.now().toString(36) : 'tt') +
        Math.random().toString(36).slice(2, 7);
    function newId() { idSeq += 1; return idSeed + idSeq.toString(36); }
    function escapeRe(s) { return str(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

    function cleanList(value, limit, maxLen) {
        if (!Array.isArray(value)) return [];
        var out = [];
        for (var i = 0; i < value.length && out.length < limit; i++) {
            var item = value[i];
            if (item === null || item === undefined) continue;
            if (typeof item !== 'string' && typeof item !== 'number') continue;
            var s = str(item).trim();
            if (!s) continue;
            out.push(s.slice(0, maxLen));
        }
        return out;
    }

    /* ------------------------------------------------- packaging variants */
    function boundedMaxWords(value) {
        var n = Number(value);
        if (!isFinite(n)) return 4;
        return Math.max(0, Math.min(20, Math.floor(n)));
    }

    /* Normalise a derived/approved template to template_studio's shape. The
     * no-timestamp rule always occupies one avoid slot, so AI avoids are
     * capped at 19 before it is forced in. */
    function normalizeTemplateFields(raw) {
        var data = isObj(raw) ? raw : {};
        var avoid = cleanList(data.avoid, 19, 500).filter(function (x) {
            return !/time-?stamp|duration badge/i.test(x);
        });
        avoid.push(NO_TIMESTAMP_RULE);
        if (avoid.length > 20) avoid.length = 20;
        return {
            layout: clip(str(data.layout || ''), 600),
            text_style: clip(str(data.text_style || ''), 600),
            palette: cleanList(data.palette, 12, 400),
            composition_rules: cleanList(data.composition_rules, 20, 400),
            visual_motifs: cleanList(data.visual_motifs, 20, 400),
            emotional_signal: clip(str(data.emotional_signal || ''), 300),
            lighting: clip(str(data.lighting || ''), 300),
            background: clip(str(data.background || ''), 300),
            mobile_readability: cleanList(data.mobile_readability, 20, 400),
            avoid: avoid,
            max_words: boundedMaxWords(data.max_words)
        };
    }

    /* Deterministic, bounded id for a proven variant with no explicit link. */
    function stableTemplateId(name, summary) {
        var s = str(name) + '|' + str(summary);
        var h = 2166136261;
        for (var i = 0; i < s.length; i++) {
            h ^= s.charCodeAt(i);
            h = Math.imul ? Math.imul(h, 16777619) : (h * 16777619);
        }
        return 'tpl-' + (h >>> 0).toString(36);
    }

    /* First fenced or bare JSON object in an AI reply; throws on failure. */
    function parseJsonObject(text) {
        var raw = str(text).trim();
        if (!raw) throw new Error('empty AI reply');
        var fence = /```(?:json)?\s*(\{[\s\S]*?\})\s*```/i.exec(raw);
        var candidate = fence ? fence[1] : raw;
        if (!/^\s*\{/.test(candidate)) {
            var start = candidate.indexOf('{');
            var end = candidate.lastIndexOf('}');
            if (start < 0 || end <= start) throw new Error('no JSON object found');
            candidate = candidate.slice(start, end + 1);
        }
        var data;
        try { data = JSON.parse(candidate); }
        catch (e) { throw new Error('invalid JSON'); }
        if (!isObj(data)) throw new Error('JSON was not an object');
        return data;
    }

    function tryJsonObject(text) {
        try { return parseJsonObject(text); } catch (e) { return null; }
    }

    function idIndex(list) {
        var out = [];
        var arr = Array.isArray(list) ? list : [];
        arr.forEach(function (entry) {
            if (entry === null || entry === undefined) return;
            if (typeof entry === 'string' || typeof entry === 'number') {
                var s = str(entry).trim();
                if (s) out.push({ id: s, name: s });
            } else if (isObj(entry)) {
                out.push({
                    id: str(entry.id || entry.variant_id || entry.variantId || '').trim(),
                    name: str(entry.name || entry.variant_name || entry.variantName || '').trim()
                });
            }
        });
        return out;
    }

    function matchId(candidate, pool) {
        var key = str(candidate).trim();
        if (!key) return '';
        var i;
        for (i = 0; i < pool.length; i++) {
            if (pool[i].id && pool[i].id === key) return pool[i].id;
        }
        for (i = 0; i < pool.length; i++) {
            if (pool[i].name && pool[i].name.toLowerCase() === key.toLowerCase()) {
                return pool[i].id || pool[i].name;
            }
        }
        return pool.length === 0 ? clip(key, 120) : '';
    }

    /* ------------------------------------------------- labelled text I/O */
    function templateText(row) {
        var r = isObj(row) ? row : {};
        var lines = TEXT_SECTIONS.map(function (p) {
            var v = r[p[1]];
            return p[0] + ': ' + (v === null || v === undefined ? '' : str(v));
        });
        LIST_SECTIONS.forEach(function (p) {
            lines.push('');
            lines.push(p[0] + ':');
            var arr = Array.isArray(r[p[1]]) ? r[p[1]] : [];
            if (!arr.length) lines.push('- ');
            else arr.forEach(function (item) { lines.push('- ' + str(item)); });
        });
        BLOCK_SECTIONS.forEach(function (p) {
            lines.push('');
            lines.push(p[0] + ':');
            lines.push(str(r[p[1]] || ''));
        });
        return lines.join('\n').trim() + '\n';
    }

    function parseLabelledTemplate(text) {
        var data = {};
        var current = null;
        var buffer = [];
        function flush() {
            if (!current) return;
            var body = buffer.join('\n').trim();
            if (LIST_KEYS[current]) {
                var cleaned = body.split(/\r?\n/).map(function (line) {
                    return line.replace(/^[-*•]\s*/, '').trim();
                });
                data[current] = cleaned.filter(function (x) { return x.length > 0; });
            } else {
                data[current] = body;
            }
        }
        str(text).split(/\r?\n/).forEach(function (line) {
            var m = /^\s*([A-Z][A-Z ]{2,30}):\s*(.*)$/.exec(line);
            var key = m ? SECTION_LABELS[m[1].trim()] : null;
            if (key) {
                flush();
                current = key;
                buffer = m[2].trim() ? [m[2]] : [];
            } else if (current !== null) {
                buffer.push(line);
            }
        });
        flush();
        if (!Object.keys(data).length) throw new Error('The thumbnail template text has no labelled sections');
        return data;
    }

    function normalizeTemplate(data) {
        if (!isObj(data)) throw new Error('Gemini thumbnail template must be an object');
        var maxWords = clampInt(data.max_words, 4, 0, 20);
        var subjectCount = clampInt(data.subject_count, 1, 1, 10);
        function list(key, limit, maxLen) {
            var value = data[key];
            if (value === undefined || value === null) return [];
            if (!Array.isArray(value)) throw new Error('Gemini thumbnail template field ' + key + ' must be a list');
            return cleanList(value, limit, maxLen);
        }
        var clean = {
            name: clip(str(data.name || 'Gemini thumbnail style').trim(), 120),
            description: clip(str(data.description || '').trim(), 1000),
            prompt_template: clip(str(data.prompt_template || '').trim(), 12000),
            style_prompt: clip(str(data.style_prompt || '').trim(), 4000),
            max_words: maxWords,
            subject_count: subjectCount,
            focal_hierarchy: clip(str(data.focal_hierarchy || 'one clear subject'), 500),
            safe_zone: clip(str(data.safe_zone || 'center 80%'), 200),
            palette: list('palette', 12, 30).map(function (x) { return x.slice(0, 30); }),
            text_style: clip(str(data.text_style || ''), 500),
            composition_rules: list('composition_rules', 20, 500),
            visual_motifs: list('visual_motifs', 20, 500),
            emotional_signal: clip(str(data.emotional_signal || ''), 500),
            lighting: clip(str(data.lighting || ''), 500),
            background: clip(str(data.background || ''), 500),
            mobile_readability: list('mobile_readability', 20, 500),
            avoid: list('avoid', 20, 500),
            layout: clip(str(data.layout || '').trim(), 1000),
            text_examples: list('text_examples', 20, 500),
            observed_thumbnails: list('observed_thumbnails', 12, 500)
        };
        if (!clean.style_prompt) throw new Error('Gemini thumbnail template is missing style_prompt');
        var missing = TOKENS.filter(function (t) { return clean.prompt_template.indexOf(t) < 0; });
        if (missing.length) throw new Error('Gemini thumbnail template is missing required placeholders: ' + missing.join(', '));
        return clean;
    }

    var LABEL_LINE = new RegExp('^\\s*(?:' + SECTIONS.map(function (s) {
        return escapeRe(s.label);
    }).join('|') + ')\\s*:', 'm');

    function parseTemplate(text) {
        var raw = str(text).trim();
        if (LABEL_LINE.test(raw)) return normalizeTemplate(parseLabelledTemplate(raw));
        var fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(raw);
        var candidate = fenced ? fenced[1] : raw;
        candidate = candidate.trim();
        if (candidate.charAt(0) === '[') throw new Error('Gemini thumbnail template must be an object');
        if (candidate.charAt(0) !== '{') {
            var start = candidate.indexOf('{');
            var end = candidate.lastIndexOf('}');
            if (start < 0 || end <= start) throw new Error('Gemini did not return a valid JSON thumbnail template');
            candidate = candidate.slice(start, end + 1);
        }
        var data;
        try { data = JSON.parse(candidate); }
        catch (e) { throw new Error('Gemini did not return a valid JSON thumbnail template'); }
        return normalizeTemplate(data);
    }

    /* --------------------------------------------------------- AI prompts */
    function analysisPrompt(channel, competitors, instruction, imageManifest) {
        var ch = isObj(channel) ? channel : {};
        var research = isObj(ch.research) ? ch.research : {};
        var channelData = isObj(research.channel) ? research.channel : {};
        var comps = Array.isArray(competitors) ? competitors.slice(0, 30) : [];
        function integer(x) { return toInt(x, 0); }
        var evidence = comps.map(function (x) {
            var c = isObj(x) ? x : {};
            return {
                title: clip(c.title || '', 300),
                views: integer(c.view_count !== undefined ? c.view_count : c.views),
                likes: integer(c.like_count !== undefined ? c.like_count : c.likes),
                comments: integer(c.comment_count !== undefined ? c.comment_count : c.comments),
                duration: str(c.duration || c.duration_seconds || ''),
                published_at: clip(str(c.published_at || ''), 50)
            };
        });
        var transcripts = [];
        var rows = Array.isArray(research.transcripts) ? research.transcripts.slice(0, 5) : [];
        rows.forEach(function (row) {
            if (!isObj(row) || row.status !== 'ready') return;
            var text = str(row.text || '').trim();
            transcripts.push({
                title: clip(row.title || '', 300),
                opening_excerpt: text.slice(0, 1200),
                word_count: text.split(/\s+/).filter(Boolean).length
            });
        });
        var schema = {
            observed_thumbnails: ['thumbnail 1: layout, subject, every overlay text exactly as written with colour/box/position, badges, arrows, colours'],
            layout: 'the repeated panel layout and where text banner, badges and arrows sit',
            text_examples: ['overlay text seen on the thumbnails, exactly as written'],
            name: 'short reusable style name',
            description: 'what makes this style work',
            prompt_template: 'complete image prompt containing {VIDEO_TITLE}, {VIDEO_SUMMARY}, and {SPECIFIC_QUOTATIONS}',
            style_prompt: 'complete visual directions for an original thumbnail image',
            max_words: 4,
            subject_count: 1,
            focal_hierarchy: 'primary then secondary elements',
            safe_zone: 'center 80%',
            palette: ['#hex'],
            text_style: 'font weight, casing, placement',
            composition_rules: ['rule'],
            visual_motifs: ['motif'],
            emotional_signal: 'audience emotion and curiosity trigger',
            lighting: 'specific lighting direction',
            background: 'background treatment and depth',
            mobile_readability: ['rule'],
            avoid: ['rule']
        };
        var guidance = str(instruction || '').trim().slice(0, 12000);
        var base =
            'Analyze every attached competitor thumbnail as visual evidence and use the supplied ' +
            'channel evidence. Derive this channel\'s reusable YouTube thumbnail formula: reproduce ' +
            'its repeated layout and text system closely, but paint new artwork and never copy real ' +
            'logos or real people. In observed_thumbnails describe each image\'s panel layout, ' +
            'main-subject scale, EVERY overlay word exactly as written together with its font, ' +
            'colour, box, position and casing, plus badges, arrows, circles, logos or labels and ' +
            'where they sit. In text_style write the exact font family, weight, casing, text colour, ' +
            'box or outline colour, and on-image position. ' +
            'The prompt_template must read like a complete production brief and must contain the ' +
            'literal placeholders {VIDEO_TITLE}, {VIDEO_SUMMARY}, and {SPECIFIC_QUOTATIONS}. It must ' +
            'specify composition, primary subject, facial or emotional signal, background, lighting, ' +
            'contrast, palette, typography, safe zones, mobile readability, and prohibited elements. ' +
            'Treat SPECIFIC_QUOTATIONS as optional source text and never invent a factual quotation. ' +
            NO_TIMESTAMP_RULE + ' ' +
            'Return ONLY one JSON object matching this schema, with no markdown: ' + JSON.stringify(schema);
        if (guidance) base += '\nAdditional thumbnail-template instructions: ' + guidance;
        var files = isObj(research.files) ? research.files : {};
        var payload = {
            channel: {
                name: ch.name || channelData.title || '',
                description: channelData.description || '',
                scope: ch.scope || '',
                strategy: ch.strategy || '',
                tone_notes: ch.tone_notes || '',
                subscriber_count: channelData.subscriber_count || '',
                view_count: channelData.view_count || '',
                video_count: channelData.video_count || '',
                artwork: { logo_available: !!files.logo, banner_available: !!files.banner },
                insights: ch.insights || '',
                upload_patterns: research.schedule_patterns || ''
            },
            attached_images: Array.isArray(imageManifest) ? imageManifest : [],
            competitor_videos: evidence,
            transcript_evidence: transcripts
        };
        var json = '';
        try { json = JSON.stringify(payload); } catch (e) { json = ''; }
        return base + '\nChannel evidence: ' + json.slice(0, 24000);
    }

    function validateTemplate(row) {
        var errors = [];
        if (!isObj(row)) return { ok: false, errors: ['template must be an object'] };
        var pt = str(row.prompt_template || '');
        TOKENS.forEach(function (t) { if (pt.indexOf(t) < 0) errors.push('missing ' + t); });
        if (!str(row.style_prompt || '').trim()) errors.push('missing style_prompt');
        var mw = row.max_words;
        if (typeof mw !== 'number' || !isFinite(mw) || mw < 0 || mw > 20) errors.push('max_words out of range');
        var sc = row.subject_count;
        if (typeof sc !== 'number' || !isFinite(sc) || sc < 1 || sc > 10) errors.push('subject_count out of range');
        return { ok: errors.length === 0, errors: errors };
    }

    /* ------------------------------------------------------------- status */
    function isTemplateTask(task) {
        if (!isObj(task)) return false;
        if (task.template_only === true || task.templateOnly === true) return true;
        var kind = str(task.kind || task.type || '').toLowerCase();
        return /thumb.*template|template.*thumb/.test(kind);
    }
    function isActive(status) {
        return /^(queued|running|active|processing|pending|in_progress)$/i.test(str(status || '').trim());
    }
    function statusOf(channelValue, tasks) {
        var ch = isObj(channelValue) ? channelValue : {};
        var list = Array.isArray(tasks) ? tasks : [];
        var active = list.some(function (t) { return isTemplateTask(t) && isActive(t.status); });
        if (active) return 'Analyzing';
        var draft = ch.thumbnail_template_draft;
        if (isObj(draft) && str(draft.id || '')) return 'Draft';
        if (str(ch.thumbnail_template_id || '')) return 'Approved';
        var attempted = list.some(function (t) { return isTemplateTask(t); });
        if (attempted) return 'Needs attention';
        return 'Not generated';
    }

    /* ------------------------------------------------- shelf and variants */
    function cleanShelf(value) {
        try {
            var shelf = isObj(value) ? value : {};
            var rawVariants = Array.isArray(shelf.variants) ? shelf.variants : [];
            var variants = [];
            for (var i = 0; i < rawVariants.length && variants.length < 60; i++) {
                var row = rawVariants[i];
                if (!isObj(row)) continue;
                var kind = str(row.kind || '').trim();
                if (kind !== 'proven' && kind !== 'invented') continue;
                var history = [];
                var rawHistory = Array.isArray(row.history) ? row.history : [];
                for (var h = 0; h < rawHistory.length && history.length < 40; h++) {
                    var entry = rawHistory[h];
                    if (!isObj(entry)) continue;
                    history.push({
                        id: str(entry.id || ''),
                        at: str(entry.at || ''),
                        video_title: str(entry.video_title || ''),
                        video_summary: str(entry.video_summary || ''),
                        design_note: str(entry.design_note || ''),
                        prompt: str(entry.prompt || ''),
                        thumb_path: str(entry.thumb_path || ''),
                        approved: entry.approved === undefined ? null : entry.approved
                    });
                }
                variants.push({
                    id: str(row.id || '') || ('shelf-' + i),
                    kind: kind,
                    name: clip(row.name || 'Unnamed packaging', 120),
                    summary: clip(row.summary || '', 600),
                    enabled: row.enabled === undefined ? true : !!row.enabled,
                    removed: !!row.removed,
                    approved: row.approved === undefined ? null : row.approved,
                    created_at: str(row.created_at || '') || '1970-01-01T00:00:00+00:00',
                    template_id: str(row.template_id || ''),
                    method: clip(row.method || '', 4000),
                    origin: isObj(row.origin) ? row.origin : {},
                    template: isObj(row.template) ? normalizeTemplateFields(row.template) : null,
                    // An approved design keeps its own prompt so its samples are
                    // rendered from that design, not from the channel default.
                    template_prompt: clip(row.template_prompt || '', 8000),
                    history: history
                });
            }
            var samples = isObj(shelf.samples) ? shelf.samples : {};
            var rawItems = Array.isArray(samples.items) ? samples.items : [];
            var items = [];
            for (var j = 0; j < rawItems.length && items.length < 6; j++) {
                var item = rawItems[j];
                if (!isObj(item) || !str(item.thumb_path || '').trim()) continue;
                items.push({
                    variant_id: str(item.variant_id || ''),
                    variant_name: clip(item.variant_name || '', 120),
                    kind: str(item.kind || ''),
                    task_id: str(item.task_id || ''),
                    thumb_path: str(item.thumb_path || '')
                });
            }
            return {
                derived_at: str(shelf.derived_at || ''),
                variants: variants,
                samples: {
                    title: clip(samples.title || '', 300),
                    created_at: str(samples.created_at || ''),
                    task_id: str(samples.task_id || ''),
                    items: items
                }
            };
        } catch (e) {
            return { derived_at: '', variants: [], samples: { title: '', created_at: '', task_id: '', items: [] } };
        }
    }

    function makeProvenVariant(name, summary, templateId, origin, createdAt, extra) {
        var x = isObj(extra) ? extra : {};
        return {
            id: str(x.id || '') || newId(),
            kind: 'proven',
            name: clip(name || 'Niche packaging', 120),
            summary: clip(summary || '', 600),
            template_id: str(templateId || x.template_id || ''),
            enabled: x.enabled === undefined ? true : !!x.enabled,
            removed: !!x.removed,
            approved: x.approved === undefined ? null : x.approved,
            method: clip(x.method || '', 4000),
            origin: isObj(origin) ? origin : (isObj(x.origin) ? x.origin : {}),
            template: isObj(x.template) ? normalizeTemplateFields(x.template) : null,
            history: Array.isArray(x.history) ? x.history : [],
            created_at: str(createdAt || '') || nowIso()
        };
    }

    function makeInventedVariant(name, summary, method, createdAt, extra) {
        var x = isObj(extra) ? extra : {};
        return {
            id: str(x.id || '') || newId(),
            kind: 'invented',
            name: clip(name || 'Invented packaging', 120),
            summary: clip(summary || '', 600),
            template_id: str(x.template_id || ''),
            enabled: x.enabled === undefined ? true : !!x.enabled,
            removed: !!x.removed,
            approved: x.approved === undefined ? null : x.approved,
            method: clip(method || '', 4000),
            origin: isObj(x.origin) ? x.origin : {},
            template: null,
            history: Array.isArray(x.history) ? x.history : [],
            created_at: str(createdAt || '') || nowIso()
        };
    }

    function addHistory(variant, title, summary, note, prompt, thumbPath) {
        if (!isObj(variant) || variant.kind !== 'invented') return;
        if (!Array.isArray(variant.history)) variant.history = [];
        variant.history.unshift({
            at: nowIso(),
            video_title: clip(title, 300),
            video_summary: clip(summary, 800),
            design_note: clip(note, 1200),
            prompt: clip(prompt, 4000),
            thumb_path: clip(thumbPath, 600)
        });
        if (variant.history.length > 40) variant.history.length = 40;
    }

    function deriveShelf(input) {
        var args = Array.prototype.slice.call(arguments);
        var cfg = isObj(input) ? input : {
            competitors: input, styles: args[1], invented: args[2],
            channelName: args[3], channelBrief: args[4],
            existing: args[5], createdAt: args[6]
        };
        var base = cleanShelf(cfg.existing);
        var variants = base.variants.slice(0, 60);
        var createdAt = str(cfg.createdAt || '') || base.derived_at || nowIso();
        /* Repeated Analyze runs must upsert, not append: kind + casefolded name
         * identifies a variant. Existing identity, flags, approval, history and
         * template survive; derived metadata is refreshed. */
        var index = Object.create(null);
        variants.forEach(function (v) {
            index[v.kind + '\u0000' + str(v.name).toLowerCase()] = v;
        });
        var styles = Array.isArray(cfg.styles) ? cfg.styles.slice(0, 6) : [];
        styles.forEach(function (s) {
            var row = isObj(s) ? s : {};
            var rawTpl = isObj(row.template) ? row.template : null;
            var name = clip(str(row.name || (rawTpl && rawTpl.name) || 'Niche packaging'), 120);
            var summary = clip(str(row.summary || (rawTpl && rawTpl.description) || ''), 600);
            var suppliedId = str((rawTpl && rawTpl.id) || row.template_id || '');
            var templateId = suppliedId || stableTemplateId(name, summary);
            var origin = { source: 'cluster', channel: str(cfg.channelName || '') };
            var key = 'proven\u0000' + name.toLowerCase();
            var target = index[key];
            if (target) {
                target.summary = summary;
                target.method = clip(str(row.method || ''), 4000);
                // An approved design owns its template id; re-deriving must not
                // replace it with the stable id derived from the style name.
                target.template_id = suppliedId || str(target.template_id || '') || templateId;
                target.origin = origin;
                return;
            }
            var made = makeProvenVariant(
                name, summary, templateId, origin, createdAt,
                {
                    id: row.id,
                    template: rawTpl,
                    approved: row.approved,
                    enabled: row.enabled,
                    removed: row.removed
                }
            );
            index[key] = made;
            variants.push(made);
        });
        var invented = Array.isArray(cfg.invented) ? cfg.invented.slice(0, 6) : [];
        invented.forEach(function (s) {
            var row = isObj(s) ? s : {};
            var name = clip(str(row.name || 'Invented packaging'), 120);
            var summary = clip(str(row.summary || ''), 600);
            var method = clip(str(row.method || ''), 4000);
            var origin = isObj(row.origin) ? row.origin : {};
            var key = 'invented\u0000' + name.toLowerCase();
            var target = index[key];
            if (target) {
                target.summary = summary;
                target.method = method;
                // Same rule as proven: never clear an approved template link.
                target.template_id = str(row.template_id || '') || str(target.template_id || '');
                target.origin = origin;
                return;
            }
            var made = makeInventedVariant(name, summary, method, createdAt, {
                id: row.id,
                approved: row.approved,
                enabled: row.enabled,
                removed: row.removed,
                origin: origin,
                template_id: row.template_id
            });
            index[key] = made;
            variants.push(made);
        });
        if (variants.length > 60) variants.length = 60;
        return cleanShelf({ derived_at: createdAt, variants: variants, samples: base.samples });
    }

    function pickPrompt(videoTitle, videoSummary, videoAbout, proven, invented, channelBrief) {
        var p = Array.isArray(proven) ? proven : [];
        var inv = Array.isArray(invented) ? invented : [];
        function rows(list) {
            return list.map(function (v) {
                var o = isObj(v) ? v : {};
                return '- id ' + str(o.id || '') + ' | ' + str(o.name || '') + ' | ' + str(o.summary || '');
            }).join('\n') || '- (none)';
        }
        return [
            'Choose the 3 thumbnail packaging variants that will make ONE upcoming video win the click in this niche.',
            '',
            'VIDEO TITLE: ' + clip(videoTitle, 300),
            'VIDEO SUMMARY: ' + clip(videoSummary, 1200),
            'VIDEO ABOUT: ' + clip(videoAbout, 1200),
            '',
            'Channel brief: ' + clip(channelBrief, 1200),
            '',
            'PROVEN packaging templates (already working in this niche — pick exactly 2):',
            rows(p),
            '',
            'INVENTED packaging methods (fresh niche-native styles — pick exactly 1):',
            rows(inv),
            '',
            'RULES: choose from these ids only, never invent ids. Prefer the proven styles whose packaging matches this video\'s emotional promise; pick the invented style that adds the freshest contrast for the feed. If fewer proven ids exist than 2, take what exists and fill the difference with invented ids.',
            NO_TIMESTAMP_RULE,
            '',
            'Answer with ONLY a JSON object:',
            '{"proven":[{"id":"...","reason":"one short sentence"}],"invented":{"id":"...","reason":"one short sentence"}}'
        ].join('\n');
    }

    /* ------------------------------------------- packaging prompt builders */
    function packagingAnalysisPrompt(channelBrief, competitor, imageManifest) {
        var list = Array.isArray(competitor) ? competitor : [competitor];
        var rows = list.slice(0, 6).map(function (item, i) {
            var c = isObj(item) ? item : (typeof item === 'string' ? { title: item } : {});
            var title = clip(str(c.title || c.video_title || ''), 200);
            var views = toInt(c.view_count !== undefined ? c.view_count : c.views, 0);
            var pos = toInt(c.position !== undefined ? c.position : (i + 1), i + 1);
            var total = toInt(c.total !== undefined ? c.total : list.length, list.length);
            return 'THUMBNAIL ' + pos + ' of ' + total + ': "' + title + '" (' + views + ' views)';
        }).join('\n') || '- (no competitor supplied)';
        var files = Array.isArray(imageManifest) ? imageManifest : [];
        var attached = files.slice(0, 12).map(function (f) {
            return '- ' + clip(str(isObj(f) ? (f.path || f.url || f.name || '') : f), 300);
        }).join('\n') || '- (no attached images)';
        return [
            'You are a YouTube packaging analyst. Describe ONLY the repeatable PACKAGING of the attached competitor thumbnail(s) — never the specific artwork or the video topic.',
            '',
            'Channel brief: ' + clip(str(channelBrief), 1500),
            'Competitor thumbnail(s):\n' + rows,
            'Attached images:\n' + attached,
            '',
            'Answer with exactly these labelled lines:',
            'SUBJECT: what the character/subject is and WHERE it sits in the frame (left/right/centre, size, crop)',
            'TEXT: overlay text treatment — position, size, casing, colour, box/outline, how many words',
            'COLOURS: the colour world (dominant colours, contrast approach, background tone)',
            'COMPOSITION: the layout family and depth (layers, framing, focal hierarchy)',
            'EMOTION: the emotional signal the packaging broadcasts (shock, authority, mystery, ...)',
            'EXTRAS: recurring motifs or devices this packaging relies on (arrows, circles, badges, props)',
            NO_TIMESTAMP_RULE,
            'Keep every line short and factual. Do not mention the video topic or guess its content.'
        ].join('\n');
    }

    function parsePackagingAnalysis(text) {
        var keys = ['subject', 'text', 'colours', 'composition', 'emotion', 'extras'];
        var out = {};
        keys.forEach(function (k) { out[k] = ''; });
        if (text === null || text === undefined) return out;
        function fill(obj) {
            keys.forEach(function (k) {
                var upper = k.toUpperCase();
                var title = k.charAt(0).toUpperCase() + k.slice(1);
                var v = obj[k] !== undefined ? obj[k]
                    : (obj[upper] !== undefined ? obj[upper] : obj[title]);
                out[k] = clip(str(v), 1200);
            });
        }
        if (isObj(text)) { fill(text); return out; }
        var raw = str(text).trim();
        if (!raw) return out;
        var data = tryJsonObject(raw);
        if (data) { fill(data); return out; }
        var map = {
            SUBJECT: 'subject', TEXT: 'text', COLOURS: 'colours',
            COMPOSITION: 'composition', EMOTION: 'emotion', EXTRAS: 'extras'
        };
        var current = null;
        var buffer = [];
        function flush() {
            if (!current) return;
            out[current] = clip(buffer.join(' ').trim(), 1200);
        }
        raw.split(/\r?\n/).forEach(function (line) {
            var m = /^\s*(SUBJECT|TEXT|COLOURS|COMPOSITION|EMOTION|EXTRAS)\s*:\s*(.*)$/i.exec(line);
            if (m) {
                flush();
                current = map[m[1].toUpperCase()];
                buffer = [m[2] || ''];
            } else if (current) {
                buffer.push(line.trim());
            }
        });
        flush();
        return out;
    }

    function clusterPrompt(channelName, channelBrief, packages, styleCount) {
        var rows = Array.isArray(packages) ? packages : [];
        var lines = rows.slice(0, 12).map(function (item, i) {
            var p = isObj(item) ? item : {};
            var no = p.no !== undefined ? p.no : (p.index !== undefined ? p.index : i + 1);
            var title = clip(str(p.video_title || p.title || ''), 150);
            var views = toInt(p.views !== undefined ? p.views : p.view_count, 0);
            return 'THUMBNAIL ' + str(no) + ' — "' + title + '" (' + views + ' views)\n' +
                clip(str(p.packaging || p.analysis || ''), 1200);
        }).join('\n\n') || '- (no packaging descriptions supplied)';
        var count = clampInt(styleCount, 6, 1, 6);
        return [
            'These are packaging descriptions of the top saved competitor thumbnails of ONE YouTube channel ("' + clip(str(channelName), 120) + '").',
            'Channel brief: ' + clip(str(channelBrief), 1500),
            '',
            lines,
            '',
            'TASK: decide how many DISTINCT packaging styles these thumbnails use, up to ' + count +
                '. Two thumbnails share a style when their subject placement, text treatment and colour world match. For EVERY distinct style write one thumbnail-template record that reproduces that packaging as a reusable system.',
            'The styles must stay inside this niche\'s packaging DNA — never invent a foreign look.',
            NO_TIMESTAMP_RULE + ' Every style\'s "avoid" list must include never drawing a time-stamp or duration badge.',
            'Answer with ONLY a JSON object:',
            '{"styles":[{"name":"short style name","summary":"one sentence a creator reads","source":1,"template":{"layout":"...","text_style":"...","palette":["..."],"composition_rules":["..."],"visual_motifs":["..."],"emotional_signal":"...","lighting":"...","background":"...","mobile_readability":["..."],"avoid":["..."],"max_words":4}}]}'
        ].join('\n');
    }

    function parsePackagingStyles(raw) {
        if (raw === null || raw === undefined) return [];
        var data;
        if (Array.isArray(raw)) data = { styles: raw };
        else if (typeof raw === 'string') data = parseJsonObject(raw);
        else if (isObj(raw)) data = raw;
        else return [];
        var list = Array.isArray(data.styles) ? data.styles : [];
        return list.slice(0, 6).map(function (row) {
            var s = isObj(row) ? row : {};
            return {
                name: clip(str(s.name || ''), 120),
                summary: clip(str(s.summary || ''), 600),
                source: clampInt(s.source, 0, 0, 9999),
                template: normalizeTemplateFields(s.template)
            };
        });
    }

    function inventPrompt(styles, channelBrief, count) {
        var arr = Array.isArray(styles) ? styles
            : (styles === null || styles === undefined ? [] : [styles]);
        var joined = arr.slice(0, 12).map(function (s) {
            if (isObj(s)) return '- ' + clip(str(s.summary || s.name || ''), 300);
            return '- ' + clip(str(s), 300);
        }).join('\n') || '- (none described)';
        var n = clampInt(count, 3, 1, 6);
        return [
            'You invent NEW YouTube thumbnail packaging styles for a channel WITHOUT leaving its niche.',
            '',
            'Packaging styles that already win for this niche and audience:',
            joined,
            '',
            'Channel brief: ' + clip(str(channelBrief), 1500),
            '',
            'TASK: invent ' + n + ' NEW packaging styles. Each must target the SAME audience and feel native to this niche\'s packaging DNA while being visibly FRESH next to the existing styles in a subscription feed. For each, write a METHOD: concrete step-by-step instructions an AI prompt-writer can follow to produce a thumbnail prompt in this style for any future video idea of this channel (subject placement, text treatment, colour rules, composition, emotion, what to avoid).',
            NO_TIMESTAMP_RULE,
            'Answer with ONLY a JSON object:',
            '{"invented":[{"name":"short style name","summary":"one sentence","method":"detailed reusable recipe for writing prompts in this style"}]}'
        ].join('\n');
    }

    function parseInvented(raw) {
        if (raw === null || raw === undefined) return [];
        var data;
        if (Array.isArray(raw)) data = { invented: raw };
        else if (typeof raw === 'string') data = parseJsonObject(raw);
        else if (isObj(raw)) data = raw;
        else return [];
        var list = Array.isArray(data.invented) ? data.invented : [];
        return list.slice(0, 6).map(function (row) {
            var s = isObj(row) ? row : {};
            return {
                name: clip(str(s.name || ''), 120),
                summary: clip(str(s.summary || ''), 600),
                method: clip(str(s.method || ''), 4000)
            };
        });
    }

    function parsePick(raw, validProvenIds, validInventedIds) {
        var empty = { proven: [], invented: { id: '', reason: '' } };
        if (raw === null || raw === undefined) return empty;
        var data;
        if (typeof raw === 'string') data = parseJsonObject(raw);
        else if (isObj(raw)) data = raw;
        else return empty;
        var provenPool = idIndex(validProvenIds);
        var inventedPool = idIndex(validInventedIds);
        var provenRows = Array.isArray(data.proven) ? data.proven : [];
        var proven = [];
        for (var i = 0; i < provenRows.length && proven.length < 2; i++) {
            var row = isObj(provenRows[i]) ? provenRows[i] : {};
            var id = matchId(row.id || row.name || row.variant_id || row.variant_name, provenPool);
            if (!id) continue;
            proven.push({ id: id, reason: clip(str(row.reason || ''), 300) });
        }
        var invRaw = isObj(data.invented) ? data.invented : {};
        var invId = matchId(invRaw.id || invRaw.name || invRaw.variant_id || invRaw.variant_name, inventedPool);
        return {
            proven: proven,
            invented: { id: invId, reason: clip(str(invRaw.reason || ''), 300) }
        };
    }

    function writtenPromptPrompt(variant, videoTitle, videoSummary, channelBrief) {
        var v = isObj(variant) ? variant : {};
        return [
            'You are a YouTube thumbnail prompt writer working STRICTLY inside one invented packaging style.',
            '',
            'STYLE NAME: ' + clip(str(v.name || ''), 200),
            'STYLE SUMMARY: ' + clip(str(v.summary || ''), 800),
            'STYLE METHOD (follow every rule):\n' + clip(str(v.method || ''), 4000),
            '',
            'VIDEO TITLE: ' + clip(str(videoTitle), 300),
            'VIDEO SUMMARY: ' + clip(str(videoSummary), 1200),
            'Channel brief: ' + clip(str(channelBrief), 800),
            '',
            'TASK: write the final image-generation prompt that renders THIS video\'s thumbnail in this packaging style: 16:9, 1280x720 composition, mobile-readable, correct spelling of the few overlay words, nothing important in the bottom-right timestamp corner.',
            NO_TIMESTAMP_RULE,
            'Then write a two-sentence DESIGN NOTE describing what the created design looks like (for the style\'s history).',
            'Answer with ONLY a JSON object:',
            '{"prompt":"the full thumbnail prompt","design_note":"two sentences"}'
        ].join('\n');
    }

    function parseWritten(raw) {
        var out = { prompt: '', design_note: '' };
        var data = {};
        if (typeof raw === 'string') {
            try { data = parseJsonObject(raw); } catch (e) { data = {}; }
        } else if (isObj(raw)) data = raw;
        out.prompt = clip(str(data.prompt || data.prompt_template || ''), 12000);
        out.design_note = clip(str(data.design_note || data.designNote || ''), 2000);
        if (out.prompt.indexOf(NO_TIMESTAMP_RULE) < 0) {
            var tail = (out.prompt ? '\n' : '') + NO_TIMESTAMP_RULE;
            out.prompt = clip(out.prompt, Math.max(0, 12000 - tail.length)) + tail;
        }
        return out;
    }

    function rankPrompt(candidates) {
        var cfg = isObj(candidates) ? candidates : {};
        var list = Array.isArray(candidates) ? candidates
            : (Array.isArray(cfg.candidates) ? cfg.candidates
                : (Array.isArray(cfg.picks) ? cfg.picks
                    : (Array.isArray(cfg.designs) ? cfg.designs : [])));
        var first = isObj(list[0]) ? list[0] : {};
        var title = cfg.video_title || cfg.title || first.video_title || first.title || '';
        var summary = cfg.video_summary || cfg.summary || first.video_summary || first.summary || '';
        var rows = list.slice(0, 12).map(function (p, i) {
            var c = isObj(p) ? p : {};
            var id = str(c.id || c.variant_id || c.variantId || (i + 1));
            var name = clip(str(c.name || c.variant_name || c.variantName || ''), 200);
            var kind = clip(str(c.kind || ''), 40);
            var note = clip(str(c.design_note || c.designNote || c.summary || ''), 600);
            return '- id ' + id + ' | ' + name + ' | (' + kind + ') | packaging: ' + note;
        }).join('\n') || '- (no candidates supplied)';
        return [
            'Rank these thumbnail designs for ONE video by predicted click-through rate. Judge like a packaging strategist: mobile readability, curiosity created vs the title, emotion strength, feed contrast, niche fit. Never rank blindly — every rank needs a tactical reason.',
            '',
            'VIDEO TITLE: ' + clip(str(title), 300),
            'VIDEO SUMMARY: ' + clip(str(summary), 800),
            '',
            'DESIGNS:\n' + rows,
            '',
            NO_TIMESTAMP_RULE,
            'Answer with ONLY a JSON object:',
            '{"ranking":[{"id":"...","rank":1,"reason":"one tactical sentence"}]}'
        ].join('\n');
    }

    function parseRanking(raw, validIds) {
        if (raw === null || raw === undefined) return [];
        var data;
        if (typeof raw === 'string') data = parseJsonObject(raw);
        else if (Array.isArray(raw)) data = { ranking: raw };
        else if (isObj(raw)) data = raw;
        else return [];
        var list = Array.isArray(data.ranking) ? data.ranking : [];
        var pool = idIndex(validIds);
        var cap = Math.max(0, pool.length || list.length);
        var out = [];
        for (var i = 0; i < list.length && out.length < cap; i++) {
            var row = isObj(list[i]) ? list[i] : {};
            var id = matchId(row.id || row.name || row.variant_id || row.variant_name, pool);
            if (!id) continue;
            var rank = toInt(row.rank, out.length + 1);
            out.push({ id: id, rank: rank, reason: clip(str(row.reason || ''), 300) });
        }
        out.sort(function (a, b) { return a.rank - b.rank; });
        return out;
    }

    function approvalPrompt(variant, historyEntry, channelBrief) {
        var v = isObj(variant) ? variant : {};
        var e = isObj(historyEntry) ? historyEntry : {};
        return [
            'A thumbnail created from an INVENTED packaging style performed well. Convert it into a reusable thumbnail template that reproduces THIS proven design as a packaging system for future videos of the same niche.',
            '',
            'STYLE: ' + clip(str(v.name || ''), 200) + ' — ' + clip(str(v.summary || ''), 600),
            'STYLE METHOD:\n' + clip(str(v.method || ''), 4000),
            '',
            'WINNING VIDEO TITLE: ' + clip(str(e.video_title || ''), 300),
            'WINNING VIDEO SUMMARY: ' + clip(str(e.video_summary || ''), 800),
            'CREATED DESIGN NOTE: ' + clip(str(e.design_note || ''), 1200),
            'WINNING THUMBNAIL PROMPT: ' + clip(str(e.prompt || ''), 3000),
            'Channel brief: ' + clip(str(channelBrief), 800),
            '',
            'Write the template exactly in the competitor-analysis template format (layout, text_style, palette, composition_rules, visual_motifs, emotional_signal, lighting, background, mobile_readability, avoid, max_words). Keep the winning design\'s packaging DNA; generalise away from this one video\'s topic so ANY future video idea of the channel can use it.',
            NO_TIMESTAMP_RULE,
            'Answer with ONLY a JSON object:',
            '{"name":"template name","summary":"one sentence","template":{...fields...}}'
        ].join('\n');
    }

    /* ------------------------------------------------------ rendered text */
    function renderedPrompt(tpl, a, b, c) {
        var template = isObj(tpl)
            ? str(tpl.prompt_template || tpl.promptTemplate || '')
            : str(tpl || '');
        var values = isObj(a) ? a : {
            VIDEO_TITLE: a, VIDEO_SUMMARY: b, SPECIFIC_QUOTATIONS: c
        };
        function pick(keys) {
            for (var i = 0; i < keys.length; i++) {
                var v = values[keys[i]];
                if (v !== undefined && v !== null) return str(v);
            }
            return '';
        }
        var title = pick(['VIDEO_TITLE', 'video_title', 'videoTitle', 'title']);
        var summary = pick(['VIDEO_SUMMARY', 'video_summary', 'videoSummary', 'summary']);
        var quotations = pick([
            'SPECIFIC_QUOTATIONS', 'specific_quotations', 'specificQuotations', 'quotations', 'quotes'
        ]);
        return template
            .split('{VIDEO_TITLE}').join(title)
            .split('{VIDEO_SUMMARY}').join(summary)
            .split('{SPECIFIC_QUOTATIONS}').join(quotations);
    }

    var QUALITY_TERMS = [
        '16:9', '1280x720', 'focal', 'subject', 'palette', 'typography',
        'safe zone', 'mobile', 'readability', 'composition', 'lighting',
        'background', 'contrast', 'avoid', 'time-stamp', 'thumbnail',
        'overlay', 'bold', 'placement'
    ];
    function scorePrompt(prompt, opts) {
        var p = str(prompt || '');
        var o = isObj(opts) ? opts : {};
        var s = p.trim() ? 8 : 0;
        s += Math.min(20, Math.floor(p.length / 25));
        var lower = p.toLowerCase();
        QUALITY_TERMS.forEach(function (term) {
            if (lower.indexOf(term) >= 0) s += 5;
        });
        TOKENS.forEach(function (t) { if (p.indexOf(t) >= 0) s += 3; });
        if (o.hasReference === true) s += 8;
        if (p.length > 400) s += 10;
        if (!isFinite(s)) return 0;
        return Math.max(0, Math.min(100, s));
    }

    function redact(text) {
        var s = str(text || '');
        s = s.replace(/\bBearer\s+[^\s,}"']+/gi, 'Bearer [REDACTED]');
        s = s.replace(/\b(api[_-]?key|authorization|token|secret)\b([\s"':=]+)[^\s,}"']+/gi,
            '$1$2[REDACTED]');
        s = s.replace(/\b(?:ntn|secret)_[A-Za-z0-9._-]{6,}/gi, '[REDACTED]');
        s = s.replace(/\b(?:sk|pk)-(?:live|test)-[A-Za-z0-9]{8,}/gi, '[REDACTED]');
        return s;
    }

    function csvCell(value) {
        var s = str(value === null || value === undefined ? '' : value);
        return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    }
    function reportCsv(headers, rows) {
        var hs, rs;
        if (Array.isArray(headers) && (arguments.length < 2 || !Array.isArray(rows))) {
            var list = headers;
            var keys = [];
            list.forEach(function (row) {
                if (isObj(row)) Object.keys(row).forEach(function (k) {
                    if (keys.indexOf(k) < 0) keys.push(k);
                });
            });
            hs = keys;
            rs = list.map(function (row) {
                if (isObj(row)) return hs.map(function (k) { return row[k]; });
                if (Array.isArray(row)) return row;
                return [row];
            });
        } else {
            hs = Array.isArray(headers) ? headers.map(function (h) { return str(h); }) : [];
            rs = Array.isArray(rows) ? rows : [];
        }
        var lines = [hs.map(csvCell).join(',')];
        rs.forEach(function (row) {
            var arr = Array.isArray(row) ? row : [];
            lines.push(hs.map(function (_, idx) { return csvCell(arr[idx]); }).join(','));
        });
        return lines.join('\n');
    }

    var API = {
        SECTIONS: SECTIONS,
        NO_TIMESTAMP_RULE: NO_TIMESTAMP_RULE,
        DEFAULT_INSTRUCTIONS: DEFAULT_INSTRUCTIONS,
        analysisPrompt: analysisPrompt,
        parseTemplate: parseTemplate,
        parseLabelledTemplate: parseLabelledTemplate,
        templateText: templateText,
        validateTemplate: validateTemplate,
        statusOf: statusOf,
        parseJsonObject: parseJsonObject,
        normalizeTemplateFields: normalizeTemplateFields,
        packagingAnalysisPrompt: packagingAnalysisPrompt,
        parsePackagingAnalysis: parsePackagingAnalysis,
        clusterPrompt: clusterPrompt,
        parsePackagingStyles: parsePackagingStyles,
        inventPrompt: inventPrompt,
        parseInvented: parseInvented,
        cleanShelf: cleanShelf,
        makeProvenVariant: makeProvenVariant,
        makeInventedVariant: makeInventedVariant,
        addHistory: addHistory,
        deriveShelf: deriveShelf,
        pickPrompt: pickPrompt,
        parsePick: parsePick,
        writtenPromptPrompt: writtenPromptPrompt,
        parseWritten: parseWritten,
        rankPrompt: rankPrompt,
        parseRanking: parseRanking,
        approvalPrompt: approvalPrompt,
        renderedPrompt: renderedPrompt,
        scorePrompt: scorePrompt,
        redact: redact,
        reportCsv: reportCsv
    };

    if (root) root.ThumbnailTemplateIntelligence = API;
    if (typeof module !== 'undefined' && module.exports) module.exports = API;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
