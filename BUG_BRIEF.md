# BUG_BRIEF — channel Open button opens google.com and upload still hits auth challenge

Date: 2026-11-30 (local)

## Bug in plain words
Expected: after a Gmail is connected and a channel is registered, each saved channel in YouTube Channels has its own **Open / See live browser** action. Clicking it should open a live browser bound to that Gmail/channel's network session (the same working signed-in state used by Connect Accounts → Open Gmail). Uploading from that channel should use that same session and create a real private video.

Actual: Connect Accounts → Open Gmail works and opens a fully logged-in Gmail session. The channel-side Open / See live browser action opens `google.com` instead of the Gmail/channel-specific live browser. The live private upload still ends with `upload/createvideo` → HTTP 200 `CHALLENGE_PROMPT_TYPE_AUTHENTICATE`; no video ID and no registry upload record are produced.

## Where it happens
- UI: `src/app/assets/js/antigravity.js` (Connect Accounts row actions, Google Flow account row actions) and `src/app/assets/js/youtube-channels.js` (YouTube Channels channel list and upload tab).
- Browser launcher: `src/engine/flowAccountManager.js` `openLiveBrowser()` currently opens Gemini URL `https://share.gemini.google/FqON9usC3nTx` with a permanent Chrome profile.
- Network session/upload: `src/engine/youtubeChannelManager.js` (`ytcNetworkOpenGmail`, `bootstrapNetworkStudio`, `networkUploadVideo`, reauth proof capture).
- Live upload harness: `scripts/live-upload-network-video.js`, `scripts/live-upload-loop.js`.

## Exact user report
- Account row shows: `moneymatrix2004@gmail.com`, `Connected`, `1 channel(s)`, `Network session ready`.
- Connect Accounts → **Open Gmail** is already fully logged in.
- Channel-side Open / See live browser opens `google.com`.
- Despite the connected state, upload returns `CHALLENGE_PROMPT_TYPE_AUTHENTICATE`.
- User explicitly says the earlier challenge diagnosis was done with the wrong path and must be fixed using the working Open Gmail connection path.

## Environment
- Project: `D:\Downloads\Vidpluse`
- Runtime: Electron app, real Electron harnesses with `ELECTRON_RUN_AS_NODE` unset.
- OS: Windows.
- Target Gmail: `moneymatrix2004@gmail.com` (user-owned, connected).
- Saved channel: `Keith Allen`, `@keithallen-n6m`, `UCbtBmFxtcWGXM5zYM1EecKQ`.
- Target video: `C:\Users\shabb\Downloads\Video\Not sure if you caught my reaction at the end but I think this still counts 😅10 years ago, I wa.mp4`
- Privacy: `PRIVATE`.

## Assumption recorded
The user wants the **channel-level Open / See live browser** button to be bound to the selected Gmail/channel's network session, not the unrelated Google Flow/Gemini profile. The upload must be retried from that corrected channel path. No secrets and no read-only reference account/profile will be used for the target Gmail.

## Latest user correction (current scope)
The latest explicit requirement supersedes the earlier UI-path experiment: **no Selenium, no Playwright, no CDP-driven upload, no manual Studio UI automation**. REA/screenshots are inspection only. Production upload must be pure first-party HTTPS. The CDP/Studio UI uploader was therefore removed from `youtubeChannelManager.js` and replaced with `pureHttpUpload()`.

---

# ROUND 47 — multi-Gmail identity disclosure and per-Gmail Open YouTube

## Restatement (expected vs actual)
1. Expected: every added Gmail is shown with its exact signed-in address, and each Gmail card has its own **Open YouTube** button that opens YouTube signed in as that specific Gmail.
2. Actual: the only open action is a global **Open Gmail** button. It calls `ytcNetworkOpenGmail` with no target account; when YouTube's account menu omits the email field and more than one Gmail is saved, `persistNetworkIdentity()` returns `YouTube did not disclose the signed-in Gmail address.`
3. Where: `src/app/assets/js/antigravity.js` (global Open Gmail UI), `preload.js`/`main.js` (`ytcNetworkOpenGmail` has no payload), and `src/engine/youtubeChannelManager.js` (`persistNetworkIdentity`, `openNetworkGmail`, `openNetworkChannel`).
4. User screenshot: the YouTube account menu displays `babar2004122524@gmail.com`, while the two saved cards show `moneymatrix2004@gmail.com` and `babar2004122523@gmail.com`; the user reports a fully signed-in Gmail still not being detected/shown and an error after closing the window.
5. Requirement: remove global **Open Gmail**; add one **Open YouTube** action inside each Gmail card, and make adding multiple Gmails safe regardless of YouTube's account-menu field changes.

