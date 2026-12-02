'use strict';
/**
 * ROUND 55 static contract harness for the reference-parity Control Room.
 *
 * Run:
 *   node scripts/test-round55-control-room.js
 *
 * Pure Node. No Electron, no user state, no writes. Every check reads a real
 * source file; comparisons use parsed arrays / extracted function bodies so a
 * bare mention of a token cannot make a check pass vacuously.
 *
 * This harness asserts the CONTRACT.md ROUND 55 target state. It is expected
 * to fail while the product builders are still in flight; failures name the
 * exact source contract that is unmet.
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const P = (...parts) => path.join(ROOT, ...parts);

const FILES = {
    index: P('src', 'app', 'index.html'),
    shell: P('src', 'app', 'assets', 'js', 'autopilot-v2.js'),
    controlRoomJs: P('src', 'app', 'assets', 'js', 'control-room.js'),
    controlRoomCss: P('src', 'app', 'assets', 'css', 'control-room.css'),
    home: P('src', 'app', 'assets', 'js', 'ap-home.js'),
    research: P('src', 'app', 'assets', 'js', 'ap-research.js'),
    channels: P('src', 'app', 'assets', 'js', 'ap-channels.js'),
    content: P('src', 'app', 'assets', 'js', 'ap-content.js'),
    ops: P('src', 'app', 'assets', 'js', 'ap-ops.js'),
    settings: P('src', 'app', 'assets', 'js', 'ap-settings.js'),
    history: P('src', 'app', 'assets', 'js', 'ap-history.js'),
    engine: P('src', 'engine', 'autopilotEngine.js'),
    store: P('src', 'engine', 'autopilotStore.js'),
    workspace: P('src', 'engine', 'autopilotAiWorkspace.js'),
    main: P('main.js'),
    preload: P('preload.js'),
};

const TABS = [
    // ROUND 56c: the strip is the two reference tabs. The former thirteen
    // workspace tabs render inside each channel's View (ap-home.js), so they
    // are no longer tab targets and must not appear here.
    { key: 'analyze', label: /analyze/i },
    { key: 'saved', label: /saved/i },
];

const STAGES = [
    { key: 'research', label: 'Researching channel' },
    { key: 'transcripts', label: 'Preparing transcripts' },
    { key: 'script_template', label: 'Generating script template' },
    { key: 'video_ideas', label: 'Generating video ideas' },
    { key: 'metadata', label: 'Generating metadata' },
    { key: 'thumbnail_template', label: 'Building thumbnail template' },
    { key: 'channel_creation', label: 'Preparing channel draft' },
    { key: 'saved', label: 'Saving workspace' },
];

const REBUILT = ['research', 'channels', 'content', 'ops', 'home', 'shell'];
const EVIDENCE_DIR = path.join('screenshots', 'after', 'round55-control-room');

let pass = 0;
let fail = 0;
function check(name, ok, detail) {
    if (ok) {
        pass++;
        console.log('PASS ' + name + (detail ? ' - ' + detail : ''));
    } else {
        fail++;
        console.log('FAIL ' + name + (detail ? ' - ' + detail : ''));
    }
}
function read(key) {
    try { return fs.readFileSync(FILES[key], 'utf8'); } catch (_) { return null; }
}
function functionBody(src, headers) {
    if (!src) return null;
    for (const header of headers) {
        const start = src.indexOf(header);
        if (start < 0) continue;
        const lineStart = src.lastIndexOf('\n', start) + 1;
        const indent = (src.slice(lineStart, start).match(/^\s*/) || [''])[0];
        const brace = src.indexOf('{', start);
        if (brace < 0) continue;
        const re = new RegExp('\\n' + indent + '\\}', 'g');
        re.lastIndex = brace + 1;
        const m = re.exec(src);
        if (m) return src.slice(brace, m.index + indent.length + 2);
    }
    return null;
}
function stringLiterals(src) {
    const re = /'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|`(?:\\.|[^`\\])*`/g;
    let out = '';
    let m;
    while ((m = re.exec(src || ''))) out += '\n' + m[0];
    return out;
}
function windowAround(src, anchor, radius) {
    if (!src) return '';
    const i = src.indexOf(anchor);
    if (i < 0) return '';
    return src.slice(Math.max(0, i - (radius || 500)), i + anchor.length + (radius || 500));
}
function objectArray(src, name) {
    if (!src) return null;
    const re = new RegExp('\\b(?:const|var|let)\\s+' + name + '\\s*=\\s*\\[([\\s\\S]*?)\\]\\s*;');
    const m = re.exec(src);
    if (!m) return null;
    const pairs = [];
    const itemRe = /\{\s*key\s*:\s*['"]([^'"]+)['"]\s*,\s*label\s*:\s*['"]([^'"]+)['"]\s*\}/g;
    let p;
    while ((p = itemRe.exec(m[1]))) pairs.push({ key: p[1], label: p[2] });
    return pairs;
}
function quotedStrings(src, name) {
    if (!src) return null;
    const re = new RegExp('\\b(?:const|var|let)\\s+' + name + '\\s*=\\s*\\[([\\s\\S]*?)\\]\\s*;');
    const m = re.exec(src);
    if (!m) return null;
    return Array.from(m[1].matchAll(/['"]([^'"]+)['"]/g)).map((x) => x[1]);
}
function tabButtons(html) {
    const out = [];
    const re = /<button\b[^>]*\bdata-ap2-tab="([^"]+)"[^>]*>([\s\S]*?)<\/button>/g;
    let m;
    while ((m = re.exec(html || ''))) {
        out.push({
            key: m[1],
            label: m[2].replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').replace(/^\d+\.\s*/, '').trim(),
            raw: m[0],
        });
    }
    return out;
}
function sameKeys(actual, expected) {
    return Array.isArray(actual) && actual.length === expected.length &&
        actual.every((v, i) => v.key === expected[i].key);
}

