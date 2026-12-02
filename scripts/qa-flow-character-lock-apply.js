'use strict';
/** Prove Flow's own Character lock toggle and portrait upload are actually active. */
const { app } = require('electron');
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const USERDATA = process.env.APPDATA
    ? path.join(process.env.APPDATA, 'vidpulse-ai-studio')
    : path.join(require('os').homedir(), '.vidpulse-studio');
app.setPath('userData', USERDATA);
const OUTDIR = path.join(ROOT, 'screenshots', 'after', 'round28-flow-styles');
fs.mkdirSync(OUTDIR, { recursive: true });
const EVIDENCE = path.join(OUTDIR, 'character-lock-applied.json');
const PORTRAIT = 'C:/Users/shabb/Downloads/Gemini_Generated_Image_98pz0o98pz0o98pz.jpeg';

app.whenReady().then(async () => {
    const Engine = require(path.join(ROOT, 'src', 'engine', 'flowImageEngine.js'));
    let page;
    const evidence = { at: new Date().toISOString(), portrait: PORTRAIT, applied: false, state: null, error: null };
    try {
        page = await Engine.FlowPage.open();
        await page.ensureSignedIn();
        const ctx = await page.getCanvasContextId();
        evidence.applied = await page.attachCharacterImage(PORTRAIT, ctx);
        await new Promise((r) => setTimeout(r, 600));
        evidence.state = await page.ev(`(() => {
          const clean = (s) => String(s || '').replace(/\\s+/g, ' ').trim();
          const cc = document.getElementById('ccToggle');
          const sc = document.getElementById('scToggle');
          const charInput = [...document.querySelectorAll('input[type=file]')].find((i) => {
            let n = i, t = '';
            for (let k = 0; k < 6 && n; k++, n = n.parentElement) t += ' ' + clean(n.innerText || n.textContent || '');
            return /character|reference portrait/i.test(t) && !/art direction|style reference/i.test(t);
          });
          const around = charInput ? clean((charInput.parentElement && charInput.parentElement.parentElement && charInput.parentElement.parentElement.innerText) || '') : '';
          return {
            characterToggleOn: !!(cc && cc.checked),
            styleToggleOn: !!(sc && sc.checked),
            characterFileName: charInput && charInput.files && charInput.files[0] ? charInput.files[0].name : '',
            characterUploadText: around.slice(0, 220),
            styleUploadText: clean((document.getElementById('scImage') || {}).value || '')
          };
        })()`, ctx);
        try {
            const shot = await page.sendCommand('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
            if (shot && shot.data) fs.writeFileSync(path.join(OUTDIR, 'character-lock-applied.png'), Buffer.from(shot.data, 'base64'));
        } catch (e) { evidence.screenshotError = e.message; }
        const ok = evidence.applied && evidence.state.characterToggleOn &&
            /Gemini_Generated_Image/i.test(evidence.state.characterFileName) &&
            !evidence.state.styleToggleOn;
        console.log('CHARACTER_LOCK_STATE ' + JSON.stringify(evidence.state));
        console.log(ok ? 'CHARACTER_LOCK_APPLY_PASS' : 'CHARACTER_LOCK_APPLY_FAIL');
        if (!ok) process.exitCode = 1;
    } catch (err) {
        evidence.error = { code: err && err.code, message: err && err.message };
        console.error(err && err.stack ? err.stack : String(err));
        process.exitCode = 1;
    } finally {
        fs.writeFileSync(EVIDENCE, JSON.stringify(evidence, null, 2));
        if (page) await page.close(true).catch(() => {});
        app.exit(process.exitCode || 0);
    }
}).catch((err) => { console.error(err); app.exit(1); });
