'use strict';
/* QA harness for the Thumbnail Template stage wired into the saved-channel
 * View (src/app/assets/js/ap-home.js, secThumbnail + onAction).
 *
 * Plain Node + jsdom, matching scripts/test-transcript-intelligence.js:
 *   node scripts/qa-thumbnail-template-ui.js
 *
 * The six sections are ported from the reference templates/index.html lines
 * 16010-16155. The harness checks the SOURCE contract (secThumbnail region and
 * onAction cases), the RENDERED contract (all six sections + placeholders in
 * the live DOM), end-to-end action wiring, escaping of untrusted text, and a
 * research-untouched guard. No Electron, no network, no engine requires.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const crypto = require('crypto');
const { JSDOM } = require('jsdom');

const ROOT = path.resolve(__dirname, '..');
const HOME = path.join(ROOT, 'src', 'app', 'assets', 'js', 'ap-home.js');
const TTI = path.join(ROOT, 'src', 'app', 'assets', 'js', 'thumbnail-template-intelligence.js');

let pass = 0, fail = 0;
function check(name, ok, detail) {
    if (ok) { pass++; console.log('PASS ' + name + (detail ? ' (' + detail + ')' : '')); }
    else { fail++; console.log('FAIL ' + name + (detail ? ': ' + detail : ': condition not met')); }
}
function sha256(file) {
    try { return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'); }
    catch (e) { return ''; }
}
function sliceBetween(src, startRe, endRe) {
    const s = startRe.exec(src);
    if (!s) return '';
    const rest = src.slice(s.index);
    const e = endRe.exec(rest);
    return e ? rest.slice(0, e.index) : rest;
}

/* Reference labels from templates/index.html:16010-16155. */
const SECTIONS = [
    { name: 'Automatic thumbnail test', pattern: /Automatic thumbnail test/i },
    { name: 'Test thumbnail template', pattern: /Test thumbnail template/i },
    { name: 'Custom video one-off thumbnail', pattern: /Custom video.{0,3}one-off thumbnail/i },
    { name: 'Model connection', pattern: /Model connection/i },
    { name: 'Editable analysis prompt', pattern: /Editable analysis prompt/i },
    { name: 'Niche packaging variants', pattern: /Niche packaging variants/i }
];

/* ------------------------------------------------------------- source check */
check('ap-home-exists', fs.existsSync(HOME));
if (!fs.existsSync(HOME)) {
    console.log('---\nPASS 0 / FAIL 1');
    process.exit(1);
}
const src = fs.readFileSync(HOME, 'utf8');
const region = sliceBetween(src, /var\s+secThumbnail\s*=/, /var\s+secChannel\s*=/);
check('secThumbnail-region-found', region.length > 100, region.length + ' chars');
SECTIONS.forEach(function (s) {
    check('source-secThumbnail-' + s.name.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
        s.pattern.test(region), 'label missing from secThumbnail source region');
});
['{VIDEO_TITLE}', '{VIDEO_SUMMARY}', '{SPECIFIC_QUOTATIONS}'].forEach(function (token) {
    check('source-placeholder-' + token, region.indexOf(token) >= 0);
});
/* onAction must wire each section: at least one case per section family. */
const actionBody = sliceBetween(src, /(?:async\s+)?function\s+onAction\s*\(/, /\n\s*function\s+bind\s*\(/);
const cases = [];
let caseMatch;
const caseRe = /case\s+'([^']+)'\s*:/g;
while ((caseMatch = caseRe.exec(actionBody)) !== null) cases.push(caseMatch[1]);
check('onAction-cases-found', cases.length > 10, cases.length + ' cases');
const ACTION_PATTERNS = [
    { name: 'automatic-thumbnail-test', pattern: /(?:auto|tt).*(?:thumb|test)|thumb.*auto|tt-auto/i },
    { name: 'test-thumbnail-template', pattern: /thumb.*test|tt-test/i },
    { name: 'custom-video-one-off', pattern: /thumb.*(?:custom|video|image)|tt-custom/i },
    { name: 'model-connection', pattern: /thumb.*(?:connect|vision)|tt-connection/i },
    { name: 'editable-analysis-prompt', pattern: /thumb.*(?:prompt|copy|reset)|tt-prompt/i },
    { name: 'niche-packaging-variants', pattern: /packaging|shelf|variant|tt-derive/i }
];
ACTION_PATTERNS.forEach(function (p) {
    const hits = cases.filter(function (c) { return p.pattern.test(c); });
    check('onAction-wires-' + p.name, hits.length > 0, hits.length ? hits.join(',') : 'no matching case');
});

