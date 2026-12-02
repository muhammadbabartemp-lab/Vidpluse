# CHANGES.md — Change Ledger

Format: `file — what changed — who`

- src/engine/antigravityManager.js — ROUND 5 BUG-037: 503 `MODEL_CAPACITY_EXHAUSTED` classified as new `AG_CAPACITY` before the `no auth` rule; cascade stops after one model; short log lines; new safe `restartProxy()` reloads auth after sign-in — Builder E1
- src/engine/localPipelineWorker.js — ROUND 5 reviewer follow-ups: `AG_CAPACITY` treated as an account-facing error with ONE status line (no per-chunk warnings); expired auth files given as ISO strings are correctly treated as unusable — Builder E2
- src/engine/localPipelineWorker.js — ROUND 5 BUG-038/040/041: `hasConnectedAntigravityAccount()` gates all three cloud fallbacks, no scene holes, connected account uses local split/prompts with one status line; token rejection stops remaining cloud calls once — Builder E2
- main.js + preload.js + src/app/assets/js/antigravity.js — ROUND 5 BUG-039: new `antigravity-proxy-restart` IPC + one restart call after a new account file is detected during sign-in — Builder E4
- NEW scripts/test-antigravity-fallback.js — ROUND 5 harness: capacity classification/cascade, zero cloud calls with connected account + all sentences kept, token-error one-call gate; 3/3 PASS — Builder E3
- package.json + package-lock.json — Windows release build bumped to 1.1.52 so the fresh installer cannot reuse the old cached 1.1.51 OTA code — lead
- dist/VidPulse-AI-Setup-1.1.52.exe + dist/VidPulse-AI-Portable-1.1.52.exe — built with electron-builder 25.1.8 / Electron 33.4.11; both report FileVersion/ProductVersion 1.1.52; app.asar verified to contain all ROUND 4/5 fix markers — lead
- ROUND 6 / local-only: config.js + ota/updater.js + ota/master-keys.js + main.js + preload.js + src/engine/{apiClient,localOnly,presetRedirect,assetManager}.js — disabled all first-party backend traffic, OTA checks, stats pings, remote license forwarding; added legacy-host blocklists and local-only IPC (localLicenseActivate/localLicenseCheck/localOfflineSession) — fix-main
- ROUND 6 / local-only: src/app/assets/js/{api,auth,update-check,analytics,account-summary,dashboard,desktop-adapter,help-center,ai-images}.js — renderer fetch shim, local resolveUrl, zero update/stats network, local data responses, local trial consume, local-only wording — fix-renderer
- ROUND 6 / local-only: src/app/index.html + src/app/js/desktop-adapter.js + src/engine/{captionPresets,imagePresets}.js — startup opens directly into Studio with local offline session; license activation/check are local; presets use cache/built-ins only; all pricing/trial/server text changed to local wording — fix-local
- NEW scripts/test-local-only.js — proves apiClient/updater/master-keys make zero network calls, offline session works, no legacy links remain outside intentional blocklists; PASS all — lead
- ROUND 6 review hardening: main.js load-fail page is local-only wording; api.js/auth.js legacy detection is hostname-based (subdomains/userinfo covered); avatarStore.js no longer imports axios and lists cached local avatars only; stale server comments removed — lead
- package.json + package-lock.json — Windows local-only release bumped to 1.1.53 — lead
- dist/VidPulse-AI-Setup-1.1.53.exe + dist/VidPulse-AI-Portable-1.1.53.exe — electron-builder 25.1.8 / Electron 33.4.11; both report 1.1.53; app.asar marker check PASS for apiClient/updater/master-keys/api/auth/update-check — lead
- scripts/test-offline-network.js — real Electron harness fixed to wait for app-ready before wrapping the session protocol; proves zero legacy-host traffic, zero update/stats endpoints, local fetch shim/subdomain/userinfo blocking, third-party passthrough, and direct Studio boot; ALL OFFLINE-NETWORK CHECKS PASSED — lead

- src/engine/gvidsTtsEngine.js + src/engine/tiktokTtsEngine.js — BUG-027 fix: `beginSession()/endSession()` job hold, idle grace timer (20s, env `VIDPULSE_RUNNER_IDLE_MS`), `withRunner` no longer closes between consecutive calls; runner closes when last job hold AND last lease drain — Builder A
- src/engine/gvidsTtsEngine.js + src/engine/tiktokTtsEngine.js — BUG-030 fix: `terminalClose` flag closes immediately when the last lease ends after `endSession()`, instead of waiting out the 20s idle grace — Fixer G1
- src/engine/gvidsTtsEngine.js + src/engine/tiktokTtsEngine.js — BUG-036 fix: cancel the idle-close timer before awaiting `ensureSession()` and re-arm afterwards, so a slow refresh cannot have its runner killed at 20s — Fixer A2
- scripts/test-runner-lifecycle.js — BUG-036 regression check (e) for both engines; 10/10 PASS — Fixer A2
- src/engine/voiceEngine.js — BUG-032/035 fix: cancellable 100ms-sliced backoff with `abortIfRequested()` on every slice; capped exponential formula per CONTRACT.md — Fixer B2
- scripts/test-voice-batch-parallel.js — BUG-033/034 fix: assert no close while a synth call is in flight, retry-limit check (exactly 3 with env override), no-account fail-fast check; 7/7 PASS — Fixer C2
- src/engine/voiceEngine.js — BUG-029 fix: `tiktok-*`/`gvids-*` default to 50 parallel workers (`VIDPULSE_VOICE_CONCURRENCY` override); session voices retry the same provider up to 20 attempts (`VIDPULSE_VOICE_RETRIES`) with capped backoff; Edge/Speechma/HeyGen unchanged — Builder C
- src/engine/voiceEngine.js — BUG-028 fix: cooperative `aborted` flag + `Promise.allSettled` so the runner hold is released only after every worker exits on STOPPED/cancel — Builder C
- src/engine/voiceEngine.js — BUG-031 fix: `shouldAbort` callback reaches all three `synthesizeScene` call sites; retry backoff throws STOPPED immediately on cancel — Fixer G2
- NEW scripts/test-voice-batch-parallel.js — 50-way concurrency, injected retry, single-browser-across-batch and cancel checks; `node scripts/test-voice-batch-parallel.js` passes 5/5 — Builder D
- src/engine/voiceEngine.js — BUG-027 fix: `synthesizeAll()` holds one session for the whole voice batch and releases in finally on success/error/STOPPED — Builder B
- NEW scripts/test-runner-lifecycle.js — 8 assertions for both engines (session hold, end-session close, idle grace, live-lease wait); `node scripts/test-runner-lifecycle.js` passes 8/8 — Builder A
- CONTRACT.md — documented session-runner lifecycle + 50-parallel/retry contract — lead
- PLAN.md / BUGS.md / LOOP_LOG.md / BACKLOG.md — round-4 task graph, bug ledger, cycle log, out-of-scope notes — lead
- .gitignore — exclude node_modules/dist/bin/.workbuddy-ai so the new git repo stays small — lead

- src/engine/tiktokTtsEngine.js + src/engine/gvidsTtsEngine.js — BUG-026 fix: withAutoRefresh(fn, mayRefresh) skips destructive ensureSession while other runner leases are active; all 3 call sites pass () => activeRunnerUses === 0 — lead
- NEW src/engine/profileCleanup.js + main.js — BUG-023 fix: killStaleProfileBrowsers() enumerates chrome.exe/msedge.exe via PowerShell and kills only processes whose --user-data-dir equals/starts with our tiktok/gvids/google profile roots (env-var roots, 5s timeout, never throws); awaited in async whenReady before createWindow() with [ProfileCleanup] logging — Fixer F
- src/engine/tiktokTtsEngine.js + src/engine/gvidsTtsEngine.js — BUG-025 fix: withRunner(task) ref-count helper; listVoices live path and synthesize wrapped as withAutoRefresh(() => withRunner(...)); closeRunner() on last lease exit (success/failure/retry); visible Open Studio windows untouched — Fixer E2
- src/app/assets/js/antigravity.js — TikTok + Google Vids account cards inserted below Model Assignment card (render() lines 415-419, same two-column grid); providerAccountCard/accountRowsHtml parameterized generators reusing existing card/button classes; renderTiktokAccounts/renderGvidsAccounts partial re-renders with bridge guards; addProviderAccount with "Waiting for login…" button state + Toast feedback; open/set-active/remove handlers mirroring flow-account patterns; onTiktokAccountUpdated/onGvidsAccountUpdated subscribed in init() mirroring onFlowAccountUpdated (no unsubscribe, consistent with existing code) — Builder C
- src/app/assets/js/dashboard.js — PROVIDER_LABELS + tiktok/gvids; fetchVoices desktop-only provider gating + fetch branches (voices normalized, sample_url forced to 'tiktok:'/'gvids:' schemes); providerHints (no-account hint) returned and shown as .vs-empty text when a provider has 0 voices; buildCustomVoiceSelector accepts initialHints; playPreview routes tiktok:/gvids: through tiktokPreview/gvidsPreview IPCs, plays returned local path via DesktopAdapter.fileUrl — Builder D
- src/app/assets/js/tools.js — ToolsHub.preview + NicheTool.preview route tiktok:/gvids: schemes via the same preview IPCs; loadVoices/drawVoices inherit providers automatically from Dashboard.fetchVoices — Builder D
- src/engine/tiktokAccountManager.js + src/engine/gvidsAccountManager.js — BUG-022/BUG-024 fix: hidden runner geometry --window-position=80,80 (kept --minimized) so taskbar click restores on-screen; addAccount registers login browser in _visible immediately after spawn before waitForSession — Fixer E1
- src/engine/tiktokAccountManager.js + src/engine/gvidsAccountManager.js — BUG-021 polish: _visible entries store studioTab; openStudio reuses the existing studio tab on repeated clicks (about:blank → skin inject → STUDIO_URL), fresh-tab fallback on dead WS — lead
- src/app/assets/js/antigravity.js — BUG-020 polish: _addPending cleared immediately after login IPC resolves (finally retained as safety net) — lead
- src/engine/tiktokAccountManager.js + src/engine/gvidsAccountManager.js — BUG-017/BUG-018 fix: static _visible registry keyed by account id ({proc,port}), _registerVisible/_liveVisible helpers with CDP liveness poll; addAccount registers login browser; openStudio and ensureSession reuse live window instead of spawning a second Chrome on the same profile; ensureSession wrapped in _sessionPromise mutex with _ensureSessionImpl re-check; remove() kills tracked window before rmSync retries; static init _visible Map/_sessionPromise — Fixer C
- src/app/assets/js/antigravity.js — BUG-019 fix: per-provider _addPending/_studioPending guards; addProviderAccount resets flag in finally (survives mid-await refresh); Open Studio inline handlers pass `this` and route through shared openProviderStudio(kind, btn) with button disable/spinner/restore + existing Toast strings — Fixer D
- src/engine/tiktokAccountManager.js — BUG-016 fix: STUDIO_URL getter now returns https://ads.tiktok.com/creative/creativestudio/chat (all login/runner/studio/refresh navigations use this getter) — Fixer A
- src/app/assets/js/antigravity.js — BUG-011/BUG-012 fix: load() calls init() once behind _subscriptionsReady guard so account-updated subscriptions are actually installed; avatar initial escaped via escapeHtml — lead
- src/engine/tiktokTtsEngine.js — BUG-001/BUG-002 fix: new seedResultOr(errObj) helper; listVoices() checks withAutoRefresh result and falls back to seed on !ok (catch kept as safety net); normalizeVoice handles both live-API shape (tags/assetId/previewVideoUrl) and seed shape (id/gender/language_code/nation/country/preview_url) — fixer agent-0fa9058a
- main.js — lazy engine getters (getTiktokAccounts/getTiktokTts/getGvidsAccounts/getGvidsTts with retry-require + engine-missing guard), 16 ipcMain.handle registrations (tiktok-*/gvids-* per CONTRACT.md), output-path fallback to config.paths.output/Voiceovers, event relay of tiktok:account-updated / gvids:account-updated to main window via lazyEngine .on() attach — Builder B
- preload.js — 16 electronAPI invoke methods (tiktokAccountsList…gvidsPreview) + onTiktokAccountUpdated / onGvidsAccountUpdated subscriptions (onFlowAccountUpdated pattern) — Builder B
- src/engine/vids_request_template.json — seed copied from a-b-v4/saved_settings/gvids_request_template.json — lead
- src/engine/seedTiktokVoices.json — seed copied from a-b-v4/saved_settings/tiktok_voices_cache.json — lead

## Integration flags (lead)
- Builder B calls modules as singleton exports (M.list()). Builder A must export instances (module.exports = instance), NOT classes — verify at integration.
- Builder B relays events via module `.on(channel)` — Builder A managers must emit via EventEmitter `.emit('tiktok:account-updated', {accounts, activeId})` / `.emit('gvids:account-updated', ...)`.
- Builder B's onTiktokAccountUpdated/onGvidsAccountUpdated do NOT return unsubscribe (matches onFlowAccountUpdated) — Builder C should mirror onFlowAccountUpdated usage accordingly.

## ROUND 7 — generated from `git diff` (2026-11-28, branch work/settings-video-export)

Base commit `0e65ba6` (frozen plan + contract). One-line reason per file:

| File (+/-) | Reason |
|---|---|
| `CONTRACT.md` (+1/-1) | Added plain-Node `VIDPULSE_SETTINGS_DIR` fallback so the harness can test the settings store. |
| `main.js` (+53/-2) | Added video-settings get/save IPC, jobs-update validation, jobs-apply-settings (validate → update job/project → re-render finished items), and merged global defaults into jobs-enqueue. |
| `preload.js` (+4) | Exposed `videoSettingsGet`, `videoSettingsSave`, `applyJobSettings` through the context bridge. |
| `scripts/test-video-settings.js` (+296, new) | Pure-Node regression harness for validation, storage, dimensions, fps rationals, encoder bitrate args and job persistence. |
| `src/app/assets/js/desktop-adapter.js` (+130/-2) | Added “Change quality…” to both three-dot menus, per-item modal with validation/IPC/refresh, and quality meta on My Videos + Active Jobs cards. |
| `src/app/assets/js/video-settings.js` (+152, new) | Global Settings pane controller: guarded IPC load/save, local validation, status/error line. |
| `src/app/index.html` (+65/-2) | Added Settings sidebar item, view-settings pane, router/title/hash entries, shared modal CSS and module script tag. |
| `src/engine/captionStyle.js` (+19/-2) | Caption PlayRes and font/margin scaling now follow the chosen output resolution. |
| `src/engine/ffmpegRenderer.js` (+84/-29) | Replaced hardcoded 1080p/30/quality with resolved dimensions, rational FPS everywhere, kbps-aware encoder args; returns applied settings. |
| `src/engine/jobQueue.js` (+69/-2) | Jobs carry validated per-job videoSettings; enqueue/render persist it in job and project.json; update() validates before mutating. |
| `src/engine/localPipelineWorker.js` (+22) | Passes per-job/global videoSettings into the FFmpeg renderer with safe fallback. |
| `src/engine/subtitleGenerator.js` (+3/-1) | Threads resolved width/height into caption style contexts. |
| `src/engine/videoSettings.js` (+142, new) | Persistent validated store; dimension and FPS resolution helpers shared by main, engine and harness. |
| `src/utils/hardware.js` (+19/-4) | New encoderArgs(encoder, kbps) applies fixed bitrate without conflicting CRF/CQ flags; legacy quality args unchanged when kbps absent. |

Verification at integration: new harness 9/9 PASS; runner-lifecycle 10/10; voice-batch 7 PASS; antigravity 4 PASS; local-only 5 PASS; syntax gate 0 failures; `npm run build` PASS (electron-builder --win, exit 0).

## ROUND 7 fix cycle (integrator, 2026-11-28, branch work/settings-video-export)

Fixer files merged from the shared working tree (no worktrees):
- Fixer A — `main.js` + `src/engine/jobQueue.js` (+ `scripts/test-video-settings.js` harness) — BUG-049/050: `jobs-apply-settings` now delegates to a single `jobQueue.applySettings()` that reports `reRenderStarted` honestly (true only when `renderById` actually starts) and keeps a valid settings save at `ok:true` when `project.json` is missing or corrupt; adds the `apply-settings-no-project-or-corrupt` regression test.
- Fixer B — `src/utils/hardware.js` — BUG-048: AMF bitrate rate-control switched from VBR to CBR (`-rc cbr`) so the requested fixed kbps is actually applied.
- Fixer C — `src/app/assets/js/desktop-adapter.js` — BUG-052: restored the "Change quality…" more-menu on ready/paused/running job cards in My Videos + Active Jobs.

Final gate on merged tree (all exit 0, no failures): `node scripts/test-video-settings.js` 10 PASS; `node scripts/test-runner-lifecycle.js` 10 PASS; `node scripts/test-voice-batch-parallel.js` 7 PASS; `node scripts/test-antigravity-fallback.js` 4 PASS; `node scripts/test-local-only.js` 5 PASS; `node --check` on main.js/preload.js/config.js/bootstrap.js = 4 files, 0 failures (src/scripts has no .js files); `npm run build` (electron-builder --win 25.1.8 / Electron 33.4.11) exit 0, Setup + Portable 1.1.53 produced. Non-fatal stderr only: deliberate corrupt-`project.json` warning in the BUG-050 test and fake-MP3 ffmpeg concat errors in the voice-batch harness. `git diff --name-only` + untracked = 4 state files (BACKLOG/BUGS/LOOP_LOG/PLAN) + untracked TEAM_LOG.md (State-keeper) + the 5 fixer files above; nothing unexpected.

## ROUND 8 — one-click release CMD (generated from git diff)

| File | Reason |
|---|---|
| `build-new-version.cmd` (new) | One-click Windows build: clears ELECTRON_RUN_AS_NODE, checks node/npm/dependencies, syntax-checks all JS, runs 5 harnesses, backs up version files, bumps patch, builds Setup + Portable, verifies both exes, rolls back version on build/artifact failure, prints artifact paths. CRLF line endings. |
| `scripts/bump-version.js` (new) | Patch version bump helper: `--dry-run`, `--set=`, `--root=`; updates only the top-level and `packages[""]` version fields in package-lock.json; prints only the new version to stdout. |
| `PLAN.md`, `TEAM_LOG.md`, `LOOP_LOG.md`, `CHANGES.md` | Round 8 plan, team timing, cycle records and change ledger. |

Verification: real repo version remains 1.1.53 (`--dry-run` printed 1.1.54 without writing). Sandbox A happy path exit 0, version 1.1.54, one build call, both exes found; sandbox B harness failure exit 1 before bump; sandbox C missing artifact exit 1 with version restored to 1.1.53 and no backup files left. CMD byte scan: 175 CRLF, 0 bare LF. `node --check scripts/bump-version.js` PASS.

### ROUND 8 manual release outcome (2026-11-28 07:45)
- First user run: preflight 100% PASS, version bumped to 1.1.54, packaging started, then the CMD window was interrupted/closed before completion; no 1.1.54 exes and `.vp-bak` files remained.
- Lead restored `package.json` / `package-lock.json` from the backups (back to 1.1.53) and re-ran `build-new-version.cmd`: exit 0, `BUILD SUCCESS`, both `VidPulse-AI-Setup-1.1.54.exe` and `VidPulse-AI-Portable-1.1.54.exe` created, backups deleted.
- `package.json` / `package-lock.json` now carry version **1.1.54** (committed as the release version). Future releases: user runs the CMD themselves.

### ROUND 9 planning (2026-11-28 11:36) — no application code changed yet
| File | Reason |
|---|---|
| `PLAN.md` | Added Round 9 task graph, acceptance criteria, baseline, file ownership and source evidence for Autopilot + stock media. |
| `CONTRACT.md` | Frozen Round 9 IPC/payload/error/DOM contract before parallel builders start. |
| `BUGS.md` | Opened Round 9 bug ledger with no findings yet. |
| `LOOP_LOG.md` | Recorded cycle 17 (intake, scouts, baseline green). |
| `BACKLOG.md` | Recorded explicit out-of-scope items (cookie Vids picker, Web Images, dead source panels, provider backoff). |
| `TEAM_LOG.md` | Logged six parallel read-only scouts and their findings scope. |

### ROUND 9 build integration (2026-11-28 12:24) — generated from `git diff` + new files
| File | Reason |
|---|---|
| `src/engine/autopilotStore.js` (new) | Atomic local persistence for the full Autopilot state with schema version and corrupt-file fallback. |
| `src/engine/autopilotEngine.js` (new) | A–Z Autopilot dispatch actions: channels/research/transcripts/niche/branding/ideas/templates/jobs/run/history/settings. |
| `src/engine/autopilotScheduler.js` (new) | Cancellable event-driven scheduling with no 2-second polling. |
| `src/engine/youtubePublishEngine.js` (new) | OAuth, encrypted token storage, resumable YouTube upload, queue/calendar/schedule and progress events. |
| `src/app/assets/js/youtube-publishing.js` (new) | YouTube Publishing pane with config, destinations, test upload, queue and progress states. |
| `src/engine/stockMediaEngine.js` (new) | Cookie-free Pexels/Pixabay photo/video search, key vault, scene assets, caching and attribution. |
| `main.js` | Added Round 9 IPC handlers, engine emitters, deferred scheduler startup and stock routing in `media-search`. |
| `preload.js` | Exposed all Round 9 IPC methods and event subscriptions to the sandboxed renderer. |
| `src/app/index.html` | Added the two sidebar items, Autopilot/YouTube panes, script tags, titles, active states, hash routes and load hooks. |
| `src/app/assets/css/theme-v2.css` | Added Autopilot pane/tab/card/table styles using existing theme tokens. |
| `src/app/assets/js/autopilot.js` (new) | Rendered all 13 Autopilot sections and connected them to state/actions/events. |
| `src/engine/localPipelineWorker.js` | Routed `stock_images`/`videos` to the new stock engine; left `web` and AI image paths unchanged. |
| `src/app/assets/js/editor-desktop.js` | Editor media search now uses stock IPC for stock sources; Web Images flow unchanged. |
| `src/app/assets/js/dashboard.js` | Added stock provider key-status feedback without changing source selection semantics. |
| `src/app/assets/js/desktop-adapter.js` | Belongs to the generation-path ownership map; no functional diff was required after verification. |
| `scripts/test-autopilot.js` (new) | Regression harness for store, every dispatch action, events and scheduler lifecycle (40 PASS). |
| `scripts/test-stock-media.js` (new) | Regression harness for provider request shapes, waterfall, ranking, key masking, scene assets and download guards (14 PASS). |
| `scripts/test-youtube-publish.js` (new) | Regression harness for OAuth safety, queue transitions, emitter, scheduler and no first-party calls (17 PASS). |
| `CONTRACT.md` | Added `setEmitter(fn)` to the Autopilot and YouTube engine APIs. |
| `PLAN.md`, `LOOP_LOG.md`, `TEAM_LOG.md`, `BUGS.md` | Updated task status, cycle record, team record and Round 9 bug ledger. |

