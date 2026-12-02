'use strict';
/* Clear only the saved reauth proof for one network Gmail. Cookies and
 * registry rows are preserved. The next upload mints a fresh proof. */
const { app, safeStorage } = require('electron');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const USER_DATA = path.join(process.env.APPDATA || '', 'vidpulse-ai-studio');
const EMAIL = (process.env.REA_EMAIL || '').toLowerCase();
app.setPath('userData', USER_DATA);

if (!EMAIL.includes('@')) { console.error('SET REA_EMAIL FIRST'); app.exit(1); }

app.whenReady().then(() => {
    const file = path.join(USER_DATA, 'ytc-sessions.enc');
    const sessions = JSON.parse(safeStorage.decryptString(fs.readFileSync(file)));
    const key = `network:${crypto.createHash('sha256').update(EMAIL).digest('hex').slice(0, 20)}`;
    const row = sessions[key];
    if (!row) { console.log('NO_SESSION ' + JSON.stringify({ email: EMAIL })); app.exit(1); return; }
    const hadProof = !!(row.rapt || row.sessionRiskCtx || row.capturedAt);
    delete row.rapt;
    delete row.sessionRiskCtx;
    delete row.capturedAt;
    sessions[key] = row;
    fs.writeFileSync(file, safeStorage.encryptString(JSON.stringify(sessions)));
    console.log('PROOF_CLEARED ' + JSON.stringify({ email: EMAIL, hadProof, cookieCount: (row.cookies || []).length }));
    app.exit(0);
}).catch((e) => { console.error(e && e.stack || e); app.exit(1); });
