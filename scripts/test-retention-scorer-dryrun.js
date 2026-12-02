'use strict';
/**
 * ROUND 65 scorer dry-run: five distinct six-scene scripts resolved through the real
 * shotTemplateEngine, with retention templates OFF and ON. Verifies the 8 -> 12
 * template_id contract, four retention records per scene, deterministic IDs,
 * channel-derived variation, style x strength coverage and scene-kind coverage.
 */
const path = require('path');
const assert = require('assert');

const ROOT = path.resolve(__dirname, '..');
const Engine = require(path.join(ROOT, 'src/engine/shotTemplateEngine.js'));
const Source = require(path.join(ROOT, 'src/engine/vendor/source-templates.cjs'));
const Retention = require(path.join(ROOT, 'src/engine/vendor/retention-templates.cjs'));

const SCRIPTS = [
    {
        id: 'historical-war', label: 'historical war',
        scenes: [
            'An ancient empire went to war across three centuries.',
            'The map shows the border and territory before the advance.',
            'Generals stormed the city in a brutal battle.',
            'Casualty data and statistics rose by forty percent.',
            'This commander recalls the siege and tells the court what happened.',
            'A surviving soldier wept at the loss, remembering childhood and a final goodbye.'
        ]
    },
    {
        id: 'fast-chase', label: 'fast chase',
        scenes: [
            'A fast chase erupts through the night city.',
            'The car crash triggers an explosion on the bridge.',
            'He escapes the attack and fights through combat.',
            'A witness says the driver told police what happened.',
            'The getaway route crosses a border and enters a new territory.',
            'Speed data shows the pursuit reached record velocity.'
        ]
    },
    {
        id: 'data-chart', label: 'data / chart',
        scenes: [
            'Revenue growth appears in this chart.',
            'Survey numbers and percent shares compared across regions.',
            'This model versus that model: the difference is stark.',
            'On the other hand, the second group shows the opposite trend.',
            'The analyst explains the figures and tells the board.',
            'A quiet chart ends the report.'
        ]
    },
    {
        id: 'emotional-interview', label: 'emotional interview',
        scenes: [
            'In the interview, she recalls the moment.',
            'He tells the story of love and hope.',
            'She speaks about loss and tears.',
            'A mother remembers her childhood home.',
            'Alone at dawn, he thinks of the ones who died.',
            'A final goodbye under the old tree.'
        ]
    },
    {
        id: 'nature-documentary', label: 'nature documentary',
        scenes: [
            'A forest wakes at dawn.',
            'Wildlife gathers near the river.',
            'The ocean storm rolls across the coast.',
            'Mountain snow and rain feed the jungle.',
            'A desert dune stretches to the horizon.',
            'The wilderness endures another harsh winter.'
        ]
    }
];
const FAMILIES = ['hook_packs', 'retention_devices', 'sound_design', 'sfx_cues'];
const STYLES = ['auto', 'documentary', 'clean', 'vintage', 'cinematic', 'data', 'paper'];
const STRENGTHS = ['subtle', 'medium', 'strong'];

let pass = 0;
let fail = 0;
function check(name, fn) {
    try { fn(); pass++; console.log('PASS ' + name); }
    catch (e) { fail++; console.error('FAIL ' + name + ' — ' + ((e && e.message) || e)); }
}

function scenesOf(script) {
    return script.scenes.map((line, i) => ({
        scene_number: i + 1, narration: line, visual_description: line
    }));
}

function payload(script, { retention = false, channel = 'y', style = 'auto', strength = 'medium' } = {}) {
    return {
        shot_templates_enabled: true,
        retention_templates_enabled: retention,
        project_id: 'qa-retention-' + script.id,
        channel_id: channel,
        templateStyle: style,
        templateStrength: strength,
        templateFavorites: []
    };
}