## Exact error captured from code path
```text
YouTube did not disclose the signed-in Gmail address.  (code: no-account-email)
```
Source: `src/engine/youtubeChannelManager.js:1071`.

## Environment
- Electron app from `D:\Downloads\Vidpluse`, Windows, light theme.
- Saved registry `C:\Users\shabb\AppData\Roaming\vidpulse-ai-studio\ytc-channels.json` currently has **two** `authMode:'network'` accounts: `moneymatrix2004@gmail.com` and `babar2004122523@gmail.com`.
- Pure network-only auth constraints remain: no OAuth client JSON, no Data API key, no cookie-file import, no Playwright/CDP-driven production upload.
- User builds/runs manually; no `.exe` build or installed `app.asar` replacement.

## Assumption recorded
The user's **Open YouTube** means `https://www.youtube.com/` opened in the app's network session for the exact saved Gmail row, not Gmail and not the global account-chooser. If that Gmail has a saved channel, opening that channel's Studio page remains a separate channel-level action. The signed-in address must come from the app's own verified session/registry and a first-party identity source, not from a guessed `authuser` index.

---

# ROUND 48 — Autopilot Control Room: instant fake channel analysis + duplicate channels

## Restatement (expected vs actual)
1. Expected: pasting a YouTube channel URL and clicking **Analyze channel** performs real research using the YouTube Data API key already saved in Connect Accounts. It takes real time, then runs script template → video ideas → metadata → thumbnail template → channel creation → saved, with data that belongs to the pasted channel.
2. Actual: all seven stages show **complete in milliseconds**. The visible research/video ideas/templates belong to previously saved channels or are generic placeholders, not the pasted channel. Adding one Gmail + one channel URL creates **two** channel rows; repeating the same add creates two more rows each time.
3. Where: Autopilot Control Room → Home → Analyze (`src/app/assets/js/ap-home.js`), staged chain and channel creation in `src/engine/autopilotEngine.js`, key/lookup IPC in `main.js`, saved-channel list rendering in `ap-home.js`/`ap-variety.js`.
4. User's exact test URL: `https://www.youtube.com/@alex_lastclimb/`.
5. The user explicitly requires a real end-to-end test on that URL, not only static assertions.

## Environment
- Project `D:\Downloads\Vidpluse`, Windows, Electron 33, light theme.
- YouTube Data API key is saved in Connect Accounts (`youtube-data-key.enc`, encrypted); raw key must never appear in logs or evidence.
- Real Electron harnesses must run with `ELECTRON_RUN_AS_NODE` unset.
- No API key/cookie import into media pipelines; existing network-only YouTube session constraints remain unchanged.

## Assumptions recorded
- "Analyze properly" means the seven stages must consume channel identity/data obtained through the saved YouTube Data API key, and must not complete before that lookup finishes.
- "Two channels" means two saved channel rows after one add action, including local child drafts if the UI renders them as channels. The harness will count both parent rows and child rows separately to distinguish them.
- No live channel will be created on YouTube and no Gmail/YouTube account state will be changed by the fix or its tests.

---

# ROUND 49 — Analyze still reuses competitor uploads; full AI pipeline is missing

## Restatement (expected vs actual)
1. Expected: **Analyze channel** uses YouTube only to fetch real competitor evidence, then uses the saved **Antigravity** account/API to generate every workspace artifact: full research, transcripts, script template, original video ideas, metadata template, thumbnail template, and channel creation data. Stages should take real time and persist as a complete new workspace.
2. Actual: analysis still completes in seconds. Recent competitor video titles are shown directly as the user's "video ideas" instead of being research evidence. Research is incomplete, transcripts are unavailable, and script template / metadata / thumbnail template / channel creation sections show copied or missing data instead of generated artifacts.
3. Where: Autopilot Control Room → Home → Analyze (`ap-home.js`), staged chain (`autopilotEngine.js`), AI/account bridge (`antigravity.js`, `main.js`), persistence (`autopilotStore.js`), and section renderers (`ap-research.js`, `ap-content.js`, `ap-channels.js`, `ap-variety.js`).
4. User's exact test URL remains `https://www.youtube.com/@alex_lastclimb/`.
5. Reference implementation supplied read-only: `E:\Muhammad Babar\DESKTOP-EGN72E6\Data\C\Users\Muhammad Babar\Documents\GitHub\a-b-v4`. The user says it uses AI to generate all artifacts rather than reusing added channel data.

