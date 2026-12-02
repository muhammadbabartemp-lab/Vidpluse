'use strict';
/**
 * ROUND 62 focused harness for Channel draft brand enrichment persistence.
 *
 * Run:
 *   node scripts/test-channel-draft-store.js
 *
 * Plain Node. No Electron. The real store module is loaded against an isolated
 * temp data dir so save/load never touches the user's real autopilot state.
 * Every check prints PASS/FAIL and the process exits non-zero on any failure.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const STORE_PATH = path.join(ROOT, 'src', 'engine', 'autopilotStore.js');

let pass = 0;
let fail = 0;
function check(name, ok, detail) {
    if (ok) {
        pass++;
        console.log('PASS ' + name + (detail ? ' - ' + detail : ''));
    } else {
        fail++;
        console.log('FAIL ' + name + (detail ? ' - ' + detail : ''));
    }
}
function eq(a, b) {
    return JSON.stringify(a) === JSON.stringify(b);
}
function has(obj, key) {
    return Object.prototype.hasOwnProperty.call(obj || {}, key);
}
function bounded(text, max) {
    return typeof text === 'string' && text.length <= max;
}
function throwless(fn, label) {
    try {
        fn();
        return true;
    } catch (e) {
        check(label, false, 'threw: ' + String(e && e.message || e));
        return false;
    }
}

// --- isolated data dir: set before require so dataDir() resolves to temp ----
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vidpulse-store-r62-'));
process.env.VIDPULSE_SETTINGS_DIR = tempDir;

let store;
if (throwless(() => { store = require(STORE_PATH); }, 'store-module-loads')) {
    check('store-module-loads', true, STORE_PATH);
}

const long = (n, ch) => (ch || 'x').repeat(n);

// A channel with fully valid, deliberately oversized enrichment.
const richChannel = {
    id: 'r62-channel',
    name: 'Reference parity',
    source: 'https://www.youtube.com/@reference',
    brand: {
        // existing fields must be retained exactly
        name: 'Legacy Brand Name',
        description: 'legacy description',
        logo: 'legacy logo',
        banner: 'legacy banner',
        handleHint: '@legacy',
        rationale: 'legacy rationale',
        generatedBy: 'legacy-generator',
        // ROUND 62 additive fields
        names: [
            { name: 'Alpha', why: 'first choice ' + long(800, 'w') },
            { name: 'alpha', why: 'case-insensitive duplicate' },
            { name: 'Beta', why: 'second choice' },
            { name: null, why: 'malformed name' },
            { name: 'Gamma', why: 'third choice' },
        ],
        best: 'Best Name ' + long(200, 'b'),
        selectedName: 'Selected Name ' + long(200, 's'),
        styleId: 'style-' + long(200, 'i'),
        templateStyle: 'visual-' + long(200, 'v'),
        updatedAt: ('2026-12-01T00:00:00.000Z' + long(100, 't')),
        draft: {
            name: 'Draft Name ' + long(200, 'd'),
            description: long(25000, 'a'),
            logo_prompt: long(25000, 'l'),
            banner_prompt: long(25000, 'n'),
        },
        auto: {
            names: [
                { name: 'Auto One', why: long(800, 'q') },
                { name: 'AUTO ONE', why: 'dup' },
                { name: 'Auto Two', why: 'another' },
            ],
            selected_name: long(200, 'r'),
            best: long(200, 'z'),
            draft: {
                name: long(200, 'm'),
                description: long(25000, 'f'),
                logo_prompt: long(25000, 'g'),
                banner_prompt: long(25000, 'h'),
            },
        },
    },
};

// --- 1. defaultChannel keeps legacy fields and exposes additive fields ----
let direct = null;
if (throwless(() => { direct = store.defaultChannel(richChannel); }, 'defaultChannel-runs')) {
    const b = direct.brand;
    check('defaultChannel-runs', true);
    check('legacy-brand-fields-retained',
        b.name === 'Legacy Brand Name' && b.description === 'legacy description' &&
        b.logo === 'legacy logo' && b.banner === 'legacy banner' &&
        b.handleHint === '@legacy' && b.rationale === 'legacy rationale' &&
        b.generatedBy === 'legacy-generator',
        JSON.stringify({ name: b.name, handleHint: b.handleHint, generatedBy: b.generatedBy }));
    check('additive-brand-fields-present',
        ['names', 'best', 'selectedName', 'draft', 'styleId', 'templateStyle', 'updatedAt', 'auto']
            .every((k) => has(b, k)),
        Object.keys(b).join(','));
    // `auto` is a pre-existing channel boolean; the new nested field is brand.auto.
    check('no-top-level-channel-leak',
        ['names', 'best', 'selectedName', 'draft', 'styleId']
            .every((k) => !has(direct, k)));
}

// --- 2. normalize keeps the same enrichment ------------------------------
let normalized = null;
if (throwless(() => {
    normalized = store.normalize({ channels: [richChannel], schemaVersion: 1 });
}, 'normalize-runs')) {
    check('normalize-runs', true);
    check('normalize-brand-equals-defaultChannel', eq(normalized.channels[0].brand, direct && direct.brand));
    check('schema-version-unchanged', normalized.schemaVersion === 1,
        String(normalized.schemaVersion));
}

// --- 3. bounds, dedupe, shapes -------------------------------------------
if (normalized) {
    const b = normalized.channels[0].brand;
    check('names-deduped-case-insensitively',
        b.names.length === 3 && eq(b.names.map((n) => n.name), ['Alpha', 'Beta', 'Gamma']),
        JSON.stringify(b.names.map((n) => n.name)));
    check('names-rows-shaped-and-bounded',
        b.names.every((n) => Object.keys(n).length === 2 && bounded(n.name, 80) && bounded(n.why, 500)) &&
        b.names[0].why.length === 500,
        JSON.stringify(b.names[0]));
    check('best-selectedName-styleId-bounded',
        bounded(b.best, 80) && bounded(b.selectedName, 80) && bounded(b.styleId, 80));
    check('templateStyle-bounded-and-separate-from-donor',
        bounded(b.templateStyle, 80) && b.templateStyle.length === 80 &&
        b.templateStyle !== b.styleId);
    check('draft-shaped-and-bounded',
        eq(Object.keys(b.draft).sort(), ['banner_prompt', 'description', 'logo_prompt', 'name']) &&
        bounded(b.draft.name, 80) && bounded(b.draft.description, 20000) &&
        bounded(b.draft.logo_prompt, 20000) && bounded(b.draft.banner_prompt, 20000));
    check('updatedAt-bounded', bounded(b.updatedAt, 60) && b.updatedAt.length === 60,
        String(b.updatedAt && b.updatedAt.length));
    check('auto-shaped-and-bounded',
        !!b.auto &&
        eq(Object.keys(b.auto).sort(), ['best', 'draft', 'names', 'selected_name']) &&
        b.auto.names.length === 2 &&
        b.auto.names.every((n) => bounded(n.name, 80) && bounded(n.why, 500)) &&
        bounded(b.auto.selected_name, 80) && bounded(b.auto.best, 80) &&
        bounded(b.auto.draft.description, 20000),
        JSON.stringify(Object.keys(b.auto || {})));

    /* Stage 8 stamps a visual-style tag on every suggestion row. Normalization
       used to rebuild rows as `{ name, why }` and silently drop it, so the
       badges showed right after Generate and vanished after a reload. */
    const styledNames = store.defaultChannel({
        brand: {
            names: [
                { name: 'Tagged', why: 'w', template_style: 'cinematic' },
                { name: 'Snake', why: 'w', templateStyle: 'paper' },
                { name: 'Plain', why: 'w' },
            ]
        }
    }).brand.names;
    check('names-keep-per-row-style-tag',
        styledNames[0].template_style === 'cinematic' &&
        styledNames[1].template_style === 'paper' &&
        !has(styledNames[2], 'template_style'),
        JSON.stringify(styledNames));
    const longRowStyle = store.defaultChannel({
        brand: { names: [{ name: 'X', why: 'w', template_style: 'y'.repeat(90) }] }
    }).brand.names[0].template_style;
    check('names-row-style-bounded',
        bounded(longRowStyle, 40) && longRowStyle.length === 40,
        String(longRowStyle && longRowStyle.length));

    // names array must cap at 30
    const manyNames = Array.from({ length: 45 }, (_, i) => ({ name: 'Name-' + i, why: 'why' }));
    const capped = store.defaultChannel({ brand: { names: manyNames } }).brand.names;
    check('names-capped-at-30', capped.length === 30 && capped[0].name === 'Name-0' &&
        capped[29].name === 'Name-29', String(capped.length));
}