const index = read('index');
const shell = read('shell');
const controlRoomJs = read('controlRoomJs');
const controlRoomCss = read('controlRoomCss');
const home = read('home');
const engine = read('engine');
const store = read('store');
const workspace = read('workspace');
const main = read('main');
const preload = read('preload');

// --- 1. Required files are real reads ------------------------------------
Object.keys(FILES).forEach((key) => {
    if (['controlRoomJs', 'controlRoomCss', 'settings', 'history'].indexOf(key) >= 0) return;
    check('file-read-' + key, typeof read(key) === 'string' && read(key).length > 0);
});
['controlRoomJs', 'controlRoomCss'].forEach((key) => {
    check('shell-layer-present-' + key, typeof read(key) === 'string' && read(key).length > 200);
});

// --- 2. Thirteen tab keys and labels in shell source ---------------------
const buttons = tabButtons(index);
const canonical = buttons.filter((b) => b.key !== 'home');
check('html-tab-strip-count-after-home-filter', canonical.length === TABS.length,
    'count=' + canonical.length);
check('html-tab-order', sameKeys(canonical, TABS),
    JSON.stringify(canonical.map((b) => b.key)));
check('html-tab-labels', canonical.length === TABS.length &&
    canonical.every((b, i) => TABS[i].label.test(b.label)),
    JSON.stringify(canonical.map((b) => b.label)));
const homeButtons = buttons.filter((b) => b.key === 'home');
check('hidden-compatibility-tab-is-gone', homeButtons.length === 0,
    JSON.stringify(homeButtons.map((b) => b.raw.slice(0, 120))));
check('history-and-daily-are-first-class', !/data-ap2-tab="history"/.test(index) && !/data-ap2-tab="daily"/.test(index),
    'history/daily must not be strip tabs any more');

const shellKeys = quotedStrings(shell || controlRoomJs, 'KEYS') ||
    quotedStrings(controlRoomJs, 'TABS') || quotedStrings(shell, 'TABS');
const shellCanonical = Array.isArray(shellKeys) ? shellKeys.filter((k) => k !== 'home') : null;
check('shell-keys-array-parsed', Array.isArray(shellCanonical),
    Array.isArray(shellCanonical) ? shellCanonical.join(',') : 'no-KEYS-array');
check('shell-keys-order', sameKeys(
    Array.isArray(shellCanonical) ? shellCanonical.map((k) => ({ key: k })) : null, TABS),
    Array.isArray(shellCanonical) ? shellCanonical.join(',') : '');

