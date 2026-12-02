'use strict';
/**
 * ROUND 40 static harness: YouTube Data API key store + IPC bridge + wiring.
 *   node scripts/test-youtube-data-api-key.js
 *
 * Plain Node only. Electron's safeStorage is mocked through require.cache, the
 * key material is synthetic and generated at runtime, and the real user data
 * directory is never touched. No secret is printed or written to a fixture.
 */
const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-r40-key-'));
process.env.VIDPULSE_SETTINGS_DIR = TMP;

// Avoid putting a Google key prefix literal in this file: the harness itself
// scans source files for that pattern.
const KEY_PREFIX = 'AI' + 'za';
const KEY_RE = new RegExp(KEY_PREFIX + '[A-Za-z0-9_-]{16,}');

let pass = 0;
let fail = 0;
function check(name, fn) {
    try { fn(); pass++; console.log('PASS ' + name); }
    catch (e) { fail++; console.log(`FAIL ${name} — ${String(e && e.message ? e.message : e)}`); }
}
function read(rel) {
    try { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); } catch (_) { return null; }
}
const has = (hay, needle) => !!hay && hay.indexOf(needle) >= 0;
const match = (hay, re) => !!hay && re.test(hay);

// ------------------------------------------------ mocked Electron safeStorage ---
const xor = (buf) => Buffer.from(buf).map((byte) => byte ^ 0x5a);
const storageState = { available: true };
const electronPath = require.resolve('electron', { paths: [ROOT] });
require.cache[electronPath] = {
    id: electronPath, filename: electronPath, loaded: true, children: [], paths: [],
    exports: {
        app: { getPath: (name) => (name === 'userData' ? TMP : path.join(TMP, String(name))) },
        safeStorage: {
            isEncryptionAvailable: () => storageState.available,
            encryptString: (value) => {
                if (!storageState.available) throw new Error('safeStorage unavailable');
                return xor(Buffer.from(String(value), 'utf8'));
            },
            decryptString: (buf) => {
                if (!storageState.available) throw new Error('safeStorage unavailable');
                return xor(Buffer.from(buf)).toString('utf8');
            }
        }
    }
};

const KEY_STORE_REL = 'src/engine/youtubeDataApiKey.js';
const KEY_STORE_ABS = path.join(ROOT, KEY_STORE_REL);
function freshStore() {
    delete require.cache[require.resolve(KEY_STORE_ABS)];
    return require(KEY_STORE_ABS);
}
function filesUnder(dir) {
    const out = [];
    const walk = (d) => {
        for (const entry of fs.readdirSync(d, { withFileTypes: true })) {
            const full = path.join(d, entry.name);
            if (entry.isDirectory()) walk(full);
            else if (entry.isFile()) out.push(full);
        }
    };
    if (fs.existsSync(dir)) walk(dir);
    return out;
}
function hasPlaintext(file, value) {
    try { return fs.readFileSync(file).includes(Buffer.from(value, 'utf8')); }
    catch (_) { return false; }
}
function plaintextLeaks(value) {
    return filesUnder(TMP).filter((f) => hasPlaintext(f, value));
}

const TEST_KEY = 'QaYouTubeDataKey_' + crypto.randomBytes(4).toString('hex') + '_END';
let store = null;
try { store = freshStore(); }
catch (e) { console.log('NOTE key store could not be loaded: ' + String(e && e.message ? e.message : e)); }

// ---------------------------------------------------------- key store contract ---
check('store-loads-with-expected-api', () => {
    assert(store, 'youtubeDataApiKey.js must be loadable in plain Node');
    ['getKey', 'isConfigured', 'status', 'saveKey'].forEach((fn) =>
        assert.strictEqual(typeof store[fn], 'function', fn + ' must be a function'));
});

check('status-starts-unconfigured', () => {
    assert.strictEqual(store.status().configured, false);
    assert.strictEqual(store.getKey(), null);
    assert.strictEqual(plaintextLeaks(TEST_KEY).length, 0);
});

check('saveKey-stores-encrypted-bytes', () => {
    const before = new Set(filesUnder(TMP));
    const res = store.saveKey(TEST_KEY);
    assert.strictEqual(res.configured, true);
    const added = filesUnder(TMP).filter((f) => !before.has(f));
    assert(added.length > 0, 'an encrypted key file must be written');
    assert(added.some((f) => fs.statSync(f).size > 0), 'encrypted key file must not be empty');
    assert.strictEqual(plaintextLeaks(TEST_KEY).length, 0, 'plaintext key must never be on disk');
});

