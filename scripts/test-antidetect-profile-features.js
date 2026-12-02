'use strict';
/* Real-Electron integration harness for anti-detect profile management.
 * Proves that every Edit field is persisted, each profile has a unique seed,
 * GPU vendor/renderer pairs stay coherent, proxy credentials are encrypted,
 * WebShare-style proxy lists are usable, and clone/cookie tools work.
 */
const { app, dialog } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-ad-features-'));
process.env.VIDPULSE_ANTIDETECT_DIR = TMP;
app.setPath('userData', path.join(TMP, 'electron-userdata'));
const ROOT = path.resolve(__dirname, '..');
const engine = require(path.join(ROOT, 'src', 'engine', 'antidetectEngine.js'));

let pass = 0;
let fail = 0;
function check(name, condition, detail) {
    if (condition) { pass++; console.log('PASS ' + name + (detail ? ' ' + detail : '')); }
    else { fail++; console.log('FAIL ' + name + (detail ? ' ' + detail : '')); }
}
function ok(result, name) {
    check(name, !!result && result.ok !== false,
        result && result.ok === false ? result.code + ':' + result.message : '');
    return result && result.ok !== false ? result : null;
}
function readJson(file) { return JSON.parse(fs.readFileSync(file, 'utf8')); }
function profileDir(root, id) { return path.join(root, 'profiles', id); }

const GPU_VENDOR = 'NVIDIA';
const GPU_RENDERER = 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11 vs_5_0 ps_5_0, D3D11)';