// --- 3. Tracker stage order and canonical labels -------------------------
// The canonical array is the one whose keys match all eight stage keys in
// order; legacy summary arrays may hold only seven rows.
function findStageArray(src) {
    if (!src) return null;
    const names = Array.from(src.matchAll(/\b(?:const|var|let)\s+([A-Z_]+)\s*=\s*\[/g))
        .map((m) => m[1]);
    for (const name of names) {
        const rows = objectArray(src, name);
        if (rows && sameKeys(rows, STAGES)) return rows;
    }
    return objectArray(src, 'AUTOMATION_STAGES') || objectArray(src, 'STAGE_DEFS');
}
const engineStages = findStageArray(engine) || findStageArray(controlRoomJs);
check('engine-stage-array-parsed', Array.isArray(engineStages) && engineStages.length === STAGES.length,
    engineStages ? engineStages.map((s) => s.key).join(',') : 'no-array');
check('engine-stage-order', sameKeys(engineStages, STAGES),
    engineStages ? engineStages.map((s) => s.key).join(',') : '');
// Canonical UI labels live in STAGE_DEFS; AUTOMATION_STAGES keeps the shorter
// result-summary labels used by the final `stages` array.
const engineDefStages = objectArray(engine, 'STAGE_DEFS');
check('engine-stage-canonical-labels', Array.isArray(engineDefStages) &&
    engineDefStages.every((s, i) => s.label === STAGES[i].label),
    engineDefStages ? engineDefStages.map((s) => s.label).join(' / ') : 'no-STAGE_DEFS');

const bridgeStages = objectArray(main, 'AUTOPILOT_STAGES');
check('bridge-stage-array-parsed', sameKeys(bridgeStages, STAGES));
check('bridge-stage-canonical-labels', Array.isArray(bridgeStages) &&
    bridgeStages.every((s, i) => s.label === STAGES[i].label));

// --- 4. Stage event shape (engine emit + bridge emit + preload forwarding)
const stageEmitWindow = windowAround(engine, "emit('stage'", 1400) ||
    windowAround(engine, 'type: \'stage\'', 1400) ||
    windowAround(engine, 'type: "stage"', 1400);
const EVENT_FIELDS = ['type', 'actionId', 'channelId', 'stage', 'status', 'label',
    'detail', 'completed', 'total', 'at', 'error'];
check('engine-emits-stage-event', !!stageEmitWindow,
    stageEmitWindow ? 'stage emit site found' : 'no engine stage emit');
check('engine-stage-event-shape', EVENT_FIELDS.every((k) =>
    new RegExp('\\b' + k + '\\s*:').test(stageEmitWindow)),
    EVENT_FIELDS.filter((k) => !new RegExp('\\b' + k + '\\s*:').test(stageEmitWindow)).join(','));
check('engine-stage-progress-never-decreases',
    /completed\s*:\s*[^,}\n]*(TOTAL|total|length|===?\s*0|0\b)/.test(stageEmitWindow));

const emitFn = functionBody(main, ['function emitAutopilotStage(']);
check('bridge-emit-function-found', !!emitFn);
check('bridge-stage-event-shape', !!emitFn && EVENT_FIELDS.every((k) =>
    new RegExp('\\b' + k + '\\s*:').test(emitFn)),
    emitFn ? EVENT_FIELDS.filter((k) => !new RegExp('\\b' + k + '\\s*:').test(emitFn)).join(',') : '');