## Environment
- Workspace `D:\Downloads\Vidpluse`, Windows, Electron 33, light theme.
- Antigravity accounts are `~/.cli-proxy-api/*.json` OAuth token files; they are for AI/script planning, not Gmail/YouTube accounts. No raw token/key may be written to logs, evidence, or ledgers.
- YouTube Data API key remains saved encrypted in Connect Accounts and must stay in main process.
- User builds/runs manually. No `.exe`, install, or installed `app.asar` mutation is authorized.

## Assumptions recorded
- "Competitor channel videos" are research inputs, not user video ideas. Final ideas must be newly generated and explicitly derived from researched evidence.
- "Open a work workspace / open research" means the persisted artifact sections must be populated, not merely stage badges showing complete.
- "Using AI for channel creation" means generating channel brand/name/handle-eligible plan and workspace channel draft through Antigravity; it does **not** authorize creating a live YouTube channel or uploading a video.
- The reference project is read-only; only its logic is studied and adapted to the current Electron architecture.

---

# ROUND 50 — Antigravity capacity failover and per-account Test

## Restatement (expected vs actual)
1. Expected: the live AI check is the most important acceptance criterion. If one Antigravity model/account reports capacity/no-capacity while another live model or account can answer, Autopilot must failover and finish the six AI stages with real generated artifacts.
2. Expected: Connect Accounts shows a **Test** action for every saved Antigravity account. Clicking it feeds one short line (`Reply with exactly: OK`) to that exact account and reports `Connected`, the answering model, latency, and the reply. Tokens/keys must never appear.
3. Actual before this round: a hard `AG_CAPACITY` on the first hard-coded model aborted the whole chain even though the proxy had eleven usable models and two online Antigravity accounts. There was no per-account Test control.
4. User feedback: "that is the main thing, the live AI checking, that is the most important part" and "fully fixed anti gravity totally A to Z". The two supplied proxy repositories were consulted for endpoint/routing behavior only.

## Where it happens
- Proxy/model routing and account pinning: `src/engine/antigravityManager.js`.
- IPC/preload for Test: `main.js`, `preload.js`.
- Connect Accounts UI and scoped styling: `src/app/assets/js/antigravity.js`, `src/app/assets/css/settings-accounts.css`.
- Harnesses: `scripts/test-antigravity-fallback.js`, `scripts/test-antigravity-account-test-r50.js`, `scripts/qa-antigravity-test-button-r50.js`, `scripts/repro-autopilot-ai-workspace-r49.js`.

## Environment
- Bundled proxy: `router-for-me/CLIProxyAPI v7.2.155`, local endpoint `127.0.0.1:8317`.
- Antigravity credentials: `~/.cli-proxy-api/*.json`; management API `/v0/management/auth-files/status`.
- Workspace `D:\Downloads\Vidpluse`, Windows, Electron with `ELECTRON_RUN_AS_NODE` unset for UI harnesses.
- No OAuth client JSON, Data API key for Antigravity, or cookie import is introduced. The proxy config contains no persisted management secret; the loopback management password is supplied only through the environment when this app spawns the proxy.

## Assumptions recorded
- Capacity can be model-specific or account-specific; it is a retry/failover condition, not proof that AI is globally unavailable.
- Per-account Test temporarily disables other credentials through the local management API and restores them in a `finally` block. Generation and Test calls are serialized so a Test cannot alter credentials during an in-flight AI request.
- A Test result is evidence only; it does not change saved channel/workspace state.

---

# ROUND 50 P0 — live Analyze returned `research-enrichment-failed`

## Restatement (expected vs actual)
1. Expected: clicking **Analyze channel** for `https://www.youtube.com/@alex_lastclimb/` reads keyed research, runs the AI workspace, and saves the channel.
2. Actual: the app showed `Action failed (research-enrichment-failed).` / `Unable to read YouTube channel research.` immediately.
3. Where: `main.js` `autopilotEnrichResearch()` and the `autopilot-action` IPC handler.
4. The visible `Advanced setup defaults` text is only an expanded details block on the Analyze form; it is not the cause.