function assertOnScene(scene, scriptId) {
    assert.strictEqual(Object.keys(scene.template_ids || {}).length, 12,
        scriptId + ' scene ' + scene.scene_number + ' has 12 template ids');
    assert.ok(Array.isArray(scene.retention_templates), scriptId + ' retention_templates array');
    assert.strictEqual(scene.retention_templates.length, 4,
        scriptId + ' scene ' + scene.scene_number + ' has 4 retention records');
    assert.ok(scene.retention_direction && scene.retention_direction.length > 10,
        scriptId + ' scene ' + scene.scene_number + ' has retention_direction');
    for (const family of FAMILIES) {
        assert.ok(scene.template_ids[family], scriptId + ' has ' + family + ' id');
        const rec = scene.retention_templates.find(r => r.category === family);
        assert.ok(rec && rec.id && rec.base, scriptId + ' has ' + family + ' record');
        assert.ok(rec.retention_job && rec.prompt_intent && rec.audio_intent,
            scriptId + ' ' + family + ' record carries scorer metadata');
    }
}

const coveredBases = new Set();
const baselineBases = new Set();
const coveredFamilies = new Set();
const styleSeen = {};
const kindCounts = {};

function collectCoverage(result, style) {
    for (const scene of result.scenes) {
        if (!styleSeen[style]) styleSeen[style] = { scenes: 0, valid12: 0 };
        styleSeen[style].scenes++;
        if (Object.keys(scene.template_ids || {}).length === 12 && scene.retention_templates && scene.retention_templates.length === 4) {
            styleSeen[style].valid12++;
        }
        for (const rec of scene.retention_templates || []) {
            coveredBases.add(rec.base);
            coveredFamilies.add(rec.category);
        }
    }
}

