/**
 * VidPulse Desktop — main-process proxy reachability probe for Chrome profiles.
 *
 * Credentialed proxies are supported. The renderer sends { type, host, port,
 * username, password } from password inputs; this module validates them and
 * passes them to curl through `proxy-user` written to stdin (--config -).
 * Credentials never appear in argv, logs, IPC responses or error messages.
 */
'use strict';

const { spawn } = require('child_process');

// Connectivity-only target: this version deliberately does not look up geo-IP.
const TARGET_URL = 'https://example.com';
const MAX_TIME = 25;
const PROXY_ENV_KEYS = [
    'HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'NO_PROXY', 'FTP_PROXY',
    'http_proxy', 'https_proxy', 'all_proxy', 'no_proxy', 'ftp_proxy'
];

const FAILURE = { ok: false, code: 'E_PROXY_FAILED', message: 'Proxy did not return a usable response.' };

/**
 * Resolve canonical credential fields from either { username, password } or the
 * accepted aliases { user, pass }. Conflicting aliases are rejected rather than
 * silently choosing one. Values are never echoed into results or errors.
 */
function credentialField(payload, canonical, alias) {
    const hasCanonical = Object.prototype.hasOwnProperty.call(payload, canonical);
    const hasAlias = Object.prototype.hasOwnProperty.call(payload, alias);
    if (!hasCanonical && !hasAlias) return '';
    const a = hasCanonical ? payload[canonical] : undefined;
    const b = hasAlias ? payload[alias] : undefined;
    const textA = a === null || a === undefined ? '' : String(a);
    const textB = b === null || b === undefined ? '' : String(b);
    if (hasCanonical && hasAlias && textA !== textB) return null;
    return textA || textB;
}

/** Validate credential text without ever returning it in an error. */
function validateCredential(value, kind) {
    if (!value) return { ok: true, value: '' };
    if (value.length > (kind === 'username' ? 256 : 1024)) {
        return { ok: false, code: 'E_INVALID_INPUT', message: 'Proxy credentials are too long.' };
    }
    // curl's proxy-user splits on the first colon, so the username cannot contain one.
    if (kind === 'username' && value.indexOf(':') >= 0) {
        return { ok: false, code: 'E_INVALID_INPUT', message: 'The proxy user name is invalid.' };
    }
    // Control characters could alter curl config parsing or logs; reject them.
    for (let i = 0; i < value.length; i += 1) {
        const code = value.charCodeAt(i);
        if (code < 32 || code === 127) {
            return { ok: false, code: 'E_INVALID_INPUT', message: 'Proxy credentials contain invalid characters.' };
        }
    }
    return { ok: true, value };
}

/** Returns { ok:true, value:{username,password} } or a safe failure. */
function normalizeCredentials(payload) {
    const username = credentialField(payload, 'username', 'user');
    const password = credentialField(payload, 'password', 'pass');
    if (username === null || password === null) {
        return { ok: false, code: 'E_INVALID_INPUT', message: 'Proxy credentials are inconsistent.' };
    }
    const userResult = validateCredential(username, 'username');
    if (!userResult.ok) return userResult;
    const passResult = validateCredential(password, 'password');
    if (!passResult.ok) return passResult;
    if ((userResult.value ? 1 : 0) !== (passResult.value ? 1 : 0)) {
        return { ok: false, code: 'E_INVALID_INPUT', message: 'Provide both a proxy user and password.' };
    }
    return { ok: true, value: { username: userResult.value, password: passResult.value } };
}

