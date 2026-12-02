'use strict';
/* Refresh first-party cookies from the saved partition, then probe HTTPS-only
 * attestation minting. Saves only YouTube-domain cookies, no browser upload.
 */
const { app, BrowserWindow, session, safeStorage } = require('electron');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const USER_DATA = path.join(process.env.APPDATA || '', 'vidpulse-ai-studio');
process.env.VIDPULSE_YOUTUBE_DIR = USER_DATA;
process.env.VIDPULSE_SETTINGS_DIR = USER_DATA;
app.setPath('userData', USER_DATA);

const EMAIL = (process.env.REA_EMAIL || 'moneymatrix2004@gmail.com').toLowerCase();
const CHANNEL_ID = process.env.REA_CHANNEL_ID || 'UCbtBmFxtcWGXM5zYM1EecKQ';
const OUT = path.join(ROOT, 'screenshots', 'after', 'refresh-cookie-attestation-probe');
const SESSIONS = path.join(USER_DATA, 'ytc-sessions.enc');
const crypto = require('crypto');
const key = 'network:' + crypto.createHash('sha256').update(EMAIL).digest('hex').slice(0, 20);
fs.mkdirSync(OUT, { recursive: true });

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

app.whenReady().then(async () => {
    const keepAlive = new BrowserWindow({ width: 1, height: 1, show: false, webPreferences: { sandbox: true } });
    try {
        const win = new BrowserWindow({
            width: 1100, height: 760, show: true,
            webPreferences: { partition: 'persist:ytc-network-connect', nodeIntegration: false, contextIsolation: true, sandbox: true }
        });
        console.log('STEP gmail-open');
        await win.loadURL('https://gmail.com/');
        await sleep(9000);
        const png = (await win.webContents.capturePage()).toPNG();
        fs.writeFileSync(path.join(OUT, '01-gmail.png'), png);
        console.log('GMAIL_URL ' + win.webContents.getURL() + ' SCREENSHOT_BYTES ' + png.length);
        await win.loadURL('https://www.youtube.com/');
        await sleep(7000);
        await win.loadURL(`https://studio.youtube.com/channel/${CHANNEL_ID}/videos`);
        await sleep(7000);
        const png2 = (await win.webContents.capturePage()).toPNG();
        fs.writeFileSync(path.join(OUT, '02-studio.png'), png2);
        console.log('STUDIO_URL ' + win.webContents.getURL() + ' SCREENSHOT_BYTES ' + png2.length);
        if (!win.isDestroyed()) win.destroy();

        const all = await session.fromPartition('persist:ytc-network-connect').cookies.get({});
        const cookies = all
            .filter((c) => /\.?youtube\.com$/i.test(String(c.domain || '').toLowerCase()))
            .map((c) => ({ name: c.name, value: c.value, domain: c.domain, path: c.path || '/' }));
        console.log('COOKIE_SHAPE ' + JSON.stringify({ count: cookies.length, hasSid: cookies.some((c) => c.name === 'SID'), hasSapisid: cookies.some((c) => c.name === 'SAPISID') }));

        const sessions = JSON.parse(safeStorage.decryptString(fs.readFileSync(SESSIONS)));
        sessions[key] = { ...(sessions[key] || {}), cookies, connectedAt: new Date().toISOString() };
        fs.writeFileSync(SESSIONS, safeStorage.encryptString(JSON.stringify(sessions)));

        const engine = require(path.join(ROOT, 'src', 'engine', 'youtubeChannelManager.js'));
        const boot = await engine.bootstrapNetworkStudio(EMAIL);
        console.log('BOOT ' + JSON.stringify({
            ok: boot.ok, status: boot.status, code: boot.code, error: boot.error,
            origin: boot.origin, contextKeys: boot.context ? Object.keys(boot.context) : [],
            requestKeys: boot.context && boot.context.request ? Object.keys(boot.context.request) : []
        }));
        if (!boot.ok) throw new Error('bootstrap failed');
        const result = await engine.mintStudioAttestation(boot, CHANNEL_ID);
        console.log('ATTEST ' + JSON.stringify({
            ok: result.ok, stage: result.stage, status: result.status, code: result.code,
            error: result.error, keys: result.keys,
            eatsLength: result.eats ? result.eats.length : 0,
            sessionTokenLength: result.sessionToken ? result.sessionToken.length : 0
        }));
        if (!keepAlive.isDestroyed()) keepAlive.destroy();
        app.exit(result.ok ? 0 : 2);
    } catch (e) {
        console.error('PROBE_ERROR ' + (e && e.stack || e));
        if (!keepAlive.isDestroyed()) keepAlive.destroy();
        app.exit(1);
    }
}).catch((e) => { console.error('APP_READY_ERROR ' + (e && e.stack || e)); app.exit(1); });
