'use strict';
const { app, safeStorage } = require('electron');
const fs = require('fs');
const path = require('path');
const USER_DATA = path.join(process.env.APPDATA || '', 'vidpulse-ai-studio');
app.setPath('userData', USER_DATA);
app.whenReady().then(() => {
    const p = path.join(USER_DATA, 'ytc-sessions.enc');
    const raw = fs.readFileSync(p);
    const data = JSON.parse(safeStorage.decryptString(raw));
    console.log('SESSION_KEYS ' + JSON.stringify(Object.keys(data)));
    Object.keys(data).forEach((k) => {
        const row = data[k] || {};
        console.log('SESSION_ROW ' + k + ' cookies=' + (Array.isArray(row.cookies) ? row.cookies.length : 0) +
            ' rapt=' + (row.rapt ? 'yes' : 'no') + ' capturedAt=' + String(row.capturedAt || ''));
    });
    app.exit(0);
});
