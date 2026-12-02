'use strict';
/** ROUND 65 contract gate for the additive retention / sound template overlay. */
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const ROOT = path.resolve(__dirname, '..');
const Overlay = require(path.join(ROOT, 'scripts/retention-overlay.js'));
const Engine = require(path.join(ROOT, 'src/engine/shotTemplateEngine.js'));
const Source = require(path.join(ROOT, 'src/engine/vendor/source-templates.cjs'));

let pass = 0;
function check(name, fn) {
    try { fn(); pass++; console.log('PASS ' + name); }
    catch (e) { console.error('FAIL ' + name + ' — ' + e.message); process.exitCode = 1; }
}

const ids = Object.values(Overlay.FAMILIES).flat().map(t => t.id);
const names = Object.values(Overlay.FAMILIES).flat().map(t => t.name);

check('overlay-counts', () => {
    assert.strictEqual(Overlay.TOTAL, 120);
    assert.deepStrictEqual(Object.keys(Overlay.FAMILIES), ['hook_packs', 'retention_devices', 'sound_design', 'sfx_cues']);
    assert.strictEqual(Overlay.FAMILIES.hook_packs.length, 36);
    assert.strictEqual(Overlay.FAMILIES.retention_devices.length, 30);
    assert.strictEqual(Overlay.FAMILIES.sound_design.length, 30);
    assert.strictEqual(Overlay.FAMILIES.sfx_cues.length, 24);
});

check('overlay-ids-and-names-unique', () => {
    assert.strictEqual(new Set(ids).size, ids.length);
    assert.strictEqual(new Set(names).size, names.length);
});

check('overlay-ids-cannot-collide-with-source', () => {
    const sourceIds = new Set(Object.values(Source.TEMPLATES).flat().map(t => t.id));
    assert.ok(ids.every(id => !sourceIds.has(id)));
    assert.ok(ids.every(id => /^(hp|rd|sd|sfx)-/.test(id)));
});

check('overlay-schema-complete', () => {
    for (const t of Object.values(Overlay.FAMILIES).flat()) {
        assert.ok(t.id && t.name && t.base && Number.isInteger(t.variant));
        const m = Overlay.META[t.base];
        assert.ok(m, 'meta for ' + t.base);
        assert.ok(m.retention_job.length > 10, 'retention job ' + t.base);
        assert.ok(m.slots.length > 0, 'slots ' + t.base);
        assert.ok(['native', 'prompt-only', 'needs-renderer-work'].includes(m.compatibility), 'compat ' + t.base);
        assert.ok(/royalty-free|generated|public-domain/i.test(m.license), 'license ' + t.base);
    }
});

check('every-family-has-retention-job', () => {
    const bases = Object.values(Overlay.FAMILIES).flat().map(t => t.base);
    const jobs = new Set(bases.map(b => Overlay.META[b].retention_job));
    assert.ok(jobs.size >= 44, 'distinct retention jobs ' + jobs.size);
});

check('sfx-cues-carry-offset-rules', () => {
    for (const t of Overlay.FAMILIES.sfx_cues) {
        assert.ok(Overlay.META[t.base].slots.includes('offset_rule'), t.base);
        assert.strictEqual(Overlay.META[t.base].compatibility, 'needs-renderer-work');
    }
});

check('engine-exposes-overlay-separately', () => {
    const c = Engine.catalogue();
    const r = Engine.retentionCatalogue();
    assert.strictEqual(c.templates.length, 1348);
    assert.strictEqual(c.categories.length, 8);
    assert.strictEqual(r.templates.length, 120);
    assert.strictEqual(r.categories.length, 4);
});

check('overlay-off-does-not-change-scenes', () => {
    const scenes = [{ scene_number: 1, narration: 'An old war and a map.' }];
    const off = Engine.resolveScenes(scenes, { shot_templates_enabled: true });
    assert.strictEqual(Object.keys(off.scenes[0].template_ids).length, 8);
    assert.ok(!off.scenes[0].retention_templates);
});

check('overlay-works-with-source-catalogue-off', () => {
    const scenes = [{ scene_number: 1, narration: 'An ancient empire went to war.' }];
    const result = Engine.resolveScenes(scenes, {
        shot_templates_enabled: false,
        retention_templates_enabled: true,
        project_id: 'retention-only',
        template_style: 'vintage'
    });
    assert.strictEqual(result.enabled, true);
    assert.strictEqual(Object.keys(result.scenes[0].template_ids).length, 4);
    assert.strictEqual(result.scenes[0].retention_templates.length, 4);
    assert.ok(result.scenes[0].retention_direction);
});

