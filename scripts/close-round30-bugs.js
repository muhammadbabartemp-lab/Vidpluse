'use strict';
/** One-off: close ROUND 30 audit findings with exact [x] found → fixed → verified form. */
const fs = require('fs');
const path = require('path');
const file = path.join(__dirname, '..', 'BUGS.md');
let text = fs.readFileSync(file, 'utf8');
const evidence = {
    590: 'fixed: `shouldAbort` is threaded from jobQueue through LocalPipelineWorker into `groqWords()` and the Groq engine → verified `test-round29-groq-captions.js` 35/0 including the no-request-when-stopped check.',
    591: 'fixed: `alignScenes()` now fails when any todo scene still lacks word timestamps and whisper.cpp is absent → verified `test-round29-groq-captions.js` 35/0 with the guard assertion.',
    592: 'fixed: `renderSceneSafe()` restores the full CPU thread budget for a libx264 fallback after a GPU encoder breaks → verified `test-round29-gpu-policy.js` 18/0.',
    593: 'fixed: removed inline pill appearance so `#gpu-status-pill[data-gpu=…]` owns colour and dashed unavailable border → verified `qa-round29-gpu-toggle.js` 11/0.',
    594: 'fixed: scoped 44px visible switch and inset slider for phone and tablet widths → verified `qa-round29-gpu-toggle.js` 11/0 and `qa-round23-ui-polish-visual.js` 120/0.',
    595: 'fixed: Enter-key save calls the public `window.VideoSettingsUI.save()` wrapper → verified `qa-round29-gpu-toggle.js` 11/0.',
    596: 'fixed: `get-system-info` awaits `ensureEncoders()` before replying so the renderer cannot cache libx264-only → verified `qa-round29-gpu-toggle.js` 11/0.',
    597: 'fixed: removed the dead `VisualSourcesUI` module, its call and orphaned `.sa-key-state` CSS → verified `test-settings-accounts-ui.js` 41/0.',
    598: 'fixed: the 44px target now belongs to the visible `.sa-switch` label, not the hidden absolute input → verified `qa-round23-ui-polish-visual.js` 120/0.',
    599: 'fixed: Groq card copy now says the key is sent only to Groq when captions run → verified `test-round29-ui-contract.js` 28/0.',
    600: 'fixed: the harness already writes failed runs to `evidence-partial-*.json`; canonical evidence was re-run to allOk:true 8/8 jobs and 26/26 files → verified `screenshots/after/round29-live-downloads/evidence.json`.',
    601: 'fixed: added a `VP_BASELINE_VISUALS_MOTION_BROKEN=1` opt-in guard before any before-phase capture → verified by direct harness invocation (exit 2 without opt-in).',
    602: 'fixed: all Groq-caption count references reconciled to the real 35/0 result → verified by ledger search.',
    603: 'fixed: status-UI verification count reconciled to the recorded 18/0 → verified by ledger search.',
    604: 'fixed: syntax file count reconciled to 173 → verified by `final-gate-syntax.js` 173/0.',
    605: 'fixed: UI-card, GPU-toggle, settings and queue checks now assert DOM/module contracts instead of loose string co-occurrence → verified by the four harnesses (28/0, 18/0, 41/0, 27/0).',
    606: 'fixed: stale `three-account-cards` check renamed to four and set to `===4` → verified `test-round23-ui-polish-ui.js` 52/0.',
    607: 'fixed: vacuous tracked-diff check replaced with a real product-tree write scan → verified `test-round23-ui-polish-ui.js` 52/0.',
    608: 'fixed: appended ROUND 29/30 UI findings to `UI_ISSUES.md` and `UI_CHANGES.md` → verified by ledger read.',
    609: 'fixed: added `groq-key-test` IPC, `groqKeyProbe.js`, a Test key button and renderer-safe status → verified by LIVE_KEY_TEST ok against the user\'s saved key.',
    610: 'fixed: `requestWords()` now reports progress on the normal (<1h) path → verified `test-round29-groq-captions.js` 35/0.',
    611: 'fixed: clear-key now errors when `res.configured === true` and `groqKeyStore.saveKey()` throws if the key file survives removal → verified by code review and UI harnesses.'
};
for (const [id, closure] of Object.entries(evidence)) {
    const open = new RegExp(`^- \\[ \\] BUG-${id} — (.*)$`, 'm');
    const m = open.exec(text);
    if (!m) { console.log('MISSING BUG-' + id); continue; }
    const issue = m[1].replace(/ — /g, ' → ');
    text = text.replace(open, `- [x] BUG-${id} found → ${issue} → ${closure}`);
}
text += '- [x] BUG-612 found → the live Groq key harness first reported `configured:false` although `groq-key.enc` existed → issue explained: the harness ran as app name "Electron", so safeStorage used different app-scoped entropy and could not decrypt the app\'s key → fixed: `app.setName(\'vidpulse-ai-studio\')` before `whenReady()` in `scripts/test-groq-key-live.js` → verified: LIVE_KEY_STATUS configured:true, masked preview only, LIVE_KEY_TEST ok, no raw key printed.\n';
fs.writeFileSync(file, text);
console.log('Closed ROUND 30 bugs 590..612');