check('status-returns-masked-only', () => {
    const status = store.status();
    assert.strictEqual(status.configured, true);
    assert(status.masked, 'masked preview must be present');
    assert(status.masked.endsWith(TEST_KEY.slice(-4)), 'mask may only reveal the last four characters');
    assert(!status.masked.includes(TEST_KEY), 'mask must not contain the full key');
    assert(status.masked.length < TEST_KEY.length, 'mask must be shorter than the key');
    const wire = JSON.stringify(status);
    assert(!wire.includes(TEST_KEY), 'status payload must never contain the raw key');
    assert(Object.keys(status).every((k) => k !== 'apiKey' && k !== 'key'), 'status must have no key field');
});

check('getKey-returns-value-in-main-process', () => {
    assert.strictEqual(store.getKey(), TEST_KEY);
    assert.strictEqual(store.isConfigured(), true);
});

check('clear-removes-key', () => {
    let cleared = false;
    for (const value of [null, '']) {
        try { store.saveKey(value); cleared = true; break; } catch (_) { /* try next clear form */ }
    }
    assert(cleared, 'clear must be accepted');
    assert.strictEqual(store.getKey(), null);
    assert.strictEqual(store.status().configured, false);
    assert.strictEqual(plaintextLeaks(TEST_KEY).length, 0);
});

check('fail-closed-when-safeStorage-unavailable', () => {
    storageState.available = true;
    store = freshStore();
    store.saveKey(TEST_KEY);
    assert.strictEqual(store.getKey(), TEST_KEY);
    storageState.available = false;
    store = freshStore();
    assert.strictEqual(store.getKey(), null, 'no key may be read without safeStorage');
    assert.strictEqual(store.status().configured, false, 'must never claim configured without safeStorage');
    let threw = false;
    let code = '';
    try {
        store.saveKey('QaSecondKey_' + crypto.randomBytes(3).toString('hex'));
    } catch (e) {
        threw = true;
        code = (e && e.code) || '';
    }
    assert(threw, 'saveKey must reject when safeStorage is unavailable');
    assert.strictEqual(plaintextLeaks(TEST_KEY).length, 0, 'no plaintext fallback on disk');
    assert.strictEqual(store.getKey(), null);
    storageState.available = true;
    try { store.saveKey(null); } catch (_) { /* best-effort cleanup */ }
    console.log('NOTE fail-closed error code: ' + (code || '(none)'));
});

// --------------------------------------------------------- IPC / bridge contract ---
const mainSrc = read('main.js');
const preloadSrc = read('preload.js');
const CHANNELS = {
    'yt-data-key-status': 'ytDataKeyStatus',
    'yt-data-key-save': 'ytDataKeySave',
    'yt-data-key-test': 'ytDataKeyTest',
    'yt-data-channel-lookup': 'ytDataChannelLookup'
};
Object.entries(CHANNELS).forEach(([channel, bridge]) => {
    check('main-ipc-' + channel, () => {
        assert(match(mainSrc, new RegExp("ipcMain\\.handle\\(\\s*['\"]" + channel + "['\"]")),
            'main.js must register ' + channel);
    });
    check('preload-bridge-' + bridge, () => {
        assert(has(preloadSrc, bridge), 'preload.js must expose ' + bridge);
        assert(match(preloadSrc, new RegExp("['\"]" + channel + "['\"]")),
            'preload.js must invoke ' + channel);
    });
});

// ROUND 43: the same key store now powers competitor thumbnail discovery.
const apiSrc = read('src/engine/youtubeDataApi.js');
check('youtube-data-api-lists-recent-videos', () => {
    assert(apiSrc, 'youtubeDataApi.js must exist');
    assert(has(apiSrc, 'SEARCH_ENDPOINT') && has(apiSrc, 'listRecentVideos'),
        'recent-video listing must be present');
    assert(has(apiSrc, 'sanitizeVideo') && has(apiSrc, 'channelId'),
        'video results must be scoped to a channel and sanitized');
    assert(!match(apiSrc, /console\.(?:log|warn|error)\([^)]*key/i),
        'the API module must never log the key');
});

// ------------------------------------------------------------- no secret literal ---
function jsSources() {
    const out = ['main.js', 'preload.js'];
    const walk = (dir, rel) => {
        for (const entry of fs.readdirSync(path.join(ROOT, rel), { withFileTypes: true })) {
            const relPath = rel + '/' + entry.name;
            if (entry.isDirectory()) walk(dir, relPath);
            else if (entry.isFile() && entry.name.endsWith('.js')) out.push(relPath);
        }
    };
    walk(ROOT, 'src');
    // Pre-existing, out-of-scope legacy hard-coded public web key (ROUND 33 era).
    const exempt = new Set(['src/engine/gvidsTtsEngine.js']);
    return out.filter((rel) => !exempt.has(rel));
}
check('no-literal-google-key-in-round40-source', () => {
    const offenders = jsSources().filter((rel) => match(read(rel), KEY_RE));
    assert(offenders.length === 0, 'literal key pattern found in: ' + offenders.join(', '));
});
check('harness-does-not-write-raw-key', () => {
    const evidence = JSON.stringify({ status: store ? store.status() : null });
    assert(!evidence.includes(TEST_KEY));
    assert(!plaintextLeaks(TEST_KEY).length);
});