## Exact root cause
`autopilotEnrichResearch(action, payload)` computed the AI gate with:
```js
const wantsAi = name !== 'channels-research' || !!(payload && payload.full === true);
```
`name` is declared only inside `ipcMain.handle('autopilot-action', ...)`, so the real main-process function threw `ReferenceError: name is not defined`. The IPC catch mapped that to `research-enrichment-failed`.

## Fix and verification
- Changed the gate to `action !== 'channels-research' || ...`.
- Added `scripts/test-autopilot-enrich-scope-r50.js`, which executes the real function **and** the real IPC handler source with stubbed dependencies.
- Before fix: `ENRICH SCOPE CHECKS fail=5`, including `name is not defined`.
- After fix: `ENRICH SCOPE CHECKS pass` (9 checks), including no enrichment failure dispatched and AI workspace present for full Analyze.
- Regression: syntax 284/0, R48 20/0, R49 19/0.

## Lesson
All earlier R48/R49 Electron harnesses stubbed `autopilot-action`, so they exercised the engine below the broken boundary and could not catch this. The new gate executes the real main-process function and IPC handler source.

---

# ROUND 50 model catalog — working-only cleanup

## Restatement (expected vs actual)
1. Expected: the Antigravity model list in Connect Accounts contains only models that actually answer live requests.
2. Actual: the raw proxy catalog advertised IDs that returned HTTP 404 `Requested entity was not found` on both saved accounts.
3. User request: check the shared repos, list the currently provided model versions, remove unavailable models, and add only working ones.

## Evidence and decision rule
- Audit: `scripts/audit-antigravity-models-r50.js`, evidence `screenshots/after/antigravity-model-audit-r50/evidence.json`.
- 15 observed IDs; 10 working, 5 unavailable (404 on both accounts).
- Catalog is cumulative because the raw snapshot fluctuated between 12 and 15 IDs; working means any account ever answered `OK`.

## Where enforced
- Engine: `src/engine/antigravityModelCatalog.js` + `antigravityManager.js` (`filterWorking`, `isWorking`, saved-setting sanitization).
- UI: `src/app/assets/js/antigravity-models.data.js` loaded before `antigravity.js`; dropdown filters live models through the working allowlist.
- Report: `ANTIGRAVITY_MODEL_CATALOG.md`.

# ROUND 51 — network-only channel creation token missing

## Restatement (expected vs actual)
1. Expected: on **YouTube Channels**, a saved network Gmail with "Gmail network session ready" creates a channel from **Create channel — network only**, with no Data API key, OAuth client JSON, browser automation, or imported cookie files.
2. Actual: the UI reported `Created 0 of 1 channel(s) through the network session.` and `babar200412254@gmail.com — Isaac Ross: YouTube did not return a channel creation token.`
3. Where: `src/engine/youtubeChannelManager.js` → `createNetworkChannels()` → `getCreationForm()` → `channel/get_channel_creation_form`.
4. Environment: workspace source, Windows/Electron, `%APPDATA%/vidpulse-ai-studio/ytc-channels.json`. The failing row `gmail-51a8b6f59ecf32427743` is `babar200412254@gmail.com`, `authMode:'network'`, zero channels. Two other network Gmails have channels and live uploads.
5. Assumption: "network-only" remains a hard constraint. No OAuth client, Data API key, cookie import, Playwright/Selenium/CDP, or production Studio UI automation may be introduced as the fix.

## Before-fix reproduction
`env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron scripts/repro-channel-creation-token-r51.js` produced:
```text
R51_REPRO_START
PASS saved-network-gmail
SESSION_STATUS {"ok":true,"email":"babar200412254@gmail.com","authMode":"network","connected":true,"connectedAt":"2026-11-30T14:07:26.248Z"}
PASS network-session-ready
FORM_RESULT {"ok":false,"code":"no-token","error":"YouTube did not return a channel creation token.","tokenLen":0,"entityKey":"missing","defaultHandle":""}
PASS reproduces-no-token
PASS 3 / FAIL 0
```
The reproducer runs only the form step; it does not call `create_channel` or write the registry.

