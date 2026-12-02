# ROUND 66 — builder-qa ledger

Files created
- `scripts/test-youtube-clips.js` — static Node harness. Uses `youtubeClipEngine.setTestHooks({runCommand, probe, antigravity, root, now, random})` for every external call; no network, yt-dlp, ffmpeg, ffprobe or Antigravity. Covers: source URL accept/reject (`invalid-source-url`); newest unseen selection with Shorts/live/private/vertical/short/dedupe skips; 180–240s sequential non-overlapping clip plans and 720p/original-audio ffmpeg args; on-demand metadata with one repair, deterministic fallback, cache per clip and `AG_BUSY` passthrough; global duplicate block across two Gmail/channel commits, used-clip/inflight rejection and idempotent commit; exhaustion cleanup (clips + source deleted once, seen ID kept, next video downloaded); privacy default/persistence; IPC/bridge/UI selectors and no clip-list container; upload authorize→network→commit ordering.
- `scripts/qa-youtube-clips.js` — real Electron harness. Generates an isolated preload in OS temp that stubs all 190 `window.electronAPI` methods (new clip methods, YTC, `listJobs`, `openFolder`, license/bootstrap), isolates userData/settings in OS temp, drives `showView('ytchannels')`, asserts count-only UI, source save, storage reveal, auto-pick into the Upload network form, editable title retained across re-render, privacy default public, duplicate error, `clipId` in upload payload, and per-width overflow. Screenshots: `screenshots/after/youtube-clips/youtube-clips-{1440,768,375}.png`. Window is destroyed before `app.exit()`.

Files edited
- `scripts/test-youtube-channels.js` — fixed stale `accounts-ui-card` assertion: the card title is now rendered as `Gmail / YouTube` plus its own badge, so the old `Gmail / YouTube accounts` literal no longer exists in `antigravity.js`.

Verification (actual runs)
- `node scripts/test-youtube-clips.js` → PASS 86 / FAIL 0.
- `env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron scripts/qa-youtube-clips.js` → PASS 29 / FAIL 0.
- `node scripts/test-youtube-channels.js` → PASS 57 / FAIL 0 (was 56/1 before the stale-assertion fix).

Risks / out-of-scope findings
- `main.js:1642` routes `ytc-clips-prefs-save` through `savePrivacy`, but `src/engine/youtubeClipEngine.js` exports no `savePrivacy`; that IPC call will fail. Product files were not edited; engine/bridge owners should reconcile.
- At 375px the app shell's top-bar license CTA overflows the document by 23px; the harness scopes overflow assertions to `#view-ytchannels` (the R66 view), which has zero overflow at 1440/768/375.
- Two unrelated bootstrap console errors (`Cannot read properties of undefined (reading 'map')`) remain from non-clip views under generic stubs; they do not affect R66 assertions.
