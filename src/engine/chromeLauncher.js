/**
 * VidPulse AI Desktop - real Google Chrome profile launcher.
 *
 * The anti-detect workspace owns a separate user-data-dir per profile. Chrome
 * itself owns the tabs, new tab page, extension manager and profile storage;
 * VidPulse only starts it, supplies a loopback proxy bridge when credentials
 * are required, and talks to it over a loopback DevTools endpoint.
 *
 * Security rules:
 *  - No proxy username/password is ever placed in Chrome's command line.
 *  - Every listener binds to 127.0.0.1 only.
 *  - CDP is enabled only on an ephemeral loopback port for the launched profile.
 */

'use strict';

const fs = require('fs');
const net = require('net');
const http = require('http');
const path = require('path');
const { spawn, execFile } = require('child_process');
const WebSocket = require('ws');

const DEBUG_TIMEOUT_MS = 15000;
const CDP_TIMEOUT_MS = 15000;

function candidateChromePaths() {
    const local = process.env.LOCALAPPDATA || '';
    const program = process.env.ProgramFiles || 'C:\\Program Files';
    const program86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
    return [
        process.env.VP_CHROME_PATH,
        path.join(program, 'Google', 'Chrome', 'Application', 'chrome.exe'),
        path.join(program86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
        local ? path.join(local, 'Google', 'Chrome', 'Application', 'chrome.exe') : '',
        '/usr/bin/google-chrome',
        '/usr/bin/chromium',
        '/usr/bin/chromium-browser',
        '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
    ].filter((value) => typeof value === 'string' && value.trim());
}

function findChromeExecutable() {
    for (const candidate of candidateChromePaths()) {
        try {
            if (fs.statSync(candidate).isFile()) return path.resolve(candidate);
        } catch (err) { /* try the next location */ }
    }
    if (process.platform === 'win32') {
        // Registry lookup covers non-default install directories. Chrome can
        // register App Paths per machine or per user, so query both hives.
        try {
            const { execFileSync } = require('child_process');
            const keys = [
                'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\chrome.exe',
                'HKCU\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\chrome.exe'
            ];
            for (const key of keys) {
                try {
                    const out = execFileSync('reg', ['query', key, '/ve'], {
                        encoding: 'utf8', timeout: 3000, windowsHide: true,
                        stdio: ['ignore', 'pipe', 'ignore']
                    });
                    const match = /(?:"([A-Za-z]:\\[^\r\n]*?\.exe)"|([A-Za-z]:[^\r\n]+?\.exe))\s*$/im.exec(out);
                    const exe = ((match && (match[1] || match[2])) || '').trim();
                    if (exe && fs.statSync(exe).isFile()) return path.resolve(exe);
                } catch (err) { /* this hive is best-effort; try the next one */ }
            }
        } catch (err) { /* registry is best-effort */ }
    }
    return '';
}

function reservePort() {
    return new Promise((resolve, reject) => {
        const server = net.createServer();
        server.once('error', reject);
        server.listen(0, '127.0.0.1', () => {
            const port = server.address().port;
            server.close(() => resolve(port));
        });
    });
}

function splitHostPort(value) {
    const raw = String(value || '').trim();
    let host = raw;
    let port = 80;
    if (raw.charAt(0) === '[') {
        const end = raw.indexOf(']');
        if (end > 0) {
            host = raw.slice(1, end);
            port = Number(raw.slice(end + 1).replace(/^:/, '')) || 80;
            return { host, port };
        }
    }
    const idx = raw.lastIndexOf(':');
    if (idx > 0) {
        host = raw.slice(0, idx);
        port = Number(raw.slice(idx + 1)) || 80;
    }
    return { host, port };
}

function basicAuth(credentials) {
    const user = String((credentials && credentials.username) || '');
    const pass = String((credentials && credentials.password) || '');
    if (!user && !pass) return '';
    return 'Basic ' + Buffer.from(user + ':' + pass, 'utf8').toString('base64');
}

/** Loopback HTTP proxy that adds Basic auth to an authenticated upstream proxy. */
function createHttpForwarder(upstream, credentials) {
    const auth = basicAuth(credentials);
    const sockets = new Set();
    const server = http.createServer((req, res) => {
        const headers = Object.assign({}, req.headers);
        delete headers['proxy-connection'];
        if (auth) headers['proxy-authorization'] = auth;
        let outgoing;
        try {
            const transport = String(upstream.type || 'http').toLowerCase() === 'https'
                ? require('https') : http;
            outgoing = transport.request({
                host: upstream.host,
                port: Number(upstream.port) || (transport === http ? 80 : 443),
                method: req.method,
                path: req.url,
                headers,
                agent: false,
                rejectUnauthorized: false
            }, (response) => {
                try {
                    const safeHeaders = Object.assign({}, response.headers);
                    delete safeHeaders.connection;
                    res.writeHead(response.statusCode || 502, safeHeaders);
                    response.pipe(res);
                } catch (err) { res.destroy(); }
            });
        } catch (err) {
            if (!res.headersSent) res.writeHead(502, { 'Content-Type': 'text/plain' });
            res.end('Bad Gateway');
            return;
        }
        outgoing.on('error', () => {
            if (!res.headersSent) {
                try { res.writeHead(502, { 'Content-Type': 'text/plain' }); } catch (err) {}
            }
            try { res.end('Bad Gateway'); } catch (err) {}
        });
        req.pipe(outgoing);
    });

    server.on('connect', (req, client, head) => {
        const target = String(req.url || '');
        const upstreamSocket = net.connect(Number(upstream.port) || 80, upstream.host, () => {
            let lines = `CONNECT ${target} HTTP/1.1\r\nHost: ${target}\r\n`;
            if (auth) lines += `Proxy-Authorization: ${auth}\r\n`;
            lines += 'Connection: keep-alive\r\n\r\n';
            upstreamSocket.write(lines);
        });
        sockets.add(client);
        sockets.add(upstreamSocket);
        let buffer = Buffer.alloc(0);
        let established = false;
        upstreamSocket.on('data', (chunk) => {
            // Once the tunnel is established the pipe below owns delivery.
            // Writing here as well would duplicate every TLS record.
            if (established) return;
            buffer = Buffer.concat([buffer, chunk]);
            const end = buffer.indexOf('\r\n\r\n');
            if (end < 0) {
                if (buffer.length > 64 * 1024) { client.destroy(); upstreamSocket.destroy(); }
                return;
            }
            const statusMatch = /^HTTP\/\d(?:\.\d)?\s+(\d{3})/.exec(buffer.slice(0, end).toString('latin1'));
            const status = statusMatch ? Number(statusMatch[1]) : 0;
            if (status < 200 || status >= 300) {
                try { client.end('HTTP/1.1 502 Bad Gateway\r\n\r\n'); } catch (err) {}
                upstreamSocket.destroy();
                return;
            }
            established = true;
            // The upstream proxy's 2xx CONNECT response is consumed here; the
            // local caller must receive its own valid CONNECT response before
            // the encrypted tunnel bytes start flowing.
            try { client.write('HTTP/1.1 200 Connection Established\r\n\r\n'); } catch (err) {}
            const rest = buffer.slice(end + 4);
            if (rest.length) { try { client.write(rest); } catch (err) {} }
            if (head && head.length) upstreamSocket.write(head);
            client.pipe(upstreamSocket);
            upstreamSocket.pipe(client);
        });
        const drop = () => {
            try { client.destroy(); } catch (err) {}
            try { upstreamSocket.destroy(); } catch (err) {}
        };
        client.on('error', drop);
        client.on('close', drop);
        upstreamSocket.on('error', drop);
        upstreamSocket.on('close', () => { try { client.end(); } catch (err) {} });
    });

    return createLoopbackServer(server, sockets);
}

function readFrom(socket, length) {
    return new Promise((resolve, reject) => {
        let buffer = Buffer.alloc(0);
        const cleanup = () => {
            socket.off('data', onData);
            socket.off('error', onError);
            socket.off('close', onClose);
        };
        const onData = (chunk) => {
            buffer = Buffer.concat([buffer, chunk]);
            if (buffer.length >= length) {
                cleanup();
                resolve({ bytes: buffer.slice(0, length), rest: buffer.slice(length) });
            }
        };
        const onError = (err) => { cleanup(); reject(err); };
        const onClose = () => { cleanup(); reject(new Error('socket closed')); };
        socket.on('data', onData);
        socket.on('error', onError);
        socket.on('close', onClose);
        if (buffer.length >= length) onData(Buffer.alloc(0));
    });
}

function socksAddressBytes(parsed) {
    const host = String(parsed.host || '');
    const port = Number(parsed.port) || 80;
    const portBuf = Buffer.alloc(2);
    portBuf.writeUInt16BE(port, 0);
    // The upstream receives the original request bytes; this helper is used
    // only for the success reply, where an IPv4 zero address is sufficient.
    if (net.isIP(host) === 4) {
        const parts = host.split('.').map((n) => Number(n) || 0);
        return Buffer.from([1, ...parts.slice(0, 4), portBuf[0], portBuf[1]]);
    }
    return Buffer.from([1, 0, 0, 0, 0, portBuf[0], portBuf[1]]);
}

/** Loopback SOCKS5 server that authenticates to an upstream SOCKS5 proxy. */
function createSocksForwarder(upstream, credentials) {
    const username = Buffer.from(String((credentials && credentials.username) || ''), 'utf8');
    const password = Buffer.from(String((credentials && credentials.password) || ''), 'utf8');
    // RFC 1929 lengths are single bytes; never silently truncate credentials.
    if (username.length > 255 || password.length > 255) {
        throw new Error('SOCKS5 credentials are too long.');
    }
    const sockets = new Set();
    const server = net.createServer((client) => {
        let pending = Buffer.alloc(0);
        let closed = false;
        const drop = () => {
            closed = true;
            try { client.destroy(); } catch (err) {}
        };
        const readClient = (length) => new Promise((resolve, reject) => {
            let settled = false;
            const cleanup = () => {
                if (settled) return;
                settled = true;
                client.off('data', onData);
                client.off('error', onError);
                client.off('close', onClose);
            };
            const check = () => {
                if (settled || pending.length < length) return;
                const bytes = pending.slice(0, length);
                pending = pending.slice(length);
                cleanup();
                resolve(bytes);
            };
            const onData = (chunk) => { pending = Buffer.concat([pending, chunk]); check(); };
            const onError = (err) => { cleanup(); reject(err); };
            const onClose = () => { cleanup(); reject(new Error('client closed')); };
            client.on('data', onData);
            client.on('error', onError);
            client.on('close', onClose);
            check();
        });

        (async () => {
            const greeting = await readClient(2);
            if (greeting[0] !== 5) throw new Error('bad greeting');
            await readClient(greeting[1] || 0);
            client.write(Buffer.from([5, 0])); // no auth from Chrome to local bridge
            const head = await readClient(4);
            if (head[0] !== 5 || head[1] !== 1) throw new Error('bad command');
            const atyp = head[3];
            let address = Buffer.alloc(0);
            if (atyp === 1) address = await readClient(4);
            else if (atyp === 3) {
                const len = (await readClient(1))[0];
                address = Buffer.concat([Buffer.from([len]), await readClient(len)]);
            } else if (atyp === 4) address = await readClient(16);
            else throw new Error('bad address type');
            const port = await readClient(2);
            const request = Buffer.concat([head, address, port]);

            const upstreamSocket = net.createConnection(Number(upstream.port) || 1080, upstream.host);
            sockets.add(upstreamSocket);
            await new Promise((resolve, reject) => {
                upstreamSocket.once('connect', resolve);
                upstreamSocket.once('error', reject);
            });
            // SOCKS5 credentials are optional in the UI: offer no-auth when
            // none were saved, and user/password when either value is present.
            const useAuth = username.length > 0 || password.length > 0;
            const method = useAuth ? 2 : 0;
            upstreamSocket.write(Buffer.from([5, 1, method]));
            let reply = await readFrom(upstreamSocket, 2);
            if (reply.bytes[0] !== 5 || reply.bytes[1] !== method) {
                throw new Error('upstream auth method rejected');
            }
            if (useAuth) {
                const auth = Buffer.concat([
                    Buffer.from([1, username.length]), username,
                    Buffer.from([password.length]), password
                ]);
                upstreamSocket.write(auth);
                reply = await readFrom(upstreamSocket, 2);
                if (reply.bytes[1] !== 0) throw new Error('upstream auth failed');
            }
            upstreamSocket.write(request);
            const connectReply = await readFrom(upstreamSocket, 4);
            if (connectReply.bytes[1] !== 0) throw new Error('upstream connect failed');
            // The bound address can arrive in the same TCP chunk as the four-byte
            // reply header. Consume it from rest first; reading the socket again
            // would wait for bytes that were already taken by readFrom().
            let rest = connectReply.rest;
            const take = async (count) => {
                while (rest.length < count) {
                    const more = await readFrom(upstreamSocket, count - rest.length);
                    rest = Buffer.concat([rest, more.bytes, more.rest]);
                }
                const bytes = rest.slice(0, count);
                rest = rest.slice(count);
                return bytes;
            };
            const replyType = connectReply.bytes[3];
            if (replyType === 1) await take(6);
            else if (replyType === 3) {
                const len = (await take(1))[0];
                await take(len + 2);
            } else if (replyType === 4) await take(18);
            if (closed) return;
            client.write(Buffer.from([5, 0, 0, 1, 0, 0, 0, 0, 0, 0]));
            client.pipe(upstreamSocket);
            upstreamSocket.pipe(client);
        })().catch(drop);
    });
    return createLoopbackServer(server, sockets);
}

function createLoopbackServer(server, sockets) {
    return new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(0, '127.0.0.1', () => {
            const port = server.address().port;
            resolve({
                port,
                close() {
                    try { server.close(); } catch (err) {}
                    for (const socket of sockets) {
                        try { socket.destroy(); } catch (err) {}
                    }
                }
            });
        });
    });
}

