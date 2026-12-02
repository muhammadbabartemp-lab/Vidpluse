'use strict';
/* Node contract harness for the browser-side Thumbnail Template Intelligence
 * port (window.ThumbnailTemplateIntelligence).
 *
 * Mirrors the Flask-free convention of scripts/test-transcript-intelligence.js:
 * plain Node + vm fake-window, no Electron, no network, no engine requires.
 *
 *   node scripts/test-thumbnail-template.js
 *
 * Semantics under test come from the reference:
 *   Brain/Autopilot/thumbnail_intelligence.py  (redact, analysis_prompt,
 *       template_text, parse_labelled_template, parse_template)
 *   Brain/Autopilot/thumbnail_packaging.py     (clean_shelf, variants,
 *       add_history, pick_prompt, caps of 6 / 40 / 60)
 * The test asserts the CONTRACT, not whatever happens to be on disk, so before
 * the module lands FAIL lines are expected. Research files are not exercised;
 * a hash/diff guard only proves they were not touched by the port.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const cp = require('child_process');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..');
const MODULE = path.join(ROOT, 'src', 'app', 'assets', 'js', 'thumbnail-template-intelligence.js');

let pass = 0, fail = 0;
function check(name, ok, detail) {
    if (ok) { pass++; console.log('PASS ' + name + (detail ? ' (' + detail + ')' : '')); }
    else { fail++; console.log('FAIL ' + name + (detail ? ': ' + detail : ': condition not met')); }
}
function threw(fn) { try { fn(); return false; } catch (e) { return true; } }
function safe(fn) { try { return fn(); } catch (e) { return undefined; } }
function str(v) { return v === null || v === undefined ? '' : String(v); }
function stringify(v) { try { return JSON.stringify(v); } catch (e) { return str(v); } }
function numOf(v) {
    if (typeof v === 'number' && isFinite(v)) return v;
    if (v && typeof v === 'object') {
        for (const k of ['total', 'score', 'value']) {
            if (typeof v[k] === 'number' && isFinite(v[k])) return v[k];
        }
    }
    const m = /(\d+(?:\.\d+)?)/.exec(str(v));
    return m ? Number(m[1]) : NaN;
}
/* validateTemplate may return boolean, {ok}, {valid}, {errors:[]} or [] —
 * all are legitimate contract shapes; normalise to a single verdict. */
