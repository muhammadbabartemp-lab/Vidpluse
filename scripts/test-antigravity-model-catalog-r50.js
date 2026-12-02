'use strict';

// Deterministic gate for the working-only Antigravity model catalog.

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const evidence = JSON.parse(fs.readFileSync(path.join(ROOT, 'screenshots', 'after',
    'antigravity-model-audit-r50', 'evidence.json'), 'utf8'));
const engineCatalog = require(path.join(ROOT, 'src', 'engine', 'antigravityModelCatalog.js'));
const uiSource = fs.readFileSync(path.join(ROOT, 'src', 'app', 'assets', 'js', 'antigravity.js'), 'utf8');
const managerSource = fs.readFileSync(path.join(ROOT, 'src', 'engine', 'antigravityManager.js'), 'utf8');
const htmlSource = fs.readFileSync(path.join(ROOT, 'src', 'app', 'index.html'), 'utf8');

const sandbox = { window: {} };
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.join(ROOT, 'src', 'app', 'assets', 'js',
    'antigravity-models.data.js'), 'utf8'), sandbox);
const uiCatalog = sandbox.window.ANTIGRAVITY_MODEL_CATALOG || {};

let failures = 0;
function check(name, ok, detail) {
    console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail ? ' — ' + detail : ''));
    if (!ok) failures++;
}
function same(a, b) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    const left = new Set(a);
    const right = new Set(b);
    return left.size === right.size && [...left].every(x => right.has(x));
}

check('engine-working-matches-audit', same(engineCatalog.WORKING_MODELS, evidence.workingModels),
    JSON.stringify(engineCatalog.WORKING_MODELS));
check('engine-unavailable-matches-audit', same(engineCatalog.UNAVAILABLE_MODELS, evidence.unavailableModels),
    JSON.stringify(engineCatalog.UNAVAILABLE_MODELS));
check('renderer-catalog-matches-engine',
    same(uiCatalog.working, engineCatalog.WORKING_MODELS) &&
    same(uiCatalog.unavailable, engineCatalog.UNAVAILABLE_MODELS));
check('ui-has-no-unavailable-model-literals',
    evidence.unavailableModels.every(m => uiSource.indexOf("'" + m + "'") < 0));
check('ui-uses-working-catalog',
    /window\.ANTIGRAVITY_MODEL_CATALOG/.test(uiSource) &&
    /workingSet\.has\(m\)/.test(uiSource));
check('data-script-loaded-before-antigravity-ui',
    htmlSource.indexOf('assets/js/antigravity-models.data.js') > 0 &&
    htmlSource.indexOf('assets/js/antigravity-models.data.js') < htmlSource.indexOf('assets/js/antigravity.js'));
check('router-requires-catalog',
    /require\('\.\/antigravityModelCatalog\.js'\)/.test(managerSource));
check('router-candidates-are-working-only', /isWorking\(m\)/.test(managerSource));
check('raw-advertised-catalog-preserved-for-audit',
    /static async fetchAdvertisedModelIds\(/.test(managerSource) &&
    /filterWorking\(await AntigravityManager\.fetchAdvertisedModelIds\(\)\)/.test(managerSource));
check('saved-unavailable-settings-are-sanitized',
    /!isWorking\(data\[key\]\)/.test(managerSource));

console.log('---');
console.log(failures === 0 ? 'AG MODEL CATALOG CHECKS pass' : 'AG MODEL CATALOG CHECKS fail=' + failures);
process.exitCode = failures === 0 ? 0 : 1;