async function createProxyForwarder(proxy, credentials) {
    if (!proxy || !proxy.enabled || !proxy.host || !Number(proxy.port)) return null;
    const upstream = {
        host: String(proxy.host).trim(),
        port: Number(proxy.port),
        type: String(proxy.type || 'http').toLowerCase()
    };
    if (upstream.type === 'socks5') return createSocksForwarder(upstream, credentials);
    return createHttpForwarder(upstream, credentials);
}

function httpJson(url, timeoutMs = 3000) {
    return new Promise((resolve, reject) => {
        const req = http.get(url, (res) => {
            let body = '';
            res.setEncoding('utf8');
            res.on('data', (chunk) => { body += chunk; });
            res.on('end', () => {
                try { resolve(JSON.parse(body)); }
                catch (err) { reject(new Error('invalid CDP response')); }
            });
        });
        req.setTimeout(timeoutMs, () => req.destroy(new Error('CDP timeout')));
        req.on('error', reject);
    });
}

async function waitForDebugEndpoint(port, timeoutMs = DEBUG_TIMEOUT_MS) {
    const deadline = Date.now() + timeoutMs;
    let lastError = null;
    while (Date.now() < deadline) {
        try {
            const version = await httpJson(`http://127.0.0.1:${port}/json/version`, 1200);
            if (version && version.webSocketDebuggerUrl) return version;
        } catch (err) { lastError = err; }
        await new Promise((resolve) => setTimeout(resolve, 200));
    }
    throw new Error(lastError ? lastError.message : 'Chrome DevTools endpoint did not start');
}