function main() {
    check('catalogue-120-retention-templates-44-bases', () => {
        const cat = Engine.retentionCatalogue();
        assert.strictEqual(cat.total, 120);
        assert.strictEqual(cat.templates.length, 120);
        assert.deepStrictEqual(cat.categories.map(c => c.id), FAMILIES);
        assert.strictEqual(Object.keys(Retention.META).length, 44);
    });

    check('five-distinct-scripts-six-scenes-each', () => {
        assert.strictEqual(SCRIPTS.length, 5);
        for (const s of SCRIPTS) {
            assert.ok(s.scenes.length >= 6, s.id + ' has 6+ scenes');
            assert.strictEqual(new Set(s.scenes).size, s.scenes.length, s.id + ' scenes are distinct');
        }
        assert.strictEqual(new Set(SCRIPTS.flatMap(s => s.scenes)).size, 30, '30 distinct scene lines');
    });

    for (const script of SCRIPTS) {
        check('off-on-contract-' + script.id, () => {
            const scenes = scenesOf(script);
            const off = Engine.resolveScenes(scenes, payload(script, { retention: false }));
            const on = Engine.resolveScenes(scenes, payload(script, { retention: true }));
            assert.strictEqual(off.enabled, true);
            assert.strictEqual(on.enabled, true);
            assert.strictEqual(off.count, 8 * scenes.length, 'OFF counts 8 per scene');
            assert.strictEqual(on.count, 12 * scenes.length, 'ON counts 12 per scene');
            off.scenes.forEach((scene, i) => {
                assert.strictEqual(Object.keys(scene.template_ids || {}).length, 8, 'OFF scene ' + (i + 1) + ' has 8 ids');
                assert.ok(!scene.retention_templates, 'OFF scene ' + (i + 1) + ' has no retention_templates');
                assert.ok(!scene.retention_direction, 'OFF scene ' + (i + 1) + ' has no retention_direction');
            });
            on.scenes.forEach(scene => assertOnScene(scene, script.id));
            collectCoverage(on, 'auto');
            for (const scene of on.scenes) {
                for (const rec of scene.retention_templates) baselineBases.add(rec.base);
            }
        });

        check('stable-ids-and-channel-variation-' + script.id, () => {
            const scenes = scenesOf(script);
            const a = Engine.resolveScenes(scenes, payload(script, { retention: true }));
            const b = Engine.resolveScenes(scenes, payload(script, { retention: true }));
            assert.deepStrictEqual(a.scenes.map(s => s.template_ids), b.scenes.map(s => s.template_ids),
                'same project/channel/script yields identical template_ids');
            assert.deepStrictEqual(a.scenes.map(s => (s.retention_templates || []).map(r => r.base)),
                b.scenes.map(s => (s.retention_templates || []).map(r => r.base)),
                'same project/channel/script yields identical retention bases');
            const other = Engine.resolveScenes(scenes, payload(script, { retention: true, channel: 'other-channel' }));
            assert.notDeepStrictEqual(a.scenes.map(s => s.template_ids), other.scenes.map(s => s.template_ids),
                'different channel_id changes the template mix');
        });
    }

    for (const style of STYLES) {
        check('style-sweep-' + style, () => {
            let valid = 0;
            for (const script of SCRIPTS) {
                for (const strength of STRENGTHS) {
                    const result = Engine.resolveScenes(scenesOf(script), payload(script, {
                        retention: true, style, strength
                    }));
                    result.scenes.forEach(scene => assertOnScene(scene, script.id + '/' + style + '/' + strength));
                    collectCoverage(result, style);
                    valid++;
                }
            }
            assert.ok(valid > 0, 'style ' + style + ' produced valid scenes');
            assert.ok(styleSeen[style].valid12 === styleSeen[style].scenes,
                'style ' + style + ': every scene has a valid 12-id selection');
        });
    }

    check('scene-kind-coverage', () => {
        for (const script of SCRIPTS) {
            for (const line of script.scenes) {
                const kind = Source.detectSceneKind(line) || 'unknown';
                kindCounts[kind] = (kindCounts[kind] || 0) + 1;
            }
        }
        console.log('SCENE_KIND_COVERAGE ' + JSON.stringify(kindCounts));
        assert.ok(Object.keys(kindCounts).length >= 8, 'at least 8 detected scene kinds');
        for (const kind of ['historical', 'action', 'data', 'interview', 'emotional', 'comparison', 'map', 'nature']) {
            assert.ok(kindCounts[kind] > 0, 'scene kind ' + kind + ' present');
        }
    });

    check('style-coverage-report', () => {
        console.log('STYLE_COVERAGE ' + JSON.stringify(styleSeen));
        for (const style of STYLES) {
            assert.ok(styleSeen[style] && styleSeen[style].scenes > 0, 'style ' + style + ' exercised');
            assert.ok(styleSeen[style].valid12 === styleSeen[style].scenes, 'style ' + style + ' valid throughout');
        }
    });

    check('retention-base-coverage', () => {
        const allBases = Object.keys(Retention.META);
        const missing = allBases.filter(b => !coveredBases.has(b));
        // Unselected bases are informational: top-4 rotation + scene/style affinity
        // deliberately leaves specialized bases out of any five-script sample.
        console.log('BASE_COVERAGE ' + coveredBases.size + '/' + allBases.length + ' missing=' + JSON.stringify(missing));
        console.log('UNSELECTED_BASES ' + JSON.stringify(missing));
        const baselineMissing = allBases.filter(b => !baselineBases.has(b));
        console.log('BASELINE_5_SCRIPT_COVERAGE ' + baselineBases.size + '/' + allBases.length +
            ' missing=' + JSON.stringify(baselineMissing));
        assert.deepStrictEqual([...coveredFamilies].sort(), [...FAMILIES].sort(), 'all four families selected');
        assert.ok(coveredBases.size >= 20, 'at least 20 distinct bases selected, got ' + coveredBases.size);
    });

    console.log('---');
    console.log('RETENTION_SCORER PASS ' + pass + ' / FAIL ' + fail);
    if (fail) process.exitCode = 1;
}

try { main(); }
catch (e) {
    console.error('FAIL unexpected error — ' + ((e && e.stack) || e));
    process.exitCode = 1;
}