Verification at integration: `node --check` 0 failures across main/preload/src/scripts; new harnesses 40/14/17 PASS; five pre-existing harnesses PASS; `npm run build` exit 0 with Setup + Portable 1.1.54 produced. Web Images/Google image logic untouched by diff.

### ROUND 9 fixes (2026-11-28 13:39) — generated from `git diff b4c5581..working`
| File | Reason |
|---|---|
| `src/engine/autopilotEngine.js` | Normalized settings/publishing patches, fixed child-channel handling and idea dedupe, finalized queued runs so scheduling can continue (BUG-101/102/103/104). |
| `src/engine/autopilotScheduler.js` | Scheduler no longer blocks on a never-finishing run (BUG-104). |
| `src/app/assets/js/autopilot.js` | Settings payload, child-selection actions and per-channel idea edits fixed (BUG-101/102/103). |
| `scripts/test-autopilot.js` | Added failing-first regressions for all four autopilot bugs; now 44 PASS. |
| `src/engine/youtubePublishEngine.js` | Destination creation on OAuth, destination-aware test upload, safe public settings and identity-aware client re-save (BUG-105/106/107/108). |
| `src/app/assets/js/youtube-publishing.js` | Passes selected destination to test upload and reads public settings safely (BUG-105/106/107). |
| `scripts/test-youtube-publish.js` | Added failing-first regressions; now 22 PASS. |
| `src/app/index.html` | Added Stock Media Keys card markup to the loaded Settings pane (BUG-109). |
| `src/app/assets/js/dashboard.js` | Added `StockKeysUI` wired to key get/save IPC with masked status and toasts (BUG-109/110). |
| `src/app/assets/js/editor-desktop.js` | Missing-key stock search now directs users to Settings (BUG-109). |
| `src/engine/stockMediaEngine.js` | Removed reversible base64 fallback; secrets fail closed when safeStorage is unavailable (BUG-110). |
| `scripts/test-stock-media.js` | Added failing-first key-UI/fail-closed regressions; now 16 PASS. |
| `BUGS.md` | Marked BUG-101..110 fixed pending fresh verification. |

Post-fix verification: `node --check` 0 failures; new harnesses 44/16/22 PASS; five pre-existing harnesses PASS. No Web Images/Google image logic changed.

### ROUND 9 verification follow-up (2026-11-28 13:55) — BUG-111
| File | Reason |
|---|---|
| `src/engine/autopilotEngine.js` | `run-control resume` now finalizes the queued batch as `idle` instead of restoring a never-finishing `running` state. |
| `scripts/test-autopilot.js` | Added failing-first `bug-111-pause-resume-keeps-run-finalized`, corrected pause/resume/history expectations; harness now 45 PASS. |
| `BUGS.md` | Filed BUG-111 (P2, fixed) found by fresh verifier V1. |

### ROUND 9 final verification (2026-11-28 14:02)
- Fresh verifier V4 confirmed BUG-111 VERIFIED; BUG-101..110 were VERIFIED by V1/V2/V3. All 11 Round 9 bugs are now closed, zero open P0–P2.
- Final gate: `node --check` 0 failures; harnesses autopilot 45 PASS, stock 16 PASS, YouTube 22 PASS, plus five pre-existing suites PASS; `npm run build` exit 0 producing VidPulse-AI-Setup-1.1.54.exe and VidPulse-AI-Portable-1.1.54.exe.
- Main user flows checked: sidebar navigation/titles/hash, 13 Autopilot sections, channel/child selection, settings persistence, Stock Media Keys configuration, YouTube destination/test-upload wiring, and no Web Images/Google image changes.

### R10 integration pass (UI-Test)
- Date: 2026-11-28. Integration branch `work/r9-ui-integration` created from `4a1a14a` in an isolated worktree (`D:/Downloads/Vidpluse-wt/r9-ui-integration`); the main worktree's uncommitted `PLAN.md`/`TEAM_LOG.md` edits were left untouched.
- Merged `work/r9-ui-test` (`e34a751`) by fast-forward; sole change was a new file `scripts/test-autopilot-ui.js` (152 lines). No conflicts; no product code edited.
- `node --check`: 85/85 JS files pass (0 failures).
- Dependency-free harnesses: `test-antigravity-fallback` 4 PASS/0 FAIL, `test-autopilot` 45 PASS/0 FAIL, `test-runner-lifecycle` 10 PASS/0 FAIL, `test-video-settings` 10 PASS/0 FAIL.
- `test-autopilot-ui.js`: exit 1, 2 PASS/48 FAIL — expected until the other seven UI builder branches merge; not a product bug.
- Dependency-gated harnesses not executable (no `node_modules`): `test-local-only` (axios), `test-offline-network`, `test-stock-media` (electron), `test-voice-batch-parallel`, `test-youtube-publish` — all `MODULE_NOT_FOUND`; environmental, unrelated to this merge.
- `npm run build`: exit 1 — `electron-builder` not installed in this worktree; build remains unverified here.
- Blockers: (1) `node_modules` absent, gating the build and five harnesses; (2) the other seven UI branches are not yet merged, so the new UI contract harness fails by design.

