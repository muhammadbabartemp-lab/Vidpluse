# ROUND 66 — builder-ui private ledger

Task: R66-6 (YouTube Channels view only)

## Edited files

### `src/app/assets/js/youtube-channels.js`
- Added state: `clipState`, `clipSourceDraft`, `clipMeta`, `clipPrivacy` ('public'), `clipBusy`, plus internal `clipGenerated`, `clipAutoDone`, `clipManualVideo`. `networkUploadPrivacy` now also starts/syncs to `public` so the remembered pref actually reaches the upload payload.
- Added `clipCounts()`, `loadClipState()` (awaits `ytcClipsState()`, restores privacy) and wired `loadClipState()` into `load()` via `Promise.all`.
- Added `clipsSourceCard()` rendered after `alertBox()` inside `#ytc-root`: editable `#ytc-clips-source-url` (placeholder as specified), `[data-ytc-action="clips-source-save"]`, `#ytc-clips-remaining` ("remaining / total clips left"), `[data-ytc-action="clips-storage-reveal"]` and the storage path. No clip list anywhere.
- Added `clipsAutoCard()` above the network upload form: remaining count, `[data-ytc-action="clips-pick-random"]` ("Pick random clip") and a single-line `Using clip: <duration>s · <sourceTitle>` when `clipMeta` exists. PC picker untouched.
- Added `fillClipSelection()` / `runClipPick()` / `maybeAutoPick()`. Auto-pick runs once per Upload-tab display for network accounts with a source, no clipMeta and not busy; it guards on `clipBusy` and preserves manual title/description/video edits (only empty or last-generated values are replaced). Explicit pick intentionally replaces all three. Pick errors show the returned `code`.
- `syncNetworkUploadDraft()` still captures title/description/privacy before re-render; input handler also tracks `clipSourceDraft`.
- Upload success clears `clipMeta`, reloads clip state and auto-picks the next clip when `remaining > 0`; failure keeps the selection for retry. Payload now includes `clipId: S.clipMeta && S.clipMeta.clipId || ''`.
- Privacy select change calls `ytcClipsPrefsSave({privacy})` and sets `S.clipPrivacy`; storage reveal calls `api().openFolder(S.clipState.storagePath)` with honest unavailable/path errors.

### `src/app/assets/css/youtube-channels.css`
- Added `#view-ytchannels`-scoped `.ytc-clips-source`, `.ytc-clips-source-row`, `.ytc-clips-path`, `.ytc-auto-clip`, `.ytc-clip-status`; extended existing 860px and 720px media queries. No global styles.

### `ROUND66_CHANGES_builder-ui.md` (new)
- This ledger. No state files (`PLAN.md`, `CONTRACT.md`, `CHANGES.md`, `BUGS.md`, etc.) were edited; no other product files touched.

## Verification
- `node --check src/app/assets/js/youtube-channels.js` — pass.
- Temporary node/vm smoke harness (outside repo, 19 checks) — 19 pass / 0 fail: source card, count, no clip list, single auto-pick, field fill, edit preservation across re-render, privacy prefs, storage reveal, `clipId` payload, next-clip auto-pick, error code display.

## Status / risks
- **Done**; no split needed.
- Auto-pick is skipped while a manually chosen PC video is selected, so a clipId is never paired with a different file; "Pick random clip" overrides it deliberately.
- One auto-pick attempt per tab display; after a failed pick, retry needs a tab revisit or new saved source.
- `ytcClipsPrefsSave` depends on the engine `savePrivacy` export flagged by builder-bridge; UI shows the returned error honestly if it is missing.
- Harness is stubbed; real Electron/engine paths were not exercised here.
