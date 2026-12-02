'use strict';
/* Read-only: print only authuser index metadata for saved network sessions. */
const { app, safeStorage, session } = require('electron');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const USER_DATA = path.join(process.env.APPDATA || '', 'vidpulse-ai-studio');
app.setPath('userData', USER_DATA);

app.whenReady().then(async () => {
    const live = await session.fromPartition('persist:ytc-network-connect').cookies.get({});
    console.log(JSON.stringify({
        partitionAuthuserCookies: live.filter((c) => /authuser/i.test(c.name || ''))
            .map((c) => ({ name: c.name, domain: c.domain, value: String(c.value).slice(0, 8) }))
    }));

    const raw = fs.readFileSync(path.join(USER_DATA, 'ytc-sessions.enc'));
    const sessions = JSON.parse(safeStorage.decryptString(raw));
    const emails = (process.env.REA_EMAILS || 'babar2004122523@gmail.com,moneymatrix2004@gmail.com').split(',');
    emails.forEach((email) => {
        const key = `network:${crypto.createHash('sha256').update(email.trim().toLowerCase()).digest('hex').slice(0, 20)}`;
        const row = sessions[key] || {};
        const cookies = Array.isArray(row.cookies) ? row.cookies : [];
        console.log(JSON.stringify({
            email: email.trim(),
            cookieCount: cookies.length,
            authuserCookies: cookies.filter((c) => /authuser/i.test(c.name || ''))
                .map((c) => ({ name: c.name, domain: c.domain, value: String(c.value).slice(0, 8) }))
        }));
    });
    app.exit(0);
}).catch((e) => { console.error(e && e.stack || e); app.exit(1); });
