'use strict';
/**
 * Real-app proxy verification for ROUND 27 real Google Chrome profiles.
 *
 * This harness still drives the Electron app with Playwright, but profile
 * traffic no longer lives in an Electron BrowserWindow. Each profile is opened
 * as a real chrome.exe process with its own --user-data-dir and loopback CDP
 * port. The harness discovers that port from the launched PID, attaches to the
 * real Chrome instance and reads the exit IP from pages in that Chrome window.
 *
 * Reads proxy lines from VP_AD_PROXY_LINES (host:port:user:pass, separated by
 * newlines or semicolons). Credentials are never printed or written to the
 * evidence file; the engine encrypts them in the selected profile root.
 *
 * Optional env:
 *   VP_AD_PROXY_TYPES   comma-separated http|socks5, one per profile
 *   VP_AD_REAL_ROOT     set to 1 to use the app's normal ~/.vidpulse-studio root
 *   VP_AD_SKIP_CREATE   set to 1 to verify existing "Proxy profile N" rows
 *   VP_AD_DEBUG_PORT    fixed local CDP port for the Electron app
 */
const { spawn, execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const net = require('net');
const { chromium } = require('playwright-core');

const ROOT = path.resolve(__dirname, '..');
const EVIDENCE = path.join(ROOT, 'screenshots', 'after', 'antidetect-proxy-playwright-evidence.json');

let pass = 0;
let fail = 0;
const pageErrors = [];
function check(name, condition, detail) {
    if (condition) { pass++; console.log('PASS ' + name + (detail ? ' — ' + detail : '')); }
    else { fail++; console.log('FAIL ' + name + (detail ? ' — ' + detail : '')); }
}
function sleep(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); }
function redact(line) {
    return String(line || '').split(':').slice(0, 2).join(':') + ':***';
}
function parseLines(raw) {
    return String(raw || '')
        .split(/[\n;]+/)
        .map((s) => s.trim())
        .filter(Boolean);
}
function parseProxy(line, type) {
    const parts = String(line).trim().split(':');
    if (parts.length < 4) throw new Error('proxy line must be host:port:user:pass');
    return {
        type,
        host: parts[0].trim(),
        port: Number(parts[1]),
        username: parts.slice(2, -1).join(':'),
        password: parts[parts.length - 1]
    };
}
function findJson(text) {
    const raw = String(text || '').trim();
    try { return JSON.parse(raw); } catch (_) { /* fall through */ }
    const start = raw.indexOf('{');
    const end = raw.lastIndexOf('}');
    if (start < 0 || end <= start) return null;
    try { return JSON.parse(raw.slice(start, end + 1)); } catch (_) { return null; }
}
function freePort() {
    return new Promise((resolve, reject) => {
        const server = net.createServer();
        server.once('error', reject);
        server.listen(0, '127.0.0.1', () => {
            const port = server.address().port;
            server.close(() => resolve(port));
        });
    });
}
async function waitForCdp(port, child, timeoutMs = 45000) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        if (child && child.exitCode !== null) throw new Error('Electron exited before CDP was ready.');
        try {
            const res = await fetch(`http://127.0.0.1:${port}/json/version`);
            if (res.ok) return await res.json();
        } catch (_) { /* not ready */ }
        await sleep(250);
    }
    throw new Error('Timed out waiting for the local CDP endpoint.');
}
async function findMainPage(browser) {
    for (const context of browser.contexts()) {
        for (const page of context.pages()) {
            try {
                if (await page.evaluate(() => !!window.electronAPI && !!window.AntiDetectUI)) return page;
            } catch (_) { /* not the main window */ }
        }
    }
    return null;
}
async function fetchSameOriginText(page) {
    try {
        return await page.evaluate(async () => {
            const res = await fetch(location.href, { cache: 'no-store' });
            return await res.text();
        });
    } catch (err) {
        pageErrors.push('fetchSameOriginText: ' + ((err && err.message) || String(err)).slice(0, 200));
        return '';
    }
}
function chromeCommandLine(pid) {
    if (!pid || process.platform !== 'win32') return '';
    const script = '$ErrorActionPreference="Stop";' +
        '$p=Get-CimInstance Win32_Process -Filter ("ProcessId=" + [int]$env:VP_PROBE_PID);' +
        'if($p){[Console]::Out.Write($p.CommandLine)}';
    try {
        return String(execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
            encoding: 'utf8',
            timeout: 8000,
            windowsHide: true,
            env: Object.assign({}, process.env, { VP_PROBE_PID: String(pid) }),
            stdio: ['ignore', 'pipe', 'ignore']
        }) || '');
    } catch (err) {
        return '';
    }
}
function chromeDebugPort(commandLine) {
    const match = /--remote-debugging-port=(\d+)/i.exec(String(commandLine || ''));
    return match ? Number(match[1]) : 0;
}
function chromeUserDataDir(commandLine) {
    const match = /--user-data-dir=(?:"([^"]+)"|(\S+))/i.exec(String(commandLine || ''));
    return match ? (match[1] || match[2] || '') : '';
}
function killPid(pid) {
    if (!pid) return;
    if (process.platform === 'win32') {
        try { spawnSyncSafe('taskkill', ['/PID', String(pid), '/T', '/F']); }
        catch (_) { /* best effort */ }
    } else {
        try { process.kill(pid, 'SIGTERM'); } catch (_) { /* best effort */ }
    }
}
function spawnSyncSafe(command, args) {
    const { spawnSync } = require('child_process');
    return spawnSync(command, args, { windowsHide: true, timeout: 8000, stdio: 'ignore' });
}
async function openRealChromePage(realBrowser, url) {
    const context = realBrowser.contexts()[0];
    if (!context) throw new Error('real Chrome context unavailable');
    let page = context.pages().find((candidate) => {
        try { return candidate.url().indexOf('ipinfo.io') >= 0; } catch (_) { return false; }
    });
    if (!page) page = await context.newPage();
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 }).catch((err) => {
        pageErrors.push('goto ' + url + ': ' + ((err && err.message) || String(err)).slice(0, 200));
    });
    return page;
}

