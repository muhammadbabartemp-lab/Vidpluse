# PLAN.md — Task Graph (TikTok + Google Vids integration into VidPulse AI Studio)

Source project to extract from: `E:/Muhammad Babar/DESKTOP-EGN72E6/Data/C/Users/Muhammad Babar/Documents/GitHub/a-b-v4`
Target project: `D:/Downloads/Vidpluse`

## Assumptions
- "Model assignment" section exists in VidPulse settings; the new TikTok accounts UI goes below its "fallback routing" area.
- Google accounts flow in VidPulse (persistent browser profile + customized UI, used by Google Flow AI-images) is the TEMPLATE for TikTok and Google Vids.
- TikTok voices use TikTok TTS via TikTok cookies/session; Google Vids voices use Google account session (similar to Google Flow).
- No Electron .exe build in this pass — user manually tests first, then requests the build.

## Tasks

| ID | Task | Area | Owner | Difficulty | Depends | Status |
|----|------|------|-------|-----------|---------|--------|
| T1 | Extract TikTok voice model list + cookies/session logic from a-b-v4 | EXTRACT | done (scout report; seeds copied to src/engine/vids_request_template.json + seedTiktokVoices.json) |
| T2 | Extract Google Vids voice models + gvids_accounts.py account logic | EXTRACT | done (scout report) |
| S1..S4 | Scouts | SCOUT | done (4 reports) |
| B1 | TikTok account manager + TTS engine + voiceEngine routing (tiktokAccountManager.js, tiktokTtsEngine.js, gvidsAccountManager.js, gvidsTtsEngine.js, voiceEngine.js) | ENGINE | builder A (general-purpose-2) | Hard | S* | done |
| B2 | IPC wiring main.js + preload.js (16 channels + 2 events) | WIRING | builder B (general-purpose-1) | Medium | CONTRACT | done |
| B3 | antigravity.js TikTok + Google Vids account cards below fallback routing | FRONTEND | builder C (general-purpose-3) | Medium | CONTRACT | done |
| B4 | dashboard.js + tools.js provider tabs, voices fetch, preview | FRONTEND | builder D (general-purpose-4) | Medium | CONTRACT | done |
| R1/R2/R3 | Review diff (bug hunt) | REVIEW | 3 reviewers (R1 completed; R2/R3 fresh after credit top-up) | - | B1..B4 | done |
| F1 | Fix 15 bugs (BUG-001..015) | FIX | lead + fixer agent | - | R1/R2/R3 | done |
| V1 | Verify fixes + final checks | VERIFY | V1 + final verifier + lead | - | F1 | done — all bugs verified, syntax/routing/catalog/language/process-leak checks pass |

## Status log
- 2026-11-27: Plan created. Scouts spawned (A/B/C/D + external extractor).
- 2026-11-27: Build complete; 15 bugs found and fixed across 2 review loops; all verified. Exit condition met except user manual run + requested .exe build (next turn).
- 2026-11-27 17:40: ROUND 2 (user manual run feedback): fix wrong TikTok Studio URL (404) + investigate duplicate Chrome spawns / cache Access-denied errors. Team: 2 parallel agents (URL fixer + spawn investigator), then fixer + verifier.
  - DONE: Fixer A corrected STUDIO_URL (BUG-016, verified); Investigator B attributed duplicate spawns and cache errors (BUG-017/018/019).
  - DONE: Fixer C = both account managers (visible-window registry + ensureSession mutex + remove cleanup); Fixer D = antigravity.js (add/open-studio double-click guards).
  - DONE: 2 fresh verifiers (46/46 engine harness checks + 16/16 renderer paths, all IPC channels matched); 3 verifier-identified low issues resolved or accepted as documented risks (BUG-020/021 fixed, RISK-001/002 accepted).
  - NEXT: user manual re-test with run.cmd; .exe build still pending user request.
- 2026-11-27 18:11: ROUND 3 (user manual run success + new bug): audio generation works, but user cannot focus/enter the browser profile that opens (taskbar click shows nothing) for both TikTok and Google Vids; startup still logs cache Access-denied BEFORE any new spawn, and two visible TikTok spawns appear. Team: 2 parallel investigators, then fixers + verifiers.
  - 18:14 USER ADDITION: when audio generation finishes, the generation browser profiles must CLOSE automatically for both providers (same as Google Flow). Added to Fixer E2 scope.
  - DONE: 2 fresh verifiers (V4 18/18 lifecycle assertions, V5 cleanup + integration all verified). V4 found BUG-026 (ensureSession racing another lease) — fixed by lead with mayRefresh guard; harness re-verified. User confirmed root cause of startup cache errors: an older .exe instance was running with the same profiles — new startup cleanup now handles stale processes automatically.
  - NEXT: user manual re-test with run.cmd; .exe build still pending user request.
- 2026-11-27 18:47: ROUND 4 (user manual run: repeated profile open/close during Google Vids audio). Evidence: dev log shows `[GvidsAccountManager] Spawning chrome.exe` for `google_user_9262` on 6 different CDP ports within ~2 minutes while voiceovers 1..264 keep succeeding. Pre-existing baseline: no lint/test npm scripts; `node --check` passes on all affected files; git repo initialized at 7954878.

## Round 4 task graph (BUG-027)
| ID | Sub-task | Owner | Files owned | Depends | Acceptance criteria | Status |
|----|----------|-------|-------------|---------|---------------------|--------|
| R4-A | Add job-level runner hold + idle grace to both session TTS engines | Builder A | src/engine/gvidsTtsEngine.js, src/engine/tiktokTtsEngine.js, scripts/test-runner-lifecycle.js | Scouts | (1) `beginSession()/endSession()` exported; (2) no `closeRunner()` while any session hold or active lease exists; (3) 5 sequential synthesizes separated by 200ms inside one session produce one runner acquisition; (4) `endSession()` closes after last lease; (5) un-pinned previews still close after idle grace | in_progress |
| R4-B | Hold the runner for the whole `VoiceEngine.synthesizeAll()` batch | Builder B | src/engine/voiceEngine.js | R4-A API contract (names fixed) | (1) TikTok and Google Vids jobs pin before workers start; (2) released in `finally` on success, error and STOPPED cancel; (3) other engines unaffected; (4) retryVoice / Voice Studio / dubber paths covered via synthesizeAll | done (builder reports 1/1 begin/end on forced STOPPED; verify in R4-D) |
| R4-C | Regression harness: spawn/close counts across a simulated batch | Builder A | scripts/test-runner-lifecycle.js | R4-A | Fails before fix, passes after; covers both engines, cancel/error paths, idle grace | in_progress |
| R4-D | Diff-scoped review + fix loop + verification harness | Lead + 4 fresh reviewers | state files | R4-A/B/C | Zero open P0-P2; syntax checks pass; contract matched | done — 31 bugs/risks in ledger, none open; 62-file syntax gate 0 failures; lifecycle 10/10, parallel 7/7, integration 2/2 PASS |

## Round 4 ADDENDUM (user 18:55, resumed 20:30): 50-way parallel session voices + persistent retries
New requirement, scoped strictly to `tiktok-*` / `gvids-*` voices:
- 50 scenes generated at once (Edge/Speechma/HeyGen concurrency MUST stay unchanged).
- If a scene's session-engine synthesis fails, retry the SAME provider repeatedly until it succeeds (bounded by `VIDPULSE_VOICE_RETRIES`, default 20, to avoid an infinite hang; `no-account` fails fast because it cannot be fixed by retrying). No fallback to Edge until those retries are exhausted.
- Do NOT restart the browser profile between successive 50-scene batches: the `beginSession()` hold already spans the whole `synthesizeAll()` call and must survive batch boundaries.
- Newly found BUG-028: on STOPPED/cancel, `endSession()` currently runs while sibling workers are still draining, so the idle timer can close the runner mid-drain and cause extra spawns. Fix with cooperative abort + wait for all workers to exit before releasing the hold.

| ID | Sub-task | Owner | Files owned | Acceptance criteria | Status |
|----|----------|-------|-------------|---------------------|--------|
| R4-E | 50-way concurrency, persistent retries, cooperative abort for session voices | Builder C | src/engine/voiceEngine.js | (1) `concurrencyFor('gvids-*'/'tiktok-*')` = 50 by default, env override; other engines unchanged; (2) session-engine failure retried up to 20 times with backoff before fallback; (3) STOPPED stops all workers and hold is released only after all workers exit; (4) integration harness shows 1 spawn across two consecutive 50-scene batches | done (builder reports 50/50/2, 3 attempts on injected failure, STOPPED drains workers; fresh harness pending) |
| R4-F | Parallel/retry regression harness | Builder D | scripts/test-voice-batch-parallel.js (new) | Harness proves 50 max concurrency, retries on injected errors, single spawn across batches, clean cancel; passes with `node scripts/test-voice-batch-parallel.js` | done (5/5 PASS: maxInFlight=50, scene7Attempts=3, spawns=1/closes=1, cancel clean, edge isolated) |

## Round 5 (user 20:57): Antigravity 503 / cloud-token fallback handling
User asked why the `Antigravity 503 MODEL_CAPACITY_EXHAUSTED` and `Invalid or expired token` log spam was not handled, and requested a parallel team. USER CLARIFICATION 20:59: they DID add their own Antigravity account in Connections, so the app should NOT contact the cloud server at all. Scope: CLIENT-SIDE handling only — do not claim a server/VPS fix. Acceptance: (1) find why a connected account is reported as `no auth available` and fix that path if client-side; (2) when the user's Antigravity account is connected, do not fall back to cloud AI (or make it opt-in) — use local sentence split instead and keep all text; (3) auth_unavailable / no-capacity stops the remaining cascade attempts instead of retrying each model; (4) one concise user-facing status line replaces repeated raw JSON; (5) current graceful fallbacks still keep all text (no dropped scenes). Server-side JWT repair remains BACKLOG.

| ID | Sub-task | Owner | Files owned | Status |
|----|----------|-------|-------------|--------|
| S5-A | Scout: Antigravity cascade + 503 path | Scout A | read-only | done — 7-model cascade, `classifyProxyFailure` checks `no auth` BEFORE 503/capacity, so capacity errors are mislabelled AG_AUTH and try every model |
| S5-B | Scout: cloud token / scene-planning + auth | Scout B | read-only | done — 10 parts = 2-worker chunking, no authDead flag, no client token refresh; fix in localPipelineWorker.js |
| S5-C | Scout: UI status/log path + harness options | Scout C | read-only | done — `console.warn` captured per job, `onSource` used for scene-planning source, `onProgress` for prompts; pure Node harnesses in scripts/ |
| B5-A | Fix classification + cascade in antigravityManager.js | Builder E1 | src/engine/antigravityManager.js | in_progress |
| B5-B | Skip cloud AI when an Antigravity account is connected; authDead flag + one status line | Builder E2 | src/engine/localPipelineWorker.js, src/engine/apiClient.js | in_progress |
| B5-C | Regression harness for both changes | Builder E3 | scripts/test-antigravity-fallback.js (new) | in_progress |
| B5-D | Restart proxy after new account sign-in (new IPC + UI call) | Builder E4 | main.js, preload.js, src/app/assets/js/antigravity.js | done (handler/preload/renderer each 1, restart before refresh) |
| R5-V | Fresh diff review + low findings | 2 fresh reviewers + E2 follow-up | state files | done — no P0/P1/P2; 3 low findings fixed; 3/3 harness PASS |

FILE OWNERSHIP ROUND 5: E1 only antigravityManager.js (incl. `restartProxy()`); E2 only localPipelineWorker.js + apiClient.js; E3 only the new harness; E4 only main.js/preload.js/antigravity.js. Lead owns all .md files.

## Round 4 file ownership map
- Builder A: `src/engine/gvidsTtsEngine.js`, `src/engine/tiktokTtsEngine.js`, `scripts/test-runner-lifecycle.js`
- Builder B: `src/engine/voiceEngine.js` (only); API names fixed by CONTRACT.md
- Lead: `PLAN.md`, `CONTRACT.md`, `BUGS.md`, `CHANGES.md`, `LOOP_LOG.md`, `BACKLOG.md`, integration + verification
- No agent may edit another's files. Reviewers are read-only.

## Round 6 (user 22:42): fully local-only desktop build
User changed their site and requires: remove every first-party site link; no update checks; no stats; no cloud sync; any webapp changes stay only on this PC. Third-party services used for generation (Google, TikTok, Speechma, Edge, local Antigravity proxy) must keep working. Team: 3 investigators (main/renderer/local data), 3 fixers with disjoint file ownership, then fresh functional verifier + fresh diff reviewer.