// ------------------------------------------------------------- ROUND 40 wiring ---
const apSrc = read('src/engine/autopilotEngine.js');
const keylessSrc = read('src/engine/keylessMediaEngine.js');
let AP = null;
try { AP = require(path.join(ROOT, 'src', 'engine', 'autopilotEngine.js')); }
catch (e) { console.log('NOTE autopilotEngine not loadable: ' + String(e && e.message ? e.message : e)); }

check('autopilot-exposes-setJobQueue', () => {
    assert(AP && typeof AP.setJobQueue === 'function', 'autopilotEngine.setJobQueue must be exported');
});

function runStartSection(src) {
    const start = src && src.indexOf("case 'run-start'");
    if (!src || start < 0) return '';
    const end = src.indexOf("case 'run-control'", start);
    return src.slice(start, end > start ? end : start + 6000);
}
// The 30s payload is built in a shared helper (buildTestRenderPayload) that
// run-start calls; assert the helper body and the call site together.
const runSrc = runStartSection(apSrc);
check('run-start-payload-has-30s-web-fields', () => {
    assert(runSrc, "autopilotEngine must implement case 'run-start'");
    assert(match(runSrc, /buildTestRenderPayload\s*\(/), 'run-start must build the test render payload');
    assert(match(apSrc, /function buildTestRenderPayload\s*\(/), 'payload builder must exist');
    assert(match(apSrc, /video_length\s*:\s*30/), 'video_length must be 30');
    assert(match(apSrc, /image_source\s*:\s*['"]web['"]/), "image_source must be 'web'");
    assert(match(apSrc, /noStockFallback\s*:\s*true/), 'noStockFallback must be true');
});
check('run-start-payload-has-both-providers', () => {
    assert(match(apSrc, /web_image_providers\s*:/), 'web_image_providers must be set');
    assert(match(apSrc, /['"]bing['"]/) && match(apSrc, /['"]google_images['"]/),
        'both bing and google_images must be present');
});
check('keyless-media-honours-opts', () => {
    assert(match(keylessSrc, /opts\.providers/), 'searchWeb must honour opts.providers');
    assert(match(keylessSrc, /noStockFallback/), 'searchWeb must honour noStockFallback');
});
check('thumbnail-direction-survives-project-handoff', () => {
    const workerSrc = read('src/engine/localPipelineWorker.js');
    assert(match(workerSrc, /thumbnail_prompt:\s*String\(payload\.thumbnail_prompt/),
        'project.json must carry the explicit thumbnail prompt');
    assert(match(workerSrc, /payload\.thumbnail_prompt\s*\|\|\s*youtube\.thumbnail_prompt/),
        'render must prefer the explicit workflow prompt');
});

const qualityCandidates = [
    'src/engine/autopilotQuality.js',
    'src/engine/autopilotQualityEngine.js',
    'src/engine/autopilotQualityReport.js'
];
const qualityRel = qualityCandidates.find((rel) => fs.existsSync(path.join(ROOT, rel)));
check('autopilot-quality-module-exists', () => {
    assert(qualityRel, 'an autopilot quality module must exist');
    const src = read(qualityRel);
    ['checkIdea', 'checkScript', 'checkMetadata', 'checkThumbnail'].forEach((fn) =>
        assert(has(src, fn), qualityRel + ' must export ' + fn));
    ['passed', 'score', 'issues'].forEach((field) =>
        assert(has(src, field), qualityRel + ' reports must carry ' + field));
    let Quality = null;
    try { Quality = require(path.join(ROOT, qualityRel)); } catch (_) { /* reported below */ }
    assert(Quality && ['checkIdea', 'checkScript', 'checkMetadata', 'checkThumbnail']
        .every((fn) => typeof Quality[fn] === 'function'), 'quality module must load with four checks');
    const report = Quality.checkIdea({ title: 'A clear enough test title', summary: 'A summary long enough to satisfy the basic idea check.' });
    assert(report && typeof report.passed === 'boolean' &&
        Number.isInteger(report.score) && report.score >= 0 && report.score <= 100 &&
        Array.isArray(report.issues), 'report shape must be {passed, score, issues}');
});

const accountsUi = read('src/app/assets/js/antigravity.js');
check('accounts-ui-has-key-card-ids', () => {
    ['youtube-data-key-card|yt-data-key-card', 'yt-data-api-key-input', 'yt-data-key-status',
        'yt-data-key-save', 'yt-data-key-test', 'yt-data-key-clear'].forEach((id) =>
        assert(match(accountsUi, new RegExp(id.replace(/[-]/g, '[-_]'))), 'missing UI id: ' + id));
    assert(has(accountsUi, 'ytDataKeyStatus') && has(accountsUi, 'ytDataKeySave') &&
        has(accountsUi, 'ytDataKeyTest'), 'Accounts UI must use the ytDataKey* bridge');
});
const apHome = read('src/app/assets/js/ap-home.js');
check('ap-home-has-test-mode-and-provider-ids', () => {
    ['ap2-home-test-mode', 'ap2-home-provider-bing', 'ap2-home-provider-google',
        'home-test-mode', 'home-provider'].forEach((id) =>
        assert(has(apHome, id), 'missing ap-home id: ' + id));
    assert(has(apHome, 'google_images') && has(apHome, 'bing'));
});

// ROUND 40 reviewer guards: provider normalization, add-path defaults and
// partial-queue reporting are behavioural, not just string checks.
check('provider-normalizer-avoids-map-index-truncation', () => {
    assert(match(apSrc, /\.map\(\s*v\s*=>\s*str\(v\)\s*\)/),
        'normalizeWebProviders must wrap str in an arrow so Array.map index is not used as max length');
    assert(!match(apSrc, /\.map\(str\)/), 'bare .map(str) is forbidden');
    assert(match(apSrc, /webProviders:\s*normalizeWebProviders\(src\.webProviders\)/),
        'varietyDefaults must carry webProviders');
});

(async () => {
    let engine = null;
    try { engine = require(path.join(ROOT, 'src', 'engine', 'autopilotEngine.js')); } catch (e) { /* reported below */ }
    check('autopilot-engine-loads-for-behaviour-checks', () => assert(engine, 'autopilotEngine failed to load'));
    if (engine) {
        const queued = [];
        engine.setJobQueue({ enqueue(payload) { queued.push(payload); return { id: 'qa-' + queued.length }; } });
        const added = await engine.dispatch('channels-add', {
            source: 'https://www.youtube.com/@provider-qa', testMode: true, webProviders: ['google_images']
        });
        check('channels-add-keeps-single-provider', () => {
            assert(added && added.ok && added.channel, 'channels-add must return the saved channel');
            assert.deepStrictEqual(added.channel.webProviders, ['google_images']);
        });
        await engine.dispatch('run-start', { channelIds: [added.channel.id] });
        check('run-start-honours-single-provider', () => {
            assert.strictEqual(queued.length, 1, 'exactly one render job');
            assert.deepStrictEqual(queued[0].web_image_providers, ['google_images']);
        });

        await engine.dispatch('channels-update', { id: added.channel.id, patch: {
            thumbnailPrompt: 'QA workflow prompt', thumbnailReference: 'C:/qa-sheet.jpg',
            thumbnailTemplate: { sampleSize: 12 }
        } });
        await engine.dispatch('run-start', { channelIds: [added.channel.id] });
        check('thumbnail-workflow-fields-reach-render-payload', () => {
            const p = queued[queued.length - 1];
            assert.strictEqual(p.thumbnail_prompt, 'QA workflow prompt');
            assert.strictEqual(p.thumbnail_reference, 'C:/qa-sheet.jpg');
            assert(p.thumbnail_template && p.thumbnail_template.sampleSize === 12);
        });

        let calls = 0;
        engine.setJobQueue({ enqueue() { calls++; if (calls > 1) throw new Error('qa-queue-failure'); return { id: 'part-' + calls }; } });
        const a = await engine.dispatch('channels-add', { source: '@provider-qa-2', testMode: true, webProviders: ['bing'] });
        const b = await engine.dispatch('channels-add', { source: '@provider-qa-3', testMode: true, webProviders: ['bing'] });
        const partial = await engine.dispatch('run-start', { channelIds: [a.channel.id, b.channel.id] });
        check('run-start-partial-queue-error-is-reported', () => {
            assert(partial && partial.ok === true, 'queued work must be reported, not hidden behind a failure');
            assert(partial.partialError && /qa-queue-failure/.test(partial.partialError), 'partial error must be visible');
            assert.strictEqual(partial.realJobs.length, 1, 'only the successfully queued render is listed');
            assert.strictEqual(partial.jobs.length, 1, 'no display job is created for the rejected idea');
            assert.deepStrictEqual(partial.state.settings.runChannelIds, [a.channel.id]);
        });
    }
    // -------------------------------------------------------------------- done ---
    console.log('---');
    console.log(`PASS ${pass}`);
    console.log(`FAIL ${fail}`);
    console.log(`SUMMARY ROUND40 static pass=${pass} fail=${fail}`);
    try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (_) { /* best effort */ }
    process.exitCode = fail ? 1 : 0;
})().catch((e) => {
    console.log('FAIL behaviour-harness — ' + String(e && e.message ? e.message : e));
    console.log('---');
    console.log(`PASS ${pass}`);
    console.log(`FAIL ${fail + 1}`);
    process.exitCode = 1;
});
