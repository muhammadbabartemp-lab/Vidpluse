'use strict';
/**
 * One-time real-app setup: create three anti-detect profiles with encrypted
 * proxy credentials. Proxy lines are read from VP_AD_PROXY_LINES so secrets
 * are never embedded in source, logs, screenshots or ledgers.
 *
 * Run with:
 *   env -u ELECTRON_RUN_AS_NODE VP_AD_PROXY_LINES='host:port:user:pass;...' \
 *     ./node_modules/.bin/electron scripts/setup-antidetect-proxy-profiles.js
 */
const { app } = require('electron');
const path = require('path');

// Launched directly, Electron names this process "Electron". The real app uses
// its package name, so mirror that userData path before loading the engine.
app.setPath('userData', path.join(app.getPath('appData'), 'vidpulse-ai-studio'));
const engine = require('../src/engine/antidetectEngine');

const METADATA = [
    { name: 'Proxy profile 1', template: 'windows11', locale: 'en-US', timezone: 'America/New_York', country: 'US', city: 'New York', languageMode: 'manual', timezoneMode: 'manual' },
    { name: 'Proxy profile 2', template: 'windows10', locale: 'en-GB', timezone: 'Europe/London', country: 'GB', city: 'London', languageMode: 'manual', timezoneMode: 'manual' },
    { name: 'Proxy profile 3', template: 'windows11', locale: 'de-DE', timezone: 'Europe/Berlin', country: 'DE', city: 'Berlin', languageMode: 'manual', timezoneMode: 'manual' }
];

function lines(raw) {
    return String(raw || '').split(/[\n;]+/).map((s) => s.trim()).filter(Boolean);
}
function parse(line, type) {
    const parts = String(line).trim().split(':');
    if (parts.length < 4) throw new Error('proxy line must be host:port:user:pass');
    const port = Number(parts[1]);
    if (!parts[0] || !Number.isInteger(port) || port < 1 || port > 65535) throw new Error('invalid proxy host or port');
    return {
        type,
        host: parts[0].trim(),
        port,
        username: parts.slice(2, -1).join(':'),
        password: parts[parts.length - 1]
    };
}

app.whenReady().then(async () => {
    const list = lines(process.env.VP_AD_PROXY_LINES);
    if (list.length !== 3) throw new Error('VP_AD_PROXY_LINES must contain exactly three proxies');
    const types = String(process.env.VP_AD_PROXY_TYPES || 'http,http,http')
        .split(',').map((s) => s.trim().toLowerCase());
    const created = [];
    for (let i = 0; i < 3; i++) {
        const proxy = parse(list[i], types[i] || 'http');
        const res = engine.createProfile(Object.assign({}, METADATA[i], {
            proxy: { enabled: true, type: proxy.type, host: proxy.host, port: proxy.port, username: proxy.username, password: proxy.password }
        }));
        if (!res || res.ok === false) throw new Error(res ? (res.message || res.code) : 'create failed');
        created.push({ name: res.profile.name, id: res.profile.id, proxy: proxy.host + ':' + proxy.port, type: proxy.type });
    }
    console.log(JSON.stringify({ ok: true, created }, null, 2));
    app.exit(0);
}).catch((err) => {
    console.error('SETUP FAILED: ' + ((err && err.message) || String(err)));
    app.exit(1);
});