/* -------------------------------------------------------------- jsdom render */
const dom = new JSDOM('<!doctype html><html><body><div id="ap2-root"></div></body></html>',
    { runScripts: 'outside-only' });
const window = dom.window;
const errors = [];
window.addEventListener('error', function (e) { errors.push(String(e.message || e.error)); });

const actions = [];
const toasts = [];
let refreshes = 0;
let approvalResult = { ok: true };
const helpers = {
    esc: function (v) {
        return String(v === null || v === undefined ? '' : v)
            .replace(/[&<>"']/g, function (c) {
                return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' })[c];
            });
    },
    action: async function (name, payload) {
        actions.push({ name: name, payload: payload });
        if (name === 'thumbnail-variant-approve') return approvalResult;
        return { ok: true };
    },
    autopilotAction: async function (name, payload) { actions.push({ name: name, payload: payload }); return { ok: true }; },
    state: function () { return state; },
    refresh: function () { refreshes++; },
    toast: {
        success: function (m) { toasts.push(['success', m]); },
        error: function (m) { toasts.push(['error', m]); },
        info: function (m) { toasts.push(['info', m]); },
        warning: function (m) { toasts.push(['warning', m]); }
    },
    setCurrent: function () {},
    setTab: function () {}
};
const thumbnail = {
    promptTemplate: 'Editorial 16:9 thumbnail for {VIDEO_TITLE}; show {VIDEO_SUMMARY}; quote {SPECIFIC_QUOTATIONS}.',
    promptInstructions: 'Keep {VIDEO_TITLE}, {VIDEO_SUMMARY} and {SPECIFIC_QUOTATIONS}. Never copy real people.',
    autoThumbnailTest: true,
    thumbnailVideoTitle: '',
    thumbnailVideoSummary: '',
    headline: 'HEADLINE', subline: 'SUBLINE', style: 'red halo', maxWords: '4',
    observedPatterns: ['red halo', 'condensed caps']
};
const state = {
    channels: [{
        id: 'c1', name: 'Thumb QA', source: 'https://www.youtube.com/@ThumbQA',
        status: 'complete', automation: { status: 'complete' },
        research: [{
            videos: [{ id: 'AAAaaaaaaaa', title: 'Video A', view_count: 1200 }],
            insights: {}, channel: { title: 'Thumb QA' }
        }],
        transcripts: [],
        ideas: [{ id: 'idea-1', title: 'Idea A', summary: 'A summary' }],
        thumbnails: Object.assign({}, thumbnail),
        thumbnailTemplate: Object.assign({}, thumbnail),
        thumbnailPromptInstructions: thumbnail.promptInstructions,
        autoThumbnailTest: true,
        packagingShelf: {
            derived_at: '2026-01-01',
            variants: [
                { id: 'v1', kind: 'proven', name: 'Proven halo', summary: 'A proven style', enabled: true,
                    removed: false, template_id: 'tpl-1', created_at: '2026-01-01', history: [] },
                { id: 'v2', kind: 'invented', name: 'Fresh archival', summary: 'A fresh style', enabled: true,
                    removed: false, method: 'Use a red halo', created_at: '2026-01-01', history: [] }
            ],
            samples: { title: 'Video A', task_id: 'task-1', items: [] }
        },
        thumbnail_tasks: [
            { id: 'old-test', template_test: true, mode: 'template_test', status: 'done', message: 'FIRST TEST' },
            { id: 'new-test', template_test: true, mode: 'template_test', status: 'handoff', message: 'SECOND TEST' },
            { id: 'old-custom', mode: 'custom-handoff', title: 'FIRST CUSTOM', status: 'handoff' },
            { id: 'new-custom', mode: 'custom-handoff', title: 'SECOND CUSTOM', status: 'handoff' }
        ]
    }, {
        id: 'c2', name: 'Nested Auto QA', source: 'https://www.youtube.com/@NestedAuto',
        status: 'complete', automation: { status: 'complete' },
        research: [], transcripts: [], ideas: [],
        thumbnails: Object.assign({}, thumbnail, { autoThumbnailTest: false }),
        autoThumbnailTest: true,
        packagingShelf: { variants: [], samples: { items: [] } },
        thumbnail_tasks: []
    }]
};

