'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Module = require('module');

const ROOT = path.resolve(__dirname, '..');
const LEGACY_HOST = ['vidpulse', 'ai', 'site'].join('');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-local-only-'));
const hits = [];

function hit(where) {
    hits.push(where);
    throw new Error('NETWORK ATTEMPT: ' + where);
}

function urlOf(args) {
    const first = args[0];
    if (first && typeof first === 'object' && !(first instanceof URL)) {
        return `${first.protocol || 'http:'}//${first.host || first.hostname || ''}${first.path || ''}`;
    }
    return String(first instanceof URL ? first.href : first);
}

function installStubs() {
    const http = require('http');
    const https = require('https');
    for (const mod of [http, https]) {
        const orig = mod.request;
        mod.request = function () { hit('node request ' + urlOf(arguments)); return orig.apply(this, arguments); };
        const origGet = mod.get;
        mod.get = function () { hit('node get ' + urlOf(arguments)); return origGet.apply(this, arguments); };
    }

    const axiosPath = require.resolve('axios', { paths: [ROOT] });
    const axiosStub = {
        get() { hit('axios.get'); },
        post() { hit('axios.post'); },
        request() { hit('axios.request'); },
        create() { return axiosStub; }
    };
    require.cache[axiosPath] = {
        id: axiosPath, filename: axiosPath, loaded: true, exports: axiosStub, children: [], paths: []
    };

    const electronPath = require.resolve('electron', { paths: [ROOT] });
    const electronStub = {
        app: {
            getPath() { return TMP; },
            getVersion() { return '1.1.53'; },
            isPackaged: true,
            whenReady() { return Promise.resolve(); },
            on() {},
            relaunch() {},
            exit() {}
        },
        session: {
            defaultSession: {
                protocol: { handle() {} },
                webRequest: { onBeforeRequest() {} }
            }
        },
        net: {
            fetch() { hit('net.fetch'); }
        },
        BrowserWindow: { getAllWindows() { return []; } }
    };
    require.cache[electronPath] = {
        id: electronPath, filename: electronPath, loaded: true, exports: electronStub, children: [], paths: []
    };
}

function fresh(rel) {
    const p = path.join(ROOT, rel);
    delete require.cache[require.resolve(p)];
    return require(p);
}

