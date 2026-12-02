'use strict';
/**
 * ROUND 39 static contract harness: motion profile registry + motion policy
 * wiring into ShotTemplateEngine, localPipelineWorker, adapters and create-video UI.
 *
 * Run with: node scripts/test-motion-wiring.js
 */
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const read = (rel) => {
    try { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); }
    catch (_) { return null; }
};

// localPipelineWorker loads engines that persist to VIDPULSE_SETTINGS_DIR at require
// time; keep a plain `node` run away from the real user data dir.
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-r39-static-'));
const SETTINGS = path.join(TMP, 'settings');
fs.mkdirSync(SETTINGS, { recursive: true });
process.env.VIDPULSE_SETTINGS_DIR = SETTINGS;

let pass = 0;
let fail = 0;
function check(name, ok, detail) {
    if (ok) {
        pass++;
        console.log('PASS ' + name + (detail ? ' — ' + detail : ''));
    } else {
        fail++;
        console.log('FAIL ' + name + (detail ? ': ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)) : ''));
    }
}
const has = (hay, needle) => !!hay && hay.indexOf(needle) >= 0;

// ---------------------------------------------------------------- registry ---
const registrySrc = read('src/app/assets/js/motion-profiles.js');
const Registry = require(path.join(ROOT, 'src', 'app', 'assets', 'js', 'motion-profiles.js'));
check('registry-loads-in-node', !!Registry && Array.isArray(Registry.MOTIONS) &&
    typeof Registry.policy === 'function' && typeof Registry.normalize === 'function' &&
    typeof Registry.constrain === 'function' && typeof Registry.modeOf === 'function',
    has(registrySrc, 'module.exports'));
check('registry-eighteen-motions', Registry.MOTIONS.length === 18, Registry.MOTIONS.length + ' motions');
check('registry-all-entries-complete', Registry.MOTIONS.every((m) =>
    m.value && m.label && m.icon && m.hint && m.promptCue && m.searchHint && m.intensity),
    Registry.MOTIONS.filter((m) => !m.promptCue || !m.searchHint).length + ' incomplete');

// RENDER_MODES must stay inside the ffmpegRenderer zoompan switch (no new modes).
const rendererSrc = read('src/engine/ffmpegRenderer.js');
const switchAt = has(rendererSrc, 'switch (mode) {') ? rendererSrc.indexOf('switch (mode) {') : -1;
const switchBody = switchAt < 0 ? '' : rendererSrc.slice(switchAt, rendererSrc.indexOf('default:', switchAt));
const switchIds = [...switchBody.matchAll(/case\s+'([a-z_]+)'/g)].map((m) => m[1]);
check('renderer-switch-parsed', switchIds.length >= 16, switchIds.join(','));
check('render-modes-subset-of-ffmpeg-switch', Array.isArray(Registry.RENDER_MODES) &&
    Registry.RENDER_MODES.length === switchIds.length &&
    Registry.RENDER_MODES.every((m) => switchIds.indexOf(m) >= 0),
    'registry=' + Registry.RENDER_MODES.length + ' switch=' + switchIds.length +
    ' extra=' + Registry.RENDER_MODES.filter((m) => switchIds.indexOf(m) < 0).join(','));
check('modeOf-never-invents-a-mode', Registry.MOTIONS.every((m) => {
    const mode = Registry.modeOf(m.value);
    return mode === '' || switchIds.indexOf(mode) >= 0;
}), Registry.MOTIONS.map((m) => m.value + '->' + Registry.modeOf(m.value)).join(' '));

// Exact-source template bases must never silently fall back to zoom_in because
// the renderer registry forgot them. Every motion base resolves to a mode that
// ffmpegRenderer actually implements.
const SourceTemplates = require(path.join(ROOT, 'src', 'engine', 'vendor', 'source-templates.cjs'));
const sourceMotionBases = [...new Set(SourceTemplates.TEMPLATES.motion.map((t) => String(t.base || '').split('|')[0]))];
const unmappedSourceBases = sourceMotionBases.filter((base) => !Registry.modeOf(base));
check('every-source-motion-base-maps-to-render-mode', unmappedSourceBases.length === 0,
    'bases=' + sourceMotionBases.length + ' unmapped=' + unmappedSourceBases.join(','));

// Direction matters, not just presence. kenburnsrev must not be swallowed by
// the shorter kenburns prefix, and every newly mapped base must keep its intent.
const sourceBaseDirections = {
    kenburns: 'zoom_in', kenburnsrev: 'zoom_out', pushultra: 'zoom_in', stepzoom: 'zoom_in',
    vertigo: 'zoom_in', dronepush: 'zoom_in', aerialorbit: 'dynamic_pan', topdown: 'dynamic_pan',
    rackfocus: 'punch_in', whipin: 'whip_pan', bounce: 'pulse',
    cornertl: 'dynamic_pan', cornertr: 'dynamic_pan', cornerbl: 'dynamic_pan', cornerbr: 'dynamic_pan'
};
const wrongSourceDirections = Object.keys(sourceBaseDirections).filter((base) => Registry.modeOf(base) !== sourceBaseDirections[base]);
check('source-motion-base-directions-correct', wrongSourceDirections.length === 0,
    wrongSourceDirections.length
        ? wrongSourceDirections.map((b) => b + '->' + Registry.modeOf(b) + ' expected ' + sourceBaseDirections[b]).join('; ')
        : Object.keys(sourceBaseDirections).length + ' bases verified');

// policy() precedence is authoritative; templates beat AI, both default off.
const cases = [
    ['templates-on', { shot_templates_enabled: true }, 'template', true, false],
    ['ai-on', { ai_motion_enabled: true }, 'ai', false, true],
    ['both-on', { shot_templates_enabled: true, ai_motion_enabled: true }, 'template', true, true],
    ['neither', {}, 'manual', false, false]
];
cases.forEach(([label, payload, source, templateEnabled, aiEnabled]) => {
    const got = Registry.policy(payload);
    check('policy-' + label, got && got.source === source && got.templateEnabled === templateEnabled &&
        got.aiEnabled === aiEnabled, got);
});
check('policy-legacy-job-defaults-manual', Registry.policy({ animation_effect: 'zoom_in' }).source === 'manual');

check('normalize-drops-unknown', JSON.stringify(Registry.normalize('zoom_in,bogus_id,pan_left,zoom_in')) ===
    JSON.stringify(['zoom_in', 'pan_left']), JSON.stringify(Registry.normalize('zoom_in,bogus_id,pan_left,zoom_in')));
check('normalize-null-is-empty', JSON.stringify(Registry.normalize(null)) === '[]');
check('cue-helpers-known-and-unknown', Registry.promptCue('zoom_in').indexOf('headroom') >= 0 &&
    !!Registry.searchHint('pan_left') && Registry.promptCue('bogus') === '' && Registry.searchHint('bogus') === '');

// constrain(): hard cap of 3 identical consecutive moves, calm downgrades high intensity.
const repeated = Registry.constrain(['zoom_in', 'zoom_in', 'zoom_in', 'zoom_in']);
check('constrain-max-three-repeats', repeated.length === 4 && repeated.slice(0, 3).every((v) => v === 'zoom_in') &&
    repeated[3] !== 'zoom_in', repeated.join(','));
const calm = Registry.constrain(['crash_zoom', 'shake', 'glitch'], { mood: 'calm' });
check('constrain-downgrades-high-intensity', JSON.stringify(calm) === JSON.stringify(['camera_push', 'drift', 'zoom_in']), calm.join(','));
check('constrain-drops-unknown', JSON.stringify(Registry.constrain(['zoom_in', 'not_a_move'])) === JSON.stringify(['zoom_in']));

// ----------------------------------------------------------------- engine ---
const Engine = require(path.join(ROOT, 'src', 'engine', 'shotTemplateEngine.js'));
const scenes = [1, 2, 3].map((n) => ({
    scene_number: n,
    narration: 'A quiet winter morning over the old city.',
    text: 'A quiet winter morning over the old city.',
    visual_description: 'A quiet winter morning over the old city.'
}));

const templatesOn = Engine.resolveScenes(scenes, { shot_templates_enabled: true, project_id: 'r39-static' });
check('resolve-templates-writes-motion-fields', templatesOn.enabled === true && templatesOn.scenes.length === 3 &&
    templatesOn.scenes.every((s) => s.motion_source === 'template' && typeof s.motion_cue === 'string' &&
        s.motion_cue.length > 0 && !!s.shot_direction && !!s.template_ids && !!s.motion),
    templatesOn.scenes[0] && { source: templatesOn.scenes[0].motion_source, cue: templatesOn.scenes[0].motion_cue });

const aiPayload = {
    shot_templates_enabled: false,
    ai_motion_enabled: true,
    ai_motion_suggestions: { 1: 'zoom_in', 2: 'pan_left', 3: 'drift' },
    project_id: 'r39-static'
};
const aiOn = Engine.resolveScenes(scenes, aiPayload);
check('resolve-ai-writes-motion-source-ai', aiOn.enabled === false && aiOn.scenes.length === 3 &&
    aiOn.scenes.every((s) => s.motion_source === 'ai' && !!s.motion && typeof s.motion_cue === 'string' &&
        s.motion_cue.length > 0),
    aiOn.scenes.map((s) => s.motion_source + ':' + s.motion).join(' '));

// Both switches on: template owns motion, but a specific AI pick constrains it.
const bothOn = Engine.resolveScenes(scenes, {
    shot_templates_enabled: true, ai_motion_enabled: true,
    ai_motion_suggestions: { 1: 'pan_left', 2: 'pan_left', 3: 'pan_left' },
    project_id: 'r39-static-both'
});
check('both-flags-ai-constrains-template-motion', bothOn.enabled === true &&
    bothOn.scenes.every((s) => s.motion_source === 'template' &&
        Registry.modeOf(s.motion) === 'pan_left' && !!s.template_ids),
    bothOn.scenes.map((s) => s.motion).join(','));

// Auto Mix from AI is not a specific motion; templates must still vary per scene.
const autoMixScenes = [
    { scene_number: 1, narration: 'A quiet winter morning over the old city.', visual_description: 'winter morning' },
    { scene_number: 2, narration: 'A fast chase through the night city.', visual_description: 'night chase' },
    { scene_number: 3, narration: 'Engineers built a huge steel railway.', visual_description: 'railway construction' }
];
const bothAutoMix = Engine.resolveScenes(autoMixScenes, {
    shot_templates_enabled: true, ai_motion_enabled: true,
    ai_motion_suggestions: { 1: 'random', 2: 'random', 3: 'random' },
    project_id: 'r39-static-automix'
});
const autoMixModes = bothAutoMix.scenes.map((s) => Registry.modeOf(s.motion));
check('both-flags-automix-does-not-flatten-templates', bothAutoMix.enabled === true &&
    bothAutoMix.scenes.every((s) => s.motion_source === 'template') &&
    new Set(autoMixModes).size > 1,
    autoMixModes.join(','));

// AI suggestions must be ignored when opt-in is off, and unknown ids discarded.
const aiIgnored = Engine.resolveScenes(scenes, {
    shot_templates_enabled: false, ai_motion_enabled: false, ai_motion_suggestions: { 1: 'zoom_in', 2: 'pan_left', 3: 'drift' }
});
check('ai-suggestions-ignored-when-opt-out', aiIgnored.scenes.every((s) => !s.motion_source && !s.motion));
const aiUnknown = Engine.resolveScenes(scenes, {
    shot_templates_enabled: false, ai_motion_enabled: true, ai_motion_suggestions: { 1: 'nope_not_a_motion' }
});
check('unknown-ai-motion-discarded', aiUnknown.scenes[0].motion_source !== 'ai' &&
    aiUnknown.scenes.slice(1).every((s) => !s.motion_source));

// Legacy jobs without either flag keep byte-for-byte scene shapes.
const legacy = Engine.resolveScenes(scenes, {});
check('old-flags-absent-legacy-behaviour', legacy.enabled === false &&
    legacy.scenes.every((s, i) => s === scenes[i] && !('motion_source' in s) && !('template_ids' in s) &&
        !('motion_cue' in s)));

// ----------------------------------------------------------------- worker ---
const Worker = require(path.join(ROOT, 'src', 'engine', 'localPipelineWorker.js'));
const cueOn = Worker.motionCue({ motion: 'zoom_in' }, { ai_motion_enabled: true });
check('motionCue-composition-when-enabled', /^Motion: Zoom In/.test(cueOn) && cueOn.indexOf('headroom') >= 0, cueOn);
check('motionCue-empty-when-opt-out', Worker.motionCue({ motion: 'zoom_in' }, { ai_motion_enabled: false }) === '');
check('motionCue-empty-without-payload', Worker.motionCue({ motion: 'zoom_in' }) === '');
check('motionCue-uses-resolved-cue', Worker.motionCue({ motion_cue: 'leave space above the subject' }, { ai_motion_enabled: true }) ===
    'Motion: leave space above the subject');
check('motionCue-unknown-motion-empty', Worker.motionCue({ motion: 'bogus' }, { ai_motion_enabled: true }) === '');

const workerSrc = read('src/engine/localPipelineWorker.js');
check('worker-prompt-cue-injection', has(workerSrc, 'MotionProfiles.promptCue') && has(workerSrc, 'MOTION COMPOSITION') &&
    has(workerSrc, 'LocalPipelineWorker.motionCue(s, payload)'));
check('worker-retry-hint-integration', has(workerSrc, 'MotionProfiles.searchHint(scene.motion)') &&
    has(workerSrc, 'const motionRetry') && has(workerSrc, '`${first} ${hint}`') &&
    has(workerSrc, 'restore.push({ scene, terms: scene.search_terms.slice() })'));
check('worker-opt-in-planner-field', has(workerSrc, 'motion: MotionProfiles.normalize(s && s.motion)[0] || \'\'') &&
    has(workerSrc, '...(motionEnabled ?'));

// -------------------------------------------------------------- payload UI ---
const dashSrc = read('src/app/assets/js/dashboard.js');
const htmlSrc = read('src/app/index.html');
const adapterA = read('src/app/js/desktop-adapter.js');
const adapterB = read('src/app/assets/js/desktop-adapter.js');
check('dashboard-sends-ai-motion-enabled', has(dashSrc, "ai_motion_enabled: !!document.getElementById('ai-motion-enabled')?.checked"));
check('both-adapters-send-ai-motion-enabled',
    has(adapterA, "ai_motion_enabled: !!document.getElementById('ai-motion-enabled')?.checked") &&
    has(adapterB, "ai_motion_enabled: !!document.getElementById('ai-motion-enabled')?.checked"));
check('html-has-ai-opt-in-and-managed-note', has(htmlSrc, 'id="ai-motion-enabled"') &&
    has(htmlSrc, 'id="motion-managed-note"') && has(htmlSrc, 'id="camera-motion-group"') &&
    !/id="ai-motion-enabled"[^>]*checked/.test(htmlSrc));
check('html-motion-default-random', /id="animation-select"[^>]*value="random"/.test(htmlSrc));
check('html-long-form-badge', has(htmlSrc, 'id="long-form-badge"') && has(htmlSrc, '>4 visuals per</button>'));
check('dashboard-locks-picker-when-templates-on', has(dashSrc, 'card.disabled = on') &&
    has(dashSrc, "group.classList.toggle('is-managed', on)") && has(dashSrc, 'managedNote.hidden = !on') &&
    has(htmlSrc, "setSum('motion', templatesOn ? 'Auto per scene'") &&
    has(htmlSrc, "setSum('templates', templatesOn ? 'Auto per scene'"));
const cssSrc = read('src/app/assets/css/visuals-motion-fx.css');
check('css-managed-and-disabled-states', has(cssSrc, '#motion-managed-note[hidden]') &&
    has(cssSrc, '#anim-picker .mfx-card[disabled]'));

// ------------------------------------------------- data-driven catalogue ----
const catalog = Engine.catalogue();
check('catalogue-1348-size', catalog.templates.length === 1348 && catalog.categories.length === 8,
    catalog.templates.length + ' templates / ' + catalog.categories.length + ' categories');
const engineSrc = read('src/engine/shotTemplateEngine.js');
const homeSrc = read('src/app/assets/js/ap-home.js');
check('categories-data-driven-engine', has(engineSrc, 'catalogue().categories') &&
    has(engineSrc, 'categories.forEach((cat)') && has(engineSrc, 'total += categories.length') &&
    !/categories\.length\s*===\s*8/.test(engineSrc));
check('categories-data-driven-home', has(homeSrc, '(data.categories || []).forEach') &&
    !/categories\.length\s*===\s*8/.test(homeSrc));
check('catalogue-categories-valid', catalog.templates.every((t) =>
    catalog.categories.some((c) => c.id === t.category)));

console.log('---');
console.log('SUMMARY ROUND39 static pass=' + pass + ' fail=' + fail);
process.exitCode = fail ? 1 : 0;
