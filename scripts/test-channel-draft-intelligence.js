'use strict';
/* Node contract harness for the browser-side Channel Draft Intelligence port
 * (window.ChannelDraftIntelligence) — stage 8 "Channel draft".
 *
 * Plain Node + vm fake-window, no Electron, no network, no engine requires:
 *
 *   node scripts/test-channel-draft-intelligence.js
 *
 * Semantics come from the read-only reference:
 *   Brain/Autopilot/channel_creation.py  (styles, parse_names, with_name,
 *       handle_of, suggest_channel_style, apply_style_suggestions)
 *   Brain/Autopilot/autopilot.py:672-720 (brand_* prompt defaults)
 *   src/engine/autopilotStore.js:319-327 (brand field bounds)
 *
 * Written failing-first: the contract is asserted, not whatever happens to
 * be on disk, so before the module lands the module-exists / global checks
 * FAIL and the process exits non-zero. All checks are pure logic.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const MODULE = path.join(ROOT, 'src', 'app', 'assets', 'js', 'channel-draft-intelligence.js');

let pass = 0, fail = 0;
function check(name, ok, detail) {
    if (ok) { pass++; console.log('PASS ' + name + (detail ? ' (' + detail + ')' : '')); }
    else { fail++; console.log('FAIL ' + name + (detail ? ': ' + detail : ': condition not met')); }
}
function threw(fn) { try { fn(); return false; } catch (e) { return true; } }
function str(v) { return v === null || v === undefined ? '' : String(v); }
function json(v) { try { return JSON.stringify(v); } catch (e) { return str(v); } }

/* ------------------------------------------------------------------- load */
check('module-exists', fs.existsSync(MODULE), 'src/app/assets/js/channel-draft-intelligence.js');
if (!fs.existsSync(MODULE)) {
    console.log('---\nPASS ' + pass + ' / FAIL ' + (fail + 1));
    process.exit(1);
}
const sandbox = { window: {}, console: console };
vm.runInNewContext(fs.readFileSync(MODULE, 'utf8'), sandbox, { filename: MODULE });
const CDI = sandbox.window.ChannelDraftIntelligence;
check('global-ChannelDraftIntelligence', !!CDI);
if (!CDI) { console.log('---\nPASS ' + pass + ' / FAIL ' + (fail + 1)); process.exit(1); }

/* Node consumers (the engine) must be able to require the same module that
   the browser exposes on window, without a DOM or a second implementation. */
const NodeCDI = require(MODULE);
check('commonjs-export-guard', !!NodeCDI && typeof NodeCDI.persistedHandleOf === 'function' &&
    NodeCDI.persistedHandleOf('Café Lab') === CDI.persistedHandleOf('Café Lab'));

function same(a, b) { return json(a) === json(b); }

/* -------------------------------------------------------- contract surface */
const API = ['STYLE_CHOICES', 'VALID_STYLES', 'isChannelStyle', 'DEFAULT_PROMPTS',
    'parseNames', 'withName', 'handleOf', 'persistedHandleOf', 'suggestChannelStyle',
    'applyStyleSuggestions', 'normalizeDraft', 'normalizeManualDraft', 'manualDraftKey',
    'normalizeNames', 'toChannelBrand', 'splitCreateNames'];
const missing = API.filter(k => CDI[k] === undefined);
check('api-surface', missing.length === 0, missing.length ? 'missing: ' + missing.join(',') : API.length + ' exports');

/* -------------------------------------------------------------- style data */
const expectedValues = ['auto', 'documentary', 'clean', 'vintage', 'cinematic', 'data', 'paper'];
check('style-choices-7', Array.isArray(CDI.STYLE_CHOICES) && CDI.STYLE_CHOICES.length === 7);
check('style-choices-shape', CDI.STYLE_CHOICES.every(c =>
    c && typeof c.value === 'string' && typeof c.title === 'string' && typeof c.sub === 'string'));
check('style-choices-order', same(CDI.STYLE_CHOICES.map(c => c.value), expectedValues));
check('valid-styles', Array.isArray(CDI.VALID_STYLES) && same(CDI.VALID_STYLES, expectedValues),
    json(CDI.VALID_STYLES));
check('is-channel-style-valid', ['auto', 'clean', 'vintage', 'paper'].every(v => CDI.isChannelStyle(v) === true));
check('is-channel-style-invalid',
    ['CLEAN', 'bogus', '', null, 7, {}, undefined].every(v => CDI.isChannelStyle(v) === false));