| ID | Sub-task | Owner | Files owned | Acceptance criteria | Status |
|----|----------|-------|-------------|---------------------|--------|
| S6-A | Map main-process site connections | inv-main | read-only | all apiClient/OTA/master-key/stat/upload paths identified | done |
| S6-B | Map renderer/UI site connections | inv-renderer | read-only | resolveUrl chokepoint + all apiGet/fetch sites identified | done |
| S6-C | Map license/trial/presets/local storage | inv-local | read-only | offline startup/license/preset behavior specified | done |
| R6-A | Main-process offline lock | fix-main | config.js, ota/*, main.js, preload.js, package.json, apiClient.js, presetRedirect.js, assetManager.js, keygen scripts, new localOnly.js | no first-party network calls; OTA inert; local IPC added; legacy host blocked in session + node layers | pending final report |
| R6-B | Renderer offline lock | fix-renderer | api.js, auth.js, update-check.js, analytics.js, dashboard.js, account-summary.js, help-center.js, ai-images.js | fetch shim; no site resolveUrl; no update/stats network; local wording | done |
| R6-C | Local license/startup/presets | fix-local | index.html, both desktop-adapter.js, captionPresets.js, imagePresets.js | opens Studio offline; local master/offline session; trial consume local; cache/built-in presets | done |
| R6-V | Functional verification + fresh diff review | verify-offline + review-local | scripts/test-local-only.js (lead), read-only review | source scan, module harness, Electron network harness, existing harnesses all pass | in_progress |
| R6-BUILD | Version bump + Windows .exe rebuild | build-release | package.json/package-lock.json/dist + docs | new installer/portable with local-only build; verified versions/hashes | done — 1.1.53 setup + portable built, versions and asar markers verified |

FILE OWNERSHIP ROUND 6: fix-main owns all main-process/OTA/config/apiClient files; fix-renderer owns the listed renderer JS only; fix-local owns index.html/desktop adapters/preset caches only. Lead owns all .md files and scripts/test-local-only.js. No agent may edit another's files.

## ROUND 7 (2026-11-28): global video Settings + per-item quality actions

### Restated request and assumptions
- Add **Settings** to the main left sidebar; save one global video quality profile: resolution up to 1080p, FPS 30 / 24 / 29.97 / 23 (user said "23"; we include both 23 and 23.976), and a fully custom kbps (200–10000).
- Saved global values are defaults for every NEW video.
- My Videos and Active Jobs get a three-dot **Change quality…** action to override resolution / FPS / kbps for THAT item. For finished items this re-renders the same job id/MP4; for queued/working items it updates the stored spec for the next render/retry without interrupting the current work.
- The user explicitly withdrew aspect ratio changes ("sorry, not aspect ratio") — no aspect-ratio UI is added (BACKLOG).
- Local-only policy from ROUND 6 stays: no server calls; settings persist in `app.getPath('userData')/video-settings.json`.

### Baseline (recorded BEFORE edits, 2026-11-28 00:40 GMT+5)
- Branch `work/settings-video-export` created from clean `master`; no pre-existing worktree edits.
- `npm run build` PASS (electron-builder 25.1.8, exit 0, ~3m16s).
- No npm `lint`/`test` scripts exist. Substitute: `node --check` across main.js/preload.js/config.js/bootstrap.js/src/scripts = 0 failures.
- Existing harnesses: runner-lifecycle 10/10; voice-batch-parallel all PASS; antigravity-fallback 3/3; local-only 4/4. Electron offline-network harness not re-run in baseline (GUI harness; passed in ROUND 6).
- Pre-existing problems, NOT introduced by this round and NOT fixed here: package.json scripts reference nonexistent `scripts/fetch-binaries.js`, `fetch-fonts.js`, `build_package.js`; stale unused duplicate renderer copies under `src/app/js/`; two persistence roots (`~/.vidpulse-studio` vs Electron userData); server-side JWT endpoints unavailable (local-only by design).

### Acceptance criteria (definition of done)
- AC1: App has a Settings sidebar item; pane loads saved values, rejects out-of-range kbps and unsupported resolution/FPS, and saves values that survive an app restart.
- AC2: A newly created video uses the saved global resolution/FPS/kbps; the emitted FFmpeg command contains the chosen dimensions, FPS rational, and `-b:v <kbps>k` with no conflicting CRF/CQ quality flags.
- AC3: My Videos and Active Jobs both show a three-dot **Change quality…** action; saving it stores per-item values, shows the new values on the card, and re-renders finished items with the same job id/output path.
- AC4: Existing videos/jobs without stored quality keep working with 1080p/30/default bitrate; all existing harnesses and the Windows build still pass; zero open P0–P2 bugs in BUGS.md.

### Task graph
| ID | Sub-task | Owner | Files owned | Depends | Status |
|----|----------|-------|-------------|---------|--------|
| S7-A..D | 4 read-only scouts (structure, frontend, backend, exact area) | Scouts A–D | none | – | done |
| B7-A | videoSettings module + get/save IPC + enqueue merge + apply-job IPC | Builder A | config.js, main.js, preload.js, src/engine/videoSettings.js (new) | CONTRACT | pending |
| B7-B | thread quality into render; dimensions/FPS/captions/bitrate | Builder B | src/engine/ffmpegRenderer.js, src/engine/localPipelineWorker.js, src/engine/captionStyle.js, src/engine/subtitleGenerator.js, src/utils/hardware.js | CONTRACT | pending |
| B7-C | jobQueue accepts/persists per-job videoSettings + rerender path | Builder C | src/engine/jobQueue.js | CONTRACT | pending |
| B7-D | Settings sidebar item + pane + router maps + shared modal CSS | Builder D | src/app/index.html, src/app/assets/js/video-settings.js (new) | CONTRACT | pending |
| B7-E | three-dot Change quality in My Videos + Active Jobs | Builder E | src/app/assets/js/desktop-adapter.js | CONTRACT, B7-D CSS class names | pending |
| B7-F | Node regression harness | Builder F | scripts/test-video-settings.js (new) | CONTRACT | pending |
| I7 | Integration: build, syntax, harnesses, contract match, CHANGES.md | Lead | *.md | B7-A..F | done |
| R7 | 3 fresh diff-only reviewers | Reviewers R1–R3 | BUGS.md (via lead) | I7 | done |
| F7 | fix 4 reviewer bugs | Fixers A/B/C | done |
| F7/V7 | Fix open P0–P2, re-review, loop log, final commit | Lead + fixers | code + *.md | R7 | done |

### File ownership rules
- No two builders edit the same file. In particular: only Builder D edits `index.html`; only Builder E edits `assets/js/desktop-adapter.js`; the stale `src/app/js/desktop-adapter.js` copy is NOT edited (never loaded).
- Builder B may require `src/engine/videoSettings.js` but must not edit it. Builder C may require it but must not edit it.
- Lead alone edits PLAN.md / CONTRACT.md / BUGS.md / CHANGES.md / LOOP_LOG.md / BACKLOG.md.

Exit condition met 2026-11-28: all AC1–AC4 verified, zero open P0–P2, build/lint/tests pass, QA 4/4 flows PASS, final commit by Finalizer.

---

## ROUND 9 (2026-11-28 11:17 GMT+5): Autopilot Control Room + stock media repair

### Restated request and assumptions
1. Extract the complete A–Z Autopilot Control Room feature set from `E:/Muhammad Babar/DESKTOP-EGN72E6/Data/C/Users/Muhammad Babar/Documents/GitHub/a-b-v4` into VidPulse, including 13 live sections: Research, Transcripts, Niche choice, Script template, Video ideas, Metadata, Thumbnail Template, Channel creation, Jobs, Publishing, Run history, Daily history, Settings; also father/child channels, micro-niche/angle branding, scheduling, run controls and publishing.
2. Add **Autopilot Control Room** to the upper main-left taskbar (near Create Video) and a separate **YouTube Publishing** item at the bottom immediately above Settings.
3. Rebuild the UI in VidPulse's own professional style; do not copy the source layout.
4. Also repair the non-working generation options **Stock Images (Pexels & Pixabay)** and **HD Stock Videos (Pexels & Pixabay)** by porting the cookie-free scraper logic (Pexels/Pixabay APIs). Do NOT touch Web Images/Google image logic. Stock media needs no cookies.
5. No separate feature `.md` document; orchestration files only. Source repo is read-only. Local-only policy remains: only third-party provider APIs (Pexels, Pixabay, YouTube) are allowed; no first-party VidPulse server calls.

### Baseline recorded before edits
- Branch `work/autopilot-control-room` created from `work/settings-video-export` (clean at start).
- `node --check` on main.js/preload.js/config.js/bootstrap.js, all `src/**/*.js`, `scripts/*.js`, `ota/*.js`: 0 failures.
- Harnesses: runner-lifecycle PASS; voice-batch-parallel PASS; antigravity-fallback 3/3 PASS; local-only 4/4 PASS; video-settings PASS. One FFmpeg "Invalid data" line appears inside an existing harness's intentional bad-input case; suite still reports PASS.
- `npm run build` exit 0; produced `dist/VidPulse-AI-Setup-1.1.54.exe` and `dist/VidPulse-AI-Portable-1.1.54.exe`.
- Pre-existing problems (not fixed here): no npm lint/test scripts; stale duplicate renderer copies under `src/app/js/`; two persistence roots; non-atomic `jobs.json` writes; first-party server JWT endpoints unavailable by design; source app's 2s state polling and 6.6MB state file are performance risks.

### Difficulty and decomposition
| Task | Difficulty | Why |
|---|---|---|
| Autopilot engine/store/scheduler | Hard | 13 sections, father/child scoping, persistent state, run lifecycle |
| YouTube Publishing | Hard | OAuth + resumable upload + queue/schedule/progress, no existing upload code |
| Stock media | Medium | Plain HTTP APIs + ffmpeg fitting; keys and validation needed |
| IPC wiring | Medium | Many channels but one hot-file owner; contract fixes shapes |
| UI shell + Autopilot panes | Hard | 13 dense sections, reusable app styling, escape/empty/error states |
| Generation path repair | Medium | Route stock sources to new engine without touching Web Images |

### Acceptance criteria (definition of done)
- **AC1 Navigation:** Left taskbar shows `Autopilot Control Room` above My Videos (near Create Video) and `YouTube Publishing` immediately above Settings. Both open dedicated panes, get correct titles/hash/active state, and use existing theme tokens. Mobile sidebar closes on navigation.
- **AC2 Autopilot A–Z:** All 13 sections exist and are interactive; channel add/import/child creation, father→micro-niche/angle suggestions, branding drafts, idea studio, script/metadata/thumbnail templates, jobs board, run history/daily history, and settings are backed by persistent local state. Start/Pause/Stop and scheduling work; no 2s full-state polling.
- **AC3 YouTube Publishing:** Separate pane supports OAuth client config, connect/disconnect, test upload, per-destination settings, schedule/queue, start/retry/cancel/release, progress and completed YouTube links. Tokens are stored locally encrypted; no secrets printed/logged.
- **AC4 Stock media:** `stock_images` and `videos` selections produce real Pexels/Pixabay images/videos through the generation pipeline and editor search, with no cookies; API keys are configurable and masked; provider errors show clear messages; Web Images/Google image logic is unchanged (verified by diff).
- **AC5 Quality gate:** New Node harness(es) pass; all pre-existing harnesses still pass; `node --check` 0 failures; `npm run build` exit 0; zero open P0–P2 bugs; diff-scoped fresh review completed.

### Task graph and file ownership
| ID | Sub-task | Owner | Files owned | Depends | Status |
|---|---|---|---|---|---|
| R9-S1..S6 | 6 read-only scouts (source backend/UI, target frontend/IPC, source/target stock) | Scout agents | none | – | done |
| R9-B1 | Autopilot store, scheduler, engine dispatch | builder autopilot-engine | `src/engine/autopilotStore.js`, `src/engine/autopilotEngine.js`, `src/engine/autopilotScheduler.js` (new) | CONTRACT | done |
| R9-B2 | YouTube publish engine + renderer module | builder youtube-publish | `src/engine/youtubePublishEngine.js`, `src/app/assets/js/youtube-publishing.js` (new) | CONTRACT | done |
| R9-B3 | Pexels/Pixabay stock engine, key vault, scene assets | builder stock-engine | `src/engine/stockMediaEngine.js` (new) | CONTRACT | done |
| R9-B4 | IPC/preload wiring for all three engines | builder ipc-wiring | `main.js`, `preload.js` | CONTRACT + engine APIs | done |
| R9-B5 | Sidebar entries, panes, theme CSS, Autopilot UI | builder ui-shell | `src/app/index.html`, `src/app/assets/css/theme-v2.css`, `src/app/assets/js/autopilot.js` (new) | CONTRACT | done |
| R9-B6 | Route stock sources into generation/editor without touching Web Images | builder gen-route | `src/engine/localPipelineWorker.js`, `src/app/assets/js/editor-desktop.js`, `src/app/assets/js/dashboard.js`, `src/app/assets/js/desktop-adapter.js` | CONTRACT + B3 API | done |
| R9-H | Harnesses | lead + builders H1–H3 | `scripts/test-autopilot.js`, `scripts/test-stock-media.js`, `scripts/test-youtube-publish.js` (new) | B1..B3 | done (40/14/17 checks PASS) |
| R9-I | Integration: syntax, harnesses, build, CHANGES.md | lead | state files | B1..B6 | done (syntax 0 fails, 8 harness suites PASS, build exit 0) |
| R9-R | 3 fresh diff-only reviewers | reviewers R1–R3 | BUGS.md via lead | R9-I | done (10 evidence-backed bugs filed) |
| R9-F/V | Fix + verify loops, final commit | lead + fixers F1–F3 + fresh verifiers V1–V4 | code + state files | R9-R | done (11 bugs fixed and verified; final gate green) |

### Round 9 exit condition
Met 2026-11-28: AC1–AC5 pass; zero open P0–P2 bugs (BUG-101..111 all verified); syntax 0 failures; 8 harness suites PASS; Windows build exit 0; main navigation/Autopilot/stock key/YouTube flows verified by contract + harness checks. Final commit by lead.

**Ownership rule:** no two builders may edit the same file. Lead alone edits `PLAN.md`, `CONTRACT.md`, `BUGS.md`, `CHANGES.md`, `LOOP_LOG.md`, `BACKLOG.md`, `TEAM_LOG.md`. Reviewers are read-only. Never edit `src/app/js/*` stale copies, `dist/`, or the external source repo.

### Source evidence used for the port
- Autopilot backend: `Brain/Autopilot/autopilot.py` (Blueprint at `server.py:332-348`; 415 endpoints; `_public_state()` at `:1458-1608` and `:3284`), `state_contracts.py:13-95`, `control_room.py:17-32`, `niche_angle.py:28-339`, `idea_flow.py`, `channel_creation.py`, `youtube_publishing.py`.
- Autopilot UI: `templates/index.html:10966` (13 tabs), `:10695-10734`, `:11180-11488`, `:11573-11705`, `:12315-12792`, `:13052-13431`, `:13900-17139`; `static/autopilot_insights.js`.
- Stock: `Brain/scrapers/pexels_scraper.py:19-100`, `pixabay_scraper.py:21-99`, `_common.py:17-86`, `media_sources.py:34-160`, `media_fit.py:43-230`, `server.py:6930-7017`. Cookie-based Google Vids Picker code (`Brain/vids_media/`, `server.py:20179-20288`) is explicitly OUT OF SCOPE.

## ROUND 8 (2026-11-28 07:21 GMT+5): one-click release CMD

### Goal
Deliver a one-click Windows CMD that, in a single run: preflights the workspace, bumps the patch version, builds a fresh Electron **Setup** + **Portable** `.exe` for the new version, and verifies the outputs.

### Assumptions
- The app is **local-only** (ROUND 6 policy): NO online publishing, NO OTA/update-server interaction in the CMD.
- NO git commit or tag is created inside the CMD unless the user later asks explicitly.
- Version bump is patch-level only and touches exclusively the version fields in `package.json` and `package-lock.json`.

### Sub-tasks
| ID | Sub-task | Owner | Depends | Status |
|----|----------|-------|---------|--------|
| R8-S1 | Scout current version/build/release paths (read-only) | V1 scout | – | done |
| R8-CMD | One-click CMD: preflight → version bump → build → verify | CMD builder | R8-S1 | done |
| R8-VER | Version helper: patch bump limited to version fields in package.json/package-lock.json | Version helper builder | R8-S1 | done |
| R8-REV | Diff-scoped review of CMD + helper | Reviewer | R8-CMD, R8-VER | done — LF-only CMD fixed |
| R8-QA | Dry-run in a temp copy; confirm real version untouched | QA | R8-CMD, R8-VER | done — A/B/C PASS after fixes |
| R8-FIN | Final state files + commit | Lead (team dispatch offline) | R8-REV, R8-QA | done |

### Acceptance criteria (definition of done)
- **AC1:** The CMD fails fast on any failed check (preflight, version bump, build, verify) with a clear, actionable error message.
- **AC2:** The version bump modifies only the version fields in `package.json` and `package-lock.json` — no other content or files changed.
- **AC3:** The CMD builds and verifies both artifact names for the new version: `VidPulse-AI-Setup-<version>.exe` and `VidPulse-AI-Portable-<version>.exe`.
- **AC4:** A dry-run in a temporary copy succeeds end-to-end without touching the real project version.

### Round 8 exit
All AC1–AC4 verified 2026-11-28: sandbox A (happy path) exit 0 → 1.1.54 + both exes; sandbox B (harness failure) exit 1 before bump; sandbox C (missing artifact) exit 1 + version restored to 1.1.53 with no `.vp-bak` left. Real repo version remains 1.1.53; CMD is CRLF (175 CRLF, 0 bare LF). Manual outcome 07:45: user's first run was interrupted mid-packaging; lead restored from backups and re-ran successfully. Version now 1.1.54, both exes in `dist\`, backups removed. Future runs are user-owned.

### T5 baseline findings
Baseline captured 2026-11-28 by T5 (read-only); no fixes applied, no state files written.

- **Build (`npm run build` → `electron-builder --win`): PASS.** Exit 0, ~3m01s. Native deps rebuilt; NSIS + portable targets built. Artifacts: `dist/VidPulse-AI-Setup-1.1.54.exe` (406,329,829 B) and `dist/VidPulse-AI-Portable-1.1.54.exe` (406,077,597 B). `no signing info identified, signing is skipped` (cscInfo=null) — informational, not a failure.
- **Syntax check (`node --check`): PASS.** 84/84 project JS files (excluding node_modules, dist, build) parsed cleanly, 0 failures. Node v22.22.2.
- **Safe plain-Node harnesses: 8/8 PASS (each exit 0):** `test-antigravity-fallback.js` (A/B/C PASS all), `test-autopilot.js` (PASS all), `test-local-only.js` (PASS all), `test-runner-lifecycle.js` (all checks PASS, exit 0), `test-stock-media.js` (all checks PASS, exit 0), `test-video-settings.js` (PASS all), `test-voice-batch-parallel.js` (PASS all), `test-youtube-publish.js` (PASS all).
- **Not run (out of safe/plain-Node scope):** `scripts/test-offline-network.js` requires a real Electron GUI (`env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron ...`); `bump-version.js`, `keygen.js`, `fetch-binaries.js`, `fetch-fonts.js` mutate version/keys or download binaries — excluded as side-effecting.
- **Pre-existing failures: NONE.** Baseline is green across build, syntax, and all 8 safe harnesses.

---

### T6 UI rebuild plan

Source intent: "same like [a-b-v4] ... colors etc not because color etc our webapp us and only ui this use s do it" → rebuild the Autopilot Control Room UI from scratch: match the source app's section/feature structure, fields and workflows, but use VidPulse's own colors/style; UI only — no backend or logic changes.

Definitions of done (cross-cutting):
- UI parity: all 13 sections present & interactive (Research, Transcripts, Niche choice, Script template, Video ideas, Metadata, Thumbnail Template, Channel creation, Jobs, Publishing, Run history, Daily history, Settings), same structure/fields/flows as source.
- VidPulse styling: only VidPulse theme tokens (theme-v2.css); zero source color/asset values.
- No logic/backend changes: diff touches UI files only; engine/IPC/store/scheduler/harness files untouched.
- Navigation: sidebar placement matches source; correct title/hash/active state; mobile sidebar closes on navigate.
- States: responsive layouts + loading, empty and error states for every section.
- Verification: 13/13 parity checklist, no-backend-diff check, `node --check`, existing harnesses, `npm run build`.

| ID | Sub-task | AC1 | AC2 | AC3 | Status |
|----|----------|-----|-----|-----|--------|
| T6-A | Sidebar/nav + pane shell | `Autopilot Control Room` in upper main-left taskbar (near Create Video); `YouTube Publishing` above Settings | Click opens correct pane with correct title/hash/active state | Mobile sidebar closes on nav; Escape/back returns cleanly | pending |
| T6-B | 13-section UI structure parity | All 13 sections rendered with source-equivalent fields, tabs, controls | Source section order/labels/workflow steps matched | Each section's add/open/edit/run affordances present & keyboard reachable | pending |
| T6-C | VidPulse visual styling | Uses existing theme tokens/CSS vars; no source hex colors/fonts/images | Typography/spacing/icons consistent with rest of app | Theme switch / high-contrast still work; no inline source styles | pending |
| T6-D | Responsive + loading/empty/error states | Layout adapts at existing breakpoints without overflow | Loading skeleton/spinner while a section's data loads | Empty placeholders & clear error messages per section | pending |
| T6-E | No logic/backend changes (scope guard) | Diff limited to UI files (index.html, theme/CSS, renderer JS) | No edits to engine/, IPC, store, scheduler, harnesses or state files | Existing behavior/harnesses unchanged by diff | pending |
| T6-F | Verification | 13/13 parity checklist signed off | `node --check` 0 fails + existing harnesses + build exit 0 | Fresh diff review: zero source-color leakage, zero backend diffs | pending |

Ownership: T6 edits UI files only; lead owns PLAN.md; read-only scouts may inspect the source repo. No agent edits engine/IPC/store/harness files.

---

### T3 backend findings

**What exists (stable, UI consumes only these):** preload exposes `autopilotState()`, `autopilotAction(action,payload)`, `onAutopilotEvent(cb)` (returns unsubscribe) in preload.js:135-142; main.js:863-869 handles `autopilot-state`/`autopilot-action`, and main.js:362 pushes `autopilot-event` = `{type:'state'|'log'|'run', payload}` via engine `setEmitter`. Round 9 also fixes 16 IPC/preload pairs for YouTube publishing (`youtube-status|oauth-start|oauth-complete|save-destination|disconnect|test-upload|publish|queue-action|queue`, `onYoutubeProgress`) and stock media (`stock-media-keys-get|keys-save|search|fetch-scenes|download`), all implemented main.js:871-889 through `r9Call`/`r9Ok` → `youtubePublishEngine.js`, `stockMediaEngine.js` (CONTRACT.md:249-269). Engine dispatch accepts fixed actions: settings-update, channels-add/update/delete/research, transcripts-select, angles-suggest, niche-pick, brand-generate/create, ideas-generate/update, template-save, metadata-save, thumbnails-save, run-start, run-control, run-history, daily-history, test-all, export-channel (unknown → `unknown-action`). AutopilotScheduler (unref'd timer) and the 30s YouTube scheduler are main-process only.

**Persistence:** `autopilot-state.json` (schemaVersion 1, atomic tmp+rename, corrupt→defaults) owned by autopilotStore.js under userData; youtube destinations/queue JSON with secrets via Electron `safeStorage`; `stock-media-keys.json` (safeStorage, booleans only to UI) + deterministic `stock-cache/`. UI must read state only via `autopilotState()`, never files. Local-only policy (CONTRACT.md:48-55): `config.apiBaseUrl='local://offline'`, VIDPULSE_API_URL ignored, localOnly.js blocks legacy host, renderer fetch shim + `window.__VP_LOCAL_ONLY__`; Round 9 allows only the listed Pexels/Pixabay/Google hosts, no cookies.

**Allowed vs frozen:** allowed = renderer/DOM/CSS changes that keep calling the same preload methods, action names, payload keys and `{ok,...}` response shape; freeze = preload.js method names, IPC channels/args, state shape + action names, event payload shape, engines/store/scheduler, local-only guards, persistence files. Contract constraints: event-driven only (no 2s polling, CONTRACT.md:205), `window.escapeHtml` on remote text (:154), YouTube DOM root `#view-youtube`/`#yt-root`, `yt-` id prefix, `window.YouTubePublishUI={init,load}` (:227). Current UI binding examples: autopilot.js:190-249,482-690; youtube-publishing.js:118-188.

**Risks/difficulty:** Medium-low backend integration — APIs are complete and need zero backend edits, so risk is contract drift, not implementation. Main risks: (1) rewrite must preserve DOM ids/data-action/hash routes the JS binds to; (2) dropping `onAutopilotEvent` or adding polling violates Round 9; (3) renamed actions/payloads silently return `unknown-action`; (4) error shape `{ok:false,error,code?}` must be surfaced; (5) secrets must stay masked/boolean. Difficulty: low if UI-only files and existing method calls are retained; high only if contract shapes are redesigned.

### T4 task-area findings
- Scope note: user now wants UI "same like" source app in VidPulse theme — this REVERSES Round 9 assumption #3 ("Rebuild ... do not copy the source layout"). Must be confirmed/recorded before builders start; otherwise "same like" vs "own style" will produce conflicting output.
- Target files (only UI surface): `src/app/assets/js/autopilot.js` (966 lines, 13 `TABS` at :9-23, all `R.*` panel renderers :730-966, action dispatch :430-720, `PALETTES` :25, `table/note/empty/btn` helpers :81-111); `src/app/assets/css/theme-v2.css` (56 `ap-*` classes, append/override only); `src/app/index.html` (`#view-autopilot` :2068-2133, 13 `#ap-panel-*`/`#ap-body-*` shells + `#ap-tabs` :2105, title/hash maps :2488/2500/2524, script tag :2471). Source repo stays read-only.
- Source UI to mirror (a-b-v4, read-only): `templates/index.html` `apTabs` :10968 (13 tabs, keys research/transcripts/angle/phase1/phase2/phase3/thumbnailtemplate/brand/jobs/publishing/history/days/settings — map 1:1 to VidPulse tab keys), block :10966-10968, :11180-11488, :11573-11705, :12315-12792, :13052-13431, :13900-17139; `static/autopilot_insights.js` (485 lines). Detail targets: channel tree/father-child (`apCurrent`, shared-with-parent banners :11937), setup wizard (`cs.wizard` steps :13196-13221, `/channel-setup/wizard`), Thumbnail Template provider (`AP_THUMB_VISION_JS_START` :11818-11882, `thumbnail_vision_provider/model` :11996), AI Images/Thumbnail details ("Titles and thumbnails" :12891-12909, `c.look`, `c.thumbnails.rows`, `j.thumbnail_idea`), publishing calendar/queue :12546-12609, board/insights :12804-13500.
- Minimum safe rewrite surface: touch only renderer HTML strings + `ap-*` CSS + pane markup/ids. Keep `window.electronAPI.autopilotState()/autopilotAction()/onAutopilotEvent()`, every `data-ap-action` name, every `ap-*` id, and CONTRACT.md `autopilot-state`/`autopilot-action` shapes + `{type:'state'|'log'|'run'}` events untouched. Do NOT edit `main.js`, `preload.js`, `src/engine/autopilot*`, CONTRACT.md, or `src/app/js/*` stale copies.
- Hardcoded values/IDs to preserve or intentional redesign: `PALETTES` 5 names (:25), `local-<Date.now()>` idea ids (:575), defaults `schemaVersion:1, parallelism:3` (:146), scope `latest30` / limit 30 (min1 max500 :733), voice placeholder, style/layout option lists (:840), `logo 'VidPulse'`, badge/status strings, `ap-` id prefixes required by `showView()` (CONTRACT :276). Source-only hardcoded items to NOT import: real channel names/URLs/ids under `Brain/Autopilot/data/channels/`, provider names `google`/`AI Studio`/`Gemini`, `/channel-setup/wizard` and all `/autopilot/*` HTTP paths, state timestamps/6.6MB state, 2s polling.
- Violates "only UI": any new IPC channel or action name, state schema change, engine/store/scheduler edit, persistence format change, network/fetch calls, copying source CSS/layout assets wholesale without theme tokens, importing real channel data/API keys/tokens, enabling 2s full-state polling, or changing navigation/hash contract.
- Risks: source HTML is 17k lines with JS-in-HTML (hard to diff/port); dense procedural UI with ~100+ section renderers vs 13 target panels — expect detail loss if mirrored by hand; "same like" may conflict with theme-v2 tokens and mobile layout; `formDirty` guards (:395) can hide fresh content after hot-swap; many `data-ap-action` handlers (:430-720) must stay aligned; source uses inline `onclick` (target uses delegated `data-ap-action`) — do not copy inline handlers.
- Per-screen split for parallel builders (disjoint files/sections): (1) shell+theme: index.html pane/tabs + theme-v2.css `ap-*`; (2) research/transcripts/niche/channels tree: autopilot.js :730-788 + :848-875; (3) template/ideas/metadata/thumbnails + AI Images detail: :790-847; (4) jobs/publishing/history/daily/settings/wizard: :876-966. One owner per screen; lead merges autopilot.js to avoid concurrent edits.
- Difficulty: Hard overall — 13 dense sections, source port is large/undocumented, and "same like + only UI + theme" is a tight constraint; per-screen tasks Medium, shell/theme Medium.

### T1 structure findings

**Stack / entry points:** Target is Electron 33 + electron-builder 25 with a vanilla HTML/CSS/JS renderer (no bundler, no framework). Entry chain: `bootstrap.js` (OTA code-root picker + license hooks) → `main.js` (IPC handlers) → `preload.js` (bridge) → `src/app/index.html` (renderer); `src/app/editor.html` is a second window. `config.js` forces `apiBaseUrl='local://offline'`.

**Autopilot UI files (target — the only files in scope for UI edits):** `src/app/index.html` (sidebar link `showView('autopilot')` ~L843; pane `#view-autopilot` ~L2068; Refresh calls `AutopilotUI.load()`; loads `assets/js/autopilot.js` L2471 and `assets/css/theme-v2.css` L400), `src/app/assets/js/autopilot.js` (`window.AutopilotUI` bindings), `src/app/assets/css/theme-v2.css` + `assets/css/style.css` + `assets/fonts/fonts.css`. Frozen neighbors: `src/engine/autopilotEngine.js`, `autopilotStore.js`, `autopilotScheduler.js`, `main.js`, `preload.js`.

**Source app (read-only reference):** Python Flask monolith — `server.py` (1.2 MB), one `templates/index.html` (1.38 MB) holding the Autopilot overlay (`#autopilotTrigger` L422, `#autopilotOverlay` L10736, `#apChannelList` L10823, logs L10846), `static/app.css` (138 KB), `static/autopilot_insights.js` (27 KB UMD, DOM-free formatting/ranking/SVG helper `window.APInsights`, loaded L10937), backend `Brain/Autopilot/autopilot.py`. API = `/autopilot/api/*` with `?autopilot_token=` stored in localStorage and sent as `X-Autopilot-Token`. Source is dirty on `main` (data/session JSON churn only) — reference never edit.

**Run / build / test (target):** `npm start`; `npm run build` (electron-builder --win, nsis+portable x64), `npm run dist`, `npm run pack`; helpers `node scripts/fetch-binaries.js`, `node scripts/fetch-fonts.js`. No npm `test` script — harnesses are plain Node: `node scripts/test-autopilot.js`, `scripts/test-youtube-publish.js`, `scripts/test-stock-media.js`, `scripts/test-video-settings.js` (they set `VIDPULSE_SETTINGS_DIR` to a temp folder). Syntax check with `node --check <file>`. Artifacts in `dist/` (1.1.53 and 1.1.54 exes); source-side UI test `_scripts/ui_tests/test_autopilot_lock_banner.js`.

**Worktree state:** Target on branch `work/autopilot-control-room`, clean working tree; other branches `master`, `work/settings-video-export`; built version 1.1.54. Source on `main...origin/main` with uncommitted data/session-file changes.

**What exists / risk / difficulty:** All 13 sections exist in source markup and are driven by a single renderer file in target, so a UI-only rewrite is feasible. Risks: (1) `bootstrap.js` OTA may load an updated code root from userData and shadow repo edits — verify dev runs with OTA override disabled; (2) contract forbids the source's 2.5 s `setInterval` polling — stay event-driven via `onAutopilotEvent`; (3) preserve DOM ids/`data-action`/hash routes plus `window.AutopilotUI`, `window.escapeHtml` and the `{ok:false,error,code?}` error shape, or actions return `unknown-action`; (4) asar `files` ships only `src/**/*` — all new assets must live under `src/app/`; (5) source overlay JS/CSS is deeply coupled (`ap-` prefixes, 1.38 MB monolith), so copy-paste will leak source colors and logic. Difficulty: medium — the structure is simple, discipline on contract shapes, OTA shadowing and theme tokens is the hard part.

### T2 frontend findings
- Safe to rewrite (UI-only): `src/app/index.html` `#view-autopilot` only, `src/app/assets/js/autopilot.js`, `src/app/assets/css/theme-v2.css` Autopilot block. `showView()` router lives in index.html (~2478-2526); keep its `AutopilotUI.load()` hook and hash/sidebar behavior unchanged.
- Do NOT touch: YouTube pane (`#view-youtube`, `youtube-publishing.js`), Web Images/Google image logic (`ai-images.js`, `dashboard.js`), stale `src/app/js/*` (never loaded — index.html only loads `assets/js/*`), engine/store/preload/harness, `dist/`, external source repo.
- Reusable VidPulse tokens: `--bg-950..500`, `--border/-light`, `--text-primary/secondary/muted`, `--r-sm..xl`, `--lime-grad`, `--glass*`, `--primary` (#BEFF00). theme-v2.css:620-671 already has 54 `.ap-*` rules (`ap-shell/overview/stats/progress/run-bar/log/tabs/panel/grid/actions/table-wrap/empty/note/candidate/check-list/preview/kv`) plus `studio-tab-btn`, `btn`, `badge`, `form-select`, `data-table`.
- 13 tabs exist in both; labels match but KEYS DIFFER: target `niche/template/ideas/metadata/thumbnails/channels/daily` vs source `angle/phase1/phase2/phase3/thumbnailtemplate/brand/days`. Keep target keys — `autopilot.js:9-22 TABS`, `:306-325 setTab/renderPanel`, all `data-ap-tab` in HTML use them.
- Target architecture: `window.AutopilotUI = AP` (`:126`, exported `:958`), `electronAPI.autopilotState()/autopilotAction()/onAutopilotEvent()` (event-driven, no 2s polling), ~30 dispatch actions (channels, transcripts, angles, templates, ideas, metadata, thumbnails, brand, schedule, settings, jobs, publishing, history, run controls); `renderPanel():392`, panels `:729-933`.
- Source IA reference (a-b-v4 `templates/index.html:10825+`, `static/app.css:1540-1554,2331-2336`, `static/autopilot_insights.js`): full-screen `ap-shell` + `ap-topbar` (brand, live clock, Quick/Logs/Messages, enable toggle, parallel-scripts, Start/Pause/Stop), `ap-summary`, writer/vision provider bar, run banner, 4-col `ap-tab-grid`, SVG insight widgets via `APInsights`. Target is a simpler inline pane (stats, one progress bar, log, flat tab strip) with no APInsights port.
- Broken/risky: (1) tab-key mismatch — copying source tab markup/IDs breaks all 13 panels; (2) source CSS uses `var(--text-heading)`, `--text-dim`, `--accent-*`, `--border-color` absent in VidPulse — map to `--text-primary/secondary/muted`, `--primary`, `--border`; (3) no APInsights equivalent for source insight cards/SVG charts; (4) source Quick-create, Logs/Messages overlays, writer/vision bar absent — treat as IA references only, porting them exceeds "no logic changes"; (5) tab list duplicated in index.html and `autopilot.js TABS` — keep in sync.
- Difficulty: Medium (visual fidelity). IA is straightforward with existing tokens/classes; hardest is dense source insight widgets/multi-column overlays without their logic. ~1-2 focused UI passes; low regression risk if confined to the three owned files and target tab keys are preserved.

### R10 Flow/YouTube linkage findings

Read-only investigation by Flow-Link (no code edits; source repo untouched).

**Our Google Flow AI-images / thumbnail entry points**
- `src/engine/flowAccountManager.js` = persistent Google account manager (cookies/session, CDP login window, live browser, import-cookies fallback). `main.js:747-758` registers `flow-status|flow-connect|flow-disconnect|flow-accounts-list|flow-accounts-set-active|flow-accounts-remove|flow-login-window|flow-open-browser|flow-import-cookies` → `FlowImageEngine`/`FlowAccountManager` (`main.js:748-749`).
- `src/app/assets/js/ai-images.js` (loaded `index.html:2465`) binds `electronAPI.flowStatus/flowConnect/flowDisconnect/flowLoginWindow/onFlowAccountUpdated` at `:16-34,137,232,266`; UI hooks `.ai-flow-row`, `#flow-status-dot`, `#flow-connect-modal`, `#flow-cookie-input`; per-scene `thumbnail_path` at `:294,392-393`.
- `main.js:950-962` `ai-image-generate` IPC → `FlowImageEngine.generate([{prompt,outPath}], {aspectRatio,style})` (writes `scene_N_ai_<ts>`, returns `{ok,path}`/`{ok:false,code,message}`); preload `aiImageGenerate` at `preload.js:70`; style presets `main.js:940-949` `image-presets-list`.
- Router `index.html:2478-2504`: `generate:showView('generate')` `:2492`, `autopilot` `:2500`, `youtube` `:2501`; Autopilot pane `#view-autopilot` `:2068+`, Thumbnail Template `#ap-panel-thumbnails`/`#ap-body-thumbnails` `:2112,2127`, title/hash maps `:2488/2500/2524`; event-driven via `onAutopilotEvent` (no polling).

**Handoff from a new Autopilot button — zero backend change**
- The Autopilot Thumbnail Template / idea sections already hold prompts; a button there can call the already-exposed `window.electronAPI.aiImageGenerate({prompt,style,aspectRatio,workDir,sceneNumber})` (preload:70) or `flowStatus`, then `showView('generate')` / editor Replace window consumes the returned path. No new IPC channel, action name, state shape or engine edit needed — FlowImageEngine is a main-process singleton reusing the active account from flowAccountManager.

**YouTube key sourcing**
- Source app DOES expose a YouTube Data API key path: `Brain/Autopilot/youtube_analyzer.py:80-81` (`API_ROOT/...?key=`), `:235-241` `analyze_channel(..., api_key, ...)` (raises "YouTube Data API key is not configured" at `:241`); values loaded via `server.py:667,693` `saved_api_keys` from `saved_settings/api_keys.json` / `config/api_keys.json`. A Google API key also exists in `Brain/flow automation/flow_api_config.json:3` and `flow_api_capture.json:3` (value not printed). Publish OAuth scopes/secrets: `Brain/Autopilot/youtube_publishing.py:16-18` and `:365-399` (`youtube-<token>.json`).
- Our engine needs NO Data API key: `src/engine/youtubePublishEngine.js:20-25` uses only OAuth + resumable upload endpoints; client is the user-supplied installed-app JSON parsed at `:454-470` (`client_id`/`client_secret`/redirect URIs), entered at `src/app/assets/js/youtube-publishing.js:244` (`#yt-client-json`), stored encrypted via `safeStorage` as `youtube-oauth-client.enc` (`:41,169`), dir override `VIDPULSE_YOUTUBE_DIR`/`VIDPULSE_SETTINGS_DIR` (`:109`). Verdict: copying the source key is permitted by the rule but NOT needed — our local OAuth client flow already covers publishing, and our engine never calls the source's analyzer.

**Final "how it works" flow**
1. Sidebar `showView('autopilot')` → `#view-autopilot`; `AutopilotUI.load()` + `onAutopilotEvent` deliver state/log/run (no 2s polling).
2. Autopilot UI v2 (13 tabs) reads `electronAPI.autopilotState()` and dispatches `autopilotAction(action,payload)`.
3. autopilotStore/Engine/Scheduler mutate persistent `autopilot-state.json` and emit events; scheduler/queue live main-process only.
4. New Autopilot AI-image/thumbnail button hands off via existing `ai-image-generate` → `FlowImageEngine.generate()` using the active `flowAccountManager` account = OUR Flow logic only; stock media stays cookie-free via `stockMediaEngine.js` (Pexels/Pixabay).
5. Rendered jobs flow `localPipelineWorker.js` → `jobQueue.js` → FFmpeg MP4.
6. YouTube Publishing (`#yt-root`) saves OAuth client locally; `youtubePublishEngine.js` queues/uploads via `youtube/v3/videos` + `thumbnails/set`, emits `onYoutubeProgress`.
7. Completed video links surface back in Autopilot Publishing / Run-history sections.

**Rule verification:** (a) thumbnail/AI-image testing must use OUR Flow logic (flowAccountManager + FlowImageEngine + ai-image-generate) — confirmed; source-app providers out of scope. (b) Stock media needs no cookies (Pexels/Pixabay APIs) — confirmed. (c) YouTube key copying from source is allowed if needed, but unnecessary here — confirmed.

### ROUND 10 final status (2026-11-28 16:08)
- All acceptance criteria met: 13 Autopilot sections rebuilt with source-app information architecture in VidPulse's own theme; backend/engine/IPC/state/scheduler/YouTube/stock logic unchanged; sidebar placement unchanged; loading/empty/error states present; no 2s polling.
- Eight isolated builder branches merged into `work/r9-ui-integration`, then into `work/autopilot-control-room`; no conflicts.
- Verification: syntax 0 failures, UI contract harness 70 PASS, seven pre-existing harnesses PASS, Electron offline-network harness PASS, `npm run build` exit 0. Zero open P0-P2 bugs; P3 polish moved to BACKLOG.md.
- Deliverables for manual verification: `dist/VidPulse-AI-Setup-1.1.54.exe` and `dist/VidPulse-AI-Portable-1.1.54.exe`; user will create/run the final Electron app manually.

## T1 STRUCTURE

Tech stack (package.json, v1.1.54, plain JS/HTML/CSS, no bundler/framework):
- devDeps: electron ^33.2.1, electron-builder ^25.1.8, javascript-obfuscator ^5.6.0
- deps: axios ^1.7.9, cors ^2.8.5, dotenv ^16.4.7, express ^4.21.2, fluent-ffmpeg ^2.1.3, form-data ^4.0.1, msedge-tts 2.1.0, ws ^8.18.0
- IPC via contextBridge preload (contextIsolation true, nodeIntegration false, sandbox true).

Entry points:
- package.json "main" = bootstrap.js -> ota/updater.pickCodeRoot() -> require(<root>/main.js). main.js:185 BrowserWindow; preload set at main.js:196 = path.join(__dirname,'preload.js'); renderer at main.js:264 = path.join(__dirname,'src','app','index.html') via loadFile (editor.html is secondary).
- preload: D:/Downloads/Vidpluse/preload.js; renderer HTML: D:/Downloads/Vidpluse/src/app/index.html
- Autopilot view: #view-autopilot starts index.html:2068; hero text lines 2071-2080; status/run strip 2083-2094 (ap2-stat-channels/ideas/jobs/run, ap2-channel-select, ap2-run-start/pause/resume/stop, ap2-log); banner line 2096 (#ap2-banner); tab bar 2098-2112 (#ap2-tabs, 13 tabs); panels from 2114 onward.
- Tab count is 13 (grep 'class="ap2-tab"' returns 12 because first is class="ap2-tab active").

Autopilot v2 exact paths (all loaded by index.html):
- CSS: src/app/assets/css/autopilot-v2.css (index.html:401)
- JS: src/app/assets/js/autopilot.js (2537), ap-research.js (2538), ap-channels.js (2539), ap-content.js (2540), ap-ops.js (2541), autopilot-v2.js (2542)
- Engine side: src/engine/autopilotEngine.js, autopilotScheduler.js, autopilotStore.js

Scripts SAFE (no .exe):
- npm start = electron .
- npx electron . --dev
- run.cmd = dev runner (auto npm install if node_modules/electron/dist/electron.exe missing, then npx electron . --dev)
- npm run fetch-binaries (node scripts/fetch-binaries.js), npm run fetch-fonts (node scripts/fetch-fonts.js)
- node scripts/test-*.js (incl. test-autopilot-ui.js, test-autopilot.js), node --check <file>

Scripts that CREATE .exe — MUST NOT RUN:
- npm run build = electron-builder --win (Setup + Portable exes into dist/)
- npm run dist = electron-builder --win --x64
- npm run build:installer = fetch-binaries && node build_package.js
- build-new-version.cmd = bumps patch version + npm run build
- npm run pack = electron-builder --dir (unpacked dir, not an exe, but packaging step — avoid)

Dev launch (exact commands, Git Bash):
- cd "D:/Downloads/Vidpluse" && ELECTRON_RUN_AS_NODE= npx electron . --dev
- or: ELECTRON_RUN_AS_NODE= npm start
- First run: npm install --no-audit --no-fund ; run.cmd works from cmd.exe too.
- CAPTURE_SCREENSHOTS=1 enables screenshot mode (main.js:270).

Git worktree feasibility: YES. git 2.55.0.windows.3; 10 worktrees already exist under D:/Downloads/Vidpluse-wt/ (r9-ui-*). Current branch work/autopilot-control-room can be a start point.
- Add: git worktree add -b work/add-variety D:/Downloads/Vidpluse-wt/add-variety work/autopilot-control-room
- Remove: git worktree remove D:/Downloads/Vidpluse-wt/add-variety
- Caveat: node_modules/ is gitignored and absent in existing worktrees. To run from a worktree, junction/symlink it from main checkout (cmd: mklink /J D:/Downloads/Vidpluse-wt/add-variety/node_modules D:/Downloads/Vidpluse/node_modules) or npm install there. bootstrap.js runs OTA pickCodeRoot, so use --dev to avoid loading updated code from user data.

Reference app (channel-management logic): /e/Muhammad Babar/DESKTOP-EGN72E6/Data/C/Users/Muhammad Babar/Documents/GitHub/a-b-v4 exists as separate git repo; logic not yet mapped.

## T6 PLAN

Source: user speech-to-text (garbled, intentional). Scope = Autopilot control room UI surgery + new first tab "Add Variety". NO .exe build. No other work.

### 0. Interpretation (assumptions; scout to confirm)
- Remove hero/intro block: "Autopilot control room", "research channel shape, niche plan videos run, whole pipeline from one place".
- Remove options strip beneath it and status/control strip: "channel one, video idea, job status, channel name, run, pause, resume, stop".
- Remove "steer stick / autopilot disabled" control.
- Move the 13-tab bar up into freed space at top of Autopilot control room.
- Replace first tab "Research" with new tab "Add Variety" (assume 13 tabs total; confirm if a 14th tab is intended).
- Keep other 12 tabs and all existing behavior intact.

### 1. Sub-tasks (independent, checkable)
T6.1 Remove legacy header/control blocks — owner t1-structure / index.html
- AC1: DOM has no element with textContent including "Autopilot control room", "whole pipeline from one place", "autopilot disabled", or "steer stick".
- AC2: No button labeled run/pause/resume/stop and no "job status" node inside autopilot root.
- AC3: Exactly 13 tab buttons remain after removal.

T6.2 Move tab bar to top — owner t1-structure / index.html
- AC1: Tab bar is the first child of autopilot root container.
- AC2: All 13 tab labels render in original order (first = Add Variety).
- AC3: tabBar.getBoundingClientRect().top < previous first content section's top.

T6.3 Replace first tab label — owner t1-structure / index.html
- AC1: tabs[0].textContent.trim() === "Add Variety".
- AC2: No visible tab labeled "Research" (unless scout confirms keep as 14th).
- AC3: Clicking tabs[0] activates panel id add-variety-panel.

T6.4 Add Variety form markup — owner t1-structure / index.html
- AC1: Panel has input labeled "Add YouTube channel URL", number field "videos to study", field "transcript to download".
- AC2: Buttons present: "Add Channel", "Add Many", "Assign Unique Voices", "Test Mode All Channels".
- AC3: Bulk bar present: "Select All", "Clear All", "Clear Work With", "Delete Selected", "Restore".

T6.5 New tab logic module — owner t4-task-area / add-variety.js (new file)
- AC1: Module imports and registers panel handlers with zero console errors.
- AC2: Valid URL submit appends one row to state.channels with a unique id.
- AC3: "Add Many" accepts newline-separated URLs and creates N rows.
- AC4: Empty/invalid URL shows inline error and does not mutate state.

T6.6 Channel list rendering — owner t4-task-area / add-variety.js
- AC1: Table headers exactly: Channel name | Voice (Automatic/Manual) | Voice gender (Man/Woman) | Visual mode | Test mode | Avatar.
- AC2: Each row has on/off toggles for Test mode and Avatar with checked/aria-pressed state.
- AC3: A newly added channel renders all six columns with defaults from state.
- AC4: No removed legacy strings ("autopilot disabled", "steer stick", "job status") appear in rows.

T6.7 Voice assignment — owner t4-task-area / add-variety.js
- AC1: "Assign Unique Voices" gives each channel a distinct voiceId (no duplicates).
- AC2: Manual voice choice persists after re-render.
- AC3: Man/Woman gender toggle updates state and row label.

T6.8 Bulk selection actions — owner t4-task-area / add-variety.js
- AC1: "Select All" checks every visible row; "Clear All" unchecks all.
- AC2: "Delete Selected" removes only checked rows and pushes them to an undo stack.
- AC3: "Restore" re-inserts last deleted rows at original indices.
- AC4: "Clear Work With" resets the working selection without deleting channels.

T6.9 Test mode all channels — owner t4-task-area / add-variety.js
- AC1: "Test Mode All Channels" sets testMode true for every channel in state JSON.
- AC2: Per-row toggle changes only that channel's testMode.
- AC3: UI toggle state matches state JSON after re-render.

T6.10 State integration & persistence — owner t3-backend / autopilot-v2.js (SOLE owner)
- AC1: State schema has channels[] with: name, url, videosToStudy, transcriptToDownload, voiceMode, voiceId, voiceGender, visualMode, testMode, avatar.
- AC2: Mutations persist through existing storage and survive reload.
- AC3: No other task edits autopilot-v2.js; all integrations merged by this owner.
- AC4: Zero console errors on load and after add/delete/restore.

T6.11 Styling — owner t2-frontend / theme CSS (single owner)
- AC1: New panel uses only existing CSS custom properties/classes; no hardcoded hex colors.
- AC2: Form and table render correctly at 1280px and 768px viewports.
- AC3: Buttons/toggles reuse existing app component classes.

T6.12 Regression & verification — owner t5-baseline / test suite
- AC1: Each of the remaining 12 tabs opens and its primary action runs without error.
- AC2: Automated checks for T6.1–T6.11 pass.
- AC3: No .exe or build artifact produced; git status shows only source changes.
- AC4: Final DOM snapshot attached to report.

### 2. Shared files / single owner
- autopilot-v2.js → t3-backend ONLY (all logic changes via this owner).
- index.html → t1-structure ONLY.
- Theme CSS → t2-frontend ONLY.
- add-variety.js → t4-task-area ONLY (new file, avoids contention).
- Test suite → t5-baseline ONLY.
- team-lead: integration, conflict resolution, final sign-off.

### 3. Roster
| Name | Goal | Files |
| t1-structure | Remove old header/controls, move tab bar, new tab markup + panel skeleton | index.html |
| t2-frontend | Theme-consistent styling for new tab | theme CSS |
| t3-backend | State schema, persistence, tab registration/wiring, core regression | autopilot-v2.js |
| t4-task-area | Add Variety behavior: form, list, voices, selection, test mode | add-variety.js (new) |
| t5-baseline | Automated verification + no-exe check | test suite file(s) |
| team-lead | Integrate, verify, report | — |

### 4. Unknowns needing scout input
1. Exact CSS filename(s) and theme token names.
2. Tab registration mechanism (static HTML vs JS array) and panel id convention.
3. Replace Research (13 tabs) vs insert a 14th tab.
4. Persistence layer: localStorage vs backend API; existing state shape.
5. YouTube URL validation / metadata source (existing fetch helper?).
6. Meaning of "clear work with" (clear working set vs clear selected).
7. Allowed visual-mode values and voice list source.
8. "transcript to download" = boolean toggle or count.
9. Test framework and command used by repo.
10. Whether header removal affects other pages/routes.

### 5. Exact required labels/buttons for Add Variety tab
Tab: "Add Variety"
Fields: "Add YouTube channel URL" | "videos to study" | "transcript to download"
Primary buttons: "Add Channel" | "Add Many" | "Assign Unique Voices" | "Test Mode All Channels"
Bulk bar: "Select All" | "Clear All" | "Clear Work With" | "Delete Selected" | "Restore"
Table headers: "Channel name" | "Voice (Automatic/Manual)" | "Voice gender (Man/Woman)" | "Visual mode" | "Test mode" | "Avatar"
Per-row toggles: Test mode On/Off | Avatar On/Off

## T5 BASELINE

Baseline established by t5-baseline on 2026-11-28, branch work/autopilot-control-room. Safe checks only: `node --check` + four plain-Node harnesses. No packaging/build/dist commands run; no source/state files modified.

### Syntax checks (`node --check`) — 5/5 OK, 0 failures
- src/app/assets/js/autopilot-v2.js: OK
- src/app/assets/js/ap-research.js: OK
- src/app/assets/js/ap-channels.js: OK
- src/app/assets/js/ap-content.js: OK
- src/app/assets/js/ap-ops.js: OK

### Harnesses (all plain `node scripts/<file>.js`; no Electron / ELECTRON_RUN_AS_NODE needed; each isolates state in a fresh OS temp dir)
- scripts/test-autopilot.js — PASS 45 / FAIL 0, exit 0 (includes action-*, bug-101/102/103/104/111, no-2s-polling, scheduler-timer-lifecycle, no-unhandled-rejections, all)
- scripts/test-stock-media.js — PASS 16 / FAIL 0, exit 0
- scripts/test-youtube-publish.js — PASS 22 / FAIL 0, exit 0
- scripts/test-autopilot-ui.js — PASS 70 / FAIL 0, exit 0 (summary line: `PASS 70 / FAIL 0`; covers v2 + ap-* module contracts, CSS, tab keys)

### Pre-existing failures
- NONE. All five syntax checks and all four harnesses are green on the current tree. No error lines to record. No harness required `ELECTRON_RUN_AS_NODE` unsetting or any env override.
- Baseline is clean: any FAIL observed after teammate edits is new and attributable to those edits.

## T2 FRONTEND

Scope: exact DOM/code ownership of the Autopilot v2 view (13 tabs + new "Add Variety" first tab). All line numbers are current.

1. HERO/INTRO: `src/app/index.html:2071-2079` — `<div class="ap2-header ...">` contains the `<h2>` "Autopilot Control Room" (2073-2075) and `<p>` subtitle "Research channels, shape a niche..." (2076-2078). Right-hand `ap2-status` badge + Refresh button are 2080-2083. CSS `.ap2-header` / `.ap2-subtitle` at autopilot-v2.css:74-111 (heading uses inline styles, not `.ap2-subtitle`).

2. REMOVABLE DETAIL/STATUS ROWS + BANNER: the status/detail block is the `<div class="card ap2-status-strip">` at `index.html:2086-2102` — `.ap2-stats` (4 stat cells 2088-2091), `#ap2-progress` track (2093), `.ap2-run-bar` channel select + Start/Pause/Resume/Stop (2094-2100), `#ap2-log` (2101). The banner is `index.html:2104` `<div class="ap2-banner hidden" id="ap2-banner">`, written only by `_banner()` at `autopilot-v2.js:347-355`; messages come from NO_BRIDGE/LOAD_FAILED/ACTION_FAILED (16-18) and the showView fallback `index.html:2599-2603`. NOTE: there is NO literal "Autopilot is disabled" string in the v2 view — likely the user means `#ap2-banner` (and/or the "Idle" `#ap2-status` badge at 2081). Legacy v1 banner (`#ap-banner`, autopilot.js:274-283) is dead code: no `#ap-root` shell in the DOM. `state.enabled` is only edited in Settings (`ap-ops.js:501-502` "Enable scheduled runs") and is never rendered as a banner.

3. 13 TABS — declared / rendered / activated / re-ordered:
   - Keys (registration source of truth): `autopilot-v2.js:11-14` `KEYS = ['research','transcripts','niche','template','ideas','metadata','thumbnails','channels','jobs','publishing','history','daily','settings']`.
   - Tab buttons: `index.html:2106-2120` `#ap2-tabs.ap2-tab-bar`, each `<button class="ap2-tab" data-ap2-tab="KEY" role="tab">N. Label</button>`; labels have HARDCODED numbers 1..13.
   - Panels: `index.html:2122-2199`, each `<div class="ap2-panel" id="ap2-panel-KEY" data-ap2-panel="KEY">` with `.ap2-card > .ap2-card-head > .ap2-card-title` and body `<div class="ap2-card-body ap2-panel-body" id="ap2-body-KEY">`.
   - Render: `_renderAll()` `autopilot-v2.js:420-426` loops KEYS -> `_renderPanel(k)` `428-454` (host = `#ap2-body-KEY` else panel; fresh `.ap2-panel-inner` wrapper; `mod.render(state,helpers)` -> innerHTML; `mod.bind(inner,helpers)`). Chrome (stats/progress/log/channel select) updated by `_renderChrome()` `456-511`.
   - Activate: `_setTab(key)` `513-539`; validates `KEYS.indexOf(key) < 0 -> return`; toggles `active`/`is-active`/`aria-selected` on tabs and `active`/`is-active`/`hidden` on panels; default `_tab='research'` at line 67. Click delegation `547-551`.
   - Re-order: purely DOM order of buttons + order of KEYS; no sort/reorder logic anywhere. Renumbering the leading "N." labels is manual in index.html.

4. TAB-MODULE CONTRACT: `window.AP2[key] = { render(state, helpers) -> HTML string, bind(root, helpers) -> optional cleanup fn }`. Optional `onAction(action, el, helpers, payload)` or `handleAction(...)` for delegated `[data-ap2-action]` clicks (`autopilot-v2.js:575-581`). Modules: ap-research.js (research, transcripts), ap-channels.js (niche, template, channels), ap-content.js (ideas, metadata, thumbnails), ap-ops.js (jobs, publishing, history, daily, settings). Helpers shape `_makeHelpers()` `autopilot-v2.js:233-268`: `api()`, `action(a,p)`, `esc`, `toast.{success,error,info,warn}`, `refresh()`, `note(msg)`, `empty(msg)`, `table(headers,rows)` (emits `.ap2-table-wrap > table.data-table`), `btn(action,label,cls,extra)`, `allChannels()`, `currentChannel(id)`, `setCurrent(id)`, `busy(on,msg)`, `state()`. Modules keep local UI memory in module-scoped `ui` objects (ap-channels.js:13-23) and must call `helpers.refresh()`; never write panel DOM directly (ap-channels.js:111-115).

5. WHOLESALE RE-RENDER: yes. Every event (`_onEvent` 185-216 -> `_scheduleRender` 218-229), action (`_action` 271-302), channel select (`_handleChange` 598-605) and `setCurrent` (403-407) calls `_renderAll()`, which re-renders ALL 13 panels; `_renderPanel` clears `host.innerHTML=''` and appends a NEW `.ap2-panel-inner` so listeners never stack (431-436). New tab must tolerate full re-render and keep its own draft UI state in a module-scoped object.

6. SINGLE FILE OWNING TAB REGISTRATION + FIRST-TAB INSERTION: `src/app/assets/js/autopilot-v2.js` owns registration via `KEYS` (line 11-14); a new key not in KEYS is ignored by `_setTab` and never rendered. index.html owns the visible tab bar + panel shells. Exact insertion points for a new FIRST tab "variety":
   (a) prepend `'variety'` to `KEYS` at `autopilot-v2.js:11-14` (set `_tab:'variety'` at line 67 if it should be the default);
   (b) insert `<button class="ap2-tab" data-ap2-tab="variety" role="tab">1. Add Variety</button>` as FIRST child of `#ap2-tabs` before `index.html:2107`, and bump existing labels 1..13 -> 2..14;
   (c) insert `<div class="ap2-panel" id="ap2-panel-variety" data-ap2-panel="variety"> ... <div class="ap2-card-body ap2-panel-body" id="ap2-body-variety">...` before `index.html:2122`;
   (d) add `<script src="assets/js/ap-variety.js"></script>` among lines 2538-2542, BEFORE `autopilot-v2.js` (2542) so `window.AP2.variety` exists at init;
   (e) to move the tab bar to the top, move the whole `2106-2120` block above the status strip at 2086 (below/above header at 2071-2084).
   Reusable existing engine actions for the new tab: `channels-add` with payload `{source,sources,scope,transcriptLimit,voice,auto}` (`ap-channels.js:482-492`, form at 368-378) and `transcripts-select` (`ap-research.js`); "bulk import" already exists as `data-mode="import"` on `channels-add`.

7. CSS CONVENTIONS: everything scoped under `#ap2-root` with `ap2-` prefix (`autopilot-v2.css:4`). Reusable: `.ap2-shell/.ap2-header/.ap2-status-strip`, `.ap2-tab-bar/.ap2-tab(.active)`, `.ap2-panel`, `.ap2-card/.ap2-card-head/.ap2-card-title/.ap2-card-body/.ap2-card-body-tight/.ap2-panel-body/.ap2-card-hint`, `.ap2-grid/.ap2-grid-2/.ap2-grid-3/.ap2-row/.ap2-split`, `.ap2-btn/.ap2-btn-primary/.ap2-btn-ghost/.ap2-btn-sm`, `.ap2-input/.ap2-select/.ap2-label`, `.ap2-badge/.ap2-chip/.ap2-chip-active/.ap2-meta/.ap2-caption/.ap2-divider/.ap2-toolbar`, `.ap2-note/.ap2-empty/.ap2-error/.ap2-tree*`, and `.ap2-table-wrap > table.data-table` (CSS 307-356, 360-490, 541-575, 679-713, 821). Any new per-channel voice/gender/video-count/visual/test/avatar columns can reuse `.data-table` + `helpers.table()` and `.ap2-chip` toggles; add only small `ap-variety-*` additions to `autopilot-v2.css`.

Remaining for implementers: confirm with user which element they call the "autopilot disabled" banner (no literal string in v2); wire any new engine actions (bulk voice/test, select/clear/delete/restore) in main.js/preload.js — outside my frontend mapping scope.

## T3 BACKEND
1. ENGINE DISPATCH: `src/engine/autopilotEngine.js:469` `async dispatch(action,payload)`; switch at `:473`; `default -> fail('unknown-action')` at `:904-905`; exported `:909-917`. Existing cases: settings-update `:474`, channels-add `:481`, channels-update `:503`, channels-delete `:523`, channels-research `:540`, transcripts-select `:561`, angles-suggest `:576`, niche-pick `:588`, brand-generate `:638`, brand-create `:647`, ideas-generate `:707`, ideas-update `:745`, template-save/metadata-save/thumbnails-save `:762-764`, run-start `:773`, run-control `:809`, run-history `:845`, daily-history `:850`, test-all `:856`, export-channel `:885`. New actions = add `case 'variety-*'` to this switch; no registration table.
2. STATE SHAPE/PERSISTENCE (`src/engine/autopilotStore.js`): FILE_NAME `autopilot-state.json` `:12`, SCHEMA_VERSION=1 `:13`, dataDir() `:15-31` (VIDPULSE_SETTINGS_DIR override `:16-18`, electron userData `:27-29`, config fallback `:30`), stateFile() `:33-35`. defaultState() `:72-89` has `channels:[]` `:78`, `settings:{}` `:86`, `prompts:{}` `:85`. defaultChannel() `:91-129` is the per-channel schema; only `voice` (str,120) `:105` and `auto` (bool,true) `:106` are voice-related; NO videosToStudy/transcriptToDownload/voiceMode/voiceId/voiceGender/visualMode/testMode/avatar fields exist. normalize() `:153-183` maps channels through defaultChannel at `:160` (unknown keys dropped). load() `:186-196`; save() `:199-220` atomic tmp+rename, mkdir `:204`, JSON write `:207`, Windows rename fallback `:210-214`. Exports `:222-233`.
3. IPC BRIDGE: `preload.js:136` autopilotState -> 'autopilot-state'; `:137` autopilotAction(action,payload) -> 'autopilot-action'; `:138-142` onAutopilotEvent -> 'autopilot-event'. `main.js:863-867` state handler -> engine.getState; `:868-869` action handler -> r9Call(getAutopilotEngine,'dispatch',action,payload). Engine emitter wired `main.js:361-362` setEmitter -> sendRound9Event('autopilot-event',{type,payload}); engine emit/emitState/persist `autopilotEngine.js:150-171`. Renderer: `autopilot-v2.js:114-140` load(), `:271-300` _action() adopts res.state at `:295-297`, `:85-88` event sub, `:187-190` handles type==='state'. No polling.
4. VOICE/VISUAL/TEST/AVATAR: Voice catalog `src/speechma_voices.json` — 583 entries `{id:'voice-107',name,gender:'Male'|'Female',language,country}`; consumed `src/engine/localPipelineWorker.js:1101-1108` (female regex `female|uzma|ava|aria|jenny|katja|elvira|isabella|denise|salma` `:1107`, defaultEdgeVoice `:1108`); second catalog `src/engine/seedTiktokVoices.json`. Gender strings: `nicheCopier.js:233` prompt "male or female", normalized to lowercase `'female'/'male'` at `:280`; `tools.js:594` default `'male'`, display `'Female'/'Male'` at `:412`. Visual values: `nicheCopier.js:223` source options "stock footage | AI illustration | web photos | documentary archival | screen recording | talking head | animation"; IMAGE_SOURCES `:16` = `['web','stock_images','videos','ai_images','ai_videos']`; image style presets supplied via opts.imageStyles `:188,:232` (no hardcoded engine list). "Test mode" exists only as engine action test-all `autopilotEngine.js:856-883`, NOT a persisted per-channel flag. Avatar is a studio-wizard UI concept (`index.html:1022` mode-avatar-btn, `:1135-1152` avatar input, `:1528` avatar-card), not in autopilot state. Exact value strings for the new fields are NOT defined in backend; PLAN.md:432 labels imply `'automatic'/'manual'`, `'man'/'woman'` — planner must confirm.
5. PERSISTENCE RECOMMENDATION: Reuse `autopilotAction` with new engine action(s) (e.g. `variety-update`, `variety-bulk`); no new bridge method needed. Path: preload `:137` -> main `:868-869` -> dispatch `:469`; renderer calls `api.autopilotAction('variety-*',patch)` and receives `{ok:true,state}` adopted at `autopilot-v2.js:295-297`. Make each bulk action ONE dispatch call (atomic, avoids flicker). Generate unique voiceIds from `speechma_voices.json` in the engine (deterministic, dedup) rather than in renderer. A new ipcMain.handle/preload method is only needed if the operation requires async I/O or must bypass engine normalization — not the case here. IMPORTANT: PLAN.md:453-456 names autopilot-v2.js as t3-backend's file for T6.10, but real persistence changes belong in autopilotStore.js + autopilotEngine.js; flag to team-lead.
6. RISKS: (a) Schema migration — `autopilotStore.js:189-190` load() returns defaultState() and WIPES ALL DATA if schemaVersion mismatches: do NOT bump SCHEMA_VERSION=1; instead add all 9 new fields to defaultChannel `:91-129` so normalize fills defaults for old saved channels; any field absent from defaultChannel is silently dropped at next save via `:160`. (b) Concurrency — engine holds module-level `state` `autopilotEngine.js:13` and persist() saves the whole state synchronously; dispatch body is synchronous so no interleaving within one action, but rapid IPC calls are last-writer-wins with no lock/queue; renderer must send field-level patches, not whole-state objects, and rely on 'state' events. (c) `settings-update` / applySettingsPatch `autopilotEngine.js:450-465` writes to state.settings, NOT channels — unsuitable for per-channel fields. (d) Keep VIDPULSE_SETTINGS_DIR override working for t5-baseline tests.

## T4 TASK-AREA

Reference-app exploration for the requested "Add Variety" screen (a-b-v4, read-only). NOTE: there is no tab literally named "Add Variety" in the reference — the equivalent is the Autopilot overlay, section "Live production — every channel" (`templates/index.html:10790`). Everything below is observed, not inferred; items absent from the reference are flagged.

**(1) Source files implementing the screen + state**
- UI all in one monolith `templates/index.html` (1.38 MB): add form L10796-10811; pick/bulk bar L10813-10822; channel list host `#apChannelList` L10823; Test-mode modal L10907-10915; Restore modal L10833-10842; channel-row renderer L12055-12068; JS handlers L11029-11094, L12117-12132, L16161-16200, L16456-16460; `AP_VISUAL_MODES` L14701; styles `static/app.css` (138 KB). `static/autopilot_insights.js` is a formatter widget, not used by this screen.
- Backend `Brain/Autopilot/autopilot.py` (1.03 MB Flask blueprint `autopilot`): `_new_channel()` L8494-8540; POST `/api/channels` L~8480; `/api/channels/bulk` L8558; `/api/channels/test-mode-bulk` L8590; `/api/channels/selection` L8894; `/api/channels/selection/delete` L8964; `/api/channels/deleted` + `/api/channels/restore` L~8938-8960; PUT/DELETE `/api/channels/<id>` L8999; `/api/run/work-with` L9928; `/api/channels/voices/assign-tiktok` L11522; `/api/channels/<id>/voice/gender` L11560. `server.py` only registers the blueprint. `Brain/Autopilot/channel_setup.py:29-32` = `STARTERS` defaults. `bulk_actions.py`/`control_room.py` are deterministic helpers (jobs/scheduling), NOT this screen. State persisted by `_save_all()`/`save_state()` under `Brain/Autopilot/data/`.

**(2) Exact UI labels, in DOM order (templates/index.html)**
- Form title "Add a YouTube channel" + help "Paste its link or @name. Nothing starts until you press Do Everything." (L10799); input placeholder "Channel URL, @handle, or channel ID" (L10800); "Videos to study" select = Latest 30 / All public videos (L10802); "Transcripts to download" number min 1 max 20 value 3 (L10803).
- Buttons in order: "＋ Add channel" → "＋ Add many" → "⬆ Import channel" → "🎵 Assign unique US voices" → checkbox "Unique voice for new channels" (checked) → "🧪 Test mode — all channels" (L10805-10810).
- Pick bar: "No channels picked for today." then "☑ Select all" → "☐ Clear all" → "✕ Clear work-with" → "🗑 Delete selected" → "♻ Restore" (L10814-10820).
- Test-mode modal body: tick list + "Test length" radios 30 seconds / 1 minute / 2 minutes; "How the test video is built" radios "Full visual script scene video" / "Audio + one static thumbnail (TTS only)"; footer "☑ Select all" → "☐ Deselect all" → "💾 Save" → "Close" (L10907-10915).
- Restore modal: "Restore deleted channels", search, "Select all" / "Clear all", "Cancel" / "♻ Restore selected" (L10833-10842).

**(3) Key functions + channel entry data shape**
- JS: `apAddChannel()` L16196, `apBulkAddChannels()` L16161, `apImportChannel()` L16162, `apAssignUniqueVoices()` L11029, `apUniqueVoiceNewOn()` L11038, `apOpenTestMode()` L11054 / `apTestModeSelectAll()` L11079 / `apSaveTestModeBulk()` L11082, `apSelectAllChannels(pick)` L12117, `apDeleteSelectedChannels()` L12124, `apClearWorkWith()` L16456, `apOpenRestore()` L11134 / `apRestoreSelected()` L11157, row renderer L12055, `apSetChannelGender()` L11023, `apSetTestMode()`, `apVisualModeLabel()` L14737, `apCurrentVoice()` L~16190.
- Channel dict = `_new_channel()` L8494-8540: `{id: uuid8hex10, name, source, scope, transcript_limit, idea_quantity, idea_batch_size, script_quantity, summary_mode, videos_per_day, mode, voice:{engine,model,voice,name?,gender?}, visual_mode, video_build_mode, test_mode, test_length_minutes, auto_thumbnail_test, dubbing_languages:[], avatar_clip:"", avatar_enabled:false, avatar_thumbnail:false, daily:{date:"",finished:0}, selected:true, status:"pending", ideas:[], activity:[], tone_notes, research_notes:{}, research_collections:[], pinned_research_video_ids:[], excluded_research_video_ids:[], idea_score_weights:{promise,specificity,emotion,novelty,fit}, topic_limits:{}, series:[], min_idea_stock, research_stale_days, archived:false, pronunciation:[], narration, target_seconds:0, target_words:0, continuity_locks:{}, cleanup_days:7, thumbnail_template_id, thumbnail_template:{}, thumbnail_template_draft:{}, thumbnail_prompt_instructions, thumbnail_mode, thumbnail_video_title, thumbnail_video_summary, custom_metadata:{}, custom_script:{}, schedule, retention_enabled:false, template_version:"", retention_formulas_selected:[BORE], fictional:false, ...}`. Row reads `c.video_count` (studied videos from research), `c.videos_per_day`, `(c.ideas||[]).length`, `c.status`, `c.note/c.noted`, `c.my_channels` (father/child), `c.analysis_queue_position`.

**(4) Defaults / hardcoded values**
- `channel_setup.py:29-32 STARTERS`: videos_per_day 1, mode "review", idea_quantity 10, idea_batch_size 10, script_quantity 1, transcript_limit 3, min_idea_stock 3, summary_mode True, test_mode False, selected True. (Discrepancy: `_new_channel` defaults `mode` to "auto" — UI chip shows "⚡ Automatic" unless mode=="review" → "👀 Review".)
- `_new_channel` L8494-8540: scope "latest30" (or "all"), transcript_limit 3 clamped 1-20, videos_per_day 1 clamped 0-50, visual_mode `"__main__"` = inherit main page, video_build_mode default full scene visuals, test_mode False, test_length_minutes 1, avatar all off, selected True, status pending, auto_thumbnail_test True, cleanup_days 7, retention/formulas opt-in False.
- Voice: `apCurrentVoice()` uses main-page provider, default engine "maxstudio"; `apUniqueVoiceNew` checkbox checked by default → `localStorage.ap_unique_voice_new !== '0'` → new channels get distinct US TikTok voice. Man/Woman select rendered ONLY when `voice.engine==='tiktok'`; gender defaults male. `AP_VISUAL_MODES` L14701 = 8 values: flow_vids_yt, perchance_yt_vids, flow_yt_vids, flow_vids, flow, perchance, vids, youtube_clips (same tuple `autopilot.py:1618`).
- Row chips L12055-12068: tick `selected!==false`; mode ⚡Automatic/👀Review; 🎙 voice label; ♂Man/♀Woman select (TikTok only); 🎬 `{videos_per_day} videos/day`; 🎨 `{visual mode label}`; 🧪 "Test mode off" / "Test mode on · {30s|N min}"; 🧑 "No avatar"/"Avatar on"/"Avatar off"; 📝 Note/Noted.

**(5) Bulk import + bulk actions (exact payloads)**
- Add one: POST `/channels` `{source,scope,transcript_limit,voice,unique_voice,analyze:false}`.
- Add many: prompt "Paste one channel address per line:", POST `/channels/bulk` `{text,voice,unique_voice}`; server dedups casefold on `source`, reports `{added,skipped}`; no CSV/ZIP here.
- Import channel: raw `FormData` POST `/channels/import` (`file` = ZIP or JSON, header `X-Autopilot-Token`); server adds as NEW father channel with settings/ideas/research/templates/prompts/files.
- Unique voices: POST `/channels/voices/assign-tiktok` `{all_channels:true,force:false}` (respects each channel's gender).
- Test mode bulk: ticked ids get `test_mode:true` + chosen length/build; ALL unticked get `test_mode:false`; POST `/channels/test-mode-bulk` `{ids,test_length_minutes,video_build_mode}` → `{count,...}`.
- Select/clear: POST `/channels/selection` `{all:true|false}` (or `{ids:[...]}`) sets `selected` on all channels. Delete: confirm() lists up to 5 names then POST `/channels/selection/delete` `{ids}`; removes channel, jobs and unfinished uploads, recycles channel+workspace into `DELETED_DIR` with `channel.json`, returns `{count,problems}`.
- Restore: GET `/channels/deleted` → list `{slot,id,name,deleted_at,ideas}`; POST `/channels/restore` `{slots:[...]}` moves workspace back and re-adds channel (path traversal guarded via `.resolve()`).
- Clear work-with: optimistic local reset `{channel_ids:[],active:false,current_index:0,total:0,errors:[]}` + POST `/run/work-with` `{channel_ids:[]}`.

**(6) Porting mapping into D:/Downloads/Vidpluse (UI-only; contract frozen)**
- Add new tab key + renderer in `src/app/assets/js/autopilot.js` (`TABS` L9-23, panel renderers L730-966, action dispatch L430-720); add pane markup in `src/app/index.html` `#view-autopilot` L2068-2133; append `ap-*` styles in `src/app/assets/css/theme-v2.css`. Do NOT edit main.js/preload.js/src/engine/* /CONTRACT.md or add IPC channels/actions/state fields.
- Data must come from `window.electronAPI.autopilotState()` and mutate via `autopilotAction(action,payload)`; listen to `onAutopilotEvent(cb)` (event-driven — no 2s polling). Map reference operations onto existing target actions (`channels-add`, `channels-update`, `channels-delete`, `test-all`, etc.) with existing payload keys; where a bulk action does not exist, fan out to per-channel actions from the renderer rather than adding a new action name (unknown actions return `unknown-action`). Keep delegated `data-ap-action` handlers; do NOT copy the source's inline `onclick`.
- ABSENT in reference (do not invent): no literal "Add Variety" tab; "automatic/manual VOICE" is not a field — auto/manual is `mode` (script review) and voice is a separate `voice{}` object; no per-channel visual-mode selector in the list (opens Settings); avatar has no list toggle (opens Settings); number of videos appears as two values (`video_count` studied + `videos_per_day` planned); no CSV import, only multiline paste and ZIP/JSON import.

## ROUND 11 ROSTER (Wave 2 builders)
| Member | Worktree | Branch | Goal | Files owned (EXCLUSIVE) |
|---|---|---|---|---|
| b-core | variety-core | work/variety-core | Core tab controller: remove header/status/banner refs, prepend 'variety' key, default tab | `src/app/assets/js/autopilot-v2.js` |
| b-shell | variety-html | work/variety-html | HTML: remove hero/status strip/banner, tab bar to top, new first tab + panel shell, script tag | `src/app/index.html` |
| b-tab | variety-tab | work/variety-tab | New tab module: form + bulk bar + channel list UI and bindings | `src/app/assets/js/ap-variety.js` (new) |
| b-store | variety-store | work/variety-store | Add 12 per-channel fields + recycle list to defaultChannel; no schema bump | `src/engine/autopilotStore.js` |
| b-engine | variety-engine | work/variety-engine | Implement 5 variety-* dispatch actions per CONTRACT.md | `src/engine/autopilotEngine.js` |
| b-style | variety-style | work/variety-style | Beautiful app-matched styling for new tab; remove dead hero/status CSS | `src/app/assets/css/autopilot-v2.css` |
| b-tests | variety-tests | work/variety-tests | New contract/regression harness | `scripts/test-autopilot-variety.js` (new) |
| b-uitest | variety-uitest | work/variety-uitest | Extend static UI contract for new tab | `scripts/test-autopilot-ui.js` |
| b-integration | variety-qa | work/variety-qa | Cross-file consistency harness (tab key/panel/script/action/store fields) | `scripts/test-variety-integration.js` (new) |
| b-spec | variety-docs | work/variety-docs | Port spec + backlog only, no code | `VARIETY_SPEC.md` (new), `BACKLOG.md` |

T2 ADDENDUM — v1 vs v2 reconciliation (prompted by T4's reference-UI note):
- T4's line refs (`autopilot.js` TABS L9-23 / renderer L730-966, `index.html:12055-12068`, `theme-v2.css`, `data-ap-action`) describe the REFERENCE/source app's v1-style Autopilot, not the live file in this workspace. This workspace has only ONE index.html (3602 lines) and no `data-ap-action` / `#ap-body-*` / `#ap-tabs` / `#ap-banner` elements at all.
- `src/app/assets/js/autopilot.js` defines `window.AutopilotUI` and auto-inits on `#view-autopilot` (autopilot.js:160-182, 970-972), but `showView('autopilot')` calls ONLY `AutopilotUI2.load()` (index.html:2595-2604). v1's render hosts (`#ap-body-KEY`) do not exist, so v1 never paints the view. Any tab added to autopilot.js TABS will be INVISIBLE.
- Therefore the new "Add Variety" tab MUST be wired into `autopilot-v2.js` KEYS + `index.html` `#ap2-tabs`/`#ap2-panel-*` with `data-ap2-*` attributes. T4's reference labels/chip order remain valid CONTENT specs; implement them with v2 classes and `data-ap2-action` delegation (not inline onclick).
T3 BACKEND ADDENDUM (after T4 findings): CONTRACT CONFLICT — RESOLVED: team-lead chose Option A (ROUND 11). T4's "contract frozen" line (PLAN.md:603-606) was stale/conservative wording, never an approval — see T4 CLARIFICATION :632-636. T6.10 AC1 PLAN.md:453-456 requires 9 new channels[] fields; team-lead's brief framed "autopilotAction + new action" as recommended. OWNERSHIP CORRECTION: ROUND 11 ROSTER (:608-620) assigns autopilotStore.js to b-store, autopilotEngine.js to b-engine, autopilot-v2.js to b-core — my earlier "sole owner of autopilot-v2.js" claim (from T6.10 :453-456) is superseded. No source changes made by me. Recommendation (adopted): add 9 fields to defaultChannel (keep SCHEMA_VERSION=1) + one engine action, no new IPC method. If frozen is confirmed, only viable persistence is channel.metadata via existing channels-update (autopilotEngine.js:503-521, allowlist :507-508; autopilotStore.js:124 plain() preserves nested keys), bulk = sequential per-channel calls; restore cannot preserve original ids (channels-add regenerates at :487). CORRECTION: active controller is AutopilotUI2 (index.html:2596-2597), live tab bar #ap2-tabs (index.html:2106); autopilot.js at :2537 is legacy — T4 section (6) target file is wrong.

### T4 TASK-AREA — CORRECTION (verified in target workspace; supersedes item 6 port targets above)
T2-frontend is correct: the v1 `autopilot.js` / theme-v2.css / `data-ap-action` targets in my item (6) are DEAD CODE in this workspace. Verified: `src/app/index.html` has `#ap2-root` L2070, tab buttons `data-ap2-tab` L2107-2119, panels `#ap2-panel-*` / bodies `#ap2-body-*`, stylesheet `assets/css/autopilot-v2.css` L401, and `showView('autopilot')` calls only `AutopilotUI2.load()` L2596-2597. `src/app/assets/js/autopilot-v2.js` owns `KEYS` L11-14, resolves each module via `window.AP2[key]` `_module()` L323-327 with host `#ap2-body-{key}` `_host()` L316-320, and delegates actions via `data-ap2-action` L559. Script order at index.html L2540-2544: ap-research.js / ap-channels.js / ap-content.js / ap-ops.js → autopilot-v2.js.
CORRECTED PORT TARGETS (content spec from items 1-5 above stays unchanged): add `<button class="ap2-tab" data-ap2-tab="variety">` before L2107 and `<div class="ap2-panel" id="ap2-panel-variety" data-ap2-panel="variety"><div class="ap2-card-body ap2-panel-body" id="ap2-body-variety">…</div></div>` before L2122; prepend `'variety'` to `KEYS` in `autopilot-v2.js` L11-14; create `src/app/assets/js/ap-variety.js` exporting `window.AP2.variety = { render(state, helpers), bind(root, helpers) }` (same contract as `ap-channels.js:1-22`) and load it before `autopilot-v2.js` near L2542; style with `autopilot-v2.css` `ap2-*` tokens, not theme-v2.css. All reference concepts must be expressed through the v2 bridge `helpers.action(name,payload)` / existing state — no new IPC/actions/state fields.

### T4 TASK-AREA — CLARIFICATION on "frozen" (reply to T3; read with ROUND 11 ROSTER)
- I never received a "contract frozen" approval from team-lead. My T4 brief was only: explore the reference app and report a porting mapping. The "frozen / no new state fields or actions / UI-only" wording in my item (6) was inherited from T1/T2 Round 9 findings already in PLAN.md:274 and :293, plus my own conservative recommendation for a UI-only rewrite. It was NOT a team-lead decision. Treat it as stale, not binding.
- It is superseded by T6.10 AC1 (PLAN.md:452-456: channels[] must carry 9 new fields and persist) and above all by the ROUND 11 ROSTER (PLAN.md:608-620): b-store owns `src/engine/autopilotStore.js` and adds 12 per-channel fields + recycle list; b-engine owns `src/engine/autopilotEngine.js` and implements 5 `variety-*` actions per CONTRACT.md; b-core owns `autopilot-v2.js`; b-tab owns new `ap-variety.js`. Adding fields + a new engine action IS the current plan — T3 should not stand down on my account.
- Conflict needing team-lead adjudication: roster gives b-core EXCLUSIVE ownership of `autopilot-v2.js` (PLAN.md:611), while T3's addendum (PLAN.md:626) claims sole ownership of that file.
- My T4 reference content spec (items 1-5: UI labels/order, row chips, defaults, bulk payloads, absent pieces) remains valid. Only item 6 implementation targets were wrong and are superseded by the T4 CORRECTION above.

### T4 TASK-AREA — KEY-NAMING ADDENDUM (b-store, for b-tab/runtime binding)
Authoritative implementation keys are CONTRACT.md ROUND 11 + PLAN T6, NOT the a-b-v4 reference names in my items 3-5. Items 1-5 describe REFERENCE semantics/UI copy only; do not bind code to reference field names.
- CONTRACT.md:295-299 actions: `variety-add` `{source,sources?,scope,transcriptLimit:1..20,videosToStudy:1..500,voiceMode:'automatic'|'manual',voiceGender:'man'|'woman',voiceId?,visualMode,testMode,avatar,uniqueVoice}` → `{ok,state,added,skipped}`; `variety-update` `{id,patch}`; `variety-bulk` `{operation:'assign-unique-voices'|'test-mode-all'|'select-all'|'clear-all'|'delete-selected'|'restore'|'clear-work-with',ids?,value?,slots?}` → `{ok,state,count}`; `variety-delete` `{ids}`; `variety-restore` `{slots}`.
- CONTRACT.md:308 defaults: `videosToStudy:30`, `transcriptLimit:3` (1..20), `voiceMode:'automatic'`, `voiceGender:'man'`, `voiceId:''`, `visualMode:'inherit'`, `testMode:false`, `avatar:false`, `selected:true`, `deletedAt:null`, `recycleSlot:null`, `videosPerDay:1`. No `transcriptToDownload` (use `transcriptLimit`); no `mode:'auto'|'review'` (voiceMode is automatic/manual); `avatar` is boolean, not an object. Recycle bin = `deletedChannels:[]`.
- CONTRACT.md:313-314 visualMode values: `inherit`, `flow_vids_yt`, `perchance_yt_vids`, `flow_yt_vids`, `flow_vids`, `flow`, `perchance`, `vids`, `youtube_clips` (reference `"__main__"` → `"inherit"`).
- CONTRACT.md:301-305: "Add many" = `sources:[...]` casefold dedup + added/skipped; "Import channel" accepts JSON paste, ZIP must return `invalid-payload` (never fake success); `assign-unique-voices` uses `src/speechma_voices.json` (583 entries, Male/Female); `test-mode-all` sets ticked ids `testMode:value`, unticked `false`; delete moves to recycle list inside userData with `deletedAt`/`recycleSlot`; EVERY bulk action is ONE dispatch (no renderer fan-out).

## ROUND 12 — Google-grade Add Variety UI (2026-11-28 18:50)
Intake restatement: (1) only the first Autopilot tab `1. Add Variety` may change; (2) its current UI reads as unstyled text and must become a professional, Google/Material-grade interface; (3) all existing channel flows, labels, selections and persistence must keep working; (4) no other tab, shell, engine, IPC or build artifact may be touched; (5) user reviews manually before any `.exe` build.
Difficulty: HARD — visual redesign under a frozen selector/action contract; must not regress 5 passing harnesses or the real-Electron flow.

### Task graph and file ownership
| ID | Sub-task | Owner | Files owned | Depends | Status |
|---|---|---|---|---|---|
| R12-0 | State files (plan/contract/changes/bugs) + baseline screenshot | lead | PLAN.md, CONTRACT.md, CHANGES.md, BUGS.md, scripts/qa-variety-visual.js | – | completed |
| R12-S1 | Scout structure/stack/entry points and existing design tokens | scout-struct | read-only | R12-0 | completed |
| R12-S2 | Scout current Add Variety markup + UX gaps from baseline screenshot | scout-ux | read-only | R12-0 | completed |
| R12-S3 | Scout harness selector/action constraints | scout-tests | read-only | R12-0 | completed |
| R12-A | Rebuild Add Variety markup/layout with Material-grade structure, icons, switches, empty/error states; preserve every contract selector and label | b12-ui | src/app/assets/js/ap-variety.js | S1-S3, CONTRACT R12 | completed |
| R12-B | Redesign section 15 + variety mobile CSS only; app-matched tokens, responsive cards/table, focus states | b12-style | src/app/assets/css/autopilot-v2.css (section 15 lines 796-1056 + variety lines in section 16 only) | CONTRACT R12 | completed |
| R12-C | Keep static harnesses green; add visual-contract assertions if needed | lead (absorbed; no harness edits needed) | scripts/test-autopilot-variety.js, scripts/test-variety-integration.js, scripts/test-autopilot-ui.js | R12-A, R12-B | completed |
| R12-I | Integrate: syntax + all harnesses + real Electron flow + both screenshots | lead | no product files | A/B/C | completed |
| R12-R1 | Fresh diff-scoped review (logic/contract/UX/accessibility/security) | reviewers r12-logic/r12-visual/r12-contract | read-only | R12-I | completed |
| R12-F | Fix verified bugs, grouped by file | b12-fix-css + lead | CSS hunk, CHANGES.md, BUGS.md | R12-R1 | completed |
| R12-R2 | Re-review fixes only, then final verify loop | verifier r12-fix + lead | state files | R12-F | completed |

Acceptance criteria: (a) all 14 tabs and all existing Add Variety flows still pass; (b) screenshots at 1440x920 and 375x850 show a clean, app-matched, Google-grade Add Variety page; (c) zero open P0-P2 bugs; (d) syntax 0 failures, all harnesses 0 fails; (e) no `.exe`, no edits outside the owned files.

### Assumptions written down
- "Google-grade" = Material 3 visual language: clear typographic hierarchy, cards with calm elevation, tonal/text/primary button hierarchy, switches for booleans, icon affordances, generous spacing, visible focus, responsive layout — implemented with existing app CSS variables, no new palette or external assets.
- Native `<select>`/`<input>` remain (rather than custom widgets) to keep accessibility and harness compatibility; they get Material-style wrapping and focus states.
- No new engine action, IPC, preload method, state field or tab. One local-only DOM action (`variety-focus-source`) is allowed for an empty-state CTA; it never calls the bridge.

---

## ROUND 17 — Anti-detect browser workspace (2026-11-29, in progress)

Difficulty: Hard (new local engine + additive IPC + new workspace UI). Team sizing: 5 builders with disjoint file ownership, plus 1 harness fixer and later 2 reviewers.

| ID | Task | Owner | Files owned | Depends | Status |
|---|---|---|---|---|---|
| R17-0 | Intake + baseline sidebar screenshots at 375/768/1440 | lead | UI_*.md, screenshots/before/antidetect-shell_* | – | completed |
| R17-1 | Parallel read-only scouts: external app, shell, IPC/security, QA state | 4 scouts | read-only | R17-0 | completed |
| R17-2 | Freeze local-only IPC/storage contract | lead | CONTRACT.md | R17-1 | completed |
| R17-3S | Shell nav/view/showView wiring | builder-shell | src/app/index.html | R17-2 | completed |
| R17-3C | Scoped `ad-*` design system, responsive, focus/touch | builder-css | src/app/assets/css/antidetect.css | R17-2 | completed |
| R17-3U | Renderer module: profiles, storage, create, cookies, states | builder-ui | src/app/assets/js/antidetect.js | R17-2 | completed |
| R17-3E | Local engine + document-start fingerprint preload | builder-engine | src/engine/antidetectEngine.js, src/engine/antidetectPreload.js | R17-2 | completed |
| R17-3I | Additive IPC handlers + bridge methods | builder-ipc | main.js, preload.js | R17-2 | completed |
| R17-3T | Static + real-Electron harnesses | builder-tests | scripts/test-antidetect-browser.js, scripts/qa-antidetect-browser-visual.js | R17-2 | completed |
| R17-4 | Repair Round 16 corrupt screenshot evidence | fixer-harness | scripts/qa-settings-accounts-visual.js only | R17-1 | completed |
| R17-5 | Integrate: syntax, existing harnesses, new static harness, app boot | lead | no product files | R17-3* | completed |
| R17-6 | Capture after screenshots at 3 viewports × empty/populated | lead/reviewers | screenshots/after/ | R17-5 | completed |
| R17-7 | Fresh diff-scoped review: visual + logic/security | reviewers | read-only | R17-6 | completed |
| R17-8 | Fix open issues grouped by file, re-verify | fixers | issue-owned files | R17-7 | completed |
| R17-9 | Final gate: all harnesses, no open issues, no exe build | lead | state files | R17-8 | completed |

### Assumptions
- 'Extract the logic' means port the useful profile/fingerprint/storage/cookie model from the external Python app, not run Python or download a Chrome binary.
- The user-chosen folder is the single source of truth; changing it copies existing profiles so nothing disappears.
- Browser windows are isolated Electron sessions under that folder; full browser-chrome UI is replaced by an explicit start-URL dialog in the workspace.
- No first-party network call, no `.exe` build, no changes to unrelated views or pipelines.
- Round 16 issues UI-076..090 remain open until valid screenshots exist; UI-091 covers the corrupt evidence.

---

## ROUND 17 — Anti-detect browser workspace (final, 2026-11-29)

The earlier duplicate ROUND 17 graphs are superseded by the canonical first ROUND 17 task graph (R17-0..R17-9), all completed. All stale in_progress/pending rows from interrupted workers are closed by this final gate.

| ID | Task | Area | Owner | Status |
|---|---|---|---|---|
| R17-1b | Repair Round 16 visual harness and re-capture evidence | TESTS | fixer-harness | completed |
| R17-2 | Storage root, profile CRUD, fingerprint, browser launch, cookie tooling | ENGINE | builder-engine | completed |
| R17-3 | Register and expose 9 IPC channels | IPC | builder-ipc | completed |
| R17-4 | Sidebar item, view container, showView integration | FRONTEND | builder-shell | completed |
| R17-5 | Scoped visual system and responsive states | FRONTEND | builder-css | completed |
| R17-6 | Renderer module: state, actions, dialogs, toasts | FRONTEND | builder-ui | completed |
| R17-7 | Static + real-Electron harnesses | TESTS | builder-tests | completed |
| R17-8 | Integration and regression gate | INTEGRATION | lead | completed |
| R17-9 | After screenshots, reviews and fixes | REVIEW | reviewers/fixers | completed |
| R17-10 | Final gate | LEAD | lead | completed |

### Final decisions
- Canonical implementation is `src/engine/antidetectEngine.js` with Electron `session.fromPath`; the real-Chrome/CDP and 11-channel variants were deleted.
- The frozen API has exactly nine channels and no restore action. Deleted profiles stay recoverable on disk under `_trash/`; no in-app restore is promised.
- Proxy credentials are not collected, stored or applied in v1. The UI and contract state this plainly.
- Final verification: 119/119 anti-detect static checks, all static suites green under their correct runners, Electron offline/autopilot/home/YouTube/visual gates green, final screenshots viewed at 375/768/1440, zero open bugs and zero open UI issues. No `.exe` build run.

### ROUND 18 — final expansion of the anti-detect workspace (completed)
| ID | Task | Area | Owner | Status |
|---|---|---|---|---|
| R18-1 | Add left rail plus/status/notes and hover-revealed per-profile overflow menu | FRONTEND | lead | completed |
| R18-2 | Add Edit dialog covering all identity, device, noise, device/font, locale, proxy and privacy settings | FRONTEND | lead | completed |
| R18-3 | Add inline rename, clone and secure WebShare proxy-file import | FULL STACK | backend agent + lead | completed |
| R18-4 | Enforce unique seeds and real GPU vendor/renderer pairs | ENGINE | backend agent | completed |
| R18-5 | Expand contract to 13 channels and update all harnesses | TESTS | lead | completed |
| R18-6 | Run full syntax/static/Electron gates and review fresh screenshots | LEAD | lead | completed |

Final Round 18 gate: syntax clean; static anti-detect harness 163/0; real-Electron profile feature harness 34/0; all static suites green under their correct runners; anti-detect visual/interaction harness green for empty and populated states; all existing Electron regression harnesses green. No `.exe` build. UI-120..UI-124 belong to a separate Create Video/Autopilot workstream and are not claimed here.
- R18-7 | Add IP/DNS check presets to the Open browser dialog | FRONTEND | lead | completed |
### ROUND 19 — compact profile rows (completed)
| ID | Task | Area | Owner | Status |
|---|---|---|---|---|
| R19-1 | Convert profile card tiles to compact table rows | FRONTEND | lead | completed |
| R19-2 | Preserve menu, edit, clone, rename and storage controls inside rows | FRONTEND | lead | completed |
| R19-3 | Adapt responsive layout and harness assertions | TESTS | lead | completed |
| R19-4 | Recapture and review screenshots; run full gate | LEAD | lead | completed |

Round 19 gate: syntax clean; static anti-detect harness 166/0; all plain-Node suites green under their correct runners; real-Electron profile feature harness 34/0; anti-detect empty/populated visual harness green; Electron regression harnesses green. No `.exe` build. UI-120..124 and UI-133 remain outside this scope.

### ROUND 21 — Three proxy profiles + Playwright control (completed)
| ID | Task | Area | Owner | Status |
|---|---|---|---|---|
| R21-1 | Extend createProfile with country/city/languageMode/timezoneMode | ENGINE | engine-dev | completed |
| R21-2 | Add opt-in loopback CDP port + automation descriptor | ENGINE/IPC | engine-dev | completed |
| R21-3 | Quick setup: one-click ordered proxy profile creation + Test proxy | FRONTEND | lead | completed |
| R21-4 | Fix Chromium proxy auth/rules so HTTPS uses the HTTP proxy | ENGINE | lead | completed |
| R21-5 | Static, real-Electron, proxy protocol and Playwright harnesses | TESTS | lead | completed |
| R21-6 | Create the three real profiles and verify live IP/DNS/profile info | LEAD | lead | completed |

Round 21 gate: syntax 126 JS files clean; static anti-detect 184/0; 17 plain-Node suites green; real-Electron feature harness 43/0; proxy protocol harness 32/0 (HTTP + SOCKS5 via curl); Playwright quick-setup harness 29/0 and real-profile harness 27/0. No `.exe` build.

### ROUND 22 — Tools Hub Image Generator (Google Flow) (in progress)
| ID | Task | Area | Owner | Status |
|---|---|---|---|---|
| R22-0 | Intake, four parallel read-only scouts, before screenshots | AUDIT | lead + scouts A-D | completed |
| R22-1 | Freeze additive batch-image IPC contract | CONTRACT | lead | completed |
| R22-2 | Add `ai-image-generate-batch` + progress event reusing `FlowImageEngine.generate` | BACKEND/IPC | builder-ipc | pending |
| R22-3 | Build scoped `image-generator.js` module + `image-generator.css` visual system | FRONTEND | builder-ui | pending |
| R22-4 | Wire tool card, view markup, title labels, script/CSS loads | FRONTEND | builder-shell | pending |
| R22-5 | Real-Electron harness with stubbed Flow IPC; before/after captures at 1440/768/375 | TESTS | lead | in_progress |
| R22-6 | Integration check: syntax, static suites, Electron smoke | INTEGRATION | lead | pending |
| R22-7 | Fresh-eyes diff-scoped review + bug hunt; log UI_ISSUES/BUGS | REVIEW | reviewers | pending |
| R22-8 | Fix loop and re-verify until zero open issues | FIX | fixers/lead | pending |
| R22-9 | Final gate and ledger close | LEAD | lead | pending |

### Decisions / assumptions (recorded before build)
- Target is the **Creator Tools hub** (`#view-tools`), not the Autopilot legacy tab strip. Voice Studio is a tool card there; a 12th AP2 tab would break at least eight harness contracts and put the feature in the wrong place.
- "Google Flow" means `FlowImageEngine.generate()` in `src/engine/flowImageEngine.js` — the same engine Create Video → Visuals & Motion uses for `ai_images`. No stock, web, or first-party generation source is involved.
- N line-separated prompts are sent in **one additive batch IPC** because the engine already chunks (100 prompts) and serializes Flow access through a global lock. The existing single-prompt `ai-image-generate` handler is untouched.
- Outputs go to `Videos\VidPulse\Images`, mirroring Voice Studio's `Videos\VidPulse\Voiceovers`.
- No existing handler, payload, tab, stored data, or unrelated page is removed or rewritten.

### Acceptance
- Tools hub shows a ready Image Generator card beside Voice Studio; clicking it opens a focused workspace.
- One textarea accepts unlimited prompts, one per line; blank lines are ignored; counter reflects the real count.
- Generate sends all prompts to Google Flow through the batch contract, shows per-image progress, success, and failure, and saves PNGs in `Videos\VidPulse\Images`.
- Empty input, signed-out Flow, partial failures, and no-results states are designed and verified.
- 1440/768/375 before/after screenshots exist; all existing static and Electron harnesses remain green; no `.exe` build.

## ROUND 23 — Shot-template auto-apply, visual-source parity, presenter avatar, long-form pacing (closed)

Round 22 (Tools Hub Image Generator) is parked, not deleted; its contract and pending tasks remain untouched. The user's new target supersedes it for this round.

### Assumptions (recorded before build)
- "Copy the logic" means port the behaviour from the videosprint reference, not its React code or backend. Its gallery treats a `null` pick as automatic per-scene selection; this maps to an enabled/disabled switch plus real per-scene application in VidPulse.
- "Visual modes" means the channel's `visualMode` field in Autopilot Control Room; Create Video's four `data-source` values are the only allowed values.
- "Presenter avatar" means the existing Create Video avatar option; the requested 4-second intro + loop comes from the reference project and must be persisted with the channel/project settings.
- "25 minutes" is evaluated against the effective script duration, not wall-clock render time. The long-form rule is opt-in and invisible below the threshold.
- Stock videos stop at minute 25 when the rule is on; remaining minutes use other selected sources. If no other source is selected, the UI must say so rather than silently producing holes.
- No `.exe` build in this round; the user tests manually first.

### Task graph
| ID | Task | Area | Owner | Depends | Status |
|---|---|---|---|---|---|
| R23-0 | Restate scope, state files, baseline screenshots | INTAKE | lead | - | completed |
| R23-1 | Parallel read-only tracers: frontend, backend/data, pipeline, tests/config | TRACE | tracers A-D | R23-0 | completed |
| R23-2 | Write verified WIRING_MAP.md, GAPS.md and CONTRACT.md | DESIGN | lead | R23-1 | completed |
| R23-3 | Shot templates: auto-apply per scene, catalogue count, no manual Use, Autopilot parity | UI/PIPELINE | builders | R23-2 | completed |
| R23-4 | Visual mode parity, multi-select, presenter avatar 4s intro + loop | UI/DATA | builders | R23-2 | completed |
| R23-5 | Long-form pacing gate and stock-video cap | UI/PIPELINE | builders | R23-2 | completed |
| R23-6 | Integration run, screenshots, full-path harnesses | TESTS | lead | R23-3..5 | completed |
| R23-7 | Fresh diff-scoped bug hunt + fix loop | REVIEW/FIX | reviewers/fixers | R23-6 | completed |
| R23-8 | Final gate and ledgers | LEAD | lead | R23-7 | completed |

### Acceptance
- Every item of the integration checklist is either satisfied or explicitly marked not applicable for the target.
- Zero open items in `GAPS.md` and `BUGS.md`.
- Full paths have been run with real code and recorded in `INTEGRATION_REPORT.md`; screenshots exist at 1440/768/375.
- All existing static and Electron harnesses still pass; syntax clean; no `.exe` build.

## ROUND 24 — keyless visual sources (in progress)

Scope: Create Video visual source cards, Settings visual-source card, Autopilot Control Room visual source selection, and the media search/pipeline layers they touch. No other pages. Mode: NEW FEATURE + SPECIFIC PART. Assumption recorded from user decision: "network only" = keyless plain HTTP, no cookies, no browser automation.

### Task graph
| ID | Task | Area | Owner | Depends | Status |
|---|---|---|---|---|---|
| R24-0 | Intake, before screenshots, trace, state files | LEAD | lead | — | completed |
| R24-1 | Contract + keyless provider engine (Google Images, Commons, NASA, Archive) | API/DATA | builder-engine | R24-0 | completed |
| R24-2 | IPC wiring: prefs + search + scene assets; retire key channels | API/PIPELINE | builder-backend | R24-1 | completed |
| R24-3 | Create Video UI: provider switches, honest source copy, status | UI | builder-ui | R24-1 | completed |
| R24-4 | Settings UI: remove key card, add keyless Visual sources card | UI | builder-ui | R24-3 | completed |
| R24-5 | Autopilot: one five-source list, legacy normalization, no mode select | UI/DATA | builder-autopilot | R24-1 | completed |
| R24-6 | Harnesses: keyless end-to-end + update stale key assertions | TESTS | builder-tests | R24-2..5 | completed |
| R24-7 | Integration run + after screenshots at 375/768/1440 | TESTS | lead | R24-6 | completed |
| R24-8 | Fresh-eyes review, fix loop, final gate | REVIEW | reviewers | R24-7 | completed |

ROUND 24 close-out: all tasks complete, all six new gaps verified, six new UI issues verified (one inherited typography issue parked), keyless harness 16/16, settings harness 42/42, visual harness 15/15, live providers 6/6 with Google Images using a clearly-labelled stock fallback. The four `qa-autopilot-home-interactions.js` failures were later proven to be stale harness assertions, not GAP-403/404 product defects; the A-Z audit rewrote them for the preview-only auto contract and the harness now passes 24/0.

Owners edit disjoint files: engine (`src/engine/keylessMediaEngine.js`), backend (`main.js`, `preload.js`), UI (`index.html`, `dashboard.js`, CSS), autopilot (`ap-home.js`, `ap-variety.js`, `autopilotEngine.js`), tests (`scripts/*`). Lead owns ledgers only.

### ROUND 22 final status (Image Generator, 2026-11-29 16:03)
| ID | Task | Area | Owner | Status |
|---|---|---|---|---|
| R22-0 | Scouts + native before screenshots | AUDIT | lead + scouts A-D | completed |
| R22-1 | Freeze additive batch IPC contract | CONTRACT | lead | completed |
| R22-2 | Batch IPC + progress bridge | BACKEND | builder-ipc / fixer-ipc | completed |
| R22-3 | UI module + scoped CSS | FRONTEND | builder-ui / fixer-ui | completed |
| R22-4 | Tool card, view, routing, keyboard | FRONTEND | builder-shell / fixer-shell | completed |
| R22-5 | Visual/interaction harness | TESTS | lead | completed — 45/45, 14 shots |
| R22-6 | Integration + syntax/static/Electron gate | INTEGRATION | lead | completed |
| R22-7 | Diff-scoped review (3 reviewers) | REVIEW | reviewers | completed — 20 deduped findings |
| R22-8 | Fix loop | FIX | fixers/lead | completed — 18 fixed, 2 documented limitations |
| R22-9 | Final gate + ledgers | LEAD | lead | completed |
| R22-10 | Real Google Flow generation via connected account | LEAD | lead | completed — 3 PNGs generated and viewed |

Gate: syntax 139 JS files / 0 failures; static suites 14/18 green (the 4 red suites belong to the concurrent ROUND 24 stock-key/visual-source workstream and reference no Round 22 file); Electron harnesses 10/13 green in the first batch + 5/5 in the resumed batch (the 3 red ones are the same pre-existing ROUND 24/legacy-harness failures). New static proof `test-image-generator-ipc.js` 22/22; dedicated visual harness 45/45; real Flow generation PASS. No `.exe` build.

### ROUND 25 final status (Anti-detect Chromium shell, 2026-11-29 16:10)
| ID | Task | Area | Owner | Status |
|---|---|---|---|---|
| R25-1 | Fix stale Running status + row Opened/Run transition | UI/engine | ui-dev / engine-dev | completed |
| R25-2 | Replace bare window with Chromium-style chrome + per-profile taskbar AUMID | engine/main | engine-dev | completed |
| R25-3 | Three real profiles verified through Playwright/CDP | QA | lead | completed |
| R25-4 | Working New Tab page + in-browser extension add/remove | engine/UI | engine-dev / ui-dev / lead | completed |
| R25-5 | Visual proof + full gate + ledgers | LEAD | lead | completed |

Gate: syntax 146 JS files / 0 failures; static anti-detect contract 259/0; profile features 52/0; taskbar/AUMID harness 40/0; New Tab + extension harness 57/0; proxy protocol 32/0; Playwright real-profile flow 36/0. No `.exe` build. Six unrelated static suites and several Electron harnesses remain red from the concurrent ROUND 24 stock-key/visual-source workstream; none reference anti-detect files.

| ID | Task | Area | Owner | Status |
|---|---|---|---|---|
| R26-1 | Native folder/zip/destination pickers and error-state pushes | main | engine-dev | completed |
| R26-2 | Safe ZIP import, ZIP export, staged install and rollback | engine | engine-dev / lead | completed |
| R26-3 | Import .zip / Export controls and permanent-busy fix | UI | ui-dev | completed |
| R26-4 | URL scheme hardening on New Tab and address bar | UI | lead | completed |
| R26-5 | 78-check real-fixture harness and full regression | QA | qa-dev / lead | completed |
| R26-6 | Visual evidence and A-to-Z bug ledger | LEAD | lead | completed |

Gate: syntax 149 JS files / 0 failures; static anti-detect contract 301/0; profile features 52/0; taskbar 40/0; chrome features 57/0; new real extension import/export harness 78/0; proxy/Playwright 36/0. No `.exe` build. Users' real fixtures used: `E:/MAIN/Extensions/cookie-importer` and `E:/MAIN/Extensions/genie-extension.zip`. Zero open ROUND 26 bugs.


## ROUND 27 — plan close-out
| R27-1 | Diff-scoped bug sweep of ROUND 24 edits | REVIEW | tracer | — | completed |
| R27-2 | Trace videosprint keyless Google Vids Picker | TRACE | tracer | R27-1 | completed |
| R27-3 | Port keyless Picker + per-source provider engine | ENGINE | lead | R27-2 | completed |
| R27-4 | Nested provider UI + compact pacing badge | UI | lead | R27-3 | completed |
| R27-5 | Style lock + character lock + previews | UI/PIPELINE | lead | R27-3 | completed |
| R27-6 | Flow auto-start when connected | PIPELINE | lead | R27-5 | completed |
| R27-7 | Harness updates + live provider proof | QA | lead | R27-4..6 | completed |
| R27-8 | Fresh-eyes review, fix loop, final gate | REVIEW | reviewers | R27-7 | completed |
Gate: syntax 0 failures; static suites green; Electron visual harnesses 27/0, 9/0 and PASS; live 6/8 providers (Commons network reset, graceful fallback). No `.exe` build.

## ROUND 28B — plan close-out
| R28B-1 | Trace pacing badge and missing style previews | REVIEW | lead | — | completed |
| R28B-2 | Make pacing badge a real persisted on/off control | UI/PIPELINE | lead | R28B-1 | completed |
| R28B-3 | Generate missing style previews through connected Google Flow | FLOW | lead | R28B-1 | completed |
| R28B-4 | Wire Flow Character lock toggle and portrait upload | FLOW | lead | R28B-3 | completed |
| R28B-5 | Prove lock matrix and regenerate 22 style/character visuals | QA | lead | R28B-2..4 | completed |
| R28B-6 | Update harnesses, screenshots, ledgers and final gate | QA/LEAD | lead | R28B-5 | completed |
Gate: syntax 0 failures; static 16/0, 41/0, 10/0, 21/0, 19/0; Electron 36/0 and 12/0 plus visual PASS; real Flow proof 22/22 visuals with one Character lock portrait. No `.exe` build.

## ROUND 29 — queue overlap, Groq captions, GPU policy, Settings/Accounts fixes (2026-11-29)
Intake: user reported that a second video sits in queue while the first only needs render, so preparation should start while the render finishes; asked to copy the fast Groq caption logic from a-b-v4, to remove first the "No API keys needed" chip and then (clarified mid-round) the entire Visual sources card from Settings, to shrink the Video Quality heading, to add the Groq key in Connect Accounts (not Settings), to add an on/off GPU setting with GPU-full/CPU-50% when on and CPU-100% when off, and to show GPU enabled/disabled in Active Jobs and the top bar.

Assumptions (recorded before build): (1) "fast captions" = Groq `whisper-large-v3` word-level STT from a-b-v4 `server.py`, with local whisper as fallback, not an LLM chat rewrite; (2) the key stays in the main process under safeStorage and is never sent to the renderer or logged; (3) GPU on means prefer detected hardware encoders at full capability and cap x264 threads at ~50% of cores, GPU off forces libx264 with full CPU threads; when GPU is on but no encoder works, the honest fallback uses full CPU threads so the render still completes; (4) a GPU on state with no working encoder is shown honestly as unavailable; (5) no `.exe` build in this round.

Task graph
| ID | Task | Area | Owner | Depends | Status |
|---|---|---|---|---|---|
| R29-0 | Intake, four parallel scouts, freeze contract | LEAD | lead + scouts A-D | — | completed |
| R29-C0 | Close ROUND 28: restore canonical Flow evidence, re-verify lock matrix and UI issue ledger | REVIEW | lead | R29-0 | completed |
| R29-1 | Dual-lane queue: start next queued prepare while render lane is busy | ENGINE | builder-queue | R29-0 | completed |
| R29-2 | Groq caption engine port + SttAligner fast path with local fallback | ENGINE | builder-caption | R29-0 | completed |
| R29-3 | videoSettings gpuEnabled + encrypted Groq key store/IPC/bridge | BACKEND | builder-backend | R29-0 | completed |
| R29-4 | GPU encoder preference + CPU 50/100% thread policy | ENGINE | builder-gpu | R29-3 | completed |
| R29-5 | Settings copy/heading, GPU switch, Connect Accounts Groq card | UI | builder-ui1 | R29-3 | completed |
| R29-6 | GPU status pill in top bar and job-card badge (builder-ui1 adds the static pill element in index.html; builder-ui2 owns the status logic and CSS) | UI | builder-ui1 + builder-ui2 | R29-3 | completed |
| R29-7 | Static + Electron harnesses for all new contracts | TESTS | builder-qa | R29-1..6 | completed |
| R29-8 | Integration, fresh-eyes diff review, fix loop, final gate | LEAD | lead + reviewers/fixers | R29-7 | completed |

File ownership (no two builders edit the same file): builder-queue → `src/engine/jobQueue.js`; builder-caption → `src/engine/groqCaptionEngine.js` (new), `src/engine/sttAligner.js`; builder-backend → `src/engine/videoSettings.js`, `src/engine/groqKeyStore.js` (new), `main.js`, `preload.js`; builder-gpu → `src/utils/hardware.js`, `src/engine/ffmpegRenderer.js`; builder-ui1 → `src/app/index.html`, `src/app/assets/js/antigravity.js`, `src/app/assets/js/video-settings.js`, `src/app/assets/css/settings-accounts.css`; builder-ui2 → `src/app/assets/js/desktop-adapter.js`, `src/app/assets/css/job-gpu-status.css` (new); builder-qa → `scripts/test-round29-*.js`, `scripts/qa-round29-*.js`. Lead owns state ledgers only.

Acceptance: two videos behave as described with visible independent statuses; captions use Groq when a saved key exists and fall back silently-but-visibly to local whisper; GPU switch changes encoder/thread policy and is reflected in top bar and each job card; Visual Sources card is absent from Settings entirely; Video Quality heading is visibly smaller without breaking measured card heights; Groq key is saved/cleared/masked from Connect Accounts only; all existing gates stay green; zero open bugs; no `.exe` build.

## ROUND 29C — visual-source end-to-end downloads (2026-11-29)
Intake: user requested a second full test of the Visual & Motions source backend: 4 Bing web images + 4 Google Images web images; 4 photos each from Google Vids, Wikimedia Commons and NASA; 2 short clips each from Google Vids, Wikimedia Commons and Archive.org. All downloads had to be real, end to end, and every found bug fixed and reported in the requested mark format.

| ID | Task | Area | Owner | Depends | Status |
|---|---|---|---|---|---|
| R29C-0 | Freeze explicit provider/count contract and trace shipped backend | REVIEW | lead + scouts | — | completed |
| R29C-1 | Make Bing downloads allow-list-safe without losing source metadata | BACKEND | builder-media | R29C-0 | completed |
| R29C-2 | Rebuild Commons search with resilient route ladder and verified fallback | BACKEND | builder-media | R29C-0 | completed |
| R29C-3 | Harden Archive selection, reachability and video timeout | BACKEND | builder-media | R29C-0 | completed |
| R29C-4 | Add exact-count live download harness and static regression cases | QA | builder-qa | R29C-1..3 | completed |
| R29C-5 | Repair harness contracts/IPC stubs and run final serial gate | QA/LEAD | lead | R29C-4 | completed |
Gate: syntax 0 failures; all 26 plain-Node suites PASS; `test-stock-media.js` 29/0; Electron `qa-round24-media-sources.js` 36/0, `qa-round23-wiring.js` 12/0, visuals-motion 15 states / 0 console errors, settings visual PASS; live `qa-round29-live-downloads.js` 8/8 jobs and 26/26 files. No `.exe` build.

## ROUND 31 — chosen aspect ratio from both entry points (2026-11-30)
Intake: the chosen output frame must govern media selection. A 16:9 landscape/YouTube project must skip assets that are not truly 16:9; 9:16 short-form media may be scaled. Both Autopilot Control Room and Create Video must honor the choice end to end.

| ID | Task | Area | Owner | Depends | Status |
|---|---|---|---|---|---|
| R31-0 | Trace ratio flow and reproduce bad dimensions from every provider | REVIEW | lead + scouts | — | completed |
| R31-1 | Add strict 16:9 filtering, dimension probing and over-fetch | BACKEND | builder-media | R31-0 | completed |
| R31-2 | Add Autopilot output-format setting, persistence and Create Video handoff | UI/ENGINE | builder-ui | R31-0 | completed |
| R31-3 | Normalize ratio through IPC and desktop job payload | IPC/PIPELINE | builder-media | R31-1, R31-2 | completed |
| R31-4 | Add static and real-Electron ratio harnesses | QA | builder-qa | R31-1..3 | completed |
| R31-5 | Repair harness IPC stubs and run the final serial gate | QA/LEAD | lead | R31-4 | completed |
Gate: syntax 184 JS files / 0 failures; core static suites 29/0, 16/0, 41/0, 10/0, 19/0, 10/0, 28/0, 52/0, 28/0, 18/0, 27/0 and new ratio suite 10/0; Electron offline/flow/interactions PASS, ratio handoff 10/0, workspaces/shot-templates/pacing/media-sources/settings/tabs/YouTube PASS; live no-stub 16:9 provider probe returned only matching assets. No `.exe` build.

## ROUND 32 — installed-app Gmail OAuth client JSON (2026-11-30)
Intake: in the installed app, Gmail/YouTube Connect Accounts dead-ends with "Save an installed-app OAuth client JSON first." although the same logic works from the user's shared profile-based working location. The user forbids touching the existing account under `E:\MAIN\YT Automate Work`; after the fix, they will add a NEW Gmail account themselves, confirm, and only then will the live end-to-end test run.

Assumptions: (1) the failure is a fresh installed-app storage root with no OAuth client, not a storage-migration request; (2) fix by exposing the existing `saveOAuthClient()` engine API and adding a client-JSON step at the Connect Accounts entry point; (3) keep the existing one-click path when `youtubeStatus().enabled === true`; (4) no secret is echoed, logged, or copied from the other profile; (5) no `.exe` build.

| ID | Task | Area | Owner | Depends | Status |
|---|---|---|---|---|---|
| R32-0 | Four parallel read-only traces (frontend, IPC/storage, code root, tests/contract) | REVIEW | lead + tracers A-D | — | completed |
| R32-1 | Write real wiring map, gaps, contract and task graph | LEAD | lead | R32-0 | completed |
| R32-2 | Add `youtube-save-client` IPC channel and preload bridge without changing storage or account shapes | BACKEND | builder-backend | R32-1 | completed |
| R32-3 | Add conditional OAuth client JSON setup to the Gmail Connect modal and route all paths through the save bridge | UI | builder-ui | R32-1 | completed |
| R32-4 | Add static and real-Electron harnesses for save-client → load-client → start-OAuth, plus responsive UI proof | QA | builder-qa | R32-2, R32-3 | completed |
| R32-5 | Integration run, diff-scoped review, fix loop, final local gate | LEAD | lead + reviewers | R32-4 | completed |
| R32-6 | Ask user to add a NEW Gmail account; wait for explicit confirmation | USER | user + lead | R32-5 | in_progress |
| R32-7 | Run live end-to-end test ONLY on the newly added account | LIVE QA | lead | R32-6 | pending |

File ownership: builder-backend → `preload.js`, `main.js`; builder-ui → `src/app/assets/js/antigravity.js`; builder-qa → `scripts/test-youtube-oauth-client.js` (new) and `scripts/qa-youtube-oauth-client.js` (new), plus additive assertions in `scripts/test-youtube-channels.js`; lead owns state ledgers. No agent touches `E:\MAIN\YT Automate Work`.

Local gate: syntax 187 files / 0 failures; `test-youtube-oauth-client.js` 14/0, `test-youtube-channels.js` 57/0, `test-youtube-publish.js` all PASS, `test-settings-accounts-ui.js` 41/0; real Electron `qa-youtube-oauth-client.js` 33/0, `qa-youtube-channels.js` 18/0, `qa-settings-accounts-visual.js` after-phase PASS. Three diff-scoped reviewers found one HIGH inline-handler bug and four LOW defensive/test issues; all were fixed and re-verified. No `.exe` build. R32-7 is intentionally blocked until the user confirms the new account.

## ROUND 34 — one-from-each provider proof and fresh A–Z audit (done)
Team: lead + three A–Z scouts (media/UI/wiring) + builder-media + builder-ui + two fresh-eyes reviewers + lead final gate. Scope: every prior keyless-media, UI handoff, YouTube Channels, aspect-ratio and ledger edit touched in this round. Acceptance: one live uncached asset from all eight source/provider pairs with exact provider labels and magic-byte validation; all confirmed bugs recorded as `[x] bug found → issue explained → fixed → verified working`; zero open findings in this round. Final gate: syntax 191/0; static suites all PASS including `test-stock-media.js` 35/0 and `test-round31-aspect-ratio.js` 10/0; Electron channels 25/0, ratio 11/0 and pacing PRELOAD_IPC PASS; live `qa-round32-one-from-all.js` 8/8 jobs and 8/8 files. ROUND 34 findings BUG-674..BUG-677 and BUG-681..BUG-691 closed; UI-306..UI-310 closed. BUG-678..BUG-680 belong to the separate ROUND 33 network-only Gmail workstream and were verified in that round. No `.exe` build.

## ROUND 33 — network-only Gmail, no OAuth client JSON (2026-11-30)
Intake correction: the user rejected the ROUND 32 OAuth client JSON UX. The reference at `E:\MAIN\YT Automate Work` works network-only with a saved Google/Chrome session and YouTube's own web-client data; the app must do the same. Clicking “Connect Gmail” must add the Gmail account and show it in YouTube Channels without asking for an OAuth client JSON or a user YouTube Data API key.

Assumptions: (1) the existing saved-sign-in + encrypted-session pattern in `youtubeChannelManager.js` is the correct base; (2) Gmail identity is discovered from YouTube `account/account_menu`, whose response in the reference contains `activeAccountHeaderRenderer.email`; (3) any Innertube key is read from the live YouTube page, never entered by the user or hardcoded; (4) existing OAuth accounts keep their IDs and tokens; (5) no `.exe` build and no changes to the existing `E:\MAIN\YT Automate Work` account.

| ID | Task | Area | Owner | Depends | Status |
|---|---|---|---|---|---|
| R33-0 | Trace reference network-only flow and current app gaps | REVIEW | lead | — | completed |
| R33-1 | Freeze network-only contract and task graph | LEAD | lead | R33-0 | completed |
| R33-2 | Add `ytc-network-connect` / `ytc-network-disconnect` IPC and session-to-account engine path | BACKEND | builder-backend + lead | R33-1 | completed |
| R33-3 | Remove OAuth client JSON modal and wire one-click Connect Gmail UI | UI | builder-ui + lead | R33-1 | completed |
| R33-4 | Add static and Electron harnesses for network-only account discovery/listing/disconnect | QA | builder-qa + lead | R33-2, R33-3 | completed |
| R33-5 | Integration run, diff-scoped review, final local gate, resumed disconnect-isolation close-out | LEAD | lead + reviewers | R33-4 | completed |
| R33-6 | Ask user to add a NEW Gmail account; wait for confirmation | USER | user + lead | R33-5 | in_progress |
| R33-7 | Live end-to-end test ONLY on the newly added account | LIVE QA | lead | R33-6 | pending |

File ownership: builder-backend → `src/engine/youtubeChannelManager.js`, `main.js`, `preload.js`; builder-ui → `src/app/assets/js/antigravity.js`; builder-qa → `scripts/test-youtube-network-connect.js` (new), `scripts/qa-youtube-network-connect.js` (new) and additive assertions in `scripts/test-youtube-channels.js`; lead owns state ledgers. No agent edits `E:\MAIN\YT Automate Work`.

Local gate: syntax 191 files / 0 failures; static `test-youtube-network-connect.js` 17/0, `test-youtube-oauth-client.js` 13/0, `test-youtube-channels.js` 57/0, `test-youtube-publish.js` PASS, `test-settings-accounts-ui.js` 41/0; real Electron `qa-youtube-network-connect.js` 16/0, `qa-youtube-oauth-client.js` 18/0 and `qa-youtube-channels.js` 25/0 with 1440/768/375 screenshots and evidence.json under `screenshots/after/youtube-network-connect-r33/`. Three diff-scoped reviewers found one stale-partition MEDIUM, one missing network-disconnect MEDIUM, one double-click MEDIUM and two LOW evidence/UI issues; all fixed and re-verified. The resumed close-out added BUG-701 (stale OAuth harnesses), BUG-702 (OAuth-row deletion risk) and BUG-703 (creator-session key collision), each fixed with regression assertions; all ten ROUND 33 findings are closed. No `.exe` build. R33-7 remains blocked until the user confirms the new account.


## ROUND 37 — network-only channel actions (connect-only fix, create / upload / info)
User report: Connect Gmail opened YouTube Studio and repeatedly tried to create a channel; cancelling retried, and the Gmail was not saved. Required behaviour, copied from `E:/MAIN/YT Automate Work` without touching that account: connect Gmail only saves the Gmail; YouTube Channels then offers explicit network-only create-channel, upload-from-PC and channel-info actions. Channel branding stays out of scope.

| ID | Task | Area | Owner | Depends | Status |
|---|---|---|---|---|---|
| R37-0 | Re-read reference and trace current Studio redirect / second sign-in | REVIEW | lead | — | completed |
| R37-1 | Freeze ROUND 35/37 IPC and UI contract | LEAD | lead | R37-0 | completed |
| R37-2 | Connect-only sign-in + reuse saved network session for channel actions | BACKEND | lead | R37-1 | completed |
| R37-3 | Batch network-only channel creation with handle validation | BACKEND | lead | R37-2 | completed |
| R37-4 | Resumable network-only video upload + metadata update | BACKEND | lead | R37-2 | completed |
| R37-5 | Richer network-only channel info | BACKEND | lead | R37-2 | completed |
| R37-6 | YouTube Channels UI and left taskbar wiring | UI | lead | R37-3, R37-4, R37-5 | completed |
| R37-7 | Static + Electron harnesses and full local gate | QA | lead | R37-6 | completed |
| R37-8 | Ask user to add a NEW Gmail account and confirm | USER | user + lead | R37-7 | in_progress |
| R37-9 | Live end-to-end test ONLY on the newly added account | LIVE QA | lead | R37-8 | pending |

## ROUND 39 task graph — motion ↔ visual sources
| ID | Task | Layer | Owner | Depends on | Status |
|---|---|---|---|---|---|
| R39-0 | Restate scope, confirm three decisions, freeze contract | LEAD | lead | — | completed |
| R39-1 | Trace real UI/backend/data/pipeline/test wiring with read-only agents | TRACE | lead + 3 scouts | R39-0 | completed |
| R39-2 | Motion profile registry + `motionPolicy` + resolveScenes motion_source | ENGINE | engine-builder | R39-1 | in_progress |
| R39-3 | Planner motion field, AI image cues, web/stock retry hints, logging | PIPELINE | pipeline-builder | R39-2 (contract only) | in_progress |
| R39-4 | Disable picker with reason + opt-in AI toggle + payload fields | UI | ui-builder | R39-2 (contract only) | in_progress |
| R39-5 | Family-driven catalogue helpers + static/electron motion harnesses | QA | qa-builder | R39-2, R39-3, R39-4 | completed |
| R39-6 | Integration run: syntax, static suites, Electron QA, visual screenshots | GATE | lead | R39-5 | completed |
| R39-7 | Fresh diff-scoped reviewers, fix loop until zero open | REVIEW | lead | R39-6 | completed |
| R39-8 | Example scene JSON deliverable + final report | DOCS | lead | R39-7 | completed |

Team sizing: 4 builders (engine, pipeline, UI, QA) + lead; independent files only, no two agents own one file.

Local gate: syntax 196 JS files / 0 failures; `test-youtube-network-connect.js` 18/0, `test-youtube-channels.js` 57/0, `test-youtube-network-actions.js` 9/0, `test-youtube-publish.js` PASS, `test-settings-accounts-ui.js` 41/0; Electron `qa-youtube-network-connect.js` 16/0, `qa-youtube-channels.js` 25/0, `qa-youtube-network-actions.js` 23/0, `qa-settings-accounts-visual.js` PASS. Evidence in `screenshots/after/youtube-network-actions-r35/`. No `.exe`; `E:/MAIN/YT Automate Work` untouched; live E2E waits for the user's new Gmail.

## ROUND 40 — YouTube Data API key + Autopilot A→Z channel run (2026-11-30)
Mode: NEW FEATURE + SPECIFIC PART. Target: `@afterthecrown-j6q`. Add a user-entered YouTube Data API key under Connect Accounts, stored encrypted and never echoed; then drive the Autopilot control room from channel URL to a saved ~30s test-mode video using web images only, with Bing and Google Images both participating, Antigravity used for research/script direction, and Google Flow used for the thumbnail. Fix gaps/bugs found, capture 375/768/1440 screenshots, prove the run.

Assumptions written before build: (1) key is a secrets field like Groq, encrypted with safeStorage, masked in UI and never logged; (2) this is channel *analysis* only, not account sign-in or a replacement for network-only Gmail; (3) test mode means a 30–60s output and we target 30s; (4) no `.exe` build and no changes to `E:/MAIN/YT Automate Work`; (5) if a live external service is unreachable, record the exact blocker rather than fake success.

| ID | Task | Area | Owner | Depends | Status |
|---|---|---|---|---|---|
| R40-0 | Restate scope, freeze assumptions, open state ledgers | LEAD | team-lead | — | in_progress |
| R40-1 | Read-only scout: Autopilot + Accounts UI | SCOUT | scout-ui | R40-0 | in_progress |
| R40-2 | Read-only scout: backend key/channel IPC | SCOUT | scout-backend | R40-0 | in_progress |
| R40-3 | Read-only scout: pipeline/media/AI flows | SCOUT | scout-pipeline | R40-0 | in_progress |
| R40-4 | Read-only scout: harnesses/screenshots/ROUND 39 baseline | SCOUT | scout-qa | R40-0 | in_progress |
| R40-5 | Write real WIRING_MAP, GAPS, CONTRACT and frozen task graph | LEAD | team-lead | R40-1..4 | pending |
| R40-6 | Backend: encrypted key save/load/test IPC + channel lookup | BACKEND | builder-backend | R40-5 | pending |
| R40-7 | UI: Accounts key field + Autopilot channel URL/test mode/provider controls | UI | builder-ui | R40-5 | pending |
| R40-8 | Pipeline: connect channel analysis, Antigravity/Flow handoff, 30s test render, Bing+Google Images | PIPELINE | builder-pipeline | R40-5 | pending |
| R40-9 | QA: static + Electron harnesses for key, wiring, 30s render and screenshots | QA | builder-qa | R40-6..8 | pending |
| R40-10 | Integration run with real app, screenshot capture at 375/768/1440 | GATE | team-lead | R40-9 | pending |
| R40-11 | Fresh diff-scoped reviewers, fix loop to zero open | REVIEW | team-lead | R40-10 | pending |
| R40-12 | Final report with evidence and remaining risks | DOCS | team-lead | R40-11 | pending |

File ownership: builder-backend owns `main.js`, `preload.js`, `src/engine/youtubeDataApiKey.js` (new); builder-ui owns `src/app/assets/js/antigravity.js`, `src/app/assets/js/ap-channels.js`, `src/app/assets/css/autopilot-v2.css`, `src/app/assets/css/settings-accounts.css`; builder-pipeline owns `src/engine/autopilotEngine.js`, `src/engine/autopilotStore.js`, `src/engine/localPipelineWorker.js`, `src/engine/keylessMediaEngine.js`; builder-qa owns new `scripts/test-youtube-data-api-key.js`, `scripts/qa-autopilot-channel-e2e.js`; lead owns all ledgers. No two agents edit the same file. Any adjustment must be recorded here before the edit.

## ROUND 38 close-out — Gmail account visibility
- BUG-717..729 and UI-322..327 closed with static + Electron verification.
- GAP-471 remains open until the user rebuilds/reinstalls the app; all source fixes are in the workspace and verified there.
- Live end-to-end on a NEW Gmail remains user-gated: the user must build/install the current source, add a new Gmail and confirm before any live test. `E:/MAIN/YT Automate Work` was not touched.

## ROUND 38 final close-out
- BUG-730..735 closed after the final tracer pass. GAP-471 (stale installed build) remains user-owned: rebuild/reinstall is required before the installed app can show these fixes.

## ROUND 41 close-out — live network-only channel creation
- BUG-748..750 closed; GAP-474/475 verified fixed. One live channel was created on the user-confirmed Gmail using only `www.youtube.com` Innertube calls.
- Final live account: `moneymatrix2004@gmail.com` / `gmail-4070b0e8ee3c3f477010`; created channel `Keith Allen` / `@keithallen-n6m` / `UCbtBmFxtcWGXM5zYM1EecKQ`.
- Upload network work remains explicitly out of scope for this round. Reference workspaces stayed read-only; no `.exe` was built.

## ROUND 42 close-out — network-only upload
- BUG-751..755 closed; upload chain aligned with the read-only reference and all local gates pass.
- Live upload is blocked, not failed locally: YouTube returned `CHALLENGE_PROMPT_TYPE_AUTHENTICATE`. No video ID or registry upload exists.
- Next step is user-gated: complete one-time reauth at `https://studio.youtube.com`, reconnect the Gmail, then rerun `scripts/live-upload-network-video.js` with `privacy:'PRIVATE'`.

## ROUND 40 close-out — YouTube Data API key + Autopilot A→Z run
- R40-0..R40-12 complete: encrypted key storage/IPC, masked Accounts card, Autopilot run defaults, real render bridge, 30s test mode, Bing + Google Images restriction, Flow thumbnail, quality report, static/Electron/live harnesses and screenshots.
- Review loop closed: BUG-756..763 and UI-329..332 verified; GAP-477..481 verified. Reviewer `UI-R40-3` is a pre-existing mobile header collision, not a ROUND 40 regression.
- Final gate: syntax 227/0; static ROUND40 29/0, accounts 41/0, motion 41/0, network-connect 18/0, channels 57/0, network-actions 11/0; Electron network-connect 16/0, channels 25/0, network-actions 29/0, motion 23/0, Autopilot UI 28/0; live render 17/0 with a real 32.4s MP4, Flow thumbnail and 100/100 thumbnail quality.
- Raw key never printed, logged or written to source/evidence/ledgers. No `.exe` build, no installed-app changes and no reference workspaces touched.

## ROUND 43 close-out — competitor comparison and optimizer
- Fetched 12 recent public videos from `@afterthecrown-j6q` with the saved key; built a contact sheet and derived an explicit thumbnail template plus title formula.
- Compared ROUND 40 ideas/script/metadata/thumbnail with the channel: ideas 0/6 matched the formula, summaries 1 unique / 6, thumbnail visually unrelated despite 100/100 technical quality, prompt 19/100.
- Built the competitor-template → idea summary → prompt → Flow workflow and attached the contact sheet as a visual reference. New thumbnails strongly match the channel; palette distance improved from 101.485 to 35.010 with the aligned idea.
- Autonomous optimizer loop converged with all six ideas, scripts, metadata and prompts at 100/100; BUG-764..766 and GAP-482..484 closed. Full report: `screenshots/after/round43-competitor-template/COMPARISON_REPORT.md`.
- New local Autopilot test channel `After the Crown — R43 Test` ran the complete process with the optimized inputs: `new-channel-evidence.json` 10/0, real MP4 and Flow thumbnail that match the channel's red-circle/collage/EVIDENCE-stamp formula. BUG-767/768 were fixed after two failed match attempts. A brand-new Gmail remains user-gated because sign-in must be visible and cannot be automated (GAP-485).

## ROUND 44 close-out — real app became visible
- Launched the real app through the source Electron command with CDP on port 9222; coordinate-clicking was replaced by CDP DOM control plus before/after screenshots.
- The real app initially showed `No saved channels yet`; `@afterthecrown-j6q` was added through the visible Analyze UI and saved as `ch-643336bff4`.
- Verified optimized artifacts in the real app: six 100/100 ideas using the competitor formula, metadata title/description/tags, a 30s script template with four recognized placeholders and zero unknown placeholders, and a thumbnail template whose prompt starts with `QUALITY 100/100` and the 12/12 competitor match. Saved state confirmed on disk.
- Evidence: `screenshots/after/round44-real-app/` including UI clicks, CDP state application, ideas, metadata, script and thumbnail views.

## ROUND 45 — one-click Autopilot Research/Start parity
### Intake and assumptions
- Reference: `E:/Muhammad Babar/DESKTOP-EGN72E6/Data/C/Users/Muhammad Babar/Documents/GitHub/a-b-v4`. Its real trigger is the Research tab's **Do Everything** button (`apAnalyzeAll()` → `POST /autopilot/api/channels/<id>/analyze`); plain Research is not the full trigger. Stage order: research → transcript gate → script template → video ideas → metadata → thumbnail template → complete → best-effort channel-creation draft → atomic save.
- Our app must offer one click from Analyze: add URL, research, script template, video ideas, metadata, thumbnail template, channel creation draft, save to Saved channels. Saved-channel cards also need a per-channel **Start** action that repeats the chain.
- Difficulty: **Hard**. No new IPC surface is needed if the whole chain is a single awaited engine action; renderer-side await chains would cause repeated destructive re-renders.
- No raw API key, cookie import, Playwright, `.exe`, or reference-workspace edits. No `SCHEMA_VERSION` bump. New channel fields must be added to `defaultChannel()` or they will be dropped.

### Task graph
| ID | Task | Owner | Depends on | Status |
|---|---|---|---|---|
| R45-0 | Parallel read-only scouts: reference, UI, engine, risk | scout-reference, scout-ui, scout-engine, scout-risk | — | done |
| R45-1 | Confirm one-click contract and write CONTRACT.md | team-lead | R45-0 | in_progress |
| R45-2 | Pure competitor-aligned content generator (new file only) | builder-content | R45-1 | done |
| R45-3 | Engine orchestrator action + persisted stage state | builder-engine | R45-1, R45-2 | done |
| R45-4 | UI: one-click Analyze and per-channel Start | builder-ui | R45-1, R45-3 | done |
| R45-5 | Static + Electron + CDP harnesses | builder-tests | R45-1, R45-4 | done |
| R45-6 | Ledger updates (CHANGES/BUGS/GAPS/INTEGRATION_REPORT) | builder-ledger | R45-2..R45-5 | done |
| R45-7 | Integration gate in the real app with screenshots | team-lead | R45-6 | done |
| R45-8 | Diff-scoped review and fix loop | reviewers + fixers | R45-7 | done |
| R45-9 | Final report | team-lead | R45-8 | done |

### File ownership (no two builders edit the same file)
- `builder-content`: `src/engine/autopilotContentGenerator.js` only.
- `builder-engine`: `src/engine/autopilotEngine.js`, `src/engine/autopilotStore.js` only.
- `builder-ui`: `src/app/assets/js/ap-home.js`, `src/app/assets/css/autopilot-home.css` only.
- `builder-tests`: new `scripts/qa-round45-one-click.js`, new `scripts/test-autopilot-one-click.js` only.
- `builder-ledger`: `CHANGES.md`, `BUGS.md`, `GAPS.md`, `INTEGRATION_REPORT.md` only; `PLAN.md`/`CONTRACT.md` are owned by team-lead.

### ROUND 45 close-out
- One-click chain is live in source: Analyze → `channel-research-start`, Saved-channel Start → `research-start`, seven stages in contract order, one persist, local child draft only.
- Review loop closed: BUG-770..780 found, fixed, and VERIFIED by fresh reviewers; zero open ROUND 45 bugs.
- Final gate: syntax 258/0; static ROUND45 26/0, YouTube-data-key 32/0, accounts 41/0, motion 41/0, network-connect 18/0, channels 57/0, network-actions 12/0; Electron ROUND45 60/0, Autopilot UI 28/0, Autopilot flow 28/0, Autopilot UI structural 93/0.
- Evidence: `screenshots/after/round45-one-click/evidence.json` 60/0, 10 PNGs, zero console errors, real UI gestures for both Analyze and Start with zero fallbacks.
- Reference workspace was read-only; no `.exe`, no raw key, no live YouTube channel creation. Live Gmail/YouTube creation remains user-gated by Google sign-in.

### ROUND 46 close-out — second channel
- Goal: run the verified one-click chain for a true second channel in the same profile: `@afterthecrown-j6q` then `@alex_lastclimb/`; find and fix every bug in every edit.
- Team: 4 scouts (UI, engine, risk, prior-evidence delta), 3 builders (engine, UI, harnesses), 5 reviewers (engine/UI/harness initial + engine/harness final), 1 ledger builder, team-lead.
- Bugs found and fixed: BUG-781..787 (global idea ownership/dedup, stale Analyze form, inherited child-draft idea copies, saved-card expectation, vacuous fallback check, weak static evidence gate, unanchored stage regex). All VERIFIED by fresh reviewers; zero open ROUND 46 bugs.
- Final gate: syntax 261/0; ROUND45 static 26/0; ROUND46 static 32/0; YouTube-data-key 32/0; accounts 41/0; motion 41/0; network-connect 18/0; channels 57/0; network-actions 12/0; Electron ROUND46 83/0; Autopilot channel E2E 28/0.
- Evidence: `screenshots/after/round46-second-channel/evidence.json` pass=83, fail=0, fallbacks=[], consoleErrors=[], globalIdeas 12/6/6/0, 10 PNGs, both channels persisted and first-channel artifacts unchanged.
- No live YouTube channel/sign-in, no API key, no `.exe`, no reference workspace modification. Channel creation remains a local child draft.

### ROUND 46 resume close-out — user scope confirmation (2026-11-30)
- User restated the requirement; after the state audit I asked the one blocking question: local child-channel draft vs live YouTube channel creation. User confirmed **local draft is enough**.
- Therefore the delivered ROUND 45/46 behavior is the final scope; no new build round, no new agents, no code edits.
- Re-verified in this session (not just ledger claims): syntax 262/0; `test-autopilot-one-click.js` 26/0; `test-round46-second-channel.js` 32/0; Electron `qa-round46-second-channel.js` 83/0 with two Analyze gestures, one saved-card Start, `fallbacks=[]`, `consoleErrors=[]`; evidence regenerated at `screenshots/after/round46-second-channel/evidence.json`.
- Exit condition met: all tasks done, zero open bugs, gates pass, main flow verified by real UI gestures. Remaining risks are user-owned and out of scope: stale installed `app.asar` (GAP-471), Google Studio reauth for uploads (GAP-486), visible Gmail sign-in for a brand-new account (GAP-485).

## ROUND 55 — reference-parity Autopilot Control Room rebuild (complete)
### Intake and assumptions
- User supplied the exact source location: `E:/Muhammad Babar/DESKTOP-EGN72E6/Data/C/Users/Muhammad Babar/Documents/GitHub/a-b-v4`. It is READ-ONLY. No cookies, tokens, account files, OAuth clients, anti-bot files, bulk templates or third-party assets will be copied.
- User supplied eight screenshots of that reference app. They are saved as `screenshots/before/control-room-reference/{video-ideas,niche-choice,script-template,metadata,thumbnail-template,channel-creation,channel-creation-2,settings}-reference.png`. The two channel-creation images are identical.
- Fresh current-app baseline evidence was captured at 375/768/1440: `screenshots/before/round55-control-room-baseline/` (9 PNGs + metrics) and `screenshots/before/round55-control-room-tabs/` (36 PNGs across all 12 reachable tabs).
- Target is all Autopilot Control Room areas: research/transcripts, niche choice, script template, video ideas, metadata, thumbnail template, channel creation, jobs, publishing, run history, daily history, settings. Keep all existing IDs, actions, data flow, saved state and working features.
- Analyze channel must behave like the reference Research button's step-by-step workflow and the app's Niche Copier animation: one click, then visible sequenced stages with progress, label, spinner/check state and final result. The reference needs a separate Research click; our Analyze remains the single trigger.
- Difficulty: **Hard**. Multiple UI modules, a new stage-event bridge, and evidence gates are involved. Team: 2 UI shell/content builders, 1 research builder, 1 ops builder, 1 engine builder, 1 bridge builder, 1 QA builder, plus lead and fresh reviewers.

### Reference extraction decisions
- Port interaction and information architecture only: two-pane workspace, dense 13-tab strip, metric rail, editable prompt + generated result pairs, validation chips, packaging shelf, channel-creation draft cards, settings cards, and waiting → running → pass/fail stepper.
- Port safe logic: 429-aware transcript recovery semantics, bounded evidence shaping, strict template placeholders, idea repair, viral-packaging chips, thumbnail packaging shelf, best-effort channel draft, publish preflight/error semantics, and typed stage progress.
- Do not port: Flask blueprint wiring, Python thread/queue implementation, cookie-based writers, Chrome-extension vision, OAuth/token files, account/profile infrastructure, bulk automation, or the reference's 1,348-style template catalogue.
- Existing VidPulse substrates remain authoritative: `autopilotEngine.js`, `autopilotStore.js`, `autopilotAiWorkspace.js`, YouTube Data API key in main, Antigravity accounts, job queue and YouTube publishing engine.

### Task graph
| ID | Task | Owner | Depends on | Status |
|---|---|---|---|---|
| R55-0 | Parallel read-only scouts: reference UI, current UI, backend logic, QA/risk | 4 scouts | — | done |
| R55-1 | Save user/reference screenshots, capture current baseline, freeze plan/contract/UI direction | team-lead | R55-0 | done |
| R55-2 | Scoped shell, 13-tab strip, two-pane workspace, Analyze tracker host, tokens | builder-shell | R55-1 | done |
| R55-3 | Research + transcripts tab rebuild with real evidence and recovery states | builder-research | R55-1 | done |
| R55-4 | Niche choice + settings rebuild, copy-settings pattern, test-all-13-steps | builder-niche | R55-2 | done |
| R55-5 | Script template, video ideas, metadata, thumbnail template rebuilds | builder-content | R55-1 | done |
| R55-6 | Channel creation, jobs, publishing, run history, daily history rebuilds | builder-ops | R55-1 | done |
| R55-7 | Engine stage events, state fields, transcript gate, phase validation | builder-engine | R55-1 | done |
| R55-8 | Main/preload event forwarding and progress capture | builder-bridge | R55-7 contract only | done |
| R55-9 | Static + Electron harnesses for UI parity, stage animation and regressions | builder-qa | R55-2..R55-8 | done |
| R55-10 | Integration gate, diff-scoped review, fix loop | reviewers + fixers | R55-9 | done |
| R55-11 | After screenshots, final visual review, final report | team-lead | R55-10 | done |

### File ownership (no two builders edit the same file)
- `builder-shell`: new `src/app/assets/css/control-room.css`, new `src/app/assets/js/control-room.js`, `src/app/index.html` (Autopilot pane/script/link only), `src/app/assets/js/autopilot-v2.js`, `src/app/assets/css/autopilot-v2.css`, `src/app/assets/js/ap-home.js` (Analyze tracker + workspace shell).
- `builder-research`: `src/app/assets/js/ap-research.js` only.
- `builder-niche`: `src/app/assets/js/ap-channels.js` only, plus new `src/app/assets/js/ap-settings.js` if needed.
- `builder-content`: `src/app/assets/js/ap-content.js` only.
- `builder-ops`: `src/app/assets/js/ap-ops.js` only, plus new `src/app/assets/js/ap-history.js` if needed.
- `builder-engine`: `src/engine/autopilotEngine.js`, `src/engine/autopilotStore.js`, `src/engine/autopilotAiWorkspace.js`.
- `builder-bridge`: `main.js`, `preload.js`.
- `builder-qa`: new `scripts/test-round55-control-room.js`, new `scripts/qa-round55-control-room.js`; no product files.
- Each builder writes a private ledger `ROUND55_CHANGES_<owner>.md`; team-lead merges those into `CHANGES.md`. `PLAN.md` and `CONTRACT.md` are lead-owned.

### Acceptance
- All 13 tabs are reachable without a hidden legacy toggle; tab labels and section order match the reference screenshots.
- Analyze channel drives a monotonic animated tracker through `research → transcripts → script_template → video_ideas → metadata → thumbnail_template → channel_creation → saved`, with running/complete/failed states and no fake completion.
- Every tab has a real primary action or an explicit, honest handoff; no visible "not available in this build" controls remain in scope.
- Saved state, IPC contracts and existing working flows remain compatible; no schema wipe; no keys/cookies/tokens copied.
- Before/after screenshots exist for all 13 tabs and Analyze states at 375/768/1440; zero open UI issues/bugs; syntax, static and Electron gates pass; no `.exe` build.

### ROUND 55 final A–Z closure (2026-12-01)
- R55-10 and R55-11 are fully closed after one more fresh-eyes reviewer loop over every edit.
- Five reviewers found 24 tracked findings (19 BUG-806..BUG-824 plus 5 UI-349..UI-353). All were fixed and re-verified.
- Final gates: syntax 298/0; static R55 93/0, R46 32/0, one-click 27/0, UI 91/0, variety 66/0, workspaces 28/0, variety integration 79/0; Electron R55 202/0, R45 60/0, R46 83/0, home interactions 24/0, autopilot flow all passed; evidence fail=0, fallbacks=0, console errors=0.
- No `.exe`, publish, credentials, cookies, OAuth, or reference-workspace write. `SCHEMA_VERSION` remains 1.

### ROUND 55 post-closure fresh A–Z closure (2026-12-01)
- Another five-reviewer pass re-checked every closing edit under the same workstream split. It found 30 additional tracked findings (BUG-825..BUG-851, UI-354..UI-356); all were fixed and re-verified.
- Acceptance unchanged: 13 visible tabs, hidden `home` compatibility, exclusive stage ownership, truthful terminal states, contiguous progress, one active row, real IPC handoffs, additive persistence with `SCHEMA_VERSION = 1`, and evidence without silent fallbacks.
- Final gates: syntax 298/0; static R55 99/0, R46 32/0, one-click 27/0, UI 91/0, variety 66/0, workspaces 28/0, variety integration 79/0; Electron R55 202/0, R45 60/0, R46 83/0, home interactions 24/0, autopilot flow all passed.
- Cumulative ROUND 55 findings: 54 tracked (46 BUG + 8 UI), all closed. No `.exe`, publish, credentials, cookies, OAuth, or reference-workspace write; `SCHEMA_VERSION` remains 1.

### ROUND 55 final R46 return-path closure (2026-12-01)
- A final five-reviewer pass re-checked every edit added after BUG-851. It found 20 tracked findings (BUG-852..BUG-868 plus UI-357..UI-359); all were fixed and verified.
- Acceptance unchanged: 13 visible tabs, hidden `home` compatibility, exclusive stage ownership, truthful terminal states, contiguous progress, one active row, real IPC handoffs, additive persistence with `SCHEMA_VERSION = 1`, and evidence without silent fallbacks.
- Added acceptance: Analyze entry clears stale completion toasts; `AutopilotUI2.showHome()` is a real public return path to the saved-channel list; screenshot evidence must depict the named view with unique live-surface hashes.
- Final gates: syntax 298/0; static R55 111/0, R46 32/0, one-click 27/0, UI 91/0, variety 66/0, workspaces 28/0, variety integration 79/0; Electron R55 248/0, R45 60/0, R46 85/0, home interactions 24/0, autopilot flow all passed.
- Cumulative ROUND 55 findings: 74 tracked (63 BUG + 11 UI), all closed. No `.exe`, publish, credentials, cookies, OAuth, or reference-workspace write; `SCHEMA_VERSION` remains 1.

### ROUND 64 — exact videosprint template system port (2026-12-02)
- Replaced the local 2,050-entry approximation with the exact compiled videosprint catalogue: 1,348 templates / 8 categories, byte-stable IDs and the exact source scorer.
- Both surfaces now mount the real React `TemplateGallery` bundle in a shadow root: Autopilot Saved → template stage and Create Video → Visuals & Motion picker. Legacy `ShotTemplateUI` remains only as fallback.
- Preserved the 18-mode renderer contract; all 78 exact-source motion bases map to an implemented ffmpegRenderer mode. Auto Mix no longer collapses when AI motion is also enabled; source style/strength/favorites ride into every render job.
- Acceptance: static gates 44/0 motion, 9/0 exact-source backend, 28/0 template wiring, 16/0 round-23, syntax 404/0; real Electron UI 21/0 at 375/768/1440 with zero overflow and unique screenshots. No build/install/publish, credentials, cookies, OAuth or reference-workspace writes.

### ROUND 64 second A–Z audit closure (2026-12-02)
- Eight new defects were found, fixed and verified (BUG-1204..BUG-1211), plus four earlier template findings were renumbered to BUG-1200..BUG-1203 to remove ledger-ID collisions.
- Final counts supersede the first pass: motion 45/0, exact-source backend 9/0, template wiring 34/0, round-23 16/0, syntax 404/0, real Electron UI 32/0 with zero overflow, zero console errors and unique frame hashes.
- Compiled source CSS is preserved verbatim, including `@font-face` and `rs-*` keyframes. The earlier strip was reverted after proving the capture failures came from stale Electron processes, not the CSS.

### ROUND 65 — hook, retention and sound-design expansion (Phase 0)
- Target: raise first-30-second retention with hand-crafted hook packs, retention devices and sound-design/SFX cue templates, using the attached 36-second documentary intro as the quality bar. All 1,348 existing IDs must keep working; display names must become unique. No copyrighted media may be baked into templates.
- Assumption: no explicit target counts were filled in, so the first approved batch will be small and craft-led — hook packs for archival/cinematic documentary, a minimal retention-device set, a sound-design family, an SFX-cue family, and additive duplicate-name fixes. Counts and priorities are proposals in `TAXONOMY_PLAN.md` until reviewed.
- The linked page was fetched and contained only “Replace app templates with verified set”; it is not usable as quality-bar material. The attached 36-second breakdown is the reference.
- Backup created before any change: `backups/template-catalogue-2026-12-02-pre-hookpacks.json`. State files created: `TEMPLATE_SYSTEM_MAP.md`, `PATTERN_LIBRARY.md`, `TAXONOMY_PLAN.md`, `TEMPLATE_SPEC.md`, `CATALOG_CHANGES.md`, `VALIDATION_REPORT.md`, `RETENTION_REVIEW.md`, `TEMPLATE_PERFORMANCE.md`.
- Task graph: Phase 0 intake/backup → Phase 1 five read-only scouts + runtime checks → Phase 2/3 pattern teardown and taxonomy → Phase 4/5 spec/contract and team sizing → Phase 6 parallel build → Phase 7/8 validation and retention review → Phase 9 bug loop → Phase 10 measurement and final report.

### ROUND 65 — Phase 1–8 implementation (2026-12-02)
- Phase 1 finalized `TEMPLATE_SYSTEM_MAP.md` from direct code verification: 1,348/8 exact source catalogue, `{id,name,base,variant}` schema, full scorer weights/vetoes, no source cooldown, source seed discarded, one global music bed with ducking and no per-cue audio, prompt/channel wiring, data-driven gallery tabs.
- Phase 2 finalized `PATTERN_LIBRARY.md` (12 patterns from the 36-second reference + first-30s beat sheet). Phase 3/4 finalized `TAXONOMY_PLAN.md` and `TEMPLATE_SPEC.md` with a focused 120-template, 4-family additive overlay.
- Phase 6 built the overlay without touching the exact source catalogue: `scripts/retention-overlay.js` (source of truth), deterministic engine/browser copies, opt-in engine path with channel-seeded rotation and 2-scene cooldown, channel/adapter payload flags, and a plain-DOM retention gallery mounted on both surfaces. SFX cues are now real ffmpeg-lavfi-generated synthetic sounds mixed at scene offsets (`ffmpegRenderer.js`), with no external/copyrighted media and non-fatal failure.
- Phase 7 gates: syntax 413/0; exact-source backend 9/0; motion 45/0; template wiring 34/0; round-23 16/0; retention overlay 14/0; retention SFX 9/0 (real ffmpeg execution); real Electron retention UI 26/0 at 1440/768/375 with zero overflow, zero console errors and unique frame hashes.
- Phase 8 `RETENTION_REVIEW.md` scores all four families 4/5 against the reference; native 3D/2.5D parallax remains NEEDS_RENDERER_WORK. No retention lift is claimed; `TEMPLATE_PERFORMANCE.md` defines the Phase 10 measurement plan.
- A–Z bug ledger at this checkpoint: BUG-1500 (source seed discarded → no per-channel variation) through BUG-1505 (QA harness state API/selector bugs, missing action route, bind-scope ReferenceError), all fixed and verified. An independent fresh-eyes audit and full render/scorer dry-run were queued here; final closure is recorded in the next section.

### ROUND 65 — final 30-second E2E closure (2026-12-02)
- A real 30-second video was rendered through the production path (`buildStoryboard()` → `renderStoryboard()` → `FfmpegRenderer.renderVideo()`) with four local PNG visuals, four local WAV voices and four 7.5-second scenes. Output: `screenshots/after/retention-e2e/r65-retention-e2e.mp4`, ffprobe `30.023242s`, 1920×1080, H.264 + AAC, 519,467 bytes.
- Overlay ON passes `E2E_RENDER PASS 11 / FAIL 0`. First-scene picks: `hp-archival_cold_open-0`, `rd-scoreboard-1`, `sd-marker_stroke-0`, `sfx-projector_whir-0`. Scene SFX bases: `projector_whir`, `metal_creak`, `pan_whoosh`, `radio_static`.
- Overlay OFF control passes `E2E_RENDER PASS 11 / FAIL 0`. Output: `screenshots/after/retention-e2e/r65-retention-e2e-off.mp4`, ffprobe `30.023242s`, 502,377 bytes. Both videos contain video+audio; the expected no-Flow local-thumbnail fallback note is the only accepted warning.
- A/B audio proof from the final rerun: ON peak/RMS `-18.156404` / `-32.229225`, OFF peak/RMS `-21.370636` / `-32.481521`; RMS delta `0.252296dB`, peak delta `3.214232dB`.
- Final reconciled gate matrix: syntax 417/0; exact-source backend 9/0; motion 45/0; template wiring 34/0; round-23 16/0; retention overlay 15/0; SFX 9/0; scorer dry-run 22/0; full render QA 124/0; real Electron retention UI 26/0; E2E ON 11/0; E2E OFF 11/0.
- Final A–Z ledger: BUG-1500..BUG-1512, all fixed and verified, including the 12-second harness bug, real-profile isolation bug, overlay-off metadata bug and two final ledger reconciliations. No retention lift is claimed; `TEMPLATE_PERFORMANCE.md` remains the Phase 10 measurement plan.

### ROUND 65 — scripted Create Video → AI-image video closure (2026-12-02)
- Built `scripts/qa-create-video-ai-e2e.js` to drive the left main Create Video wizard entirely from code: 81-word/30-second script paste, `en-US-CoraNeural` voice, 16:9, default Web Images replaced by AI Images only, source templates + retention/sound overlay ON, and **No captions** selected. The click goes through the real DesktopAdapter → `jobs-enqueue` → `jobQueue` → `renderById` path.
- Accounts verified without printing secrets: 1 connected Flow account and 2 online Antigravity accounts. The real engine wrote all 6 scene image prompts through Antigravity; Google Flow generated 6 real scene images plus the thumbnail after one transient first-batch timeout and automatic retry.
- Final MP4: `screenshots/after/create-video-ai-e2e/create-video-ai-e2e.mp4`, ffprobe `29.489909s`, 1920×1080, H.264 + AAC, 23,251,024 bytes. Frames at 1s/12s/24s are large, distinct, real photographic scenes with no burned-in subtitles. Screenshots `01`–`11` capture every wizard step plus queued/ready/completed jobs.
- Gate: `CREATE_VIDEO_AI_E2E PASS 41 / FAIL 0`. A–Z ledger closes at BUG-1500..BUG-1518 after the five harness-only fixes BUG-1513..BUG-1517 and the final syntax-count reconciliation BUG-1518.
- Product code was not changed in this closure; all five findings were harness defects proven and fixed by rerun. No retention lift is claimed.

### ROUND 66 — source templates and retention overlay compiled into the final MP4 (2026-12-02)
- User correction accepted: the previous Create Video MP4 was plain script + AI images + no captions + basic audio; source templates and retention overlay existed in `project.json` but were not visibly rendered.
- Product fix: `ffmpegRenderer.js` now compiles selected source film looks, source-layout frames, camera motion and all 22 visual retention bases into real FFmpeg filters; `localPipelineWorker.js` carries `templateOverlaysEnabled`/`retentionTemplatesEnabled` into the durable project and render call; eight sound-design bases become real synthetic cues while `ducking_rule` and `music_arc` stay honestly deferred.
- Final scripted Create Video rerun: `CREATE_VIDEO_AI_E2E PASS 52 / FAIL 0`; real Flow/Antigravity accounts, 6 AI-image scenes, 16:9, 30s, Edge voice, source + retention ON, captions `none`. Final MP4 `screenshots/after/create-video-ai-e2e/create-video-ai-e2e.mp4`, `29.489909s`, 1920×1080 H.264 + AAC, 24,764,228 bytes.
- A/B proof: control from identical images/voice/motion with only template metadata and cues removed. Accent pixel `[215,63,61]` ON vs `[170,175,180]` control; saturation `0.98353` vs `6.33646`; audio mean/max `-23.4/-0.8` dB vs `-24.3/-6.7` dB; ON cues 10 vs OFF 0. Extracted frames show noir/graded documentary imagery plus retention cards and no burned-in subtitles.
- Fresh reviewer found six defects; combined with direct findings the A–Z ledger closes at BUG-1519..BUG-1528 (overall BUG-1500..BUG-1528). Final gates: syntax 418/0; template overlay wiring 14/0; retention SFX 9/0; retention render 124/0; scorer 22/0; E2E ON/OFF 11/0 each; Create Video E2E 52/0. No retention lift claimed.

### ROUND 66 — YouTube channel source-clips workflow (intake, 2026-12-02)
- User-confirmed decisions: one **global** source URL `https://www.youtube.com/@phdotnet888/videos`; download **one** newest un-downloaded, long, 16:9 video at a time (no Shorts/9:16); dedupe by YouTube video ID with URL/title fallback; cut into random **180–240s**, sequential, non-overlapping **720p MP4** clips with original audio.
- Corrections now locked in: **no visible clip list** — show only the remaining-clip count; upload auto-picks a random unused clip; metadata is generated **on demand when a clip is selected**, not in a batch.
- Metadata contract: English only, high-CTR, 60–70 characters, exactly two description lines, no source credit/link, editable before upload. Ambiguous phrase “note keep keywords from original video title” is interpreted as: feed the original title as topic context, do not copy keywords verbatim. Recorded as an assumption, changeable on request.
- Upload contract: existing network-only Gmail/channel path; privacy default **public** and remembered; **global duplicate block** across all Gmails/channels; when all clips of a source are uploaded, delete all its local clips plus the source file once, then loop to the next video; show a clickable storage location; yt-dlp auto-install/update.
- Scope: **YouTube Channels section only**. No Autopilot/Create Video/Tools changes, no new keys/cookies/OAuth, no build/install/publish of the app itself.
- State files were appended, not overwritten. Phase 0 complete; Phase 1 read-only scouts are next. The full task graph and file ownership will be written here after scout reports, before any build.

### ROUND 66 — Phase 1–3 assessment, task graph and ownership
- Scout reports: A project/test gate, B YouTube Channels frontend, C backend/IPC/AI/binaries, D network invariants. Overall difficulty **Hard**: new engine + upload guard + IPC + UI + two harnesses. Team size: 5 builders (engine, upload, bridge, UI, QA), 2–4 fresh reviewers, then fixers by file.
- Explicit override: an older doc says “never default to public”; this round follows the user's later explicit instruction — **public default, remembered**. Recorded here so reviewers do not “fix” it back.
- Public-video readback must still be verified by `pureHttpUpload`; public default is a UI/pref default, not permission to report an unverified Draft as public.

| ID | Task | Owner | Depends on | Status |
|---|---|---|---|---|
| R66-0 | Intake and state-file append | team-lead | — | done |
| R66-1 | Four parallel read-only scouts | scout-a/b/c/d | R66-0 | done |
| R66-2 | Freeze contract, difficulty, task graph, file ownership | team-lead | R66-1 | done |
| R66-3 | New `youtubeClipEngine.js`: source state, yt-dlp enumerate/download, 180–240s clip planning, 720p MP4, dedupe, cleanup, on-demand metadata, duplicate ledger | builder-engine | R66-2 | done |
| R66-4 | `youtubeChannelManager.js`: authorize/commit/release hooks in `networkUploadVideo`, cross-Gmail duplicate block | builder-upload | R66-2 | done |
| R66-5 | `main.js` + `preload.js`: five new IPC handlers and named bridge methods | builder-bridge | R66-2 | done |
| R66-6 | `youtube-channels.js` + `youtube-channels.css`: global source/status card, count-only UI, storage reveal, auto-random clip, editable metadata, public default | builder-ui | R66-2 | done |
| R66-7 | New static + Electron harnesses; extend existing YouTube Channels/network harnesses | builder-qa | R66-2 | done |
| R66-8 | Integration check: syntax, static, Electron, contract match | team-lead | R66-3..R66-7 | done |
| R66-9 | Fresh diff-scoped bug hunt (2–4 reviewers) | reviewers | R66-8 | done |
| R66-10 | Fix loop grouped by file until zero open bugs | fixers | R66-9 | done |
| R66-11 | Final verification, screenshots, report, memory log | team-lead | R66-10 | done |

### File ownership (no two agents edit the same file)
- `builder-engine`: `src/engine/youtubeClipEngine.js` only (new file).
- `builder-upload`: `src/engine/youtubeChannelManager.js` only.
- `builder-bridge`: `main.js`, `preload.js` only.
- `builder-ui`: `src/app/assets/js/youtube-channels.js`, `src/app/assets/css/youtube-channels.css` only.
- `builder-qa`: all `scripts/test-youtube-clips.js`, `scripts/qa-youtube-clips.js`, `scripts/test-youtube-channels.js`, `scripts/qa-youtube-channels.js`, `scripts/test-youtube-network-actions.js`, `scripts/qa-youtube-network-actions.js`; no product files.
- `team-lead`: `PLAN.md`, `CHANGES.md`, `BUGS.md`, `CONTRACT.md`, workspace memory.
- Each builder writes a private ledger `ROUND66_CHANGES_<owner>.md` (e.g. `ROUND66_CHANGES_builder-engine.md`) listing every edited file and what changed; team-lead merges those into `CHANGES.md` after all builders finish, so no two agents write the same ledger concurrently.

### ROUND 66 final closure (2026-12-02)
- All tasks R66-0..R66-11 are done; BUG-1600..BUG-1616 are closed and verified with zero open ROUND 66 bugs.
- User-confirmed behavior is live: global source URL, one newest un-downloaded 16:9 long video at a time, random 180–240s sequential non-overlapping 720p MP4 clips with original audio, count-only UI (no clip list), auto-random clip on Upload network, on-demand Antigravity metadata (English 60–70 char high-CTR title + exactly two-line description), editable fields, public default remembered, global duplicate-upload block, one-time cleanup of all local clips/source when exhausted, then automatic next-video loop, and clickable storage location.
- Ambiguity resolution kept from intake: “note keep keywords from original video title” is implemented as topic-aware prompt context, not verbatim keyword copying.
- Final gates: syntax 423/0 (current count includes unrelated R67 scripts outside this round); static clips 120/0, channels 57/0, network actions 19/0; Electron clips 32/0, channels 26/0, network actions 30/0; zero console errors in all three Electron gates.
- Non-vacuity proof: reverting the post-upload UI repaint made the Electron clip gate fail 31/1; restoring it returned 32/0.
- Screenshots: `screenshots/after/youtube-clips/youtube-clips-{1440,768,375}.png`. No `.exe` build, publish, credentials, cookies or OAuth was added.

