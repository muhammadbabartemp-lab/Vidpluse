'use strict';
/**
 * ROUND 46 static gates for the second-channel Electron harness.
 * Plain Node only (no Electron, no app launch). Run:
 *   node scripts/test-round46-second-channel.js
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const HARNESS = path.join(ROOT, 'scripts', 'qa-round46-second-channel.js');
const ENGINE = path.join(ROOT, 'src', 'engine', 'autopilotEngine.js');
const STORE = path.join(ROOT, 'src', 'engine', 'autopilotStore.js');
const AP_HOME = path.join(ROOT, 'src', 'app', 'assets', 'js', 'ap-home.js');

const read = (file) => fs.readFileSync(file, 'utf8');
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

let harness = '';
let engine = '';
let store = '';
let apHome = '';
try {
    harness = read(HARNESS);
    engine = read(ENGINE);
    store = read(STORE);
    apHome = read(AP_HOME);
    check('source-files-readable', true);
} catch (e) {
    check('source-files-readable', false, String(e && e.message || e));
}

// 1) Harness carries both real URLs and writes evidence.json in its output dir.
check('harness-url-1', harness.indexOf('https://www.youtube.com/@afterthecrown-j6q') >= 0);
check('harness-url-2', harness.indexOf('https://www.youtube.com/@alex_lastclimb/') >= 0);
check('harness-output-dir', harness.indexOf('round46-second-channel') >= 0);
check('harness-evidence-path', harness.indexOf('evidence.json') >= 0);
check('harness-electron-guard', harness.indexOf('ELECTRON_RUN_AS_NODE') >= 0);
check('harness-real-ipc-action', harness.indexOf("'autopilot-action'") >= 0 &&
    harness.indexOf('engine.dispatch') >= 0);

// 2) Engine dedup key must be composite (channelId + id), not bare idea id.
function functionBody(src, signature) {
    const at = src.indexOf(signature);
    if (at < 0) return '';
    const open = src.indexOf('{', at + signature.length);
    if (open < 0) return '';
    let depth = 0;
    for (let i = open; i < src.length; i++) {
        if (src[i] === '{') depth++;
        else if (src[i] === '}') {
            depth--;
            if (depth === 0) return src.slice(open + 1, i);
        }
    }
    return '';
}
const syncBody = functionBody(engine, 'function syncGlobalIdeas()');
check('engine-syncGlobalIdeas-found', syncBody.length > 0);
const seenArg = (syncBody.match(/seen\.has\(([^)]*)\)/) || [])[1] || '';
const compositeArg = /channelId|key/.test(seenArg) && !/^\s*id\s*$/.test(seenArg);
check('engine-composite-dedup-key', !!syncBody && /channelId/.test(syncBody) &&
    compositeArg && !/seen\.has\(\s*id\s*\)/.test(syncBody), 'seen.has(' + seenArg.trim() + ')');
check('engine-dedup-uses-id-too', /channelId[\s\S]{0,120}\bid\b|\bid\b[\s\S]{0,120}channelId/.test(syncBody));

// 3) BUG-782: Add channel must clear the Analyze source and stale status text.
const openBlock = (() => {
    const at = apHome.indexOf("case 'home-analyze-open':");
    if (at < 0) return '';
    const next = apHome.indexOf('case ', at + 1);
    return apHome.slice(at, next < 0 ? at + 600 : next);
})();
check('ap-home-analyze-open-found', openBlock.length > 0);
check('bug-782-clears-source', /ui\.draft\.source\s*=\s*''/.test(openBlock));
check('bug-782-clears-success', /ui\.success\s*=\s*''/.test(openBlock));
check('bug-782-clears-error', /ui\.error\s*=\s*''/.test(openBlock));

// 4) SCHEMA_VERSION stays at 1 (no migration that would wipe user state).
check('schema-version-is-1', /const\s+SCHEMA_VERSION\s*=\s*1\s*;/.test(store));
check('schema-version-not-bumped', !/SCHEMA_VERSION\s*=\s*[2-9]\d*/.test(store));

// 5) No raw secret literals in either harness file.
const secretRe = [
    /sk-[A-Za-z0-9]{20,}/,
    /AIza[0-9A-Za-z_-]{20,}/,
    /(?:api[_-]?key|secret|token|password)\s*[:=]\s*['"][A-Za-z0-9_\-]{24,}['"]/i,
];
const scanned = harness + '\n' + read(__filename);
check('no-raw-secret-literals', !secretRe.some((re) => re.test(scanned)));

// 6) Harness must contain the requested end-to-end assertions.
check('harness-check-12-global-ideas', harness.indexOf('global-ideas-12') >= 0 &&
    harness.indexOf('globalIdeas.length === 12') >= 0);
check('harness-check-two-saved-channels', /two-saved-(cards|channels)/.test(harness));
check('harness-check-second-start', harness.indexOf('second-start-ok') >= 0);
check('harness-check-zero-fallbacks', harness.indexOf('zero-fallbacks') >= 0);
check('harness-check-no-console-errors', harness.indexOf('no-console-errors') >= 0);
check('harness-different-channel-id', harness.indexOf('different-channel-id') >= 0);
check('harness-snapshot-unchanged', harness.indexOf('channel-1-snapshot-unchanged') >= 0);

// 7) Evidence gate: only a completed green Electron run may satisfy these.
const EVIDENCE = path.join(ROOT, 'screenshots', 'after', 'round46-second-channel', 'evidence.json');
let evidence = null;
try {
    evidence = JSON.parse(read(EVIDENCE));
} catch (e) {
    evidence = null;
}
check('evidence-json-readable', !!evidence, evidence ? 'ok' : EVIDENCE);
const ideas = (evidence && evidence.globalIdeas) || {};
const gestures = (evidence && evidence.gestures) || {};
check('evidence-fail-zero', !!(evidence && evidence.fail === 0));
check('evidence-global-total-12', ideas.total === 12, 'total=' + ideas.total);
check('evidence-global-first-6', ideas.first === 6, 'first=' + ideas.first);
check('evidence-global-second-6', ideas.second === 6, 'second=' + ideas.second);
check('evidence-global-duplicates-0', ideas.duplicates === 0, 'duplicates=' + ideas.duplicates);
check('evidence-console-errors-0', !!(evidence && Array.isArray(evidence.consoleErrors) &&
    evidence.consoleErrors.length === 0));
check('evidence-fallbacks-0', Array.isArray(gestures.fallbacks) && gestures.fallbacks.length === 0,
    JSON.stringify(gestures.fallbacks || null));

console.log('---');
console.log('PASS ' + pass + ' / FAIL ' + fail);
if (fail > 0) process.exitCode = 1;
