'use strict';
/** Backend contract for the exact videosprint template engine. */
const path = require('path');
const assert = require('assert');

const ROOT = path.resolve(__dirname, '..');
const Source = require(path.join(ROOT, 'src/engine/vendor/source-templates.cjs'));
const Engine = require(path.join(ROOT, 'src/engine/shotTemplateEngine.js'));

let pass = 0;
function check(name, fn) {
    try { fn(); pass++; console.log('PASS ' + name); }
    catch (e) { console.error('FAIL ' + name + ' — ' + e.message); process.exitCode = 1; }
}

const expected = { layout: 370, map: 95, look: 145, motion: 118, title: 60, text: 120, transition: 285, graphic: 155 };
check('exact-source-catalogue-counts', () => {
    assert.strictEqual(Source.TEMPLATE_TOTAL, 1348);
    for (const [cat, n] of Object.entries(expected)) assert.strictEqual(Source.TEMPLATES[cat].length, n, cat);
});

check('source-selection-exports-are-real', () => {
    ['pickForScene', 'resolve', 'topPicks', 'byBase', 'detectSceneKind', 'detectMood', 'STYLE_PRESETS'].forEach(k => assert.ok(Source[k], k));
});

check('scene-kind-and-mood-detect-real-words', () => {
    assert.strictEqual(Source.detectSceneKind('an ancient empire went to war'), 'historical');
    assert.strictEqual(Source.detectMood('a grim and brutal winter'), 'serious');
});

check('style-preset-locks-automatic-pick', () => {
    const vintageLooks = Source.STYLE_PRESETS.vintage.look;
    const t = Source.pickForScene('look', 'backend-seed', { hints: 'archive film from an old war', style: 'vintage' });
    assert.ok(vintageLooks.includes(t.base), 'expected vintage look, got ' + t.base);
});

check('top-picks-are-distinct-bases', () => {
    const picks = Source.topPicks('motion', 'backend-seed', { hints: 'a fast chase and explosion' }, 3);
    assert.strictEqual(picks.length, 3);
    assert.strictEqual(new Set(picks.map(t => t.base)).size, 3);
});

check('by-base-resolves-source-base', () => {
    const t = Source.byBase('look', 'archive', 'backend-seed', 'color');
    assert.strictEqual(t.base, 'archive');
});

check('engine-catalogue-matches-source', () => {
    const c = Engine.catalogue();
    assert.strictEqual(c.templates.length, 1348);
    assert.strictEqual(c.categories.length, 8);
    assert.ok(c.templates.every(t => t.id && t.name && t.base && t.category));
});

check('engine-resolves-eight-categories-per-scene', () => {
    const scenes = [
        { scene_number: 1, narration: 'An ancient empire built this map.', visual_description: 'old map' },
        { scene_number: 2, narration: 'A fast chase through the night city.', visual_description: 'night city' },
        { scene_number: 3, narration: 'Installations grew from 120 to 980.', visual_description: 'bar chart' }
    ];
    const result = Engine.resolveScenes(scenes, {
        shot_templates_enabled: true,
        project_id: 'backend-gate',
        templateStyle: 'documentary',
        templateStrength: 'subtle',
        templateFavorites: ['kenburns']
    });
    assert.strictEqual(result.enabled, true);
    assert.strictEqual(result.scenes.length, 3);
    result.scenes.forEach(s => {
        assert.strictEqual(Object.keys(s.template_ids || {}).length, 8);
        assert.ok(s.shot_direction && s.shot_direction.length > 20);
        assert.ok(s.motion && s.motion_source === 'template');
        assert.ok(s.film_look);
    });
});

check('engine-template-off-does-not-invent-template-motion', () => {
    const result = Engine.resolveScenes([{ scene_number: 1, narration: 'A quiet morning.', motion: 'manual_pick' }], {
        shot_templates_enabled: false
    });
    assert.strictEqual(result.enabled, false);
    assert.strictEqual(result.scenes[0].motion, 'manual_pick');
    assert.ok(!result.scenes[0].template_ids);
});

console.log('---');
console.log('BACKEND_SOURCE_TEMPLATES PASS ' + pass + ' / FAIL ' + (process.exitCode ? 1 : 0));