(async () => {
    const raw = process.env.VP_AD_PROXY_LINES || '';
    const lines = parseLines(raw);
    if (!lines.length) throw new Error('VP_AD_PROXY_LINES is empty');
    const types = String(process.env.VP_AD_PROXY_TYPES || '')
        .split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
    const port = Number(process.env.VP_AD_DEBUG_PORT) || await freePort();
    if (!/^\d+$/.test(String(port)) || Number(port) < 1024 || Number(port) > 65535) {
        throw new Error('CDP port must be between 1024 and 65535');
    }
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-ad-playwright-'));
    const env = Object.assign({}, process.env, {
        VIDPULSE_ANTIDETECT_DEBUG_PORT: String(port)
    });
    // An empty ELECTRON_RUN_AS_NODE still makes Electron start as plain Node.
    delete env.ELECTRON_RUN_AS_NODE;
    if (process.env.VP_AD_REAL_ROOT !== '1') env.VIDPULSE_ANTIDETECT_DIR = tmp;

    const electronBin = process.platform === 'win32'
        ? path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron.exe')
        : path.join(ROOT, 'node_modules', '.bin', 'electron');
    if (!fs.existsSync(electronBin)) throw new Error('Electron binary is missing: ' + electronBin);
    const child = spawn(electronBin, ['.', '--dev'], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
    let stderr = '';
    child.stderr.on('data', (chunk) => { stderr += String(chunk).slice(-4000); });

    let browser = null;
    let mainPage = null;
    const realBrowsers = [];
    const openedProfiles = [];
    const evidence = {
        generatedAt: new Date().toISOString(),
        architecture: 'real-google-chrome-profiles',
        cdpPort: port,
        root: env.VIDPULSE_ANTIDETECT_DIR || 'app-default',
        checks: [],
        profiles: []
    };
    try {
        await waitForCdp(port, child);
        check('cdp-endpoint-ready', true, `127.0.0.1:${port}`);
        browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
        for (let i = 0; i < 120 && !mainPage; i++) {
            mainPage = await findMainPage(browser);
            if (!mainPage) await sleep(250);
        }
        if (!mainPage) {
            const targets = [];
            for (const ctx of browser.contexts()) {
                for (const p of ctx.pages()) {
                    targets.push({ url: p.url(), title: await p.title().catch(() => '') });
                }
            }
            evidence.targets = targets;
            console.log('CDP targets: ' + JSON.stringify(targets).slice(0, 1000));
        }
        check('playwright-connected-to-main-window', !!mainPage);
        if (!mainPage) throw new Error('main window unavailable');

        await mainPage.evaluate(() => window.showView('antidetect'));
        await mainPage.waitForSelector('#ad-bulk-setup', { state: 'visible', timeout: 10000 });
        check('quick-setup-visible-to-playwright', true);

        const skipCreate = process.env.VP_AD_SKIP_CREATE === '1';
        let state = null;
        let created = [];
        if (skipCreate) {
            state = await mainPage.evaluate(() => window.electronAPI.antidetectState());
            evidence.existingProfiles = state.profiles.map((p) => ({ name: p.name, proxy: p.proxyEnabled }));
            evidence.existingRoot = state.root;
            created = lines.map((_, i) => state.profiles.find((p) => p.name === `Proxy profile ${i + 1}` && p.proxyEnabled))
                .filter(Boolean);
            check('existing-profiles-found', created.length === lines.length, `${created.length}/${lines.length}`);
            if (created.length !== lines.length) throw new Error('expected proxy profiles are missing');
        } else {
            const beforeState = await mainPage.evaluate(() => window.electronAPI.antidetectState());
            const beforeCount = beforeState.profiles.length;
            await mainPage.click('#ad-bulk-setup');
            await mainPage.waitForSelector('#ad-bulk-proxy-lines', { state: 'visible' });
            fs.mkdirSync(path.join(ROOT, 'screenshots', 'after'), { recursive: true });
            await mainPage.screenshot({ path: path.join(ROOT, 'screenshots', 'after', 'antidetect-quick-setup.png'), fullPage: true });
            await mainPage.fill('#ad-bulk-proxy-lines', lines.join('\n'));
            await mainPage.selectOption('#ad-bulk-proxy-type', 'http');
            await mainPage.click('#ad-bulk-create');
            const deadline = Date.now() + 90000;
            while (Date.now() < deadline) {
                state = await mainPage.evaluate(() => window.electronAPI.antidetectState());
                if (state.profiles.length >= beforeCount + lines.length) break;
                await sleep(500);
            }
            check('profiles-created-in-order', !!state && state.profiles.length >= beforeCount + lines.length,
                `${beforeCount} -> ${state ? state.profiles.length : 'unknown'}`);
            if (!state) throw new Error('state unavailable after creation');
            created = state.profiles.slice(beforeCount, beforeCount + lines.length)
                .sort((a, b) => String(a.name).localeCompare(String(b.name), undefined, { numeric: true }));
        }

        // Existing proxy profiles may have been created with a previous set of
        // credentials. Configure every selected profile with the current real
        // proxy line before opening it, so the live IP check tests this run's
        // proxy rather than stale saved state.
        for (let i = 0; i < created.length; i++) {
            const proxy = parseProxy(lines[i], types[i] || 'http');
            const updated = await mainPage.evaluate((payload) =>
                window.electronAPI.antidetectProfileUpdate(payload), {
                    id: created[i].id,
                    proxy: {
                        enabled: true,
                        type: proxy.type,
                        host: proxy.host,
                        port: proxy.port,
                        username: proxy.username,
                        password: proxy.password
                    }
                });
            check(`proxy-${i + 1}-configured`, !!updated && updated.ok !== false,
                `${proxy.type}://${redact(lines[i])}`);
        }

        const details = [];
        for (let i = 0; i < created.length; i++) {
            const detail = await mainPage.evaluate((id) =>
                window.electronAPI.antidetectProfileDetail({ id }), created[i].id);
            details.push(detail);
        }
        check('unique-identity-seeds', new Set(details.map((d) => Number(d.profile.identitySeed))).size === details.length);
        check('unique-locales', new Set(details.map((d) => d.fingerprint.language)).size === details.length);
        check('unique-timezones', new Set(details.map((d) => d.fingerprint.timezone)).size === details.length);
        check('unique-countries', new Set(details.map((d) => d.profile.country || d.fingerprint.country)).size === details.length);
        check('credentials-encrypted', details.every((d) => d.proxy.hasCredentials === true));

        for (let i = 0; i < created.length; i++) {
            const proxy = parseProxy(lines[i], types[i] || 'http');
            const d = details[i];
            check(`proxy-${i + 1}-host-port`, d.proxy.host === proxy.host && Number(d.proxy.port) === proxy.port,
                redact(lines[i]));
            check(`proxy-${i + 1}-not-running-initially`, d.profile.status === 'closed');

            let pid = 0;
            let realBrowser = null;
            try {
                const opened = await mainPage.evaluate((payload) =>
                    window.electronAPI.antidetectProfileOpen(payload),
                    { id: created[i].id, url: 'https://ipinfo.io/json' });
                if (!opened || opened.ok === false || opened.chrome !== true) {
                    throw new Error((opened && opened.message) || 'real Chrome did not open');
                }
                pid = Number(opened.pid);
                openedProfiles.push({ id: created[i].id, pid });
                check(`proxy-${i + 1}-real-chrome-opened`, pid > 0, 'pid=' + pid);
                if (pid <= 0) throw new Error('Chrome PID missing');
                let alive = true;
                try { process.kill(pid, 0); } catch (_) { alive = false; }
                check(`proxy-${i + 1}-chrome-process-alive`, alive);

                const commandLine = chromeCommandLine(pid);
                const debugPort = chromeDebugPort(commandLine);
                const userDataDir = chromeUserDataDir(commandLine);
                check(`proxy-${i + 1}-chrome-command-line`, /chrome\.exe/i.test(commandLine),
                    commandLine ? 'chrome.exe command line read' : 'command line unavailable');
                check(`proxy-${i + 1}-isolated-user-data-dir`,
                    !!userDataDir && userDataDir.toLowerCase().indexOf(String(created[i].id).toLowerCase()) >= 0,
                    userDataDir ? path.basename(userDataDir) : 'missing');
                check(`proxy-${i + 1}-loopback-proxy-arg`,
                    /--proxy-server=(?:https?|socks5):\/\/127\.0\.0\.1:\d+/i.test(commandLine));
                check(`proxy-${i + 1}-credentials-not-in-command-line`,
                    commandLine.indexOf(proxy.username) < 0 && commandLine.indexOf(proxy.password) < 0);
                check(`proxy-${i + 1}-cdp-port-discovered`, debugPort > 1024 && debugPort <= 65535,
                    debugPort ? String(debugPort) : 'missing');
                if (!debugPort) throw new Error('Chrome debug port missing');
                await waitForCdp(debugPort, null, 30000);
                check(`proxy-${i + 1}-real-chrome-cdp-ready`, true, `127.0.0.1:${debugPort}`);

                realBrowser = await chromium.connectOverCDP(`http://127.0.0.1:${debugPort}`);
                realBrowsers.push(realBrowser);
                const page = await openRealChromePage(realBrowser, 'https://ipinfo.io/json');
                check(`proxy-${i + 1}-real-chrome-cdp-page`, !!page && /ipinfo\.io/.test(page.url()), page.url());
                const liveState = await mainPage.evaluate(() => window.electronAPI.antidetectState());
                const liveProfile = (liveState.profiles || []).find((p) => p.id === created[i].id);
                check(`proxy-${i + 1}-live-status-open`, !!liveProfile && liveProfile.status === 'open',
                    liveProfile ? 'status=' + liveProfile.status : 'missing');
                if (i === 0) {
                    await mainPage.screenshot({
                        path: path.join(ROOT, 'screenshots', 'after', 'antidetect-opened-state.png'),
                        fullPage: true
                    });
                }

                const ipJson = findJson(await fetchSameOriginText(page));
                // ipinfo.io rate-limits some exit IPs with a JSON 429. That is
                // an upstream service condition, not a browser/proxy failure:
                // the independent ipapi.co check below still proves the IP.
                const ipLimited = !!ipJson && (Number(ipJson.status) === 429 ||
                    /rate\s*limit/i.test(String((ipJson.error && (ipJson.error.title || ipJson.error.message)) || '')));
                check(`proxy-${i + 1}-ipinfo-ip-or-rate-limit`,
                    (!!ipJson && ipJson.ip === proxy.host) || ipLimited,
                    ipLimited ? 'ipinfo.io rate-limited (429); verified by ipapi.co' :
                        (ipJson ? `observed=${ipJson.ip} city=${ipJson.city || '?'} country=${ipJson.country || '?'}` : 'no JSON'));

                await page.goto('https://ipapi.co/json/', { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {});
                await sleep(1500);
                const ipApi = findJson(await fetchSameOriginText(page));
                check(`proxy-${i + 1}-ipapi-ip`, !!ipApi && ipApi.ip === proxy.host,
                    ipApi ? `observed=${ipApi.ip}` : 'no JSON');

                await page.goto('https://browserleaks.com/dns', { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {});
                await sleep(2500);
                const dnsText = await fetchSameOriginText(page);
                check(`proxy-${i + 1}-dns-page`,
                    dnsText.indexOf('DNS Servers') >= 0 || dnsText.indexOf('DNS Leak') >= 0 ||
                    /browserleaks\.com\/dns/i.test(page.url()));

                await page.evaluate(() => { document.title = 'vp-playwright-controlled-real-chrome'; });
                const controlled = await page.title();
                check(`proxy-${i + 1}-playwright-control`, controlled === 'vp-playwright-controlled-real-chrome');

                evidence.profiles.push({
                    name: created[i].name,
                    profileId: created[i].id,
                    chromePid: pid,
                    debugPort,
                    userDataDir,
                    proxyType: proxy.type,
                    proxyHost: proxy.host,
                    proxyPort: proxy.port,
                    pageUrl: page.url(),
                    bodySample: String(await fetchSameOriginText(page)).slice(0, 400),
                    ipinfo: ipJson ? { ip: ipJson.ip, city: ipJson.city, country: ipJson.country, timezone: ipJson.timezone } : null,
                    ipapiIp: ipApi ? ipApi.ip : null,
                    dnsPageLoaded: dnsText.indexOf('DNS Servers') >= 0 || dnsText.indexOf('DNS Leak') >= 0,
                    identitySeed: Number(d.profile.identitySeed),
                    locale: d.fingerprint.language,
                    timezone: d.fingerprint.timezone,
                    country: d.profile.country || d.fingerprint.country
                });
            } catch (err) {
                check(`proxy-${i + 1}-browser-check`, false, (err && err.message || String(err)).slice(0, 160));
            } finally {
                if (realBrowser) await realBrowser.close().catch(() => {});
                if (pid) {
                    const closed = await mainPage.evaluate((payload) =>
                        window.electronAPI.antidetectProfileOpen(payload), { id: created[i].id, action: 'close' });
                    check(`proxy-${i + 1}-browser-closed-state`,
                        !!closed && closed.ok !== false && closed.closed === true);
                    if (!closed || closed.ok === false || closed.closed !== true) killPid(pid);
                    const index = openedProfiles.findIndex((entry) => entry.pid === pid);
                    if (index >= 0) openedProfiles.splice(index, 1);
                }
            }
        }

        check('socks5-configured-for-real-chrome',
            created.length < 2 || types[1] !== 'socks5' ||
            (/socks5/.test(String(details[1] && details[1].proxy.type || '')) && details[1].proxy.hasCredentials === true));
    } catch (err) {
        check('harness-completed', false, (err && err.message || String(err)).slice(0, 200));
        if (stderr) evidence.stderrTail = stderr.slice(-1200);
    } finally {
        for (const entry of openedProfiles.slice().reverse()) {
            if (mainPage) {
                await mainPage.evaluate((payload) => window.electronAPI.antidetectProfileOpen(payload),
                    { id: entry.id, action: 'close' }).catch(() => {});
            }
            killPid(entry.pid);
        }
        for (const realBrowser of realBrowsers.slice().reverse()) {
            await realBrowser.close().catch(() => {});
        }
        evidence.checks.push({ pass, fail });
        evidence.pageErrors = pageErrors.slice(-20);
        if (stderr) {
            evidence.stderrTail = stderr.slice(-1600);
            evidence.loadErrors = stderr.split(/\r?\n/)
                .filter((line) => line.indexOf('Failed to load URL') >= 0).slice(-20);
        }
        fs.mkdirSync(path.dirname(EVIDENCE), { recursive: true });
        fs.writeFileSync(EVIDENCE, JSON.stringify(evidence, null, 2) + '\n', 'utf8');
        if (browser) await browser.close().catch(() => {});
        if (child && child.exitCode === null) child.kill();
    }
    console.log('---');
    console.log('PASS ' + pass + ' / FAIL ' + fail);
    console.log('Evidence: ' + EVIDENCE);
    process.exit(fail ? 1 : 0);
})().catch((err) => {
    console.error(err && err.stack ? err.stack : String(err));
    process.exit(1);
});