/* ---------------------------------------------------------- prompt defaults */
check('prompt-keys', ['brand_names', 'brand_description', 'brand_logo', 'brand_banner']
    .every(k => typeof CDI.DEFAULT_PROMPTS[k] === 'string' && CDI.DEFAULT_PROMPTS[k].length > 80));
check('prompt-names-format',
    CDI.DEFAULT_PROMPTS.brand_names.indexOf('NAME: <name> | WHY: <one short reason>') >= 0 &&
    CDI.DEFAULT_PROMPTS.brand_names.indexOf('BEST: <name>') >= 0 &&
    CDI.DEFAULT_PROMPTS.brand_names.indexOf('{CHANNEL_NAME}') < 0);
['brand_description', 'brand_logo', 'brand_banner'].forEach(k => {
    check('prompt-placeholder-' + k, CDI.DEFAULT_PROMPTS[k].indexOf('{CHANNEL_NAME}') >= 0);
});
check('prompt-banner-multi-placeholder',
    CDI.DEFAULT_PROMPTS.brand_banner.split('{CHANNEL_NAME}').length - 1 >= 2);

/* ------------------------------------------------------------- withName */
check('with-name-all-placeholders',
    CDI.withName('A {CHANNEL_NAME} and {CHANNEL_NAME}.', 'Rocket Lab') ===
    'A Rocket Lab and Rocket Lab.');
check('with-name-literal', CDI.withName('Hi {CHANNEL_NAME}', '$& \' quote') === 'Hi $& \' quote');
check('with-name-no-placeholder', CDI.withName('plain text', 'X') === 'plain text');
check('with-name-malformed', CDI.withName(null, null) === '' && CDI.withName(42, 7) === '42');

/* ------------------------------------------------------------ parseNames */
const BASIC = 'NAME: Alpha | WHY: Short and punchy\n' +
    'NAME: Beta | WHY: Clear promise\n' +
    'BEST: Beta';
const basic = CDI.parseNames(BASIC);
/* Reference: BEST is only inserted as a new first row when it is ABSENT from
   the NAME lines. Here Beta is already present, so order stays as written. */
check('parse-basic-best-reported', basic.best === 'Beta', json(basic));
check('parse-basic-order', basic.names.map(n => n.name).join(',') === 'Alpha,Beta');
check('parse-basic-why', basic.names[0].why === 'Short and punchy');
check('parse-present-best-not-reordered', basic.names[1].why === 'Clear promise');

/* Failing-first: bold / numbered / quoted NAME and BEST lines. */
const FANCY = '1. **NAME: Alpha | WHY: Short**\n' +
    '2) "NAME: Beta | WHY: Clear"\n' +
    '- *NAME: Gamma | WHY: Bold reason*\n' +
    '**BEST: Gamma**';
const fancy = CDI.parseNames(FANCY);
check('parse-bold-numbered', fancy.names.map(n => n.name).join(',') === 'Alpha,Beta,Gamma',
    json(fancy));
check('parse-bold-numbered-why', fancy.names[0].why === 'Short' && fancy.names[2].why === 'Bold reason',
    json(fancy.names.map(n => n.why)));
check('parse-bold-best', fancy.best === 'Gamma');

const NEW_BEST = CDI.parseNames('NAME: Alpha | WHY: a\nBEST: Zulu');
check('parse-insert-best-first',
    NEW_BEST.names[0].name === 'Zulu' && NEW_BEST.names.length === 2 && NEW_BEST.best === 'Zulu');

const DUPES = CDI.parseNames('NAME: Alpha | WHY: first\nNAME: alpha | WHY: second\nBEST: ALPHA');
check('parse-dedupe-case-insensitive', DUPES.names.length === 1 && DUPES.names[0].why === 'first',
    json(DUPES));
check('parse-best-case-preserved', DUPES.best === 'ALPHA');

check('parse-limit', CDI.parseNames(BASIC, 1).names.length === 1);
check('parse-limit-best-kept', CDI.parseNames(BASIC, 1).names[0].name === 'Beta');
check('parse-empty', same(CDI.parseNames(''), { names: [], best: null }));
[null, undefined, 42, [], {}].forEach((v, i) => {
    check('parse-malformed-' + i, !threw(() => CDI.parseNames(v)) &&
        same(CDI.parseNames(v), { names: [], best: null }));
});
/* Engine bridge shape: brand-generate returns {names, best, text} for step
   'name' but only {text} for the other steps — parseNames must take both. */