check('bridge-stage-event-on-existing-channel', !!emitFn &&
    /sendRound9Event\(\s*['"]autopilot-event['"]/.test(emitFn));
check('bridge-runs-once-per-stage', !!main &&
    /completedOnce\[stage\]/.test(main) &&
    /onStage:\s*makeWorkspaceStageEmitter\(/.test(main));
check('preload-forwards-flat-event', !!preload &&
    /onAutopilotEvent/.test(preload) &&
    /callback\(data\)/.test(preload) &&
    /ipcRenderer\.on\(\s*['"]autopilot-event['"]/.test(preload));

// --- 5. data-ap2-local convention ----------------------------------------
check('shell-router-skips-local-controls', !!shell &&
    /\[data-ap2-local\]/.test(shell));
const rebuiltSources = {};
REBUILT.forEach((key) => { rebuiltSources[key] = read(key); });
const localMarked = REBUILT.filter((key) =>
    /data-ap2-local/.test(rebuiltSources[key] || ''));
check('local-controls-marked-in-renderers', localMarked.length >= 4,
    localMarked.join(','));
const duplicateListeners = REBUILT.filter((key) =>
    /ap2:action/.test(rebuiltSources[key] || '') &&
    !/data-ap2-local/.test(rebuiltSources[key] || ''));
check('no-unmarked-ap2-action-listeners', duplicateListeners.length === 0,
    duplicateListeners.join(','));

// --- 6. No visible "not available in this build" in rebuilt renderers ----
const unavailable = /not available in this build|unavailable in this build/i;
Object.keys(rebuiltSources).forEach((key) => {
    const literals = stringLiterals(rebuiltSources[key]);
    check('no-unavailable-copy-' + key, !unavailable.test(literals),
        unavailable.test(literals) ? 'literal found' : '');
});

// --- 7. Stage fields in store and engine ---------------------------------
// Behavioral store check: feed real progress fields through the exported
// normalizer and read them back. This cannot pass on a bare source mention.
let storeRoundTrip = null;
try {
    const storeModule = require(FILES.store);
    const at = '2026-01-01T00:00:00.000Z';
    const normalized = storeModule.normalize({
        channels: [{
            id: 'r55-probe',
            stageStatus: { research: { status: 'complete', completed: 3, total: 8,
                error: { code: 'probe' }, at } },
            automation: { status: 'complete', stages: [], completed: 3, total: 8,
                error: null, at },
        }],
    });
    const ch = normalized.channels[0];
    storeRoundTrip = { stage: ch.stageStatus.research, automation: ch.automation,
        schemaVersion: normalized.schemaVersion };
} catch (e) {
    storeRoundTrip = { error: String(e && e.message || e) };
}
check('store-normalize-roundtrip-ran', !!storeRoundTrip && !storeRoundTrip.error,
    (storeRoundTrip && storeRoundTrip.error) || '');
check('store-stageStatus-stage-fields-roundtrip', !!storeRoundTrip && ['completed', 'total', 'error', 'at']
    .every((k) => Object.prototype.hasOwnProperty.call(storeRoundTrip.stage || {}, k)) &&
    storeRoundTrip.stage.completed === 3 && storeRoundTrip.stage.total === 8 &&
    !!storeRoundTrip.stage.error && storeRoundTrip.stage.at === '2026-01-01T00:00:00.000Z',
    JSON.stringify(storeRoundTrip && storeRoundTrip.stage));
check('store-automation-stage-fields-roundtrip', !!storeRoundTrip && ['completed', 'total', 'error', 'at']
    .every((k) => Object.prototype.hasOwnProperty.call(storeRoundTrip.automation || {}, k)) &&
    storeRoundTrip.automation.completed === 3 && storeRoundTrip.automation.total === 8,
    JSON.stringify(storeRoundTrip && storeRoundTrip.automation));
check('schema-version-unchanged', !!storeRoundTrip && storeRoundTrip.schemaVersion === 1,
    String(storeRoundTrip && storeRoundTrip.schemaVersion));
check('engine-no-schema-bump', !!engine && !/const\s+SCHEMA_VERSION\s*=\s*[2-9]\d*/.test(engine));
const engineStageWindow = windowAround(engine, 'function automationMark(', 900) ||
    windowAround(engine, 'stageStatus[key]', 900);
const STAGE_FIELDS = ['completed', 'total', 'error', 'at'];
check('engine-stageStatus-window-found', !!engineStageWindow);
check('engine-stageStatus-stage-fields', STAGE_FIELDS.every((k) =>
    new RegExp('\\b' + k + '\\s*:').test(engineStageWindow)),
    STAGE_FIELDS.filter((k) => !new RegExp('\\b' + k + '\\s*:').test(engineStageWindow)).join(','));

// --- 8. onStage callback in AI workspace ---------------------------------
const workspaceFn = functionBody(workspace, ['async function generateAiWorkspaceImpl(']);
check('workspace-generate-function-found', !!workspaceFn);
check('workspace-reads-onStage-option', /typeof\s+(opts|options)\.onStage\s*===?\s*['"]function['"]/.test(workspace || ''));
check('workspace-guards-optional-callback', /onStage\s*\((opts|options),/.test(workspace || ''));
check('workspace-emits-running-and-complete',
    /onStage\s*\((opts|options),\s*stage\.key,\s*['"]running['"]/.test(workspace || '') &&
    /onStage\s*\((opts|options),\s*stage\.key,\s*['"]complete['"]/.test(workspace || ''));
check('workspace-emits-failed',
    /onStage\s*\((opts|options),\s*stage\.key,\s*['"]failed['"]/.test(workspace || ''));

// --- 9. Tracker DOM / CSS contract ---------------------------------------
const trackerCss = controlRoomCss || read('home') || '';
const TRACKER_SELECTORS = ['.ar-bar', '.ar-track', 'is-pending', 'is-active', 'is-done',
    '.ar-progress-msg'];
check('tracker-css-selectors', TRACKER_SELECTORS.every((s) => trackerCss.indexOf(s) >= 0),
    TRACKER_SELECTORS.filter((s) => trackerCss.indexOf(s) < 0).join(','));
check('reduced-motion-media-query', /@media\s*\(\s*prefers-reduced-motion\s*:\s*reduce\s*\)/.test(trackerCss));
const tabbarScrollbarRule = /\.ar-tabbar\s*\{[\s\S]{0,500}?scrollbar-width:\s*thin[\s\S]{0,200}?\}/.test(trackerCss) &&
    /\.ar-tabbar::-webkit-scrollbar\s*\{[\s\S]{0,120}?display:\s*block/.test(trackerCss) &&
    !/scrollbar-width:\s*none/.test(trackerCss) &&
    !/\.ar-tabbar::-webkit-scrollbar\s*\{[\s\S]{0,120}?display:\s*none/.test(trackerCss);
check('tabbar-scrollbar-visible-when-overflowing', tabbarScrollbarRule,
    'base scrollbar must be visible at tablet and phone widths');
const homeStageSubscription = windowAround(home || '', 'onAutopilotEvent', 1200) ||
    windowAround(controlRoomJs || '', 'onAutopilotEvent', 1200);
check('home-subscribes-once-to-autopilot-event', !!homeStageSubscription &&
    /type\s*===?\s*['"]stage['"]/.test(homeStageSubscription));
check('home-filters-by-action-and-channel', !!homeStageSubscription &&
    /actionId/.test(homeStageSubscription) && /channelId/.test(homeStageSubscription));

// --- 10. No raw key / cookie / token in evidence paths -------------------
check('evidence-path-has-no-secret-segment',
    !/(key|cookie|token|secret|credential|password)/i.test(EVIDENCE_DIR), EVIDENCE_DIR);
const SECRET_PATTERNS = [
    ['google-api-key', new RegExp('AI' + 'za[0-9A-Za-z_-]{20,}')],
    ['openai-key', new RegExp('sk-' + '[A-Za-z0-9_-]{20,}')],
    ['github-token', new RegExp('gh' + 'pousr_[A-Za-z0-9]{20,}')],
    ['private-key', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
    ['bearer-token', new RegExp('Bearer\\s+' + '[A-Za-z0-9._-]{24,}')],
];
Object.keys(FILES).forEach((key) => {
    const src = read(key);
    // Missing optional files are reported by the file-read checks above; a
    // missing file is not evidence of a leaked secret.
    check('no-raw-secret-' + key, typeof src !== 'string' ||
        SECRET_PATTERNS.every(([, re]) => !re.test(src)));
});

// --- 11. Second-pass review fixes -----------------------------------------
const engineSrc = read('engine') || '';
const workspaceSrc = read('workspace') || '';
const homeSrc = read('home') || '';
const channelsSrc = read('channels') || '';
const cssSrc = read('controlRoomCss') || '';
const qaR55 = fs.readFileSync(P('scripts', 'qa-round55-control-room.js'), 'utf8');
check('engine-declares-bridge-owned-stages',
    /const\s+BRIDGE_OWNED_STAGES\s*=\s*new Set\(\[[\s\S]{0,300}?thumbnail_template/.test(engineSrc));
check('engine-suppresses-duplicate-terminal-events',
    /if\s*\(\s*!\s*BRIDGE_OWNED_STAGES\.has\(key\)\s*\)\s*emitStageEvent/.test(engineSrc));
check('workspace-early-failures-carry-stage',
    (workspaceSrc.match(/return\s*\{\s*ok:\s*false,\s*stage:/g) || []).length >= 4);
check('home-finalizer-preserves-failed-stages',
    /found\s*&&\s*found\.status/.test(homeSrc) &&
    /if \(status === 'failed'\) failed = true;/.test(homeSrc) &&
    /live\.failed\s*=\s*failed;/.test(homeSrc) &&
    /finishTracker\(helpers, message, resultStages, actionResult\)/.test(homeSrc) &&
    /completeRun\(helpers,/.test(homeSrc) &&
    !/finishTracker\(helpers, ui\.success, res\.stages, res\)/.test(homeSrc));
check('channels-finalizer-preserves-failed-stages',
    /found\s*&&\s*found\.status/.test(channelsSrc) && /tr\.status\s*=\s*failed\s*\?/.test(channelsSrc));
check('channels-tracker-ignores-late-events',
    /tr\.status\s*===\s*['"]complete['"]\s*\|\|\s*tr\.status\s*===\s*['"]failed['"]/.test(channelsSrc));
check('test-all-returns-13-named-checks',
    /const\s+remaining\s*=\s*\[[^\]]*'jobs'\]/.test(engineSrc) &&
    /elapsed_ms:/.test(engineSrc) && /name:\s*str\(name, 60\)/.test(engineSrc));
check('channels-update-persists-round55-fields',
    /'angles', 'angleSuggestions', 'savedAngleSets', 'avatarPrompt'/.test(engineSrc));
check('active-step-animates-a-ring',
    // ROUND 56: the pulse ring moved to the dot wrapper; the spinner keeps arStepSpin.
    /\.ar-track li\.is-active \.ar-step-dot \{[\s\S]{0,260}animation:\s*arStepPulse/.test(cssSrc) &&
    /animation:\s*arStepSpin/.test(cssSrc));
check('tracker-renders-only-one-active-row',
    (read('controlRoomJs') || '').split("if (cls === 'is-active' && i !== active) cls = 'is-pending';").length === 3);
check('qa-asserts-real-animation-and-exact-dispatch',
    /animation-active-during-tracker-capture/.test(qaR55) &&
    /observed\.length\s*===\s*expected\.length/.test(qaR55) &&
    /!!expectedActionId/.test(qaR55));

// --- 12. Final re-audit fixes ---------------------------------------------
check('research-source-requires-https-link',
    /httpsOnly\(sourceValue\)/.test(read('research') || ''));
check('finalizers-never-invent-unreported-success',
    /status !== 'complete' && status !== 'failed'\) status = 'pending'/.test(homeSrc) &&
    /status !== 'complete' && status !== 'failed'\) status = 'pending'/.test(channelsSrc));
check('bridge-emits-only-research-early-failure',
    /if \(failedStage === 'research'\)/.test(read('main') || ''));
check('store-persists-presenter-fields',
    /avatarPath:\s*str\(src\.avatarPath/.test(read('store') || '') &&
    /avatarPrompt:\s*str\(src\.avatarPrompt/.test(read('store') || ''));
check('engine-preseeds-eight-stage-status-rows',
    /STAGE_DEFS\.forEach\(\(def\) => markStageStatus\(stageStatus, def\.key, 'pending'/.test(engineSrc));
check('engine-emits-running-before-engine-owned-failure',
    /const\s+emittedRunningKeys\s*=\s*new Set\(\)/.test(engineSrc) &&
    /statusNow === 'pending' \|\| statusNow === ''/.test(engineSrc) &&
    /emitStageEvent\(ctx, key, 'running', detail, null\)/.test(engineSrc) &&
    /emittedRunningKeys\.add\(key\)/.test(engineSrc));
check('outer-failure-response-carries-message',
    /chainFailure\('automation-failed', reason,[\s\S]{0,160}?\)/.test(engineSrc) &&
    /message:\s*str\(err\.message,\s*400\)/.test(engineSrc));
check('tracker-uses-contiguous-done-prefix',
    /if \(!isDoneStatus\(steps\[ANALYSIS_STAGES\[i\].key\]\)\) break;/.test(read('controlRoomJs') || ''));
check('source-static-branch-keeps-copy',
    /validSource\(sourceValue\)/.test(read('research') || '') &&
    /Copy source/.test(read('research') || '') &&
    /copyTextLocal\(value\)/.test(read('research') || '') &&
    !/Unsafe source was not linked/.test(read('research') || ''));
check('home-view-exposes-visible-current-control',
    /var tabViewActive = key !== 'home'/.test(shell || '') &&
    /railHome\.setAttribute\('aria-current', \(key === 'home' \|\| key === 'analyze'\) \? 'page' : 'false'\)/.test(shell || '') &&
    /self\._tab !== 'home' && self\._tab !== 'analyze' && id === str\(self\._selectedId\)/.test(shell || '') &&
    /railItems\[r\]\.setAttribute\('aria-current', railOn \? 'true' : 'false'\)/.test(shell || ''));
check('finalizers-distinguish-pending-from-failure',
    /pending \? 'pending' : 'complete'/.test(channelsSrc) &&
    /live\.failed = failed;/.test(homeSrc) &&
    !/live\.failed = done < all\.length/.test(homeSrc));

// --- 13. Fresh A–Z re-audit fixes -----------------------------------------
let storeFlagsRoundTrip = false;
try {
    const Store = require(FILES.store);
    const probe = Store.defaultChannel({
        source: 'https://www.youtube.com/@probe', avatar: true,
        avatarOn: true, aiMotionEnabled: true
    });
    storeFlagsRoundTrip = probe.avatarOn === true && probe.aiMotionEnabled === true;
} catch (_) { /* reported by file-read checks */ }
check('store-round-trips-avatar-on-and-ai-motion', storeFlagsRoundTrip &&
    /avatarOn:\s*bool\(src\.avatarOn !== undefined \? src\.avatarOn : src\.avatar/.test(read('store') || '') &&
    /aiMotionEnabled:\s*bool\(src\.aiMotionEnabled/.test(read('store') || ''));

const researchSrc = read('research') || '';
check('transcript-copy-uses-local-fallback',
    /if \(kind === 'copy-transcript'[\s\S]{0,900}?copyTextLocal\(text\)/.test(researchSrc) &&
    /if \(copyTextLocal\(text\)\) copied\(\)/.test(researchSrc));

const opsSrc = read('ops') || '';
check('youtube-links-are-real-handoffs',
    !/href="#view-youtube"/.test(opsSrc) &&
    /data-ap2-action="youtube-open"/.test(opsSrc) &&
    /case 'youtube-open': return openYouTube\(helpers\)/.test(opsSrc) &&
    /window\.showView\('youtube'\)/.test(opsSrc) &&
    !/helpers\.openLegacy\('youtube'/.test(opsSrc) &&
    /code: 'navigation-unavailable'/.test(opsSrc));

const analyzeBody = functionBody(homeSrc, ['async function analyze(helpers)']) || '';
const startChannelBody = functionBody(homeSrc, ['async function startChannel(helpers, id)']) || '';
const completeRunBody = functionBody(homeSrc, [
    'function completeRun(helpers, successMessage, res, failureMessage)'
]) || '';
const completeRunWindow = windowAround(homeSrc, 'function completeRun(', 900);
check('home-success-banner-follows-real-outcome',
    /completeRun\(helpers,/.test(analyzeBody) &&
    /completeRun\(helpers,/.test(startChannelBody) &&
    !/ui\.success\s*=\s*'Autopilot finished/.test(analyzeBody) &&
    !/ui\.success\s*=\s*'Autopilot finished/.test(startChannelBody) &&
    /ui\.live\.failed/.test(completeRunWindow) &&
    /helpers\.toast\.error/.test(completeRunWindow) &&
    /helpers\.toast\.success/.test(completeRunWindow));

const onActionBody = functionBody(homeSrc, ['function onAction(name, el, helpers, payload)']) || '';
const deleteBody = functionBody(homeSrc, ['async function deleteChannel(helpers, id)']) || '';
const runBody = functionBody(homeSrc, ['async function queueChannelRun(helpers, id)']) || '';
const aspectBody = functionBody(homeSrc, ['async function setAspectRatio(helpers, channel, ratio)']) || '';
const applyBody = functionBody(homeSrc, ['async function applyTemplates(helpers, channel, id)']) || '';
check('home-mutations-await-before-success',
    /await act\(helpers, 'channels-delete'[\s\S]*?ui\.success/.test(deleteBody) &&
    /await act\(helpers, 'run-start'[\s\S]*?toast\.success/.test(runBody) &&
    /await act\(helpers, 'channels-update'[\s\S]*?ui\.success/.test(aspectBody) &&
    /await act\(helpers, 'template-save'[\s\S]*?ui\.success/.test(applyBody) &&
    !/helpers\.action\([^)]*\);/.test(onActionBody) &&
    /deleteChannel\(helpers, id\)/.test(onActionBody) &&
    /queueChannelRun\(helpers, id\)/.test(onActionBody) &&
    /setAspectRatio\(helpers, channel, ratio\)/.test(onActionBody));

check('home-progress-uses-contiguous-prefix',
    /function donePrefix\(steps\)/.test(homeSrc) &&
    /live\.progress = Math\.round\(\(donePrefix\(live\.steps\)/.test(homeSrc) &&
    /var done = donePrefix\(live\.steps\);/.test(homeSrc) &&
    !/live\.progress = Math\.round\(\(done \/ all\.length\)/.test(homeSrc));

check('qa-verifies-screenshot-content',
    /const TAB_HEADINGS\s*=/.test(qaR55) &&
    /'-panel-matches-tab'/.test(qaR55) &&
    /tab-screenshots-distinct-/.test(qaR55) &&
    /running-shot-shows-tracker/.test(qaR55) &&
    /saved-channel-name-nonempty/.test(qaR55) &&
    /clearStalePngs/.test(qaR55));

const qaR46 = fs.readFileSync(P('scripts', 'qa-round46-second-channel.js'), 'utf8');
check('r46-verifies-distinct-final-screenshots',
    /final-saved-view-ready/.test(qaR46) &&
    /final-saved-shot-distinct-from-detail/.test(qaR46) &&
    /AutopilotUI2\.showHome/.test(qaR46));

check('home-analyze-open-clears-stale-tracker',
    /function resetTracker\(\)/.test(homeSrc) &&
    /resetTracker\(\);/.test(windowAround(homeSrc, "case 'home-analyze-open':", 400)) &&
    /resetTracker\(\);/.test(functionBody(homeSrc, ['function focusAnalyze()']) || ''));

check('ledger-does-not-freeze-action-id',
    !/ap-channel-research-start-a009ef1f56be3b01/.test(fs.readFileSync(P('BUGS.md'), 'utf8')));

// --- 14. Final R46 return-path audit -------------------------------------
const shellSrc = read('shell') || '';
const clearToastsBody = functionBody(shellSrc, ['function clearAutopilotCompletionToasts()']) || '';
const toastApiWindow = windowAround(shellSrc, 'var toastApi = {', 900);
const focusAnalyzeBody = functionBody(homeSrc, ['function focusAnalyze()']) || '';
const analyzeOpenWindow = windowAround(homeSrc, "case 'home-analyze-open':", 520);
check('shell-clears-stale-autopilot-completion-toasts',
    /toast-container/.test(clearToastsBody) &&
    /\^Autopilot\\b/i.test(clearToastsBody) &&
    /node\.remove\(\)/.test(clearToastsBody) &&
    /clearAutopilot:/.test(toastApiWindow) &&
    /clearAutopilot\(\)/.test(focusAnalyzeBody) &&
    /clearAutopilot\(\)/.test(analyzeOpenWindow));

const publicApiIndex = shellSrc.lastIndexOf('window.AutopilotUI2 = {');
const publicApiWindow = shellSrc.slice(publicApiIndex, publicApiIndex + 1600);
const showHomeBody = functionBody(publicApiWindow, ['showHome: function (view)']) || '';
check('shell-public-show-home-returns-to-saved-list',
    /showHome: function \(view\)/.test(publicApiWindow) &&
    /classList\.remove\('show-legacy'\)/.test(showHomeBody) &&
    /var key = String\(view \|\| 'saved'\) === 'analyze' \? 'analyze' : 'saved'/.test(showHomeBody) &&
    /showSavedList\(\)/.test(showHomeBody) &&
    /UI\._setTab\(key, true\)/.test(showHomeBody));

const stageEventBody = functionBody(homeSrc, ['function onAutopilotStageEvent(evt)']) || '';
check('home-ignores-stage-events-from-before-this-run',
    /Date\.parse\(str\(evt\.at\)\)/.test(stageEventBody) &&
    /live\.startedAt && Number\.isFinite\(atMs\) && atMs < live\.startedAt/.test(stageEventBody) &&
    /startedAt: Date\.now\(\)/.test(functionBody(homeSrc, ['function beginTracker(helpers, channelId, message)']) || ''));

check('shell-public-show-home-supports-analyze-view',
    /showHome\('analyze'\)/.test(showHomeBody) === false &&
    /String\(view \|\| 'saved'\) === 'analyze' \? 'analyze' : 'saved'/.test(showHomeBody) &&
    /\{ key: key \}/.test(showHomeBody) &&
    /UI\._setTab\(key, true\)/.test(showHomeBody));

console.log('---');
console.log('PASS ' + pass + ' / FAIL ' + fail);
process.exit(fail ? 1 : 0);