// --- 4. `auto` only when source has auto ---------------------------------
if (store) {
    const withoutAuto = store.defaultChannel({ brand: { best: 'x' } }).brand;
    const nullAuto = store.defaultChannel({ brand: { auto: null } }).brand;
    const emptyAuto = store.defaultChannel({ brand: { auto: {} } }).brand;
    check('auto-absent-when-not-in-source', !has(withoutAuto, 'auto'));
    check('auto-absent-when-null', !has(nullAuto, 'auto'));
    check('auto-present-when-empty-object',
        has(emptyAuto, 'auto') && eq(emptyAuto.auto.names, []) &&
        emptyAuto.auto.best === '' && emptyAuto.auto.selected_name === '');
}

// --- 4b. CDI snake_case input aliases map to canonical persisted keys -----
if (store) {
    const sel = 'Alias Selected ' + long(200, 'a');
    const ts = '2026-12-01T00:00:00.000Z' + long(100, 'g');
    const autoSel = 'Auto Camel ' + long(200, 'c');
    const aliased = store.defaultChannel({
        brand: {
            selected_name: sel,
            generated_at: ts,
            auto: { selectedName: autoSel },
        },
    }).brand;
    check('cdi-alias-selected-name-to-selectedName',
        aliased.selectedName === sel.slice(0, 80) && !has(aliased, 'selected_name'),
        aliased.selectedName);
    check('cdi-alias-generated-at-to-updatedAt',
        aliased.updatedAt === ts.slice(0, 60) && !has(aliased, 'generated_at'),
        aliased.updatedAt);
    check('cdi-alias-auto-camel-to-selected_name',
        aliased.auto.selected_name === autoSel.slice(0, 80),
        aliased.auto.selected_name);
}

