# ROUND 66 — fixer-engine changes

## BUG-1600 (fixed)

`main.js:1642` routes `ytc-clips-prefs-save` to engine method `savePrivacy`, which did not exist.

### `src/engine/youtubeClipEngine.js`
- Added `savePrivacy(payload)` in a new Preferences section after `state()`.
- Accepts `{ privacy }` or a raw string; normalizes via `text()` + `toLowerCase()` (trimmed, control chars stripped, case-insensitive) and allows only `public|unlisted|private`.
- Persists using the existing atomic `loadState()` / `saveState()` pattern (`stored.prefs = { privacy }`), clears `lastError` on success, returns `{ ok: true, privacy }`.
- Invalid input returns `fail('invalid-privacy', 'Privacy must be public, unlisted or private.')`; unexpected exceptions use `setError(e, 'privacy-save-failed')`.
- Exported `savePrivacy` from `module.exports`.
- No changes to `main.js`, `preload.js`, UI, state files, or other harnesses.

### `scripts/test-youtube-clips.js`
- Added `privacyPrefsSave()` with an isolated `setTestHooks({ root })`, wired into the runner after `globalDuplicateAndPrivacy()`.
- Asserts mixed-case/padded input saves, persists to `prefs.privacy`, round-trips via `engine.state().privacy`, and that invalid input is rejected with `invalid-privacy` while the stored value is unchanged.

## Gate output (BUG-1600 round)
- `node scripts/test-youtube-clips.js`: **PASS 91 / FAIL 0** (5 new checks).
- `node --check src/engine/youtubeClipEngine.js`: clean.
- `node --check scripts/test-youtube-clips.js`: clean.

---

## Round 66 Phase 7 — BUG-1605 / 1606 / 1607 / 1612 / 1614 (fixed)

### `src/engine/youtubeClipEngine.js`
- **BUG-1605**: chose the sanctioned *scope-the-check* option rather than changing the clip-id format, because `clip-001..` is an external contract (`scripts/qa-youtube-clips.js:274` asserts it) and the seen-video dedupe must stay intact. `commitUpload()` now records `sourceVideoId` on each `uploadLog` entry; `authorizeUpload()` and `commitUpload()` only match `record.clipId === clipId` when `record.sourceVideoId === clip.sourceVideoId`, so a reused id from a previous video no longer blocks/fakes-idempotency for the new video.
- **BUG-1606**: `authorizeUpload()` now reserves `inflight` **synchronously** before `await hashFile()` (clip id as key, or a monotonic `__pending__N` key for manual uploads), then promotes the reservation to its final key. Every duplicate/error path deletes the reservation; `catch` cleans up too.
- **BUG-1607**: added `hashFileSync()` mirroring `hashFile()` fallback rules; `releaseUpload()` now deletes the hash key when `clipId` is empty and `videoPath` is given, while remaining synchronous for existing callers.

### `src/engine/youtubeChannelManager.js`
- `networkUploadVideo()`'s `releaseClip()` now calls `clip.releaseUpload({ clipId, videoPath })`, so all three upload-failure paths clear hash-keyed manual-upload reservations.

### `scripts/test-youtube-clips.js`
- BUG-1605: `clipIdsAcrossVideos()` exhausts video A (2 uploads), downloads B, verifies seen-video dedupe and id reuse, then authorizes+commits B's first clip and checks the log grows with `sourceVideoId === 'vid-b-cross'`.
- BUG-1606: `concurrentAuthorize()` fires two `Promise.all` authorizations for one clip; exactly one succeeds, the other is `duplicate-upload`, and release permits a retry.
- BUG-1607: `manualUploadRetry()` authorizes a clip-less file, is blocked while inflight, calls `releaseUpload({ videoPath })`, then retries successfully; repeated release/retry also works.
- BUG-1612: `pickClipRandomness()` builds 4 clips, uses `random: () => 0.9` to assert a non-first clip, then `random: () => 0.1` to assert a different clip.
- BUG-1614: `upload-release-on-failure` now requires `releaseClip()` inside `pureHttpUpload()`..`commitUpload()` (the real failure window), not anywhere before commit; added `upload-release-passes-video-path`.
- No existing assertion was removed or weakened.

## Gate output (Phase 7)
- `node scripts/test-youtube-clips.js`: **PASS 120 / FAIL 0** (was PASS 91; +29 checks).
- `node scripts/test-youtube-network-actions.js`: **PASS 19 / FAIL 0** (unchanged).
- `node --check src/engine/youtubeClipEngine.js`: clean.
- `node --check src/engine/youtubeChannelManager.js`: clean.
- `node --check scripts/test-youtube-clips.js`: clean.
