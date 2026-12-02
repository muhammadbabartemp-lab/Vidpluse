'use strict';
/* Clear only the cached reauth proof so a fresh phone-approved proof is minted. */
const { app, safeStorage } = require('electron');
const fs = require('fs');
const path = require('path');
const USER_DATA = path.join(process.env.APPDATA || '', 'vidpulse-ai-studio');
app.setPath('userData', USER_DATA);
app.whenReady().then(() => {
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
        console.log('CLEARED ' + key);
    });
    fs.writeFileSync(p, safeStorage.encryptString(JSON.stringify(data)));
    app.exit(0);
}).catch((e) => { console.error('ERROR ' + e.message); app.exit(1); });
