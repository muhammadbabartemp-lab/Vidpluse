'use strict';
/**
 * ROUND 45 static contract harness for one-click Autopilot Research/Start.
 *
 * Run:
 *   node scripts/test-autopilot-one-click.js
 *
 * Pure Node: reads source text only. It never launches Electron, never reads
 * real user state and never writes a file. The real-app evidence is produced
 * by scripts/qa-round45-one-click.js.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const FILES = {
    engine: path.join(ROOT, 'src', 'engine', 'autopilotEngine.js'),
    store: path.join(ROOT, 'src', 'engine', 'autopilotStore.js'),
    ui: path.join(ROOT, 'src', 'app', 'assets', 'js', 'ap-home.js'),
    generator: path.join(ROOT, 'src', 'engine', 'autopilotContentGenerator.js'),
};
const STAGES = [
    'research', 'transcripts', 'script_template', 'video_ideas', 'metadata',
    'thumbnail_template', 'channel_creation', 'saved',
];
const PLACEHOLDERS = ['topic', 'audience', 'hook', 'cta'];
const MANUAL_ACTIONS = [
    'channels-add', 'channels-research', 'angles-suggest', 'niche-pick',
    'ideas-generate', 'template-save', 'metadata-save', 'thumbnails-save',
];

let pass = 0;
let fail = 0;
function check(name, ok, detail) {
    if (ok) {
        pass++;
        console.log('PASS ' + name + (detail ? ' — ' + detail : ''));
    } else {
        fail++;
        console.log('FAIL ' + name + (detail ? ' — ' + detail : ''));
    }
}
function read(key) {
    try { return fs.readFileSync(FILES[key], 'utf8'); } catch (_) { return null; }
}
/** Index of a quoted action/stage token, starting at `from`. */
function quoted(src, token, from) {
    if (!src) return -1;
    const re = new RegExp("['\"]" + token + "['\"]", 'g');
    re.lastIndex = from || 0;
    const m = re.exec(src);
    return m ? m.index : -1;
}
/** Body of a top-level function accepting several possible header spellings. */
function functionBody(src, headers) {
    if (!src) return null;
    for (const header of headers) {
        const start = src.indexOf(header);
        if (start < 0) continue;
        const indent = (src.slice(src.lastIndexOf('\n', start) + 1, start).match(/^\s*/) || [''])[0];
        const brace = src.indexOf('{', start);
        if (brace < 0) continue;
        const re = new RegExp('\\n' + indent + '\\}', 'g');
        re.lastIndex = brace + 1;
        const m = re.exec(src);
        if (m) return src.slice(brace, m.index + indent.length + 2);
    }
    return null;
}
/** Only braces inside string literals count as prompt placeholders. */
function stringLiterals(src) {
    const re = /'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|`(?:\\.|[^`\\])*`/g;
    let out = '';
    let m;
    while ((m = re.exec(src))) out += '\n' + m[0];
    return out;
}

const engine = read('engine');
const store = read('store');
const ui = read('ui');
const generator = read('generator');

// --- Actions -------------------------------------------------------------
check('engine-file-read', !!engine);
check('engine-action-channel-research-start', quoted(engine, 'channel-research-start') >= 0);
check('engine-action-research-start', quoted(engine, 'research-start') >= 0);

// --- Stage order ---------------------------------------------------------
let cursor = 0;
const stagePositions = STAGES.map((stage) => {
    const idx = quoted(engine, stage, cursor);
    if (idx >= 0) cursor = idx + stage.length + 2;
    return idx;
});
check('stage-order-strings', stagePositions.every((i) => i >= 0),
    stagePositions.map((i, n) => STAGES[n] + '=' + i).join(' '));
check('stage-order-has-eight-canonical-stages', STAGES.length === 8 &&
    stagePositions.every((i) => i >= 0), 'count=' + STAGES.length);

// --- Persisted state shape ----------------------------------------------
const defaultChannel = functionBody(store, ['function defaultChannel(']);
check('store-default-channel-found', !!defaultChannel);
check('persisted-automation', !!defaultChannel && /\bautomation\s*:/.test(defaultChannel));
check('persisted-automation-stages', !!defaultChannel && /\bstages\s*:/.test(defaultChannel));
check('persisted-stageStatus', !!defaultChannel && /\bstageStatus\s*:/.test(defaultChannel));
check('schema-version-unchanged', !!store && /const\s+SCHEMA_VERSION\s*=\s*1\s*;/.test(store));
check('engine-schema-version-not-bumped', !!engine && !/const\s+SCHEMA_VERSION\s*=\s*[2-9]\d*/.test(engine));

// --- UI one-click path ---------------------------------------------------
const analyzeBody = functionBody(ui, [
    'async function analyze(', 'function analyze(', 'const analyze = async', 'let analyze = async',
]);
check('ui-file-read', !!ui);
check('ui-analyze-calls-channel-research-start', !!ui && quoted(ui, 'channel-research-start') >= 0);
check('ui-analyze-function-found', !!analyzeBody);
check('ui-analyze-single-one-click-call', !!analyzeBody &&
    (analyzeBody.match(/['"]channel-research-start['"]/g) || []).length === 1);
check('ui-analyze-no-manual-seven-step-chain', !!analyzeBody &&
    MANUAL_ACTIONS.every((action) => quoted(analyzeBody, action) < 0));
check('ui-saved-card-start-calls-research-start', !!ui &&
    quoted(ui, 'research-start') >= 0 &&
    (/data-ap2-action="home-[a-z-]*start"/.test(ui) ||
        /button\s*\(\s*esc\s*,\s*['"]home-[a-z-]*start['"]/.test(ui)));
check('ui-still-uses-helpers-action', !!ui && /helpers\.action\s*\(/.test(ui));

// --- Content generator ---------------------------------------------------
check('generator-file-exists', !!generator);
check('generator-export-exists', !!generator && /module\.exports\s*=/.test(generator));
check('engine-wires-generator', !!engine && /autopilotContentGenerator/.test(engine));
const tokens = generator
    ? [...new Set(stringLiterals(generator).match(/\{[A-Za-z_][A-Za-z0-9_]*\}/g) || [])]
    : [];
check('generator-placeholders-recognized-only', tokens.length > 0 &&
    tokens.every((t) => PLACEHOLDERS.indexOf(t.slice(1, -1)) >= 0), tokens.join(','));
check('generator-all-four-placeholders', PLACEHOLDERS.every((p) => tokens.indexOf('{' + p + '}') >= 0));

// --- No raw secret literal ----------------------------------------------
// Prefixes are assembled at runtime so this harness cannot match itself.
const SECRET_PATTERNS = [
    ['google-api-key', new RegExp('AI' + 'za[0-9A-Za-z_-]{20,}')],
    ['openai-key', new RegExp('sk-' + '[A-Za-z0-9_-]{20,}')],
    ['github-token', new RegExp('gh' + 'pousr_[A-Za-z0-9]{20,}')],
    ['private-key', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
];
Object.keys(FILES).forEach((key) => {
    const src = read(key);
    check('no-raw-secret-' + key, !!src && SECRET_PATTERNS.every(([, re]) => !re.test(src)));
});

console.log('---');
console.log('PASS ' + pass + ' / FAIL ' + fail);
process.exit(fail ? 1 : 0);