const engineNames = CDI.parseNames({
    names: [{ name: 'Alpha', why: 'structured' }, { name: 'Beta', why: 'b' }],
    best: 'Beta',
    text: 'NAME: Alpha | WHY: raw\nNAME: Gamma | WHY: g\nBEST: Beta'
});
check('parse-engine-payload', engineNames.names.length === 3 &&
    engineNames.names[0].name === 'Alpha' && engineNames.names[0].why === 'structured' &&
    engineNames.names[1].name === 'Beta' && engineNames.names[2].name === 'Gamma', json(engineNames));
check('parse-engine-best', engineNames.best === 'Beta');
const engineTextOnly = CDI.parseNames({ text: 'NAME: Solo | WHY: only\nBEST: Solo' });
check('parse-engine-text-only', engineTextOnly.names.length === 1 &&
    engineTextOnly.best === 'Solo', json(engineTextOnly));
const engineNamesOnly = CDI.parseNames({ names: ['Alpha', 'Beta'], best: 'Zulu' });
check('parse-engine-names-only', engineNamesOnly.names.map(n => n.name).join(',') === 'Zulu,Alpha,Beta');
const engineMalformed = CDI.parseNames({ names: 7, text: null, best: 3 });
check('parse-engine-malformed', !threw(() => CDI.parseNames({ names: 7, text: null, best: 3 })) &&
    Array.isArray(engineMalformed.names) &&
    (engineMalformed.best === null || typeof engineMalformed.best === 'string'));
/* An edited brand_names prompt is echoed into engine `text`; its documented
   example lines must not become selectable channel names. */
const echoedPrompt = CDI.parseNames({
    names: [{ name: 'Alpha', why: 'real' }, { name: 'Beta', why: 'real' }],
    best: 'Alpha',
    text: CDI.DEFAULT_PROMPTS.brand_names + '\nNAME: Alpha | WHY: real\nNAME: Beta | WHY: real\nBEST: Alpha'
});
check('parse-echoed-prompt-placeholders-skipped',
    echoedPrompt.names.map(n => n.name).join(',') === 'Alpha,Beta' &&
    echoedPrompt.best === 'Alpha', json(echoedPrompt));
check('parse-placeholder-name-skipped',
    CDI.parseNames('NAME: <name> | WHY: <one short reason>\nBEST: <name>').names.length === 0);

/* ------------------------------------------------------------- handleOf */
check('handle-basic', CDI.handleOf('Rocket Lab') === '@RocketLab');
check('handle-punctuation', CDI.handleOf('  TV-24/7 News! ') === '@TV247News');
check('handle-nfkd', CDI.handleOf('Café\' — MÜNCHEN') === '@CafeMUNCHEN',
    CDI.handleOf('Café\' — MÜNCHEN'));
check('handle-empty', CDI.handleOf('') === '—' && CDI.handleOf('!!! ') === '—');
check('handle-malformed', CDI.handleOf(null) === '—' && CDI.handleOf(42) === '@42' &&
    !threw(() => CDI.handleOf({})));
/* Live-usable: NFKD decomposition plus a strict ASCII alphanumeric handle. */
const liveHandle = CDI.handleOf('🚀 Café-Lab 24/7 — München');
check('handle-live-usable', /^@[A-Za-z0-9]+$/.test(liveHandle) && liveHandle === '@CafeLab247Munchen',
    liveHandle);
check('handle-live-nonstrip', CDI.handleOf('ЖЖ 日本語') === '—');

/* Bug 1: preview (handleOf) and persistence (persistedHandleOf) share the
 * same NFKD derivation. The em-dash display sentinel must never be persisted
 * as a bogus '@' handle for a non-Latin name. */
check('persisted-handle-cafe', CDI.persistedHandleOf('Café Lab') === '@CafeLab',
    CDI.persistedHandleOf('Café Lab'));
check('persisted-handle-munich', CDI.persistedHandleOf('München') === '@Munchen',
    CDI.persistedHandleOf('München'));