/** Escape a value for a double-quoted curl config line. */
function curlQuote(value) {
    return String(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

/** Validate an IPv4 address with real octet ranges. */
function isIPv4(host) {
    const parts = host.split('.');
    if (parts.length !== 4) return false;
    return parts.every((part) => /^\d{1,3}$/.test(part) && Number(part) >= 0 && Number(part) <= 255);
}

/** Validate an IPv6 literal; brackets are added here so it can be embedded in a URL. */
function isIPv6(host) {
    const raw = host.replace(/^\[|\]$/g, '');
    if (!raw || raw.indexOf(':') < 0) return false;
    if (!/^[0-9a-fA-F:]+$/.test(raw)) return false;
    if ((raw.match(/::/g) || []).length > 1) return false;
    return /^[0-9a-fA-F]{0,4}(:[0-9a-fA-F]{0,4}){2,7}$/.test(raw);
}

/** Accept a plain hostname or an IP literal. No '@', path, query or userinfo is allowed. */
function validateHost(input) {
    if (typeof input !== 'string') return null;
    const host = input.trim();
    if (!host || host.length > 253) return null;
    if (isIPv4(host)) return host;
    if (isIPv6(host)) {
        const raw = host.replace(/^\[|\]$/g, '');
        return '[' + raw + ']';
    }
    // A dotted-numeric host must be a valid IPv4 address; never let an invalid
    // octet fall through and be accepted as a hostname.
    if (/^[0-9.]+$/.test(host)) return null;
    if (!/^[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?$/.test(host)) return null;
    if (host.indexOf('..') >= 0) return null;
    return host.split('.').every((label) =>
        label.length > 0 && label.length <= 63 && /^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?$/.test(label)
    ) ? host : null;
}

function validatePort(input) {
    if (typeof input === 'number') return Number.isInteger(input) && input >= 1 && input <= 65535 ? input : null;
    if (typeof input !== 'string' || !/^\d{1,5}$/.test(input.trim())) return null;
    const port = Number(input.trim());
    return port >= 1 && port <= 65535 ? port : null;
}

/**
 * @returns {{ok:true,value:{type:string,host:string,port:number,username:string,password:string}}|{ok:false,code:string,message:string}}
 */
function normalize(input) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
        return { ok: false, code: 'E_INVALID_INPUT', message: 'Proxy settings must be an object.' };
    }
    const type = typeof input.type === 'string' ? input.type.trim().toLowerCase() : '';
    if (['http', 'https', 'socks5'].indexOf(type) < 0) {
        return { ok: false, code: 'E_INVALID_INPUT', message: 'Proxy type must be http, https, or socks5.' };
    }
    const host = validateHost(input.host);
    if (!host) return { ok: false, code: 'E_INVALID_INPUT', message: 'Enter a valid proxy host.' };
    const port = validatePort(input.port);
    if (!port) return { ok: false, code: 'E_INVALID_INPUT', message: 'Enter a valid proxy port (1-65535).' };
    const credentials = normalizeCredentials(input);
    if (!credentials.ok) return credentials;
    return { ok: true, value: { type, host, port, ...credentials.value } };
}

/**
 * Build the curl config fed on stdin. The proxy URL never contains userinfo;
 * credentials go through curl's `proxy-user` option, escaped for config syntax.
 */
function buildCurlConfig(input) {
    const normalized = normalize(input);
    if (!normalized.ok) {
        const error = new Error(normalized.message);
        error.code = normalized.code;
        throw error;
    }
    const { type, host, port, username, password } = normalized.value;
    // curl speaks HTTP CONNECT for https targets, so http:// is correct for both
    // http and https proxy types. socks5h performs DNS at the proxy, which is
    // required by proxies that reject locally resolved SOCKS5 destinations.
    const scheme = type === 'socks5' ? 'socks5h' : 'http';
    const lines = [
        'proxy = "' + scheme + '://' + host + ':' + port + '"',
        'noproxy = ""',
        'max-time = ' + MAX_TIME,
        'write-out = "\\n%{http_code}"',
        'url = "' + TARGET_URL + '"'
    ];
    if (username) lines.push('proxy-user = "' + curlQuote(username + ':' + password) + '"');
    lines.push('');
    return lines.join('\n');
}

/** Child environment with inherited proxy variables removed (no environment proxy detours). */
function cleanEnv() {
    const env = {};
    Object.keys(process.env).forEach((key) => { env[key] = process.env[key]; });
    PROXY_ENV_KEYS.forEach((key) => { delete env[key]; });
    return env;
}

/** Spawn `curl --config -`; the proxy URL lives only on stdin, never in argv. */
function runCurl(config) {
    return new Promise((resolve) => {
        let child;
        try {
            child = spawn('curl', ['--config', '-'], {
                windowsHide: true,
                stdio: ['pipe', 'pipe', 'pipe'],
                env: cleanEnv()
            });
        } catch (_) {
            resolve({ stdout: '', stderr: '', exitCode: -1 });
            return;
        }

        let settled = false;
        const stdoutChunks = [];
        const stderrChunks = [];
        let hardStop = null;
        const finish = (exitCode) => {
            if (settled) return;
            settled = true;
            if (hardStop) clearTimeout(hardStop);
            resolve({
                stdout: Buffer.concat(stdoutChunks).toString('utf8'),
                stderr: Buffer.concat(stderrChunks).toString('utf8'),
                exitCode
            });
        };
        child.stdout.on('data', (chunk) => stdoutChunks.push(chunk));
        child.stderr.on('data', (chunk) => stderrChunks.push(chunk));
        child.on('error', () => finish(-1));
        child.on('close', (code) => finish(typeof code === 'number' ? code : -1));
        // Safety net: curl's max-time is 25s; kill at 30s if the child still hangs.
        hardStop = setTimeout(() => {
            try { child.kill(); } catch (_) { /* already gone */ }
        }, 30000);

        try {
            child.stdin.on('error', () => { /* curl may exit before stdin closes */ });
            child.stdin.end(config, 'utf8');
        } catch (_) {
            try { child.kill(); } catch (_) { /* already gone */ }
        }
    });
}

/**
 * Turn raw curl output into a renderer-safe result. `stderr` is accepted for
 * callers/QA but is never returned or logged — transport detail stays local.
 * This is a connectivity probe only: no IP or geo lookup is performed.
 */
function evaluateCurlResult(stdout, stderr, exitCode) {
    void stderr;
    const out = typeof stdout === 'string' ? stdout : '';
    const lines = out.split(/\r?\n/);
    let statusLine = '';
    for (let i = lines.length - 1; i >= 0; i--) {
        if (lines[i].trim()) { statusLine = lines[i].trim(); break; }
    }
    const match = /^(\d{3})$/.exec(statusLine);
    const status = match ? Number(match[1]) : null;
    if (exitCode === 0 && status !== null && status >= 200 && status < 400) {
        return { ok: true, status, message: 'Proxy reachable.' };
    }
    return { ...FAILURE };
}

/** Validate, probe, and return only safe fields. */
async function testProxy(payload) {
    const normalized = normalize(payload);
    if (!normalized.ok) return { ok: false, code: normalized.code, message: normalized.message };
    try {
        const config = buildCurlConfig(normalized.value);
        const { stdout, stderr, exitCode } = await runCurl(config);
        return evaluateCurlResult(stdout, stderr, exitCode);
    } catch (err) {
        // Even a coding error yields a fixed message; never leak err.message.
        return { ...FAILURE };
    }
}

module.exports = { testProxy, buildCurlConfig, evaluateCurlResult };
