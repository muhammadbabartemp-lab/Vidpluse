/* ROUND 62 — static + VM contract gate for the Channel draft stage.
 * Plain Node, no dependencies. Exits non-zero on any failed check.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const P = (p) => path.join(ROOT, p);
let pass = 0;
let fail = 0;
function check(name, ok, detail) {
  if (ok) { pass++; console.log('PASS ' + name); }
  else { fail++; console.log('FAIL ' + name + (detail ? ' — ' + detail : '')); }
}
function read(p) { return fs.readFileSync(P(p), 'utf8'); }
function exists(p) { return fs.existsSync(P(p)); }

const FILES = [
  'src/app/assets/js/ap-home.js',
  'src/app/assets/js/channel-draft-intelligence.js',
  'src/engine/autopilotStore.js',
  'src/app/assets/css/channel-draft.css',
  'src/app/index.html',
  'scripts/test-channel-draft-intelligence.js',
  'scripts/test-channel-draft-store.js',
  'scripts/qa-channel-draft-ui.js'
];
FILES.forEach((f) => check('exists ' + f, exists(f)));

const home = read('src/app/assets/js/ap-home.js');
const cdi = read('src/app/assets/js/channel-draft-intelligence.js');
const css = read('src/app/assets/css/channel-draft.css');
const html = read('src/app/index.html');

// Includes and bounded render replacement
check('css-link-after-autopilot-home',
  html.indexOf('assets/css/autopilot-home.css') >= 0 &&
  html.indexOf('assets/css/channel-draft.css') > html.indexOf('assets/css/autopilot-home.css'));
check('module-script-before-ap-home',
  html.indexOf('assets/js/channel-draft-intelligence.js') >= 0 &&
  html.indexOf('assets/js/channel-draft-intelligence.js') < html.indexOf('assets/js/ap-home.js'));
check('secChannel-calls-cdWorkspace', /var secChannel = '<section class="ah-card ah-sec ah-sec-channel" data-ah-sec="channel" data-channel="[\s\S]{0,80}cdWorkspace\(esc, channel, cid\)/.test(home));
check('cd-workspace-wrapper', home.indexOf("'<div class=\"cd-workspace\">' +") >= 0);
check('cd-helpers-present', ['function cdState(', 'function cdBrandPatch(', 'function cdWorkspace(',
  'async function cdSuggest(', 'async function cdWriteStep(', 'async function cdWriteAll(',
  'async function cdCreate('].every((x) => home.indexOf(x) >= 0));
// The UI preview and the stored hint must show the exact handle that the
// engine persists. handleOf is display-only and does not apply the 31-char cap.
check('cd-handle-preview-uses-persisted-helper',
  home.indexOf('CDI.persistedHandleOf(st.selectedName || st.draft.name)') >= 0 &&
  home.indexOf('CDI.persistedHandleOf(name)).slice(0, 80)') >= 0);
['cd-field-save', 'cd-name-count', 'cd-how-many', 'cd-style-save', 'cd-style-reset',
  'cd-suggest', 'cd-name-pick', 'cd-auto-pick',
  'cd-write', 'cd-write-all', 'cd-copy', 'cd-clear', 'cd-prompt-input', 'cd-prompt-save',
  'cd-prompt-reset', 'cd-create', 'cd-child-select', 'cd-child-all', 'cd-child-none',
  'cd-child-confirm', 'cd-child-open', 'cd-child-delete', 'cd-child-delete-selected'].forEach((a) => {
    check('action-case ' + a, home.indexOf("case '" + a + "':") >= 0);
  });
check('cd-local-input-binding', home.indexOf('cdStage.dataset.cdBound') >= 0 && home.indexOf('data-cd-prompt') >= 0);
// Regressions found in the real Electron probe: the generic shell payload
// calls the field attribute `cdField`, and two panels render a detail view.
check('cd-field-save-accepts-cdField', home.indexOf('payload.field || payload.cdField') >= 0 &&
  home.indexOf('el.dataset.field || el.dataset.cdField') >= 0);
check('cd-prompt-save-scoped-to-panel', home.indexOf("el.closest('.ah-sec-channel')") >= 0 &&
  home.indexOf("(cdScope || document).querySelectorAll('[data-cd-prompt]')") >= 0);
check('cd-save-failure-shown-in-stage', home.indexOf("ui.cd[cid].error = 'Could not save the Channel draft.'") >= 0);
check('cd-generate-failure-shown-in-stage', home.indexOf('ui.cd[str(ui.selectedId)].error = message') >= 0);
// Stage 8 regression: the shared num(v,d) helper ignores its bound arguments,
// and `templateStyle` is not in channels-update's allow-list.
check('cd-num-clamps-ipc-payloads', home.indexOf('function cdNum(') >= 0 &&
  home.indexOf('cdNum(st.nameCount, 10, 3, 30)') >= 0 &&
  home.indexOf('cdNum(st.howMany, 1, 1, 10)') >= 0);
// A visual style goes to brand.templateStyle; brand.styleId remains the
// donor channel id consumed by autopilotEngine.brandGenerate().
check('cd-style-persists-through-brand', home.indexOf('cdStyleSt.templateStyle = nextStyle') >= 0 &&
  home.indexOf('templateStyle: str(st.templateStyle).slice(0, 80)') >= 0 &&
  home.indexOf('cdStyleSt.styleId = nextStyle') < 0);
check('cd-child-confirm-uses-selected', home.indexOf("patch: { selected: true }") >= 0 &&
  home.indexOf("patch: { auto: true }") < 0);
const engineSrc = read('src/engine/autopilotEngine.js');
const storeSrc = read('src/engine/autopilotStore.js');
check('engine-allows-child-selected', engineSrc.indexOf("'selected', 'status'") >= 0 &&
  engineSrc.indexOf("channel.selected = bool(patch[key], true)") >= 0);
check('store-persists-brand-template-style', storeSrc.indexOf('templateStyle: str(brand.templateStyle, 80)') >= 0);
check('cd-create-cleanup-checked', home.indexOf('var clearRes = await act(helpers,') >= 0 &&
  home.indexOf('if (!ok(clearRes)) {') >= 0);
check('cd-binds-all-stage-copies', home.indexOf("root.querySelectorAll('.ah-sec-channel')") >= 0);
check('cd-prompts-threaded-into-write-all', home.indexOf('cdWriteStep(helpers, cid, step, el, keepBusy)') >= 0 &&
  home.indexOf('cdWriteAll(helpers, cdAutoCid, el)') >= 0 &&
  home.indexOf("cdWriteStep(helpers, cid, step, el, 'all')") >= 0 &&
  home.indexOf('promptOpts = cdPromptOpts(cid, channelFromUi(), promptKey, el)') >= 0 &&
  home.indexOf("'brand_description'") >= 0);
check('cd-ignores-prompt-placeholder-rows', cdi.indexOf('PLACEHOLDER') >= 0 &&
  cdi.indexOf('return PLACEHOLDER.test(out) ? \'\' : out;') >= 0);
check('cd-write-all-keeps-busy-between-steps',
  home.indexOf('st.busy = keepBusy || step;') >= 0 &&
  home.indexOf("st.busy = keepBusy || '';") >= 0);
check('cd-create-sends-template-style',
  home.indexOf('The chosen visual style must reach the created children') >= 0 &&
  home.indexOf('templateStyle: str(st.templateStyle).slice(0, 80)') >= 0);
check('engine-brand-create-uses-picked-style',
  engineSrc.indexOf('const STYLE_WORDS =') >= 0 &&
  engineSrc.indexOf('templateStyle: styleFor(name)') >= 0);
check('store-keeps-per-row-name-style',
  storeSrc.indexOf('entry.template_style = rowStyle;') >= 0);

// No regression markers lost from the other stages
['r59ResearchBody(', 'trTranscriptsSection(', 'ideaStudioMarkup(', 'ttWorkspace('].forEach((marker) => {
  check('other-stage-marker ' + marker, home.indexOf(marker) >= 0);
});

// Pure module stays pure
['require(', 'fetch(', 'localStorage', 'XMLHttpRequest', 'http://', 'https://'].forEach((bad) => {
  check('pure-module-no ' + bad, cdi.indexOf(bad) < 0);
});

// Scoped CSS
let opens = 0, closes = 0;
for (const ch of css) { if (ch === '{') opens++; else if (ch === '}') closes++; }
check('css-braces-balanced', opens === closes, opens + '/' + closes);
const scoped = css.split(/\r?\n/).filter((line) => line.indexOf('.cd-') >= 0);
const badScope = scoped.filter((line) => !/^\s*#ap2-root \.ah-sec-channel \.cd-/.test(line));
check('css-all-cd-rules-scoped', badScope.length === 0, badScope.slice(0, 2).join(' | '));

async function vmSmoke() {
  const window = {};
  const document = {
    getElementById: () => null,
    querySelector: () => null,
    querySelectorAll: () => [],
    createElement: () => ({ style: {}, select() {}, remove() {} }),
    body: { appendChild() {} }
  };
  const navigator = {};
  const ctx = { window, document, navigator, console, setTimeout, clearTimeout, Promise,
    Date, Math, JSON, String, Number, Array, Object, RegExp, isFinite, parseInt, parseFloat };
  vm.createContext(ctx);
  vm.runInContext(read('src/app/assets/js/channel-draft-intelligence.js'), ctx);
  vm.runInContext(home, ctx);

  const state = { channels: [{
    id: 'c1', name: 'Test Channel', source: '@test',
    research: [{ videos: [{ title: 'Video 1' }], topics: ['Topic 1'] }],
    brand: {
      name: 'Alpha', best: 'Alpha', names: [{ name: 'Alpha', why: 'Short and clear' }],
      draft: { name: 'Alpha', description: 'About', logo_prompt: 'Logo', banner_prompt: 'Banner' },
      auto: { names: [{ name: 'Auto Alpha', why: 'Best pick' }], selected_name: 'Auto Alpha',
        draft: { description: 'Auto about', logo_prompt: 'Auto logo', banner_prompt: 'Auto banner' } }
    },
    children: [{ id: 'k1', name: 'Child One', brand: { description: 'Child about' } }],
    prompts: {}, voiceMode: 'automatic', schedule: { videosPerDay: 1 }, visualMode: 'web',
    createdAt: '2026-01-01T00:00:00Z'
  }] };
  const captured = [];
  let refreshes = 0;
  const helpers = {
    state: () => state,
    action: async (name, payload) => {
      captured.push({ name, payload });
      // Realistic name-generation response so parseNames/applyStyleSuggestions
      // have rows to work on, exactly as the engine bridge returns them.
      if (name === 'brand-generate' && payload.step === 'name') {
        return { ok: true, state,
          names: [{ name: 'Alpha', why: 'Short' }, { name: 'Beta', why: 'Clear' }],
          best: 'Alpha', text: 'NAME: Alpha | WHY: Short\nBEST: Alpha' };
      }
      return { ok: true, state };
    },
    refresh: () => { refreshes++; },
    toast: { success() {}, error() {}, info() {} }
  };
  const api = window.AP2.home;
  api.openDetail('c1');
  await api.onAction('home-detail-section', null, helpers, { key: 'channel' });
  const markup = api.renderView('saved', state, helpers);
  check('vm-stage-markup', markup.indexOf('data-ah-sec="channel"') >= 0 && markup.indexOf('cd-workspace') >= 0);
  check('vm-stage-active', markup.indexOf('data-ah-sec="channel" hidden') < 0);
  check('vm-other-stage-hidden', markup.indexOf('data-ah-sec="research" hidden') >= 0);
  check('vm-auto-card', markup.indexOf('Automatic channel draft') >= 0 && markup.indexOf('cd-auto') >= 0);
  check('vm-name-and-prompt-cards', markup.indexOf('cd-name') >= 0 && markup.indexOf('cd-prompt-box') >= 0 && markup.indexOf('cd-children') >= 0);

  captured.length = 0;
  await api.onAction('cd-name-pick', null, helpers, { name: 'Alpha' });
  check('vm-name-pick-persists', captured.length === 1 && captured[0].name === 'channels-update' &&
    captured[0].payload.patch.brand && captured[0].payload.patch.brand.selectedName === 'Alpha',
    JSON.stringify(captured).slice(0, 300));

  captured.length = 0;
  await api.onAction('cd-style-save', null, helpers, { value: 'vintage' });
  check('vm-style-save-persists', captured.some((c) => c.name === 'channels-update' &&
    c.payload.patch.brand && c.payload.patch.brand.templateStyle === 'vintage' &&
    c.payload.patch.brand.styleId !== 'vintage'),
    JSON.stringify(captured).slice(0, 300));

  captured.length = 0;
  await api.onAction('cd-prompt-input', { value: 'CUSTOM PROMPT', dataset: { cdPrompt: 'brand_names' } }, helpers, {});
  await api.onAction('cd-prompt-save', null, helpers, { key: 'brand_names' });
  check('vm-prompt-save-persists', captured.some((c) => c.name === 'channels-update' &&
    c.payload.patch.prompts && c.payload.patch.prompts.brand_names === 'CUSTOM PROMPT'));

  captured.length = 0;
  const fieldEl = { value: 'Typed description', dataset: { cdField: 'description' } };
  await api.onAction('cd-field-save', fieldEl, helpers, { cdField: 'description' });
  check('vm-field-save-from-cdField', captured.some((c) => c.name === 'channels-update' &&
    c.payload.patch.brand && c.payload.patch.brand.draft.description === 'Typed description'),
    JSON.stringify(captured).slice(0, 300));

  captured.length = 0;
  const scopePrompt = { getAttribute: () => 'brand_names', value: 'SCOPE PROMPT' };
  const scopeEl = { dataset: { key: 'brand_names' },
    closest: () => ({ querySelectorAll: () => [scopePrompt] }) };
  await api.onAction('cd-prompt-save', scopeEl, helpers, { key: 'brand_names' });
  check('vm-prompt-save-uses-clicked-panel', captured.some((c) => c.name === 'channels-update' &&
    c.payload.patch.prompts && c.payload.patch.prompts.brand_names === 'SCOPE PROMPT'),
    JSON.stringify(captured).slice(0, 300));

  // Bug 3: a deliberately emptied prompt must save as an empty string.
  captured.length = 0;
  await api.onAction('cd-prompt-input', { value: '', dataset: { cdPrompt: 'brand_logo' } }, helpers, {});
  await api.onAction('cd-prompt-save', null, helpers, { key: 'brand_logo' });
  check('vm-empty-prompt-saves', captured.some((c) => c.name === 'channels-update' &&
    c.payload.patch.prompts && Object.prototype.hasOwnProperty.call(c.payload.patch.prompts, 'brand_logo') &&
    c.payload.patch.prompts.brand_logo === ''),
    JSON.stringify(captured).slice(0, 300));

  // Reload simulation: a different channel id forces a fresh cdState() that
  // reads only the saved channel prompts (no leftover local UI state).
  const emptyState = { channels: [Object.assign({}, state.channels[0], {
    id: 'c2', name: 'Empty Prompt Channel', prompts: { brand_logo: '' }
  })] };
  api.openDetail('c2');
  const emptyMarkup = api.renderView('saved', emptyState, helpers);
  const emptyBox = emptyMarkup.match(/data-cd-prompt="brand_logo"[^>]*>([\s\S]*?)<\/textarea>/);
  check('vm-empty-prompt-renders-empty', !!emptyBox && emptyBox[1] === '',
    emptyBox ? JSON.stringify(emptyBox[1]) : 'no brand_logo textarea');
  captured.length = 0;
  await api.onAction('cd-write', null, helpers, { step: 'logo' });
  const logoGen = captured.find((c) => c.name === 'brand-generate' && c.payload.step === 'logo');
  check('vm-empty-prompt-passed-as-custom', !!logoGen && logoGen.payload.prompt === '' &&
    logoGen.payload.custom === true, JSON.stringify(logoGen && logoGen.payload));
  api.openDetail('c1');

  // Bug 2: style helpers must be reached from the product path, not merely
  // exported. Spy on the live CDI object used by ap-home's cdEngine().
  const cdiApi = window.ChannelDraftIntelligence;
  const realApply = cdiApi.applyStyleSuggestions;
  const realSuggest = cdiApi.suggestChannelStyle;
  let applyCalls = 0, suggestCalls = 0;
  cdiApi.applyStyleSuggestions = function (rows, niche) { applyCalls++; return realApply(rows, niche); };
  cdiApi.suggestChannelStyle = function (text) { suggestCalls++; return realSuggest(text); };

  captured.length = 0;
  await api.onAction('cd-name-count', { value: '7', dataset: {} }, helpers, {});
  await api.onAction('cd-suggest', null, helpers, {});
  check('vm-suggest-uses-count', captured.some((c) => c.name === 'brand-generate' &&
    c.payload.step === 'name' && c.payload.count === 7));
  const styledMarkup = api.renderView('saved', state, helpers);
  check('vm-style-exports-reachable', applyCalls > 0 && suggestCalls > 0,
    'apply=' + applyCalls + ' suggest=' + suggestCalls);
  check('vm-suggestion-row-style-label', styledMarkup.indexOf('cd-style-tag') >= 0 &&
    styledMarkup.indexOf('Style:') >= 0);
  check('vm-suggested-style-label', styledMarkup.indexOf('Suggested style:') >= 0);
  cdiApi.applyStyleSuggestions = realApply;
  cdiApi.suggestChannelStyle = realSuggest;

  // The preview must show the exact capped handle the engine persists, while
  // preserving the display-only em dash when no Latin characters survive.
  const longName = 'X'.repeat(40);
  captured.length = 0;
  await api.onAction('cd-name-pick', null, helpers, { name: longName });
  const longPick = captured.find((c) => c.name === 'channels-update');
  const longMarkup = api.renderView('saved', state, helpers);
  check('vm-handle-preview-is-persisted-and-capped',
    !!longPick && longPick.payload.patch.brand.handleHint === cdiApi.persistedHandleOf(longName) &&
    longMarkup.indexOf('Handle preview: <strong>@' + 'X'.repeat(30) + '</strong>') >= 0,
    JSON.stringify(longPick && longPick.payload.patch.brand.handleHint));
  captured.length = 0;
  await api.onAction('cd-name-pick', null, helpers, { name: '日本' });
  const nonLatinPick = captured.find((c) => c.name === 'channels-update');
  const nonLatinMarkup = api.renderView('saved', state, helpers);
  check('vm-non-latin-handle-preview-keeps-display-sentinel',
    !!nonLatinPick && nonLatinPick.payload.patch.brand.handleHint === '' &&
    nonLatinMarkup.indexOf('Handle preview: <strong>—</strong>') >= 0,
    JSON.stringify(nonLatinPick && nonLatinPick.payload.patch.brand.handleHint));
  // Restore the shared fixture name so later create assertions still target Alpha.
  await api.onAction('cd-name-pick', null, helpers, { name: 'Alpha' });

  captured.length = 0;
  await api.onAction('cd-write', null, helpers, { step: 'logo' });
  check('vm-write-logo', captured.some((c) => c.name === 'brand-generate' && c.payload.step === 'logo'));

  captured.length = 0;
  await api.onAction('cd-create', null, helpers, {});
  const creation = captured.find((c) => c.name === 'brand-create');
  check('vm-create-drafts', !!creation && creation.payload.names.indexOf('Alpha') >= 0 &&
    creation.payload.howMany === 1);
  check('vm-create-carries-template-style',
    !!creation && typeof creation.payload.templateStyle === 'string' &&
    creation.payload.templateStyle.length > 0 &&
    creation.payload.templateStyle === creation.payload.templateStyle.trim(),
    creation ? JSON.stringify({ templateStyle: creation.payload.templateStyle, styleId: creation.payload.styleId }) : 'no payload');

  captured.length = 0;
  await api.onAction('cd-child-select', null, helpers, { id: 'k1' });
  check('vm-child-select-local', captured.length === 0 && refreshes > 0);
  captured.length = 0;
  await api.onAction('cd-child-confirm', null, helpers, {});
  check('vm-child-confirm-uses-selected', captured.length === 1 &&
    captured[0].name === 'channels-update' && captured[0].payload.id === 'k1' &&
    captured[0].payload.patch.selected === true && !('auto' in captured[0].payload.patch),
    JSON.stringify(captured).slice(0, 300));
  captured.length = 0;
  await api.onAction('cd-child-delete', null, helpers, { id: 'k1' });
  check('vm-child-delete-first-click-confirms', captured.length === 0);
  await api.onAction('cd-child-delete', null, helpers, { id: 'k1' });
  check('vm-child-delete-second-click-dispatches', captured.length === 1 && captured[0].name === 'channels-delete');

  const failState = { channels: state.channels.map((c) => Object.assign({}, c)) };
  const failHelpers = {
    state: () => failState,
    action: async () => ({ ok: false, code: 'forced-failure' }),
    refresh: () => {},
    toast: { success() {}, error() {}, info() {} }
  };
  await api.onAction('cd-clear', null, failHelpers, {});
  const failureMarkup = api.renderView('saved', failState, failHelpers);
  check('vm-failure-no-success', failureMarkup.indexOf('Could not save the Channel draft.') >= 0 &&
    failureMarkup.indexOf('Channel draft cleared.') < 0);
  check('vm-failure-inline-in-stage', failureMarkup.indexOf('class="cd-error"') >= 0 &&
    failureMarkup.indexOf('Could not save the Channel draft.') >= 0);

  const genFailHelpers = {
    state: () => failState,
    action: async (name) => (name === 'brand-generate'
      ? { ok: false, code: 'gen-failed' } : { ok: true, state: failState }),
    refresh: () => {},
    toast: { success() {}, error() {}, info() {} }
  };
  await api.onAction('cd-suggest', null, genFailHelpers, {});
  const genFailMarkup = api.renderView('saved', failState, genFailHelpers);
  check('vm-generate-failure-inline', genFailMarkup.indexOf('class="cd-error"') >= 0 &&
    genFailMarkup.indexOf('Could not suggest channel names') >= 0);

  // Bug 4: the engine's typed detail must survive cdFail instead of being
  // replaced by the generic "Could not create..." prefix alone.
  const createFailHelpers = {
    state: () => failState,
    action: async (name) => (name === 'brand-create'
      ? { ok: false, code: 'not-enough-names',
          message: 'Only 0 unused name(s) available. Generate more names first.' }
      : { ok: true, state: failState }),
    refresh: () => {},
    toast: { success() {}, error() {}, info() {} }
  };
  // Seed a name: the earlier successful Create cleared the pool.
  await api.onAction('cd-field-save', { value: 'Zulu', dataset: { cdField: 'name' } }, helpers, { cdField: 'name' });
  api.openDetail('c1');
  await api.onAction('cd-create', null, createFailHelpers, {});
  const createFailMarkup = api.renderView('saved', failState, createFailHelpers);
  check('vm-create-error-surfaces-engine-detail',
    createFailMarkup.indexOf('Only 0 unused name(s) available') >= 0 &&
    createFailMarkup.indexOf('not-enough-names') >= 0,
    createFailMarkup.slice(createFailMarkup.indexOf('cd-error'), createFailMarkup.indexOf('cd-error') + 200));

  // The only mutation after a successful brand-create is the draft-clearing
  // write. A failure there must not claim the draft was cleared. Seed a name
  // first: the earlier successful Create deliberately cleared the pool.
  await api.onAction('cd-field-save', { value: 'Zulu', dataset: { cdField: 'name' } }, helpers, { cdField: 'name' });
  const cleanFailHelpers = {
    state: () => failState,
    action: async (name) => (name === 'channels-update'
      ? { ok: false, code: 'clear-failed' } : { ok: true, state: failState }),
    refresh: () => {},
    toast: { success() {}, error() {}, info() {} }
  };
  await api.onAction('cd-create', null, cleanFailHelpers, {});
  const cleanFailMarkup = api.renderView('saved', failState, cleanFailHelpers);
  check('vm-create-cleanup-failure-no-success', cleanFailMarkup.indexOf('Draft cleared for the next run') < 0 &&
    cleanFailMarkup.indexOf('Channels created but the draft could not be cleared') >= 0,
    cleanFailMarkup.slice(cleanFailMarkup.indexOf('cd-error') - 80, cleanFailMarkup.indexOf('cd-error') + 180));
}

function gate(script, pattern) {
  try {
    const out = execFileSync(process.execPath, [P(script)], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    check('gate ' + path.basename(script), pattern.test(out), out.trim().split(/\r?\n/).pop());
  } catch (err) {
    check('gate ' + path.basename(script), false, String((err.stdout || err.message || '')).trim().split(/\r?\n/).pop());
  }
}

(async () => {
  await vmSmoke();
  gate('scripts/test-channel-draft-intelligence.js', /PASS\s+\d+\s*\/\s*FAIL\s+0/);
  gate('scripts/test-channel-draft-store.js', /PASS\s+\d+\s*\/\s*FAIL\s+0/);
  console.log('---');
  console.log('R62 static: ' + pass + '/' + (pass + fail));
  process.exitCode = fail ? 1 : 0;
})().catch((err) => {
  console.error('FAIL vm-smoke-exception — ' + (err && err.stack ? err.stack : err));
  process.exitCode = 1;
});
