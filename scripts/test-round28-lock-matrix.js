'use strict';
/** ROUND 28 lock matrix: style lock and character lock are independent switches. */
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
let pass = 0, fail = 0;
const matrix = [];
function check(label, ok, detail) {
    matrix.push({ label, ok, detail: detail || null });
    if (ok) { pass++; console.log('PASS ' + label); }
    else { fail++; console.log('FAIL ' + label + (detail ? ' :: ' + JSON.stringify(detail) : '')); }
}

const Worker = require(path.join(ROOT, 'src', 'engine', 'localPipelineWorker.js'));
const worker = read('src/engine/localPipelineWorker.js');
const flow = read('src/engine/flowImageEngine.js');
const base = 'A traveler waits beside a river at dawn.';
const locked = { character_lock: true, character_prompt: 'same woman, green jacket', character_image_path: 'C:/portrait.png' };

check('character-lock-OFF leaves prompt unchanged',
    Worker.characterLockPrompt(base, { ...locked, character_lock: false }) === base);
check('character-lock-ON injects identity even when style lock is OFF',
    /Character lock/.test(Worker.characterLockPrompt(base, { ...locked, visual_style_lock: false })) &&
    /same woman, green jacket/.test(Worker.characterLockPrompt(base, locked)));
check('style-lock-OFF clears style but does NOT clear character',
    Worker.styleDetails({ image_preset_instruction: 'anime look', visual_style_lock: false }).style === '' &&
    /Character lock/.test(Worker.characterLockPrompt(base, locked)));
check('style-lock-ON keeps style and still permits character',
    Worker.styleDetails({ image_preset_instruction: 'anime look', visual_style_lock: true }).style === 'anime look' &&
    /Character lock/.test(Worker.characterLockPrompt(base, { ...locked, visual_style_lock: true })));
check('pipeline passes character only when character_lock is true',
    worker.includes('character: payload.character_lock ? {') && worker.includes('} : null,'));
check('flow character upload is not gated by style',
    !/if \(style && character/.test(flow) && /if \(character && character\.imagePath\)/.test(flow));
check('flow style direction is not gated by character',
    /const styleDirection = String\(style/.test(flow) && !/if \(character.*styleDirection/.test(flow));

const domPath = path.join(ROOT, 'screenshots', 'after', 'round28-flow-styles', 'character-dom.json');
const applyPath = path.join(ROOT, 'screenshots', 'after', 'round28-flow-styles', 'character-lock-applied.json');
if (fs.existsSync(domPath) && fs.existsSync(applyPath)) {
    const before = JSON.parse(fs.readFileSync(domPath, 'utf8'));
    const after = JSON.parse(fs.readFileSync(applyPath, 'utf8'));
    const beforeToggle = (before.allSwitchIds || []).find((x) => x.id === 'ccToggle');
    check('live Flow Character lock is OFF when not requested', !!beforeToggle && beforeToggle.checked === false, beforeToggle);
    check('live Flow Character lock is ON and portrait uploaded when requested',
        after.applied === true && after.state.characterToggleOn === true &&
        /Gemini_Generated_Image/.test(after.state.characterFileName) && after.state.styleToggleOn === false, after.state);
} else {
    check('live Flow lock evidence present', false, { dom: fs.existsSync(domPath), apply: fs.existsSync(applyPath) });
}

const evidencePath = path.join(ROOT, 'screenshots', 'after', 'round28-flow-styles', 'evidence.json');
if (fs.existsSync(evidencePath)) {
    const ev = JSON.parse(fs.readFileSync(evidencePath, 'utf8'));
    check('all 22 real Flow visuals carry the same character prompt and portrait',
        ev.styles.length === 11 && ev.styles.every((s) => s.paths.length === 2 &&
            /same person as the uploaded reference portrait/.test(s.characterPrompt || '') &&
            /Gemini_Generated_Image/.test(s.characterPortrait || '')),
        { styles: ev.styles.length, counts: ev.styles.map((s) => s.paths.length) });
}

const OUT = path.join(ROOT, 'screenshots', 'after', 'round28-flow-styles', 'lock-matrix.json');
fs.writeFileSync(OUT, JSON.stringify({ pass, fail, matrix }, null, 2));
console.log('SUMMARY lock-matrix pass=' + pass + ' fail=' + fail);
if (fail) process.exitCode = 1;
