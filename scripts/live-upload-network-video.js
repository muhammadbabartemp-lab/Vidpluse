'use strict';
/* One-shot live network-only private upload for the user's supplied video. */
console.log('LIVE_UPLOAD_START');
const { app, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');

const ROOT = path.resolve(__dirname, '..');
const USER_DATA = path.join(process.env.APPDATA || '', 'vidpulse-ai-studio');
process.env.VIDPULSE_YOUTUBE_DIR = USER_DATA;
process.env.VIDPULSE_SETTINGS_DIR = USER_DATA;
app.setPath('userData', USER_DATA);

const VIDEO_PATH = process.env.VIDPULSE_UPLOAD_VIDEO_PATH ||
    'C:\\Users\\shabb\\Downloads\\Video\\Not sure if you caught my reaction at the end but I think this still counts 😅10 years ago, I wa.mp4';
const TARGET_EMAIL = process.env.VIDPULSE_UPLOAD_EMAIL || 'moneymatrix2004@gmail.com';
const TARGET_CHANNEL_ID = process.env.VIDPULSE_UPLOAD_CHANNEL_ID || '';

let pass = 0;
let fail = 0;
function check(name, ok, detail) {
    if (ok) { pass += 1; console.log('PASS ' + name); }
    else { fail += 1; console.log('FAIL ' + name + (detail ? ' — ' + detail : '')); }
}

app.whenReady().then(async () => {
    const keepAlive = new BrowserWindow({ width: 1, height: 1, show: false, webPreferences: { sandbox: true } });
    try {
        const engine = require(path.join(ROOT, 'src', 'engine', 'youtubeChannelManager.js'));
        const registryPath = path.join(USER_DATA, 'ytc-channels.json');
        const before = JSON.parse(fs.readFileSync(registryPath, 'utf8'));
        const ids = Object.keys(before.accounts || {}).filter((id) => {
            const row = before.accounts[id];
            return row && row.authMode === 'network' && row.email === TARGET_EMAIL;
        });
        check('saved-network-account', ids.length === 1, JSON.stringify(ids));
        if (ids.length !== 1) throw new Error('Expected exactly one saved network Gmail for ' + TARGET_EMAIL + '.');

        const destinationId = ids[0];
        const account = before.accounts[destinationId];
        const status = await engine.sessionStatus({ destinationId, email: account.email });
        check('network-session-connected', status.ok === true && status.connected === true, JSON.stringify(status));

        const channels = Array.isArray(account.channels) ? account.channels : [];
        const channel = TARGET_CHANNEL_ID
            ? channels.find((c) => c && c.id === TARGET_CHANNEL_ID)
            : channels[0];
        check('saved-channel-available', !!channel, JSON.stringify(channels.map((c) => c.id)));
        if (!channel) throw new Error('No matching saved channel to receive the upload.');

        check('video-file-exists', fs.existsSync(VIDEO_PATH) && fs.statSync(VIDEO_PATH).size > 0, VIDEO_PATH);
        if (!fs.existsSync(VIDEO_PATH)) throw new Error('Supplied video file does not exist.');

        const title = process.env.VIDPULSE_UPLOAD_TITLE || path.basename(VIDEO_PATH, path.extname(VIDEO_PATH));
        console.log('UPLOAD_EMAIL ' + account.email);
        console.log('UPLOAD_TITLE ' + title);
        console.log('UPLOAD_CHANNEL ' + channel.id + ' ' + channel.handle);

        const result = await engine.networkUploadVideo({
            destinationId,
            email: account.email,
            videoPath: VIDEO_PATH,
            channelId: channel.id,
            title,
            description: '',
            privacy: 'PRIVATE'
        });
        console.log('UPLOAD_RESULT ' + JSON.stringify(result, null, 2));
        check('upload-result-ok', result.ok === true && !!result.videoId, JSON.stringify(result));
        check('upload-source-http-network', !result.upload || result.upload.uploadSource === 'http-network',
            result.upload && result.upload.uploadSource);
        check('privacy-private', !result.upload || result.upload.privacy === 'PRIVATE',
            result.upload && result.upload.privacy);

        const after = JSON.parse(fs.readFileSync(registryPath, 'utf8'));
        const uploads = Array.isArray(after.accounts[destinationId].uploads) ? after.accounts[destinationId].uploads : [];
        const saved = uploads.find((item) => item.videoId === result.videoId);
        check('upload-persisted', !!saved, JSON.stringify(uploads.map((item) => item.videoId)));
        check('saved-privacy-private', !!saved && saved.privacy === 'PRIVATE', saved && saved.privacy);
        if (saved) {
            console.log('VIDEO_ID ' + saved.videoId);
            console.log('VIDEO_URL ' + saved.url);
            console.log('VIDEO_TITLE ' + saved.title);
            console.log('VIDEO_PRIVACY ' + saved.privacy);
        }
        console.log('---');
        console.log('PASS ' + pass + ' / FAIL ' + fail);
        if (!keepAlive.isDestroyed()) keepAlive.destroy();
        app.exit(fail ? 1 : 0);
    } catch (e) {
        console.error('LIVE_UPLOAD_ERROR ' + (e && e.stack || e));
        if (!keepAlive.isDestroyed()) keepAlive.destroy();
        app.exit(1);
    }
}).catch((e) => { console.error('APP_READY_ERROR ' + (e && e.stack || e)); app.exit(1); });