check('persisted-handle-non-latin', CDI.persistedHandleOf('日本') === '' &&
    CDI.persistedHandleOf('日本').indexOf('@') < 0, json(CDI.persistedHandleOf('日本')));
check('persisted-handle-matches-preview',
    ['Café Lab', 'München', '日本', 'Rocket Lab'].every(function (name) {
        var preview = CDI.handleOf(name);
        var persisted = CDI.persistedHandleOf(name);
        return persisted === (preview === '—' ? '' : preview);
    }));
check('persisted-handle-capped', CDI.persistedHandleOf('x'.repeat(200)).length === 31);
check('persisted-handle-malformed', CDI.persistedHandleOf(null) === '' &&
    !threw(() => CDI.persistedHandleOf({})));

/* --------------------------------------------------- suggestChannelStyle */
check('style-vintage', CDI.suggestChannelStyle('history empire war') === 'vintage');
check('style-cinematic', CDI.suggestChannelStyle('emotional biography journey') === 'cinematic');
check('style-data', CDI.suggestChannelStyle('data finance stocks') === 'data');
check('style-paper', CDI.suggestChannelStyle('study notes exam') === 'paper');
check('style-clean', CDI.suggestChannelStyle('news commentary') === 'clean');
check('style-default-clean', CDI.suggestChannelStyle('zzz qqq') === 'clean' && CDI.suggestChannelStyle('') === 'clean');
/* Failing-first: ties go to the earlier keyword family. */
check('style-tie-break-vintage', CDI.suggestChannelStyle('history news') === 'vintage',
    CDI.suggestChannelStyle('history news'));
check('style-tie-break-data', CDI.suggestChannelStyle('data study') === 'data',
    CDI.suggestChannelStyle('data study'));
check('style-malformed', !threw(() => CDI.suggestChannelStyle(null)) &&
    CDI.suggestChannelStyle(null) === 'clean');

/* ----------------------------------------------- applyStyleSuggestions */
const ROWS = [
    { name: 'Empire Files', template_style: 'auto', description: 'history of Rome' },
    { name: 'Daily Brief', template_style: 'vintage', description: 'news' },
    { name: 'Note Book', description: 'study notes' },
    { name: 'Cinema', templateStyle: 'cinematic', description: 'biography' },
    'not-a-row'
];
const styled = CDI.applyStyleSuggestions(ROWS, 'default niche');
check('apply-auto-assigned', styled[0].template_style === 'vintage', json(styled[0]));
check('apply-manual-preserved', styled[1].template_style === 'vintage');
check('apply-manual-identity', styled[1] === ROWS[1]);
check('apply-unset-assigned', styled[2].template_style === 'paper', json(styled[2]));
check('apply-camel-manual-preserved', styled[3].templateStyle === 'cinematic');
check('apply-nondict-passthrough', styled[4] === 'not-a-row');
check('apply-pure-input-unchanged', ROWS[0].template_style === 'auto' && ROWS[2].template_style === undefined);
check('apply-malformed', same(CDI.applyStyleSuggestions(null, null), []) &&
    !threw(() => CDI.applyStyleSuggestions({}, 3)));

/* --------------------------------------------------------- normalizeDraft */
const camel = CDI.normalizeDraft({
    name: '  Rocket Lab  ', description: 'A channel about space',
    logoPrompt: 'round logo', bannerPrompt: 'wide banner', extra: 'dropped'
});
check('draft-camel-to-snake',
    camel.name === 'Rocket Lab' && camel.description === 'A channel about space' &&
    camel.logo_prompt === 'round logo' && camel.banner_prompt === 'wide banner', json(camel));
check('draft-extra-dropped', Object.keys(camel).sort().join(',') ===
    'banner_prompt,description,logo_prompt,name');
const snake = CDI.normalizeDraft({ logo_prompt: 'L', banner_prompt: 'B' });
check('draft-snake', snake.logo_prompt === 'L' && snake.banner_prompt === 'B');
const huge = 'x'.repeat(25000);
const boundedDraft = CDI.normalizeDraft({ name: 'n'.repeat(200), description: huge, logo_prompt: huge, banner_prompt: huge });
check('draft-bounded-name', boundedDraft.name.length === 120);
check('draft-bounded-text', boundedDraft.description.length === 20000 &&
    boundedDraft.logo_prompt.length === 20000 && boundedDraft.banner_prompt.length === 20000);