// --- 5. malformed enrichment never throws, stays bounded -----------------
if (store) {
    let malformed = null;
    const ok = throwless(() => {
        malformed = store.defaultChannel({
            brand: {
                names: ['oops', 42, null, { name: ['bad'], why: { nested: true } },
                    { name: '  Keep Me  ', why: 7 }],
                best: { not: 'a string' },
                selectedName: [1, 2, 3],
                styleId: 99,
                templateStyle: { deep: true },
                updatedAt: { deep: true },
                draft: { name: ['x'], description: null, logo_prompt: 5, banner_prompt: [] },
                auto: 'not-an-object',
            },
        });
    }, 'malformed-brand-does-not-throw');
    if (ok) {
        check('malformed-brand-does-not-throw', true);
        const b = malformed.brand;
        check('malformed-names-safe',
            b.names.length === 2 &&
            b.names[0].name === 'bad' && b.names[0].why === '[object Object]' &&
            b.names[1].name === 'Keep Me' && b.names[1].why === '7',
            JSON.stringify(b.names));
        check('malformed-scalars-coerced',
            bounded(b.best, 80) && bounded(b.selectedName, 80) &&
            bounded(b.styleId, 80) && bounded(b.templateStyle, 80) && bounded(b.updatedAt, 60));
        check('malformed-draft-safe',
            eq(Object.keys(b.draft).sort(), ['banner_prompt', 'description', 'logo_prompt', 'name']) &&
            bounded(b.draft.description, 20000));
        check('malformed-auto-absent', !has(b, 'auto'));
    }
}

// --- 6. save/load round trip in the isolated temp dir --------------------
if (store) {
    let roundTripOk = false;
    const ok = throwless(() => {
        store.save({ channels: [richChannel] });
        const loaded = store.load();
        const savedBrand = store.defaultChannel(richChannel).brand;
        roundTripOk = loaded.channels.length === 1 &&
            eq(loaded.channels[0].brand, savedBrand);
        check('roundtrip-legacy-fields',
            loaded.channels[0].brand.name === 'Legacy Brand Name' &&
            loaded.channels[0].brand.generatedBy === 'legacy-generator');
        check('roundtrip-names-survive',
            eq(loaded.channels[0].brand.names.map((n) => n.name), ['Alpha', 'Beta', 'Gamma']));
        check('roundtrip-auto-survive',
            !!loaded.channels[0].brand.auto && loaded.channels[0].brand.auto.names.length === 2);
    }, 'save-load-roundtrip-runs');
    if (ok) {
        check('save-load-roundtrip-runs', true);
        check('roundtrip-brand-deep-equal', roundTripOk,
            roundTripOk ? '' : 'brand changed across save/load');
    }
}

// --- 7. real engine actions agree with the UI helpers --------------------
// The engine loads its state once at require time, so seed every parent
// channel first. This harness uses the real dispatch(), not a stub.
const CDI_PATH = path.join(ROOT, 'src', 'app', 'assets', 'js', 'channel-draft-intelligence.js');