async function connectCdp(portOrUrl) {
    const version = (typeof portOrUrl === 'string' && /^wss?:\/\//i.test(portOrUrl))
        ? { webSocketDebuggerUrl: portOrUrl }
        : await waitForDebugEndpoint(portOrUrl, CDP_TIMEOUT_MS);
    const ws = new WebSocket(version.webSocketDebuggerUrl, { perMessageDeflate: false });
    await new Promise((resolve, reject) => {
        ws.once('open', resolve);
        ws.once('error', reject);
    });
    let sequence = 0;
    const waiting = new Map();
    ws.on('message', (raw) => {
        let message;
        try { message = JSON.parse(String(raw)); } catch (err) { return; }
        if (!message || !message.id || !waiting.has(message.id)) return;
        const entry = waiting.get(message.id);
        waiting.delete(message.id);
        clearTimeout(entry.timer);
        entry.resolve(message);
    });
    const call = (method, params = {}, timeoutMs = CDP_TIMEOUT_MS) => new Promise((resolve, reject) => {
        if (ws.readyState !== WebSocket.OPEN) return reject(new Error('CDP connection is closed'));
        const id = ++sequence;
        const timer = setTimeout(() => {
            waiting.delete(id);
            reject(new Error('CDP command timed out: ' + method));
        }, timeoutMs);
        waiting.set(id, { resolve, reject, timer });
        // Flattened target sessions require sessionId at the protocol top level,
        // not inside params. Callers may pass it as params.sessionId.
        const { sessionId, ...commandParams } = params;
        const message = { id, method, params: commandParams };
        if (sessionId) message.sessionId = sessionId;
        try { ws.send(JSON.stringify(message)); }
        catch (err) { clearTimeout(timer); waiting.delete(id); reject(err); }
    });
    return {
        ws,
        call,
        close() {
            for (const entry of waiting.values()) {
                clearTimeout(entry.timer);
                try { entry.reject(new Error('CDP connection closed')); } catch (err) {}
            }
            waiting.clear();
            try { ws.close(); } catch (err) {}
        }
    };
}

function buildChromeArgs(spec, debugPort, proxyUrl, forwarder) {
    const args = [
        `--user-data-dir=${spec.userDataDir}`,
        '--profile-directory=Default',
        '--no-first-run',
        '--no-default-browser-check',
        '--disable-default-apps',
        `--remote-debugging-port=${debugPort}`,
        '--remote-allow-origins=*'
    ];
    if (proxyUrl) args.push(`--proxy-server=${proxyUrl}`);
    const urls = Array.isArray(spec.urls) && spec.urls.length
        ? spec.urls
        : [(typeof spec.url === 'string' && spec.url.trim()) ? spec.url.trim() : 'about:blank'];
    args.push(urls[0]);
    return args;
}

async function launchProfile(spec) {
    const chromePath = spec.chromePath || findChromeExecutable();
    if (!chromePath) throw new Error('Google Chrome was not found on this computer.');
    const debugPort = Number(spec.debugPort) || await reservePort();
    let forwarder = null;
    let child = null;
    try {
        forwarder = await createProxyForwarder(spec.proxy, spec.credentials);
        let proxyUrl = '';
        if (forwarder) {
            proxyUrl = String(spec.proxy.type || 'http').toLowerCase() === 'socks5'
                ? `socks5://127.0.0.1:${forwarder.port}`
                : `http://127.0.0.1:${forwarder.port}`;
        } else if (spec.proxy && spec.proxy.enabled && spec.proxy.host && Number(spec.proxy.port)) {
            proxyUrl = String(spec.proxy.type || 'http').toLowerCase() === 'socks5'
                ? `socks5://${spec.proxy.host}:${Number(spec.proxy.port)}`
                : `http://${spec.proxy.host}:${Number(spec.proxy.port)}`;
        }
        const args = buildChromeArgs(spec, debugPort, proxyUrl, forwarder);
        child = spawn(chromePath, args, { detached: true, stdio: 'ignore', windowsHide: false });
        if (!child.pid) {
            await new Promise((resolve, reject) => {
                child.once('spawn', resolve);
                child.once('error', reject);
            });
        }
        child.unref();
        await waitForDebugEndpoint(debugPort);
        const cdp = await connectCdp(debugPort);
        const urls = Array.isArray(spec.urls) && spec.urls.length
            ? spec.urls
            : [(typeof spec.url === 'string' && spec.url.trim()) ? spec.url.trim() : 'about:blank'];
        for (const extraUrl of urls.slice(1)) {
            // One bad target must not prevent the remaining diagnostic tabs.
            try { await cdp.call('Target.createTarget', { url: extraUrl }); }
            catch (err) { /* best effort */ }
        }
        const record = {
            chromePath, child, pid: child.pid, debugPort, forwarder, cdp,
            userDataDir: spec.userDataDir, proxyUrl, urls, exited: false
        };
        child.once('exit', () => { record.exited = true; });
        return record;
    } catch (err) {
        if (child && child.pid && !child.killed) {
            try { process.kill(child.pid); } catch (ignore) {}
        }
        if (forwarder) forwarder.close();
        throw err;
    }
}

async function focusProfile(record) {
    if (!record || !record.pid) return false;
    if (process.platform !== 'win32') {
        try { process.kill(record.pid, 0); return true; } catch (err) { return false; }
    }
    const script = String.raw`
$ErrorActionPreference = 'SilentlyContinue'
$p = Get-Process -Id ([int]$env:VP_FOCUS_PID) -ErrorAction SilentlyContinue
if ($p -and $p.MainWindowHandle -ne 0) {
  Add-Type -Namespace VidPulse -Name Win32 -MemberDefinition @'
[DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
[DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
'@
  [VidPulse.Win32]::ShowWindow($p.MainWindowHandle, 9) | Out-Null
  [VidPulse.Win32]::SetForegroundWindow($p.MainWindowHandle) | Out-Null
  Write-Output 'FOCUSED=1'
} else {
  Write-Output 'FOCUSED=0'
}
`;
    return new Promise((resolve) => {
        let attempts = 0;
        const run = () => {
            execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
                windowsHide: true,
                timeout: 5000,
                env: { ...process.env, VP_FOCUS_PID: String(record.pid) }
            }, (err, stdout) => {
                if (/FOCUSED=1/.test(String(stdout || ''))) return resolve(true);
                // Chrome's main window handle can appear slightly after CDP is
                // ready. Retry briefly before declaring the window unavailable.
                attempts += 1;
                if (attempts < 5) setTimeout(run, 200);
                else resolve(false);
            });
        };
        run();
    });
}