check('draft-empty', same(CDI.normalizeDraft(null),
    { name: '', description: '', logo_prompt: '', banner_prompt: '' }));
check('draft-malformed', !threw(() => CDI.normalizeDraft([])) &&
    CDI.normalizeDraft(7).name === '');

/* ------------------------------------------ normalizeManualDraft / keys */
const MANUAL = {
    names: [{ name: 'Alpha', why: 'first' }, { name: 'Beta', why: 'second' },
        { name: 'alpha', why: 'duplicate' }],
    best: 'Gamma',
    selected_name: 'Beta',
    draft: {
        name: ' Beta ', description: 'desc', logoPrompt: 'logo', bannerPrompt: 'banner'
    },
    generated_at: '2026-12-01T00:00:00Z',
    source: 'manual'
};
const manual = CDI.normalizeManualDraft(MANUAL);
check('manual-fields', same(Object.keys(manual).sort(),
    ['best', 'draft', 'generated_at', 'names', 'selected_name', 'source']), json(manual));
check('manual-best-first', manual.names[0].name === 'Gamma' && manual.names[0].why === 'Best pick',
    json(manual.names));
check('manual-dedupe', manual.names.length === 3 &&
    manual.names.map(n => n.name).join(',') === 'Gamma,Alpha,Beta', json(manual.names));
check('manual-best-and-selected', manual.best === 'Gamma' && manual.selected_name === 'Beta');
check('manual-draft-fields', manual.draft.name === 'Beta' && manual.draft.description === 'desc' &&
    manual.draft.logo_prompt === 'logo' && manual.draft.banner_prompt === 'banner', json(manual.draft));
check('manual-meta', manual.generated_at === '2026-12-01T00:00:00Z' && manual.source === 'manual');
const manualReorder = CDI.normalizeManualDraft({
    names: [{ name: 'Alpha', why: 'first' }, { name: 'gamma', why: 'kept' }], best: 'Gamma'
});
check('manual-best-moved-preserves-why', manualReorder.names[0].name === 'gamma' &&
    manualReorder.names[0].why === 'kept', json(manualReorder.names));
const manyNames = [];
for (let i = 0; i < 40; i++) manyNames.push({ name: 'n' + i, why: 'w'.repeat(25000) });
const manualBounded = CDI.normalizeManualDraft({
    names: manyNames, best: 'b'.repeat(120), selected_name: 's'.repeat(120),
    draft: { name: 'x'.repeat(200), description: 'd'.repeat(25000),
        logo_prompt: 'l'.repeat(25000), banner_prompt: 'n'.repeat(25000) }
});
check('manual-cap-30', manualBounded.names.length === 30 && manualBounded.names[0].name.length === 80);
check('manual-cap-text', manualBounded.best.length === 80 && manualBounded.selected_name.length === 80 &&
    manualBounded.draft.name.length === 80 && manualBounded.draft.description.length === 20000 &&
    manualBounded.draft.logo_prompt.length === 20000 && manualBounded.draft.banner_prompt.length === 20000 &&
    manualBounded.names[1].why.length === 500); /* [0] is BEST ("Best pick"); 500 matches Store */
check('manual-empty', same(CDI.normalizeManualDraft(null), {
    names: [], best: '', selected_name: '',
    draft: { name: '', description: '', logo_prompt: '', banner_prompt: '' },
    generated_at: '', source: ''
}));
check('manual-malformed', !threw(() => CDI.normalizeManualDraft([])) &&
    !threw(() => CDI.normalizeManualDraft(7)) && CDI.normalizeManualDraft(7).names.length === 0);
/* Parent/child key isolation: the manual state is keyed by parent::child. */
check('manual-key-shape', CDI.manualDraftKey('p1', 'c1') === 'p1::c1' &&
    CDI.manualDraftKey('p1', '') === 'p1::' && CDI.manualDraftKey('', 'c1') === '::c1');
check('manual-key-isolation', CDI.manualDraftKey('p1', 'c1') !== CDI.manualDraftKey('p1', 'c2') &&
    CDI.manualDraftKey('p1', 'c1') !== CDI.manualDraftKey('p2', 'c1'));
check('manual-key-malformed', !threw(() => CDI.manualDraftKey(null, undefined)) &&
    CDI.manualDraftKey(null, undefined) === '::');
