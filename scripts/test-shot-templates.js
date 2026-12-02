'use strict';
/**
 * Static contract harness for the videosprint template catalogue and its path
 * into generated videos. Run with: node scripts/test-shot-templates.js
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const read = (rel) => {
    try { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); }
    catch (_) { return null; }
};

let pass = 0;
let fail = 0;
function check(name, ok, detail) {
    if (ok) {
        pass++;
        console.log('PASS ' + name + (detail ? ' — ' + detail : ''));
    } else {
        fail++;
        console.log('FAIL ' + name + (detail ? ': ' + detail : ''));
    }
}

const dataSrc = read('src/app/assets/js/shot-templates.data.js');
const homeSrc = read('src/app/assets/js/ap-home.js');
const workerSrc = read('src/engine/localPipelineWorker.js');
const dashSrc = read('src/app/assets/js/dashboard.js');
const htmlSrc = read('src/app/index.html');

check('catalogue-file', !!dataSrc, 'src/app/assets/js/shot-templates.data.js');
let data = null;
let evalDetail = 'no data';
if (dataSrc) {
    const sandbox = { window: {} };
    try {
        Function('window', dataSrc)(sandbox.window);
        data = sandbox.window.SHOT_TEMPLATES;
        evalDetail = data ? 'categories=' + data.categories.length + ' templates=' + data.templates.length : 'no data';
    } catch (e) {
        evalDetail = e.message;
    }
}
check('catalogue-evaluates', !!data && Array.isArray(data.templates) && Array.isArray(data.categories), evalDetail);

const expectedCategories = [
    'shot_layouts', 'map_animations', 'film_looks', 'camera_motion',
    'titles', 'on_screen_text', 'transitions', 'animated_graphics'
];
const actualCategories = data && data.categories ? data.categories.map((c) => c.id) : [];
check('catalogue-eight-categories',
    actualCategories.length === expectedCategories.length && expectedCategories.every((id) => actualCategories.indexOf(id) >= 0),
    actualCategories.join(','));
check('catalogue-full-template-set', !!data && data.templates.length === 1348,
    data ? String(data.templates.length) + ' templates' : 'no data');
check('catalogue-categories-valid', !!data && data.templates.every((t) => actualCategories.indexOf(t.category) >= 0),
    !!data && data.templates.filter((t) => actualCategories.indexOf(t.category) < 0).length + ' invalid');
check('catalogue-source-is-videosprint', !!data && /videosprint/i.test(String(data.source || '')),
    data ? String(data.source) : 'no data');

check('home-direction-helper', /function\s+templateDirection\s*\(channel\)/.test(homeSrc || ''),
    'ap-home.js must keep a templateDirection() handoff helper');
check('home-direction-reads-all-categories', /function\s+autoShotDirection[\s\S]{0,600}\(data\.categories \|\| \[\]\)\.forEach/.test(homeSrc || ''),
    'autoShotDirection() must derive one representative from every catalogue category');
check('home-direction-used-by-handoff', (homeSrc || '').split('templateDirection(channel)').length - 1 >= 2,
    'buildScript() and openCreateVideo() must both carry the full direction');
check('channel-template-flag-persists', /shotTemplatesEnabled:\s*!!next/.test(homeSrc || ''),
    'channel toggle must persist shotTemplatesEnabled instead of manual picks');
check('hidden-direction-input', /id="shot-direction-input"/.test(htmlSrc || ''),
    'Create Video must expose #shot-direction-input');
check('dashboard-sends-direction', /shot_direction:\s*shotDirection/.test(dashSrc || ''),
    'dashboard.js must put shot_direction in the job payload');
check('worker-direction-helper', /static\s+shotDirection\s*\(payload/.test(workerSrc || ''),
    'localPipelineWorker.js needs one normalized shotDirection() helper');
check('planner-uses-direction', /SHOT TEMPLATES \(apply every selected category/.test(workerSrc || ''),
    'scene planner prompt must include the template direction');
check('cloud-planner-context', /SHOT TEMPLATE DIRECTION: \$\{shotDirection\}/.test(workerSrc || ''),
    'cloud planner fallback must receive the same direction');
check('image-context-uses-per-scene-templates', /SHOT \/ TEMPLATE DIRECTION: each scene below carries its own automatic template picks/.test(workerSrc || ''),
    'AI image context must describe per-scene automatic picks');
check('image-fallback-uses-per-scene-templates', /const\s+perScene\s*=\s*s\.shot_direction\s*\|\|\s*shotDirection/.test(workerSrc || ''),
    'local image/video fallback must prefer the scene template direction');
check('ai-video-uses-per-scene-templates', /const perScene = s\.shot_direction \|\| shotDirection/.test(workerSrc || ''),
    'AI video prompts must prefer the scene template direction');
check('project-json-persists-auto-direction', /shotDirection:\s*resolvedTemplates\.enabled \? resolvedTemplates\.summary : LocalPipelineWorker\.shotDirection\(payload\)/.test(workerSrc || ''),
    'project.json must keep the automatic per-scene template summary');

const sourceDataSrc = read('src/app/assets/js/source-templates.data.js');
const sourceCssSrc = read('src/app/assets/js/source-templates.styles.js');
const sourceBundleSrc = read('src/app/assets/js/source-template-gallery.bundle.js');
const engineSrc = read('src/engine/shotTemplateEngine.js');
const hostCssSrc = read('src/app/assets/css/source-template-host.css');
check('source-catalog-present', /window\.SOURCE_TEMPLATES\s*=/.test(sourceDataSrc || ''), 'exact 1348-template data file');
check('source-styles-present', /window\.__VP_SOURCE_TEMPLATES_CSS__\s*=/.test(sourceCssSrc || ''), 'compiled source stylesheet embedded');
check('source-gallery-bundle', !!sourceBundleSrc && sourceBundleSrc.length > 100000, sourceBundleSrc ? sourceBundleSrc.length + ' bytes' : 'missing');
check('source-gallery-global', /VPSourceTemplates/.test(sourceBundleSrc || ''), 'gallery bundle exposes mount/unmount');
check('source-engine-wired', /source-templates\.cjs/.test(engineSrc || '') && /SourceTemplates\.pickForScene/.test(engineSrc || ''), 'backend uses exact source scorer');
check('source-host-css', /\.vp-source-gallery/.test(hostCssSrc || ''), 'shadow-host shell styling');
check('autopilot-source-mount', /VPSourceTemplates\.mount/.test(homeSrc || ''), 'Autopilot template stage mounts source gallery');
check('create-source-mount', /VPSourceTemplates\.mount/.test(dashSrc || ''), 'Create Video picker mounts source gallery');
check('source-scripts-loaded', /source-template-gallery\.bundle\.js/.test(htmlSrc || '') && /source-templates\.styles\.js/.test(htmlSrc || ''), 'renderer loads source bundle and styles');

const bridgeSrc = read('scripts/template-bridge-entry.tsx') || '';
const buildSrc = read('scripts/build-source-template-bundle.js') || '';
const qaSrc = read('scripts/qa-source-template-ui.js') || '';
const adapterSrc = read('src/app/assets/js/desktop-adapter.js') || '';
const autopilotSrc = read('src/engine/autopilotEngine.js') || '';
const legacyUiSrc = read('src/app/assets/js/shot-template-ui.js') || '';

// Favorite stars live on cards, not tabs: the handler must run before the tab early-return.
const starAt = bridgeSrc.indexOf('const star');
const tabReturnAt = bridgeSrc.indexOf('if (!tab) return;');
check('gallery-favorite-click-wired', starAt >= 0 && (tabReturnAt < 0 || starAt < tabReturnAt),
    'star-at=' + starAt + ' tab-return-at=' + tabReturnAt);

check('source-css-preserved', sourceCssSrc.indexOf('@keyframes rs-') >= 0 && sourceCssSrc.length > 50000,
    'compiled source CSS must be preserved verbatim, including all rs-* animation keyframes');
check('build-script-portable', buildSrc.indexOf('VIDPULSE_SOURCE_TREE') >= 0 && buildSrc.indexOf('styles-x4Fkb79o.css') < 0,
    'regeneration must not pin one absolute source tree or hashed CSS filename');
check('qa-stale-frame-fatal', qaSrc.indexOf('frame-unique/') >= 0 && qaSrc.indexOf('console-clean') >= 0,
    'harness must fail stale frames and console errors, not only log them');
check('payload-style-context', adapterSrc.indexOf('template_style') >= 0 &&
    autopilotSrc.indexOf('template_style') >= 0 && engineSrc.indexOf('template_style') >= 0,
    'style/strength/favorites must ride from both adapters into the engine');
check('legacy-motion-kind-aligns-source-bases', /kenburnsrev/.test(legacyUiSrc) &&
    /aerialorbit/.test(legacyUiSrc) && /rackfocus/.test(legacyUiSrc) && /whipin/.test(legacyUiSrc),
    'fallback preview must agree with renderer motion direction');

console.log('---');
console.log('PASS ' + pass + ' / FAIL ' + fail);
process.exitCode = fail ? 1 : 0;
