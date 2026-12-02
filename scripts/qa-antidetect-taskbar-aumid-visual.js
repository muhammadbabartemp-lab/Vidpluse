'use strict';
/* Visual aid: open two real Chrome profile windows with distinct AppUserModelIDs
 * and hold them until screenshots/after/antidetect-taskbar-aumid.stop exists.
 * No assertions; the automated proof lives in qa-antidetect-chrome-profiles.js.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const launcher = require('../src/engine/chromeLauncher');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'screenshots', 'after');
const READY = path.join(OUT, 'antidetect-taskbar-aumid-ready.json');
const STOP = path.join(OUT, 'antidetect-taskbar-aumid.stop');
const BASE = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-aumid-visual-'));
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

(async () => {
    fs.mkdirSync(OUT, { recursive: true });
    fs.rmSync(READY, { force: true });
    fs.rmSync(STOP, { force: true });
    const records = [];
    try {
        for (const name of ['QA_A', 'QA_B']) {
            const record = await launcher.launchProfile({
                userDataDir: path.join(BASE, name),
                url: 'about:blank'
            });
            const appId = 'VidPulse.ChromeProfile.' + name;
            for (let i = 0; i < 12; i++) {
                if (await launcher.setWindowAppUserModelId(record, appId)) break;
                await sleep(250);
            }
            records.push({ record, appId });
        }
        fs.writeFileSync(READY, JSON.stringify(records.map(({ record, appId }) => ({
            pid: record.pid, appId, debugPort: record.debugPort
        })), null, 2));
        console.log('READY');
        const deadline = Date.now() + 120000;
        while (!fs.existsSync(STOP) && Date.now() < deadline) await sleep(300);
    } finally {
        for (const { record } of records) {
            try { await launcher.closeProfile(record); } catch (err) {}
        }
        console.log('DONE');
    }
})().catch((err) => { console.error(err); process.exit(1); });