## ROUND 52 — Create Video: all models failed / "Antigravity busy"

**Reported:** Create Video with a pasted script logged a wall of Antigravity failures:
`AG_ONBOARDING` 403 "not eligible for Gemini Code Assist ... location", repeated 503
`auth_unavailable`, "All model candidates failed", then "Antigravity busy — using local
scene split". The user asked why this happens and whether the ROUND 50 working-only
catalog was applied.

**Expected:** one clear, actionable reason; no ~30s of futile model retries; if several
Antigravity accounts are saved, any usable one is used automatically.

**Actual:** every model failed because the Google accounts themselves were rejected at
the provider level; the app labelled it "busy" and retried ten models.

**Environment:** Windows, Electron workspace, CLIProxyAPI v7.2.155 on 127.0.0.1:8317,
two saved Antigravity accounts (`babarchannar12252004@gmail.com`,
`moneymatrix2004@gmail.com`).

**Evidence:** `/v0/management/auth-files` returned both credentials with
`status:"error", unavailable:true` and
`403 PERMISSION_DENIED / UNSUPPORTED_LOCATION: "not currently available in your location"`.
The proxy log also showed `reason=quota, remaining=165h17m5s` for
`gemini-3.1-flash-image`. A later probe returned `503 MODEL_CAPACITY_EXHAUSTED,
retryDelay 43s`. The provider state fluctuates; the account, not the model, is blocked.

## R63 — Left sidebar Analytics: full A–Z bug hunt (Analytics only)

**Bug in plain words:** the sidebar Analytics page presents wrong numbers and can fail silently.
- **Expected:** clicking *Analytics* in the left sidebar shows a truthful dashboard: correct run/daily job counts, only genuinely public uploads under "Published", a visible error when an IPC read fails, the newest data after Refresh, and usable layout/accessibility at desktop/tablet/mobile.
- **Actual:** run-history and daily-history job counts are always `0` because numeric fields are read as arrays; private uploads are counted as "Published" and a missing visibility defaults to `public`; a rejected IPC call leaves the spinner forever and throws out of `load()`; an `{ok:false}` response silently renders zeroed statistics; a slow stale load can overwrite a fresh one; Refresh does not re-render its icon; queue count ignores `queueCounts.total`; several `.an-*` CSS/accessibility contracts are missing.
- **Where:** `src/app/assets/js/channel-analytics.js`, `src/app/assets/css/autopilot-home.css`, and the Analytics branch of `src/app/index.html`. No other workstream is in scope.
- **How to reproduce:** `node scripts/test-channel-analytics.js` (15 failures before fix) and the real-Electron steps in `REPRO.md`.
- **When started:** this code has never had a content-level test; the Round 13/45/55/58 QA only screenshotted the view. All defects are latent in the uncommitted Analytics implementation.
- **Assumption:** `queueCounts.total` is the canonical queue size, `metadata.visibility` missing/invalid normalizes to `private` (as in `youtubePublishEngine.js:291`), and job/run counts are numbers (as in `autopilotEngine.js:854-861`). No user question was needed.

---

# ROUND 63 — Anti Detect Browser A–Z (current scope)

## Restatement (expected vs actual)
1. Expected: the feature renamed from Chrome profiles to **Anti Detect Browser** honestly reports every action: opening the Extensions page, closing a profile, revealing storage, and every error; it accepts proxy settings that Chrome can actually use; and it can find a real Chrome installation.
2. Actual: several operations report success even when the underlying action failed; a not-open error is rewritten to a generic internal error; a proxy host may contain a URL scheme that produces a malformed Chrome proxy argument; SOCKS5 always demands username/password even when credentials are optional; per-user Chrome installs are not discovered; and the "Opening" pill never appears.
3. Where: `src/engine/antidetectEngine.js`, `src/engine/chromeLauncher.js`, `src/app/assets/js/antidetect.js`. No other workstream is in scope.
4. Reproduction: `node scripts/repro-antidetect-a2z.js` — 8 defects reproduced before any fix; the script uses only temporary folders, loopback sockets and boundary stubs. No Chrome profile, credential or app data is modified.
5. When started: these paths had static/IPC contract gates but no behavioural test of their success/failure contracts, so the gates stayed green while the actions lied.