const parentDraft = CDI.normalizeManualDraft(MANUAL);
const childDraft = CDI.normalizeManualDraft(MANUAL);
parentDraft.names[0].name = 'MUTATED';
parentDraft.draft.name = 'MUTATED';
check('manual-state-independent', childDraft.names[0].name === 'Gamma' &&
    childDraft.draft.name === 'Beta' && MANUAL.names[0].name === 'Alpha');

/* --------------------------------------------------------- normalizeNames */
const rawNames = [
    { name: '  Alpha ', why: ' first ' },
    { name: 'alpha', why: 'second' },
    { name: 'Beta', why: 'third' },
    null, '', { name: '' }
];
const normNames = CDI.normalizeNames(rawNames);
check('names-normalize-dedupe', normNames.length === 2 && normNames[0].name === 'Alpha' &&
    normNames[0].why === 'first' && normNames[1].name === 'Beta', json(normNames));
check('names-normalize-limit', CDI.normalizeNames(['a', 'b', 'c'], 2).length === 2);
check('names-normalize-bound', CDI.normalizeNames([{ name: 'q'.repeat(100), why: 'w'.repeat(500) }])[0]
    .name.length === 60);
check('names-normalize-malformed', same(CDI.normalizeNames(null), []) &&
    !threw(() => CDI.normalizeNames(5, 'x')));

/* ---------------------------------------------------------- toChannelBrand */
const brand = CDI.toChannelBrand({
    name: 'Café — Lab', description: 'desc', logoPrompt: 'logo', bannerPrompt: 'banner'
});
check('brand-fields', same(Object.keys(brand).sort(),
    ['banner', 'description', 'handleHint', 'logo', 'name']), json(brand));
check('brand-values', brand.name === 'Café — Lab' && brand.description === 'desc' &&
    brand.logo === 'logo' && brand.banner === 'banner' && brand.handleHint === '@CafeLab', json(brand));
check('brand-empty-handle', CDI.toChannelBrand({}).handleHint === '—');
check('brand-store-bounds', brand.name.length <= 120 && brand.description.length <= 20000 &&
    brand.logo.length <= 20000 && brand.banner.length <= 20000 && brand.handleHint.length <= 80);
check('brand-additive-only', CDI.toChannelBrand({}).rationale === undefined &&
    CDI.toChannelBrand({}).generatedBy === undefined);
check('brand-malformed', !threw(() => CDI.toChannelBrand(null)) &&
    CDI.toChannelBrand(null).handleHint === '—');

/* -------------------------------------------------------- splitCreateNames */
const split = CDI.splitCreateNames('Alpha', ['Beta', 'Gamma', 'alpha', 'Delta'], ['gamma'], 3);
check('split-first-then-next', same(split, ['Alpha', 'Beta', 'Delta']), json(split));
check('split-used-excluded', split.indexOf('Gamma') < 0);
check('split-case-insensitive', same(CDI.splitCreateNames('alpha', ['ALPHA', 'Beta'], [], 2),
    ['alpha', 'Beta']));
check('split-cap-10', CDI.splitCreateNames('a', 'bcdefghijklmnop'.split(''), [], 99).length === 10);
check('split-min-1', CDI.splitCreateNames('a', ['b'], [], 0).length === 1);
check('split-malformed', same(CDI.splitCreateNames(null, null, null, null), []) &&
    !threw(() => CDI.splitCreateNames({}, 3, 'x', 'y')));

/* ------------------------------------------------- no-throw across the API */
const nasty = [null, undefined, 0, -1, NaN, Infinity, '', 'text', true, false, [], [1, 2],
    { name: 1 }, () => {}, Symbol('x')];
['isChannelStyle', 'parseNames', 'withName', 'handleOf', 'persistedHandleOf', 'suggestChannelStyle',
    'applyStyleSuggestions', 'normalizeDraft', 'normalizeManualDraft', 'manualDraftKey',
    'normalizeNames', 'toChannelBrand', 'splitCreateNames'].forEach(fn => {
    let ok = true;
    for (const v of nasty) {
        try {
            CDI[fn](v);
            CDI[fn](v, v);
            CDI[fn](v, v, v, v);
        } catch (e) { ok = false; break; }
    }
    check('no-throw-' + fn, ok);
});

console.log('---\nPASS ' + pass + ' / FAIL ' + fail);
process.exit(fail ? 1 : 0);
