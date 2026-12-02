# ROUND 66 — builder-bridge private ledger

Owner: `builder-bridge`
Task: R66-5

## Edited files

### `main.js`
- Added `const getYoutubeClips = lazyRound9('./src/engine/youtubeClipEngine');`
  alongside the other Round 9 getters (line 89), after `getYoutubeChannels`.
- Added four `ipcMain.handle` channels immediately after `ytc-network-upload`
  (lines 1639–1642), all using the existing `r9Ok`/`r9Call` convention:
  - `ytc-clips-state` → `getYoutubeClips, 'state'`
  - `ytc-clips-source-save` → `getYoutubeClips, 'sourceSave', payload || {}`
  - `ytc-clips-pick` → `getYoutubeClips, 'pickClip'`
  - `ytc-clips-prefs-save` → `getYoutubeClips, 'savePrivacy', payload || {}`
- No storage-reveal handler added; UI reuses existing `open-folder`.

### `preload.js`
- Added four named `ipcRenderer.invoke` wrappers inside the existing
  YouTube block of `contextBridge.exposeInMainWorld('electronAPI', {...})`
  (lines 230–233), after `ytcNetworkUpload` and before `onYtcEvent`:
  `ytcClipsState`, `ytcClipsSourceSave`, `ytcClipsPick`, `ytcClipsPrefsSave`.
- No raw `ipcRenderer` exposure and no other methods added.

### `ROUND66_CHANGES_builder-bridge.md` (new)
This ledger.

No other files were edited. `PLAN.md` and `CONTRACT.md` were read only.

## Verification
- `node --check main.js` — pass.
- `node --check preload.js` — pass.

## Risk / integration note
- Spec maps `ytc-clips-prefs-save` to engine method `savePrivacy`, but the
  current `src/engine/youtubeClipEngine.js` (builder-engine) exports only
  `state`, `sourceSave`, `ensureClips`, `pickClip`, `metadataFor`,
  `authorizeUpload`, `commitUpload`, `releaseUpload`, `setTestHooks` — no
  `savePrivacy`. Per `r9Call`, `ytc-clips-prefs-save` will therefore return
  `{ ok:false, code:'engine-unavailable' }` until builder-engine adds a
  `savePrivacy(payload)` export (or team-lead remaps the channel to an
  existing method). Flagged for R66-8 integration / fix loop.
