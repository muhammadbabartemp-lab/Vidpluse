'use strict';
/* Read-only: list cookie names/domains in the saved network sign-in partition. */
const { app, session } = require('electron');
const path = require('path');
const USER_DATA = path.join(process.env.APPDATA || '', 'vidpulse-ai-studio');
app.setPath('userData', USER_DATA);
app.whenReady().then(async () => {
    const cookies = await session.fromPartition('persist:ytc-network-connect').cookies.get({});
    const rows = cookies.map((c) => ({
        name: c.name,
        domain: c.domain,
        path: c.path,
        expires: c.expirationDate ? new Date(c.expirationDate * 1000).toISOString() : 'session',
        secure: !!c.secure,
        httpOnly: !!c.httpOnly
    })).sort((a, b) => a.domain.localeCompare(b.domain) || a.name.localeCompare(b.name));
    console.log('COOKIE_COUNT ' + rows.length);
    rows.forEach((r) => console.log('COOKIE ' + JSON.stringify(r)));
    app.exit(0);
}).catch((e) => { console.error('ERROR ' + (e && e.stack || e)); app.exit(1); });
