# ROUND 66 — fixer-qa-electron changes

Harness-only fixes for BUG-1602 and BUG-1603. No product code was changed; no
assertion was removed or weakened to a trivial check.

## BUG-1602 — `scripts/qa-youtube-channels.js`

Root causes: the harness predates the ROUND 66 clip IPC and the current
Connect Accounts heading; it also had several stub shapes that did not match
what the product callers read.

1. Added all missing `ipcMain.handle` stubs using the frozen CONTRACT.md shapes:
   - `ytc-clips-state` → `{ ok:true, sourceUrl:'', storagePath:<TMP>/clip-store,
     remaining:0, total:0, currentVideo:null, privacy:'public', lastError:null }`
     (`storagePath` lives inside the harness's isolated temp dir).
   - `ytc-clips-source-save` → `{ ok:true, sourceUrl, storagePath }`.
   - `ytc-clips-pick` → full success shape (`clipId`, `videoPath`, `duration`,
     `sourceVideoId`, `sourceTitle`, `title`, `description`, `remaining`).
   - `ytc-clips-prefs-save` → `{ ok:true, privacy }`.
   - `yt-data-key-status` → `{ ok:true, configured:false, masked:'' }`, matching
     `AntigravityUI.loadYouTubeDataKeyStatus()` and the ROUND 40 contract.
   This removes both "No handler registered" errors on startup and after the
   mobile view switch.

2. Corrected generic stub shapes to match product callers: `avatars-list` →
   `{ ok:true, avatars:[] }` (`avatars.js`/`editor-desktop.js`), `edge-voices` →
   array (`dashboard.js`), `tiktok-voices`/`gvids-voices` → `{ ok:true, voices:[] }`,
   `flow-accounts-list` → `{ ok:true, accounts:[] }`.

3. Replaced the stale `/Gmail \/ YouTube accounts/i` body-text assertion. The
   card now renders `<h4 class="sa-card-title">Gmail / YouTube <span
   class="sa-badge">n</span></h4>`, so the check now asserts a **visible**
   `.sa-card-title` heading whose text matches `Gmail / YouTube` and that
   contains its `.sa-badge`. The separate email assertion remains unchanged.

## BUG-1603 — `scripts/qa-youtube-clips.js`

Root cause found by inspecting the console-error source location: both
`Cannot read properties of undefined (reading 'map')` errors came from
`src/app/assets/js/avatars.js:223` (`this.presets.map(...)`). The generated
generic preload stub `api[name] = async () => ok({})` returned `{ ok:true }`
for `avatarsList`; `avatars.js:171` then assigned `res.avatars` (`undefined`)
to `this.presets`. One error was a promise rejection, one an uncaught error.

Added explicit, contract-shaped stubs for the non-clip startup reads:
`avatarsList` → `{ ok:true, avatars:[] }` (exact fix), plus `listEdgeVoices` →
`[]`, `tiktokVoices`/`gvidsVoices` → `{ ok:true, voices:[] }`, and
`imagePresetsList` → `{ ok:true, presets:[] }` so the generic stub can no
longer feed missing arrays to callers that spread/map them. No console errors
were filtered or masked; the `console-message` listener is unchanged.

## Verification

Both commands run as:
`env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron scripts/<harness>.js`

- `qa-youtube-channels.js`: **PASS 25 / FAIL 0**, `CONSOLE_ERROR` lines: **0**
  (was PASS 24 / FAIL 1 with two unhandled IPC handler errors).
- `qa-youtube-clips.js`: **PASS 29 / FAIL 0**, `CONSOLE_ERROR` lines: **0**
  (was PASS 29 / FAIL 0 with two `.map` console errors).

Both exited 0. `BUGS.md` was not touched.

## BUG-1604 — `scripts/qa-youtube-network-actions.js`

Root cause: the harness lacked the ROUND 66 clip IPC handlers that the channels
view calls on load, producing repeated `No handler registered for
'ytc-clips-state'` and one `No handler registered for
'ytc-clips-prefs-save'` error.

Added `CLIP_STORE = path.join(TMP, 'clip-store')` (created under the harness's
existing isolated temp dir) and registered all four handlers with the frozen
CONTRACT.md shapes, matching `scripts/qa-youtube-channels.js`:
- `ytc-clips-state` → `{ ok:true, sourceUrl:'', storagePath:CLIP_STORE,
  remaining:0, total:0, currentVideo:null, privacy:'public', lastError:null }`.
- `ytc-clips-source-save` → `{ ok:true, sourceUrl, storagePath:CLIP_STORE }`.
- `ytc-clips-pick` → full success shape (`clipId`, `videoPath`, `duration`,
  `sourceVideoId`, `sourceTitle`, `title`, `description`, `remaining`).
- `ytc-clips-prefs-save` → `{ ok:true, privacy }`.

No errors were filtered or masked; the `console-message` listener is unchanged.

Verification: `env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron
scripts/qa-youtube-network-actions.js` → **PASS 29 / FAIL 0**, exit 0, stderr
empty. Both "No handler registered" errors are gone.
