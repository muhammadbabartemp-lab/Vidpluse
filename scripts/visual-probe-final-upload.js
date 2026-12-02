'use strict';
/* Capture the final uploaded private video row in the saved network session. */
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const USER_DATA = path.join(process.env.APPDATA || '', 'vidpulse-ai-studio');
app.setPath('userData', USER_DATA);
const OUT = path.join(__dirname, '..', 'screenshots', 'after', 'incident-studio-upload');
const CHANNEL_ID = 'UCbtBmFxtcWGXM5zYM1EecKQ';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
app.whenReady().then(async () => {
    fs.mkdirSync(OUT, { recursive: true });
    const win = new BrowserWindow({ title: 'Final upload verification', width: 1440, height: 1000, show: true,
        webPreferences: { partition: 'persist:ytc-network-connect', nodeIntegration: false, contextIsolation: true, sandbox: true } });
    await win.loadURL(`https://studio.youtube.com/channel/${CHANNEL_ID}/videos`);
    await sleep(9000);
    for (const [label, wait] of [['08-final-immediate', 0], ['09-final-20s', 20000], ['10-final-45s', 25000], ['11-final-90s', 45000]]) {
        if (wait) await sleep(wait);
        const png = await win.webContents.capturePage();
        const file = path.join(OUT, label + '.png');
        fs.writeFileSync(file, png.toPNG());
        const summary = await win.webContents.executeJavaScript(`(() => ({
            title: document.title,
            url: location.href,
            hasVideo: (document.body.innerText || '').includes('nEDLhrHnfVs'),
            text: (document.body.innerText || '').slice(0, 900)
        }))()`, true);
        console.log('FINAL_SHOT ' + label + ' ' + file);
        console.log('FINAL_STATE_' + label + ' ' + JSON.stringify(summary));
    }
    app.exit(0);
}).catch((e) => { console.error('FINAL_PROBE_ERROR ' + (e && e.stack || e)); app.exit(2); });