async function closeProfile(record) {
    if (!record) return { ok: true, closed: true };
    try { record.cdp && record.cdp.close(); } catch (err) {}
    if (record.forwarder) {
        try { record.forwarder.close(); } catch (err) {}
    }
    if (record.pid && process.platform === 'win32') {
        await new Promise((resolve) => {
            execFile('taskkill', ['/PID', String(record.pid), '/T', '/F'], {
                windowsHide: true, timeout: 8000
            }, () => resolve());
        });
    } else if (record.pid) {
        try { process.kill(record.pid, 'SIGTERM'); } catch (err) {}
    }
    record.exited = true;
    return { ok: true, closed: true };
}

/**
 * Give one Chrome window a private Windows AppUserModelID. Without this,
 * Windows groups every Chrome.exe window under a single taskbar button even
 * when each one uses a different --user-data-dir.
 */
function setWindowAppUserModelId(record, appId) {
    if (process.platform !== 'win32' || !record || !record.pid || !appId) {
        return Promise.resolve(false);
    }
    const script = [
        "$ErrorActionPreference='SilentlyContinue'",
        'try {',
        '  $p = Get-Process -Id ([int]$env:VP_AUMID_PID) -ErrorAction Stop',
        '  $h = $p.MainWindowHandle',
        "  if ($h -eq 0) { Write-Output 'AUMID=0'; exit }",
        '  Add-Type -TypeDefinition @\'',
        'using System;',
        'using System.Runtime.InteropServices;',
        'public static class VpAumid {',
        ' [ComImport, Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]',
        ' public interface IPropertyStore {',
        '  [PreserveSig] int GetCount(out int count);',
        '  [PreserveSig] int GetAt(int index, out PROPERTYKEY key);',
        '  [PreserveSig] int GetValue(ref PROPERTYKEY key, out PROPVARIANT value);',
        '  [PreserveSig] int SetValue(ref PROPERTYKEY key, ref PROPVARIANT value);',
        '  [PreserveSig] int Commit();',
        ' }',
        ' [StructLayout(LayoutKind.Sequential)] public struct PROPERTYKEY {',
        '  public Guid fmtid; public int pid;',
        '  public PROPERTYKEY(Guid f, int p) { fmtid = f; pid = p; }',
        ' }',
        ' [StructLayout(LayoutKind.Sequential, Size = 24)] public struct PROPVARIANT {',
        '  public ushort vt; public ushort r1; public ushort r2; public ushort r3;',
        '  public IntPtr pwszVal;',
        ' }',
        ' [DllImport("shell32.dll")] public static extern int SHGetPropertyStoreForWindow(IntPtr hwnd, ref Guid riid, out IPropertyStore store);',
        ' public static int Set(IntPtr hwnd, string id) {',
        '  Guid iid = new Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99");',
        '  IPropertyStore store;',
        '  int hr = SHGetPropertyStoreForWindow(hwnd, ref iid, out store);',
        '  if (hr != 0) return hr;',
        '  PROPERTYKEY key = new PROPERTYKEY(new Guid("9F4C2855-9F79-4A39-BE8D-D261E3964D33"), 5);',
        '  PROPVARIANT value = new PROPVARIANT();',
        '  value.vt = 31;',
        '  value.pwszVal = Marshal.StringToCoTaskMemUni(id);',
        '  try {',
        '    hr = store.SetValue(ref key, ref value);',
        '    if (hr == 0) hr = store.Commit();',
        '  } finally { Marshal.FreeCoTaskMem(value.pwszVal); }',
        '  return hr;',
        ' }',
        ' public static string Get(IntPtr hwnd) {',
        '  Guid iid = new Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99");',
        '  IPropertyStore store;',
        '  int hr = SHGetPropertyStoreForWindow(hwnd, ref iid, out store);',
        '  if (hr < 0) return "hr=" + hr;',
        '  PROPERTYKEY key = new PROPERTYKEY(new Guid("9F4C2855-9F79-4A39-BE8D-D261E3964D33"), 5);',
        '  PROPVARIANT value;',
        '  hr = store.GetValue(ref key, out value);',
        '  if (hr < 0 || value.vt != 31 || value.pwszVal == IntPtr.Zero) return "hr=" + hr + ";vt=" + value.vt + ";ptr=" + value.pwszVal;',
        '  return Marshal.PtrToStringUni(value.pwszVal);',
        ' }',
        '}',
        "'@",
        '  $hr = [VpAumid]::Set($h, $env:VP_AUMID_VALUE)',
        "  if ($hr -eq 0) { Write-Output 'AUMID=1' } else { Write-Output ('AUMID=0 HR=' + $hr) }",
        '} catch { Write-Output \'AUMID=0\' }'
    ].join('\n');
    return new Promise((resolve) => {
        execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
            windowsHide: true,
            timeout: 8000,
            env: { ...process.env, VP_AUMID_PID: String(record.pid), VP_AUMID_VALUE: String(appId) }
        }, (err, stdout) => resolve(/AUMID=1/.test(String(stdout || ''))));
    });
}