/* The module itself is optional at render time, but when present it must load
 * into the fake window without throwing. */
const ttiPresent = fs.existsSync(TTI);
check('tti-module-present', ttiPresent);
if (ttiPresent) {
    try { window.eval(fs.readFileSync(TTI, 'utf8')); } catch (e) { errors.push('TTI eval: ' + e.message); }
    check('tti-global-in-window', !!window.ThumbnailTemplateIntelligence);
}
try { window.eval(fs.readFileSync(HOME, 'utf8')); } catch (e) { errors.push('ap-home eval: ' + e.message); }
const home = window.AP2 && window.AP2.home;
check('home-module-loaded', !!home && typeof home.renderView === 'function' &&
    typeof home.onAction === 'function' && typeof home.openDetail === 'function');
if (!home) {
    console.log('---\nPASS ' + pass + ' / FAIL ' + fail);
    process.exit(1);
}

home.openDetail('c1');
home.onAction('home-detail-section', null, helpers, { key: 'thumbnail' });
const markup = home.renderView('saved', state, helpers);
const root = window.document.getElementById('ap2-root');
root.innerHTML = markup;
try { home.bind(root, helpers); } catch (e) { errors.push('bind: ' + e.message); }
const sec = root.querySelector('.ah-sec-thumbnail');
check('secThumbnail-rendered', !!sec);
check('secThumbnail-not-hidden', !!sec && !sec.hasAttribute('hidden'));
const text = sec ? sec.textContent : '';
SECTIONS.forEach(function (s) {
    check('rendered-section-' + s.name.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
        s.pattern.test(text) || s.pattern.test(markup), 'label missing from rendered stage');
});
/* Editable analysis prompt must expose the three literal placeholders. */
check('rendered-placeholders',
    markup.indexOf('{VIDEO_TITLE}') >= 0 && markup.indexOf('{VIDEO_SUMMARY}') >= 0 &&
    markup.indexOf('{SPECIFIC_QUOTATIONS}') >= 0);
check('rendered-prompt-textarea', !!sec && !!sec.querySelector('textarea'));
/* Regression: task cards must show the newest handoff, not the oldest. */
const latestCancel = sec && sec.querySelector('[data-ap2-action="tt-test-cancel"]');
check('latest-test-task-selected', !!latestCancel && latestCancel.getAttribute('data-task') === 'new-test',
    latestCancel ? latestCancel.getAttribute('data-task') : 'no cancel button');
check('latest-test-message-shown', /SECOND TEST/.test(text) && !/FIRST TEST/.test(text));
check('latest-custom-task-shown', /SECOND CUSTOM/.test(text) && !/FIRST CUSTOM/.test(text));
/* Every wired action case that is rendered must appear as data-ap2-action. */
const renderedActions = Array.from(root.querySelectorAll('[data-ap2-action]'))
    .map(function (el) { return el.getAttribute('data-ap2-action'); });
const thumbnailActions = cases.filter(function (c) {
    return /(?:thumb|tt|packaging|shelf|variant)/i.test(c);
});
check('rendered-action-buttons', thumbnailActions.length > 0 &&
    thumbnailActions.some(function (a) { return renderedActions.indexOf(a) >= 0; }),
    renderedActions.filter(function (a) { return /(?:thumb|tt|packaging)/i.test(a); }).join(','));

/* end-to-end action dispatch: none of the wired cases may throw.
 * onAction is async, so every call is awaited inside this async finisher;
 * a thrown/rejected case must now fail the assertion instead of vanishing. */