## Environment
- Windows, Electron 33.4.11, Node 22, workspace `D:\Downloads\Vidpluse`.
- No `.exe` build, install, publish, credential copy, cookie import or external service call.
- Assumption: idempotent Close is acceptable, but the UI must not say a window was closed when none existed. No user question was needed because the expected message is unambiguous.

---

# ROUND 64 — YouTube Publishing (left-side nav), full-stack bug hunt

## Restatement (expected vs actual)
1. Expected: the left-side **YouTube Publishing** pane connects safely, uploads as private when the user clicks "Test upload", shows real upload errors, runs scheduled items when asked, and honestly reports every success/failure.
2. Actual: a "private test" could publish publicly; failed uploads showed only a red badge with no reason; "Start" on a scheduled row never started; a crash mid-upload stranded the row forever; cancel could be overwritten by a successful PUT; OAuth state was replayable; disconnect could be undone by an in-flight sign-in; several UI messages lied or were double-escaped.
3. Where: renderer `src/app/assets/js/youtube-publishing.js`, engine `src/engine/youtubePublishEngine.js`, and the narrow `sendRound9Event` bridge in `main.js`. No other feature was changed.
4. Reproduction: `node scripts/qa-youtube-publish-ui-r64.js` and `node scripts/test-youtube-publish-engine-r64.js`; before the fix **13 renderer + 6 engine failures**, after the fix **22 + 14 passes**. No credentials, cookies, network, build or publish.
5. When started: this pane had only an engine-only happy-path gate; no harness loaded the real renderer or exercised failure, cancellation, scheduling, or OAuth replay paths.

## Environment and assumptions
- Windows, Electron 33.4.11, Node 22, workspace `D:\Downloads\Vidpluse`; jsdom 31 for renderer proof; stubbed Google/secureStorage/jobQueue for engine proof.
- Assumption: "Test upload (private by default)" is a hard privacy promise, so the form's visibility must be ignored for that action. "Run now" on a scheduled row means clear the schedule and queue immediately. No user question was needed; both follow the UI's own copy.

## ROUND 62 resumed scope (2026-12-01)
- Expected: saved-channel Settings and Channel draft stages persist what they claim to persist and expose every control to the live app.
- Actual before fix: Settings prompts went to a write-only global map; reset left channel overrides; Channel draft style save used a non-allow-listed key; numeric bounds were ignored; one inherited harness still asserted the retired 14-tab strip.
- Where: `src/app/assets/js/ap-settings-stage.js`, `src/app/assets/js/ap-home.js`, `scripts/test-autopilot-ui.js`, plus the R62 QA harnesses.
- Reproduction: `node scripts/test-settings-stage-r62.js`, `node scripts/test-round62-channel-draft.js`, `node scripts/test-autopilot-ui.js`, and the two real-Electron R62 probes. Before the fix, `test-autopilot-ui.js` reported 73/18 and style/prompt persistence checks had no live assertion.
- Assumption: the live two-tab ROUND 56 shell is authoritative; hidden compatibility panels must remain reachable through stage rendering, not through visible tabs.

## R64 — Fresh A–Z recheck of the R63 Analytics edits
- Expected: every previous Analytics edit is still correct against real engine data, real UI layout and real gates.
- Actual: eight new defects were found — per-channel Jobs/Uploads always zero with real data, two misleading stat notes, desktop header actions visually hidden under the fixed top bar, Electron console gate watching warnings, several vacuous harness assertions, missing disabled/focus/hover CSS contracts.
- All eight were fixed, logged as `[x] bug found → issue explained → fixed → verified working` in `BUG_REPORT.md`, and re-verified with static 34/0 and real-Electron 34/0 gates plus 1440/768/375 screenshots.
- Scope: Analytics only; no other workstream was edited.

## ROUND 65 — third A–Z audit (2026-12-02)
- Expected: every previously edited Analytics file is correct, its harnesses prove real behaviour, and screenshots show no visual defects.
- Actual: 12 more defects were provable — completion/failure day used creation time, deleted/unknown-channel uploads disappeared, a false `latest 20 days` label, unrealistic Electron fault injection, ambiguous queue-total assertion, wrong-DOM aria-label check, filtered security console errors, forced visibility masking a hidden title, weak table/icon/retry assertions, unrealistic `jobs-list` fixtures, one-sided race coverage, and two screenshot hangs.
- All 12 were fixed, logged as `[x] bug found → issue explained → fixed → verified working` in `BUG_REPORT.md`, and re-verified: static **41/0**, real Electron **38/0**, screenshots at 1440/768/375 plus the error state.
- Assumption: `jobQueue.summary()` exposes `updatedAt` and does not add `channelId`; per-channel job attribution belongs to `state.jobs`.