function read(rel) {
    return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

async function testApiClient() {
    const api = fresh('src/engine/apiClient.js');
    const started = await api.startDesktopJob({ id: 'local-test' });
    assert.equal(started.success, true, 'startDesktopJob must succeed locally');
    assert.ok(started.video_id, 'startDesktopJob must return a local video id');

    const noOps = [
        () => api.completeDesktopJob('v1', 1, 1),
        () => api.failDesktopJob('v1', 'x', false, 0),
        () => api.markDesktopReady('v1'),
        () => api.reportDesktopProgress('v1', 50, 'test'),
        () => api.logDesktopEvent('test'),
        () => api.reportFlowAccount('a', 'success')
    ];
    for (const fn of noOps) {
        const r = await fn();
        assert.equal(r.success, true, 'local no-op must succeed');
    }

    const blocked = [
        () => api.planScenes('v1', 'text', 'topic', '16:9'),
        () => api.imagePrompts('v1', [], 'topic'),
        () => api.fetchSceneAssets('v1', [], {}),
        () => api.searchMedia('v1', 'q', 'web', '16:9'),
        () => api.synthesizeHeyGen('v1', 'voice', 'text'),
        () => api.aiVideoStatus(),
        () => api.startAiVideo('v1', 1, 'p', '16:9'),
        () => api.pollAiVideo('j1'),
        () => api.postJson('/api/anything.php', {}),
        () => api.login('a@b.c', 'x'),
        () => api.register('a', 'a@b.c', 'x'),
        () => api.getProfile(),
        () => api.getHistory()
    ];
    for (const fn of blocked) {
        await assert.rejects(fn, (err) => err && err.code === 'LOCAL_ONLY', 'cloud method must reject LOCAL_ONLY');
    }
    assert.equal(hits.length, 0, 'apiClient must not attempt any network call');
    console.log('PASS api-client-local-only (' + blocked.length + ' cloud methods blocked, no network)');
}

async function testUpdater() {
    const updater = fresh('ota/updater.js');
    const root = updater.pickCodeRoot('BUNDLED_ROOT');
    assert.equal(root, 'BUNDLED_ROOT', 'pickCodeRoot must return bundled code');
    const api = updater.api('BUNDLED_ROOT', 'BUNDLED_ROOT');
    const apiStatus = await api.check();
    assert.ok(apiStatus && (apiStatus.status === 'current' || apiStatus.status === 'local-only'), 'api.check must be inert');
    assert.equal(hits.length, 0, 'updater must not attempt any network call');
    console.log('PASS updater-local-only (pickCodeRoot/api.check inert)');
}

async function testMasterKeys() {
    const mk = fresh('ota/master-keys.js');
    const offline = mk.offlineSession('dev-local-test');
    assert.ok(offline && offline.token && offline.user && offline.lease, 'offlineSession must return a session');
    assert.equal(offline.lease.is_local_offline, true, 'offline lease must be marked local');
    assert.ok(!String(offline.user.email || '').includes(LEGACY_HOST), 'offline email must not use legacy host');

    const checked = await mk.localCheck(offline.lease, 'dev-local-test');
    assert.ok(checked && checked.valid === true, 'localCheck must accept the offline lease');

    const bad = await mk.localActivate('NOT-A-KEY', 'dev-local-test');
    assert.equal(bad.success, false, 'invalid key must fail locally');
    assert.equal(hits.length, 0, 'master-keys helpers must not attempt network calls');
    console.log('PASS master-keys-local (offline session accepted, invalid key rejected locally)');
}

function walk(dir, out) {
    for (const name of fs.readdirSync(dir)) {
        if (['node_modules', 'dist', 'bin', '.git', '.workbuddy-ai'].includes(name)) continue;
        const p = path.join(dir, name);
        const stat = fs.statSync(p);
        if (stat.isDirectory()) walk(p, out);
        else if (/\.(js|json|html|md|php|cmd)$/i.test(name)) out.push(p);
    }
    return out;
}

function testSource() {
    const allowed = new Set([
        path.join(ROOT, 'ota', 'master-keys.js'),
        path.join(ROOT, 'src', 'engine', 'networkGuard.js'),
        path.join(ROOT, 'src', 'engine', 'localOnly.js'),
        path.join(ROOT, 'src', 'engine', 'presetRedirect.js'),
        path.join(ROOT, 'src', 'app', 'assets', 'js', 'api.js'),
        path.join(ROOT, 'src', 'app', 'assets', 'js', 'auth.js')
    ]);
    const found = [];
    for (const file of walk(ROOT, [])) {
        if (allowed.has(file)) continue;
        const text = fs.readFileSync(file, 'utf8');
        if (text.includes(LEGACY_HOST)) found.push(path.relative(ROOT, file));
    }
    assert.equal(found.length, 0, 'legacy host found in: ' + found.join(', '));

    const apiJs = read('src/app/assets/js/api.js');
    assert.ok(apiJs.includes('__VP_LOCAL_ONLY__'), 'api.js must declare local-only mode');
    assert.ok(/window\.fetch\s*=/.test(apiJs) || /window\.fetch\s*=/ .test(apiJs), 'api.js must install fetch shim');

    const authJs = read('src/app/assets/js/auth.js');
    assert.ok(!authJs.includes('REMOTE_API_BASE'), 'auth.js must not use REMOTE_API_BASE');

    const updateJs = read('src/app/assets/js/update-check.js');
    assert.ok(!/fetch\s*\(/.test(updateJs), 'update-check.js must not fetch');
    assert.ok(!updateJs.includes('app_patches') && !updateJs.includes('app_stats'), 'update-check.js must not call update endpoints');

    const html = read('src/app/index.html');
    assert.ok(html.includes('localLicenseActivate') || html.includes('localOfflineSession'), 'index.html must use local session helpers');

    const pkg = JSON.parse(read('package.json'));
    assert.ok(!pkg.scripts['publish:update'], 'dead publish:update script must be removed');

    for (const rel of ['src/app/js/desktop-adapter.js', 'src/app/assets/js/desktop-adapter.js']) {
        const text = read(rel);
        assert.ok(!text.includes('trial.php?action=consume'), rel + ' must not consume remote trial');
    }

    console.log('PASS source-local-only (no legacy links outside blocklist; fetch/update/license shims present)');
}

(async () => {
    installStubs();
    await testApiClient();
    await testUpdater();
    await testMasterKeys();
    testSource();
    assert.equal(hits.length, 0, 'unexpected network attempts: ' + hits.join(', '));
    console.log('PASS all');
})().catch((err) => {
    console.error('FAIL', err && err.stack ? err.stack : err);
    process.exitCode = 1;
});
