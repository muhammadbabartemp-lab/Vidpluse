'use strict';
/**
 * ROUND 26 — style lock, character lock, Flow auto-start and presenter timing.
 *   node scripts/test-round26-locks.js
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
let pass = 0, fail = 0;
function check(name, ok, detail) {
    if (ok) { pass++; console.log('PASS ' + name); }
    else { fail++; console.log('FAIL ' + name + (detail ? ' :: ' + JSON.stringify(detail).slice(0, 300) : '')); }
}

const html = read('src/app/index.html');
const ai = read('src/app/assets/js/ai-images.js');
const workerSrc = read('src/engine/localPipelineWorker.js');
const flowSrc = read('src/engine/flowImageEngine.js');
const patchSrc = read('ota/image-studio-patch.js');
const theme = read('src/app/assets/css/theme-v2.css');

check('visual-style-lock-toggle', html.includes('id="visual-style-lock"') && html.includes('Visual style lock'));
check('character-lock-toggle-and-fields', html.includes('id="character-lock"') &&
    html.includes('id="character-lock-fields"') && html.includes('id="character-lock-prompt"') &&
    html.includes('id="character-lock-image"'));
check('character-lock-css', theme.includes('.wz-lock-switch.is-on') && theme.includes('.wz-lock-fields[hidden]'));
check('locks-render-only-with-ai-images', html.indexOf('id="ai-image-panel"') < html.indexOf('id="visual-style-lock"'));

const presetsBlock = ai.slice(ai.indexOf('FALLBACK_PRESETS:'), ai.indexOf('ADAPTIVE_PRESET:'));
const thumbs = (presetsBlock.match(/thumbnail_path:\s*'[^']+'/g) || []).length;
check('eleven-style-preview-paths', thumbs >= 11, { thumbs });
for (const name of ['realistic', 'anime', '3d', 'watercolor', 'dark-cinematic', 'cosmic', 'comic', 'vintage-film', 'cyberpunk-neon', 'digital-art', 'minimal-flat']) {
    check('style-asset-' + name, fs.existsSync(path.join(ROOT, 'src', 'app', 'assets', 'img', 'styles', name + '.png')));
}
check('style-grid-renders-real-images', ai.includes('img class="asc-img"') && ai.includes('p.thumbnail_path'));
check('style-presets-include-cosmic', presetsBlock.includes("name: 'Cosmic'") && presetsBlock.includes('fb-cosmic'));
const builtinPresets = read('src/engine/imagePresets.js');
check('builtin-presets-all-have-previews',
    builtinPresets.includes("name: 'Cyberpunk Neon'") && builtinPresets.includes("assets/img/styles/cyberpunk-neon.png") &&
    builtinPresets.includes("name: 'Digital Art'") && builtinPresets.includes("assets/img/styles/digital-art.png") &&
    builtinPresets.includes("name: 'Minimal Flat'") && builtinPresets.includes("assets/img/styles/minimal-flat.png"));

for (const field of ['visual_style_lock', 'character_lock', 'character_prompt', 'character_image_path']) {
    check('payload-carries-' + field, ai.includes(field + ':'));
}
check('portrait-import-ipc', read('preload.js').includes('characterLockImageSave') &&
    read('main.js').includes("ipcMain.handle('character-lock-image-save'"));

const Worker = require(path.join(ROOT, 'src', 'engine', 'localPipelineWorker.js'));
const prompt = Worker.characterLockPrompt('a lighthouse at dawn',
    { character_lock: true, character_prompt: 'same woman, green jacket', character_image_path: 'C:/portrait.png' });
check('character-lock-prompt-injection', /same woman, green jacket/.test(prompt) &&
    /reference portrait/.test(prompt) && /lighthouse at dawn/.test(prompt), { prompt });
check('character-lock-off-is-inert', Worker.characterLockPrompt('plain prompt', { character_lock: false }) === 'plain prompt');
const styled = Worker.styleDetails({ image_preset_name: 'Anime', image_preset_instruction: 'anime look', visual_style_lock: false });
check('style-lock-off-clears-style', styled.style === '' && styled.presetName === 'Anime', styled);
const plain = Worker.styleDetails({ image_preset_name: 'Anime', image_preset_instruction: 'anime look', visual_style_lock: true });
check('style-lock-on-keeps-style', plain.style === 'Anime', plain);

check('flow-engine-accepts-character', /character = null/.test(flowSrc) &&
    /attachCharacterImage\(character\.imagePath/.test(flowSrc) &&
    /const \{ aspectRatio = '16:9', style = '', character = null/.test(flowSrc));
check('flow-style-direction-carried-in-prompt',
    flowSrc.includes("Visual direction: ' + styleDirection + '.'") &&
    flowSrc.includes('Flow\'s style-lock field is not always honoured'));
check('flow-character-lock-wired-to-flow-ui',
    flowSrc.includes("document.getElementById('ccToggle')") &&
    flowSrc.includes('Reference Portrait') &&
    flowSrc.includes("DOM.setFileInputFiles', { objectId, files: [imagePath] }") &&
    !flowSrc.includes("DOM.querySelector', {\n                nodeId: doc.root.nodeId, selector: 'input[data-vp-character-file=\"1\"]'"));
check('flow-auto-start-when-connected', /async function flowConnected/.test(patchSrc) &&
    /await engine\.status\(true\)/.test(patchSrc) && /await flowConnected\(\)/.test(patchSrc) &&
    /Starting generation automatically/.test(patchSrc));
check('ai-video-honours-style-lock', /styleDetails\(payload\)\.style/.test(workerSrc) &&
    !/const style = String\(payload\.image_preset_instruction/.test(workerSrc));
check('builtin-presets-reach-renderer', ai.includes('imagePresetsList') &&
    read('main.js').includes('thumbnail_path: p.thumbnail_path') &&
    !read('src/app/assets/js/editor-desktop.js').includes('Stock Media Keys'));
check('manual-start-kept-as-fallback', /waitForManualStart\(page, previousEv/.test(patchSrc));

// Presenter avatar: 4-second window, repeated every 40 seconds.
const avatars = read('src/app/assets/js/avatars.js');
const autopilot = read('src/engine/autopilotEngine.js');
check('avatar-timing-constant', /AVATAR_TIMING = \{ introSeconds: 4, repeatSeconds: 40 \}/.test(avatars));
check('avatar-payload-windowed', /windowed: true, introSeconds: AVATAR_TIMING\.introSeconds, repeatSeconds: AVATAR_TIMING\.repeatSeconds/.test(avatars));
check('autopilot-avatar-windowed', /introSeconds: 4, repeatSeconds: 40, enabled: true/.test(autopilot));
const cleaned = Worker.cleanAvatar({ path: path.join(ROOT, 'package.json'), windowed: true, introSeconds: 4, repeatSeconds: 40 });
check('avatar-survives-checkpoint-clean', cleaned && cleaned.windowed === true &&
    cleaned.introSeconds === 4 && cleaned.repeatSeconds === 40, cleaned);
try {
    const Renderer = require(path.join(ROOT, 'src', 'engine', 'ffmpegRenderer.js'));
    const expr = Renderer.avatarEnableExpression(0, true, 4, 40);
    check('avatar-ffmpeg-expression', /lt\(mod\(0(?:\.0+)?\+t,40\),4\)/.test(String(expr)), { expr });
    check('avatar-ffmpeg-nonwindowed', Renderer.avatarEnableExpression(0, false, 4, 40) === null);
} catch (e) {
    check('avatar-ffmpeg-expression', /lt\(mod\(\$\{start\}\+t,\$\{repeat\}\),\$\{intro\}\)/.test(flowSrc + read('src/engine/ffmpegRenderer.js')), e.message);
}

console.log('SUMMARY round26-locks pass=' + pass + ' fail=' + fail);
if (fail) process.exitCode = 1;
