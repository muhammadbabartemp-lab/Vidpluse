'use strict';
/* Read-only REA-style inspection: passive Studio runtime state.
 * No clicks, no debugger mutations, no file input, no upload. Logs shapes only.
 */
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const USER_DATA = path.join(process.env.APPDATA || '', 'vidpulse-ai-studio');
const OUT = process.env.REA_OUT
    ? path.resolve(ROOT, process.env.REA_OUT)
    : path.join(ROOT, 'screenshots', 'after', 'rea-passive-context');
const EXPECT_VIDEO_ID = process.env.REA_EXPECT_VIDEO_ID || '';
const CHANNEL_ID = process.env.REA_CHANNEL_ID || 'UCbtBmFxtcWGXM5zYM1EecKQ';
const AUTHUSER = process.env.REA_AUTHUSER === undefined ? '0' : process.env.REA_AUTHUSER;
const STUDIO_URL = AUTHUSER && AUTHUSER !== 'none'
    ? `https://studio.youtube.com/channel/${encodeURIComponent(CHANNEL_ID)}/videos?authuser=${encodeURIComponent(AUTHUSER)}`
    : `https://studio.youtube.com/channel/${encodeURIComponent(CHANNEL_ID)}/videos`;
fs.mkdirSync(OUT, { recursive: true });
app.setPath('userData', USER_DATA);

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

app.whenReady().then(async () => {
    const keepAlive = new BrowserWindow({ width: 1, height: 1, show: false, webPreferences: { sandbox: true } });
    const win = new BrowserWindow({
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
    console.log('STEP open');
    await win.webContents.loadURL(STUDIO_URL);
    console.log('STEP loaded');
    await sleep(8000);
    if (process.env.REA_WAIT_FINAL === '1') {
        for (let i = 0; i < 30; i += 1) {
            const state = await win.webContents.executeJavaScript(`(() => {
                try {
                    const text = document.body.innerText || '';
                    return {
                        pending: /\\bPending\\b|Uploading|Processing up to|Checks start/i.test(text),
                        interrupted: /Upload interrupted|Resume upload/i.test(text)
                    };
                } catch (e) { return { pending: false, interrupted: true }; }
            })()`, true);
            console.log('FINAL_WAIT ' + i + ' ' + JSON.stringify(state));
            if (!state.pending || state.interrupted) break;
            await sleep(10000);
        }
    }
    const runtime = await win.webContents.executeJavaScript(`(() => {
        try {
            const cfg = (window.ytcfg && ytcfg.data_) ? ytcfg.data_ : null;
            const ctx = (window.ytcfg && typeof ytcfg.get === 'function') ? ytcfg.get('INNERTUBE_CONTEXT') : null;
            const req = ctx && ctx.request ? ctx.request : {};
            return {
                final: location.href,
                title: document.title,
                loggedIn: cfg ? cfg.LOGGED_IN : null,
                hasCtx: !!ctx,
                ctxKeys: ctx ? Object.keys(ctx) : [],
                requestKeys: Object.keys(req),
                hasEats: !!req.eats,
                hasSessionToken: !!(req.sessionInfo && req.sessionInfo.token),
                delegation: ctx && ctx.user && ctx.user.delegationContext ? ctx.user.delegationContext.externalChannelId : '',
                cfgKeys: cfg ? Object.keys(cfg).filter((k) => /USER|DELEG|SESSION|CHANNEL/i.test(k)).slice(0, 40) : [],
                cfgIdentity: cfg ? Object.fromEntries(Object.keys(cfg)
                    .filter((k) => /USER|DELEG|SESSION|CHANNEL/i.test(k))
                    .slice(0, 40).map((k) => [k, String(cfg[k]).slice(0, 120)])) : {},
                ctxUser: ctx && ctx.user ? Object.fromEntries(Object.keys(ctx.user)
                    .map((k) => [k, JSON.stringify(ctx.user[k]).slice(0, 160)])) : {},
                expectVideoId: ${JSON.stringify(EXPECT_VIDEO_ID)},
                videoLinks: Array.from(document.querySelectorAll('a[href*="watch?v="]'))
                    .map((a) => ({ href: a.href, text: (a.innerText || '').trim().slice(0, 120) }))
                    .slice(0, 10),
                videoRows: Array.from(document.querySelectorAll('ytcp-video-row'))
                    .map((row) => ({
                        text: (row.innerText || '').replace(/\\s+/g, ' ').trim().slice(0, 360),
                        hrefs: Array.from(row.querySelectorAll('a[href*="watch?v="]')).map((a) => a.href).slice(0, 5),
                        attrs: Array.from(row.attributes).map((a) => [a.name, a.value]).slice(0, 20)
                    }))
                    .slice(0, 10),
                hasDraft: /\\bDraft\\b/i.test(document.body.innerText || ''),
                hasPending: /\\bPending\\b|Uploading|Processing up to|Checks start/i.test(document.body.innerText || ''),
                hasInterrupted: /Upload interrupted|Resume upload/i.test(document.body.innerText || '')
            };
        } catch (e) { return { error: String(e) }; }
    })()`, true);
    const png = (await win.webContents.capturePage()).toPNG();
    fs.writeFileSync(path.join(OUT, '01-after.png'), png);
    fs.writeFileSync(path.join(OUT, 'evidence.json'), JSON.stringify({
        checkedAt: new Date().toISOString(),
        channelId: CHANNEL_ID,
        studioUrl: STUDIO_URL,
        expectVideoId: EXPECT_VIDEO_ID,
        screenshot: '01-after.png',
        screenshotBytes: png.length,
        runtime
    }, null, 2));
    console.log('STUDIO_URL ' + STUDIO_URL);
    console.log('RUNTIME ' + JSON.stringify(runtime));
    console.log('SCREENSHOT_BYTES ' + png.length);
    if (!win.isDestroyed()) win.destroy();
    if (!keepAlive.isDestroyed()) keepAlive.destroy();
    setTimeout(() => app.exit(0), 300);
}).catch((e) => {
    console.error('SCRIPT_ERROR ' + (e && e.stack || e));
    setTimeout(() => app.exit(1), 300);
});
