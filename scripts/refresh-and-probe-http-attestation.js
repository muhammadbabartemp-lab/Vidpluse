'use strict';
/* Refresh the saved first-party session using the app's Open Gmail logic,
 * then probe HTTPS-only attestation minting. No upload is performed.
 */
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const USER_DATA = path.join(process.env.APPDATA || '', 'vidpulse-ai-studio');
process.env.VIDPULSE_YOUTUBE_DIR = USER_DATA;
process.env.VIDPULSE_SETTINGS_DIR = USER_DATA;
app.setPath('userData', USER_DATA);

const EMAIL = process.env.REA_EMAIL || 'moneymatrix2004@gmail.com';
const CHANNEL_ID = process.env.REA_CHANNEL_ID || 'UCbtBmFxtcWGXM5zYM1EecKQ';
const OUT = path.join(ROOT, 'screenshots', 'after', 'refresh-attestation-probe');
fs.mkdirSync(OUT, { recursive: true });

app.whenReady().then(async () => {
    const keepAlive = new BrowserWindow({ width: 1, height: 1, show: false, webPreferences: { sandbox: true } });
    try {
        const engine = require(path.join(ROOT, 'src', 'engine', 'youtubeChannelManager.js'));
        const refresh = engine.openNetworkGmail();
        await new Promise((resolve) => setTimeout(resolve, 10000));
        const visible = BrowserWindow.getAllWindows().filter((win) => win !== keepAlive && !win.isDestroyed());
        if (visible[0]) {
            const png = (await visible[0].webContents.capturePage()).toPNG();
            fs.writeFileSync(path.join(OUT, '01-gmail-before-close.png'), png);
            console.log('SCREENSHOT_BYTES ' + png.length);
            console.log('GMAIL_URL ' + visible[0].webContents.getURL());
        }
        await new Promise((resolve) => setTimeout(resolve, 2000));
        BrowserWindow.getAllWindows().forEach((win) => {
            if (win !== keepAlive && !win.isDestroyed()) win.close();
        });
        const refreshed = await refresh;
        console.log('REFRESH ' + JSON.stringify({ ok: refreshed.ok, email: refreshed.email, code: refreshed.code, error: refreshed.error }));
        if (!refreshed.ok) throw new Error('refresh failed');

        const boot = await engine.bootstrapNetworkStudio(EMAIL);
        console.log('BOOT ' + JSON.stringify({
            ok: boot.ok, origin: boot.origin, status: boot.status, code: boot.code,
            error: boot.error, contextKeys: boot.context ? Object.keys(boot.context) : []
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
