'use strict';
/* Open the saved network session's Studio upload page for passive REA inspection. */
const { app, BrowserWindow } = require('electron');
const path = require('path');
const USER_DATA = path.join(process.env.APPDATA || '', 'vidpulse-ai-studio');
app.setPath('userData', USER_DATA);
const CHANNEL_ID = 'UCbtBmFxtcWGXM5zYM1EecKQ';
const URLS = [
    process.env.REA_URL || `https://studio.youtube.com/channel/${CHANNEL_ID}/videos/upload`,
    'https://studio.youtube.com/'
];

app.whenReady().then(async () => {
    const win = new BrowserWindow({
        title: 'REA Studio inspection',
        width: 1280,
        height: 900,
        show: true,
        webPreferences: {
            partition: 'persist:ytc-network-connect',
            nodeIntegration: false,
            contextIsolation: true,
            sandbox: true
        }
    });
    win.webContents.on('did-finish-load', () => {
        try { console.log('REA_PAGE ' + JSON.stringify({ url: win.webContents.getURL(), title: win.webContents.getTitle() })); }
        catch (e) { console.log('REA_PAGE_ERROR'); }
    });
    try { await win.loadURL(URLS[0]); } catch (e) { console.log('REA_LOAD_ERROR ' + (e && e.message)); }
    console.log('REA_CDP_READY');
    // Keep the target alive for passive inspection until explicitly stopped.
}).catch((e) => { console.error('REA_SCRIPT_ERROR ' + (e && e.stack || e)); app.exit(1); });
