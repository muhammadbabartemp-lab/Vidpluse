/**
 * Regression for planner prompt quality: core-subject extraction and the
 * generated example JSON. Static Node harness — no network, no Electron.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const LP = require(path.join(ROOT, 'src', 'engine', 'localPipelineWorker.js'));
const MP = require(path.join(ROOT, 'src', 'app', 'assets', 'js', 'motion-profiles.js'));

let pass = 0;
let fail = 0;
function check(name, ok, detail) {
    if (ok) { pass++; console.log('PASS ' + name); }
    else { fail++; console.log('FAIL ' + name + (detail ? ' — ' + detail : '')); }
}

// BUG-745: a title colon must not become part of the search-term anchor.
check('colon-title-heads-to-subject',
    LP.extractCoreSubject('Elon Musk: from Blastar to reusable rockets', '') === 'Elon Musk',
    LP.extractCoreSubject('Elon Musk: from Blastar to reusable rockets', ''));
check('colon-title-games',
    LP.extractCoreSubject('GTA 6: The Story of Vice City', '') === 'GTA 6',
    LP.extractCoreSubject('GTA 6: The Story of Vice City', ''));
check('colon-title-bitcoin',
    LP.extractCoreSubject('Bitcoin: From $1 to $100k', '') === 'Bitcoin',
    LP.extractCoreSubject('Bitcoin: From $1 to $100k', ''));
check('plain-title-unchanged',
    LP.extractCoreSubject('SpaceX Starship re-entry', '') === 'SpaceX Starship re-entry',
    LP.extractCoreSubject('SpaceX Starship re-entry', ''));
check('prefix-title-unchanged',
    LP.extractCoreSubject('How SpaceX rockets became reusable', '') === 'SpaceX rockets',
    LP.extractCoreSubject('How SpaceX rockets became reusable', ''));
// BUG-746: the filler trim must run on the three-word fallback, not on the whole title.
check('how-title-trims-filler-from-candidate',
    LP.extractCoreSubject('How Sushi Went from Tokyo to the World', '') === 'Sushi',
    LP.extractCoreSubject('How Sushi Went from Tokyo to the World', ''));
check('proper-noun-article-preserved',
    LP.extractCoreSubject('The Moon Landing: What NASA Actually Did in 1969', '') === 'The Moon Landing',
    LP.extractCoreSubject('The Moon Landing: What NASA Actually Did in 1969', ''));
// BUG-747: the planner prompt must count the anchor inside the 2-4 word budget.
check('term-budget-includes-anchor',
    fs.readFileSync(path.join(ROOT, 'src', 'engine', 'localPipelineWorker.js'), 'utf8')
        .indexOf('MUST be 2 to 4 words IN TOTAL, counting the') >= 0);

const file = path.join(ROOT, 'MOTION-EXAMPLE-MUSK.json');
check('example-json-present', fs.existsSync(file));
if (fs.existsSync(file)) {
    const d = JSON.parse(fs.readFileSync(file, 'utf8'));
    const scenes = Array.isArray(d.scenes) ? d.scenes : [];
    check('example-scene-count', scenes.length === 11, 'scenes=' + scenes.length);
    check('example-scenes-numbered', scenes.every((s, i) => s.scene_number === i + 1));
    const script = String(d.input && d.input.script || '').replace(/\s+/g, ' ').trim();
    check('example-narration-verbatim', scenes.every(s =>
        script.indexOf(String(s.narration || '').replace(/\s+/g, ' ').trim()) >= 0));
    check('example-no-awkward-anchor', scenes.every(s =>
        !/Elon Musk:\s*from/i.test((s.search_terms || []).join(' '))));
    check('example-terms-length', scenes.every(s =>
        (s.search_terms || []).length >= 2 && (s.search_terms || []).every(t => {
            const n = String(t).trim().split(/\s+/).length;
            return n >= 2 && n <= 5;
        })));
    check('example-image-prompts-length', scenes.every(s => {
        const n = String(s.image_prompt || '').trim().split(/\s+/).length;
        return n >= 30 && n <= 55;
    }));
    check('example-image-prompts-safe', scenes.every(s => {
        const p = String(s.image_prompt || '');
        return /no text|no watermarks/i.test(p) && /16:9|9:16|1:1/.test(p) &&
            !/(viewer|gamer sitting|person at a computer desk|watching a screen)/i.test(p);
    }));
    check('example-motion-valid', scenes.every(s =>
        MP.normalize(s.motion).length === 1 && ['template', 'ai', 'manual'].indexOf(s.motion_source) >= 0 &&
        typeof s.motion_cue === 'string' && s.motion_cue.length > 0 && s.motion_cue.length <= 200));
    check('example-motion-diverse', new Set(scenes.map(s => s.motion)).size >= 4);
}

console.log('---');
console.log('SUMMARY planner-prompts pass=' + pass + ' fail=' + fail);
process.exit(fail ? 1 : 0);
