# ROUND 66 — builder-engine private ledger

Owner: `builder-engine`
Task: R66-3

## Edited files

### `src/engine/youtubeClipEngine.js` (new)
Created the engine-internal module (CommonJS, `'use strict'`) with exactly the
exports required by the frozen contract: `state`, `sourceSave`, `ensureClips`,
`pickClip`, `metadataFor`, `authorizeUpload`, `commitUpload`, `releaseUpload`,
`setTestHooks`.

- **State**: additive `schemaVersion: 1`; atomic write via temp file + rename to
  `<config.paths.userData>/youtube-channel-clips/state.json`. Persists
  `sourceUrl`, `storagePath`, `seenVideos[{id,url,title,createdAt}]`,
  `currentVideo`, `clips[{id,sourceVideoId,sourceTitle,path,duration,used,reserved,pending,metadata}]`,
  `uploadLog`, `prefs.privacy`. `state()` returns the contract IPC shape only
  (no clip array, IDs or paths).
- **sourceSave(url)**: accepts a string or `{url}`; https-only YouTube channel
  video-list URLs (`@handle/videos`, `/channel/UC…/videos`), canonicalized;
  otherwise `{ok:false, code:'invalid-source-url'}`. Changing the source
  discards old clip/source files and state but keeps the seen-ID ledger.
- **ensureClips()**: no-op when clips remain; yt-dlp flat-playlist enumeration
  (`--dump-json`, 30 entries), ID dedupe with URL/title fallback, per-candidate
  `--dump-single-json` inspection; skips Shorts, live/upcoming, private and
  non-16:9 (ratio 1.5–2.4) or <180s videos. Downloads one best <=720p merged
  MP4 with VideoDubber `ytDlp()` conventions (auto-install/update), then probes
  real duration, plans sequential non-overlapping `[180,240]s` segments and
  cuts each with ffmpeg to 1280x720 H.264/AAC MP4 (`scale`/`pad`,
  `-map 0:v:0 -map 0:a?`, `+faststart`). Typed errors: `no-source-url`,
  `no-candidate-video`, `download-failed`, `clip-failed`.
- **pickClip()**: calls `ensureClips()` first, picks a random unused/unreserved
  clip, reserves it, calls on-demand cached `metadataFor()` (one chat + one
  repair + deterministic conforming fallback), returns the contract shape.
  `AG_*` codes are passed through unchanged; reservation is released on
  metadata failure.
- **Metadata**: prompt receives `sourceTitle`, `sourceVideoId`, `sourceUrl`,
  `clipDuration`; English high-CTR 60–70 char title (topic-aware, not keyword
  copy), exactly two-line description with no links/credit. JSON parse, one
  repair, deterministic fallback; both fields cached per clip and editable.
- **Upload ledger**: `authorizeUpload()` SHA-256 hashes file bytes, blocks
  globally across all clips/Gmails/channels and rejects used clip IDs;
  `commitUpload()` is idempotent, marks used, appends an upload record, saves
  `prefs.privacy`, and on all-clips-used deletes every clip plus the source
  once, clears `currentVideo`/`clips` and keeps the seen video ID;
  `releaseUpload()` only clears the reservation.
- **setTestHooks()**: `runCommand`, `probe`, `antigravity`, `root`, `now`,
  `random` stub all external calls (no network/yt-dlp/ffmpeg/AI in tests).
  Hooks merge; `setTestHooks(null)` resets.

### `ROUND66_CHANGES_builder-engine.md` (new)
This ledger.

No other files were edited. `PLAN.md` and `CONTRACT.md` were read only.

## Verification
- `node --check src/engine/youtubeClipEngine.js` — pass.
- Hook-driven harnesses: source validation, enumeration/skip/dedupe, clip
  planning (all lengths in [180,240]), one-shot metadata with cached reuse,
  repair + deterministic 60–70 char fallback, `AG_BUSY` pass-through,
  duplicate block (same clip and global same file), idempotent commit,
  privacy persistence, release, and full cleanup with seen-ID retention — pass.