app.whenReady().then(async () => {
    const initial = ok(engine.state(), 'engine-state');
    const root = initial && initial.root;
    check('temporary-root-under-test-folder', !!root && path.resolve(root).toLowerCase().startsWith(path.resolve(TMP).toLowerCase()), root);

    // A persisted "running" status with no live window is stale after a restart.
    // Write one by hand (no window opened) and prove init() sweeps it to closed.
    const staleId = 'adp_' + Date.now() + '_a1b2c3d4';
    const staleDir = profileDir(root, staleId);
    fs.mkdirSync(staleDir, { recursive: true });
    const staleFile = path.join(staleDir, 'profile.json');
    fs.writeFileSync(staleFile, JSON.stringify({
        schemaVersion: 1,
        id: staleId,
        name: 'Stale Status Probe',
        createdAt: new Date().toISOString(),
        status: 'running',
        template: 'windows11',
        locale: 'en-US',
        timezone: 'UTC'
    }), 'utf8');
    const beforeSweep = ok(engine.state(), 'state-before-stale-sweep');
    const staleBefore = (beforeSweep.profiles || []).find((p) => p.id === staleId);
    check('stale-profile-persisted-as-running', !!staleBefore && staleBefore.status === 'running',
        staleBefore ? staleBefore.status : 'not listed');
    engine.init();
    const afterSweep = ok(engine.state(), 'state-after-stale-sweep');
    const staleAfter = (afterSweep.profiles || []).find((p) => p.id === staleId);
    check('init-reconciles-stale-status-to-closed', !!staleAfter && staleAfter.status === 'closed',
        staleAfter ? staleAfter.status : 'not listed');
    const sweptDoc = readJson(staleFile);
    check('init-persists-closed-on-disk', !!sweptDoc && sweptDoc.status === 'closed' &&
        sweptDoc.running === undefined,
        sweptDoc ? String(sweptDoc.status) : 'no document');
    // Keep the shipped profile-count assertions meaningful: remove the probe.
    fs.rmSync(staleDir, { recursive: true, force: true });

    // Each profile is created with a distinct locale/region identity set.
    // Values are synthetic only — no real proxy credentials are used here.
    const CREATE_IDENTITIES = {
        a: { country: 'US', city: 'New York', languageMode: 'manual', timezoneMode: 'manual', locale: 'en-US', timezone: 'UTC' },
        b: { country: 'DE', city: 'Berlin', languageMode: 'manual', timezoneMode: 'manual', locale: 'de-DE', timezone: 'Europe/Berlin' },
        c: { country: 'GB', city: 'London', languageMode: 'auto', timezoneMode: 'auto', locale: 'en-GB', timezone: 'Europe/London' }
    };
    const a = ok(engine.createProfile(Object.assign({ name: 'Feature A', note: 'first', template: 'windows11' }, CREATE_IDENTITIES.a)), 'create-profile-a');
    const b = ok(engine.createProfile(Object.assign({ name: 'Feature B', note: 'second', template: 'windows10' }, CREATE_IDENTITIES.b)), 'create-profile-b');
    const c = ok(engine.createProfile(Object.assign({ name: 'Feature C', note: 'third', template: 'windows11' }, CREATE_IDENTITIES.c)), 'create-profile-c');

    const ids = [a, b, c].filter(Boolean).map((p) => p.profile.id);
    const seeds = [a, b, c].filter(Boolean).map((p) => Number(p.profile.identitySeed));
    check('three-profiles-created', ids.length === 3 && new Set(ids).size === 3);
    check('identity-seeds-are-unique', seeds.length === 3 && new Set(seeds).size === 3, seeds.join(','));

    // Locked to the canonical dispatch: engine.openProfile({id, action}).
    // No 16th export and no 14th antidetect channel are used for focus/close.
    const antidetectProfileOpen = (request) => engine.openProfile(request);
    check('open-action-api-resolved', typeof engine.openProfile === 'function',
        'engine.openProfile({id,action})');
    // Profile B is never opened in this harness, so both actions must be safe.
    const closeNever = await antidetectProfileOpen({ id: b.profile.id, action: 'close' });
    check('open-action-close-never-opened-ok', !!closeNever && closeNever.ok === true &&
        closeNever.closed === false,
        closeNever ? JSON.stringify({ ok: closeNever.ok, closed: closeNever.closed }) : 'no result');
    const focusNever = await antidetectProfileOpen({ id: b.profile.id, action: 'focus' });
    check('open-action-focus-never-opened-safe-failure', !!focusNever && focusNever.ok === false &&
        focusNever.code === 'E_NOT_OPEN' && focusNever.message === 'Profile is not open.' &&
        !/[\\/][A-Za-z]:[\\/]|\bError:|\bstack\b|\bqaSecret\b/i.test(focusNever.message),
        focusNever ? focusNever.code + ':' + focusNever.message : 'no result');
    check('open-action-never-opened-did-not-open-window',
        (await engine.state()).profiles.every((p) => p.id !== b.profile.id || p.status !== 'open'));

    // Assert the create-time locale fields were persisted to profile.json and
    // reflected in the derived fingerprint, with a matching unique seed.
    [['a', a], ['b', b], ['c', c]].forEach(([label, created]) => {
        if (!created) { check('create-identity-' + label, false, 'profile not created'); return; }
        const expected = CREATE_IDENTITIES[label];
        const d = ok(engine.profileDetail({ id: created.profile.id }), 'create-detail-' + label);
        check('create-identity-' + label, !!d &&
            d.profile.country === expected.country && d.profile.city === expected.city &&
            d.profile.languageMode === expected.languageMode && d.profile.timezoneMode === expected.timezoneMode &&
            d.profile.locale === expected.locale && d.profile.timezone === expected.timezone &&
            d.fingerprint.country === expected.country && d.fingerprint.city === expected.city &&
            d.fingerprint.language === expected.locale && d.fingerprint.timezone === expected.timezone &&
            Number(d.profile.identitySeed) === Number(d.fingerprint.seed));
        const persisted = readJson(path.join(profileDir(root, created.profile.id), 'profile.json'));
        check('create-identity-persisted-' + label, !!persisted &&
            persisted.country === expected.country && persisted.city === expected.city &&
            persisted.languageMode === expected.languageMode && persisted.timezoneMode === expected.timezoneMode);
    });

    const detail = ok(engine.profileDetail({ id: a.profile.id }), 'profile-detail');
    check('detail-contains-all-edit-groups', !!detail &&
        ['identitySeed', 'cpuThreads', 'ramGb', 'gpuVendor', 'gpuRenderer', 'cameraNoiseSeed',
            'audioNoiseSeed', 'clientRectsSeed', 'webglNoiseSeed', 'cameraCount', 'micCount',
            'speakerCount', 'fonts', 'country', 'city', 'timezone', 'language']
            .every((key) => detail.fingerprint[key] !== undefined || detail.profile[key] !== undefined));

    const badGpu = engine.updateProfile({
        id: a.profile.id,
        gpuVendor: 'NVIDIA',
        gpuRenderer: 'ANGLE (Intel, Intel(R) UHD Graphics 630 Direct3D11 vs_5_0 ps_5_0, D3D11)'
    });
    check('mismatched-gpu-pair-rejected', badGpu && badGpu.ok === false && badGpu.code === 'E_INVALID_INPUT',
        badGpu ? badGpu.code : 'no result');

    const updated = ok(engine.updateProfile({
        id: a.profile.id,
        name: 'Feature A Edited',
        note: 'edited note',
        identitySeed: 987654321,
        cpuThreads: 12,
        ramGb: 32,
        gpuVendor: GPU_VENDOR,
        gpuRenderer: GPU_RENDERER,
        screenWidth: 2560,
        screenHeight: 1440,
        cameraNoiseSeed: 111111,
        audioNoiseSeed: 222222,
        clientRectsSeed: 333333,
        webglNoiseSeed: 444444,
        cameraCount: 2,
        micCount: 1,
        speakerCount: 3,
        fonts: ['Arial', 'Segoe UI', 'Verdana'],
        countryMode: 'manual',
        country: 'US',
        city: 'Seattle',
        timezoneMode: 'manual',
        timezone: 'America/Los_Angeles',
        languageMode: 'manual',
        language: 'en-US',
        webrtcMode: 'disabled',
        geolocation: { latitude: 47.6062, longitude: -122.3321 },
        dnt: true,
        proxy: { enabled: true, type: 'http', host: 'proxy.test', port: 8080 }
    }), 'update-all-edit-fields');

    const after = ok(engine.profileDetail({ id: a.profile.id }), 'profile-detail-after-update');
    check('edit-fields-persisted', !!after &&
        after.profile.name === 'Feature A Edited' &&
        after.profile.note === 'edited note' &&
        Number(after.profile.identitySeed) === 987654321 &&
        Number(after.fingerprint.seed) === 987654321 &&
        after.fingerprint.cpuThreads === 12 && after.fingerprint.ramGb === 32 &&
        after.fingerprint.gpuVendor === GPU_VENDOR && after.fingerprint.gpuRenderer === GPU_RENDERER &&
        after.fingerprint.screenWidth === 2560 && after.fingerprint.screenHeight === 1440 &&
        after.fingerprint.cameraNoiseSeed === 111111 && after.fingerprint.audioNoiseSeed === 222222 &&
        after.fingerprint.clientRectsSeed === 333333 && after.fingerprint.webglNoiseSeed === 444444 &&
        after.fingerprint.cameraCount === 2 && after.fingerprint.micCount === 1 &&
        after.fingerprint.speakerCount === 3 && after.fingerprint.fonts.length === 3 &&
        after.profile.country === 'US' && after.profile.city === 'Seattle' &&
        after.profile.timezone === 'America/Los_Angeles' && after.fingerprint.language === 'en-US' &&
        after.fingerprint.webrtcMode === 'disabled' && after.fingerprint.dnt === true &&
        Number(after.fingerprint.geolocation.latitude) === 47.6062,
        JSON.stringify({
            name: after.profile.name, seed: after.profile.identitySeed,
            cpu: after.fingerprint.cpuThreads, ram: after.fingerprint.ramGb,
            gpuVendor: after.fingerprint.gpuVendor, gpuRenderer: after.fingerprint.gpuRenderer,
            screen: [after.fingerprint.screenWidth, after.fingerprint.screenHeight],
            noise: [after.fingerprint.cameraNoiseSeed, after.fingerprint.audioNoiseSeed,
                after.fingerprint.clientRectsSeed, after.fingerprint.webglNoiseSeed],
            devices: [after.fingerprint.cameraCount, after.fingerprint.micCount, after.fingerprint.speakerCount],
            fonts: after.fingerprint.fonts, country: after.profile.country, city: after.profile.city,
            timezone: after.profile.timezone, language: after.profile.language,
            webrtc: after.fingerprint.webrtcMode, dnt: after.fingerprint.dnt,
            geo: after.fingerprint.geolocation
        }));

    // countryMode must round-trip through profileDetail() and be persisted to
    // profile.json by updateProfile(); only auto|manual are valid.
    check('edit-countryMode-returned', !!after && after.profile.countryMode === 'manual',
        after ? String(after.profile.countryMode) : 'no detail');
    const persistedEditProfile = readJson(path.join(profileDir(root, a.profile.id), 'profile.json'));
    check('edit-countryMode-persisted', !!persistedEditProfile &&
        persistedEditProfile.countryMode === 'manual',
        persistedEditProfile ? String(persistedEditProfile.countryMode) : 'no profile.json');
    const badCountryMode = engine.updateProfile({ id: a.profile.id, countryMode: 'sometimes' });
    check('invalid-countryMode-rejected', badCountryMode && badCountryMode.ok === false &&
        badCountryMode.code === 'E_INVALID_INPUT',
        badCountryMode ? badCountryMode.code : 'no result');

    // Geolocation must be clearable: the update above set real coordinates, so
    // sending nulls must persist empty latitude/longitude back to fingerprint.json.
    const clearedGeo = ok(engine.updateProfile({
        id: a.profile.id,
        geolocation: { latitude: null, longitude: null }
    }), 'geolocation-clear');
    const clearedDetail = ok(engine.profileDetail({ id: a.profile.id }), 'geolocation-clear-detail');
    check('geolocation-set-then-cleared', !!clearedDetail &&
        clearedDetail.fingerprint.geolocation.latitude === null &&
        clearedDetail.fingerprint.geolocation.longitude === null,
        clearedDetail ? JSON.stringify(clearedDetail.fingerprint.geolocation) : 'no detail');
    const clearedFp = readJson(path.join(profileDir(root, a.profile.id), 'fingerprint.json'));
    check('geolocation-clear-persisted', !!clearedFp &&
        clearedFp.geolocation.latitude === null && clearedFp.geolocation.longitude === null,
        clearedFp ? JSON.stringify(clearedFp.geolocation) : 'no fingerprint');

    // Out-of-range coordinates must be rejected rather than silently accepted.
    const badLat = engine.updateProfile({
        id: a.profile.id, geolocation: { latitude: 91, longitude: 0 }
    });
    check('invalid-latitude-rejected', badLat && badLat.ok === false &&
        badLat.code === 'E_INVALID_INPUT', badLat ? badLat.code : 'no result');
    const badLon = engine.updateProfile({
        id: a.profile.id, geolocation: { latitude: 0, longitude: 181 }
    });
    check('invalid-longitude-rejected', badLon && badLon.ok === false &&
        badLon.code === 'E_INVALID_INPUT', badLon ? badLon.code : 'no result');

    // Legacy saved vendors ("Google Inc. (NVIDIA)") must be migrated to the
    // plain company name on detail, persisted to fingerprint.json, and must
    // not change the identity seed.
    const legacyFpPath = path.join(profileDir(root, b.profile.id), 'fingerprint.json');
    const legacyFpBefore = readJson(legacyFpPath);
    const legacySeed = Number(legacyFpBefore.seed);
    legacyFpBefore.webgl.vendor = 'Google Inc. (NVIDIA)';
    legacyFpBefore.webgl.renderer = GPU_RENDERER;
    fs.writeFileSync(legacyFpPath, JSON.stringify(legacyFpBefore), 'utf8');
    const legacyDetail = ok(engine.profileDetail({ id: b.profile.id }), 'legacy-vendor-detail');
    check('legacy-vendor-migrated-in-detail', !!legacyDetail &&
        legacyDetail.fingerprint.gpuVendor === 'NVIDIA',
        legacyDetail ? String(legacyDetail.fingerprint.gpuVendor) : 'no detail');
    const legacyFpAfter = readJson(legacyFpPath);
    check('legacy-vendor-migrated-persisted', !!legacyFpAfter &&
        legacyFpAfter.webgl.vendor === 'NVIDIA' &&
        Number(legacyFpAfter.seed) === legacySeed,
        legacyFpAfter ? legacyFpAfter.webgl.vendor + ' seed=' + legacyFpAfter.seed : 'no fingerprint');

    const allState = ok(engine.state(), 'state-after-update');
    const allSeeds = (allState.profiles || []).map((p) => Number(p.identitySeed));
    check('seed-remains-unique-after-edit', new Set(allSeeds).size === allSeeds.length, allSeeds.join(','));

    const proxyFile = path.join(TMP, 'synthetic-proxies.txt');
    fs.writeFileSync(proxyFile, '198.51.100.10:8080:qaUser:qaSecret\n203.0.113.20:1080:qaUser:qaSecret\n', 'utf8');
    const originalDialog = dialog.showOpenDialog;
    let picked = null;
    try {
        Object.defineProperty(dialog, 'showOpenDialog', {
            configurable: true, value: async () => ({ canceled: false, filePaths: [proxyFile] })
        });
        picked = await engine.pickProxyFile();
    } finally {
        Object.defineProperty(dialog, 'showOpenDialog', {
            configurable: true, value: originalDialog
        });
    }
    ok(picked, 'proxy-file-pick');
    check('proxy-file-masks-username', !!picked && Array.isArray(picked.entries) &&
        picked.entries.length === 2 && picked.entries.every((e) => String(e.usernameMasked || '').includes('***')) &&
        JSON.stringify(picked).indexOf('qaSecret') === -1);

    if (picked && picked.token) {
        const proxyApplied = ok(engine.updateProfile({
            id: a.profile.id,
            proxyFileToken: picked.token,
            proxyFileIndex: 1
        }), 'proxy-file-entry-applied');
        check('proxy-entry-persisted', !!proxyApplied && proxyApplied.profile.proxyEnabled === true &&
            proxyApplied.profile.proxyPort === 1080);

        const proxyRaw = fs.readFileSync(path.join(profileDir(root, a.profile.id), 'proxy.json'), 'utf8');
        check('proxy-credentials-not-plaintext', proxyRaw.indexOf('qaSecret') === -1 &&
            proxyRaw.indexOf('qaUser') === -1 && proxyRaw.indexOf('usernameEncrypted') >= 0);

        const proxyDetail = ok(engine.profileDetail({ id: a.profile.id }), 'proxy-detail');
        check('proxy-detail-masks-credentials', !!proxyDetail && proxyDetail.proxy.hasCredentials === true &&
            String(proxyDetail.proxy.usernameMasked || '').includes('***') &&
            JSON.stringify(proxyDetail).indexOf('qaSecret') === -1);

        const reused = engine.updateProfile({ id: a.profile.id, proxyFileToken: picked.token, proxyFileIndex: 1 });
        check('proxy-token-consumed-once', reused && reused.ok === false, reused ? reused.code : 'no result');
    } else {
        check('proxy-file-entry-applied', false, 'no token returned');
    }

    const clone = ok(engine.cloneProfile({ id: a.profile.id }), 'clone-profile');
    if (clone) {
        const cloneDetail = ok(engine.profileDetail({ id: clone.profile.id }), 'clone-detail');
        check('clone-has-fresh-unique-seed', !!cloneDetail &&
            Number(cloneDetail.profile.identitySeed) !== 987654321 &&
            Number(cloneDetail.fingerprint.seed) > 0 &&
            Number(cloneDetail.profile.identitySeed) === Number(cloneDetail.fingerprint.seed));
        check('clone-is-closed', clone.profile.status === 'closed');
    }

    // Cookie tools now read Chrome's own store, so the profile must be open.
    const cookieProfileOpen = ok(await engine.openProfile({ id: a.profile.id, url: 'about:blank' }), 'cookie-profile-opened');
    check('cookie-profile-is-chrome', !!cookieProfileOpen && cookieProfileOpen.chrome === true);
    const jsonCookies = ok(await engine.exportCookies({ id: a.profile.id, format: 'json' }), 'export-json-cookies');
    const netscapeCookies = ok(await engine.exportCookies({ id: a.profile.id, format: 'netscape' }), 'export-netscape-cookies');
    check('cookies-formats-distinct', !!jsonCookies && !!netscapeCookies &&
        jsonCookies.content.trim().startsWith('{') &&
        netscapeCookies.content.indexOf('# Netscape HTTP Cookie File') === 0 &&
        jsonCookies.filename.endsWith('.json') && netscapeCookies.filename.endsWith('.txt'));
    ok(await engine.openProfile({ id: a.profile.id, action: 'close' }), 'cookie-profile-closed');

    const removed = ok(engine.removeProfile({ id: c.profile.id }), 'remove-profile');
    check('deleted-profile-stays-in-root', !!removed && String(removed.trashedTo).toLowerCase().startsWith(root.toLowerCase()));
    const finalState = ok(engine.state(), 'final-state');
    check('final-profile-count', !!finalState && finalState.profiles.length === 3,
        finalState ? String(finalState.profiles.length) : 'no state');

    console.log('---');
    console.log('PASS ' + pass + ' / FAIL ' + fail);
    app.exit(fail ? 1 : 0);
}).catch((e) => {
    console.error(e && e.stack ? e.stack : String(e));
    app.exit(1);
});