function verdict(r) {
    if (typeof r === 'boolean') return r;
    if (Array.isArray(r)) return r.length === 0;
    if (r && typeof r === 'object') {
        if ('ok' in r) return !!r.ok;
        if ('valid' in r) return !!r.valid;
        if (Array.isArray(r.errors)) return r.errors.length === 0;
        if (Array.isArray(r.issues)) return r.issues.length === 0;
    }
    return !!r;
}
function sha256(file) {
    try { return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'); }
    catch (e) { return ''; }
}

/* ------------------------------------------------------------------- load */
check('module-exists', fs.existsSync(MODULE), 'src/app/assets/js/thumbnail-template-intelligence.js');
if (!fs.existsSync(MODULE)) {
    console.log('---\nPASS 0 / FAIL 1');
    process.exit(1);
}
const sandbox = { window: {}, console: console };
vm.runInNewContext(fs.readFileSync(MODULE, 'utf8'), sandbox, { filename: MODULE });
const TTI = sandbox.window.ThumbnailTemplateIntelligence;
check('global-ThumbnailTemplateIntelligence', !!TTI);
if (!TTI) { console.log('---\nPASS 0 / FAIL 1'); process.exit(1); }

/* -------------------------------------------------------- contract surface */
const API = ['SECTIONS', 'NO_TIMESTAMP_RULE', 'DEFAULT_INSTRUCTIONS', 'analysisPrompt', 'parseTemplate',
    'parseLabelledTemplate', 'templateText', 'validateTemplate', 'statusOf',
    'parseJsonObject', 'normalizeTemplateFields', 'packagingAnalysisPrompt', 'parsePackagingAnalysis',
    'clusterPrompt', 'parsePackagingStyles', 'inventPrompt', 'parseInvented',
    'cleanShelf', 'makeProvenVariant', 'makeInventedVariant', 'addHistory',
    'deriveShelf', 'pickPrompt', 'parsePick', 'writtenPromptPrompt', 'parseWritten',
    'rankPrompt', 'parseRanking', 'approvalPrompt', 'renderedPrompt', 'scorePrompt', 'redact', 'reportCsv'];
API.forEach(function (k) {
    check('exports-' + k, TTI[k] !== undefined && TTI[k] !== null,
        TTI[k] === undefined ? 'missing' : typeof TTI[k]);
});

/* SECTIONS: all 20 labelled fields from the reference editable template. */
const LABELS = ['NAME', 'DESCRIPTION', 'LAYOUT', 'MAX WORDS', 'SUBJECT COUNT',
    'FOCAL HIERARCHY', 'SAFE ZONE', 'TEXT STYLE', 'EMOTIONAL SIGNAL', 'LIGHTING',
    'BACKGROUND', 'OBSERVED THUMBNAILS', 'TEXT EXAMPLES', 'PALETTE',
    'COMPOSITION RULES', 'VISUAL MOTIFS', 'MOBILE READABILITY', 'AVOID',
    'STYLE PROMPT', 'PROMPT TEMPLATE'];
const sectionsText = stringify(TTI.SECTIONS);
LABELS.forEach(function (label) {
    check('SECTIONS-has-' + label.replace(/ /g, '-'), sectionsText.indexOf(label) >= 0);
});
const instructions = str(TTI.DEFAULT_INSTRUCTIONS);
check('DEFAULT_INSTRUCTIONS-nonempty', instructions.length > 40, instructions.length + ' chars');
check('DEFAULT_INSTRUCTIONS-placeholders',
    /\{VIDEO_TITLE\}/.test(instructions) && /\{VIDEO_SUMMARY\}/.test(instructions) &&
    /\{SPECIFIC_QUOTATIONS\}/.test(instructions));

/* ------------------------------------------------------------ parseTemplate */
const PROMPT = '16:9 thumbnail for {VIDEO_TITLE}; show {VIDEO_SUMMARY}; ' +
    'optional source words {SPECIFIC_QUOTATIONS}; bold condensed text, red halo.';
const good = {
    name: 'Red halo archive', description: 'A reusable packaging style',
    prompt_template: PROMPT, style_prompt: 'Archival collage, one red halo portrait',
    max_words: 4, subject_count: 1, focal_hierarchy: 'portrait then text',
    safe_zone: 'center 80%', palette: ['#B3131B', '#0B0C0E'],
    text_style: 'tall condensed bold uppercase white',
    composition_rules: ['left collage', 'right portrait'], visual_motifs: ['red halo'],
    emotional_signal: 'mystery', lighting: 'hard left key', background: 'archive paper',
    mobile_readability: ['4 words max'], avoid: ['never draw a time-stamp'],
    layout: 'left collage, right portrait', text_examples: ['EXCLUSIVE'],
    observed_thumbnails: ['1: portrait right, red halo, EXCLUSIVE lower left']
};
const goodJson = JSON.stringify(good);
const parsed = safe(function () { return TTI.parseTemplate(goodJson); });
check('parseTemplate-json', !!parsed && str(parsed.name) === good.name &&
    Array.isArray(parsed.palette) && parsed.palette.length === 2,
    parsed ? 'name=' + str(parsed.name) : 'threw');
if (parsed) {
    check('parseTemplate-required-fields',
        str(parsed.prompt_template).indexOf('{VIDEO_TITLE}') >= 0 &&
        str(parsed.style_prompt).length > 0 && Array.isArray(parsed.composition_rules));
}
/* Fenced and prose-wrapped JSON are valid Gemini replies. */
check('parseTemplate-fenced-json',
    str(safe(function () { return TTI.parseTemplate('Here you go:\n```json\n' + goodJson + '\n```'); }).name) === good.name);
check('parseTemplate-prose-wrapped-json',
    str(safe(function () { return TTI.parseTemplate('Sure! ' + goodJson + ' Hope this helps.'); }).name) === good.name);
/* Required placeholders and style_prompt are hard failures. */
const withoutToken = JSON.stringify(Object.assign({}, good,
    { prompt_template: PROMPT.replace('{VIDEO_SUMMARY}', 'the summary') }));
check('parseTemplate-rejects-missing-placeholder', threw(function () { TTI.parseTemplate(withoutToken); }));
check('parseTemplate-rejects-missing-stylePrompt', threw(function () {
    TTI.parseTemplate(JSON.stringify(Object.assign({}, good, { style_prompt: '' })));
}));
check('parseTemplate-rejects-garbage', threw(function () { TTI.parseTemplate('not JSON at all'); }));
check('parseTemplate-rejects-array', threw(function () { TTI.parseTemplate('[1,2,3]'); }));
/* Bounded numeric limits: max_words 0..20, subject_count 1..10. */
function parsedNum(key, value) {
    const row = Object.assign({}, good); row[key] = value;
    const p = safe(function () { return TTI.parseTemplate(JSON.stringify(row)); });
    return p ? numOf(p[key]) : NaN;
}
check('parseTemplate-maxWords-capped-20', parsedNum('max_words', 999) === 20,
    'got ' + parsedNum('max_words', 999));
check('parseTemplate-maxWords-zero-allowed', parsedNum('max_words', 0) === 0,
    'got ' + parsedNum('max_words', 0));
check('parseTemplate-subjectCount-capped-10', parsedNum('subject_count', 99) === 10,
    'got ' + parsedNum('subject_count', 99));
check('parseTemplate-subjectCount-min-1', parsedNum('subject_count', 0) === 1,
    'got ' + parsedNum('subject_count', 0));
check('parseTemplate-nonNumeric-limits-safe', (function () {
    const v = safe(function () { return TTI.parseTemplate(JSON.stringify(Object.assign({}, good, { max_words: 'four' }))); });
    // Either the port throws (intelligence.py semantics) or it clamps to a
    // safe bounded number (packaging.py semantics); never leak the raw string.
    return !v || (typeof v.max_words === 'number' && v.max_words >= 0 && v.max_words <= 20);
})());
/* List fields are bounded and scalar-only. */
const longList = JSON.stringify(Object.assign({}, good, {
    palette: Array(100).fill('#fff'), avoid: ['ok', 42, null, '  ', 'x'.repeat(900)]
}));
const listParsed = safe(function () { return TTI.parseTemplate(longList); });
check('parseTemplate-list-caps', !!listParsed && listParsed.palette.length <= 12 &&
    listParsed.avoid.length <= 20 && listParsed.avoid.every(function (x) {
        return typeof x === 'string' && x.length <= 500 && x.trim().length > 0;
    }), listParsed ? 'palette=' + listParsed.palette.length + ' avoid=' + listParsed.avoid.length : 'threw');

/* ------------------------------------------------ labelled text round-trip */
const labelled = str(TTI.templateText ? TTI.templateText(good) : '');
check('templateText-has-sections', /NAME:\s*Red halo archive/.test(labelled) &&
    /PALETTE:/.test(labelled) && /PROMPT TEMPLATE:/.test(labelled) &&
    /OBSERVED THUMBNAILS:/.test(labelled), labelled.length + ' chars');
const back = safe(function () { return TTI.parseLabelledTemplate(labelled); });
check('parseLabelledTemplate-name', !!back && str(back.name) === good.name);
check('parseLabelledTemplate-list', !!back && Array.isArray(back.avoid) &&
    back.avoid.indexOf('never draw a time-stamp') >= 0);
check('parseLabelledTemplate-block', !!back &&
    str(back.prompt_template).indexOf('{VIDEO_TITLE}') >= 0 &&
    str(back.style_prompt).indexOf('Archival') >= 0);
check('parseTemplate-accepts-labelled-text',
    str(safe(function () { return TTI.parseTemplate(labelled); }).name) === good.name);
check('parseLabelledTemplate-rejects-unlabelled', threw(function () {
    TTI.parseLabelledTemplate('just a plain paragraph with no headings');
}));
/* Empty lists render one "- " placeholder; re-parsing must not keep '' items. */
const emptyListRow = Object.assign({}, good, { visual_motifs: [], text_examples: [] });
const emptyBack = safe(function () { return TTI.parseLabelledTemplate(str(TTI.templateText(emptyListRow))); });
check('parseLabelledTemplate-drops-empty-bullets', !!emptyBack &&
    Array.isArray(emptyBack.visual_motifs) && emptyBack.visual_motifs.length === 0 &&
    Array.isArray(emptyBack.text_examples) && emptyBack.text_examples.length === 0);

/* ----------------------------------------------------------- analysisPrompt */
const competitors = Array.from({ length: 35 }, function (_, i) {
    return { title: 'Competitor ' + i, view_count: 1000 + i };
});
const channel = {
    name: 'QA Channel',
    research: {
        channel: { title: 'QA Channel', description: 'A channel' },
        transcripts: [
            { status: 'ready', title: 'Ready one', text: 'word '.repeat(2000) },
            { status: 'rate-limited', title: 'Limited', text: '' }
        ]
    }
};
const ap = str(TTI.analysisPrompt(channel, competitors, 'MY EXTRA INSTRUCTION',
    [{ path: '/img/a.jpg', mime: 'image/jpeg' }]));
check('analysisPrompt-placeholders', /\{VIDEO_TITLE\}/.test(ap) &&
    /\{VIDEO_SUMMARY\}/.test(ap) && /\{SPECIFIC_QUOTATIONS\}/.test(ap));
check('analysisPrompt-schema', /observed_thumbnails/.test(ap) &&
    /text_examples/.test(ap) && /prompt_template/.test(ap) && /palette/.test(ap));
check('analysisPrompt-guidance', /MY EXTRA INSTRUCTION/.test(ap));
check('analysisPrompt-channel-evidence', /QA Channel/.test(ap));
check('analysisPrompt-competitor-cap-30', /Competitor 29/.test(ap) && !/Competitor 30/.test(ap));
check('analysisPrompt-transcript-cap-5', /Ready one/.test(ap) && !/Limited/.test(ap));
check('analysisPrompt-instruction-cap', !/X{13000}/.test(str(TTI.analysisPrompt(channel, competitors, 'X'.repeat(20000)))));
check('analysisPrompt-evidence-cap', str(TTI.analysisPrompt(
    { name: 'C', research: { channel: { description: 'Y'.repeat(100000) } } }, [], '')).length < 40000);
check('analysisPrompt-handles-null', typeof TTI.analysisPrompt(null, null, '') === 'string');

/* --------------------------------------------------------- validateTemplate */
check('validateTemplate-accepts-good', verdict(TTI.validateTemplate(good)),
    stringify(TTI.validateTemplate(good)).slice(0, 120));
check('validateTemplate-rejects-missing-placeholder',
    !verdict(TTI.validateTemplate(Object.assign({}, good, { prompt_template: 'no tokens here' }))));
check('validateTemplate-rejects-empty', !verdict(TTI.validateTemplate(null)));
check('validateTemplate-rejects-bad-limits', !verdict(TTI.validateTemplate(
    Object.assign({}, good, { max_words: -50, subject_count: 999 }))));

/* ---------------------------------------------------------------- statusOf */
function statusText(channelValue, tasks) {
    const r = TTI.statusOf(channelValue, tasks || []);
    if (r && typeof r === 'object') return str(r.label || r.status || r.text || stringify(r));
    return str(r);
}
check('statusOf-none', /not generated|missing|none/i.test(statusText({})) ||
    statusText({}).indexOf('Not generated') >= 0, statusText({}));
check('statusOf-draft', /draft/i.test(statusText({ thumbnail_template_draft: { id: 'd1' } })),
    statusText({ thumbnail_template_draft: { id: 'd1' } }));
check('statusOf-approved', /approved|ready/i.test(statusText({ thumbnail_template_id: 't1' })),
    statusText({ thumbnail_template_id: 't1' }));
check('statusOf-analyzing', /analyz|generat|running|queued/i.test(statusText({}, [
    { template_only: true, status: 'running' }
])), statusText({}, [{ template_only: true, status: 'running' }]));
check('statusOf-needs-attention', /attention|failed/i.test(statusText({}, [
    { template_only: true, status: 'done' }
])), statusText({}, [{ template_only: true, status: 'done' }]));

/* ------------------------------------------------------- shelf + variants */
const messy = {
    derived_at: '2026-01-01',
    variants: [
        { id: 'v1', kind: 'proven', name: 'Proven one', enabled: true, removed: false, created_at: '2026-01-01' },
        { id: 'v2', kind: 'invented', name: 'Invented one', enabled: false, removed: false, created_at: '2026-01-01',
            history: Array.from({ length: 60 }, function (_, i) { return { video_title: 'H' + i }; }) },
        { id: 'bad', kind: 'unknown', name: 'Drop me' },
        'not an object'
    ],
    samples: {
        title: 'Sample', task_id: 'task-1',
        items: [
            { variant_id: 'v1', variant_name: 'Proven one', kind: 'proven', thumb_path: '' },
            { variant_id: 'v2', variant_name: 'Invented one', kind: 'invented', thumb_path: '/thumbs/v2.jpg' }
        ]
    }
};
const shelf = safe(function () { return TTI.cleanShelf(messy); });
check('cleanShelf-shape', !!shelf && Array.isArray(shelf.variants) &&
    shelf.variants.length === 2 && !!shelf.samples && Array.isArray(shelf.samples.items));
if (shelf) {
    check('cleanShelf-kind-filter', shelf.variants.every(function (v) {
        return v.kind === 'proven' || v.kind === 'invented';
    }));
    check('cleanShelf-defaults', shelf.variants.every(function (v) {
        return typeof v.enabled === 'boolean' && typeof v.removed === 'boolean' &&
            Array.isArray(v.history) && typeof v.id === 'string' && typeof v.name === 'string';
    }));
    check('cleanShelf-history-cap-40', shelf.variants[1].history.length === 40,
        'len=' + shelf.variants[1].history.length);
    check('cleanShelf-sample-path-filter', shelf.samples.items.length === 1 &&
        shelf.samples.items[0].variant_id === 'v2');
    /* Shelf determinism: cleaning an already-clean shelf changes nothing. */
    const again = safe(function () { return TTI.cleanShelf(shelf); });
    check('cleanShelf-idempotent-deterministic', !!again &&
        stringify(again) === stringify(shelf));
}
check('cleanShelf-never-throws', [null, undefined, 'text', 42, { variants: 'nope' }].every(function (v) {
    const r = safe(function () { return TTI.cleanShelf(v); });
    return !!r && Array.isArray(r.variants);
}));

/* ROUND 63: an approved design keeps its own prompt and its template link. */
const approvedShelf = TTI.cleanShelf({ variants: [
    { id: 'a1', kind: 'proven', name: 'Approved', template_id: 'tpl-keep',
      template_prompt: 'APPROVED {VIDEO_TITLE}',
      template: { layout: 'L', text_style: 'T', max_words: 3 } },
] });
check('cleanShelf-keeps-approved-template-prompt',
    approvedShelf.variants[0].template_prompt === 'APPROVED {VIDEO_TITLE}' &&
    approvedShelf.variants[0].template_id === 'tpl-keep',
    JSON.stringify([approvedShelf.variants[0].template_prompt, approvedShelf.variants[0].template_id]));
check('cleanShelf-clips-template-prompt', (function () {
    const long = TTI.cleanShelf({ variants: [
        { id: 'a2', kind: 'proven', name: 'X', template_prompt: 'y'.repeat(9000) },
    ] });
    return long.variants[0].template_prompt.length === 8000;
})());
const rederived = safe(function () {
    return TTI.deriveShelf({
        styles: [{ name: 'Approved', summary: 'S', template: { layout: 'L' } }],
        invented: [],
        existing: approvedShelf,
        createdAt: '2026-01-01T00:00:00+00:00',
    });
});
check('deriveShelf-keeps-approved-template-id', !!rederived &&
    rederived.variants.some(function (v) { return v.name === 'Approved' && v.template_id === 'tpl-keep'; }),
    JSON.stringify((rederived && rederived.variants || []).map(function (v) { return v.template_id; })));

const pv = safe(function () { return TTI.makeProvenVariant('P', 'S', 'tpl-1', { video_title: 'V' }, '2026-01-02'); });
check('makeProvenVariant-shape', !!pv && pv.kind === 'proven' &&
    str(pv.template_id) === 'tpl-1' && pv.enabled === true && pv.removed === false &&
    Array.isArray(pv.history) && pv.history.length === 0 && !!pv.id &&
    str(pv.created_at) === '2026-01-02' && typeof pv.method === 'string');
check('makeProvenVariant-name-cap',
    str(safe(function () { return TTI.makeProvenVariant('P'.repeat(500)); }).name).length <= 120);
const iv = safe(function () { return TTI.makeInventedVariant('I', 'S', 'M'.repeat(9000), '2026-01-03'); });
check('makeInventedVariant-shape', !!iv && iv.kind === 'invented' &&
    str(iv.template_id) === '' && iv.enabled === true && iv.removed === false &&
    Array.isArray(iv.history) && iv.history.length === 0 && !!iv.id &&
    str(iv.created_at) === '2026-01-03' && str(iv.method).length <= 4000);
check('addHistory-prepends', (function () {
    const v = safe(function () { return TTI.makeInventedVariant('I', 'S', 'M'); });
    TTI.addHistory(v, 'First', 'Sum', 'Note', 'Prompt', '/a.jpg');
    TTI.addHistory(v, 'Second', 'Sum2', 'Note2', 'Prompt2', '/b.jpg');
    return !!v && v.history.length === 2 && str(v.history[0].video_title) === 'Second' &&
        str(v.history[1].video_title) === 'First' && str(v.history[0].prompt) === 'Prompt2';
})());
check('addHistory-cap-40', (function () {
    const v = safe(function () { return TTI.makeInventedVariant('I', 'S', 'M'); });
    for (let i = 0; i < 45; i++) TTI.addHistory(v, 'H' + i, '', '', 'P' + i);
    return !!v && v.history.length === 40;
})());
check('addHistory-ignores-proven', (function () {
    const v = safe(function () { return TTI.makeProvenVariant('P', 'S', 't', {}, 'now'); });
    TTI.addHistory(v, 'T', '', '', 'P');
    return !!v && v.history.length === 0;
})());
check('addHistory-bounds-fields', (function () {
    const v = safe(function () { return TTI.makeInventedVariant('I', 'S', 'M'); });
    TTI.addHistory(v, 'T'.repeat(1000), 'S'.repeat(2000), 'N'.repeat(3000), 'P'.repeat(9000), '/x');
    return !!v && str(v.history[0].video_title).length <= 300 &&
        str(v.history[0].video_summary).length <= 800 &&
        str(v.history[0].design_note).length <= 1200 &&
        str(v.history[0].prompt).length <= 4000;
})());

/* deriveShelf signature is the one ambiguous part of the contract: accept the
 * natural "input object" form, then assert the same shelf invariants. */
const derived = safe(function () {
    return TTI.deriveShelf({
        competitors: [{ title: 'C1', views: 100 }, { title: 'C2', views: 90 }],
        styles: [{ name: 'Proven', summary: 'A proven style', template: good }],
        invented: [{ name: 'Fresh', summary: 'A fresh style', method: 'Do this' }],
        channelName: 'QA Channel', channelBrief: 'A brief',
        existing: { variants: [], samples: { items: [] } },
        createdAt: '2026-01-04'
    });
});
if (derived && Array.isArray(derived.variants)) {
    check('deriveShelf-variant-kinds', derived.variants.every(function (v) {
        return v.kind === 'proven' || v.kind === 'invented';
    }));
    check('deriveShelf-bounded-count', derived.variants.length <= 60,
        'count=' + derived.variants.length);
} else {
    console.log('INFO deriveShelf signature differs from the input-object form; shape assertions skipped');
}

/* --------------------------------------------------------------- pickPrompt */
const pv2 = safe(function () { return TTI.makeProvenVariant('P', 'S', 'tpl-1', {}); });
const iv2 = safe(function () { return TTI.makeInventedVariant('I', 'S', 'M'); });
const pp = str(TTI.pickPrompt('My Title', 'My Summary', 'My About', [pv2], [iv2], 'A brief'));
check('pickPrompt-returns-string', pp.length > 100, pp.length + ' chars');
check('pickPrompt-video-context', /My Title/.test(pp) && /My Summary/.test(pp));
check('pickPrompt-variant-ids', pp.indexOf(str(pv2.id)) >= 0 && pp.indexOf(str(iv2.id)) >= 0);
check('pickPrompt-json-contract', /JSON/i.test(pp) && /proven/.test(pp) && /invented/.test(pp));
check('pickPrompt-title-bounded', !/T{400}/.test(str(TTI.pickPrompt('T'.repeat(1000), '', '', [], [], ''))));

/* ------------------------------------------------------------ renderedPrompt */
function render(tpl, a, b, c) {
    return safe(function () {
        if (a && typeof a === 'object') return TTI.renderedPrompt(tpl, a);
        return TTI.renderedPrompt(tpl, a, b, c);
    });
}
let rp = render(good, 'A & B <script>', 'Summary, "quoted"', '"a quotation"');
if (typeof rp !== 'string' || /\{VIDEO_TITLE\}/.test(rp)) {
    rp = render(PROMPT, 'A & B <script>', 'Summary, "quoted"', '"a quotation"');
}
check('renderedPrompt-substitutes-all', typeof rp === 'string' &&
    !/\{VIDEO_TITLE\}|\{VIDEO_SUMMARY\}|\{SPECIFIC_QUOTATIONS\}/.test(rp), str(rp).slice(0, 100));
check('renderedPrompt-keeps-values', /A & B/.test(str(rp)) && /Summary/.test(str(rp)));
check('renderedPrompt-missing-values-safe', typeof render(good, '', '', '') === 'string');

/* ---------------------------------------------------------------- scorePrompt */
function scoreOf(prompt, opts) { return numOf(safe(function () { return TTI.scorePrompt(prompt, opts); })); }
const weakScore = scoreOf('a thumbnail', { hasReference: false });
const strongScore = scoreOf(PROMPT + ' 16:9 1280x720 focal subject palette typography safe zones mobile readability',
    { hasReference: true });
check('scorePrompt-returns-number', isFinite(weakScore) && isFinite(strongScore),
    'weak=' + weakScore + ' strong=' + strongScore);
check('scorePrompt-bounded-0-100', weakScore >= 0 && weakScore <= 100 && strongScore >= 0 && strongScore <= 100);
check('scorePrompt-quality-ranks', strongScore > weakScore, weakScore + ' -> ' + strongScore);

/* -------------------------------------------------------------------- redact */
check('redact-api-key', !/sk-live-SECRET123/.test(str(TTI.redact('api_key: sk-live-SECRET123'))),
    str(TTI.redact('api_key: sk-live-SECRET123')));
check('redact-bearer', !/Bearer abc123/.test(str(TTI.redact('Authorization: Bearer abc123'))));
check('redact-token', !/tok_abcdef123/.test(str(TTI.redact('token=tok_abcdef123'))));
check('redact-secret-prefix', !/secret_abcdef123/.test(str(TTI.redact('key was secret_abcdef123'))));
check('redact-preserves-text', /hello world/.test(str(TTI.redact('hello world'))));
check('redact-handles-null', typeof TTI.redact(null) === 'string');

/* ------------------------------------------------------------------ reportCsv */
const rows = [{ name: 'A, B', note: 'He said "hi"', multiline: 'line1\nline2' }];
function csvOf(r) { return Array.isArray(r) ? r.join('\n') : str(r); }
let csv = csvOf(safe(function () { return TTI.reportCsv(rows); }));
if (!/"A, B"/.test(csv)) {
    csv = csvOf(safe(function () {
        return TTI.reportCsv(['name', 'note', 'multiline'],
            rows.map(function (r) { return [r.name, r.note, r.multiline]; }));
    }));
}
check('reportCsv-returns-string', csv.length > 10, csv.length + ' chars');
check('reportCsv-quotes-comma', /"A, B"/.test(csv));
check('reportCsv-doubles-quotes', /"He said ""hi"""/.test(csv));
check('reportCsv-keeps-multiline-in-quotes', /line1\nline2/.test(csv));
check('reportCsv-has-header', /name/.test(csv) && /note/.test(csv));

/* ------------------------------------------- packaging variants (pure layer) */
const RULE = str(TTI.NO_TIMESTAMP_RULE);
check('NO_TIMESTAMP_RULE-nonempty', RULE.length > 100 && /time-stamp/i.test(RULE), RULE.length + ' chars');

/* parseJsonObject: first fenced/bare object or a plain Error. */
check('parseJsonObject-bare', (function () {
    const d = safe(function () { return TTI.parseJsonObject('{"a":1,"b":[2]}'); });
    return !!d && d.a === 1 && Array.isArray(d.b);
})());
check('parseJsonObject-fenced', (function () {
    const d = safe(function () { return TTI.parseJsonObject('Here:\n```json\n{"ok":true}\n```'); });
    return !!d && d.ok === true;
})());
check('parseJsonObject-prose-wrapped', (function () {
    const d = safe(function () { return TTI.parseJsonObject('Sure! {"ok":1} thanks.'); });
    return !!d && d.ok === 1;
})());
check('parseJsonObject-rejects-invalid', ['', 'no json here', '[1,2,3]', '{bad json}']
    .every(function (t) { return threw(function () { TTI.parseJsonObject(t); }); }));
check('parseJsonObject-rejects-null', threw(function () { TTI.parseJsonObject(null); }));

/* normalizeTemplateFields: reference shape, forced rule, caps and clamps. */
const TEMPLATE_FIELDS = ['layout', 'text_style', 'palette', 'composition_rules', 'visual_motifs',
    'emotional_signal', 'lighting', 'background', 'mobile_readability', 'avoid', 'max_words'];
const nf = safe(function () { return TTI.normalizeTemplateFields({
    layout: 'L', text_style: 'T', palette: ['#fff'], composition_rules: ['c1'],
    visual_motifs: ['m1'], emotional_signal: 'E', lighting: 'Li', background: 'B',
    mobile_readability: ['mr'], avoid: Array(30).fill('x'.repeat(600)), max_words: 'four'
}); });
check('normalizeTemplateFields-shape', !!nf && TEMPLATE_FIELDS.every(function (k) {
    return Object.prototype.hasOwnProperty.call(nf, k);
}), nf ? stringify(nf).slice(0, 140) : 'threw');
check('normalizeTemplateFields-forces-rule-once', !!nf &&
    nf.avoid.filter(function (x) { return x === RULE; }).length === 1 &&
    nf.avoid[nf.avoid.length - 1] === RULE);
check('normalizeTemplateFields-avoid-cap-20', !!nf && nf.avoid.length === 20,
    nf ? 'avoid=' + nf.avoid.length : 'threw');
check('normalizeTemplateFields-maxWords-string-four', !!nf && nf.max_words === 4,
    nf ? 'max_words=' + stringify(nf.max_words) : 'threw');
check('normalizeTemplateFields-maxWords-clamped', (function () {
    const hi = safe(function () { return TTI.normalizeTemplateFields({ max_words: 999 }); });
    const lo = safe(function () { return TTI.normalizeTemplateFields({ max_words: -7 }); });
    const zero = safe(function () { return TTI.normalizeTemplateFields({ max_words: 0 }); });
    const numStr = safe(function () { return TTI.normalizeTemplateFields({ max_words: '12' }); });
    return !!hi && hi.max_words === 20 && !!lo && lo.max_words === 0 &&
        !!zero && zero.max_words === 0 && !!numStr && numStr.max_words === 12;
})());
check('normalizeTemplateFields-idempotent', (function () {
    const a = safe(function () { return TTI.normalizeTemplateFields(nf); });
    const b = safe(function () { return TTI.normalizeTemplateFields(a); });
    return !!a && !!b && stringify(a) === stringify(nf) && stringify(b) === stringify(a);
})());
check('normalizeTemplateFields-handles-null', (function () {
    const v = safe(function () { return TTI.normalizeTemplateFields(null); });
    return !!v && v.avoid.length === 1 && v.avoid[0] === RULE && v.max_words === 4;
})());
check('normalizeTemplateFields-dedupes-ai-timestamp-rules', (function () {
    const v = safe(function () { return TTI.normalizeTemplateFields({
        avoid: ['never draw a YouTube time-stamp', 'keep text bold', 'no duration badge']
    }); });
    return !!v && v.avoid.filter(function (x) { return x === RULE; }).length === 1 &&
        v.avoid.indexOf('keep text bold') >= 0;
})());

/* Prompt builders. */
const pap = str(TTI.packagingAnalysisPrompt('A channel brief',
    { title: 'Comp', view_count: 1234, position: 1, total: 3 }, [{ path: '/img/a.jpg' }]));
check('packagingAnalysisPrompt-string', pap.length > 200, pap.length + ' chars');
check('packagingAnalysisPrompt-context', /A channel brief/.test(pap) && /Comp/.test(pap) &&
    /\/img\/a.jpg/.test(pap));
check('packagingAnalysisPrompt-labels', /SUBJECT:/.test(pap) && /TEXT:/.test(pap) &&
    /COLOURS:/.test(pap) && /COMPOSITION:/.test(pap) && /EMOTION:/.test(pap) && /EXTRAS:/.test(pap));
check('packagingAnalysisPrompt-handles-null',
    typeof TTI.packagingAnalysisPrompt(null, null, null) === 'string');

const clusterP = str(TTI.clusterPrompt('My Channel', 'A brief', [
    { no: 1, video_title: 'Video A', views: 1000, packaging: 'SUBJECT: big face right' },
    { no: 2, video_title: 'Video B', views: 2000, packaging: 'SUBJECT: small face left' }
], 4));
check('clusterPrompt-string', clusterP.length > 300, clusterP.length + ' chars');
check('clusterPrompt-context', /My Channel/.test(clusterP) && /A brief/.test(clusterP) &&
    /Video A/.test(clusterP) && /big face right/.test(clusterP));
check('clusterPrompt-count', /up to 4/.test(clusterP));
check('clusterPrompt-json-contract', /"styles"/.test(clusterP) &&
    /"template"/.test(clusterP) && /"avoid"/.test(clusterP));
check('clusterPrompt-handles-null', typeof TTI.clusterPrompt(null, null, null, null) === 'string');

const ip = str(TTI.inventPrompt(['Bold face', 'Split panel'], 'A brief', 3));
check('inventPrompt-string', ip.length > 200, ip.length + ' chars');
check('inventPrompt-context', /Bold face/.test(ip) && /Split panel/.test(ip) &&
    /A brief/.test(ip) && /invent 3/.test(ip));
check('inventPrompt-json-contract', /"invented"/.test(ip) && /"method"/.test(ip));
check('inventPrompt-handles-null', typeof TTI.inventPrompt(null, null, null) === 'string');

const wp = str(TTI.writtenPromptPrompt({ name: 'Fresh', summary: 'Bold', method: 'Steps' },
    'Title', 'Summary', 'Brief'));
check('writtenPromptPrompt-string', wp.length > 200, wp.length + ' chars');
check('writtenPromptPrompt-context', /Fresh/.test(wp) && /Steps/.test(wp) &&
    /Title/.test(wp) && /Summary/.test(wp) && /Brief/.test(wp));
check('writtenPromptPrompt-json-contract', /"design_note"/.test(wp) && /"prompt"/.test(wp));
check('writtenPromptPrompt-handles-null', typeof TTI.writtenPromptPrompt(null, null, null, null) === 'string');

const candidates = [
    { id: 'p1', variant_name: 'Proven one', kind: 'proven', design_note: 'Bold face' },
    { id: 'i1', variant_name: 'Fresh one', kind: 'invented', design_note: 'Split panel' }
];
const rk = str(TTI.rankPrompt({ video_title: 'My Title', video_summary: 'My Summary', candidates: candidates }));
check('rankPrompt-string', rk.length > 200, rk.length + ' chars');
check('rankPrompt-context', /My Title/.test(rk) && /My Summary/.test(rk) &&
    /Proven one/.test(rk) && /Bold face/.test(rk) && /Fresh one/.test(rk));
check('rankPrompt-json-contract', /"ranking"/.test(rk) && /"rank"/.test(rk) && /"reason"/.test(rk));
check('rankPrompt-array-form', (function () {
    const v = str(TTI.rankPrompt(candidates));
    return v.length > 200 && /p1/.test(v) && /i1/.test(v);
})());
check('rankPrompt-handles-null', typeof TTI.rankPrompt(null) === 'string');

const ap2 = str(TTI.approvalPrompt({ name: 'Fresh', summary: 'Bold', method: 'Steps' },
    { video_title: 'Winner', video_summary: 'W sum', design_note: 'Note', prompt: 'Winning prompt' }, 'Brief'));
check('approvalPrompt-string', ap2.length > 200, ap2.length + ' chars');
check('approvalPrompt-context', /Fresh/.test(ap2) && /Steps/.test(ap2) &&
    /Winner/.test(ap2) && /Winning prompt/.test(ap2) && /Brief/.test(ap2));
check('approvalPrompt-template-contract',
    /"template"/.test(ap2) && /max_words/.test(ap2) && /avoid/.test(ap2));
check('approvalPrompt-handles-null', typeof TTI.approvalPrompt(null, null, null) === 'string');

/* The rule must survive into every packaging prompt, not just analysis. */
const PROMPTS = {
    DEFAULT_INSTRUCTIONS: TTI.DEFAULT_INSTRUCTIONS,
    analysisPrompt: TTI.analysisPrompt({}, [], '', []),
    packagingAnalysisPrompt: pap, clusterPrompt: clusterP, inventPrompt: ip,
    pickPrompt: str(TTI.pickPrompt('T', 'S', 'A', [], [], '')),
    writtenPromptPrompt: wp, rankPrompt: rk, approvalPrompt: ap2
};
Object.keys(PROMPTS).forEach(function (k) {
    check('prompt-has-NO_TIMESTAMP_RULE-' + k, str(PROMPTS[k]).indexOf(RULE) >= 0);
});

/* Packaging parsers. */
const analysis = safe(function () { return TTI.parsePackagingAnalysis(
    'SUBJECT: portrait right, large\nTEXT: bold white upper left\nCOLOURS: red and black\n' +
    'COMPOSITION: split panel\nEMOTION: shock\nEXTRAS: arrows and circles'); });
check('parsePackagingAnalysis-labelled', !!analysis && /portrait right/.test(analysis.subject) &&
    /bold white/.test(analysis.text) && /red and black/.test(analysis.colours) &&
    /split panel/.test(analysis.composition) && /shock/.test(analysis.emotion) &&
    /arrows/.test(analysis.extras), analysis ? stringify(analysis).slice(0, 140) : 'threw');
check('parsePackagingAnalysis-json', (function () {
    const v = safe(function () { return TTI.parsePackagingAnalysis(
        '```json\n{"subject":"left face","emotion":"mystery"}\n```'); });
    return !!v && /left face/.test(v.subject) && /mystery/.test(v.emotion);
})());
check('parsePackagingAnalysis-handles-null', (function () {
    const v = safe(function () { return TTI.parsePackagingAnalysis(null); });
    return !!v && v.subject === '' && v.extras === '';
})());

const styleRows = [
    { name: 'Style A', summary: 'Bold face', source: 1,
      template: { layout: 'right face', avoid: ['no timestamp here'], max_words: 6 } },
    { name: 'Style B', summary: 'Split panel', source: 2, template: { layout: 'split' } }
];
const stylesObj = safe(function () { return TTI.parsePackagingStyles({ styles: styleRows }); });
check('parsePackagingStyles-object', !!stylesObj && stylesObj.length === 2 &&
    stylesObj[0].name === 'Style A' && stylesObj[0].source === 1 &&
    stylesObj[0].template.layout === 'right face' &&
    stylesObj[0].template.avoid.indexOf(RULE) >= 0 && stylesObj[0].template.max_words === 6,
    stylesObj ? stringify(stylesObj).slice(0, 160) : 'threw');
check('parsePackagingStyles-array', (function () {
    const v = safe(function () { return TTI.parsePackagingStyles(styleRows); });
    return !!v && v.length === 2 && v[1].name === 'Style B';
})());
check('parsePackagingStyles-json-string', (function () {
    const v = safe(function () { return TTI.parsePackagingStyles(
        '{"styles":[{"name":"From AI","template":{}}]}'); });
    return !!v && v.length === 1 && v[0].name === 'From AI' &&
        v[0].template.avoid.indexOf(RULE) >= 0;
})());
check('parsePackagingStyles-cap-6', (function () {
    const v = safe(function () { return TTI.parsePackagingStyles(
        Array.from({ length: 9 }, function (_, i) { return { name: 'S' + i }; })); });
    return !!v && v.length === 6;
})());
check('parsePackagingStyles-rejects-garbage', threw(function () { TTI.parsePackagingStyles('not json'); }));
check('parsePackagingStyles-handles-null', (function () {
    const v = safe(function () { return TTI.parsePackagingStyles(null); });
    return Array.isArray(v) && v.length === 0;
})());

const inventedRows = [{ name: 'Fresh A', summary: 'S1', method: 'M1' },
    { name: 'Fresh B', summary: 'S2', method: 'M2' }];
check('parseInvented-object', (function () {
    const v = safe(function () { return TTI.parseInvented({ invented: inventedRows }); });
    return !!v && v.length === 2 && v[0].name === 'Fresh A' && v[0].method === 'M1' &&
        Object.keys(v[0]).sort().join(',') === 'method,name,summary';
})());
check('parseInvented-array', (function () {
    const v = safe(function () { return TTI.parseInvented(inventedRows); });
    return !!v && v.length === 2;
})());
check('parseInvented-cap-6', (function () {
    const v = safe(function () { return TTI.parseInvented(
        Array.from({ length: 9 }, function (_, i) { return { name: 'I' + i }; })); });
    return !!v && v.length === 6;
})());
check('parseInvented-handles-null', (function () {
    const v = safe(function () { return TTI.parseInvented(null); });
    return Array.isArray(v) && v.length === 0;
})());

const pickJson = JSON.stringify({
    proven: [{ id: 'p1', reason: 'r1' }, { id: 'name-two', reason: 'r2' },
        { id: 'p2', reason: 'r3' }, { id: 'hacker', reason: 'r4' }],
    invented: { id: 'Fresh A', reason: 'r5' }
});
const pick = safe(function () { return TTI.parsePick(pickJson,
    [{ id: 'p1', name: 'One' }, { id: 'p2', name: 'name-two' }],
    [{ id: 'i1', name: 'Fresh A' }]); });
check('parsePick-caps-and-rejects-unknown', !!pick && pick.proven.length === 2 &&
    pick.proven[0].id === 'p1' && pick.proven[1].id === 'p2' && pick.invented.id === 'i1',
    pick ? stringify(pick) : 'threw');
check('parsePick-name-match', (function () {
    const v = safe(function () { return TTI.parsePick(
        { proven: [{ name: 'One', reason: 'n' }], invented: { name: 'Fresh A' } },
        [{ id: 'p1', name: 'One' }, { id: 'p2', name: 'name-two' }],
        [{ id: 'i1', name: 'Fresh A' }]); });
    return !!v && v.proven.length === 1 && v.proven[0].id === 'p1' && v.invented.id === 'i1';
})());
check('parsePick-handles-null', (function () {
    const v = safe(function () { return TTI.parsePick(null, ['p1'], ['i1']); });
    return !!v && Array.isArray(v.proven) && v.proven.length === 0 && v.invented.id === '';
})());
check('parsePick-rejects-garbage', threw(function () { TTI.parsePick('garbage', ['p1'], ['i1']); }));

const w = safe(function () { return TTI.parseWritten(
    JSON.stringify({ prompt: 'Draw a face', design_note: 'A bold face' })); });
check('parseWritten-fields-and-rule', !!w && /^Draw a face/.test(w.prompt) &&
    w.prompt.indexOf(RULE) >= 0 && w.design_note === 'A bold face' &&
    Object.keys(w).sort().join(',') === 'design_note,prompt',
    w ? stringify(w).slice(0, 140) : 'threw');
check('parseWritten-adds-rule', (function () {
    const v = safe(function () { return TTI.parseWritten({ prompt: 'Just a prompt' }); });
    return !!v && v.prompt.indexOf(RULE) >= 0 && v.prompt.indexOf('Just a prompt') === 0;
})());
check('parseWritten-bounded', (function () {
    const v = safe(function () { return TTI.parseWritten(
        { prompt: 'P'.repeat(20000), design_note: 'N'.repeat(5000) }); });
    return !!v && v.prompt.length <= 12000 && v.design_note.length <= 2000 &&
        v.prompt.indexOf(RULE) >= 0;
})());
check('parseWritten-handles-null', (function () {
    const v = safe(function () { return TTI.parseWritten(null); });
    return !!v && v.prompt === RULE && v.design_note === '';
})());

const ranking = safe(function () { return TTI.parseRanking(JSON.stringify({ ranking: [
    { id: 'i1', rank: 2, reason: 'second' }, { id: 'p1', rank: 1, reason: 'first' },
    { id: 'hacker', rank: 0, reason: 'invalid' }
] }), ['p1', 'i1']); });
check('parseRanking-sorts-and-validates', Array.isArray(ranking) && ranking.length === 2 &&
    ranking[0].id === 'p1' && ranking[0].rank === 1 &&
    ranking[1].id === 'i1' && ranking[1].rank === 2,
    ranking ? stringify(ranking) : 'threw');
check('parseRanking-caps-to-candidates', (function () {
    const v = safe(function () { return TTI.parseRanking({ ranking: [
        { id: 'p1', rank: 3 }, { id: 'i1', rank: 2 }, { id: 'p1', rank: 1 }
    ] }, ['p1', 'i1']); });
    return !!v && v.length === 2;
})());
check('parseRanking-handles-null', (function () {
    const v = safe(function () { return TTI.parseRanking(null, ['p1']); });
    return Array.isArray(v) && v.length === 0;
})());

/* cleanShelf is the single source of truth for the persistence shape. */
const richShelf = {
    derived_at: '2026-02-01',
    variants: [
        { id: 'rv1', kind: 'proven', name: 'Proven', approved: true,
          template: { layout: 'right face', avoid: ['no time-stamp'], max_words: 5 },
          history: [{ id: 'h1', video_title: 'V1', thumb_path: '/t/h1.jpg', approved: true }] },
        { id: 'rv2', kind: 'invented', name: 'Invented', approved: false,
          history: [{ id: 'h2', video_title: 'V2', thumb_path: '/t/h2.jpg', approved: null }] }
    ],
    samples: { title: 'S', task_id: 'ts-9', created_at: '2026-02-01',
        items: [{ variant_id: 'rv1', variant_name: 'Proven', kind: 'proven',
            task_id: 'item-1', thumb_path: '/t/1.jpg' }] }
};
const rich = safe(function () { return TTI.cleanShelf(richShelf); });
check('cleanShelf-preserves-approved', !!rich && rich.variants[0].approved === true &&
    rich.variants[1].approved === false,
    rich ? stringify(rich.variants.map(function (v) { return v.approved; })) : 'threw');
check('cleanShelf-normalizes-template', !!rich && rich.variants[0].template &&
    rich.variants[0].template.layout === 'right face' &&
    rich.variants[0].template.avoid.indexOf(RULE) >= 0 &&
    rich.variants[0].template.max_words === 5 && rich.variants[1].template === null,
    rich ? stringify(rich.variants[0].template).slice(0, 180) : 'threw');
check('cleanShelf-preserves-history-id-and-thumb', !!rich &&
    rich.variants[0].history[0].id === 'h1' &&
    rich.variants[0].history[0].thumb_path === '/t/h1.jpg' &&
    rich.variants[0].history[0].approved === true &&
    rich.variants[1].history[0].id === 'h2' &&
    rich.variants[1].history[0].thumb_path === '/t/h2.jpg');
check('cleanShelf-preserves-sample-task-and-thumb', !!rich &&
    rich.samples.task_id === 'ts-9' && rich.samples.items[0].task_id === 'item-1' &&
    rich.samples.items[0].thumb_path === '/t/1.jpg');
check('cleanShelf-rich-idempotent', (function () {
    const twice = safe(function () { return TTI.cleanShelf(rich); });
    const thrice = safe(function () { return TTI.cleanShelf(twice); });
    return !!twice && !!thrice && stringify(twice) === stringify(rich) &&
        stringify(thrice) === stringify(twice);
})());
check('cleanShelf-caps-60-40-6', (function () {
    const v = safe(function () { return TTI.cleanShelf({
        variants: Array.from({ length: 80 }, function (_, i) {
            return { id: 'v' + i, kind: 'proven', name: 'V' + i,
                history: Array.from({ length: 50 }, function (_, j) {
                    return { id: 'h' + i + '-' + j, video_title: 'H' }; }) };
        }),
        samples: { items: Array.from({ length: 12 }, function (_, i) {
            return { variant_id: 'v' + i, thumb_path: '/x/' + i + '.jpg' }; }) }
    }); });
    return !!v && v.variants.length === 60 &&
        v.variants.every(function (x) { return x.history.length === 40; }) &&
        v.samples.items.length === 6;
})());

/* Variant factories accept optional extra data; deriveShelf attaches templates. */
check('makeProvenVariant-extra-template', (function () {
    const v = safe(function () { return TTI.makeProvenVariant('P', 'S', 'tpl', {}, 'now', {
        template: { layout: 'split', avoid: [], max_words: 3 },
        approved: true, id: 'fixed-id'
    }); });
    return !!v && v.id === 'fixed-id' && v.approved === true && !!v.template &&
        v.template.layout === 'split' && v.template.max_words === 3 &&
        v.template.avoid.indexOf(RULE) >= 0;
})());
check('makeInventedVariant-extra', (function () {
    const v = safe(function () { return TTI.makeInventedVariant('I', 'S', 'M', 'now',
        { id: 'fixed-2', approved: false }); });
    return !!v && v.id === 'fixed-2' && v.approved === false;
})());
const derived2 = safe(function () { return TTI.deriveShelf({
    styles: [{ name: 'Proven A', summary: 'Bold face right',
        template: { layout: 'right face', avoid: ['no timestamp'], max_words: 6 } }],
    invented: [], createdAt: '2026-03-01'
}); });
check('deriveShelf-attaches-normalized-template', !!derived2 && derived2.variants.length === 1 &&
    derived2.variants[0].kind === 'proven' && !!derived2.variants[0].template &&
    derived2.variants[0].template.layout === 'right face' &&
    derived2.variants[0].template.avoid.indexOf(RULE) >= 0 &&
    derived2.variants[0].template.max_words === 6,
    derived2 && derived2.variants[0] ? stringify(derived2.variants[0].template).slice(0, 180) : 'threw');
check('deriveShelf-stable-template-id', (function () {
    function idOf() {
        const d = safe(function () { return TTI.deriveShelf({
            styles: [{ name: 'Proven A', summary: 'Bold face right' }], invented: [] }); });
        return d && d.variants[0] ? str(d.variants[0].template_id) : '';
    }
    const a = idOf(), b = idOf();
    return a.length > 0 && a.length <= 24 && a === b;
})());
check('deriveShelf-cleanShelf-idempotent', (function () {
    const again = safe(function () { return TTI.cleanShelf(derived2); });
    return !!again && stringify(again) === stringify(derived2);
})());

/* Repeated Analyze runs upsert by kind + casefolded name. */
const dedupeExisting = TTI.cleanShelf({
    derived_at: '2026-04-01',
    variants: [
        { id: 'keep-id', kind: 'proven', name: 'Proven A', summary: 'old summary',
          enabled: false, removed: true, approved: true,
          template: { layout: 'old layout', avoid: [], max_words: 9 },
          origin: { source: 'old' },
          history: [{ id: 'hist-1', video_title: 'V', thumb_path: '/h/1.jpg', approved: true }] },
        { id: 'keep-inv', kind: 'invented', name: 'Fresh A', summary: 'old invented summary',
          method: 'old method', enabled: false, removed: true, approved: false,
          history: [{ id: 'hist-2', thumb_path: '/h/2.jpg' }] }
    ],
    samples: { items: [] }
});
const dedupeRun = safe(function () { return TTI.deriveShelf({
    styles: [{ name: 'PROVEN A', summary: 'new summary',
        template: { layout: 'new layout', max_words: 7 } }],
    invented: [{ name: 'fresh a', summary: 'new invented summary', method: 'new method' }],
    existing: dedupeExisting, createdAt: '2026-04-02'
}); });
check('deriveShelf-dedupe-no-new-variants', !!dedupeRun && dedupeRun.variants.length === 2,
    dedupeRun ? 'count=' + dedupeRun.variants.length : 'threw');
if (dedupeRun && dedupeRun.variants.length === 2) {
    const dp = dedupeRun.variants[0], di = dedupeRun.variants[1];
    check('deriveShelf-dedupe-preserves-proven-state', dp.id === 'keep-id' &&
        dp.enabled === false && dp.removed === true && dp.approved === true &&
        dp.history.length === 1 && dp.history[0].id === 'hist-1' &&
        dp.history[0].thumb_path === '/h/1.jpg' && !!dp.template &&
        dp.template.layout === 'old layout' && dp.template.max_words === 9,
        stringify(dp).slice(0, 180));
    check('deriveShelf-dedupe-refreshes-proven-meta', dp.summary === 'new summary' &&
        str(dp.template_id).length > 0 && !!dp.origin && dp.origin.source === 'cluster');
    check('deriveShelf-dedupe-preserves-invented-state', di.id === 'keep-inv' &&
        di.enabled === false && di.removed === true && di.approved === false &&
        di.history.length === 1 && di.history[0].id === 'hist-2');
    check('deriveShelf-dedupe-refreshes-invented-meta',
        di.summary === 'new invented summary' && di.method === 'new method');
}
check('deriveShelf-repeat-run-idempotent', (function () {
    const first = safe(function () { return TTI.deriveShelf({
        styles: [{ name: 'Proven A', summary: 'S', template: { layout: 'L' } }],
        invented: [{ name: 'Fresh A', summary: 'F', method: 'M' }],
        createdAt: '2026-05-01'
    }); });
    const second = safe(function () { return TTI.deriveShelf({
        styles: [{ name: 'Proven A', summary: 'S', template: { layout: 'L' } }],
        invented: [{ name: 'Fresh A', summary: 'F', method: 'M' }],
        existing: first, createdAt: '2026-05-02'
    }); });
    return !!first && !!second && first.variants.length === 2 &&
        second.variants.length === 2 &&
        stringify(second.variants) === stringify(first.variants);
})());
check('deriveShelf-dedupe-within-run', (function () {
    const v = safe(function () { return TTI.deriveShelf({
        styles: [{ name: 'Proven A', summary: 'A' }, { name: 'proven a', summary: 'B' }],
        existing: { variants: [{ id: 'x', kind: 'invented', name: 'Other' }] },
        createdAt: 'now'
    }); });
    return !!v && v.variants.length === 2;
})());

/* ------------------------------------------------ research-untouched guard */
const RESEARCH_HASHES = {
    'src/app/assets/js/ap-research.js': '57859b19ffb66da7cecf66c1ea98322fa6eabbaa4da98ca80ee613ff5ea59770',
    'src/app/assets/js/transcript-intelligence.js': '19fe7b7acd41b3483f425394f29e5631a65e6fa10c6b18055ea03b63dc0367d7'
    /* autopilotEngine.js is deliberately excluded: it is shared engine code,
     * not research-only, and is edited by other workstreams concurrently. */
};
Object.keys(RESEARCH_HASHES).forEach(function (rel) {
    check('research-untouched-' + path.basename(rel),
        sha256(path.join(ROOT, rel)) === RESEARCH_HASHES[rel], rel);
});
/* Baseline research paths already present before the Thumbnail Template port. */
const BASELINE_RESEARCH = [
    ' M src/app/assets/js/ap-research.js',
    '?? .tmp-r49-transcripts/',
    '?? ROUND55_CHANGES_builder-research.md',
    '?? scripts/live-autopilot-transcripts-r49.js',
    '?? src/app/assets/js/ap-research-insights.js',
    '?? src/app/assets/js/transcript-intelligence.js',
    '?? scripts/test-transcript-intelligence.js',
    '?? scripts/qa-transcript-intelligence.js',
    '?? scripts/test-autopilot-research-errors-r48.js',
    '?? scripts/test-research-parity-r59.js'
];
const porcelain = cp.execSync('git status --porcelain', { cwd: ROOT, encoding: 'utf8' });
const researchRe = /(research|transcript|insight_metrics|thumbnail_intelligence)/i;
const currentResearch = porcelain.split('\n').map(function (s) { return s.replace(/\r$/, ''); })
    .filter(function (s) { return s && researchRe.test(s); });
const newResearch = currentResearch.filter(function (s) { return BASELINE_RESEARCH.indexOf(s) < 0; });
check('no-new-research-paths-in-git-diff', newResearch.length === 0, newResearch.join(' | '));

console.log('---');
console.log('Thumbnail Template Intelligence contract: ' + pass + '/' + (pass + fail) + ' checks passed.');
console.log('PASS ' + pass + '\nFAIL ' + fail);
process.exitCode = fail ? 1 : 0;
