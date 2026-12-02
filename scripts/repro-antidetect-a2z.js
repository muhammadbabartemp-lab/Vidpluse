'use strict';
/* Deterministic A–Z reproduction for Anti Detect Browser defects.
 * Plain Node. No Chrome, no network, no credentials, no app data modified.
 * Run: node scripts/repro-antidetect-a2z.js
 * A line beginning "BUG" means the defect is present. After the fix every
 * BUG line must disappear and the script must print ALL CLEAR.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const net = require('net');
const Module = require('module');
const { EventEmitter } = require('events');

const ROOT = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-ad-repro-'));
process.env.VIDPULSE_ANTIDETECT_DIR = TMP;
delete process.env.VIDPULSE_ANTIDETECT_DEBUG_PORT;

let openExtensionPageResult = { ok: false, code: 'CDP_FAILED', message: 'Target.createTarget failed.' };
const revealFailure = () => Promise.reject(new Error('Explorer could not open the folder.'));
const fakeChrome = {
    launchProfile: async () => {
        const child = new EventEmitter();
        child.pid = 424242;
        child.once = EventEmitter.prototype.once;
        return {
            pid: child.pid, child, profileId: null, windowId: 424242,
            cdp: { call: async () => ({ result: {} }), close() {} },
            forwarder: { close() {} }
        };
    },
    openExtensionPage: async () => openExtensionPageResult,
    setWindowAppUserModelId: async () => true,
    getWindowAppUserModelId: async () => 'VidPulse.ChromeProfile.repro',
    closeProfile: async () => true,
    focusProfile: async () => true,
    navigate: async () => ({ ok: true }),
    connectCdp: async () => ({}),
    createProxyForwarder: async () => null
};
const fakeElectron = {
    app: { getPath: () => TMP },
    shell: { openPath: revealFailure },
    safeStorage: null
};

// Load the real launcher before installing boundary stubs: the SOCKS5 check
// must exercise the production forwarder, not the engine's Chrome stub.
const chromeLauncher = require('../src/engine/chromeLauncher');
const originalLoad = Module._load;
const chromeId = require.resolve('../src/engine/chromeLauncher');
Module._load = function (request, parent, isMain) {
    if (request === 'electron') return fakeElectron;
    if (parent && /antidetectEngine\.js$/.test(parent.filename || '') &&
        String(request).includes('chromeLauncher')) return fakeChrome;
    return originalLoad.apply(this, arguments);
};
const engine = require('../src/engine/antidetectEngine');
// Keep the boundary stubs installed: electronModule() resolves 'electron' lazily.

let bugs = 0;
function report(label, bugPresent, detail) {
    console.log(`${bugPresent ? 'BUG' : 'OK '} ${label} — ${detail}`);
    if (bugPresent) bugs++;
}
function extractFunction(src, name) {
    const start = src.indexOf(`async function ${name}(`) >= 0
        ? src.indexOf(`async function ${name}(`) : src.indexOf(`function ${name}(`);
    if (start < 0) return '';
    let depth = 0, seen = false;
    for (let i = start; i < src.length; i++) {
        if (src[i] === '{') { depth++; seen = true; }
        else if (src[i] === '}') { depth--; if (seen && depth === 0) return src.slice(start, i + 1); }
    }
    return src.slice(start);
}

const pendingBySocket = new WeakMap();
function readExact(socket, count) {
    return new Promise((resolve, reject) => {
        let state = pendingBySocket.get(socket);
        if (!state) {
            state = { buf: Buffer.alloc(0), waiters: [], error: null };
            pendingBySocket.set(socket, state);
            const pump = () => {
                while (state.waiters.length) {
                    const waiter = state.waiters[0];
                    if (state.error) {
                        state.waiters.shift();
                        waiter.reject(state.error);
                        continue;
                    }
                    if (state.buf.length < waiter.count) break;
                    state.waiters.shift();
                    waiter.resolve(state.buf.slice(0, waiter.count));
                    state.buf = state.buf.slice(waiter.count);
                }
            };
            state.pump = pump;
            socket.on('data', (chunk) => { state.buf = Buffer.concat([state.buf, chunk]); pump(); });
            socket.on('error', (err) => { state.error = err; pump(); });
            socket.on('close', () => { state.error = new Error('socket closed'); pump(); });
        }
        state.waiters.push({ count, resolve, reject });
        state.pump();
    });
}

async function socksUpstream(requireAuth) {
    const observed = { method: null, auth: null, connect: false };
    const sockets = new Set();
    const server = net.createServer((socket) => {
        sockets.add(socket);
        socket.on('close', () => sockets.delete(socket));
        (async () => {
            const greeting = await readExact(socket, 2);
            const methods = await readExact(socket, greeting[1]);
            observed.method = Array.from(methods);
            const wanted = requireAuth ? 2 : 0;
            if (!methods.includes(wanted)) { socket.write(Buffer.from([5, 255])); socket.end(); return; }
            socket.write(Buffer.from([5, wanted]));
            if (requireAuth) {
                const version = (await readExact(socket, 1))[0]; // RFC 1929 auth subnegotiation
                if (version !== 1) { socket.write(Buffer.from([5, 1])); return; }
                const userLen = (await readExact(socket, 1))[0];
                const user = (await readExact(socket, userLen)).toString('utf8');
                const passLen = (await readExact(socket, 1))[0];
                const pass = (await readExact(socket, passLen)).toString('utf8');
                observed.auth = user === 'user' && pass === 'pass';
                socket.write(Buffer.from(observed.auth ? [5, 0] : [5, 1]));
                if (!observed.auth) return;
            }
            const head = await readExact(socket, 4);
            let address = Buffer.alloc(0);
            if (head[3] === 1) address = await readExact(socket, 4);
            else if (head[3] === 3) { const len = (await readExact(socket, 1))[0]; address = await readExact(socket, len); }
            await readExact(socket, 2);
            observed.connect = head[0] === 5 && head[1] === 1;
            socket.write(Buffer.from([5, 0, 0, 1, 127, 0, 0, 1, 0, 80]));
        })().catch(() => { try { socket.destroy(); } catch (_) {} });
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    return {
        observed,
        port: server.address().port,
        close: () => new Promise((resolve) => { for (const socket of sockets) socket.destroy(); server.close(resolve); })
    };
}

async function runSocksCheck(requireAuth, credentials) {
    const upstream = await socksUpstream(requireAuth);
    let forwarder = null;
    let clientOutcome = 'no reply';
    try {
        forwarder = await chromeLauncher.createProxyForwarder(
            { enabled: true, type: 'socks5', host: '127.0.0.1', port: upstream.port }, credentials);
        const client = net.connect(forwarder.port, '127.0.0.1');
        await new Promise((resolve, reject) => { client.once('connect', resolve); client.once('error', reject); });
        client.write(Buffer.from([5, 1, requireAuth ? 2 : 0]));
        await readExact(client, 2);
        client.write(Buffer.from([5, 1, 0, 1, 1, 2, 3, 4, 0, 80]));
        try {
            const reply = await readExact(client, 10);
            clientOutcome = Array.from(reply.slice(0, 2)).join(',');
        } catch (err) { clientOutcome = 'closed: ' + err.message; }
        try { client.destroy(); } catch (_) {}
    } catch (err) { clientOutcome = 'forwarder error: ' + err.message; }
    finally {
        if (forwarder) forwarder.close();
        await upstream.close();
    }
    return { observed: upstream.observed, clientOutcome };
}

async function main() {
    const created = engine.createProfile({ name: 'A–Z repro', proxy: { enabled: false } });
    if (!created.ok) throw new Error('could not create repro profile: ' + JSON.stringify(created));
    const id = created.profile.id;
    const root = engine.state().root;
    const uiSrc = read('src/app/assets/js/antidetect.js');

    // 1. Close of a profile that was never open must be honest to the user.
    const closed = await engine.openProfile({ id, action: 'close' });
    const closeUi = extractFunction(uiSrc, 'closeProfileWindow');
    report('close action exposes closed:false', !(closed.ok === true && closed.closed === false) ||
        !/\.closed\b/.test(closeUi),
        `engine=${JSON.stringify(closed)}; renderer reads .closed=${/\.closed\b/.test(closeUi)}`);

    // 2. Extensions page: CDP failure must not be reported as success.
    const ext = await engine.openExtensions({ id });
    report('openExtensions reports CDP failure', ext.ok !== false,
        `result=${JSON.stringify(ext)}; stubbed CDP failure was ${JSON.stringify(openExtensionPageResult)}`);
    await engine.openProfile({ id, action: 'close' });

    // 3. Reveal folder: shell.openPath rejection must not become success.
    const reveal = await engine.revealStorage();
    report('revealStorage reports Explorer failure', reveal.ok !== false,
        `result=${JSON.stringify(reveal)}; shell.openPath rejected`);

    // 4. E_NOT_OPEN must be a known, actionable engine code.
    const cookies = await engine.exportCookies({ id });
    report('not-open error code is actionable', cookies.code !== 'E_NOT_OPEN',
        `code=${cookies.code}; message=${cookies.message}`);

    // 5. Proxy host must not contain a URL scheme (Chrome would receive http://https://…).
    const badProxy = engine.createProfile({
        name: 'A–Z proxy repro',
        proxy: { enabled: true, type: 'https', host: 'https://proxy.example', port: 8080 }
    });
    let storedHost = 'rejected';
    if (badProxy.ok) {
        const proxyDoc = JSON.parse(fs.readFileSync(path.join(root, 'profiles', badProxy.profile.id, 'proxy.json'), 'utf8'));
        storedHost = proxyDoc.host;
    }
    report('proxy host rejects embedded scheme', badProxy.ok === true || /:\/\//.test(storedHost),
        `result=${JSON.stringify(badProxy)}; stored host=${storedHost}`);

    // 6. SOCKS5 credentials are optional, but must still work when supplied.
    const noAuth = await runSocksCheck(false, { username: '', password: '' });
    report('SOCKS5 without credentials works',
        noAuth.observed.connect !== true || noAuth.clientOutcome !== '5,0',
        `upstream methods=${JSON.stringify(noAuth.observed.method)}, connectSeen=${noAuth.observed.connect}, client=${noAuth.clientOutcome}`);
    const withAuth = await runSocksCheck(true, { username: 'user', password: 'pass' });
    report('SOCKS5 with credentials still works',
        withAuth.observed.connect !== true || withAuth.observed.auth !== true || withAuth.clientOutcome !== '5,0',
        `upstream methods=${JSON.stringify(withAuth.observed.method)}, authOk=${withAuth.observed.auth}, connectSeen=${withAuth.observed.connect}, client=${withAuth.clientOutcome}`);

    // 7. Chrome discovery must also check the per-user App Paths registry key.
    const launcherSrc = read('src/engine/chromeLauncher.js');
    report('Chrome discovery checks HKCU App Paths', !/HKCU\\\\SOFTWARE\\\\Microsoft\\\\Windows\\\\CurrentVersion\\\\App Paths\\\\chrome\.exe/.test(launcherSrc),
        'HKLM and HKCU App Paths are both queried');

    // 8. "Opening" state must be persisted so the UI can show its Opening pill.
    const openSrc = read('src/engine/antidetectEngine.js');
    const openFn = extractFunction(openSrc, 'openProfile');
    const openingUi = extractFunction(uiSrc, 'handleProfileEvent');
    report('opening state is visible in UI', !/markProfileStatus\(req\.id, 'opening'\)/.test(openFn) ||
        /type === 'opening'\) return/.test(openingUi),
        `engine persists opening=${/markProfileStatus\(req\.id, 'opening'\)/.test(openFn)}; UI ignores opening=${/type === 'opening'\) return/.test(openingUi)}`);

    // 9. Extension import must reject symlinks that escape the profile root.
    const extSrc = read('src/engine/antidetectEngine.js');
    const addFn = extractFunction(extSrc, 'addExtension') || extractFunction(extSrc, 'dispatchExtensionCommand');
    report('extension path checks symlinks', !/realpathSync/.test(addFn),
        'realpathSync guard present on extension destinations');

    // 10. Reviewer edge cases: imported proxy data, exited records and framing.
    const importFn = extractFunction(openSrc, 'importProfilesFrom');
    report('imported proxy data is revalidated', !/validateProxy\(importedProxy/.test(importFn),
        `import block calls validateProxy=${/validateProxy\(importedProxy/.test(importFn)}`);
    report('open fails when Chrome exits mid-setup',
        !/record\.exited \|\| openWindows\.get\(req\.id\) !== record/.test(openFn),
        `live-record guard present=${/record\.exited \|\| openWindows\.get\(req\.id\) !== record/.test(openFn)}`);
    const closeFn = extractFunction(openSrc, 'closeOpenProfile');
    report('close handles an already-exited record', !/!record \|\| record\.exited/.test(closeFn),
        `exited-record guard present=${/!record \|\| record\.exited/.test(closeFn)}`);
    report('opening pill renders immediately',
        !/profile\.status = 'opening';[\s\S]{0,160}render\(\)/.test(openingUi),
        `immediate render present=${/profile\.status = 'opening';[\s\S]{0,160}render\(\)/.test(openingUi)}`);
    report('registry handles quoted App Paths values', !/match\[1\] \|\| match\[2\]/.test(launcherSrc),
        `quoted-value branch present=${/match\[1\] \|\| match\[2\]/.test(launcherSrc)}`);
    let longCredsRejected = false;
    try {
        await chromeLauncher.createProxyForwarder(
            { enabled: true, type: 'socks5', host: '127.0.0.1', port: 1080 },
            { username: 'x'.repeat(256), password: '' });
    } catch (err) { longCredsRejected = true; }
    report('oversized SOCKS5 credentials are rejected', !longCredsRejected,
        `256-byte username rejected=${longCredsRejected}`);

    // 11. The renamed feature must actually carry the new name in the UI.
    const shellHtml = read('src/app/index.html');
    report('UI uses Anti Detect Browser name',
        /Chrome Profiles/.test(shellHtml) || /Chrome Profiles/.test(uiSrc) ||
        !/<h1 class="ad-title">Anti Detect Browser<\/h1>/.test(uiSrc),
        `old label in shell=${/Chrome Profiles/.test(shellHtml)}, new heading=${/<h1 class="ad-title">Anti Detect Browser<\/h1>/.test(uiSrc)}`);

    console.log('---');
    console.log(bugs ? `BUGS_REPRODUCED ${bugs}` : 'ALL CLEAR');
    try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (_) {}
    process.exitCode = bugs ? 1 : 0;
}

main().catch((err) => { console.error('REPRO ERROR', err && err.stack || err); process.exitCode = 2; });