async function finish() {
const fakeEl = {
    dataset: {}, value: '', checked: false, id: '',
    closest: function () { return null; }, querySelector: function () { return null; },
    getAttribute: function () { return ''; }, focus: function () {}
};
const dispatchErrors = [];
for (const action of thumbnailActions) {
    try { await home.onAction(action, fakeEl, helpers, {}); } catch (e) { dispatchErrors.push(action + ': ' + e.message); }
}
check('all-thumbnail-actions-dispatch', dispatchErrors.length === 0, dispatchErrors.join(' | '));

/* Regression: a stale channel id must never write into the selected channel. */
const beforeStale = actions.length;
await home.onAction('tt-variant-toggle', Object.assign({}, fakeEl, { dataset: { vid: 'v1', id: 'stale-channel' } }),
    helpers, { id: 'stale-channel' });
check('stale-channel-writes-blocked', actions.length === beforeStale,
    'actions=' + JSON.stringify(actions.slice(beforeStale)));

/* Regression: approving a shelf design must create a reusable template row. */
const beforeApprove = actions.length;
await home.onAction('tt-variant-approve', Object.assign({}, fakeEl, { dataset: { vid: 'v1' } }), helpers, { id: 'c1' });
const approveAsk = actions.slice(beforeApprove);
const approveAction = approveAsk[approveAsk.length - 1];
check('approve-asks-main-for-conversion',
    approveAsk.length === 2 && approveAsk[0].name === 'thumbnail-variant-approve' &&
    approveAsk[0].payload.id === 'c1' && approveAsk[0].payload.vid === 'v1',
    JSON.stringify(approveAsk.map(a => a.name)));
check('approve-creates-template', !!approveAction &&
    approveAction.name === 'channels-update' && !!approveAction.payload.patch.thumbnailTemplateId &&
    approveAction.payload.patch.thumbnailTemplate.generatedBy === 'packaging-shelf',
    JSON.stringify(approveAction && approveAction.payload));

/* ROUND 63: a converted template must win, and must never lose the badge rule. */
approvalResult = {
    ok: true, converted: true, name: 'AI Converted', summary: 'Converted by the model.',
    template: { layout: 'AI layout', text_style: 'AI caps', max_words: 3, palette: ['red'],
        avoid: ['no crowds'] },
};
await home.onAction('tt-variant-approve', Object.assign({}, fakeEl, { dataset: { vid: 'v2' } }), helpers, { id: 'c1' });
const convertedAction = actions[actions.length - 1];
const convertedTemplate = convertedAction.payload.patch.thumbnailTemplate;
check('approve-uses-ai-conversion',
    convertedTemplate.generatedBy === 'antigravity-approval' &&
    convertedTemplate.name === 'AI Converted' && convertedTemplate.layout === 'AI layout' &&
    convertedTemplate.text_style === 'AI caps' && convertedTemplate.max_words === 3,
    JSON.stringify({ by: convertedTemplate.generatedBy, name: convertedTemplate.name,
        layout: convertedTemplate.layout, words: convertedTemplate.max_words }));
check('approve-conversion-keeps-badge-rule',
    convertedTemplate.avoid.some(x => /time-?stamp|duration badge/i.test(x)),
    JSON.stringify(convertedTemplate.avoid));
approvalResult = { ok: true };

/* Regression: nested thumbnails.autoThumbnailTest=false must save OFF. */
home.openDetail('c2');
await home.onAction('tt-auto-save', fakeEl, helpers, { id: 'c2' });
const nestedAction = actions[actions.length - 1];
check('nested-auto-false-saves-off', !!nestedAction && nestedAction.name === 'channels-update' &&
    nestedAction.payload.patch.autoThumbnailTest === false, JSON.stringify(nestedAction && nestedAction.payload));

/* Regression (round 61): the read predicate vetoes on the legacy nested flag,
 * so toggling ON from nested=false must write BOTH flags. Otherwise the save
 * toast says ON while a reload renders the checkbox OFF again. */
home.openDetail('c2');
await home.onAction('tt-auto-toggle', Object.assign({}, fakeEl, { checked: true }), helpers, { id: 'c2' });
await home.onAction('tt-auto-save', fakeEl, helpers, { id: 'c2' });
const onAction = actions[actions.length - 1];
const onPatch = onAction && onAction.payload && onAction.payload.patch;
check('nested-auto-false-toggle-on-saves-both-flags', !!onAction && onAction.name === 'channels-update' &&
    onPatch.autoThumbnailTest === true && !!onPatch.thumbnails &&
    onPatch.thumbnails.autoThumbnailTest === true, JSON.stringify(onAction && onAction.payload));

/* Reload simulation: apply only the captured save payload to a fresh copy of
 * the state, then render with a brand-new module instance (no local toggle). */
const reloadState = JSON.parse(JSON.stringify(state));
const reloadChannel = reloadState.channels.filter(function (c) { return c.id === 'c2'; })[0];
if (reloadChannel && onPatch) {
    Object.assign(reloadChannel, onPatch);
    if (onPatch.thumbnails) {
        reloadChannel.thumbnails = Object.assign({}, reloadChannel.thumbnails, onPatch.thumbnails);
    }
}
const reloadDom = new JSDOM('<!doctype html><html><body><div id="ap2-root"></div></body></html>',
    { runScripts: 'outside-only' });
const reloadWin = reloadDom.window;
if (ttiPresent) {
    try { reloadWin.eval(fs.readFileSync(TTI, 'utf8')); } catch (e) { errors.push('reload TTI eval: ' + e.message); }
}
try { reloadWin.eval(fs.readFileSync(HOME, 'utf8')); }
catch (e) { errors.push('reload ap-home eval: ' + e.message); }
const reloadHome = reloadWin.AP2 && reloadWin.AP2.home;
check('nested-auto-on-reload-module-loaded', !!reloadHome && typeof reloadHome.renderView === 'function');
if (reloadHome) {
    reloadHome.openDetail('c2');
    await reloadHome.onAction('home-detail-section', null, helpers, { key: 'thumbnail' });
    const reloadMarkup = reloadHome.renderView('saved', reloadState, helpers);
    const reloadHost = reloadWin.document.createElement('div');
    reloadHost.innerHTML = reloadMarkup;
    const reloadSec = reloadHost.querySelector('.ah-sec-thumbnail');
    const reloadBox = reloadSec && reloadSec.querySelector('[data-ap2-action="tt-auto-toggle"]');
    check('nested-auto-on-survives-fresh-render', !!reloadBox && reloadBox.checked === true,
        reloadBox ? 'checked=' + reloadBox.checked : 'no toggle in fresh render');
}
home.openDetail('c1');

/* ------------------------------------------------------- escaping guard */
const evil = '<img src=x onerror="window.__ttPwned=1">';
const evilState = JSON.parse(JSON.stringify(state));
evilState.channels[0].name = evil;
evilState.channels[0].thumbnails.observedPatterns = [evil];
evilState.channels[0].packagingShelf.variants[0].name = evil;
const evilMarkup = home.renderView('saved', evilState, helpers);
check('escapes-untrusted-name', evilMarkup.indexOf(evil) < 0 && evilMarkup.indexOf('&lt;img') >= 0);
check('no-executed-injection', !window.__ttPwned);
check('escapes-list-and-variant', (evilMarkup.match(/&lt;img/g) || []).length >= 3);
check('no-runtime-errors', errors.length === 0, errors.join(' | '));

/* ------------------------------- stage 7 sample-thumbnail gallery (round 62) */
function stageWithSamples(samples) {
    const s = JSON.parse(JSON.stringify(state));
    s.channels[0].packagingShelf.samples = samples;
    const html = home.renderView('saved', s, helpers);
    const host = window.document.createElement('div');
    host.innerHTML = html;
    return { html: html, sec: host.querySelector('.ah-sec-thumbnail'), host: host };
}
const winPath = 'C:\\Users\\qa\\flow\\alpha thumb.png';
const seeded = stageWithSamples({
    title: 'Video A', created_at: '2026-01-01', task_id: 'task-1',
    items: [
        { variant_id: 'v1', variant_name: 'Proven halo', kind: 'proven', thumb_path: winPath, task_id: 'task-1' },
        { variant_id: 'v2', variant_name: 'Fresh archival', kind: 'invented', task_id: 'task-1' }
    ]
});
const seededImgs = seeded.sec ? Array.from(seeded.sec.querySelectorAll('.tt-sample-grid img')) : [];
check('sample-gallery-image-in-stage7', seededImgs.length === 1,
    seededImgs.length + ' <img> in stage 7');
check('sample-gallery-windows-file-url', seededImgs.length === 1 &&
    seededImgs[0].getAttribute('src') === 'file:///C:/Users/qa/flow/alpha%20thumb.png',
    seededImgs[0] && seededImgs[0].getAttribute('src'));
const seededCap = seeded.sec && seeded.sec.querySelector('.tt-sample figcaption');
check('sample-gallery-bounded-caption', !!seededCap &&
    /Proven halo/.test(seededCap.textContent) && /proven/.test(seededCap.textContent),
    seededCap && seededCap.textContent);
const posix = stageWithSamples({ items: [
    { variant_id: 'v3', variant_name: 'Posix', kind: 'invented', thumb_path: '/home/qa/flow/sample two.png' }
]});
const posixImg = posix.sec && posix.sec.querySelector('.tt-sample-grid img');
check('sample-gallery-posix-file-url', !!posixImg &&
    posixImg.getAttribute('src') === 'file:///home/qa/flow/sample%20two.png',
    posixImg && posixImg.getAttribute('src'));

/* Hostile thumb_path / variant_name must never inject markup or attributes. */
const hostilePath = '"><img src=x onerror="window.__ttGalleryPwned=1">';
const hostile = stageWithSamples({ items: [
    { variant_id: 'x', variant_name: hostilePath, kind: hostilePath, thumb_path: hostilePath }
]});
check('sample-gallery-hostile-path-escaped', hostile.html.indexOf(hostilePath) < 0 &&
    !/onerror\s*=/.test(hostile.sec ? hostile.sec.innerHTML : ''), 'raw payload absent');
check('sample-gallery-hostile-no-injected-img', !window.__ttGalleryPwned &&
    (!hostile.sec || hostile.sec.querySelectorAll('.tt-sample-grid img').length === 0),
    'no executable image');
const hostileSlash = '/tmp/x"><script>window.__ttGalleryPwned2=1</script>.png';
const slash = stageWithSamples({ items: [
    { variant_id: 'y', variant_name: 'Slash', kind: 'invented', thumb_path: hostileSlash }
]});
const slashImg = slash.sec && slash.sec.querySelector('.tt-sample-grid img');
check('sample-gallery-hostile-slash-encoded', !!slashImg &&
    /^file:\/\/\/tmp\//.test(slashImg.getAttribute('src')) &&
    !/[<>"']/.test(slashImg.getAttribute('src')) &&
    slash.html.indexOf('<script>window.__ttGalleryPwned2') < 0 && !window.__ttGalleryPwned2,
    slashImg && slashImg.getAttribute('src'));

/* Items without thumb_path must not create empty/broken <img> tags. */
const noPath = stageWithSamples({ items: [
    { variant_id: 'a', variant_name: 'No path', kind: 'proven' },
    { variant_id: 'b', variant_name: 'Empty path', kind: 'invented', thumb_path: '' }
]});
check('sample-gallery-no-broken-images', !!noPath.sec &&
    noPath.sec.querySelectorAll('.tt-sample-grid img').length === 0 &&
    !/src=""/.test(noPath.html), 'no <img> for pathless items');

const CSS = path.join(ROOT, 'src', 'app', 'assets', 'css', 'autopilot-home.css');
const galleryCss = fs.readFileSync(CSS, 'utf8').split('\n')
    .map(function (l) { return l.trim(); })
    .filter(function (l) { return l.indexOf('.tt-sample') >= 0 && l.indexOf('@') < 0; });
check('sample-gallery-css-scoped', galleryCss.length >= 5 &&
    galleryCss.every(function (l) { return l.indexOf('#ap2-root .ah-sec-thumbnail ') === 0; }),
    galleryCss.length + ' scoped rules');

/* ------------------------------------------------ research-untouched guard */
const RESEARCH_HASHES = {
    'src/app/assets/js/ap-research.js': '57859b19ffb66da7cecf66c1ea98322fa6eabbaa4da98ca80ee613ff5ea59770',
    'src/app/assets/js/transcript-intelligence.js': '19fe7b7acd41b3483f425394f29e5631a65e6fa10c6b18055ea03b63dc0367d7'
    /* autopilotEngine.js is shared engine code, not research-only; excluded. */
};
Object.keys(RESEARCH_HASHES).forEach(function (rel) {
    check('research-untouched-' + path.basename(rel),
        sha256(path.join(ROOT, rel)) === RESEARCH_HASHES[rel], rel);
});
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
const newResearch = porcelain.split('\n').map(function (s) { return s.replace(/\r$/, ''); })
    .filter(function (s) { return s && researchRe.test(s) && BASELINE_RESEARCH.indexOf(s) < 0; });
check('no-new-research-paths-in-git-diff', newResearch.length === 0, newResearch.join(' | '));

console.log('---');
console.log('Thumbnail Template UI QA: ' + pass + '/' + (pass + fail) + ' checks passed.');
console.log('actions=' + JSON.stringify(actions.map(function (a) { return a.name; })) +
    ' toasts=' + toasts.length + ' refreshes=' + refreshes + ' errors=' + JSON.stringify(errors));
console.log('PASS ' + pass + '\nFAIL ' + fail);
process.exitCode = fail ? 1 : 0;
}
finish().catch((e) => {
    console.log('FAIL harness-finisher: ' + (e && e.message ? e.message : String(e)));
    process.exitCode = 1;
});
