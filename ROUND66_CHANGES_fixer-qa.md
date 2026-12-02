# ROUND 66 — fixer-qa changes

## BUG-1601 (harness root cause)

`scripts/test-youtube-network-actions.js`

Two harness defects prevented the auth-challenge test from reaching its branch:

1. **Same-path re-use.** The auth-challenge upload reused `VIDEO` (`sample video.mp4`), whose bytes were already committed to the global SHA-256 ledger by the preceding `network-upload-result` upload. `authorizeUpload` therefore returned `duplicate-upload` before any network request, so `createChallenge` was never consulted.
   - Added a distinct fixture `VIDEO_CHALLENGE` (`challenge sample video.mp4`) with different bytes, created alongside `VIDEO`, and used it only for the challenged upload.

2. **Un-isolated ledger state.** `youtubeClipEngine` persists its ledger to `config.paths.userData` (`~/.vidpulse-studio/youtube-channel-clips/state.json`), not to the harness's fresh `TMP`. The harness stubbed Electron's `app.getPath('userData')` but never set the clip engine's `root` hook, so upload hashes leaked across runs and contaminated re-checks (the first upload began failing as `duplicate-upload` on the second run).
   - Required `youtubeClipEngine` directly and called `setTestHooks({ root: TMP })` so the ledger lives in the fresh temp dir per run.

No product code changed. No assertion weakened or removed. All other tests intact.

## Verification

`node scripts/test-youtube-network-actions.js` — run twice, identical results:

- PASS 19
- FAIL 0

(Before fix: PASS 12 / FAIL 7 on a contaminated ledger; original reported state: PASS 18 / FAIL 1.)
