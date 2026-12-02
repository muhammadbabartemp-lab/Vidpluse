'use strict';
/* Read-only diagnostic: identify first-party sources of the signed-in Gmail.
 * No sign-in, no upload, no session or registry write, no secret output.
 */
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const USER_DATA = path.join(process.env.APPDATA || '', 'vidpulse-ai-studio');
const OUT = path.join(ROOT, 'screenshots', 'after', 'account-identity-diagnostic-r47');
app.setPath('userData', USER_DATA);
fs.mkdirSync(OUT, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function safeText(value) {
    const s = typeof value === 'string' ? value : '';
    if (!s || /token|cookie|signature|authorization/i.test(s) || s.length > 180) return '';
    return s.replace(/\s+/g, ' ').trim();
}

app.whenReady().then(async () => {
    const engine = require(path.join(ROOT, 'src', 'engine', 'youtubeChannelManager.js'));
    const registry = JSON.parse(fs.readFileSync(path.join(USER_DATA, 'ytc-channels.json'), 'utf8'));
    const rows = Object.keys(registry.accounts || {})
        .map((id) => Object.assign({ id }, registry.accounts[id]))
        .filter((row) => row.authMode === 'network' && row.email);
    console.log('NETWORK_ROW_COUNT ' + rows.length);
    rows.forEach((row, i) => console.log('ROW ' + i + ' ' + row.email + ' ' + (row.name || '') + ' channels=' + ((row.channels || []).length)));

    const target = rows[rows.length - 1] || rows[0];
    if (!target) { console.log('NO_NETWORK_ROW'); app.exit(0); return; }
    const boot = await engine.bootstrapNetworkStudio(target.email, (target.channels[0] || {}).id || '');
    console.log('BOOT ' + JSON.stringify({ ok: boot.ok, email: boot.email, code: boot.code || '', hasKey: !!boot.key }));
    if (boot.ok) {
        const menu = await engine.innertube(boot, 'account/account_menu', { context: boot.context });
        console.log('MENU ' + JSON.stringify({ ok: menu.ok, status: menu.status, code: menu.code || '' }));
        const found = [];
        const renderers = new Set();
        function walk(value, trail, depth) {
            if (!value || typeof value !== 'object' || depth > 16) return;
            if (Array.isArray(value)) { value.forEach((v, i) => walk(v, trail + '[' + i + ']', depth + 1)); return; }
            Object.keys(value).forEach((key) => {
                const next = trail ? trail + '.' + key : key;
                if (/Renderer$/.test(key)) renderers.add(key);
                if (/email|accountname|channelhandle|channelid|accountid|externalid|gaia|givenname|familyname/i.test(key)) {
                    const text = safeText(value[key]);
                    if (text) found.push({ path: next, value: text });
                }
                if (typeof value[key] === 'string' && value[key].includes('@')) {
                    const text = safeText(value[key]);
                    if (text) found.push({ path: next, value: text });
                }
                walk(value[key], next, depth + 1);
            });
        }
        walk(menu.json || {}, '', 0);
        console.log('RENDERERS ' + JSON.stringify(Array.from(renderers).sort()));
        console.log('IDENTITY_FIELDS ' + JSON.stringify(found.slice(0, 80), null, 2));
    }

    // Gmail's own first-party page title is another independent identity source.
    const win = new BrowserWindow({
        title: 'Account identity diagnostic', width: 1100, height: 760, show: true,
        webPreferences: { partition: 'persist:ytc-network-connect', nodeIntegration: false, contextIsolation: true, sandbox: true }
    });
    await win.loadURL('https://gmail.com/');
    await sleep(9000);
    const runtime = await win.webContents.executeJavaScript(`(() => {
        const hints = Array.from(document.querySelectorAll('[aria-label],[title]'))
            .map((el) => el.getAttribute('aria-label') || el.getAttribute('title') || '')
            .filter((text) => text && text.includes('@') && text.length < 180)
            .slice(0, 12);
        return { url: location.href, title: document.title, hints };
    })()`, true);
    const png = (await win.webContents.capturePage()).toPNG();
    fs.writeFileSync(path.join(OUT, '01-gmail-title.png'), png);
    fs.writeFileSync(path.join(OUT, 'diagnostic.json'), JSON.stringify({ boot: { ok: boot.ok, email: target.email }, runtime }, null, 2));
    console.log('GMAIL_TITLE ' + JSON.stringify(runtime));
    if (!win.isDestroyed()) win.close();
    setTimeout(() => app.exit(0), 300);
}).catch((e) => { console.error('DIAGNOSTIC_ERROR ' + (e && e.stack || e)); setTimeout(() => app.exit(1), 300); });