async function engineRegressions() {
    if (!store) return;
    const parentDefs = [
        { id: 'cdi-cafe', name: 'Café Lab' },
        { id: 'cdi-munich', name: 'München' },
        { id: 'cdi-japan', name: '日本' }
    ];
    const seed = store.defaultState();
    parentDefs.forEach((def) => {
        seed.channels.push(store.defaultChannel({
            id: def.id,
            name: def.name,
            source: '@' + def.id,
            research: [{ videos: [{ title: 'Video 1' }], topics: ['Topic 1'] }]
        }));
    });
    // Extra parents for the Stage 8 visual-style pass-through cases below.
    ['style-pick', 'style-auto', 'style-bogus'].forEach((id) => {
        seed.channels.push(store.defaultChannel({
            id, name: id, source: '@' + id,
            research: [{ videos: [{ title: 'Video 1' }], topics: ['Topic 1'] }]
        }));
    });
    store.save(seed);

    let Engine = null, CDI = null;
    try { Engine = require('../src/engine/autopilotEngine'); }
    catch (e) { check('engine-module-loads', false, String(e && e.message || e)); }
    if (Engine) check('engine-module-loads', true);
    try { CDI = require(CDI_PATH); }
    catch (e) { check('engine-shares-cdi-helper', false, String(e && e.message || e)); }
    if (!Engine || !CDI) return;
    check('engine-shares-cdi-helper', typeof CDI.persistedHandleOf === 'function');

    let japanHandle = null;
    for (const def of parentDefs) {
        const res = await Engine.dispatch('brand-create', {
            id: def.id, draft: { name: def.name }, names: [def.name], howMany: 1
        });
        const child = res && res.ok && Array.isArray(res.channels) ? res.channels[0] : null;
        const expected = CDI.persistedHandleOf(def.name);
        check('engine-handle-' + def.id, !!child && child.handle === expected,
            child ? JSON.stringify({ name: child.name, handle: child.handle, expected }) :
                JSON.stringify(res).slice(0, 300));
        if (def.id === 'cdi-japan' && child) japanHandle = child.handle;
    }
    check('engine-non-latin-handle-no-bogus-at',
        japanHandle !== null && japanHandle.indexOf('@') < 0, JSON.stringify(japanHandle));

    /* Stage 8 lets the operator choose the visual style for the drafts it
       creates. `suggestStyle` can never return `documentary` or `auto`, so an
       unthreaded choice left the dropdown cosmetic. */
    const pickRes = await Engine.dispatch('brand-create', {
        id: 'style-pick', draft: { name: 'Style Pick' }, names: ['Style Pick'],
        howMany: 1, templateStyle: 'documentary'
    });
    const pickChild = pickRes && pickRes.ok && Array.isArray(pickRes.channels) ? pickRes.channels[0] : null;
    check('engine-brand-create-honours-picked-style',
        !!pickChild && pickChild.templateStyle === 'documentary',
        pickChild ? String(pickChild.templateStyle) : JSON.stringify(pickRes).slice(0, 200));

    const autoRes = await Engine.dispatch('brand-create', {
        id: 'style-auto', draft: { name: 'Auto Style' }, names: ['Auto Style'],
        howMany: 1, templateStyle: 'auto'
    });
    const autoChild = autoRes && autoRes.ok && Array.isArray(autoRes.channels) ? autoRes.channels[0] : null;
    check('engine-brand-create-auto-still-suggests',
        !!autoChild && ['clean', 'vintage', 'cinematic', 'data', 'paper'].indexOf(autoChild.templateStyle) >= 0,
        autoChild ? String(autoChild.templateStyle) : JSON.stringify(autoRes).slice(0, 200));

    const bogusRes = await Engine.dispatch('brand-create', {
        id: 'style-bogus', draft: { name: 'Bogus Style' }, names: ['Bogus Style'],
        howMany: 1, templateStyle: 'not-a-real-style'
    });
    const bogusChild = bogusRes && bogusRes.ok && Array.isArray(bogusRes.channels) ? bogusRes.channels[0] : null;
    check('engine-brand-create-rejects-unknown-style',
        !!bogusChild && bogusChild.templateStyle !== 'not-a-real-style' &&
            ['clean', 'vintage', 'cinematic', 'data', 'paper'].indexOf(bogusChild.templateStyle) >= 0,
        bogusChild ? String(bogusChild.templateStyle) : JSON.stringify(bogusRes).slice(0, 200));

    // Bug 3 engine half: custom:true with an empty prompt is an explicit
    // "write nothing" override, while no custom flag keeps the built-in writer.
    const emptyRes = await Engine.dispatch('brand-generate', {
        id: 'cdi-cafe', step: 'description', prompt: '', custom: true
    });
    check('engine-empty-custom-writes-nothing',
        !!emptyRes && emptyRes.ok === true && emptyRes.text === '',
        JSON.stringify(emptyRes && emptyRes.text));
    const defaultRes = await Engine.dispatch('brand-generate', {
        id: 'cdi-cafe', step: 'description'
    });
    check('engine-default-writer-intact',
        !!defaultRes && defaultRes.ok === true && typeof defaultRes.text === 'string' &&
            defaultRes.text.length > 0,
        JSON.stringify(defaultRes && defaultRes.text).slice(0, 200));
}

function finish() {
    try { fs.rmSync(tempDir, { recursive: true, force: true }); } catch (_) { /* best effort */ }
    console.log('---');
    console.log('PASS ' + pass + ' / FAIL ' + fail);
    process.exit(fail ? 1 : 0);
}

engineRegressions().then(finish, (err) => {
    check('engine-regressions-threw', false, String((err && err.stack) || err).split('\n')[0]);
    finish();
});