check('overlay-on-adds-four-families', () => {
    const scenes = [
        { scene_number: 1, narration: 'An ancient empire went to war and a discovery changed everything.' },
        { scene_number: 2, narration: 'A fast chase through the night city.' },
        { scene_number: 3, narration: 'Installations grew from 120 to 980 in a bar chart.' }
    ];
    const on = Engine.resolveScenes(scenes, {
        shot_templates_enabled: true,
        retention_templates_enabled: true,
        project_id: 'retention-gate',
        template_style: 'vintage'
    });
    on.scenes.forEach(s => {
        assert.strictEqual(Object.keys(s.template_ids).length, 12);
        assert.strictEqual(s.retention_templates.length, 4);
        assert.ok(s.retention_direction && s.retention_direction.length > 10);
        assert.ok(/Sound design intent:/.test(s.retention_direction));
    });
});

check('seed-rotation-varies-per-channel', () => {
    const scenes = [{ scene_number: 1, narration: 'An ancient empire went to war.' }];
    const context = {
        shot_templates_enabled: true,
        retention_templates_enabled: true,
        project_id: 'same-project',
        template_style: 'vintage'
    };
    const a = Engine.resolveScenes(scenes, Object.assign({}, context, { channel_id: 'channel-a' }));
    const b = Engine.resolveScenes(scenes, Object.assign({}, context, { channel_id: 'channel-b' }));
    const pa = a.scenes[0].retention_templates.map(x => x.id).join('|');
    const pb = b.scenes[0].retention_templates.map(x => x.id).join('|');
    assert.notStrictEqual(pa, pb, 'identical hints must not produce an identical mix across channels');
});

check('cooldown-avoids-immediate-repeat', () => {
    const scenes = [1, 2, 3, 4].map(n => ({ scene_number: n, narration: 'An ancient empire went to war.' }));
    const result = Engine.resolveScenes(scenes, {
        shot_templates_enabled: true,
        retention_templates_enabled: true,
        project_id: 'cooldown-gate',
        template_style: 'vintage'
    });
    for (const family of ['hook_packs', 'retention_devices', 'sound_design', 'sfx_cues']) {
        const bases = result.scenes.map(s => (s.retention_templates || []).find(x => x.category === family).base);
        for (let i = 1; i < bases.length; i++) assert.notStrictEqual(bases[i], bases[i - 1], family + ' repeated at ' + i);
    }
});

check('generated-copies-match-source', () => {
    const engineCopy = fs.readFileSync(path.join(ROOT, 'src/engine/vendor/retention-templates.cjs'), 'utf8');
    const browserCopy = fs.readFileSync(path.join(ROOT, 'src/app/assets/js/retention-templates.data.js'), 'utf8');
    assert.ok(engineCopy.includes('"hp-archival_cold_open-0"'));
    assert.ok(browserCopy.includes('window.VPRetentionTemplates = '));
    assert.ok(browserCopy.includes('"sfx-silence_cut-1"'));
});

check('both-ui-surfaces-mounted', () => {
    const home = fs.readFileSync(path.join(ROOT, 'src/app/assets/js/ap-home.js'), 'utf8');
    const dash = fs.readFileSync(path.join(ROOT, 'src/app/assets/js/dashboard.js'), 'utf8');
    const html = fs.readFileSync(path.join(ROOT, 'src/app/index.html'), 'utf8');
    assert.ok(/VPRetentionGallery\.mount/.test(home), 'autopilot mount');
    assert.ok(/VPRetentionGallery\.mount/.test(dash), 'create video mount');
    assert.ok(/retention-templates\.data\.js/.test(html) && /retention-gallery\.js/.test(html));
    assert.ok(/retention-templates-enabled/.test(html));
});

check('payloads-carry-retention-flag', () => {
    const eng = fs.readFileSync(path.join(ROOT, 'src/engine/autopilotEngine.js'), 'utf8');
    const ada = fs.readFileSync(path.join(ROOT, 'src/app/assets/js/desktop-adapter.js'), 'utf8');
    assert.ok(/retention_templates_enabled: template\.retentionTemplatesEnabled === true/.test(eng));
    assert.ok(/retention_templates_enabled: document\.getElementById\('retention-templates-enabled'\)/.test(ada));
});

console.log('---');
console.log('RETENTION_TEMPLATES PASS ' + pass + ' / FAIL ' + (process.exitCode ? 1 : 0));
