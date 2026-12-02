'use strict';
/** ROUND 23 static integration checks: engine contract, persistence, payload keys and UI hooks. */
const fs = require('fs');
const os = require('os');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

// Isolate persistence BEFORE requiring any engine. autopilotEngine loads
// autopilot-state.json at require time via autopilotStore.dataDir(), which
// otherwise falls back to the real ~/.vidpulse-studio userData in plain Node.
// A bare `node scripts/test-round23-wiring.js` must never mutate the user's
// saved channels just because it dispatches the probe fixtures.
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-r23-static-'));
const SETTINGS = path.join(TMP, 'settings');
fs.mkdirSync(SETTINGS, { recursive: true });
process.env.VIDPULSE_SETTINGS_DIR = SETTINGS;

let pass = 0;
let fail = 0;
function check(label, ok, detail) {
    if (ok) { pass++; console.log('PASS ' + label); }
    else { fail++; console.log('FAIL ' + label + (detail ? ' ' + JSON.stringify(detail) : '')); }
}

// Required only after VIDPULSE_SETTINGS_DIR points at the temp dir above.
const apEngine = require(path.join(ROOT, 'src', 'engine', 'autopilotEngine.js'));
apEngine.setEmitter && apEngine.setEmitter(() => {});

const Engine = require(path.join(ROOT, 'src', 'engine', 'shotTemplateEngine.js'));
const catalog = Engine.catalogue();
check('catalogue-count', catalog.templates.length === 1348 && catalog.categories.length === 8,
    { templates: catalog.templates.length, categories: catalog.categories.length });

const pick1 = Engine.pickForScene('film_looks', 'seed-a', 'history war archive');
const pick2 = Engine.pickForScene('film_looks', 'seed-a', 'history war archive');
check('auto-pick-deterministic', pick1 && pick2 && pick1.id === pick2.id, { a: pick1 && pick1.id, b: pick2 && pick2.id });

const scenes = ['A quiet winter morning.', 'An ancient empire built this map.', 'A fast chase through the night city.']
    .map((narration, i) => ({ scene_number: i + 1, narration, text: narration, visual_description: narration }));
const resolved = Engine.resolveScenes(scenes, { shot_templates_enabled: true, project_id: 'r23-probe' });
check('per-scene-template-resolution', resolved.enabled && resolved.scenes.length === 3 &&
    resolved.scenes.every(s => Object.keys(s.template_ids || {}).length === 8 && !!s.shot_direction && !!s.motion && !!s.film_look),
    { count: resolved.count, first: resolved.scenes[0] && resolved.scenes[0].shot_direction.slice(0, 80) });

const off = Engine.resolveScenes(scenes, { shot_templates_enabled: false });
check('template-off-is-inert', !off.enabled && off.scenes.every(s => !s.template_ids));

const longScenes = Array.from({ length: 420 }, (_, i) => ({
    scene_number: i + 1, narration: 'short line here', text: 'short line here'
}));
const longOn = Engine.applyLongFormPacing(longScenes, { video_length: 2400, long_form_pacing_enabled: true });
const longOff = Engine.applyLongFormPacing(longScenes, { video_length: 2400, long_form_pacing_enabled: false });
const originalWords = longScenes.map(s => s.narration).join(' ');
const unchangedPrefix = longOn.scenes.slice(0, 262).every((s, i) => s.narration === longScenes[i].narration);
check('long-form-merges-only-after-threshold', longOn.applied && longOn.scenes.length < longScenes.length &&
    unchangedPrefix && longOn.scenes.map(s => s.narration).join(' ') === originalWords,
    { before: longScenes.length, after: longOn.scenes.length, prefix: unchangedPrefix });
check('long-form-off-is-inert', !longOff.applied && longOff.scenes.length === longScenes.length);
check('stock-video-cap', Engine.allowedSourcesFor({}, 300, ['videos', 'web'], { long_form_pacing_enabled: true }, 1500).join(',') === 'web');
check('stock-video-cap-canonical', Engine.allowedSourcesFor({}, 300, ['stock_videos', 'web'], { long_form_pacing_enabled: true }, 1500).join(',') === 'web');
const Worker = require(path.join(ROOT, 'src', 'engine', 'localPipelineWorker.js'));
const avatarProbe = Worker.cleanAvatar({ path: path.join(ROOT, 'package.json'), windowed: true, introSeconds: 4, repeatSeconds: 40 });
check('avatar-windowing-survives-cleanAvatar', !!avatarProbe && avatarProbe.windowed === true &&
    avatarProbe.introSeconds === 4 && avatarProbe.repeatSeconds === 40, avatarProbe);

const html = read('src/app/index.html');
const dashboard = read('src/app/assets/js/dashboard.js');
// ROUND 28: the compact badge is a real clickable, persistent on/off control.
check('long-form-ui-compact-clickable-default-on', html.includes('id="long-form-pacing-enabled"') &&
    /id="long-form-pacing-enabled"[^>]*checked/.test(html) &&
    /<button[^>]*id="long-form-badge"/.test(html) &&
    html.includes('>4 visuals per</button>') &&
    dashboard.includes("badge.addEventListener('click'") &&
    dashboard.includes('toggle.checked = !toggle.checked') &&
    dashboard.includes("const STORAGE_KEY = 'vidpulse_long_form_pacing_enabled'") &&
    dashboard.includes('localStorage.setItem(STORAGE_KEY'));

const adapter = read('src/app/js/desktop-adapter.js');
check('desktop-adapter-carries-round23-payload', adapter.includes('shot_templates_enabled') &&
    adapter.includes('shot_direction:') && adapter.includes('long_form_pacing_enabled'));

check('dashboard-computes-effective-minutes', dashboard.includes('effectiveVideoMinutes()') &&
    dashboard.includes('words / 150') && dashboard.includes('long_form_pacing_enabled'));

const main = read('main.js');
const preload = read('preload.js');
check('channel-avatar-ipc', main.includes("ipcMain.handle('avatar-save-channel'") &&
    preload.includes('saveChannelAvatar:'));

(async () => {
    const probe = 'https://www.youtube.com/@R23Probe' + Date.now();
    const added = await apEngine.dispatch('variety-add', { source: probe, testMode: true });
    const channel = added && Array.isArray(added.channels) ? added.channels[0] : null;
    check('autopilot-channel-created-for-probe', !!(channel && channel.id), channel && channel.id);
    if (channel) {
        const updated = await apEngine.dispatch('channels-update', { id: channel.id, patch: {
            visualMode: 'web,ai_images', avatarPath: 'C:\\probe\\avatar.mp4', avatarOn: true, avatarName: 'Probe presenter'
        } });
        const c = updated && updated.channel;
        check('autopilot-persists-round23-fields', !!(c && c.visualMode === 'web,ai_images' && c.avatarOn === true &&
            /avatar\.mp4$/.test(c.avatarPath || '')), c && { visualMode: c.visualMode, avatarOn: c.avatarOn, avatarPath: c.avatarPath });
        const legacy = await apEngine.dispatch('variety-update', { id: channel.id, patch: { visualMode: 'youtube_clips' } });
        check('legacy-visual-mode-normalized', !!(legacy && legacy.channel && legacy.channel.visualMode === 'web'),
            legacy && legacy.channel && legacy.channel.visualMode);
    }
    console.log('SUMMARY ROUND23 static pass=' + pass + ' fail=' + fail);
    process.exit(fail ? 1 : 0);
})();
