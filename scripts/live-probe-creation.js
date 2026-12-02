'use strict';
/* Diagnostic: isolate the live network-only creation form call. */
console.log('PROBE_START');
const { app } = require('electron');
const path = require('path');
const USER_DATA = path.join(process.env.APPDATA || '', 'vidpulse-ai-studio');
process.env.VIDPULSE_YOUTUBE_DIR = USER_DATA;
process.env.VIDPULSE_SETTINGS_DIR = USER_DATA;
app.setPath('userData', USER_DATA);
app.commandLine.appendSwitch('disable-gpu');
app.commandLine.appendSwitch('disable-software-rasterizer');

const timer = setInterval(() => {}, 1000);
app.whenReady().then(async () => {
    const ROOT = path.resolve(__dirname, '..');
    const engine = require(path.join(ROOT, 'src', 'engine', 'youtubeChannelManager.js'));
    const email = 'moneymatrix2004@gmail.com';
    const status = await engine.sessionStatus({ email });
    console.log('STATUS ' + JSON.stringify(status));
    console.log('FORM_START');
    const form = await engine.getCreationForm({ email });
    console.log('FORM_RESULT ' + JSON.stringify(form, null, 2));
    clearInterval(timer);
    app.exit(0);
}).catch((e) => {
    console.error('PROBE_ERROR ' + (e && e.stack || e));
    clearInterval(timer);
    app.exit(1);
});