---

# ROUND 67 intake — Create Video toggles ON but sample output ignores them; defaults not remembered (2026-12-02 17:12 local)

## Restatement (expected vs actual) — pending user confirmation
1. Expected: in Create Video → step 3, when **Apply shot templates** (`1,348 templates · auto per scene`), **Retention & sound templates**, and **Let AI choose a camera move for each scene** are ON — with YOUR CHOICES showing Source `All Images`, Style `Realistic Cinematic`, Pacing `Whole sentence`, Motion `Auto per scene`, Templates `Auto per scene` — the generated video must visibly carry the per-scene template looks/motion, retention cards and sound cues, plus the selected visual source/style.
2. Actual (user report): with those items enabled (three red annotations in the supplied screenshot), the sample video rendered with "simple visuals" and the enabled items were not applied. The user also reports that visual source does not default to AI Images and the last-used voice provider + voice are not selected automatically on the next Create Video session.
3. Where it happens: Create Video step 3 UI (`src/app/index.html`, `src/app/assets/js/dashboard.js`), payload adapter (`desktop-adapter.js`), job/storyboard (`src/engine/localPipelineWorker.js`, `shotTemplateEngine.js`), render (`ffmpegRenderer.js`), plus form default persistence for source/voice.
4. Environment from screenshot: VidPulse v1.1.54, Windows/Electron, GPU on, Unlimited · Lifetime, 1920×1080 desktop view; toggles green/ON; right panel shows `Templates: Auto per scene` and `Character lock: Off`. Active Jobs sidebar badge shows `1`.

## Evidence supplied
- Screenshot: `C:\Users\shabb\.workbuddy-ai\clipboard-images\clipboard-2026-12-02T12-13-00-364Z-53923c39.png`.
- Red annotation 1: "Managed by shot templates — each scene gets its own move".
- Red annotation 2: the checked "Let AI choose a camera move for each scene" checkbox and its note.
- Red annotation 3: the enabled "Apply shot templates" switch; the retention switch below is also enabled.

## Status and assumptions
- **No code has been changed and no fix has been attempted.** Per the user's explicit instruction, the intake is being confirmed before reproduction/investigation starts.
- Assumption to confirm: the user wants one incident covering (a) template/retention toggles visibly affecting the rendered video, (b) AI Images as the default visual source, and (c) last-used voice provider + voice preselected next time. The exact failing MP4/job ID and the meaning of "simple visuals" are still unknown and must be supplied before Phase 1 reproduction.

## User confirmation received 2026-12-02 17:20 local
1. The failing video is the 12-scene Elon Musk job in **My Videos / Active Jobs**. It is not failed: `status:'ready'`, `message:'Ready to edit: 12 scenes'`, `desktopJobId:'local_mx62zbir_84a929f5'`, `projectPath:'C:\\Users\\shabb\\.vidpulse-studio\\temp\\vp_1796213231344_28e073\\project.json'`.
2. "Simple visuals" means: audio + AI images + camera motion (zoom in/out etc.) + captions only. Retention & sound templates and Apply shot templates are completely skipped in what the user sees.
3. In the failing run the source was **AI Images**, and the user wants AI Images selected by default for every new Create Video session.
4. The voice provider and voice used last time must stay selected until the user explicitly changes them; same persistence rule for any single/multiple visual source selection.
5. The supplied log excerpt starts at 30%; the full saved job log contains `11% Shot templates set for each scene automatically.` at `2026-12-02T12:07:55.319Z`. The job ended at `Ready to edit: voiceover, visuals and captions prepared`, with no final MP4 in the work directory.
6. User explicitly requires screenshots at every investigation step and no stopping until the issue is fixed.

## Confirmed working scope
- Incident A: explain and fix the gap between preparation/editor output and the user's expectation that enabled template/retention choices are visibly rendered; verify by actually rendering the prepared job and inspecting encoded frames/audio.
- Incident B: persist visual source selection (default AI Images until changed) and voice provider + voice selection across new Create Video sessions.
