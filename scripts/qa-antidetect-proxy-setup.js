'use strict';
/**
 * Real-Electron QA harness for anti-detect quick setup with encrypted proxies.
 *
 * Secrets are read ONLY from the environment. They are never embedded in this
 * file, printed, or written to disk; the engine persists only base64 ciphertext
 * (safeStorage) in proxy.json. Every console line is passed through redact().
 *
 * Launch (ELECTRON_RUN_AS_NODE must be unset):
 *   env -u ELECTRON_RUN_AS_NODE \
 *     VP_AD_PROXY_LINES='host:port:user:pass;host:port:user:pass;host:port:user:pass' \
 *     VP_AD_PROXY_TYPES='http,socks5,http' \
 *     ./node_modules/.bin/electron scripts/qa-antidetect-proxy-setup.js
 *
 * VP_AD_PROXY_LINES accepts one host:port:user:pass per line or semicolon-separated.
 * VP_AD_PROXY_TYPES is optional (comma-separated http|https|socks5, default http).
 */
const { app } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-ad-proxy-setup-'));
process.env.VIDPULSE_ANTIDETECT_DIR = TMP;
app.setPath('userData', path.join(TMP, 'electron-userdata'));
const engine = require(path.join(ROOT, 'src', 'engine', 'antidetectEngine.js'));

let pass = 0;
let fail = 0;

// Collected in memory only, to scrub any accidental echo of a secret.
const SECRETS = [];
function rememberSecret(value) {
    const v = String(value || '');
    if (v.length >= 3 && SECRETS.indexOf(v) < 0) SECRETS.push(v);
}
function redact(text) {
    let out = String(text === undefined || text === null ? '' : text);
    SECRETS.slice().sort((a, b) => b.length - a.length).forEach((secret) => {
        out = out.split(secret).join('***');
    });
    return out.replace(/:\/\/[^/\s:@]+:[^/\s@]+@/g, '://***@');
}
function check(name, condition, detail) {
    const line = (condition ? 'PASS ' : 'FAIL ') + name + (detail ? ' — ' + detail : '');
    if (condition) pass++; else fail++;
    console.log(redact(line));
}
function ok(result, name) {
    check(name, !!result && result.ok !== false,
        result && result.ok === false ? result.code + ':' + result.message : '');
    return result && result.ok !== false ? result : null;
}
function finish() {
    console.log('---');
    console.log(redact('PASS ' + pass + ' / FAIL ' + fail));
    app.exit(fail ? 1 : 0);
}

const METADATA = [
    { name: 'QA Proxy P1', template: 'windows11', locale: 'en-US', timezone: 'America/New_York', country: 'US', city: 'New York', languageMode: 'manual', timezoneMode: 'manual' },
    { name: 'QA Proxy P2', template: 'windows10', locale: 'en-GB', timezone: 'Europe/London', country: 'GB', city: 'London', languageMode: 'manual', timezoneMode: 'manual' },
    { name: 'QA Proxy P3', template: 'windows11', locale: 'de-DE', timezone: 'Europe/Berlin', country: 'DE', city: 'Berlin', languageMode: 'manual', timezoneMode: 'manual' }
];

function parseLines(raw) {
    return String(raw || '').split(/[\r\n;]+/).map((s) => s.trim()).filter(Boolean);
}
function normalizeType(value) {
    const type = String(value || 'http').trim().toLowerCase();
    if (['http', 'https', 'socks5'].indexOf(type) < 0) {
        throw new Error('proxy type must be http, https or socks5');
    }
    return type;
}
function parseProxy(line, type) {
    const parts = String(line).trim().split(':');
    if (parts.length < 4) throw new Error('proxy line must be host:port:user:pass');
    const host = parts[0].trim();
    const portRaw = parts[1].trim();
    if (!host || !/^\d+$/.test(portRaw)) throw new Error('invalid proxy host or port');
    const port = Number(portRaw);
    if (port < 1 || port > 65535) throw new Error('invalid proxy port');
    return {
        type: normalizeType(type),
        host,
        port,
        username: parts[2].trim(),
        password: parts.slice(3).join(':')
    };
}