### R10 integration pass (ready branches)
- Date: 2026-11-28. Branch `work/r9-ui-integration`, worktree `D:/Downloads/Vidpluse-wt/r9-ui-integration`; started at `507e4c9`. No product code edited.
- Created a Windows junction `node_modules` -> `D:\Downloads\Vidpluse\node_modules` (419 entries) to unblock tooling.
- Merged in order with `--no-ff`, no conflicts: `work/r9-ui-shell` -> `40d22cb` (index.html +135/-64), `work/r9-ui-theme` -> `6168540` (new autopilot-v2.css, 820 lines), `work/r9-ui-core` -> `360853e` (new autopilot-v2.js, 584 lines), `work/r9-ui-research` -> `9d18bcd` (new ap-research.js, 589 lines). Final HEAD `9d18bcd`; tree clean.
- Syntax gate: `node --check` on 87/87 JS files, 0 failures.
- Harnesses (plain Node): antigravity-fallback 4 PASS, autopilot 45 PASS, local-only 5 PASS, runner-lifecycle 10 PASS, stock-media 16 PASS, video-settings 10 PASS, voice-batch-parallel 7 PASS, youtube-publish 22 PASS — all exit 0. offline-network: exit 1 under Node (requires Electron runtime); re-run via `env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron scripts/test-offline-network.js` -> 10/10 checks PASS, exit 0.
- `test-autopilot-ui.js`: exit 1, 52 PASS / 9 FAIL. Failures: missing ap-channels.js / ap-content.js / ap-ops.js and their AP2 exports (owned by the unmerged channels/content/ops branches), legacy autopilot.js script tag still in index.html, and hardcoded hex colors outside CSS variables (#10B981, #F59E0B, #EF4444 x2). Contract failures only; no product edits made.
- `npm run build`: exit 0 — electron-builder produced VidPulse-AI-Setup-1.1.54.exe (84 MB) and VidPulse-AI-Portable-1.1.54.exe (83 MB). Non-fatal: missing local `bin/` resources and skipped signing.
- Blockers: channels/content/ops/test-update branches intentionally deferred; their owners are amending them, and their absence is what keeps the AP2 UI contract harness red.

### R10 final integration + build (2026-11-28 16:08)
- Merged all fixed builder branches with `--no-ff`, no conflicts: shell `23edd29`, theme `35613e9`, core `9f3f54e`, research `9b7293a`, channels `875beb6`, content `6d0d22e`, ops `b6da4a1`, test `c2ec430`; then local fixes `7d7ec55` (harness module list, token-only CSS). Integration → `work/autopilot-control-room` merged cleanly.
- New UI files delivered: `src/app/assets/css/autopilot-v2.css`, `src/app/assets/js/autopilot-v2.js`, `ap-research.js`, `ap-channels.js`, `ap-content.js`, `ap-ops.js`, `scripts/test-autopilot-ui.js`; `src/app/index.html` pane replaced.
- Final gate on merged main branch: `node --check` 0 failures; `test-autopilot-ui` 70 PASS; antigravity 4, autopilot 45, local-only 5, runner 10, stock 16, video-settings 10, voice 7, YouTube 22 PASS; Electron offline-network harness all PASS.
- `npm run build` exit 0; `dist/VidPulse-AI-Setup-1.1.54.exe` (84 MB) and `dist/VidPulse-AI-Portable-1.1.54.exe` (84 MB) produced at 16:06 and copied to the main workspace. Not published/installed — user will verify and run manually.
- No engine/IPC/preload/state/YouTube/stock/Web Images code changed in Round 10; only Autopilot UI files plus its static harness.

### ROUND 11 integration (2026-11-28) — merged two landed builder branches
- Base `57b3bb0`; branch `work/autopilot-control-room`. Merged with `git merge --no-ff -m "merge variety shell and store"`, no conflicts: `work/variety-html` (`b859055`) -> `94e841d`, `work/variety-store` (`7694ab4`) -> HEAD `46c18ee`.
- Actual `git diff 57b3bb0..HEAD --stat`:

| File (+/-) | Reason |
|---|---|
| `src/app/index.html` (+18/-50) | Shell: tabs moved to top, hero/status/banner removed, `variety` tab added (b-shell). |
| `src/engine/autopilotStore.js` (+17) | Persist variety channel fields and recycle bin state (b-store). |

- Short description: index.html now renders Autopilot tabs in a top bar, drops the hero/status/banner blocks, and exposes a new `variety` tab; autopilotStore.js gains persisted variety channel fields plus a recycle bin. No other source file was edited by the integrator.
- SAFE gate only (no build/dist/pack/exe): `node --check` on `autopilot-v2.js`, `ap-research.js`, `ap-channels.js`, `ap-content.js`, `ap-ops.js`, `autopilotStore.js` — 6/6 OK. `test-autopilot` 45 PASS / 0 FAIL; `test-stock-media` 16 PASS / 0 FAIL; `test-youtube-publish` 22 PASS / 0 FAIL. `test-autopilot-ui` 69 PASS / 1 FAIL (exit 1): `html-tab-count-exact` at `scripts/test-autopilot-ui.js:129` hardcodes 13 `data-ap2-tab` keys but the new shell yields 14 (added `variety`). Test was NOT weakened or skipped; needs the UI-test owner to update the expected count.
- Pre-existing uncommitted doc edits (`CONTRACT.md`, `PLAN.md`, `TEAM_LOG.md`) were left untouched.

### ROUND 11 integration (2026-11-28) — remaining merge + SAFE gate (integrator-3)
- Prior merges already landed: core `635c977`, tab `0fb7445`, style `3e69498`, engine `612288b`, uitest `6dcc259`, docs `50a3a03`, qa `464126f`. Integrator-3 merged the remaining `work/variety-tests` (`58c700b`) via `git merge --no-ff -m "merge variety tests"` -> HEAD **`2e23f10`**, no conflicts.
- Branch-tip -> merge-commit: tab `8ea9553`->`0fb7445`; style `2aa1315`->`3e69498`; engine `2a04dda`->`612288b`; uitest `8af62a6`->`6dcc259`; docs `c049721`->`50a3a03`; qa `1f63473`->`464126f`; tests `58c700b`->`2e23f10`.
- `git diff 57b3bb0..HEAD --stat`:

```
 BACKLOG.md                          |   3 +
 VARIETY_SPEC.md                     | 116 ++++++++++
 scripts/test-autopilot-ui.js        |  88 ++++++-
 scripts/test-autopilot-variety.js   | 369 ++++++++++++++++++++++++++++
 scripts/test-variety-integration.js | 292 ++++++++++++++++++++++
 src/app/assets/css/autopilot-v2.css | 368 ++++++++++++++++++++++------
 src/app/assets/js/ap-variety.js     | 471 ++++++++++++++++++++++++++++++++++++
 src/app/assets/js/autopilot-v2.js   |  87 +------
 src/app/index.html                  |  68 ++----
 src/engine/autopilotEngine.js       | 289 ++++++++++++++++++++++
 src/engine/autopilotStore.js        |  17 ++
 11 files changed, 1959 insertions(+), 209 deletions(-)
```

- SAFE gate ONLY (no build/dist/pack/exe): `node --check` 8/8 OK (`autopilot-v2`, `ap-research`, `ap-channels`, `ap-content`, `ap-ops`, `ap-variety`, `autopilotStore`, `autopilotEngine`). `test-autopilot` 45/0; `test-stock-media` 16/0; `test-youtube-publish` 22/0 (all baselines met). `test-autopilot-variety` 91 PASS / 0 FAIL.
- NOT green, no test skipped/weakened: `test-autopilot-ui` 93 PASS / 1 FAIL (`ap-variety-global`, `scripts/test-autopilot-ui.js:297` expects literal `window.AP2.variety`; `ap-variety.js:471` assigns via aliased `AP2.variety`). `test-variety-integration` 73 PASS / 16 FAIL (`module-registers-window-AP2-variety` same alias mismatch; 14 `engine-case-extra-variety-*` renderer actions absent from engine; `no-dead-ap2-banner-in-index.html` stale token at `src/app/index.html:2567`). Needs owner fixes, not integrator guesses.
- Pre-existing uncommitted doc edits (`BUGS.md`, `CHANGES.md`, `CONTRACT.md`, `PLAN.md`, `TEAM_LOG.md`) left in working tree, uncommitted.

### ROUND 11 final fixes and verification (lead-local, 18:31-18:45)
- `src/app/assets/js/ap-variety.js`: explicit `window.AP2.variety` assignment; recycleSlotsOf() now reads authoritative `state.deletedChannels` (BUG-214 restore fix).
- `src/app/assets/css/autopilot-v2.css`: final end-of-file max-width:900px override wraps `#ap2-tabs` so all 14 tabs are discoverable on mobile (BUG-212).
- `scripts/test-variety-integration.js`: action extraction now counts only real `helpers.action()` / `autopilotAction()` engine calls, not DOM handler names.
- `scripts/test-autopilot-flow.js` (new): real-Electron QA harness; boots the real UI with a temp autopilot state dir and drives every requested Add Variety flow.
- `QA_REPORT.md` (new), `BUGS.md`/`LOOP_LOG.md`/`TEAM_LOG.md` updated with closure evidence.
- Final gate: syntax 9/9; harnesses 45/16/22/94/91/75 PASS, 0 FAIL; Electron QA 22/22 PASS. NO .exe build — user will run and check manually before requesting a build.

### ROUND 12 planning (2026-11-28 18:50) — no product code changed yet
| File | Reason |
|---|---|
| `PLAN.md` | Added ROUND 12 task graph, scope, assumptions, owner map and acceptance criteria for the Add Variety-only visual redesign. |
| `CONTRACT.md` | Frozen the Add Variety DOM/action compatibility contract and visual class vocabulary before parallel builders start. |
| `BUGS.md` | Opened the ROUND 12 bug ledger (IDs continue at BUG-215); zero open findings at planning time. |
| `scripts/qa-variety-visual.js` (new) | Lead-owned real-Electron screenshot harness for before/after visual QA at desktop + mobile widths; no product code. |

### ROUND 12 build + integration (2026-11-28 18:58)
| File (+/-) | Reason |
|---|---|
| `src/app/assets/js/ap-variety.js` (+266/-?) | Builder b12-ui: replaced flat field dump with a Material-grade composed page (header + count chip, two-card grid, grouped form sections, switch controls, advanced `<details>`, modern channel table, icon delete, empty-state CTA, snackbar); added local-only `variety-focus-source` and `syncLocalStates()` after busy toggles. All engine actions, payloads, IDs, labels, 7 headers and On/Off toggle text preserved. |
| `src/app/assets/css/autopilot-v2.css` (+675/-?) | Builder b12-style: rewrote only the Add Variety section with token-only `av-*` styling — card hierarchy, field/input rhythm, button tones, Material switches, table density, advanced/empty/error states, two-column >=1180px and single-column mobile with scroll-contained table. BUG-212 tab override and reduced-motion block untouched. |
| Baseline/after screenshots | `before-desktop.png`, `before-mobile.png`, `after-desktop.png`, `after-mobile.png` in `C:/Users/shabb/AppData/Local/Temp/vp-variety-ui` captured with the lead visual harness (not product files). |
| Integration gate | `node --check` clean; static harnesses 94/91/78 PASS plus autopilot 45, stock 16, YouTube 22 PASS; real Electron flow 22/22 PASS; visual metrics: 2 cards, 3 rows, grid 589+960px desktop / single 311px mobile, table min-width 760/720px. No `.exe`. |

### ROUND 12 fixes + final gate (2026-11-28)
| File | Reason |
|---|---|
| `src/app/assets/css/autopilot-v2.css:983-995` | BUG-215: higher-specificity token-only rule restores 11px sentence-case field labels; generic micro-label rule, reduced-motion and BUG-212 tail untouched. |
| `CHANGES.md:245,261` | BUG-216: corrected the real-Electron QA count from 24/24 to 22/22 to match the actual harness output. |
| `BUGS.md`, `PLAN.md` | Closed BUG-215/BUG-216 as verified; recorded reviewer/verifier scope and final gate. |
| `scripts/qa-variety-visual.js` | Added table wrapper scroll metrics only (desktop 925/925, mobile 720/275); no assertions or product changes. |
| Final gate | syntax 12/12 OK; static harnesses 94/91/78 + 45/16/22 PASS, 0 FAIL; real Electron flow 22/22 PASS; final screenshots `final-desktop.png` / `final-mobile.png`; zero open bugs. No `.exe` produced. |

### ROUND 14 — YouTube Channels + Connect Accounts (2026-11-29)
- User-selected hybrid model: official OAuth for channel info and uploads; in-app Google session only for channel creation; no Playwright and no cookie-file imports; encrypted session/token storage.
- `src/engine/youtubePublishEngine.js` — added `channels.list(mine=true)`, YouTube Analytics `reports.query`, `userinfo` identity capture, `getChannelInfo()`, `refreshIdentity()`, analytics host and scopes. OAuth destination accounts own info and uploads.
- `src/engine/youtubeChannelManager.js` (new) — per-Gmail channel registry, upload queue and session-based creator; safeStorage-encrypted sessions, `www.youtube.com` allowlist, SAPISID hash and Innertube request bodies; no secrets returned to renderer.
- `main.js`, `preload.js` — added lazy `ytc-*` IPC handlers, `ytc-event` emitter and matching preload bridge methods.
- `src/app/index.html` — added YouTube Channels sidebar view/title/hash/load hook and scoped stylesheet; `src/app/assets/js/youtube-channels.js` + `youtube-channels.css` implement info/upload/create tabs and mobile layout.
- `src/app/assets/js/antigravity.js` — added Gmail/YouTube account card under Connect Accounts with connect/refresh/disconnect actions.
- `scripts/test-youtube-channels.js` (new) — static contract harness (57 PASS); `scripts/qa-youtube-channels.js` (new) — real-Electron harness (18 PASS).
- Fixed during verification: `S.info` overwrite after `ytcInfo`, `jobs-list` stub shape, mobile screenshot tab, mobile tab wrapping/header/Refresh issues, Playwright-word false positive, handle normalization, `firstConnected()` OAuth regression, stale Round 11 tab contract in `scripts/test-autopilot-flow.js`.
- Final gate — syntax 107 JS files / 0 failures; all plain-Node harnesses PASS (4/45/96/90/78/5/10/16/10/7/22/57); real Electron offline 14, autopilot flow 22, home interactions 20, YouTube Channels 18 PASS; home visual 18 populated + 9 minimal screenshots; reviewer found no P0/P1. No `.exe` build run.

### ROUND 15 — Videosprint templates fully consumed (2026-11-29)
- User restated that all videosprint templates must be usable in generated videos, not merely stored in the gallery.
- `src/app/assets/js/ap-home.js` — `templateDirection()` now composes all 8 catalogue categories from `template.shotTemplates`; `buildScript()` and `openCreateVideo()` both use it, so script, hidden direction and custom-prompt fields carry every selected preset.
- `src/engine/localPipelineWorker.js` — added `shotDirection()` and applied it to Antigravity scene planning, cloud planner context, AI image prompts, local image-prompt fallbacks, AI video prompts and `project.json`.
- `scripts/test-shot-templates.js` (new) — 19 static checks covering the 2,050-template / 8-category catalogue and the complete handoff/render path.
- `scripts/qa-autopilot-home-interactions.js` — now selects one template in each category and asserts all labels reach both the hidden direction field and the Create Video script; 22 PASS.
- `src/app/assets/js/youtube-channels.js` — mobile tab label shortened to "Create" to remove the last known truncation; `scripts/test-youtube-channels.js` contract updated.
- Final gate — syntax 108 JS files / 0 failures; 13 static suites PASS / 0 FAIL; Electron offline 14, autopilot flow 22, home interactions 22, YouTube Channels 18 PASS; home visual 18 populated + 9 minimal; no P0/P1. No `.exe` build run.

### ROUND 16 — App Settings + Connect Accounts UI (2026-11-29)
- User asked for a professional, fully working redesign of App Settings and Connect Accounts & AI Models after the 8-category template work.
- `src/app/index.html` — rebuilt `#view-settings` with scoped `sa-*` classes; preserved all setting/stock-key IDs, labels and handlers; added responsive `data-short-title` for the phone header.
- `src/app/assets/css/settings-accounts.css` (new) — scoped graphite system: 14px helpers, 2-column account grid, single column on tablet/phone, 44px touch targets, focus-visible, restrained accent, no gradients/glow.
- `src/app/assets/js/antigravity.js` — Connect Accounts cards redesigned with one primary per section, unified taxonomy, labelled selects, accessible toggle and inline model-save status; IPC/behaviour unchanged.
- Verified fixes: saved-key visibility, offline next step, phone header truncation, hidden legacy Overview tab, stale YouTube Channels label checks, obsolete Autopilot visual harness, and corrupt/mis-filed screenshot evidence.
- Final gate — syntax 116 JS files / 0 failures; 14 static suites PASS; 7 Electron harnesses PASS; 12 Settings/Connect screenshots recaptured and reviewed at 375/768/1440; no `.exe` build run.

### ROUND 17 — Anti-detect browser workspace (in progress)
- State files: `PLAN.md`, `CONTRACT.md`, `UI_PLAN.md`, `UI_ISSUES.md` updated with intake, frozen local-only IPC/storage contract, design tokens and task graph — lead.
- `scripts/qa-antidetect-baseline.js` (new) — real-Electron baseline harness capturing the current sidebar at 1440/768/375 before any UI change; drawer opened for tablet/mobile — lead.
- `screenshots/before/antidetect-shell_{desktop,tablet,mobile}_before.png` (new) — baseline evidence; all three files non-empty with distinct hashes — lead.
- Builders are concurrently editing `src/app/index.html`, `src/app/assets/css/antidetect.css`, `src/app/assets/js/antidetect.js`, `src/engine/antidetectEngine.js`, `src/engine/antidetectPreload.js`, `main.js`, `preload.js`, and two new harness scripts. Their file-level changes will be logged here after integration.
- `src/app/index.html` — added final sidebar item `showView('antidetect')`, `#view-antidetect`/`#antidetect-root`, short title `Browser`, hash whitelist, CSS/script tags and lazy-load hook; `data-view="antidetect"` and `tabindex="-1"` added for a11y — builder-shell.
- `src/app/assets/css/antidetect.css` (new) — scoped `ad-*` design system: graphite cards, 8px grid, 44px touch targets, focus-visible, loading/empty/error/modal states, responsive 1440/768/375, compatibility aliases for renderer classes — builder-css.
- `src/app/assets/js/antidetect.js` (new) — renderer workspace: storage strip, profile cards, New profile/Cookies/Open browser dialogs, loading/empty/error states, toast feedback, allowlisted `antidetect*` bridge calls and push-event subscription — builder-ui.
- `src/engine/antidetectEngine.js` (new) — local storage root and atomic profile JSON, deterministic seed fingerprint, per-profile `session.fromPath` browser windows, proxy/extension handling, cookie JSON/Netscape import/export, recoverable trash — builder-engine.
- `src/engine/antidetectPreload.js` (new) — idempotent document-start fingerprint patches with explicit Web Worker/TLS/JA3 limits and no Node bridge — builder-engine.
- `main.js` / `preload.js` — added 9 additive IPC channels and matching lowercase `electronAPI` methods; removed all stale 11-channel/camelCase wiring before verification — builder-ipc/lead.
- `scripts/test-antidetect-browser.js` (new) — strict static contract; rejects deleted API sets and verifies shell/CSS/renderer/engine/IPC; 102 PASS / 0 FAIL before fix regression tests — builder-tests.
- `scripts/qa-antidetect-browser-visual.js` (new) — real-Electron visual/interaction harness with stale-frame protection; 3 viewports × empty/populated plus create/cookies dialog states — builder-tests.
- `scripts/qa-antidetect-baseline.js` (new) — sidebar baseline before the redesign — lead.
- Final reconciliation — removed the noncanonical `antidetect-profile-restore` channel, `restoreProfile()` engine export, renderer Restore UI/bridge method and dead Trash CSS from all files; `CONTRACT.md` now states that deleted profiles stay in `<root>/_trash/` with no in-app restore — lead.
- `src/engine/antidetectEngine.js` — kept awaited `session.setProxy()`, synchronous open reservation, `openWindows` storage-change guard, realpath child checks, legacy-host `will-navigate`/`will-frame-navigate`/`will-redirect`/`did-redirect-navigation` guards, and removed credential-encryption dead code — lead/verifier.
- `src/app/assets/js/antidetect.js` — kept two-argument cookie export forwarding, `reloadPending` coalescing, modal focus handling and honest `_trash` recovery copy; removed all restore bridge/UI code — lead/verifier.
- `src/app/assets/css/antidetect.css` — removed dead Trash rules and pinned cookie-format `input[type="radio"]` to the lime `--ad-primary` accent — lead.
- `scripts/test-antidetect-browser.js` — regression assertions for BUG-315/316/304/303/311/319 plus negative restore assertions; final result 119 PASS / 0 FAIL — lead/verifier.
- `scripts/qa-antidetect-browser-visual.js` — removed stale Restore stub/interaction, waits for reloads before enabled/state assertions, and asserts no Restore control exists — lead.
- `scripts/test-youtube-channels.js` — hash-whitelist assertion made order-independent after `antidetect` was appended; final result 57 PASS / 0 FAIL — lead.
- Final gate — syntax checks clean; 14 static suites green under correct runners; 9 Electron harnesses green; anti-detect screenshots recaptured at 375/768/1440 for empty/populated plus create/cookies dialogs and viewed; no `.exe` build — lead.

### ROUND 18 — Anti-detect profile manager expansion
- `src/app/assets/js/antidetect.js` — added left profile rail with plus action, hover Settings, three-dot menu, inline rename, Edit dialog, clone, proxy-file selection, full settings payload and menu dismissal — lead.
- `src/app/assets/css/antidetect.css` — scoped workspace rail, hover reveal, overflow menu and two-column Edit dialog with mobile stacking and 44px touch targets — lead.
- `src/engine/antidetectEngine.js` — added `profileDetail`, `updateProfile`, `cloneProfile`, `pickProxyFile`, unique seed allocation, coherent GPU validation, safeStorage credential encryption/decryption and authenticated proxy rules — backend agent.
- `main.js` / `preload.js` — expanded canonical anti-detect API from 9 to 13 named channels and bridge methods — backend agent.
- `CONTRACT.md` — documented 13 channels, encrypted credential shape, editable settings, unique seeds and real GPU pairs — lead.
- `scripts/test-antidetect-browser.js` — contract and regression coverage expanded to 163 checks — lead.
- `scripts/test-antidetect-profile-features.js` (new) — real-Electron end-to-end engine harness: 34 checks for unique seeds, all edit fields, GPU rejection, proxy import, encrypted credentials, clone, cookies and delete — lead.
- `scripts/qa-antidetect-browser-visual.js` — added menu/edit/proxy interactions and fresh menu/edit/dialog screenshots — lead.
- `screenshots/after/antidetect_profile-menu_after_populated.png`, `antidetect_edit-modal_after_populated.png`, `antidetect_edit-modal-lower_after_populated.png` (new) — final visual evidence — lead.
- `src/app/assets/js/antidetect.js` / `src/app/assets/css/antidetect.css` — Open browser dialog now defaults to an IP check and exposes one-click IP and DNS-leak presets — lead.

### ROUND 18B — Create Video tabs and Autopilot button contrast (2026-11-29)
- User reported Upload audio, Avatar video, JSON input and step-two Voice & audio / Visual motion / Subtitle render panels were blank; Analyze channel / View channel / Add channel labels were unreadable.
- Root cause: a malformed `<div                            </div>` introduced with the Video title field caused later mode groups and wizard panes to nest under hidden ancestors. Deleted the single bad line; all handlers, IDs and payload fields preserved.
- Scoped `#ap2-root .ah-btn-primary` rules in `autopilot-home.css` now use lime text on graphite for all primary Autopilot actions, including the three reported buttons; contrast improved from 1.04:1 to 15.85:1.
- Added `scripts/test-create-video-tabs-ui.js` (10 static checks) and `scripts/qa-create-video-tabs-visual.js` (real-Electron before/after screenshots and DOM/contrast assertions). Captured 28 PNGs plus evidence JSONs; reviewer found no P0/P1 and logged one pre-existing P2 as UI-133 backlog.
- Final gate — syntax 119 JS files / 0 failures; 15 static suites PASS; 8 Electron harnesses PASS; no `.exe` build.
### ROUND 19 — Compact profile rows
- `src/app/assets/js/antidetect.js` — profile cards became `.ad-profile-row` table rows; four-column header (Name, State, Proxy / location, Actions); fingerprint, last-used and extension count moved into a compact sub-detail line; table header hides on empty/error states — lead.
- `src/app/assets/css/antidetect.css` — scoped `--ad-row-cols` grid, row separators instead of card borders, compact Run button, desktop action trimming, two-column stacked rows at 768/375 and 44px touch targets — lead.
- `scripts/test-antidetect-browser.js` — added row-layout and table-header assertions; final static result 166 PASS / 0 FAIL — lead.
- `scripts/qa-antidetect-browser-visual.js` — recaptured 1440/768/375 populated and empty states, menu and dialogs after the row-layout change — lead.

### ROUND 21 — Three proxy profiles + Playwright control
- `src/engine/antidetectEngine.js` — createProfile accepts country/city/languageMode/timezoneMode; state() exposes opt-in CDP descriptor; app-level `login` handler supplies encrypted HTTP proxy credentials; proxyRules assign HTTP proxies to both http and https URL schemes — engine-dev + lead.
- `main.js` — opt-in `VIDPULSE_ANTIDETECT_DEBUG_PORT` switch bound to 127.0.0.1; normal launches expose no debugging port — engine-dev.
- `src/app/assets/js/antidetect.js` / `src/app/assets/css/antidetect.css` — Quick setup modal creates profiles in pasted proxy order with distinct fingerprints; Test proxy action and extra IP/DNS/fingerprint presets added — lead.
- `scripts/setup-antidetect-proxy-profiles.js` (new) — creates the three real profiles in the app's actual userData root without embedding credentials — lead.
- `scripts/qa-antidetect-proxy-setup.js` (new) — real-Electron encryption/metadata harness plus HTTP and SOCKS5 protocol reachability checks via curl — qa-dev + lead.
- `scripts/qa-antidetect-real-proxy-playwright.js` (new) — Playwright/CDP harness for one-click ordered setup, unique identities, live IP checks on two services, DNS pages and profile control — lead.
- `scripts/test-antidetect-browser.js` — added quick-setup, debug-port, app-login and http+https proxyRules assertions; final 184 PASS / 0 FAIL — lead.
- `CONTRACT.md` — documented new create fields, opt-in CDP workflow and the authenticated-SOCKS5 browser limitation — lead.

### ROUND 19B — Autopilot focused workspaces (2026-11-29)
- User reported that Saved channels -> View channel still exposed Visual Sources, Open workspace stacked every legacy panel together, and Add Variety remained after that workflow became Analyze channel.
- Removed only the Visual Sources card and Variety UI entry (tab, panel, script load, KEYS key, workspace tile); Template Library, Create video and all stored channel/idea/research data remain intact.
- Replaced the blanket `display:block !important` legacy rule with active-only visibility, so Research, Video Ideas and every other workspace show exactly one focused panel. Added sticky back affordance, 'Channel workspace' context chip and scoped accent polish.
- Added static and Electron workspace harnesses, updated stale Variety UI contracts, and restored a labeled reconstructed baseline after the original before folder was overwritten. 15 before + 15 after PNGs at 1440/768/375; reviewer no P0/P1. The pre-existing clipped Source URL (UI-166) was later fixed and verified by the final A–Z audit.
- Final gate — syntax 126 JS files / 0 failures; 17 static suites PASS; 11 Electron harnesses PASS; no `.exe` build.

## ROUND 22 — Tools Hub Image Generator
No files changed yet. State files and additive IPC contract frozen before build; builder edits will be logged here.

## ROUND 23 — Integration wiring
- `src/engine/shotTemplateEngine.js` (new) — deterministic per-scene resolver for all 8 categories, long-form scene merging and stock-video source capping; category labels and base/variant data come from the 2,050-template catalogue.
- `src/engine/localPipelineWorker.js` — applies pacing then per-scene templates after planning, writes per-scene IDs/direction/motion/film look into prompts and `project.json`, preserves original narration, caps canonical `stock_videos` after 25 minutes, and preserves windowed avatar timing through `cleanAvatar()` on resume.
- `src/app/js/desktop-adapter.js` — real desktop generate override now forwards `shot_templates_enabled`, `shot_direction` and all three long-form keys; stock-video-only long-form jobs get a clear validation message.
- `src/app/assets/js/ap-home.js` — Analyze advanced setup now has four multi-select Create Video sources; View channel template gallery is preview-only with a real 2,050 count and an enable switch; channel presenter avatar can be added, enabled, disabled and removed; handoff restores source selection, template state and saved avatar.
- `src/app/assets/js/shot-template-ui.js` / `src/app/assets/css/shot-template-ui.css` — shared preview-only mode, catalogue count and no `Use`/`Selected` controls while keeping the old picker mode for callers that still need it.
- `src/app/assets/css/autopilot-home.css` — checkbox-source grid, switch, count line, presenter avatar card and 44px mobile targets.
- `src/app/assets/js/dashboard.js` / `src/app/index.html` — Create Video long-form pacing card is hidden until estimated length exceeds 25 minutes; shot-template section shows catalogue count and “auto per scene” summary with no manual pick buttons.
- `src/engine/autopilotEngine.js` — canonical visual values and legacy normalization; channel avatar fields and template flag persist; `run-start` queues image source, template flag and avatar defaults.
- `main.js` / `preload.js` — additive `avatar-save-channel` IPC with safe extension/path handling and `saveChannelAvatar` bridge.
- `src/app/assets/js/avatars.js` / `src/engine/ffmpegRenderer.js` — saved choice restored on later sessions; channel avatars render as 4-second windows at 0:00, 0:40, 1:20; video-only overlay with scene narration audio; own-avatar-video stays continuous.
- Harnesses — new `scripts/test-round23-wiring.js` (16 checks) and `scripts/qa-round23-wiring.js` (12 screenshots at 1440/768/375); `scripts/qa-shot-template-ui.js` updated to the auto/count contract (18/18); `scripts/test-shot-templates.js` rewritten for per-scene direction (19/19); stale visual-source and short-title assertions repaired.
- Final verification — 9 bugs found and fixed, 9 verified; before/after screenshots reviewed at 1440/768/375; no `.exe` build.

## ROUND 22 final changes (Image Generator)
- Added the Creator Tools **Image Generator**: `src/app/index.html` view/card/routing, `src/app/assets/js/tools.js` card and keyboard activation, new `src/app/assets/js/image-generator.js` and `src/app/assets/css/image-generator.css`.
- Added additive batch image IPC in `main.js` and `preload.js` reusing `FlowImageEngine.generate()`; no existing handler, payload, tab or stored data changed. Outputs go to `%USERPROFILE%\Videos\VidPulse\Images`.
- Added `scripts/qa-image-generator-visual.js`, `scripts/test-image-generator-ipc.js` and `scripts/qa-flow-real-generate.js`; captured 3 before and 14 after screenshots in `screenshots/{before,after}/image-generator/`.
- Fixed all 18 actionable reviewer findings (CSS/HTML/IPC/harness) and documented the two inherent limitations (stubbed harness boundary; controlled-render baseline).
- Real connected Google Flow account generated and verified three PNGs: `real_1795949082312_1.png`, `_2.png`, `_3.png` in `C:\Users\shabb\Videos\VidPulse\Images\`.
- Gate: syntax 139/139; new suites 22/22 and 45/45; 10/13 + 5/5 Electron harnesses green. The red static/Electron suites belong to the concurrent ROUND 24 stock-key/visual-source workstream and reference no Round 22 file. No `.exe` build.

## ROUND 25 final changes (Anti-detect Chromium shell)
- Replaced the bare profile BrowserWindow with a Chromium-style chrome shell: tab strip, back/forward/reload, editable address bar, profile/proxy/location chips, and per-profile Windows AppUserModelID so each profile has its own taskbar button.
- Fixed persisted Running state: startup reconciliation resets stale open/running statuses; rows now show Opened while a browser is live and Run when closed, with Focus/Close actions and a proxy chip that never prints credentials.
- Added a real New Tab page (`antidetect-newtab.html/.css/.js`) with http(s)-only address/search entry, loaded through an allowlisted local `file://` path; fixed Windows drive-case blocking.
- Added an in-browser Extensions manager (`antidetect-extensions.html/.css/.js`, `antidetectExtensionPreload.js`, `ad-extension-command`/`ad-extension-state`) with Add unpacked extension (native folder picker or explicit path), list and Remove, path containment, and persistence under each profile. Frozen 13 antidetect channels unchanged.
- Added harnesses `qa-antidetect-chrome-taskbar.js`, `qa-antidetect-chrome-features.js`, `qa-antidetect-chrome-visual.js` and `qa-antidetect-features-visual.js`; evidence in `screenshots/after/antidetect-*.png`.
- Gate: syntax 146 JS files / 0 failures; anti-detect static 259/0, profile features 52/0, taskbar 40/0, chrome features 57/0, Playwright real profiles 36/0. No `.exe` build.

## ROUND 24 — keyless visual sources (complete)
- `src/engine/keylessMediaEngine.js` (new): keyless HTTPS media engine. Bing via the existing scraper + Google Images HTML parse with a labelled stock fallback; Wikimedia Commons / NASA photos; Wikimedia Commons / Archive.org videos; provider-preference persistence, search cache, scene assets and host allow-list. No keys, cookies, tokens or browser automation.
- `src/engine/stockMediaEngine.js`: replaced the key-based Pexels/Pixabay implementation with a thin keyless facade (`search`, `fetchSceneAssets`, `download`, `get/saveProviderPrefs`). Existing key files are ignored, not deleted.
- `main.js`: removed `stock-media-keys-get/save` IPC; added `visual-provider-prefs-get/save`; `media-search` web branch now uses the keyless provider prefs and returns `warning`/`providers`.
- `preload.js`: removed `stockMediaKeysGet/Save`; added `visualProviderPrefsGet/Save`.
- `src/app/index.html`: rewrote the five Visual source descriptions; added `#web-image-providers` switches and live status; replaced Settings "Stock media keys" with the keyless `#visual-sources-settings` card; settings hook now calls `VisualSourcesUI`.
- `src/app/assets/js/dashboard.js`: replaced `#stock-key-status` with provider-switch logic (parallel-capable, both-off warning, persisted choices); replaced `StockKeysUI` with `VisualSourcesUI`.
- `src/app/assets/css/theme-v2.css`: scoped provider-switch styling, 14px status, focus rings, reduced motion and aligned ≤520px rows.
- `src/app/assets/js/ap-home.js`, `ap-variety.js`, `src/engine/autopilotEngine.js`: one five-source list with identical names, Title Case labels, legacy/inherit values normalized to `web`, unused `home-visual` dispatcher removed.
- `src/app/assets/css/autopilot-home.css`: styled the previously unstyled source grid; 150px min tiles so all five fit one row on desktop.
- `scripts/test-stock-media.js` rewritten as a 16-check keyless full-path harness; stale key/visual-mode assertions repaired in `test-settings-accounts-ui.js`, `test-autopilot-ui.js`, `test-autopilot-variety.js`, `test-autopilot-workspaces-ui.js`, `qa-settings-accounts-visual.js`.
- New `scripts/qa-round24-media-sources.js` (15 Electron checks + 15 PNGs with both-on/both-off states) and `scripts/qa-round24-live-media.js` (live keyless provider smoke test).
- State ledgers updated; 9 before + 15 after PNGs in `screenshots/{before,after}/round24-media/`. No `.exe` build.

## ROUND 23 UI polish closure (visual-only, 2026-11-29)
- `src/app/assets/js/antigravity.js` — Connected Accounts uses `ca-page-head` + `ca-account-grid`; model routing and voice providers are inside a closed `ca-advanced` disclosure; descriptions shortened; all IDs, handlers, account actions and status regions preserved — builder-accounts.
- `src/app/assets/css/settings-accounts.css` — appended scoped ROUND 23 styling: dark 44px/14px `#video-title-input` with 8px radius and lime focus, compact Connected Accounts cards/rows/disclosure, mobile switch fix, and a flattened three-field Video Quality grid (2-up Resolution/FPS at 375) — builder-css.
- `scripts/qa-round23-ui-polish-visual.js` (new) — real-Electron before/after evidence harness with `VP_BASELINE_ROUND23_BROKEN` reconstruction guard; final post-audit after run 120 PASS / 0 FAIL — verification-qa.
- `scripts/test-round23-ui-polish-ui.js` (new) — static contract harness; 52 PASS / 0 FAIL — verification-qa.
- `screenshots/before/round23-ui-polish/` — labeled reconstructed baseline preserving true original metrics and four genuine supplements — verification-qa.
- `screenshots/after/round23-ui-polish/` — 16 final PNGs + 1 evidence JSON at 1440/768/375 including details-open and focus states — verification-qa.
- `UI_ISSUES.md` / `UI_CHANGES.md` / `UI_PLAN.md` / `LOOP_LOG.md` — Round 23 UI closure; UI-187..UI-209, UI-221 and pre-existing UI-133 verified, zero open; UI-221 renumbered from colliding UI-210 — lead.
- Final gate at original closure — syntax 147 files / 0 failures; 20 static suites PASS / 0 FAIL; `test-antidetect-profile-features.js` passes under Electron 52/0; Round 23 visual 117/0, wiring 9/0, shot-template UI 18/0, Settings/Connect visual PASS. The inherited `qa-autopilot-home-interactions.js` 18/4 and `qa-autopilot-home-visual.js` missing-stub failures were later fixed by the final A–Z audit (24/0 and PASS). No `.exe` build.

## ROUND 26 — extension import/export fixes (lead + engine-dev + ui-dev + qa-dev)
- `main.js`: native pickers for `add`, `import-zip` and `export`; error/busy state pushed on every completion; cancellations return `E_CANCELLED` without leaving the UI locked.
- `src/engine/antidetectEngine.js`: `import-zip` and `export` actions; staged install with backup/rollback; safe ZIP extraction and writing; containment and symlink guards; safe `error` field on all failures; manager-open failure propagation.
- `src/app/assets/antidetect-extensions.html`, `css/antidetect-extensions.css`, `js/antidetect-extensions.js`: `#ad-ext-import-zip` and per-card `.ad-ext-export`; resilient result/state convergence; 30s busy timeout; responsive 44px header controls.
- `src/app/assets/js/antidetect-newtab.js` and `js/antidetect-browser.js`: explicit non-http(s) scheme rejection plus `new URL()` validation on both address entry points.
- `package.json` / `package-lock.json`: promoted `yauzl` and `archiver` to runtime dependencies so packaged builds keep ZIP import/export.
- `scripts/test-antidetect-browser.js`: 42 new static checks including real-fixture wiring, URL validation, rollback and frozen-channel proofs. `scripts/qa-antidetect-extension-import-export.js` (new, 740 lines): 78 real-Electron checks against the user's folders. `scripts/qa-antidetect-real-proxy-playwright.js`: upstream 429 handled without weakening IP verification.
- Fresh `screenshots/after/antidetect-new-tab.png` and `antidetect-extension-manager-window.png` reviewed; no `.exe` build.

## FINAL A–Z bug audit (2026-11-29)
- Product/functional — fixed preview aria-label duplication, full-catalogue template search, tab roles, stale static avatar copy, removed selection counter, non-idempotent long-form pacing, stale/custom-prompt handoff events, missing explicit template enable, AI-image prompt event, and a P1 focus-loss regression introduced by the search fix.
- Inherited UI backlog — closed UI-148, UI-156, UI-157, UI-161, UI-166 and UI-219 with scoped CSS only; no IDs, handlers or IPC contracts changed.
- Harness/evidence — fixed ROUND 24 per-viewport false passes, stale provider-status waits, real userData pollution, dead window restore, silent baseline overwrite, missing reconstruction flags, unawaited fixture writes, hidden-field tautologies, stale preview-only interaction assertions, missing IPC stubs, scroller/hover false positives, five-source coverage and mobile CSS block selection.
- Documentation — corrected the 16-PNG-plus-JSON count, GAP-403/404 wording, UI-210/UI-221 ID range, `home + 11` tool count, five canonical visual sources and all final harness counts.
- Final gate — syntax 150 JS files / 0 failures; `test-round23-ui-polish-ui.js` 52/0, `test-round23-wiring.js` 16/0, `test-shot-templates.js` 19/0, `qa-round23-ui-polish-visual.js` 120/0, `qa-autopilot-home-interactions.js` 24/0, `qa-create-video-tabs-visual.js` 17/0, `qa-shot-template-ui.js` 18/0, `qa-round24-media-sources.js` 27/0, `test-antidetect-profile-features.js` 52/0; settings/workspaces/home visual PASS. No `.exe` build.


## ROUND 27 — keyless Google Vids, locks and previews
- `src/engine/gvidsStockEngine.js` + `gvids-stock-config.json` (new) — keyless Picker v2 search for images/videos/GIFs ported from the user-tested videosprint project; no cookies, keys or sign-in; xtoken refreshed from Google's 400 reply.
- `src/engine/keylessMediaEngine.js` — three provider groups (web, stock photos, stock footage), parallel provider calls with warnings, redirect-safe downloads, four candidate visuals per scene, legacy preference migration.
- `src/engine/stockMediaEngine.js`, `main.js`, `preload.js` — keyless facade, failure-aware `media-search`, character-portrait IPC with real file extensions, preset thumbnails preserved.
- `src/engine/localPipelineWorker.js`, `autopilotEngine.js`, `flowImageEngine.js` — saved switches reach generation, legacy stock aliases, style lock on/off for images and videos, character-lock prompt + portrait attach, auto-start-safe generate call.
- `src/app/index.html`, `dashboard.js`, `theme-v2.css` — per-source nested provider chips, compact default-on "4 visuals per" badge, Visual style lock and Character lock controls, portrait placeholder.
- `src/app/assets/js/ai-images.js`, `src/engine/imagePresets.js` — built-in presets via IPC with real preview images; lock state persisted and sent in payload; Flow session re-checked before start.
- `ota/image-studio-patch.js`, `bootstrap.js` — auto-start when the Flow account is connected; manual Start Rendering kept as fallback.
- `src/app/assets/img/styles/*.png` (new) — eight real style previews (six generated for this round, two from the user's existing generated visuals).
- Harnesses: new `test-round26-locks.js` (35/35); rewritten `test-stock-media.js` (21/21); updated `qa-round24-media-sources.js` (27/0), `qa-round24-live-media.js`, `qa-round23-wiring.js`, `qa-settings-accounts-visual.js`, `test-round23-wiring.js`; stale key wording fixed in `editor-desktop.js`.

## ROUND 28B — Flow lock correctness and pacing control
- `src/app/index.html`, `src/app/assets/css/theme-v2.css`, `src/app/assets/js/dashboard.js` — "4 visuals per" is now a real `aria-pressed` button with hover/focus states, persisted on/off state, restored summary text and payload updates.
- `src/engine/imagePresets.js`, `src/app/assets/js/ai-images.js`, `src/app/assets/img/styles/*.png` — all 11 non-Adaptive styles now have real preview images generated by the user's connected Google Flow account; Comic direction strengthened to ink outlines + halftone.
- `src/engine/flowImageEngine.js` — enables Flow's `#ccToggle`, uploads the portrait to the Character 01 Reference Portrait input via CDP objectId, and appends the style instruction into prompt text so Flow's style lock is not the only carrier.
- New harnesses `qa-round28-flow-styles.js`, `qa-round28-collect-flow-styles.js`, `qa-flow-character-dom.js`, `qa-flow-character-debug.js`, `qa-flow-character-lock-apply.js`, `make-round28-contact-sheet.py` and `test-round28-lock-matrix.js`; updated lock, wiring and visual harnesses.
- Evidence: `screenshots/after/round28-flow-styles/` — 22 character-locked style visuals, contact sheet, lock matrix, Flow DOM/apply evidence and JSON manifests. No `.exe` build.

### ROUND 29 state + ROUND 28 closure (lead, 2026-11-29 22:40)
- `PLAN.md`, `CONTRACT.md`, `BUGS.md`, `LOOP_LOG.md` — ROUND 29 intake, 10-row task graph, frozen queue/Groq/GPU/key/UI contract and bug ledger BUG-550..558 opened before builders started; ROUND 29 bug IDs renumbered to avoid the closed ROUND 28B BUG-541..549 range.
- `scripts/qa-round28-flow-styles.js` — a failed live run now writes `evidence-partial-*.json` instead of replacing the canonical full-run evidence.
- `screenshots/after/round28-flow-styles/evidence.json` — canonical 11-style/22-image evidence reconstructed from the real Flow run 1795972043711 after a transient Gemini failure; `test-round28-lock-matrix.js` 10/0.
- `scripts/close-round28-ledger.js`, `scripts/renumber-round29-bugs.js` (new one-off ledger utilities) — closed UI-231..271 (UI-250 deferred by design), logged BUG-558 for the contaminated before-screenshot folder and fixed bug-ID collisions.

### ROUND 29 build + fix ledger (2026-11-29 23:xx)
- `src/engine/jobQueue.js` (builder-queue, lead fix) — added the single `preparing` lane: render-stage-gated overlap, separate stop slots, persistence/restart recovery and a `FfmpegRenderer.resetStop()` call when a stopped render finishes so a Retry is not stopped again.
- `src/engine/groqCaptionEngine.js` (new, builder-caption, lead fix) — Groq `whisper-large-v3` word-level STT with verbose_json, word granularities, 45s timeout, 24MB upload ladder, >1h 48k mono chunking (≤4 workers, probed offsets), one 2s-backoff retry, auto language left unspecified, monotonic chunk progress and key only in the Authorization header.
- `src/engine/sttAligner.js` — Groq first when a saved key exists, with silent-but-logged fallback to bundled whisper.cpp; language, offsets, word source and pause/cancel behaviour preserved.
- `src/engine/groqKeyStore.js` (new), `main.js`, `preload.js` (builder-backend, lead fix) — encrypted-at-rest key with `safeStorage`, masked status IPC, fail-closed storage, validation, `groqKeyStatus()/groqKeySave()` bridge and honest IPC comment; no raw key returned to the renderer.
- `src/engine/videoSettings.js`, `src/app/assets/js/video-settings.js` — `gpuEnabled` boolean persisted and loaded with legacy-safe default true; GPU switch stays inside the existing VideoQuality save path.
- `src/utils/hardware.js`, `src/engine/ffmpegRenderer.js` (builder-gpu, lead fix) — `hardwarePolicy()` labels GPU on/off/unavailable, strict boolean coercion, GPU encoder preference when on, forced libx264 when off, 50% x264 threads when a GPU is used, 100% split across concurrent CPU-only encodes, `resetStop()` and untouched encoder-args/markEncoderBroken contracts.
- `src/app/index.html`, `src/app/assets/js/antigravity.js`, `src/app/assets/css/settings-accounts.css` (builder-ui1, lead fix) — removed the entire Settings Visual sources card on user clarification, smaller scoped Video Quality heading, compact GPU switch row/hint, fourth Connect Accounts card with masked Groq key status, top-bar GPU pill element and `job-gpu-status.css` link.
- `src/app/assets/js/desktop-adapter.js`, `src/app/assets/css/job-gpu-status.css` (new) (builder-ui2) — top-bar GPU pill and per-job GPU badges from `hardwarePolicy` semantics, refreshed on render and after Settings save.
- `src/app/assets/js/dashboard.js` — Visual sources runtime status copy no longer mentions API keys; with the card removed this path is inert in Settings.
- New harnesses `scripts/test-round29-queue-overlap.js` 27/0, `scripts/test-round29-groq-captions.js` 35/0, `scripts/test-round29-gpu-policy.js` 18/0, `scripts/test-round29-ui-contract.js` 27/0, `scripts/qa-round29-status-ui.js` 18/0; updated `test-settings-accounts-ui.js` 41/0, `test-round23-ui-polish-ui.js` 52/0, `test-video-settings.js`, `qa-settings-accounts-visual.js`, `qa-round23-ui-polish-visual.js` 120/0 and offline-network harness stubs.
- Evidence: `screenshots/after/round29-status/` three viewports + JSON; `screenshots/after/round23-ui-polish/` 120/0 after with documented new height targets for the added GPU/Groq controls; `screenshots/after/settings_*after*` and `connect-accounts-*after*` refreshed.

### ROUND 27B — real Google Chrome profiles (2026-11-29 23:xx)
- `src/engine/chromeLauncher.js` (new) — discovers installed Google Chrome, reserves a loopback CDP port, builds a local authenticated HTTP/SOCKS5 proxy bridge when credentials exist, launches one real `chrome.exe` per profile with its own `--user-data-dir`, assigns a per-window Windows AppUserModelID, opens native `chrome://extensions`, and provides focus/close/navigate helpers.
- `src/engine/antidetectEngine.js` — `openProfile()` now owns a real Chrome record instead of an Electron shell; extensions are loaded/unloaded through CDP `Extensions.loadUnpacked` / `Extensions.uninstall`, cookies through `Storage.getCookies` / `Storage.setCookies`, and extension management through a native Chrome tab.
- `main.js` — removed `createExtensionManagerWindow`, `adExtensionWindows`, `adExtensionDispatch`, `setExtensionDispatcher`, `openExtensionManager` and the `ad-extension-command` IPC handler so the old custom extension manager cannot open.
- `src/app/assets/js/antidetect.js`, `src/app/index.html` — visible wording now says Chrome Profiles, hints explain real Chrome/native extensions, and cookie controls require the Chrome profile to be open.
- `scripts/qa-antidetect-real-proxy-playwright.js` — rewritten from Electron-page discovery to real Chrome PID/CDP discovery; verifies isolated profile dir, loopback proxy argument, no credentials in the command line, real CDP page, live IP and close state; now **64 PASS / 0 FAIL**.
- `scripts/qa-antidetect-chrome-profiles.js`, `qa-antidetect-chrome-taskbar.js`, `qa-antidetect-chrome-features.js`, `qa-antidetect-extension-import-export.js`, `test-antidetect-browser.js`, `test-antidetect-profile-features.js` — migrated to the real-Chrome architecture and frozen 13-channel contract.
- `scripts/qa-antidetect-proxy-setup.js` — ipinfo.io 429 rate limits are reported honestly as “transport reached” instead of false proxy failures; **32 PASS / 0 FAIL**.
- `scripts/test-round29-queue-overlap.js`, `scripts/test-round29-groq-captions.js` — harness contracts repaired for the real `FfmpegRenderer.resetStop()` and safeStorage-derived Groq key store; **27/0** and **35/0**.
- Per the user's latest instruction, the second extension fixture is now `E:/MAIN/Extensions/Account Warmup Engine`; `netcapture-pro` and `NetCapture Pro` no longer appear in scripts/source. Extension adding was accepted and no further add tests were run after that confirmation.
- Final gate: syntax 173 JS files / 0 failures; all 26 plain-Node suites PASS / 0 FAIL; `test-antidetect-profile-features.js` 55/0, `qa-antidetect-chrome-profiles.js` 55/0, `qa-antidetect-chrome-taskbar.js` 34/0, `qa-antidetect-chrome-features.js` 12/0, proxy setup 32/0, real-proxy/Chrome CDP 64/0, offline-network and autopilot-flow PASS; previously reviewed native extensions and two-taskbar screenshots remain valid. No `.exe` build.

## ROUND 29C — exact visual-source download proof
- `src/engine/keylessMediaEngine.js` — added safe Bing proxy downloads with `sourceUrl`, allow-listed `en.wikipedia.org` / Wikimedia hosts, bounded 429 retry, a Commons route ladder, derived 480p Commons video transcodes with HEAD probes, Archive ranged reachability probes, global smallest-file sorting, larger candidate pool and a 60s video download timeout.
- `src/engine/commons-fallback-media.json` (new) — verified Commons CDN photo/video URLs used only when every anonymous Commons search API is rate-limited; the degraded state is surfaced as a warning, never presented as a live search result.
- `scripts/qa-round29-live-downloads.js` (new) — real no-stub proof of 4 Bing + 4 Google web images, 4 Google Vids + 4 Commons + 4 NASA photos, and 2 Google Vids + 2 Commons + 2 Archive clips. Validates file magic bytes, writes per-provider timings/warnings/saved paths, and writes failed runs to `evidence-partial-<timestamp>.json` so canonical evidence is never overwritten.
- `scripts/make-round29-download-sheet.py` (new) — builds a 20-image contact sheet from the downloaded evidence.
- `scripts/test-stock-media.js` — expanded from 21 to 29 checks: Bing proxy/sourceUrl, Commons gateway photos/videos, verified fallback, 429 retry, Archive reachability/size selection, 60s video timeout, canonical-evidence protection and the updated degradation contract.
- `scripts/test-offline-network.js`, `scripts/test-autopilot-flow.js` — added missing Character lock, video settings and visual provider preference stubs; preset thumbnails are preserved.
- Evidence: `screenshots/after/round29-live-downloads/` with `evidence.json`, 26 real media files and `contact-sheet.png`. Final download proof: 8/8 jobs, 26/26 files. No `.exe` build.

### ROUND 30 — fresh A–Z audit of every ROUND 29 edit (2026-11-29 23:55)
- Four new read-only auditors re-checked backend/pipeline, UI/CSS, harness/ledger integrity and live Groq/GPU paths; 23 findings were logged as BUG-621..643 and all are closed in `[x] bug found → issue explained → fixed → verified` form in `BUGS.md`.
- Pipeline: `shouldAbort` now flows from `jobQueue.checkStop()` through `LocalPipelineWorker` into `SttAligner.groqWords()` and the Groq engine; untimed scenes fail honestly when whisper.cpp is absent; libx264 fallback restores full CPU threads if a GPU encoder breaks mid-render; normal (<1h) Groq requests report progress.
- UI: removed inline GPU pill appearance so all three states render; fixed mobile/tablet switch targets; Enter-key save uses the public wrapper; `get-system-info` awaits the encoder probe; dead `VisualSourcesUI` code/CSS removed; Groq copy corrected.
- Groq key: added `src/engine/groqKeyProbe.js`, `groq-key-test` IPC, `groqKeyTest()` bridge and a Test key button. Live verification against the user's saved key: `LIVE_KEY_STATUS {"configured":true,"masked":"****Ypa4"}`, `LIVE_KEY_TEST {"ok":true,"status":"ok"}` — no raw key printed or logged. Clear-key now verifies removal actually happened.
- GPU verification: new `scripts/qa-round29-gpu-toggle.js` exercises switch → saved payload → pill → Active Jobs badge for GPU on, GPU off and GPU unavailable: 11/0 with zero console errors.
- Harness/ledger: added a before-phase opt-in guard to `qa-visuals-motion-visual.js`, reconciled stale counts, replaced tautological/weak assertions with DOM/module/runtime checks, strengthened the no-product-write check, logged ROUND 29/30 UI findings, and renumbered audit bug IDs away from concurrent workstream IDs.
- Final gate: syntax 184 JS files / 0 failures; static 27/0, 35/0, 18/0, 28/0, 41/0, 52/0, 19/0, 16/0, 29/0, 41/0 plus video-settings PASS; Electron 18/0, 11/0, 120/0, 36/0, 17/0, 18/0, 12/0, 24/0, workspaces visual PASS, visuals-motion 15 states / 0 console errors, settings visual PASS, offline-network PASS, anti-detect 55/0; live Groq key PASS. Zero open bugs; no `.exe` build.

### ROUND 31 — chosen output aspect ratio enforced end to end (2026-11-30)
- `src/engine/keylessMediaEngine.js` — added strict 16:9 selection with `probe_url` image-byte dimension probing, over-fetching, skipped-asset warnings, ratio-aware Bing proxy sizing, and a shared async rank/filter used by web and stock search.
- `src/engine/gvidsStockEngine.js` — Picker image sizes are chosen to match the requested frame; Picker video results carry `aspect_ratio_guaranteed`; non-16:9 frames are no longer incorrectly gated.
- `src/engine/commons-fallback-media.json` — replaced all four non-16:9 fallback photos with five verified 960×540 Wikimedia Commons files.
- `src/app/assets/js/ap-home.js` + `src/app/assets/css/autopilot-home.css` — added channel-level output-format default, detail chips and Create Video ratio restoration; `src/engine/autopilotEngine.js` and `autopilotStore.js` now persist and normalize the field.
- `main.js` and `src/app/assets/js/desktop-adapter.js` — normalize the IPC ratio and preserve it through the hidden input, Dashboard state and desktop job payload.
- `scripts/test-round31-aspect-ratio.js` (new, 10/0) and `scripts/qa-round31-aspect-ratio.js` (new, 10/0) — static contract, real byte parsing, stubbed provider behavior, real Electron handoff and payload proof. Three older Electron harnesses gained the missing startup IPC stubs.
- Gate: syntax 184 JS files / 0 failures; core static suites all PASS; Electron offline/flow/home/workspaces/shot-templates/pacing/media-sources/settings/tabs/YouTube PASS; live no-stub 16:9 probe returned only matching or probe-checked assets. Ten findings BUG-655..BUG-664 are closed; no `.exe` build.

### ROUND 27C — direct Run, default leak pages, profile folder export/import/change
- `src/app/assets/js/antidetect.js` — removed the Open browser modal, Starting URL field and preset buttons; Run now calls the engine with no URL, opens directly, and Test proxy keeps its explicit JSON endpoint. Added Import profile and Export profile ZIP actions and adapted the storage hint/toasts.
- `src/engine/antidetectEngine.js` — added `DEFAULT_PROFILE_URLS` (exactly one tab: `https://browserleaks.com/ip`, per user correction), `normalizeOpenUrls()`, storage-root detection, non-overwriting merge copy, specific-profile import from folder/root/ZIP, and full-profile ZIP export/import with safe extraction and unique seeds/IDs.
- `src/engine/chromeLauncher.js` — opens the first diagnostic page at startup and creates the remaining diagnostic tabs through CDP `Target.createTarget`; explicit harness URLs still work.
- `preload.js` — `antidetectStoragePick(payload)` now forwards the requested `root`/`import-profile`/`export-profile` mode instead of always sending `{copyExisting:true}`; the frozen 13-channel contract is unchanged.
- `scripts/qa-antidetect-profile-folders.js` (new) — 49/0 proof of fresh-install adoption, copy-not-move, merge without overwrite, folder import, ZIP export, ZIP import, full data preservation and default Run URLs.
- `scripts/test-antidetect-browser.js` 282/0 and `scripts/qa-antidetect-browser-visual.js` PASS — assert no prompt, default leak pages, direct Run, import/export modes and visible desktop/mobile buttons.
- Gate: syntax 184 JS files / 0 failures; all 26 plain-Node suites PASS / 0 FAIL; Chrome profile/taskbar/features 55/0, 34/0, 12/0, folder harness 49/0, proxy setup 32/0, real-proxy/CDP 64/0, offline/autopilot PASS; visual screenshots reviewed at 1440/768/375. Extension-add tests were not re-run per the user's instruction. No `.exe` build.

### ROUND 32 — installed-app Gmail OAuth client JSON (complete pending user's new account)
- `WIRING_MAP.md` — traced the real installed-app failure path, storage-root rules, missing save-client bridge, and the fixed target wiring. No account data was read.
- `GAPS.md` — added GAP-440/441/442 and closed all three after verification.
- `CONTRACT.md` — added the additive `youtube-save-client` / `youtubeSaveClient` contract, storage unchanged rule, `enabled` semantics, Connect Accounts behavior, and backward-compatible inline `clientJson` fallback.
- `PLAN.md` — added the ROUND 32 task graph, file ownership, assumptions, local gate, and the explicit user-confirmation gate before live account testing.
- `preload.js` — exposed `youtubeSaveClient(payload)` on the existing YouTube Publishing bridge.
- `main.js` — added the `youtube-save-client` IPC handler delegating to `youtubePublishEngine.saveOAuthClient()` via the existing `r9Call`/`r9Ok` helpers; no storage shape changed.
- `src/app/assets/js/antigravity.js` — added status-aware Gmail connect flow, `#ag-ytc-client-json` setup modal, `startYouTubeSignInFromClient()`, shared `_startYouTubeSignIn()` / `_showYouTubeCodeModal()`, single-start guard, guarded rejection reasons, `started.authUrl`/`state` validation, and an event-listener consent link so the auth URL cannot break the HTML attribute.
- `scripts/test-youtube-oauth-client.js` (new) — 14 static/engine checks for the bridge, handler, contract, UI methods, no other-profile path, invalid client, encrypted save, enabled status and consent URL.
- `scripts/qa-youtube-oauth-client.js` (new) — 33 real-Electron checks from the Connect Accounts entry point: empty/invalid/valid client, save IPC payload, encrypted file, bridged status, consent URL, exact `openExternal` URL, no secret in console, no handler errors, PNG magic validation and 1440/768/375 screenshots.
- `screenshots/after/youtube-oauth-client-r32/` — four validated PNGs plus `evidence.json`; no `E:\MAIN\YT Automate Work` data included.
- `BUGS.md` — BUG-665/666 verified after the fresh-review fixes; zero open ROUND 32 bugs.

### ROUND 33 — Edit profile A–Z persistence, unique identity and GPU company audit
- `src/engine/antidetectEngine.js` — `GPU_TABLE` now uses plain same-company vendors (`NVIDIA`/`AMD`/`Intel`); added `gpuCompany()` and `migrateFingerprintGpu()` with atomic persistence across list/detail/update/clone/open; `generateFingerprint()` and `applyFingerprintOverrides()` enforce same-company pairs; `createProfile()`/`updateProfile()`/`profileDetail()` now round-trip `countryMode`; geolocation accepts null/empty clears and enforces latitude/longitude/accuracy ranges.
- `src/engine/antidetectPreload.js` — WebGL fallback changed from `Google Inc. (Intel)` to the coherent `Intel` + Intel UHD 630 ANGLE pair.
- `src/app/assets/js/antidetect.js` — `GPU_PAIRS` matches the engine table in vendor strings and order; legacy saved vendors map to the correct dropdown option; save always emits `geolocation` with nulls for empty fields and validates finite ranges; empty Fonts textarea omits `fonts` so generated fonts are preserved.
- `scripts/test-antidetect-profile-features.js` — expanded from 55 to 67 checks with same-company GPU, countryMode round-trip, geolocation set/clear/range, legacy-vendor migration and unique-seed assertions.
- `scripts/test-antidetect-browser.js` — expanded from 282 to 299 checks with GPU table/UI pair parsing, company coherence, no legacy Google vendor, countryMode, geolocation, empty-fonts and migration-helper contracts.
- `scripts/qa-antidetect-browser-visual.js` — fixture and payload assertions moved to `NVIDIA`; added same-company GPU, geolocation-null, countryMode and empty-fonts-key assertions; added missing `character-lock-image-get` and `visual-provider-prefs-get` stubs so stderr is clean.
- Evidence: `screenshots/after/antidetect_edit-modal_after_populated.png` and `...lower...` show `NVIDIA, NVIDIA GeForce RTX 3060` and fully populated country/proxy/privacy fields.
- Gate: syntax 187/0; static 299/0; profile features 67/0; profile folders 49/0; visual PASS / 20 assertions / zero stderr; no `.exe` build. Extension-add tests were not re-run per the user's instruction.

## ROUND 34 — one asset from every provider + fresh A-Z audit
- `src/engine/keylessMediaEngine.js` — Google Picker results used by Web Images are labeled `Google Images`; downloads retry Wikimedia 429 with bounded backoff and CDN-host switching; production downloads validate magic bytes; Commons fallback normalizes URLs and honors strict 16:9.
- `src/engine/gvidsStockEngine.js` — portrait candidates remain eligible for 9:16/1:1; `aspect_ratio_guaranteed` requires a real non-thumbnail 16:9 tuple.
- `scripts/qa-round32-one-from-all.js` (new) — live proof that downloads one uncached, provider-verified asset from each of eight sources; evidence in `screenshots/after/round32-one-from-all/`.
- `scripts/qa-round29-live-downloads.js` — passing subset runs no longer overwrite canonical full-run evidence.
- `src/app/assets/js/youtube-channels.js` — edited channel handle survives Check handle and is submitted; upload title follows the selected rendered video and preserves per-job manual edits.
- `src/app/assets/js/ap-home.js` — Autopilot → Create Video handoff dispatches the source `change` event so the AI styles/Flow/Character lock panel opens.
- `src/app/assets/js/dashboard.js`, `scripts/qa-pacing-interaction.js` — removed dead pacing delegation and wired real preload/context isolation into the pacing probe.
- Gate: syntax 191 JS files / 0 failures; `test-stock-media.js` 35/0; `test-round31-aspect-ratio.js` 10/0; core static suites all PASS; Electron `qa-youtube-channels.js` 25/0, `qa-round31-aspect-ratio.js` 11/0, pacing PRELOAD_IPC PASS; live proof 8/8 jobs and 8/8 files. ROUND 34 findings BUG-674..BUG-677 and BUG-681..BUG-691 closed; no `.exe` build.

### ROUND 33 — network-only Gmail correction (local work complete, awaiting new account)
- `WIRING_MAP.md` — traced `E:\MAIN\YT Automate Work` read-only and replaced the ROUND 32 UX target with the session + `account/account_menu` network-only path.
- `GAPS.md` — added GAP-443..446 and verified all four after the fix.
- `CONTRACT.md` — added the `ytc-network-connect` / `ytc-network-disconnect` contract, session/identity discovery, fresh-partition and in-flight rules, registry shape, de-duplication and UI behavior; explicitly supersedes the ROUND 32 client-JSON UX.
- `PLAN.md` — added ROUND 33 task graph, file ownership, local gate and the user-confirmation gate before live testing.
- `preload.js` — exposed `ytcNetworkConnect()` and `ytcNetworkDisconnect(payload)`.
- `main.js` — added `ytc-network-connect` and `ytc-network-disconnect` handlers delegating to the channel manager through the existing helpers.
- `src/engine/youtubeChannelManager.js` — added `connectNetworkAccount()` with a cleared shared partition, single in-flight guard, visible sign-in, YouTube-domain-only cookie capture, `account/account_menu` Gmail discovery using the page-derived Innertube key, encrypted session save, network registry account, merged `listAccounts()`, destination resolution, network `getInfo()` and `disconnectNetworkAccount()`; preserved the OAuth path and old registry records.
- `src/app/assets/js/antigravity.js` — removed all OAuth client JSON/authorization-code UI; Connect Gmail is one click with Toast progress/success/error, a single-start guard, network-aware disconnect and `Connected` badge for network accounts.
- `scripts/test-youtube-network-connect.js` (new) — 17 static checks for bridge/IPC, no OAuth JSON UI, fresh visible sign-in, YouTube key source, strict cookie-domain filtering, encrypted session, registry, account listing, destination resolution, network channel info, in-flight guard and disconnect, plus network session namespacing and OAuth-row/session isolation.
- `scripts/qa-youtube-network-connect.js` (new) — 16 real-Electron checks from the Connect Accounts button: empty state, one bridge call, no client JSON modal/copy, Gmail row visible, 1440/768/375 screenshots, zero overflow, disconnect removes the row, no handler/secret errors; evidence in `screenshots/after/youtube-network-connect-r33/`.
- `scripts/test-youtube-oauth-client.js`, `scripts/qa-youtube-oauth-client.js` — superseded ROUND 32 UX assertions replaced with network-only contract checks (static 13/0, Electron 18/0); no client-JSON/code-modal hooks, save-client or OAuth-start calls remain.
- `src/engine/youtubeChannelManager.js` — added `networkSessionKey(email)` for network-only encrypted sessions and guarded `disconnectNetworkAccount()` so OAuth destinations and creator sessions survive network disconnect.
- `BUGS.md` — BUG-678..680 and BUG-697..703 verified; zero open ROUND 33 bugs. Final gate: syntax 191/0; static network 17/0, OAuth client 13/0, channels 57/0, publish PASS, settings accounts 41/0; Electron network 16/0, OAuth client 18/0, channels 25/0.

### ROUND 35 — New profile one-click proxy paste and connectivity test
- `src/app/assets/js/antidetect.js` — added `Paste proxy` and `Test proxy` buttons plus status to the New profile proxy fields; `parseCreateProxyFeed()` accepts `host:port`, `host:port:user:pass`, `user:pass@host:port` and optional schemes, then fills only type/host/port; `pasteCreateProxy()` prefers the Electron clipboard bridge with browser fallback; `testCreateProxy()` sends only `{type,host,port}` and displays connectivity-only status.
- `src/app/assets/css/antidetect.css` — reused scoped `.ad-proxy-import` layout for the two new buttons; no global CSS changes.
- `src/engine/proxyTestEngine.js` (new) — validates type/host/port, rejects all credential fields before spawning anything, writes curl config on stdin, probes `https://example.com` (no geo-IP), and returns only safe status/message results.
- `main.js` — added generic `proxy-test` and `clipboard-read-text` IPC channels; both are outside the frozen 13 `antidetect-*` channels, and proxy credentials are rejected at the IPC boundary.
- `preload.js` — added `proxyTest(payload)` and `clipboardReadText()` bridges; neither exposes raw IPC.
- `scripts/test-proxy-test-engine.js` (new) — 27/0 proof of config generation, connectivity-only result evaluation, credential rejection and zero curl spawns for invalid input.
- `scripts/test-antidetect-browser.js` — expanded to 320/0 with new IDs/actions, parser, credential exclusion, generic channels and no-exit-IP assertions.
- `scripts/qa-antidetect-browser-visual.js` — added synthetic `host:port:user:pass` clipboard paste, credential non-leak, `proxyTest` payload and connectivity-only status assertions; 28 assertions PASS, zero stderr.
- Gate: syntax 191/0; static 320/0; proxy engine 27/0; visual PASS; no `.exe` build. The user's real proxy feed was not used in any live test or written to disk.

ROUND 36 — full credentialed proxy support:
- `src/app/assets/js/antidetect.js` — added New profile Proxy user/password inputs; paste parser now retains credentials from `host:port:user:pass` and `user:pass@host:port`, fills all proxy fields, and never writes credential text to status/toasts. `testCreateProxy()` and `createProfile()` send `{type,host,port,username,password}`; both credentials must be present or both blank.
- `src/engine/proxyTestEngine.js` — accepts canonical credential fields and `user`/`pass` aliases with conflict, length, control-character, colon-in-username and pair-completeness validation; writes `proxy-user` to curl config on stdin with config-safe escaping. SOCKS5 uses `socks5h://` so DNS is resolved by the proxy.
- `main.js` / `preload.js` — `proxy-test` and `proxyTest()` now project only the five supported proxy fields; frozen 13 `antidetect-*` channels unchanged.
- `scripts/test-proxy-test-engine.js`, `scripts/test-antidetect-browser.js`, `scripts/qa-antidetect-browser-visual.js` — updated to assert credential parsing/transport, no secret echo in visible text or assertion details, and SOCKS5 remote DNS.
- `scripts/qa-antidetect-chrome-profiles.js`, `scripts/qa-antidetect-chrome-taskbar.js` — real credential literals replaced with synthetic fixtures.
- Gate: syntax 191/0; static 325/0; proxy engine 36/0; visual PASS 28/0 with zero stderr; profile features 67/0; folders 49/0; live SOCKS5 connectivity HTTP 200. No `.exe` build.



## ROUND 37 — network-only channel actions
- `src/engine/youtubeChannelManager.js` — connect-only Studio redirect removed; network session reused for creation/handle/info; reference identity tags; batched `createNetworkChannels()`; first-party `networkUploadVideo()` with resumable upload, createvideo, metadata_update and registry uploads; richer network `getInfo()`; `loadRegistry()` preserves uploads; host allowlist extended to studio/upload YouTube only.
- `main.js` / `preload.js` — added `ytc-network-create-channels` / `ytcNetworkCreateChannels()` and `ytc-network-upload` / `ytcNetworkUpload()`; native video picker title corrected.
- `src/app/assets/js/youtube-channels.js` — network-only Info/Upload/Create panels, multi-row creation, PC file picker upload, network info rendering, session badge, sidebar Gmail count, network tab labels.
- `src/app/assets/css/youtube-channels.css` — scoped styles for badges, create rows, results, file row and textarea.
- `src/app/index.html` — YouTube Channels sidebar count badge.
- `scripts/test-youtube-network-actions.js` (new), `scripts/qa-youtube-network-actions.js` (new) — static and Electron proof of batch creation, upload chain, info, UI and responsive layout.
- `scripts/test-youtube-network-connect.js`, `scripts/test-youtube-channels.js` — updated assertions for neutral sign-in, first-party host allowlist and network tab labels.
- Evidence: `screenshots/after/youtube-network-actions-r35/{info,upload,create}-desktop-1440.png`, `create-tablet-768.png`, `create-mobile-375.png`, `evidence.json`.
- Gate: syntax 196/0; static 18/0, 57/0, 9/0, publish PASS, settings 41/0; Electron 16/0, 25/0, 23/0, visual PASS. No `.exe`; `E:/MAIN/YT Automate Work` untouched.

ROUND 38 — opened Chrome profiles use the saved SOCKS5 proxy:
- `src/engine/chromeLauncher.js` — fixed the loopback SOCKS5 forwarder: incremental client reads are now single-shot and consume already-buffered bytes; the upstream CONNECT reply's bound address is consumed from `connectReply.rest` instead of being read twice. `connectCdp()` accepts a full page websocket URL and `call()` routes flattened CDP `sessionId` at the protocol top level.
- `scripts/test-chrome-socks-forwarder.js` (new) — synthetic upstream proxy proves combined-write handshake, credential forwarding and same-chunk CONNECT reply handling without live network access; 5/0.
- `scripts/qa-antidetect-proxy-open.js` (new) — real-Electron/real-Chrome harness creates a profile from env-supplied proxy settings, opens the default BrowserLeaks URL and verifies the loaded page; 6/0 with title `My IP Address - BrowserLeaks`.
- Gate: syntax 196/0; static 325/0; proxy engine 36/0; forwarder 5/0; visual 28/0 zero stderr; profile features 67/0; folders 49/0; real create/open 6/0. No `.exe` build.


### ROUND 37 addendum — random names and handle check
- `src/app/assets/js/american-names.data.js` (new) — 250 unique written American names, bundled offline with the app.
- `src/app/index.html` — loads the name data before `youtube-channels.js`.
- `src/app/assets/js/youtube-channels.js` — added per-row `Random`, `Fill all with random names`, and network-only `Check` handle button; custom name/handle entry preserved.
- `src/app/assets/css/youtube-channels.css` — inline field/button styling for the new controls.
- `scripts/test-youtube-network-actions.js`, `scripts/qa-youtube-network-actions.js` — assert the 250-name bundled pool, random picks from that pool, and YouTube-suggested handle filling through `ytcValidateHandle`.
- Gate: syntax 196/0; Electron network-actions 29/0; full gate otherwise unchanged. No `.exe` built; reference workspace untouched.

## ROUND 39 — motion profile registry, managed picker, opt-in AI motion
- `src/app/assets/js/motion-profiles.js` (new) — UMD registry: 18 exact picker entries with prompt cues, search hints, intensity; 16 renderer modes; `policy`, `normalize`, `promptCue`, `searchHint`, `modeOf`, `label`, `constrain`; own-key lookups after BUG-736.
- `src/engine/shotTemplateEngine.js` — registry-backed `modeOf`, AI suggestion bias, `motion_source`/`motion_cue`, one source-count log per job and warnings for bad catalogue/id; template source only when a camera template supplies the move.
- `src/engine/ffmpegRenderer.js` — registry-validated ids in `motionFor`/`buildVideoFilter` with identical switch output and unchanged `RANDOM_CYCLE`.
- `src/engine/localPipelineWorker.js` — opt-in `motion` planner field, `motionCue()` with 200-char cap, suggestion map before template resolution, AI-composition cue in image prompts/fallbacks, retry-only search hints restored in `finally`, AI-video code untouched.
- `src/app/index.html` — loads `motion-profiles.js`; camera-motion group id, managed-note, `#ai-motion-enabled`, registry-based side recap.
- `src/app/assets/js/dashboard.js` — picker built from registry with static fallback, `syncMotionNote()`, `applyMotionPolicy()` on load and toggle change, `ai_motion_enabled` payload.
- `src/app/assets/js/desktop-adapter.js` — the adapter actually loaded by the app now sends `ai_motion_enabled`, `shot_templates_enabled`, `shot_direction` and all three long-form keys.
- `src/app/js/desktop-adapter.js` — `ai_motion_enabled` added (already had template and long-form keys).
- `src/app/assets/js/ap-home.js` — restores `ai-motion-enabled` from the channel and dispatches template toggle change before handoff direction restoration.
- `src/app/assets/css/visuals-motion-fx.css` — scoped disabled-card and managed-note styles for light theme.
- `scripts/test-motion-wiring.js`, `scripts/qa-motion-wiring.js`, `scripts/qa-motion-handoff.js` (new) — 41/0 static, 23/0 DOM, 24/0 real Autopilot handoff; screenshots/evidence in `screenshots/after/motion-wiring/`.
- `MOTION-EXAMPLE.json` (new) — real 3-scene example generated by the shipped template resolver, showing input script/payload and fully wired scene JSON.
- Gate: syntax 207/0; motion static 41/0; templates 19/0; R23 16/0; aspect 10/0; stock 35/0; AP UI 93/0; AP variety 91/0; variety integration 79/0; Electron motion 23/0, handoff 24/0, shot-template UI 18/0, pacing PRELOAD_IPC PASS, autopilot flow PASS, offline-network PASS. No `.exe`; no live network/account work.

### ROUND 39 addendum — real-planner prompt test on the user's script
- `src/engine/localPipelineWorker.js` — BUG-745: `extractCoreSubject()` now takes the pre-colon head of a title and trims trailing filler words, so `Elon Musk: from Blastar to reusable rockets` anchors as `Elon Musk` instead of `Elon Musk: from`.
- `scripts/gen-user-example.js` (new) — one-off generator that calls the real `planWithAi()` (local Antigravity) on the user's script, applies `ShotTemplateEngine.resolveScenes()` and writes `MOTION-EXAMPLE-MUSK.json`.
- `scripts/audit-example.js` (new) — prompt-quality audit of the generated JSON (narration/image word counts, term lengths, aspect/no-text suffixes, viewer-meta and abstract phrasing, anchor sanity).
- `scripts/test-planner-prompts.js` (new) — static regression: colon-title anchors, plain-title behaviour, and structural checks on the generated example; 15/0.
- `MOTION-EXAMPLE-MUSK.json` (new) — final generated example: 11 scenes, real Antigravity prompts, 8 template + 3 AI motion sources.
- Gate after addendum: syntax 211/0; motion 41/0; templates 19/0; planner prompts 15/0; R23 16/0; variety 79/0; Electron motion 23/0 and handoff 24/0 still PASS. Live planner call ~5s for 11 scenes; no `.exe`.

### ROUND 39 addendum 2 — four-niche 30-second stress test
- `scripts/gen-niche-examples.js` (new) — four 30-second scripts (Technology/AI, History/Space, Food/Travel, Finance/Crypto) through the real `planWithAi()` + `ShotTemplateEngine.resolveScenes()`; writes `MOTION-EXAMPLES-NICHES.json`.
- `scripts/audit-niche-examples.js` (new) — per-niche quality audit: verbatim narration, anchor sanity, term length/colon/filler, prompt word count, aspect/no-text suffix, viewer-meta, abstract phrasing and motion validity. Final run: TOTAL_ISSUES=0 across 21 scenes.
- `src/engine/localPipelineWorker.js` — BUG-746: `extractCoreSubject()` now trims filler/verbs from the three-word candidate slice and strips a leading article unless the name is a preserved proper noun; BUG-747: planner search-term rule states the 2-4 word budget includes the anchor words.
- `scripts/test-planner-prompts.js` — extended with four BUG-746/747 assertions; 18/0.
- `MOTION-EXAMPLES-NICHES.json` (new) — final deliverable: 4 niches, 21 scenes, real Antigravity prompts, 0 audit issues, generated in 12.2s.
- Gate: syntax 215/0; motion 41/0; templates 19/0; planner prompts 18/0; R23 16/0; variety 79/0; niche audit 0 issues; Electron motion 23/0, handoff 24/0. No `.exe`.

## ROUND 40 change ledger
- `main.js` (builder-backend) — added `yt-data-key-status/-save/-test`, `yt-data-channel-lookup` IPC and Autopilot `setJobQueue(jobQueue)` wiring.
- `preload.js` (builder-backend) — added the four `ytDataKey*`/`ytDataChannelLookup` renderer bridges.
- `src/engine/youtubeDataApiKey.js` (new, builder-backend) — safeStorage-encrypted key store with fail-closed storage and masked status.
- `src/engine/youtubeDataApi.js` (new, builder-backend) — public channel lookup and key test via YouTube Data API v3 with sanitized output.
- `src/app/assets/js/antigravity.js` (builder-ui) — Connect Accounts YouTube Data API key card with save/clear/test states.
- `src/app/assets/css/settings-accounts.css` (builder-ui) — scoped styling for the new key card.
- `src/app/assets/js/ap-home.js` (builder-ui) — Analyze-view test-mode and Bing/Google Images controls carried into channel state.
- `src/app/assets/css/autopilot-v2.css` (builder-ui) — responsive styling for the new run-default controls.
- `src/app/assets/js/autopilot-v2.js` (lead, BUG-717) — checkbox actions keep native activation.
- `src/engine/autopilotEngine.js` (builder-pipeline + lead) — `setJobQueue`, 30s test payload, real render bridge, quality report, 85–92 word test script.
- `src/engine/autopilotStore.js` (lead, BUG-718) — persists normalized `webProviders` with legacy default.
- `src/engine/autopilotQuality.js` (new, builder-pipeline + lead) — idea/script/metadata/thumbnail quality scoring.
- `src/engine/localPipelineWorker.js` (builder-pipeline + lead, BUG-719) — provider restriction, provider identity, Flow thumbnail, snake_case project contract fields and refreshed quality alias.
- `src/engine/keylessMediaEngine.js` (builder-pipeline + lead) — explicit two-provider web search, no stock fallback, short-query recovery and per-scene provider rotation.
- `scripts/test-youtube-data-api-key.js` (new, builder-qa) — 24 static key/IPC/wiring assertions.
- `scripts/qa-autopilot-channel-e2e.js` (new, builder-qa + lead) — real-Electron UI/key/analyze/run harness with 375/768/1440 screenshots.
- `scripts/qa-round40-live-key-lookup.js` (new, lead) — real safeStorage save plus live key test/channel lookup.
- `scripts/qa-round40-live-render.js` (new, lead) — real Autopilot → jobQueue → local worker → ffmpeg → Flow thumbnail end-to-end harness.
- `screenshots/before/round40-autopilot-e2e/` — staged pre-change accounts and Autopilot captures at 1440/768/375.
- `screenshots/after/round40-autopilot-e2e/` — post-change screenshots, key lookup evidence, live render evidence and the saved 29.5s MP4 + Flow thumbnail.

### ROUND 38 change ledger — Gmail account visibility
- `src/engine/youtubeChannelManager.js` — added `preferredCookie()`/dedup, `persistNetworkIdentity()`, `recoverNetworkAccount()`, `renameNetworkAccount()`, `forgottenChannelIds`, uploads aggregation, same-email network dedup, non-destructive disconnect. Owner: engine-fixer; reason: BUG-717..722.
- `main.js`, `preload.js` — added `ytc-network-recover` / `ytcNetworkRecover` and `ytc-rename-account` / `ytcRenameAccount` while preserving all existing channels. Owner: engine-fixer.
- `src/app/assets/js/antigravity.js` — recover/rename actions, name+email rows, network session labels, explicit AI-only copy. Owner: ui-fixer + lead; reason: BUG-717, BUG-723, BUG-724, UI-322..325.
- `src/app/assets/js/youtube-channels.js` — saved-Gmail selector/badge/tabs, name+email option label, recover action, per-account network labels, row reset after create. Owner: ui-fixer + lead; reason: BUG-721, BUG-723, BUG-726, BUG-727.
- `src/app/assets/css/settings-accounts.css` — `.sa-row-sub` word wrapping for email addresses. Owner: lead.
- `scripts/test-youtube-network-connect.js` — updated disconnect assertion for non-destructive disconnect. Owner: lead.
- `scripts/test-youtube-account-visibility.js` (new) — 13 real-engine regressions for dedup, cookies, rename, forget, uploads, disconnect and recovery. Owner: lead.
- `scripts/qa-youtube-account-visibility.js` (new) — real-Electron UX harness with recover/rename and four screenshots. Owner: lead.
- Evidence: `screenshots/after/youtube-account-visibility-r38/evidence.json` (4 valid PNGs, 18/0). No `.exe` built; `E:/MAIN/YT Automate Work` untouched.

### ROUND 38 final-trace addendum
- `src/engine/youtubeChannelManager.js` — network-row dedup independent of session state, guarded registry write, non-secret encrypted-session warning.
- `src/app/assets/js/antigravity.js` — `onYtcEvent` subscription, guarded AI status and preserved account list on account IPC failure.
- `src/app/assets/js/youtube-channels.js` — reload on `account`/`session` events.
- `scripts/test-youtube-account-visibility.js` — regressions for disconnected dedup and event/resilience wiring (16/0).
- `scripts/qa-youtube-account-visibility.js` — real event-refresh checks (20/0).

### ROUND 41 change ledger — live network-only channel creation
- `src/engine/youtubeChannelManager.js` — BUG-748: creation token limit raised 1000 → 8000 characters; BUG-749: one bootstrap per item reused across form/handle/create; BUG-750: added reference-shaped `creationHeaders()` for the three creation endpoints. Owner: lead. Reason: live `channel/create_channel` returned `INVALID_ARGUMENT` until the full token was sent.
- `scripts/test-youtube-network-actions.js` — long 1800-character token fixture plus assertions that the create body preserves it and that only one homepage bootstrap occurs per item (10/0). Owner: lead.
- `scripts/test-youtube-network-connect.js` — updated network-session wiring assertion for the shared bootstrap/full-token contract (18/0). Owner: lead.
- `scripts/live-create-network-channel.js` — one-shot live harness used for the confirmed Gmail; final result `created:1`, `failed:0`, channel persisted. Owner: lead.
- No upload code, upload UI, reference workspace or `.exe` build was touched.

### ROUND 42 change ledger — network-only upload alignment
- `src/engine/youtubeChannelManager.js` — BUG-751..755: reference-shaped Studio headers with dynamic SAPISIDHASH; first `ytcfg` block selection; advisory upload preflight; real resumable start body/headers; header-safe filename handling; header/body Scotty token extraction; `createvideo` initialMetadata privacy/description without draft state or metadata_update; explicit auth-challenge error. Owner: engine-fixer.
- `scripts/test-youtube-network-actions.js` — updated upload chain/body assertions and added auth-challenge reporting guard (10/0). Owner: qa-reviewer.
- `scripts/live-upload-network-video.js` (new) — one-shot live harness for the user's exact MP4 with `privacy:'PRIVATE'`. Owner: qa-reviewer.
- Live result: binary upload succeeded; `createvideo` returned `CHALLENGE_PROMPT_TYPE_AUTHENTICATE`, so no video ID and no registry upload. User reauth is required before retry.
- No `.exe` build; `D:/Downloads/YT Automate Work` and `E:/MAIN/YT Automate Work` remained read-only.

### ROUND 40 review-fix change ledger
- `src/engine/localPipelineWorker.js` — BUG-756: JPEG SOF scanner now starts after SOI and skips standalone JPEG markers; thumbnail quality reads the real 1280x720 dimensions. Owner: lead.
- `src/engine/autopilotEngine.js` — BUG-759/760/761/762: provider normalizer wraps `str()` in an arrow, variety add defaults carry `webProviders`, `run-start` reports partial queue errors without hiding already-queued work, and pre-render thumbnail quality is `pending` instead of a stale zero. Owner: lead. Reviewer finding severity: one HIGH, three MEDIUM.
- `src/app/assets/js/ap-home.js`, `src/app/assets/css/autopilot-v2.css`, `src/app/assets/js/antigravity.js` — UI-329..331: Run defaults moved above Visual sources, mobile checkboxes stay square, key action renamed `Test saved key`. Owner: lead.
- `scripts/qa-autopilot-channel-e2e.js` — UI-332: scrolled/on-screen captures for key card and run defaults at 768/375 plus square-checkbox assertion. Owner: lead.
- `scripts/qa-round40-live-render.js` — BUG-757/758: reads `l.text`, asserts fallback warnings, guards empty-key redaction/secret checks. Owner: lead.
- `scripts/test-youtube-data-api-key.js` — added behavioural regressions for explicit single-provider preservation, single-job payload, and partial-queue reporting; 29/0. Owner: lead.
- `scripts/test-youtube-network-actions.js` — BUG-763: fake HTTPS response now fires on `end()` after streamed bytes are captured; removes an intermittent false failure. Owner: lead.
- Ledgers `CONTRACT.md`, `GAPS.md`, `BUGS.md`, `UI_ISSUES.md`, `UI_CHANGES.md`, `PLAN.md` updated with verified review findings. No `.exe` build; no key material written to repo or evidence.

### ROUND 43 change ledger — competitor comparison loop
- `src/engine/youtubeDataApi.js` — added sanitized `listRecentVideos()` using YouTube Data API `search.list`; key stays in main process and is never logged.
- `src/engine/thumbnailTemplateEngine.js` (new) — builds a reusable thumbnail template from competitor thumbnails, combines it with an idea summary into one Flow prompt, and scores prompt quality.
- `src/engine/competitorPatternEngine.js` (new) — deterministic competitor-aligned idea/script/metadata generators, scorers and a `refine()` fixer for the autonomous loop.
- `src/engine/flowImageEngine.js` — generic visual-reference support (`label`, `instruction`) on the existing image-attachment path; default character-lock behaviour unchanged.
- `src/engine/autopilotEngine.js` / `src/engine/autopilotStore.js` / `src/engine/localPipelineWorker.js` — carry `thumbnail_template`, `thumbnail_prompt` and `thumbnail_reference` into the real render job, persist them through save/load and the `project.json` prepare→render handoff, and prefer the explicit workflow prompt over the metadata generator's generic yellow-headline prompt (BUG-767/768).
- Harnesses added: `scripts/qa-round43-competitor-thumbnails.js` (6/0), `scripts/qa-round43-thumbnail-workflow.js` (7/0 base and aligned), `scripts/qa-round43-optimizer-loop.js` (5/0), `scripts/qa-round43-new-channel-e2e.js`; `scripts/test-youtube-data-api-key.js` extended to 30/0.
- Evidence and report: `screenshots/after/round43-competitor-template/COMPARISON_REPORT.md`, competitor evidence/contact sheet, workflow thumbnails, optimizer evidence and new-channel evidence. No raw key in evidence; no `.exe` build.

### ROUND 43 change ledger
- `src/engine/youtubeChannelManager.js` — BUG-764/765/766/767: Open Gmail targets `https://gmail.com/`; connect/recover/open-Gmail persist the complete YouTube-domain cookie set; `studioUploadContext()` injects brand-account delegation and Studio client identity; automatic web-reauth attempt reads same-session proof and falls back to a clear phone-prompt error; debug exports added for live diagnostics.
- `src/app/assets/js/antigravity.js` — BUG-764: browser fallback for Open Gmail now uses `https://gmail.com/`.
- `scripts/test-youtube-network-connect.js` — BUG-764: static contract asserts the `gmail.com` URL.
- `scripts/live-open-gmail-refresh.js`, `scripts/live-diagnose-youtube-partition.js`, `scripts/live-capture-studio-context.js`, `scripts/live-probe-studio-urls.js`, `scripts/live-inspect-youtube-storage.js`, `scripts/live-find-account-id.js`, `scripts/live-drive-web-reauth.js` — read-only/live diagnostic harnesses; no reference workspace was modified.
- Local gate: syntax 228/0; static connect 18/0, actions 11/0, channels 57/0, visibility 16/0; Electron connect 16/0, actions 29/0, channels 25/0, visibility 21/0.
- Live: automated Gmail refresh succeeded with 24 YouTube cookies; binary upload finalized; `createvideo` now returns `CHALLENGE_PROMPT_TYPE_AUTHENTICATE` because Google rejected the automatic phone prompt. No upload was persisted or claimed.

## ROUND 45 change ledger — one-click Autopilot orchestration
- `src/engine/autopilotContentGenerator.js` (new) — exports `{generateBundle}`; generates six competitor-formula ideas, a script template using only `{topic}/{audience}/{hook}/{cta}`, metadata, and a thumbnail template/prompt/reference plus idea/script/metadata/thumbnail quality reports. Verified with round43 evidence, topics-only input, an empty channel and repeated calls; all six ideas score 100 and template lint reports 4 recognized / 0 unknown placeholders. Owner: builder-content.
- `src/engine/autopilotEngine.js`, `src/engine/autopilotStore.js` — persist `automation` and `stageStatus`; add `research-start` `{id,force?}` and `channel-research-start` `{source,...}` full-chain actions running stages research → script_template → video_ideas → metadata → thumbnail_template → channel_creation → saved with a single `persist()`; local child draft only, no live channel creation; duplicate interrupted block reconciled. Owner: builder-engine.
- `src/app/assets/js/ap-home.js`, `src/app/assets/css/autopilot-home.css` — Analyze now calls `channel-research-start` once; saved cards get a `home-channel-start` action calling `research-start`; stage list and busy state; scoped `.ah-stage-*`, `.ah-autopilot-card`, `.ah-btn.is-busy` classes; existing IDs preserved. Owner: builder-ui.
- `scripts/test-autopilot-one-click.js` (new) — 26 PASS / 0 FAIL static harness for the full chain. Owner: builder-tests.
- `scripts/qa-round45-one-click.js` (new) — 49 PASS / 0 FAIL real-Electron harness at creation; verified seven stages then, and eight stages after ROUND 55 added the canonical `transcripts` stage; six 100/100 ideas, the saved-channel Start action and zero console errors; 10 screenshots in `screenshots/after/round45-one-click/` plus `evidence.json`. Owner: builder-tests.

### ROUND 45 review-fix ledger
- `src/engine/autopilotEngine.js` — BUG-770/771/772: generator stage status/detail now propagate, failed generation returns `automation-failed`, `research.error` is surfaced, and a failed new channel is removed before `syncGlobalIdeas()`. Owner: builder-engine; VERIFIED by reviewer-engine-fix.
- `src/app/assets/js/ap-home.js`, `src/app/assets/css/autopilot-home.css` — BUG-773/774: CSS scoping comment corrected, one shared in-flight guard now blocks overlapping Analyze/Start runs and clears both flags on all exit paths. Owner: builder-ui; VERIFIED by reviewer-ui-fix.
- `scripts/qa-round45-one-click.js`, `scripts/test-autopilot-one-click.js` — BUG-775..780: harness now drives real Analyze and saved-card Start gestures with zero fallbacks, asserts created-channel identity, generated artifact text, URL read-back, all eight canonical stages after ROUND 55, research titles/topics and four persisted placeholders. Final static 27/0 and Electron 60/0. Owner: builder-tests; VERIFIED by reviewer-harness-fix.
- `BUGS.md`, `GAPS.md`, `INTEGRATION_REPORT.md`, `PLAN.md` — review findings, closures and final gate recorded. No `.exe`, no raw key, no reference workspace edits.

## ROUND 46b change ledger — same-video private re-upload
- `scripts/live-upload-network-video.js` — re-run unchanged; produced real private video `RIoKx7fOUjM` with `uploadSource:'http-network'`, harness PASS 9/FAIL 0. No production uploader change.
- `scripts/rea-passive-studio-context.js` — added `REA_OUT`, `REA_EXPECT_VIDEO_ID`, passive video-link runtime capture, and `evidence.json` output for independent screenshot evidence.
- Evidence: `screenshots/after/re-upload-private-RIoKx7fOUjM/01-after.png` and `evidence.json`; Studio shows three Private/Uploaded rows and no Draft/Pending/Interrupted.
- Ledgers updated: `ATTEMPTS.md` A31, `REPRO.md`, `BUG_REPORT.md`, workspace daily/project memory. No `.exe` build; reference workspaces untouched.

## ROUND 46 — second-channel one-click Autopilot verification
This section is separate from and unrelated to the `ROUND 46b — same-video private re-upload` block above.
- Purpose: one true second-channel run inside a single isolated Electron profile — first `https://www.youtube.com/@afterthecrown-j6q`, then `https://www.youtube.com/@alex_lastclimb/` — using real Analyze and saved-card Start UI gestures. No live YouTube channel, sign-in, API key or `.exe` was involved.
- `src/engine/autopilotEngine.js` — `syncGlobalIdeas()` now fills a missing owner, skips inherited child-draft idea copies, reserves plain ids, and adds channel-owned ideas keyed by `channelId + ':' + id` (BUG-781, BUG-783).
- `src/app/assets/js/ap-home.js` — `home-analyze-open` now clears `ui.draft.source`, `ui.success` and `ui.error` so a second channel never reuses a stale Analyze URL/banner (BUG-782).
- `scripts/qa-round46-second-channel.js` (new) — real-Electron second-channel harness driving Analyze → add channel → Analyze → saved-card Start, with zero fallbacks and 10 magic-valid PNGs at 1440/768/375.
- `scripts/test-round46-second-channel.js` (new) — static gate for ownership/dedup, form-reset, stage regex, evidence-zero-fallback and real-assertion guards (BUG-784..787).
- Bugs found and fixed: BUG-781 plain-id global dedup dropped a second channel's ideas; BUG-782 stale Analyze URL/banner on add-channel; BUG-783 child drafts inherited parent ideas (24 global rows / 12 duplicates in the first real 76/4 run); BUG-784 harness expected exactly 2 Saved cards although child drafts are intentionally shown; BUG-785 `zero-fallbacks` check was vacuous; BUG-786 static gate was string-only and passed while Electron failed; BUG-787 stage regex was unanchored. All fixed and independently verified.
- Evidence: `screenshots/after/round46-second-channel/evidence.json` pass=83 / fail=0, `actionsObserved` = two `channel-research-start` (both URLs) plus one `research-start` (id `ch-110ad652a5`), `fallbacks=[]`, `consoleErrors=[]`, globalIdeas total=12 (first 6 / second 6 / duplicates 0), both channels persisted, channel-1 snapshot unchanged after channel 2 and after the second Start, 10 magic-valid PNGs at 1440/768/375.
- Final gates: syntax 261/0; ROUND45 static 26/0; ROUND46 static 32/0; YouTube-data-key 32/0; accounts 41/0; motion 41/0; network-connect 18/0; channels 57/0; network-actions 12/0; Electron ROUND46 83/0; Autopilot channel E2E 28/0.
- Ledgers updated: `GAPS.md` GAP-491..493 and `INTEGRATION_REPORT.md` ROUND 46 parity summary. No `.exe` build; no reference workspace or account data modified.

## Resume close-out (2026-11-30) — state records only
- User confirmed the intended channel-creation scope is a local child-channel draft, matching the shipped ROUND 45/46 behavior. No production code, UI, IPC or harness was edited in this pass.
- `PLAN.md` — added the scope confirmation and re-verified gate results. `CHANGES.md` — this entry. Workspace daily memory — resume audit note.
- Re-ran (read-only against production code): syntax 262/0; one-click static 26/0; second-channel static 32/0; Electron second-channel 83/0; evidence regenerated with zero fallbacks and zero console errors.

## ROUND 46d — second Gmail upload and channel-scoped bootstrap
- `src/engine/youtubeChannelManager.js` — `bootstrap()` now accepts an optional channel ID and, for channel bootstrap, requests `studio.youtube.com/channel/<id>/videos?authuser=0`. `bootstrapNetworkStudio(email, channelId)` prefers channel-scoped context, falls back to Studio root/legacy paths, and exposes non-secret `bootSource`/`bootAttempts` diagnostics. `pureHttpUpload()` and `finalizeNetworkDraft()` pass the selected channel ID.
- `scripts/live-upload-network-video.js` — accepts `VIDPULSE_UPLOAD_EMAIL`, `VIDPULSE_UPLOAD_CHANNEL_ID` and `VIDPULSE_UPLOAD_VIDEO_PATH` so the same pure-HTTP harness can target any saved network account without editing source. Defaults remain the original Gmail/video.
- `scripts/rea-passive-studio-context.js` — channel Studio URL now includes `?authuser=0` so passive verification does not land on an Oops page.
- Diagnostic scripts added: `scripts/diagnose-studio-channel-bootstrap.js`, extended `scripts/probe-http-attestation.js`. These are read-only; no upload mutation or UI automation.
- Live second-Gmail result: `babar2004122523@gmail.com`, channel `UCQBxsV__MXDKE_eomp0dbtQ`, video `rWPffa7X0o8`, `PRIVATE`, `http-network`, harness 9/9. Evidence `screenshots/after/new-gmail-private-upload-rWPffa7X0o8/`.
- Gates after final code: syntax OK; network actions 12/0; connect 18/0; channels 57/0; visibility 16/0; channel Open repro 8/0. No `.exe` build; reference workspaces untouched.

## ROUND 46e — second private video on `Emma Wright` / Studio channel-context repair
- User requested one more private upload of the same supplied MP4 on `babar2004122523@gmail.com` / `UCQBxsV__MXDKE_eomp0dbtQ`; third upload remains for user manual testing.
- Repeated pure-HTTP retries returned `session-rejected` / `createvideo` 403 while attestation was healthy. Passive Studio showed the Oops permission page, so the failure was channel authorization context, not uploader proof.
- `scripts/switch-studio-account.js` — repair/inspection helper clicks Studio **Switch account** and the exact `YTD-ACCOUNT-ITEM-RENDERER` for `Emma Wright`; no file input, no DOM upload, no upload mutation. Supports `REA_AUTHUSER=none` so the popup's selected account is not overridden by a forced `authuser=0`.
- `scripts/rea-passive-studio-context.js` — now also treats `REA_AUTHUSER=none` as "no authuser query"; passive inspection can avoid reintroducing the wrong Studio context.
- `scripts/live-upload-network-video.js` — rerun unchanged with `VIDPULSE_UPLOAD_EMAIL=babar2004122523@gmail.com` and `VIDPULSE_UPLOAD_CHANNEL_ID=UCQBxsV__MXDKE_eomp0dbtQ`. Live result `4V-uo7n-QFo`, `PRIVATE`, `http-network`, harness PASS 9/FAIL 0.
- Evidence: `screenshots/after/second-video-4V-uo7n-QFo/01-after.png` and `evidence.json` show two Private/Uploaded rows, no Draft/Pending/Interrupted. Registry account `gmail-5b3373e0845fc8f44fa2` has uploads `rWPffa7X0o8` and `4V-uo7n-QFo`, both `PRIVATE` / `http-network`.
- Ledgers updated: `ATTEMPTS.md` A34/A35, `HYPOTHESES.md` H26, `REPRO.md`, `BUG_REPORT.md`, `NETWORK_ONLY_UPLOAD_FULL_JOURNEY.md` section 17, and memory. Production upload engine unchanged; syntax check of modified passive harness OK; no `.exe` build; reference workspaces untouched.

## ROUND 46f — three-video private proof after user's manual app upload
- User reported a third `done` row with `Uploaded: https://www.youtube.com/watch?v=S5E_R1qGiEY` and asked for live Gmail/channel verification and screenshots.
- `scripts/refresh-network-account-session.js` — added passive proof mode: `REA_PROOF_ONLY=1` captures `01-gmail.png` and `evidence.json` from `gmail.com` without rewriting cookies/session. Added account-hint/title/URL runtime capture.
- `scripts/rea-passive-studio-context.js` — added `videoRows` runtime capture (row text, watch links, row attributes) for stronger passive verification of multiple uploads.
- Registry read-back confirmed three uploads on `UCQBxsV__MXDKE_eomp0dbtQ` for `babar2004122523@gmail.com`: `rWPffa7X0o8`, `4V-uo7n-QFo`, `S5E_R1qGiEY`; all `PRIVATE` / `done` / `http-network`.
- Gmail evidence: `screenshots/after/gmail-proof-babar-3videos/` shows signed-in `babar2004122523@gmail.com`. Studio evidence: `screenshots/after/studio-verify-babar-3videos/` shows `1–3 of 3`, every row `Private` / `Uploaded Nov 30, 2026`, `hasDraft:false`, `hasPending:false`, `hasInterrupted:false`.
- No production upload-engine change, no upload mutation during verification, no `.exe` build, reference workspaces untouched.

## ROUND 53 — long-script context: story bible + rolling digest (30–90 min videos)
- Problem: a 60-minute script is ~9,000 words / ~500 scenes. Image prompts were batched 24 at a time, but each batch only received `SCRIPT OVERVIEW = fullScript.slice(0, 1500)`. On an hour-long video that is roughly the first 90 seconds, so batch 20 wrote prompts for a story it had never read. The planner had the same gap: each chunk saw only its own text plus `SECTION n of N`.
- `src/engine/localPipelineWorker.js` — new long-script memory layer, the same three techniques long-document systems use:
  - **Context cache / story bible** — `buildStoryBible()` makes ONE AI call per job and returns a compact JSON: title, subject, setting, characters with fixed visual descriptors, locations, palette, tone, beat outline. `scriptExcerpt()` reads head+middle+tail (4,200 chars) so the bible call itself fits one window on an hour-long script. Persisted to `<workDir>/story-bible.json`, so a restart reuses it for free. `fallbackBible()` keeps the job alive when the account is unreachable.
  - **Rolling digest (map-reduce)** — `storyDigest(scenes, endExclusive)` samples earlier narration evenly and appends the immediately preceding line verbatim as a seam. `scenesAheadDigest()` looks forward. `chunksDigest(chunks, endExclusive)` does the same for the planner's script chunks. No extra AI calls.
  - **Carry-forward position** — every batch states `Scenes X to Y of N — this is the opening/middle/final third`, and the first batch is explicitly marked `(this is the opening of the video)` so it never invents history.
- Batch sizing is now by narration length, not a fixed count: `sizePromptBatches(scenes, charBudget)` uses `PROMPT_CHARS_PER_CALL = 4200`, cap 24, floor 8, and folds a tiny tail into the previous batch. Long batches can no longer truncate at `max_tokens`.
- Resume: prompts are checkpointed to `<workDir>/image-prompts.partial.json` after every batch. The file is fingerprinted (`sig`) against the exact scene list — count, total narration length, first/last 80 chars, hashed — so a **different script in a reused job folder can never inherit another video's prompts**. A stale checkpoint logs `Ignoring an image-prompt checkpoint from a different script` and is discarded.
- Partial-list repair: if the model returns valid JSON with fewer entries than requested, the gaps are retried once in small batches before the fail-closed check. One missed scene no longer discards 243 good prompts.
- Planner (`planWithAi`) — each section after the first now carries a `STORY SO FAR` block built by `chunksDigest()` plus the instruction not to re-introduce what is already established or repeat a visual already used.
- New gate `scripts/test-long-script-context-r53.js` (17 checks, all passing) covers: bible called exactly once, batching by length, zero placeholder prompts, every batch carrying bible + both digests, character descriptions present in all 34 batches, **a batch at scene 232 still containing the opening line**, the first batch having no phantom history, prompt size bounded (max 11,007 chars), blocked account never opening Flow (`flowCalls=0`), truncated-batch repair, stale checkpoint ignored, resume making zero extra calls, and the planner's later sections seeing the opening sentence. Removed the superseded `test-image-prompts-long-script-r52.js`.
- Live proof: story bible in 2,291 ms with real characters (`Ray` / `Ellis`) and 9 beats, cache reuse 7 ms; 48-scene live prompt run 48/48 unique in 17 s with checkpoint + bible written; live planner 12 scenes, 12/12 image prompts, 6,568 ms.
- Verification: syntax gate 293/0; account health 13/0; create-video blocked 5/0; model catalog PASS; planner prompts 18/0; long-script context 17/0.

## ROUND 53 audit — 11 defects found in the new long-script path, all fixed
- **Cancel could still open Flow.** `onProgress()` threw `STOPPED` inside the prompt loop; the outer Antigravity catch treated it as a prompt error and execution continued to Flow. `isPipelineControlError()` now rethrows `STOPPED`/`HALTED` in the planner, prompt and cloud catches.
- **Weak checkpoint identity.** `count + total length + first/last 80 chars` allowed a same-length middle edit to inherit another video's prompts. The checkpoint is now keyed by SHA-256 of the complete ordered scene list (`v2:`). Verified: same-length `ALPHA`→`BRAVO` edit re-asks the model and never keeps the old prompt.
- **Story bible cache had no identity and cached failures.** It now stores `{sig, bible}`, where `sig` is SHA-256 of the full script; legacy, mismatched, corrupt and fallback bibles are rejected. A transient failure is no longer written, so the next batch/resume retries.
- **Bible read only the first 6,000 chars.** `fullScript()` truncated before `scriptExcerpt()` could take head+middle+tail. It is now unlimited by default; cloud callers pass an explicit 4,200-char excerpt.
- **Digest could lose its continuity seam.** `boundedDigest()` reserves seam space and only adds samples that fit; also fixed scene objects being stringified as `[object Object]`.
- **Batch tail folding ignored the budget.** `sizePromptBatches()` checks the merged real cost, and `promptSceneText()` caps one scene at 1,000 chars (head+tail) so a dense scene cannot blow the call.
- **Malformed prompts counted as valid.** Only non-empty strings are accepted, scene numbers compare as strings, and prompts are capped at 6,000 chars. `{prompt:{text:...}}` now fails closed instead of sending `[object Object]` to Flow.
- **No-account/offline-cloud silently used narration text.** The last-resort substitute was removed; every path now throws `AG_PROMPTS_NOT_GENERATED` before Flow.
- **Planner accepted 70% word-bag coverage and reordering.** `ensureNarrationCoverage()` now requires the exact ordered token sequence or restores the source text.
- **Cloud planner sent the whole script in every chunk context.** It now sends a bounded `chunksDigest()` (max 998 chars in the 78k-char test).
- **Mixed-source jobs used only the AI subset for context.** `makeAiImages(..., { allScenes })` now builds the bible/digests from the whole video while Flow still receives only AI scenes.
- New gate `scripts/test-long-script-audit-r53.js` (11/0) covers all of the above; `test-long-script-context-r53.js` is now 18/0 with dynamic counts.
- Live proof: 2 accounts online; bible 2,001 ms (2 characters, 8 beats); 24/24 unique prompts in 6,607 ms; Flow failed 0; no browser opened.
- Final matrix: context 18/0, audit 11/0, account health 13/0, blocked create-video 5/0, planner 18/0, fallback PASS, syntax 294/0.

## ROUND 53 audit pass 2 — 12 more defects, all fixed
- **P0 hard crash:** `buildStoryboard` used `shouldAbort` but never received it. Added it to the call and destructuring. Uploaded-voiceover jobs and pause/cancel during caption sync no longer throw `ReferenceError`.
- **P1 resume data loss:** `state.liveScenes` was captured before pacing/template resolution, which return clones. Pause then saved pre-clone scenes without voice/image paths, so resume re-rendered Flow images and could lose voice paths. `state.liveScenes` is re-pointed after template resolution.
- **Cloud planner seam off-by-one:** `chunksDigest(chunks, i + 2)` labelled the NEXT chunk as “immediately before”. Now `chunksDigest(chunks, i)`; audit asserts the context never contains its own current chunk.
- **Blocked account could fall through to cloud:** cloud fallback now requires no account-level `agPromptError` AND no saved Antigravity token (`hasAnyAntigravityToken`), so stale health cannot leak the job to cloud.
- **Progress jumped/froze:** prompt writing and Flow shared one `part.ai` slot. Added `part.prompt` at 10% of the AI share; prompt progress counts only prompts actually written; repair base is the real written count.
- **Short/blank prompts counted as valid:** `hasGeneratedPrompt()` now requires >=40 chars and rejects `N/A`, `x`, `TBD`, etc. Cleaned prompts that become empty stop before Flow with `AG_PROMPTS_NOT_GENERATED`.
- **Checkpoint ignored aspect/style:** prompt signature is now `v3` and includes aspect ratio, preset, shot direction and style, so a 16:9 checkpoint cannot be reused for a 9:16 retry.
- **Forward digest mislabelled the ending:** `scenesAheadDigest()` now quotes the NEXT line as “the next line of the video”, not the final line as “immediately before”.
- **Planner discarded successful chunks:** an account error in a later chunk now keeps all earlier AI-planned chunks and splits only the unplanned ones locally.
- **Cloud prompts were not checkpointed / no progress:** cloud path now saves `image-prompts.partial.json` after each batch and reports prompt-phase progress.
- **Batch budget ignored template text:** `sizePromptBatches()` now includes `shot_direction` and motion-cue length, not just narration.
- **Bible object fields became `[object Object]`:** locations/beats accept `{name,cue}` / `{text,beat}` shapes and cache clean strings.
- Audit gate expanded from 11 to 21 checks, including HALTED, shouldAbort wiring, aspect invalidation, forward digest, bible object fields, partial planner merge, final `state.liveScenes`, cloud checkpointing, blocked-never-cloud, and template-aware batching.
- Verification: context 18/0; audit 21/0; account health 13/0; blocked Create Video 5/0; planner 18/0; fallback PASS; per-account Test PASS; local-only PASS; syntax 294/0.
- Live after pass 2: 2 accounts online; bible 2,151 ms (2 characters, 8 beats); 24/24 unique prompts in 6,918 ms; Flow failed 0.

## ROUND 54 — Groq caption 429 cooldown
- One Groq HTTP 429 no longer becomes a request per scene. `groqCaptionEngine.js` keeps a process-wide cooldown (60s default, `Retry-After` respected, 120s cap) and stops retrying 429 immediately. Transient 5xx/network errors still get one paced retry after 2 seconds; 401/403 and 429 are never retried.
- `sttAligner.groqWords()` checks the cooldown before any network call and returns null during it, so `alignScenes()` uses bundled whisper / estimated timeline without repeating the 429 warning.
- Reference `a-b-v4` caption path compared: one merged narration transcription (or bounded ≤1h chunks), cached SRT, `.words.json`, bounded retries, narration-text local fallback, no per-scene Groq fan-out.
- Gate `test-round29-groq-captions.js` expanded 35 → 41 checks; all pass. Syntax 294/0; long-script gates 18/0 and 21/0 unchanged.

## ROUND 55 pre-build ledger
- `PLAN.md` — added ROUND 55 intake, read-only reference constraints, task graph, file ownership and acceptance criteria.
- `CONTRACT.md` — froze the 8-stage Analyze event contract, 13-tab order, per-tab action boundaries, persisted additions and evidence rules.
- `UI_PLAN.md` / `UI_ISSUES.md` / `UI_CHANGES.md` — added reference screenshot direction, design tokens, initial UI-333..UI-346 audit and baseline evidence ledger.
- `screenshots/before/control-room-reference/` — eight user-supplied reference screenshots saved with descriptive filenames.
- `screenshots/before/round55-control-room-baseline/` and `screenshots/before/round55-control-room-tabs/` — 45 fresh current-app screenshots plus metrics at 375/768/1440.
- No product source, IPC, engine or stored user data changed in this pre-build pass; reference workspace remained read-only.

## ROUND 55 — Hybrid caption flow (merged Groq + local fallback)
- `src/engine/groqCaptionEngine.js` — added typed `GROQ_AUTH`, a process-wide auth-disable flag, `isAuthDisabled()` and `clearGroqState()`; 401/403 is never retried and stays disabled until the key is saved/cleared or a key test succeeds. Existing 429 cooldown, upload cap and >1h chunking unchanged.
- `src/engine/sttAligner.js` — `alignScenes()` now performs one merged alignment pass for every scene needing timing: healthy Groq → scene-local timestamp mapping; any Groq failure → one local whisper pass; whisper failure/absence → narration-text pacing. No per-scene Groq fan-out. Added caption cache keyed by the ordered scene list, audio fingerprints, durations, voice engine and language; `captionWordsKey` invalidates the whole merged batch after any scene edit/reorder/audio change; provisional text timing is upgraded when Groq recovers.
- `src/engine/subtitleGenerator.js`, `src/engine/ffmpegRenderer.js`, `src/app/assets/js/editor-desktop.js` — trust `wordTimesSource === 'text'` alongside `'whisper'`/`'tts'`, so fallback captions render in ASS and preview without a second recognition pass.
- `main.js` — Groq key save/clear and successful key test now call `clearGroqState()` so a new key is never blocked by the previous key's auth/rate-limit state.
- `scripts/test-round29-groq-captions.js` — expanded to 61 checks covering auth no-retry, key-change reset, one merged local/Groq pass, global-to-scene mapping, scene-local times, cache reuse/disk-restore/invalidation, text-pacing fallback, concat-failure fallback, Groq recovery upgrade, ASS styling, abort/key hygiene and >1h chunking.
- Audit pass fixes: cache-hit path now reads the saved word arrays directly; `buildCaptionAudio()` failure now takes the narration-pacing fallback instead of throwing; ROUND 54 retry wording and the `subtitleGenerator.js` trust comment were corrected.
- Final gate: caption 61/0, syntax 295/0, long-script context 18/0, audit 21/0, account health 13/0, blocked Create Video 5/0, planner prompts 18/0, Antigravity fallback PASS, per-account Test PASS, local-only PASS. No `.exe`, install or publish performed.

## ROUND 55 — reference-parity Control Room integration closure
- `src/app/index.html` — added scoped `control-room.css` / `control-room.js` / `ap-settings.js` and the visible 13-tab Control Room shell; hidden `home` retained only for compatibility.
- `src/app/assets/js/autopilot-v2.js` — 14 keys (hidden home + 13 visible tabs), `data-ap2-local` duplicate-dispatch guard, tracker-preserving panel refresh, and genuine one-dispatch-per-control behavior.
- `src/app/assets/js/ap-home.js` — one-time stage-event subscription with action/channel filtering, monotonic 8-step tracker, active-step highlighting, terminal-state finalization, and ignore-late-events protection.
- `src/app/assets/js/ap-research.js`, `ap-channels.js`, `ap-content.js`, `ap-ops.js`, `ap-settings.js` — rebuilt Research/Transcripts, Niche/Script template/Channel creation/Settings, Video ideas/Metadata/Thumbnail template, Jobs/Publishing/History/Daily; removed no-op controls and fake generation; all primary actions route through real IPC.
- `src/app/assets/css/control-room.css` — scoped dark two-pane design system, tracker motion/progress, reduced-motion handling, and complete `ar-*` primitive layer for buttons, inputs, cards, steps, chips, notices, tables, panels and diagnostics.
- `src/engine/autopilotEngine.js`, `autopilotStore.js`, `autopilotAiWorkspace.js` — eight canonical stage definitions, flat typed stage events with `actionId`, `channelId`, `completed/total`, `at` and typed errors; persisted additive fields with `SCHEMA_VERSION` still 1; AI failure stage/retryable propagation.
- `main.js`, `preload.js` — stable per-action `actionId`, research and AI stage events, flat event forwarding (no double wrapping), and typed error detail.
- `scripts/test-round55-control-room.js`, `qa-round55-control-room.js` — static contract plus real-Electron proof of running tracker, 13 tabs × 3 widths, exact per-tab dispatches, reduced motion, saved-state readback and zero console errors.
- Legacy harnesses `test-autopilot-ui.js`, `test-autopilot-variety.js`, `qa-autopilot-home-interactions.js`, `qa-round45-one-click.js`, `qa-round46-second-channel.js`, `test-round46-second-channel.js`, `test-autopilot-one-click.js` — updated for 13 visible tabs + hidden home, 8 stages, scoped Metadata visibility and exact handoff assertions.
- Review loop closed 20 findings (18 BUG-788..BUG-805 plus UI-347/UI-348) with two fresh diff-scoped reviewer passes; no open ROUND 55 bugs at that point.
- Final gate: syntax 298/0; static R55 76/0, R46 32/0, Autopilot UI 93/0, variety 91/0, one-click 27/0; Electron R55 201/0, R45 60/0, R46 83/0, home interactions 24/0. Evidence `screenshots/after/round55-control-room/` (42 PNGs + evidence JSON), real running frame before done frame, zero fallbacks, zero console errors. No `.exe` build; reference workspace untouched.

## ROUND 55 — final A–Z re-audit closure
- Five fresh reviewers (shell/UI, engine/bridge, harness/evidence, ledger, visual/regression) audited every ROUND 55 edit and found 24 tracked findings (19 BUG-806..BUG-824 plus 5 UI-349..UI-353). All were fixed and verified; see `BUGS.md` and `UI_ISSUES.md`.
- Product fixes: truthful tracker finalization in both Analyze paths; late-event terminal guard; single stage-event owner; canonical stage on every early AI failure; real `channel_creation` failure; persisted angle/brand fields; exactly 13 `test-all` checks; safe absolute video links; actionable copy; toast dedupe; single-canonical active tracker row; progress-ring animation; natural pluralization; readable mobile GPU pill and tab scroller.
- Harness fixes: real animation assertion, exact one-dispatch assertion, non-null action-id assertion, retired-Variety contract cleanup, honest `post-action` screenshot names, and 14-tab/8-stage expectations in legacy harnesses.
- Final gate after fixes: syntax **298/0**; static R55 **93/0**, R46 **32/0**, one-click **27/0**, Autopilot UI **91/0**, variety **66/0**, workspaces UI **28/0**, variety integration **79/0**; Electron R55 **202/0**, R45 **60/0**, R46 **83/0**, home interactions **24/0**, autopilot flow **QA PASS ALL PASSED**. All three evidence JSONs have `fail=0`, zero fallbacks, zero console errors.
- Fresh screenshots were regenerated in `screenshots/after/round55-control-room/` and reviewed; the running frame shows a pseudo-element ring animation and the 375px captures show no clipping or unavailable copy. No `.exe`, install, publish, credentials, cookies, OAuth, or reference-workspace write occurred.

## ROUND 55 — post-closure fresh A–Z re-audit closure
- Five fresh reviewers (shell/UI, engine/bridge, harness/evidence, ledger, visual/regression) re-audited the closing edits and found 30 additional tracked findings: 27 BUG-825..BUG-851 plus 3 UI-354..UI-356. All were fixed and verified; no open ROUND 55 bug remains.
- Product fixes: HTTPS-only source links, truthful unreported-stage state, no spinner after failure, bridge-only research early failure, presenter-field persistence, eight preseeded stage rows, all new patch keys normalized, contiguous done-prefix progress, non-clipping mobile GPU pill, shared tablet/phone tab scrollbar affordance, and one `running` signal before engine-owned failures.
- Harness fixes: retired Variety constant removed, 13-tab mobile expectation, `actionId` recorded in evidence, orphan `running-1440` screenshots deleted, stale ledger counts/gate numbers corrected, and explicit static gates for scrollbars, running-before-failure, and failure-message presence.
- Final gate after fixes: syntax **298/0**; static R55 **99/0**, R46 **32/0**, one-click **27/0**, Autopilot UI **91/0**, variety **66/0**, workspaces UI **28/0**, variety integration **79/0**; Electron R55 **202/0**, R45 **60/0**, R46 **83/0**, home interactions **24/0**, autopilot flow **QA PASS ALL PASSED**.
- Regenerated `screenshots/after/round55-control-room/evidence.json`: `pass=202`, `fail=0`, `consoleErrors=[]`, `gestures.fallbacks=[]`, one active tracker row with `anim:'arStepSpin'`, final frame `state:'done'` with 8/8, and matching non-null `actionId` across actions and stage events.
- Cumulative ROUND 55 findings: **54 tracked** (46 BUG + 8 UI), all closed. No `.exe`, install, publish, credentials, cookies, OAuth, or reference-workspace write occurred.

## ROUND 55 — final R46 return-path and screenshot-integrity closure
- The last A–Z pass re-checked every edit made after BUG-851 with the same five workstreams and found 17 additional BUG findings (BUG-852..BUG-868) plus 3 UI findings (UI-357..UI-359); all were fixed and verified.
- Product fixes: persisted `avatarOn`/`aiMotionEnabled`, transcript Copy fallback, real YouTube handoffs, truthful success banners/toasts, contiguous progress, stale tracker reset, stale completion-toast cleanup, and a public `AutopilotUI2.showHome()` that returns to the saved-channel list.
- Harness/evidence fixes: non-vacuous hidden-tab and saved-state gates, live-surface CDP screenshots, stale PNG cleanup, panel-heading and SHA-256 distinctness gates, running-frame event pacing, and R46 final-view/final-hash gates.
- Ledger fixes: BUG-834 no longer freezes a random `actionId`, the daily memory note now says 24 tracked findings, and all final counts were regenerated from actual gate output.
- Final gates: syntax **298/0**; static R55 **111/0**, R46 **32/0**, one-click **27/0**, Autopilot UI **91/0**, variety **66/0**, workspaces UI **28/0**, variety integration **79/0**; Electron R55 **248/0**, R45 **60/0**, R46 **85/0**, home interactions **24/0**, autopilot flow **QA PASS ALL PASSED**.
- Cumulative ROUND 55 findings: **74 tracked** (63 BUG + 11 UI), all closed. No `.exe`, install, publish, credentials, cookies, OAuth, or reference-workspace write occurred; `SCHEMA_VERSION` remains 1.

### ROUND 56 - Control Room rebuilt to the Niche Copier reference
- Two tabs only: Analyze channel and Saved channels (count badge). Workspace rail, 13-tab strip, hidden overview tab and outer shell card removed.
- Analyze is one reference card plus a run-only 8-step tracker; one click runs research -> transcripts -> script template -> video ideas -> metadata -> thumbnail template -> channel creation -> saved through the existing engine (Antigravity account + saved YouTube Data API key).
- Saved channels are compact rows with View + AI analysis + icon delete; View renders all 13 phases for that channel inline, plus run stages, gallery and avatar cards.
- Bridge/engine hardening kept: separate research/transcripts stages, UI limits clamped, transcripts bridge-owned, newest yt-dlp wins, engine messages surfaced.
- Gates: static R56 26/26, static R55 113/0, live Electron E2E 39/39 on @alex_lastclimb, step probe 0 problems.
- No commit, no build, no credential copy beyond the isolated test profile.
- ROUND 57 — NEW src/engine/antigravityQuota.js: port of Antigravity-Manager's quota module (fetchAvailableModels + retrieveUserQuotaSummary, sandbox→daily→prod fallback, 403-with-project retry, loadCodeAssist tier, 2-min cache) — lead
- ROUND 57 — src/engine/antigravityManager.js: getQuotaOverview/describeQuotaBlock/prepareQuotaRouting/resumeExpiredQuotaPauses; chatCompletion routes by quota before the cascade and throws AG_NO_ACCOUNT with the exact "No other Antigravity account has quota left…" sentence; settings gain activeAccountEmail/quotaAutoSwitch/quotaPauses — lead
- ROUND 57 — main.js + preload.js: antigravity-quota and antigravity-quota-route IPC bridges — lead
- ROUND 57 — src/app/assets/js/antigravity.js + src/app/assets/css/settings-accounts.css: per-account/per-model quota bars, tier chip, In use/Standby/Paused/No quota left states, Auto-switch toggle, Refresh quota, red no-account banner; accounts card spans the full row at ≥560px — lead
- ROUND 57 — NEW scripts/test-round57-quota.js (26 checks), scripts/e2e/quota-probe.js (screenshots 1440/768/375), scripts/e2e/quota-route-live.js (real Google quota + real proxy pause + auto-restore) — lead
- ROUND 57 — evidence: screenshots/after/round57-quota/{01..07}.png + probe.json + route-live.json; round56c-probe re-shot 0 problems — lead
- ROUND 57b — measured the live quota payloads: `remainingFraction` is ONE weekly bucket per GROUP repeated on every model, and the 5h bucket (always ~100%) was hiding the weekly number. src/engine/antigravityQuota.js now keeps both windows, uses the limiting one, and flags grouped models as shared — lead
- ROUND 57b — NEW per account+model cooldown store (~/.vidpulse-studio/antigravity_model_cooldowns.json): a 429 "quota will reset after 149h34m54s" is invisible to both quota endpoints, so it is learned from the provider answer, persisted across restarts, and honoured by pickAccount/feasibleAccounts/rankCandidates; 404 → unsupported 24h, 503 capacity → 90s, any 2xx clears it — lead
- ROUND 57b — root cause of the CMD error the user reported: CLIProxyAPI stores the LAST error per credential, so one 404 on gemini-3.8-flash-high set `status: error`, classifyCredentialReason() mapped it to AG_AUTH and chatCompletion() refused to send anything while every other model was answering. Added an AG_MODEL/modelLevel verdict; getUnavailableReason() and getCredentialBlockReason() no longer treat a model-level refusal as a dead account — lead
- ROUND 57b — src/engine/antigravityManager.js failover rewritten: candidates come from rankCandidates() (proxy-advertised ∩ Google-available ∩ not cooling), the three-transient-failure break is gone (it ended runs on the old hardcoded trio before a healthy model was reached), a 100s budget bounds the walk, lastServedModel is remembered, and expected failover is console.log instead of console.warn — lead
- ROUND 57b — Connect Accounts now renders one row per shared quota group with a chip per model and its own state (ready / out of quota · resets in Xd Yh / busy · retrying / not offered by Google / no quota left), a count of cooling models, and a note explaining the shared budget; duplicated Google display names fall back to the model id — lead
- ROUND 57b — CSS: group separators drawn with ::before so a line never ends on a dangling dot, shared-budget note no longer collapses into columns at 375px, chips become full-width stacked rows on phones (no clipped model names), strip summary wraps instead of truncating — lead
- ROUND 57b — NEW scripts/test-round57b-quota-truth.js (21 checks), scripts/e2e/quota-probe-57b.js (8 screenshots at 1440/768/375, 0 problems), scripts/round57b-dump.js, scripts/round57b-probe-models.js, scripts/round57b-verify-live.js (real accounts: image model 429 → served by gemini-3-flash, both cooldowns 149.5h, no cascade failure) — lead
- ROUND 57b — gates: R57b 21/21, R57 26/26, R56 26/26, R55 113/0, ui-probe 0 problems (two-tab Control Room untouched); evidence screenshots/after/round57b-quota/ — lead

## ROUND 58 — per-stage tabs in saved-channel View
- `src/app/assets/js/ap-home.js`, `src/app/assets/css/autopilot-home.css` — saved-channel View now has 14 numbered per-stage tabs (1. Research … 13. Settings, 14. Run stages); one stage visible at a time while all 14 sections stay in the DOM. Utility cards are stage-scoped (template gallery -> Script template, presenter avatar -> Settings); clicking View always reopens on Research.
- Bugs found and fixed: (1) CSS/JS class mismatch (`.ah-stage-tabs` vs `.ah-detail-tabs`); (2) template gallery + presenter avatar remained visible on Research — now stage-scoped; (3) hidden utility cards relied on the browser default because they have no `data-ah-sec` — defensive CSS at `autopilot-home.css:155-158` now hides both `[data-ah-sec][hidden]` and `> .ah-card[hidden]`; (4) shell/rail entry paths bypassed `home-view` and could reopen a saved channel on the last-used stage — `AP2.home.openDetail()` now resets to Research; (5) `helpers.refresh()` replaced the clicked tab and dropped keyboard focus — focus is restored on the new active tab.
- Verification: `node --check` 110/0; ROUND56 static 26/26; ROUND55 static 113/113; jsdom/VM — 14 tabs, exactly one stage visible on each click, gallery only on Script template, avatar only on Settings, reopen resets to Research, keyboard focus restored; CSS braces balanced 388/388. `qa-shot-template-ui.js` aligned to the two-tab shell + Script template stage: 18/18 PASS. `qa-autopilot-home-visual.js` aligned to the two-tab shell and stage-scoped blocks: 18 shots, zero overflow/tab/clipped problems. Pre-existing legacy-harness drift unchanged: `test-autopilot-workspaces-ui.js` 20 PASS / 8 FAIL, `test-autopilot-ui.js` 73 PASS / 18 FAIL (both still demand the retired 14-tab Control Room). No build/publish. — builder-ops (builder-research, builder-ui, builder-qa)

## ROUND 59 — reference "1. Research" port (research-only)
- `src/app/assets/js/ap-research-insights.js` (new) — pure, dependency-free research insight module (`window.AP2.researchInsights`) with camelCase/snake_case pickers, null-safe metrics, escaping SVG helpers, and a UI-overridable palette.
- `src/engine/youtubeDataApi.js` — `fetchResearchContext()` now enriches search rows with real `videos.list` statistics (50-ID chunks, ISO duration parser, `optionalInt`); failures degrade with `statsUnavailable` + typed code instead of fabricated zero metrics.
- `src/engine/autopilotEngine.js` — research snapshot normalization, dual field aliases, null-last ranking, PKT timetable and schedule patterns, annotation carry-forward, and four research-only dispatch actions. No new IPC channel; `SCHEMA_VERSION` remains 1.
- `src/app/assets/js/ap-home.js` — live Research stage rebuilt with the reference UI: states, metrics, ranking/annotations, timetable, insights folds, brief and collections/borrow, snapshots, CSV export, heatmap with evidence drawer, best-slot decision, cadence timeline, plus a per-channel Research button and delegated actions.
- `src/app/assets/css/autopilot-home.css` — scoped `.ahr-*` styles for the Research phase only.
- `src/app/index.html` — loads `ap-research-insights.js` before `ap-home.js`.
- `scripts/test-research-parity-r59.js` (new), `scripts/test-autopilot-enrich-scope-r50.js` (repaired), `scripts/test-autopilot-channel-analysis-r48.js` (stale assertions updated).
- Verification: R59 78/78, R48 20/0, R50 9/9, R48 errors 11/0, one-click 27/0, R55 113/0, R56 26/26. Bugs BUG-876..BUG-884 found, fixed and verified. No build/publish. — lead

## ROUND 59 — Metadata stage parity (Metadata only; research untouched)
- `src/app/assets/js/ap-home.js` — saved-channel View stage `6. Metadata` now hosts the real `AP2.metadata` command center through channel-scoped helpers, with the former read-only summary as a fallback and `data-channel` for rebinding — builder-home.
- `src/app/assets/css/autopilot-home.css` — scoped `.ah-sec-metadata` layout: full-width prompt/inputs, wrapping toolbars/chips, readable panels/preview, and a 560px stacking fallback — builder-css.
- `src/app/assets/js/ap-content.js` — Metadata panel fixes: required placeholders checked against the prompt only, unknown placeholders scanned across prompt/tags/rules, safe save/generate ordering, edited result mirrored to top-level fields, and a real one-off result card with Copy all metadata — builder-content.
- `src/engine/autopilotEngine.js` — regeneration merges new metadata into the saved object instead of erasing the user's prompt, tags, rules, generated result and one-off brief — builder-engine.
- `src/engine/autopilotAiWorkspace.js` — `normalizeMetadata()` preserves bounded additive fields; the saved metadata brief reaches the metadata AI stage only; new `generateCustomMetadata()` produces strict-JSON one-video metadata with 15-25 tags and typed failure codes — builder-engine.
- `main.js` — metadata-only `context.metadataBrief` bridge before AI workspace generation, plus a real `metadata-oneoff` action (AI call + additive `metadata-save`, no new IPC channel) — lead.
- `scripts/test-round59-metadata.js` (new, 32 checks), `scripts/qa-autopilot-home-visual.js` (now asserts the Metadata stage at 1440/768/375), `ROUND59_METADATA_BUGS.md` (new ledger) — lead/qa-audit.
- Verified: Metadata harness 32/0; R48 Analyze 24/0; R49 AI workspace 24/0; syntax final run reported in ROUND59_METADATA_BUGS.md; R56 26/26; R55 113/0; R59 Video ideas 30/0; real-Electron visual probe 21 shots, EXIT=0, no stage failure; stubbed one-off generator success + four typed failure paths. Fresh A–Z re-audit added BUG-922 plus BUG-926/927/931 and harness fixes BUG-928..930. No build/install/publish/credentials.

### ROUND 62 resumed close-out (2026-12-01)
- `src/app/assets/js/ap-settings-stage.js` — prompts now persist through `channel.prompts`; reset clears channel overrides; imports keep legitimate nesting; bundle import is one atomic write.
- `src/app/assets/js/ap-home.js` — stage-8 style saves through allowed `brand.styleId`; numeric fields use bounded `cdNum()`.
- `scripts/test-settings-stage-r62.js`, `scripts/test-round62-channel-draft.js`, `scripts/test-autopilot-ui.js`, `scripts/qa-channel-draft-ui.js` — strengthened assertions and corrected two-tab contract.
- `scripts/qa-settings-stage-r62.js` (new) — real-Electron Settings proof at 1440/768/375.
- `scripts/.tmp-diag-r62-settings.js` removed as a stale duplicate.
- Final gates: syntax 402/0 (latest observed; count drifts as other workstreams add scripts); Settings 99/0; Channel draft 72/72; Autopilot UI 96/0; Settings Electron 22/22; Channel draft Electron 45/45; R55 113/0; R56 26/26; R59 30/0; transcripts 74/74; research 78/78. BUG-966..BUG-974 closed. No build/install/publish/credentials.

### ROUND 62 — Channel draft final A–Z closure
- `src/app/assets/js/ap-home.js` — "Re-run suggestions" now calls brand-only `cd-suggest` instead of the full `home-channel-start` chain; all brand prompt generators receive the live clicked textarea value plus a bounded `custom` flag; failed saves restore the pre-action workspace snapshot; create clears and persists the source draft after a real handoff; typed failure codes are shown in the stage-local error slot.
- `src/engine/autopilotEngine.js` — `brand-generate` renders custom prompt templates with bounded placeholders for names/description/logo/banner while leaving deterministic defaults unchanged.
- `src/app/assets/js/ap-settings-stage.js` — brand prompt defaults resolve from `ChannelDraftIntelligence.DEFAULT_PROMPTS`, removing the Settings/stage-8 drift.
- `src/app/assets/css/channel-draft.css` — added the scoped `.cd-select` control for the visual style selector.
- `scripts/qa-channel-draft-ui.js` — safe IPC defaults for every registered channel, toast clearing before capture, stage scrolled into view, and assertions for prompt wiring, style save, no research dispatch and rollback on failure.
- Final gates: syntax **402/0**; Channel draft static **76/76** and Electron **45/45** with no handler errors; Settings **99/0**; R55 **113/0**; R56 **26/26**; metadata **32/0**; video ideas **30/0**; transcripts **74/74**; research **78/78**. BUG-976..BUG-980 closed. No build/install/publish/credentials; `SCHEMA_VERSION` unchanged.

## ROUND 64 — YouTube Publishing (left-side nav)
- `src/app/assets/js/youtube-publishing.js` — private test upload, visible queue/live errors and thumbnail warnings, run-now for scheduled rows, destination-scoped defaults preserved on refresh, honest IPC error states, focused OAuth modal with Escape/focus restore, truthful disconnect/toast feedback, single-escaped errors, stale-link cleanup.
- `src/engine/youtubePublishEngine.js` — private test enforcement, future-only `publishAt`, correct result privacy, stuck-upload recovery, cancel-before-success, OAuth state/TTL/cancellation handling, short-token cache fix, oversized-response settle guard, thumbnail warnings in rows/events.
- `main.js` — one narrow branch so `youtube-progress` reaches the main window even when an anti-detect Chrome window is focused; all other channels unchanged.
- NEW `scripts/qa-youtube-publish-ui-r64.js` (22 checks) and `scripts/test-youtube-publish-engine-r64.js` (14 checks); before-fix reproductions were 13 renderer / 6 engine failures.
- Gates after fix: renderer 22/0, engine 14/0, legacy engine 22/0, syntax 343 files/0 fail, related YouTube gates green. Three fresh reviewers found 10 follow-on findings; all were fixed and re-verified. No build/install/publish/credentials/cookies/OAuth; `SCHEMA_VERSION` unchanged at 1.


## ROUND 63 — Anti Detect Browser A–Z (2026-12-01)
- `src/engine/antidetectEngine.js` — `openExtensions()` now fails when CDP fails; `revealStorage()` awaits `shell.openPath()`; Close reports `closed:false` honestly; `E_NOT_OPEN` is a known actionable code; `validateProxy()` rejects URL-like hosts and imported proxy files are revalidated; `opening` status is persisted/reset and guarded against a Chrome exit mid-setup; Close handles already-exited records.
- `src/engine/chromeLauncher.js` — Chrome App Paths lookup covers HKLM and HKCU including quoted values; SOCKS5 negotiates no-auth or user/password from the saved credentials, rejects >255-byte values, and focus retries briefly for a late main-window handle.
- `src/app/assets/js/antidetect.js` — Close shows an honest "already closed" message, the Opening pill renders immediately, one `opened` event owns the success toast, and the page heading reads "Anti Detect Browser".
- `src/app/index.html`, `main.js`, `preload.js` — renamed remaining user-visible label, short title and comments to Anti Detect Browser.
- NEW `scripts/repro-antidetect-a2z.js` — deterministic no-network reproduction with 17 checks; `scripts/test-antidetect-browser.js` handler window widened for the larger event handler.
- Verified: repro 8 bugs before → ALL CLEAR after; static 325/0; profile features 67/0; folders 49/0; extension import/export 68/0; real Chrome profiles 55/0; taskbar 34/0; Chrome features 12/0; visual harness exit 0; full syntax gate 402/0. No build, install, publish, credentials or reference-workspace writes.

## ROUND 62 resumed fix batch and ROUND 61 close-out (2026-12-02)
- `src/app/assets/js/ap-settings-stage.js` — Settings-care export/import now round-trips all 10 prompts through `channel.prompts` / `channel.thumbnailPromptInstructions` with a single bounded `channels-update` patch; the dead `state.settings.prompts` write is gone.
- `src/app/assets/js/channel-draft-intelligence.js` — added CommonJS export and `persistedHandleOf()` so UI and engine share one NFKD handle derivation.
- `src/engine/autopilotEngine.js` — `brand-create` consumes the shared handle helper; `brandGenerate()` separates `custom:true` from blank text and uses `titleCase()` at two typo sites.
- `src/app/assets/js/ap-home.js` — Channel draft uses presence checks for saved-empty prompts, wires style-suggestion helpers, surfaces bounded engine error detail, and `tt-auto-save` writes both top-level and nested auto-test flags on an explicit toggle.
- Harnesses: new Settings engine round-trip, Channel draft handle/style/empty-prompt/error checks, and Round 61 ON-direction toggle + reload regression.
- Final gates after A–Z re-audit: syntax 404/0; CDI 126/0; store 45/0; R62 static 100/100; R62 UI 46/46; Settings 135/0; Settings UI 22/22; thumbnail contract 228/228; thumbnail UI 61/61; thumbnail visual 23/23; R55 113/0; R56 26/26; metadata 32/0; video ideas 30/0; research 78/78; transcripts 74/74; Settings accounts 43/0; autopilot UI 96/0. No build, install, publish, credentials, cookies, OAuth or reference-workspace write; `SCHEMA_VERSION` remains 1.
- A–Z re-audit fixes: `ap-home.js` handle preview/hint now use `CDI.persistedHandleOf()` with a display-only `—` sentinel; `test-round62-channel-draft.js` adds cap/non-Latin behavioral checks and restores its fixture; ledgers reconciled to current gate counts. BUG-1115..BUG-1118 closed.

## ROUND 64 — exact source shot-template system (2026-12-02)
- `scripts/template-bridge-logic.ts` + `scripts/template-bridge-entry.tsx` — bridge the supplied source `templates.ts`/`presets.ts` and React `TemplateGallery` into a standalone CJS module and a classic IIFE bundle; mount/unmount, category, pick and favorite callbacks are exposed on `window.VPSourceTemplates`.
- `scripts/build-source-template-bundle.js` + `scripts/generate-source-template-data.js` — rebuild the exact source logic, compiled stylesheet and catalogue data from the supplied tree; regenerated data is now byte-stable (no wall-clock timestamp).
- `src/engine/vendor/source-templates.cjs`, `src/app/assets/js/source-template-gallery.bundle.js`, `src/app/assets/js/source-templates.styles.js`, `src/app/assets/js/shot-templates.data.js`, `src/app/assets/js/source-templates.data.js`, `src/app/assets/css/source-template-host.css` — generated/port artifacts loaded by the app.
- `src/engine/shotTemplateEngine.js` — uses the exact source catalogue and scorer, keeps VidPulse's 18-mode motion policy, and passes source style/strength/favorites into `SceneCtx`; `random` AI motion no longer flattens template variation.
- `src/app/assets/js/ap-home.js`, `src/app/assets/js/dashboard.js`, `src/app/index.html` — mount the source gallery on the Autopilot template stage and Create Video picker; preserve toggle, pick, favorites and project-handoff flows.
- `src/engine/autopilotEngine.js`, `src/app/assets/js/desktop-adapter.js` — propagate `template_style`, `template_strength` and `template_favorites` from channel/job into render payloads.
- `src/app/assets/js/motion-profiles.js` — explicit renderer mappings for all 78 exact-source motion bases, including the 15 that previously fell back to `zoom_in`.
- NEW `scripts/qa-source-template-ui.js`, `scripts/test-source-template-backend.js` — real-Electron 21/0 visual contract and exact-source 9/0 backend contract; `scripts/test-shot-templates.js`, `scripts/test-round23-wiring.js`, `scripts/test-motion-wiring.js` updated for 1,348 templates and the combined-flag cases.
- Verified: static 44/0 + 9/0 + 28/0 + 16/0 + syntax 404/0; Electron 21/0 at 375/768/1440, zero overflow; deterministic regeneration diff clean. No `.exe` build, install, publish, credentials, cookies, OAuth or reference-workspace writes.

### ROUND 64 second A–Z audit
- `scripts/template-bridge-entry.tsx` — favorite star handling moved before the tab early-return; pin/unpin now reaches `onFavorites`.
- `src/app/assets/js/motion-profiles.js` — zoom-out rules precede zoom-in so `kenburnsrev` cannot be swallowed by `kenburns`; 15 source-base directions asserted explicitly.
- `scripts/build-source-template-bundle.js` — destination derived from `__dirname`, source overridable via `VIDPULSE_SOURCE_TREE`, stylesheet discovered by glob, and compiled source CSS preserved verbatim including its harmless root-absolute font URLs.
- `src/app/assets/js/shot-template-ui.js` — fallback preview `motionKind()` aligned with renderer directions for the newly mapped source bases.
- `scripts/qa-source-template-ui.js` — added `frame-unique/*`, `console-clean`, live `favorite-sync`, unclipped capture fallback, short-capture diagnostics, and explicit `win.destroy()` teardown before `app.exit()`.
- `scripts/test-motion-wiring.js` and `scripts/test-shot-templates.js` — added direction, favorite-wiring, source-CSS-preservation, portability, harness-fatal, payload-context and fallback-preview assertions.
- Final verified counts: motion 45/0, backend 9/0, template 34/0, round-23 16/0, syntax 404/0, Electron 32/0. No `.exe` build, install, publish, credentials, cookies, OAuth or reference-workspace writes.

### ROUND 59 Metadata resumed close-out (2026-12-02)
- `scripts/qa-autopilot-home-visual.js` — split the collapsed IPC stubs; added a bounded `withTimeout()` helper; bounded the rAF settle, metrics collection and all capture calls; removed the unstable CDP `Page.captureScreenshot` path and made bounded native `capturePage()` the only capture path with four stale-frame retries.
- Ledgers updated: `ROUND59_METADATA_BUGS.md`, `BUGS.md`, `BUG_REPORT.md`; five harness defects BUG-1212..BUG-1216 closed, no product-code change in this resume.
- Verified: Metadata 32/0; Analyze R48 24/0; AI workspace R49 24/0; research parity 78/78; R55 113/0; R56 26/26; `final-gate-syntax` 404 files / 0 fail; real-Electron visual QA 21 shots, `EXIT=0`, no STAGE or OVERFLOW warning; Metadata body/panel scrollWidth equals clientWidth at 1440/768/375. Screenshots in `screenshots/after/metadata-resume/`. No build, install, publish, credentials, cookies, OAuth or reference-workspace write; `SCHEMA_VERSION` remains 1.

## ROUND 66 — render source templates and retention overlay (2026-12-02)
- `src/engine/ffmpegRenderer.js` — added opt-in `templateVisualFilter()`, source film-look grades, source-layout frame, all 22 visual retention-base cards, a stable red accent bar, `templateOverlays` pass-through, bundled-font export for captions-off renders, sound-design cue mapping, overlay-gated cue compilation, and a silent lavfi base for cue-only mixes.
- `src/engine/localPipelineWorker.js` — persists `retentionTemplatesEnabled` and `templateOverlaysEnabled`; `renderStoryboard()` honours either flag before calling the renderer.
- `scripts/qa-template-overlay-wiring.js` — NEW static gate for grade/card compilation, all 22 visual bases, sound-design cue mapping, overlay-off audio neutrality and the 12-cue cap; 14/0.
- `scripts/qa-create-video-ai-e2e.js` — added durable-flag, source-look, template-motion, all-family and cue on/off assertions plus a same-assets control render; verifies encoded accent pixels, saturation and audio levels; 52/0 final.
- `scripts/qa-retention-render.js` — updated the sound-design contract from "always silent" to eight mapped bases × three variants = 24 real cues; 124/0.
- Final MP4 `screenshots/after/create-video-ai-e2e/create-video-ai-e2e.mp4`: 29.489909s, 1920×1080 H.264 + AAC, 24,764,228 bytes, captions off, source film look and retention cards visibly present. Control `control-no-overlays.mp4` proves the difference from identical AI images, voice and camera motion.
- BUGS.md BUG-1519..BUG-1528 closed; syntax 418/0. No build, install, publish, credentials, cookies, OAuth or reference-workspace write.

### ROUND 66 intake — no product files changed yet
- State ledgers only: `PLAN.md`, `CHANGES.md`, `BUGS.md`, `CONTRACT.md` received ROUND 66 intake sections. No product code, UI, engine, or harness file has been edited in this round yet.

### ROUND 66 parallel build — merged builder/fixer ledgers
- `src/engine/youtubeClipEngine.js` (NEW, builder-engine + fixer-engine) — source URL validation, atomic `schemaVersion:1` state, yt-dlp auto-install/update via `VideoDubber.ytDlp()`, newest un-downloaded 16:9 long-video selection with video-ID dedupe, sequential non-overlapping random 180–240s 1280x720 H.264/AAC clips with original audio, on-demand cached Antigravity metadata (English 60–70 char high-CTR title + exactly two-line description), random clip reservation, global SHA-256 duplicate ledger, idempotent commit, exhaustion cleanup, `savePrivacy()` export, and `setTestHooks()`.
- `src/engine/youtubeChannelManager.js` (builder-upload) — `networkUploadVideo()` now lazily calls `youtubeClipEngine.authorizeUpload()` before any network request, returns `duplicate-upload` early, calls `commitUpload()` after success and `releaseUpload()` on failure; legacy network/privacy invariants unchanged.
- `main.js` (builder-bridge) — added `getYoutubeClips` lazy getter and four IPC handlers: `ytc-clips-state`, `ytc-clips-source-save`, `ytc-clips-pick`, `ytc-clips-prefs-save`.
- `preload.js` (builder-bridge) — exposed the four matching named `electronAPI` wrappers; no raw IPC exposure.
- `src/app/assets/js/youtube-channels.js` (builder-ui) — global source/status card, remaining-clip count only (no clip list), clickable storage reveal, count-only auto-clip card, one-shot auto-pick on Upload network tab, editable generated title/description, `clipId` in upload payload, post-success next-clip pick, public default and persisted privacy choice.
- `src/app/assets/css/youtube-channels.css` (builder-ui) — `#view-ytchannels`-scoped source/clip cards and 860/720px responsive rules.
- `scripts/test-youtube-clips.js` (NEW, builder-qa + fixer-engine) — 91 hook-driven static checks covering source validation, candidate filtering/dedupe, clip planning and ffmpeg args, on-demand metadata repair/fallback/AG codes, cross-Gmail duplicate block, idempotent commit, exhaustion cleanup, privacy persistence, IPC/bridge/UI wiring, and upload authorize/commit/release order.
- `scripts/qa-youtube-clips.js` (NEW, builder-qa + fixer-qa-electron) — 29 real-Electron checks with count-only UI, source save, storage reveal, auto-pick, editable title retention, duplicate error, `clipId` payload and no-overflow screenshots at 1440/768/375.
- `scripts/test-youtube-channels.js` (builder-qa) — stale `accounts-ui-card` assertion corrected; 57/0.
- `scripts/qa-youtube-channels.js` (fixer-qa-electron) — ROUND 66 IPC stubs, `yt-data-key-status`, corrected generic stub shapes and meaningful Connect Accounts card assertion; 25/0 with zero console errors.
- `scripts/test-youtube-network-actions.js` (fixer-qa + fixer-qa-electron) — distinct challenge fixture, isolated clip-engine root, and ROUND 66 IPC stubs; 19/0 on repeated runs.
- `scripts/qa-youtube-network-actions.js` (fixer-qa-electron) — ROUND 66 IPC stubs with isolated clip store; 29/0 with empty stderr.
- `screenshots/after/youtube-clips/youtube-clips-{1440,768,375}.png` — new UI evidence.
- Private ledgers `ROUND66_CHANGES_builder-{engine,upload,bridge,ui,qa}.md`, `ROUND66_CHANGES_fixer-{engine,qa,qa-electron}.md` — per-agent change records, merged here.

### ROUND 66 final fix loop and verification
- `src/engine/youtubeClipEngine.js` — upload-log matching now requires `sourceVideoId` as well as reused clip ID; `inflight` reservation is synchronous before the first await; `releaseUpload()` clears hash-keyed manual slots via `hashFileSync()`.
- `src/engine/youtubeChannelManager.js` — `releaseClip()` passes `videoPath` so manual-upload reservations are released on failure.
- `src/app/assets/js/youtube-channels.js` — source-save clears stale clip form values; post-upload auto-pick repaints before selecting the next clip; privacy preference has a pending guard against in-flight loads.
- `scripts/test-youtube-clips.js` — added cross-video clip-ID, concurrent-authorize, manual-retry, non-first random-pick, failure-path release, and `videoPath` wiring checks (120/0).
- `scripts/qa-youtube-clips.js`, `scripts/qa-youtube-channels.js`, `scripts/qa-youtube-network-actions.js` — added enforced zero-console-error gates; the clip harness now returns clip-specific metadata and asserts post-upload next-clip values (32/0, 26/0, 30/0).
- `BUGS.md`, `PLAN.md`, `CONTRACT.md` — all ROUND 66 findings BUG-1600..BUG-1616 closed and verified; stale duplicate/ceiling notes reconciled.
- Final gates: syntax 423/0 (current count includes unrelated R67 scripts that appeared outside this round); static clips 120/0, channels 57/0, network actions 19/0; Electron clips 32/0, channels 26/0, network actions 30/0, all with zero console errors. Regression probe: removing the UI repaint produced 31/1; restoring it produced 32/0.


