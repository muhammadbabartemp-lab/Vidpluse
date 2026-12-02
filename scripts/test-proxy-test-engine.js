'use strict';
/**
 * Plain-Node contract harness for the credentialed proxy test engine.
 * child_process.spawn is stubbed for the whole run: no curl process is ever
 * started and no live network call is made. Synthetic values only.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const ENGINE_REL = 'src/engine/proxyTestEngine.js';
let spawnCalls = 0;
const fakeSpawn = () => {
    spawnCalls++;
    throw new Error('spawn blocked by QA harness');
};

let engine;
let loadMode = 'require';
try {
    require('child_process').spawn = fakeSpawn; // stub before the engine captures spawn
    engine = require(path.join(ROOT, ENGINE_REL));
} catch (_) {
    loadMode = 'source-stub';
    const src = fs.readFileSync(path.join(ROOT, ENGINE_REL), 'utf8');
    const mod = { exports: {} };
    const fakeRequire = (name) => name === 'child_process'
        ? { spawn: fakeSpawn }
        : require(name);
    new Function('module', 'exports', 'require', src)(mod, mod.exports, fakeRequire);
    engine = mod.exports;
}

let pass = 0, fail = 0;
function check(name, ok, detail) {
    if (ok) { pass++; console.log('PASS ' + name + (detail ? ' — ' + detail : '')); }
    else { fail++; console.log('FAIL ' + name + (detail ? ': ' + detail : '')); }
}

check('engine-loaded', !!(engine && typeof engine.testProxy === 'function' &&
    typeof engine.buildCurlConfig === 'function' &&
    typeof engine.evaluateCurlResult === 'function'), loadMode);

// ------------------------------------------------------------ curl config ----
let socksConfig = '';
try {
    socksConfig = engine.buildCurlConfig({ type: 'socks5', host: '198.51.100.10', port: 1080 });
} catch (e) { socksConfig = ''; }
check('config-socks5-proxy-url', typeof socksConfig === 'string' &&
    socksConfig.indexOf('proxy = "socks5h://198.51.100.10:1080"') >= 0,
    typeof socksConfig === 'string' ? socksConfig.split('\n')[0] : '(no config)');
check('config-socks5-uses-remote-dns',
    socksConfig.indexOf('socks5h://') >= 0 && socksConfig.indexOf('socks5://') < 0);
check('config-target-is-connectivity-only',
    /url\s*=\s*["']https:\/\/example\.com/i.test(socksConfig) &&
    !/ipinfo|geo|ip=/i.test(socksConfig));
check('config-no-credential-markers',
    !/syntheticUser|syntheticPass|proxy-user|@/i.test(socksConfig));

['http', 'https'].forEach((type) => {
    let cfg = '';
    try { cfg = engine.buildCurlConfig({ type, host: '198.51.100.10', port: 8080 }); }
    catch (_) { cfg = ''; }
    check('config-' + type + '-maps-to-http-scheme',
        typeof cfg === 'string' &&
        cfg.indexOf('proxy = "http://198.51.100.10:8080"') >= 0 &&
        cfg.indexOf('proxy = "https://198.51.100.10:8080"') < 0);
});

// --------------------------------------------------- credentialed curl config ----
let authConfig = '';
try {
    authConfig = engine.buildCurlConfig({
        type: 'socks5', host: '198.51.100.10', port: 5803,
        username: 'syntheticUser', password: 'syntheticPass'
    });
} catch (_) { authConfig = ''; }
check('config-includes-proxy-user-option',
    authConfig.indexOf('proxy-user = "syntheticUser:syntheticPass"') >= 0);
check('config-credential-not-in-proxy-url',
    authConfig.indexOf('proxy = "socks5h://198.51.100.10:5803"') >= 0 &&
    !/@/.test(authConfig) && !/syntheticUser:syntheticPass@/.test(authConfig));
check('config-no-argv-credential-path',
    !/spawn\([^)]*synthetic/i.test(authConfig) && authConfig.indexOf('proxy-user') > 0);

let aliasConfig = '';
try {
    aliasConfig = engine.buildCurlConfig({
        type: 'http', host: '198.51.100.10', port: 8080,
        user: 'syntheticUser', pass: 'syntheticPass'
    });
} catch (_) { aliasConfig = ''; }
check('config-accepts-user-pass-aliases',
    aliasConfig.indexOf('proxy-user = "syntheticUser:syntheticPass"') >= 0);

let escapedConfig = '';
try {
    escapedConfig = engine.buildCurlConfig({
        type: 'http', host: '198.51.100.10', port: 8080,
        username: 'u', password: 'p"q\\r'
    });
} catch (_) { escapedConfig = ''; }
check('config-escapes-curl-quotes-and-backslashes',
    escapedConfig.indexOf('proxy-user = "') >= 0 &&
    escapedConfig.indexOf('\\"') >= 0 &&
    escapedConfig.indexOf('\\\\') >= 0 &&
    escapedConfig.indexOf('p"q') < 0);

// --------------------------------------------------------- result triage ----
const okResult = engine.evaluateCurlResult(
    '<!doctype html><title>Example Domain</title>\n200\n',
    'syntheticPass must never be returned', 0);
check('evaluate-200-html-is-connectivity-ok', !!okResult && okResult.ok === true &&
    okResult.status === 200 && /reachable/i.test(String(okResult.message || '')),
    JSON.stringify(okResult));
check('evaluate-200-no-ip-no-credential-echo',
    !/syntheticPass|syntheticUser|\bip\b|203\.0\.113\.7/i.test(JSON.stringify(okResult)) &&
    !Object.prototype.hasOwnProperty.call(okResult, 'ip'),
    JSON.stringify(okResult));
const redirectResult = engine.evaluateCurlResult('<html>redirect</html>\n302\n', '', 0);
check('evaluate-302-is-connectivity-ok', !!redirectResult && redirectResult.ok === true &&
    redirectResult.status === 302 && !Object.prototype.hasOwnProperty.call(redirectResult, 'ip'),
    JSON.stringify(redirectResult));

const rateResult = engine.evaluateCurlResult('too many requests\n429\n', '', 0);
check('evaluate-429-is-safe-failure', !!rateResult && rateResult.ok === false &&
    rateResult.code === 'E_PROXY_FAILED' && !Object.prototype.hasOwnProperty.call(rateResult, 'ip'),
    JSON.stringify(rateResult));
const authResult = engine.evaluateCurlResult('proxy authentication required\n407\n', '', 0);
check('evaluate-407-is-safe-failure', !!authResult && authResult.ok === false &&
    authResult.code === 'E_PROXY_FAILED' && !/407|authentication/.test(JSON.stringify(authResult)),
    JSON.stringify(authResult));

const malformedResult = engine.evaluateCurlResult('not-json\n000\n', '', 7);
check('evaluate-malformed-is-safe-failure', !!malformedResult &&
    malformedResult.ok === false && malformedResult.code === 'E_PROXY_FAILED',
    JSON.stringify(malformedResult));

const transportResult = engine.evaluateCurlResult(
    '', 'curl: (7) Failed to connect to 198.51.100.10 port 1080 syntheticUser', 7);
check('evaluate-transport-failure-is-safe', !!transportResult &&
    transportResult.ok === false && transportResult.code === 'E_PROXY_FAILED' &&
    !/syntheticUser|curl:|Failed to connect|1080/.test(JSON.stringify(transportResult)),
    JSON.stringify(transportResult));

// ------------------------------------------------ input rejection, no curl ---
const badCases = [
    ['username-only', { type: 'socks5', host: '198.51.100.10', port: 1080, username: 'syntheticUser' }],
    ['password-only', { type: 'socks5', host: '198.51.100.10', port: 1080, password: 'syntheticPass' }],
    ['user-only', { type: 'http', host: '198.51.100.10', port: 8080, user: 'syntheticUser' }],
    ['pass-only', { type: 'http', host: '198.51.100.10', port: 8080, pass: 'syntheticPass' }],
    ['username-with-colon', { type: 'http', host: '198.51.100.10', port: 8080, username: 'syn:user', password: 'syntheticPass' }],
    ['credential-control-char', { type: 'http', host: '198.51.100.10', port: 8080, username: 'syntheticUser', password: 'syn\nth' }],
    ['conflicting-aliases', { type: 'http', host: '198.51.100.10', port: 8080, username: 'syntheticUser', user: 'other', password: 'syntheticPass' }],
    ['host-with-port', { type: 'http', host: '198.51.100.10:5803', port: 5803 }],
    ['host-with-userinfo', { type: 'http', host: 'syntheticUser@198.51.100.10', port: 5803 }],
    ['host-invalid-ip', { type: 'http', host: '999.1.1.1', port: 80 }],
    ['port-zero', { type: 'http', host: '198.51.100.10', port: 0 }],
    ['port-too-large', { type: 'http', host: '198.51.100.10', port: 65536 }],
    ['port-non-numeric', { type: 'http', host: '198.51.100.10', port: 'abc' }],
    ['type-invalid', { type: 'ftp', host: '198.51.100.10', port: 21 }],
    ['input-null', null]
];

(async () => {
    for (const [name, payload] of badCases) {
        const before = spawnCalls;
        let result;
        try { result = await engine.testProxy(payload); }
        catch (_) { result = null; }
        check('testProxy-rejects-' + name, !!result && result.ok === false &&
            result.code === 'E_INVALID_INPUT' &&
            !/syntheticUser|syntheticPass|other/.test(JSON.stringify(result)) &&
            spawnCalls === before,
            JSON.stringify(result) + ' spawnDelta=' + (spawnCalls - before));
    }
    check('testProxy-never-spawned-curl-for-invalid-input', spawnCalls === 0,
        spawnCalls + ' spawn attempt(s)');

    const beforeValid = spawnCalls;
    let validResult = null;
    try {
        validResult = await engine.testProxy({
            type: 'socks5', host: '198.51.100.10', port: 5803,
            username: 'syntheticUser', password: 'syntheticPass'
        });
    } catch (_) { validResult = null; }
    check('testProxy-accepts-credentialed-proxy',
        spawnCalls === beforeValid + 1 && !!validResult && validResult.ok === false &&
        validResult.code === 'E_PROXY_FAILED' &&
        !/syntheticUser|syntheticPass/.test(JSON.stringify(validResult)),
        JSON.stringify(validResult) + ' spawnDelta=' + (spawnCalls - beforeValid));

    console.log('---');
    console.log('PASS ' + pass + ' / FAIL ' + fail);
    process.exitCode = fail ? 1 : 0;
})().catch((e) => {
    console.log('FAIL harness-error: ' + (e && e.message ? e.message : String(e)));
    process.exitCode = 1;
});
