# ROUND 66 — builder-upload private ledger

Task: R66-4 — hook `youtubeClipEngine` into `networkUploadVideo` without a require cycle.

## Files changed

### `src/engine/youtubeChannelManager.js` (only product file touched)
- In `networkUploadVideo(payload)` (around line 3148), after the existing
  account/video/channel/title/description/privacy validation and before any
  `pureHttpUpload` call:
  - Added lazy `require('./youtubeClipEngine')` in a try/catch so the engine is
    loaded on demand only (no module-scope cycle). If unavailable, the legacy
    network-only path still works.
  - Added `clipId = text(input.clipId, 120) || ''`.
  - `await clip.authorizeUpload({ clipId, videoPath })` now runs before any
    network request. `ok:false` is returned verbatim to the renderer, so
    `{ ok:false, code:'duplicate-upload', error }` wins over any upload traffic.
    Manual PC-file uploads (no clipId) are still checked by the engine's global
    file-hash ledger.
  - Added a best-effort `releaseClip()` helper (`await clip.releaseUpload({clipId})`
    inside its own try/catch with a bounded console warning). It is called on
    thrown authorize failure, thrown `pureHttpUpload` failure, and any returned
    `upload.ok === false`, then the original failure shape is kept/rethrown.
  - `pureHttpUpload` call itself is unchanged: authMode network, session keys,
    identity consistency, draft finalization, minimal headers, allowlist and
    secret handling are untouched.
  - On success, `await clip.commitUpload({ clipId, videoPath, videoId,
    url:`https://www.youtube.com/watch?v=${videoId}`, title, description,
    channelId, destinationId, privacy })`. Commit is called for manual uploads
    too so their file hash enters the global duplicate ledger. A returned or
    thrown commit failure logs a bounded warning and adds a `warning` to the
    returned `{ok:true}` result; the local registry upload row is still written.
  - Legacy privacy normalization is unchanged (invalid input still defaults to
    `PRIVATE`). The UI `public` default remains a separate engine pref; this
    function does not force it.
  - Combined warnings are bounded with `text(..., 400)`. No new IPC, no new
    exports, no secrets added to renderer responses.

## Notes / risks
- `node --check src/engine/youtubeChannelManager.js` passes.
- The engine's own failure shape is `{ok:false,code,error}`, so direct return
  preserves the frozen IPC contract.
- Integration with builder-engine's final engine API was verified against the
  currently present `youtubeClipEngine.js` exports; no engine file was edited.
- No state files (`PLAN.md`, `CONTRACT.md`, `CHANGES.md`, `BUGS.md`, etc.) were edited.