/** Read back the AppUserModelID assigned to a Chrome window (verification). */
function getWindowAppUserModelId(record) {
    if (process.platform !== 'win32' || !record || !record.pid) return Promise.resolve('');
    const script = [
        "$ErrorActionPreference='SilentlyContinue'",
        'try {',
        '  $p = Get-Process -Id ([int]$env:VP_AUMID_PID) -ErrorAction Stop',
        '  $h = $p.MainWindowHandle',
        "  if ($h -eq 0) { Write-Output 'AUMID='; exit }",
        '  Add-Type -TypeDefinition @\'',
        'using System;',
        'using System.Runtime.InteropServices;',
        'public static class VpAumidRead {',
        ' [ComImport, Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]',
        ' public interface IPropertyStore {',
        '  [PreserveSig] int GetCount(out int count);',
        '  [PreserveSig] int GetAt(int index, out PROPERTYKEY key);',
        '  [PreserveSig] int GetValue(ref PROPERTYKEY key, out PROPVARIANT value);',
        '  [PreserveSig] int SetValue(ref PROPERTYKEY key, ref PROPVARIANT value);',
        '  [PreserveSig] int Commit();',
        ' }',
        ' [StructLayout(LayoutKind.Sequential)] public struct PROPERTYKEY {',
        '  public Guid fmtid; public int pid;',
        '  public PROPERTYKEY(Guid f, int p) { fmtid = f; pid = p; }',
        ' }',
        ' [StructLayout(LayoutKind.Sequential, Size = 24)] public struct PROPVARIANT {',
        '  public ushort vt; public ushort r1; public ushort r2; public ushort r3;',
        '  public IntPtr pwszVal;',
        ' }',
        ' [DllImport("shell32.dll")] public static extern int SHGetPropertyStoreForWindow(IntPtr hwnd, ref Guid riid, out IPropertyStore store);',
        ' public static string Get(IntPtr hwnd) {',
        '  Guid iid = new Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99");',
        '  IPropertyStore store;',
        '  int hr = SHGetPropertyStoreForWindow(hwnd, ref iid, out store);',
        '  if (hr < 0) return "hr=" + hr;',
        '  PROPERTYKEY key = new PROPERTYKEY(new Guid("9F4C2855-9F79-4A39-BE8D-D261E3964D33"), 5);',
        '  PROPVARIANT value;',
        '  hr = store.GetValue(ref key, out value);',
        '  if (hr < 0 || value.vt != 31 || value.pwszVal == IntPtr.Zero) return "hr=" + hr + ";vt=" + value.vt + ";ptr=" + value.pwszVal;',
        '  return Marshal.PtrToStringUni(value.pwszVal);',
        ' }',
        '}',
        "'@",
        '  Write-Output (\'AUMID=\' + [VpAumidRead]::Get($h))',
        '} catch { Write-Output \'AUMID=\' }',
    ].join('\n');
    return new Promise((resolve) => {
        execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
            windowsHide: true,
            timeout: 8000,
            env: { ...process.env, VP_AUMID_PID: String(record.pid) }
        }, (err, stdout, stderr) => {
            const match = /^AUMID=(.*)$/m.exec(String(stdout || ''));
            resolve(match ? match[1].trim() : '');
        });
    });
}

module.exports = Object.freeze({
    findChromeExecutable,
    setWindowAppUserModelId,
    getWindowAppUserModelId,
    reservePort,
    createProxyForwarder,
    launchProfile,
    focusProfile,
    closeProfile,
    connectCdp,
    openExtensionPage(record) {
        if (!record || !record.cdp) return Promise.resolve({ ok: false });
        return record.cdp.call('Target.createTarget', { url: 'chrome://extensions' })
            .then((result) => ({ ok: true, result }))
            .catch(() => ({ ok: false }));
    },
    navigate(record, url) {
        if (!record || !record.cdp) return Promise.resolve({ ok: false });
        return record.cdp.call('Target.createTarget', { url })
            .then((result) => ({ ok: true, result }))
            .catch(() => ({ ok: false }));
    }
});
