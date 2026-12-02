'use strict';
/* Loop: refresh the Gmail session exactly like Connect Accounts/Open Gmail, then retry private upload. */
const { app, BrowserWindow, safeStorage } = require('electron');
const path = require('path');
const fs = require('fs');

const ROOT = path.resolve(__dirname, '..');
const USER_DATA = path.join(process.env.APPDATA || '', 'vidpulse-ai-studio');
app.setPath('userData', USER_DATA);
const EMAIL = 'moneymatrix2004@gmail.com';
const VIDEO_PATH = 'C:\\Users\\shabb\\Downloads\\Video\\Not sure if you caught my reaction at the end but I think this still counts 😅10 years ago, I wa.mp4';
const MAX_ATTEMPTS = 4;

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

function clearProof() {
    const p = path.join(USER_DATA, 'ytc-sessions.enc');
    const data = JSON.parse(safeStorage.decryptString(fs.readFileSync(p)));
    Object.keys(data).forEach((key) => {
        if (!key.startsWith('network:')) return;
        const row = data[key] || {};
        delete row.rapt;
        delete row.sessionRiskCtx;
        delete row.capturedAt;
        delete row.context;
        data[key] = row;
    });
    fs.writeFileSync(p, safeStorage.encryptString(JSON.stringify(data)));
}

function findGmailWindow() {
    return BrowserWindow.getAllWindows().find((win) => {
        try {
            const url = win.webContents.getURL() || '';
            const title = win.getTitle() || '';
            return /gmail\.com|mail\.google\.com|accounts\.google\.com/.test(url) || title === 'Add Gmail';
        } catch (e) { return false; }
    }) || null;
}

async function refreshLikeOpenGmail(engine) {
    const pending = engine.openNetworkGmail();
    await sleep(10000);
    const win = findGmailWindow();
    if (!win) throw new Error('Open Gmail window was not found.');
    for (const url of ['https://www.youtube.com/', 'https://studio.youtube.com/']) {
        try {
            await win.webContents.loadURL(url);
            console.log('REFRESH_NAV ' + url + ' -> ' + win.webContents.getURL());
        } catch (e) {
            console.log('REFRESH_NAV_ERROR ' + url + ' ' + e.message);
        }
        await sleep(5000);
    }
    if (!win.isDestroyed()) win.close();
    return await pending;
}

app.whenReady().then(async () => {
    const keepAlive = new BrowserWindow({ width: 1, height: 1, show: false, webPreferences: { sandbox: true } });
    const engine = require(path.join(ROOT, 'src', 'engine', 'youtubeChannelManager.js'));
    const registryPath = path.join(USER_DATA, 'ytc-channels.json');
    const before = JSON.parse(fs.readFileSync(registryPath, 'utf8'));
    const id = Object.keys(before.accounts || {}).find((key) => {
        const row = before.accounts[key];
        return row && row.authMode === 'network' && row.email === EMAIL;
    });
    if (!id) throw new Error('Saved network Gmail not found.');
    const channel = (before.accounts[id].channels || [])[0];
    if (!channel) throw new Error('Saved channel not found.');

    let succeeded = false;
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
        console.log('=== ATTEMPT ' + attempt + ' ===');
        try {
            clearProof();
            const refreshed = await refreshLikeOpenGmail(engine);
            console.log('REFRESH_RESULT ' + JSON.stringify({ ok: refreshed.ok, email: refreshed.email, error: refreshed.error }));
            if (!refreshed.ok) throw new Error(refreshed.error || 'Open Gmail refresh failed.');

            const result = await engine.networkUploadVideo({
                destinationId: id,
                email: EMAIL,
                videoPath: VIDEO_PATH,
                channelId: channel.id,
                title: path.basename(VIDEO_PATH, path.extname(VIDEO_PATH)),
                description: '',
                privacy: 'PRIVATE'
            });
            console.log('UPLOAD_RESULT ' + JSON.stringify({
                ok: result.ok,
                videoId: result.videoId || '',
                error: result.error,
                code: result.code,
                warning: result.warning || ''
            }));
            if (result.ok && result.videoId) {
                console.log('SUCCESS_VIDEO_ID ' + result.videoId);
                console.log('SUCCESS_URL ' + result.upload.url);
                succeeded = true;
                break;
            }
        } catch (e) {
            console.log('ATTEMPT_ERROR ' + (e && e.message || e));
        }
        await sleep(3000);
    }
    console.log('LOOP_DONE success=' + succeeded);
    if (!keepAlive.isDestroyed()) keepAlive.destroy();
    setTimeout(() => app.exit(succeeded ? 0 : 1), 1000);
}).catch((e) => { console.error('LOOP_FATAL ' + (e && e.stack || e)); setTimeout(() => app.exit(1), 1000); });