/* Verify a proxy by asking curl (over stdin config, so no secret ever appears
 * in a process argument or a file) to fetch https://ipinfo.io/json. */
function curlConfig(proxy) {
    const esc = (s) => String(s || '').replace(/\\/g, '\\\\').replace(/"/g, '\\"');
    const proxyUrl = proxy.type + '://' + proxy.username + ':' + proxy.password +
        '@' + proxy.host + ':' + proxy.port;
    return [
        'silent',
        'show-error',
        'location',
        'max-time = 25',
        'noproxy = ""',
        'proxy = "' + esc(proxyUrl) + '"',
        'url = "https://ipinfo.io/json"',
        'write-out = "\\n%{http_code}"'
    ].join('\n') + '\n';
}
function fetchIpInfo(proxy) {
    return new Promise((resolve) => {
        const child = spawn('curl', ['--config', '-'], {
            stdio: ['pipe', 'pipe', 'pipe'],
            env: Object.assign({}, process.env, {
                http_proxy: '', https_proxy: '', all_proxy: '', no_proxy: '',
                HTTP_PROXY: '', HTTPS_PROXY: '', ALL_PROXY: '', NO_PROXY: ''
            })
        });
        let out = '';
        let err = '';
        child.stdout.setEncoding('utf8');
        child.stderr.setEncoding('utf8');
        child.stdout.on('data', (c) => { out += c; });
        child.stderr.on('data', (c) => { err += c; });
        const timer = setTimeout(() => child.kill(), 35000);
        child.on('error', (e) => {
            clearTimeout(timer);
            resolve({ ok: false, error: 'curl unavailable: ' + e.code });
        });
        child.on('close', (code) => {
            clearTimeout(timer);
            if (code !== 0) {
                resolve({ ok: false, error: err.trim().slice(0, 160) || ('curl exit ' + code) });
                return;
            }
            try {
                const match = /\r?\n(\d{3})\s*$/.exec(out);
                const status = match ? Number(match[1]) : 0;
                const body = match ? out.slice(0, match.index) : out;
                const json = JSON.parse(body.trim());
                if (json.ip) { resolve({ ok: true, ip: json.ip, status }); return; }
                const limited = status === 429 || Number(json.status) === 429 ||
                    /rate\s*limit/i.test(String((json.error && (json.error.title || json.error.message)) || ''));
                // A 429 is an upstream ipinfo.io rate limit. It still proves the
                // proxy established a real TLS request to the endpoint.
                if (limited) { resolve({ ok: true, rateLimited: true, status }); return; }
                resolve({ ok: false, error: 'response had no ip field' });
            } catch (e) {
                resolve({ ok: false, error: 'response was not JSON' });
            }
        });
        child.stdin.write(curlConfig(proxy), 'utf8');
        child.stdin.end();
    });
}

function profileDir(root, id) { return path.join(root, 'profiles', id); }

app.whenReady().then(async () => {
    // --- parse the supplied secrets (never logged) ---
    let proxies = [];
    try {
        const lines = parseLines(process.env.VP_AD_PROXY_LINES);
        if (lines.length < 3) throw new Error('VP_AD_PROXY_LINES must contain at least three proxies');
        const types = String(process.env.VP_AD_PROXY_TYPES || '')
            .split(',').map((s) => s.trim()).filter(Boolean);
        proxies = lines.slice(0, 3).map((line, i) => parseProxy(line, types[i] || 'http'));
        proxies.forEach((p) => { rememberSecret(p.username); rememberSecret(p.password); });
    } catch (e) {
        check('proxy-input-valid', false, (e && e.message) || String(e));
        finish();
        return;
    }
    check('proxy-input-valid', true, '3 proxies parsed');

    // --- isolated engine root ---
    const state = ok(engine.state(), 'engine-state');
    const root = state && state.root;
    check('temporary-root-isolated', !!root &&
        path.resolve(root).toLowerCase().startsWith(path.resolve(TMP).toLowerCase()),
        root ? 'isolated' : 'missing');
    if (!root) { finish(); return; }

    // --- create three profiles with the supplied proxies, in order ---
    const created = [];
    for (let i = 0; i < proxies.length; i++) {
        const p = proxies[i];
        const res = ok(engine.createProfile(Object.assign({}, METADATA[i], {
            proxy: { enabled: true, type: p.type, host: p.host, port: p.port, username: p.username, password: p.password }
        })), 'create-proxy-profile-' + (i + 1));
        created.push(res);
    }
    const seeds = created.filter(Boolean).map((r) => Number(r.profile.identitySeed));
    check('proxy-profiles-created', created.every(Boolean));
    check('proxy-profile-unique-seeds', seeds.length === 3 && new Set(seeds).size === 3);

    for (let i = 0; i < proxies.length; i++) {
        const p = proxies[i];
        const res = created[i];
        if (!res) { check('proxy-profile-' + (i + 1) + '-checks', false, 'profile missing'); continue; }
        const id = res.profile.id;
        const meta = METADATA[i];

        // Distinct country/city/locale/timezone persisted at creation time.
        const detail = ok(engine.profileDetail({ id }), 'profile-detail-' + (i + 1));
        check('profile-' + (i + 1) + '-locale-metadata', !!detail &&
            detail.profile.country === meta.country && detail.profile.city === meta.city &&
            detail.profile.languageMode === meta.languageMode &&
            detail.profile.timezoneMode === meta.timezoneMode &&
            detail.profile.locale === meta.locale && detail.profile.timezone === meta.timezone &&
            detail.fingerprint.country === meta.country && detail.fingerprint.city === meta.city &&
            detail.fingerprint.language === meta.locale);

        // proxy.json: no plaintext credentials, ciphertext fields present.
        let proxyRaw = '';
        try { proxyRaw = fs.readFileSync(path.join(profileDir(root, id), 'proxy.json'), 'utf8'); }
        catch (e) { /* reported by the checks below */ }
        let doc = null;
        try { doc = JSON.parse(proxyRaw); } catch (e) { /* reported below */ }
        check('proxy-' + (i + 1) + '-encrypted-at-rest', !!doc &&
            doc.username === '' && doc.password === '' &&
            typeof doc.usernameEncrypted === 'string' && doc.usernameEncrypted.length > 0 &&
            typeof doc.passwordEncrypted === 'string' && doc.passwordEncrypted.length > 0);
        check('proxy-' + (i + 1) + '-no-plaintext-at-rest', !!proxyRaw &&
            proxyRaw.indexOf(p.password) === -1 &&
            (p.username.length < 4 || proxyRaw.indexOf(p.username) === -1));

        // profileDetail: expected host/port/type and masked credentials only.
        check('proxy-' + (i + 1) + '-detail-identity', !!detail &&
            detail.proxy.enabled === true && detail.proxy.type === p.type &&
            detail.proxy.host === p.host && Number(detail.proxy.port) === p.port &&
            detail.proxy.hasCredentials === true);
        check('proxy-' + (i + 1) + '-detail-masked', !!detail &&
            String(detail.proxy.usernameMasked).indexOf('***') >= 0 &&
            String(detail.proxy.usernameMasked).indexOf(p.username) === -1 &&
            JSON.stringify(detail).indexOf(p.password) === -1);
    }

    // --- network proof: every supplied proxy reaches ipinfo.io over both modes ---
    for (let i = 0; i < proxies.length; i++) {
        for (const mode of ['http', 'socks5']) {
            const probe = Object.assign({}, proxies[i], { type: mode });
            const result = await fetchIpInfo(probe);
            check('proxy-' + (i + 1) + '-' + mode + '-ipinfo', result.ok,
                result.rateLimited ? 'ipinfo.io rate-limited (429); transport reached' :
                    (result.ok ? 'reached' : (result.error || 'unreachable')));
        }
    }

    finish();
}).catch((e) => {
    console.error(redact(e && e.stack ? e.stack : String(e)));
    app.exit(1);
});
