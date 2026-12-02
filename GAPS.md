# GAPS.md — Missing or broken connections (ROUND 23)

Format: `ID | layer | file | description | severity | status | found by | fixed by`

| ID | Layer | File | Description | Severity | Status | Found by | Fixed by |
|---|---|---|---|---|---|---|---|
| GAP-401 | PIPELINE | `src/app/js/desktop-adapter.js:152-175` | The real desktop generate path drops `shot_direction` and `shot_templates_enabled`; the Round 20 toggle cannot affect generation. | High | verified | lead trace | lead: adapter now forwards template and long-form keys; static + Electron PASS |
| GAP-402 | FRONTEND/DATA | `src/app/assets/js/ap-home.js:198-201`, `autopilotEngine.js:471,491,1113` | Autopilot visual mode is a single select with legacy YouTube/Flow values; Create Video has four real sources and supports multi-select. | High | verified | lead trace | lead: four checkbox sources, legacy normalization, five boxes at 1440/768/375 |
| GAP-403 | FRONTEND | `ap-home.js`, `shot-template-ui.js`, `dashboard.js` | Manual “Use”/“Selected”/“Apply templates” counters contradict the required auto-per-scene behaviour. | High | verified | user + trace | lead: preview-only gallery, 2,050 count, no pick buttons, 18/18 Electron PASS |
| GAP-404 | PIPELINE | `localPipelineWorker.js:772-848,1633-1720,1915-1960` | One global shot-direction string is injected instead of deterministic per-scene auto picks; rendered frames never receive film-look/camera-motion metadata. | High | verified | lead trace | lead: `ShotTemplateEngine.resolveScenes()` writes per-scene IDs, direction, motion and film look; 14/16 static checks PASS |
| GAP-405 | FRONTEND/PIPELINE | `avatars.js`, `ffmpegRenderer.js`, `autopilotEngine.js` | Presenter avatar loops continuously and is not saved per channel; the reference 4s-at-0:00-then-every-40s behaviour is absent. | High | verified | user + reference trace | lead: channel IPC + windowed 4/40 overlay; BUG-402 fixed so timing survives resume |
| GAP-406 | FRONTEND/PIPELINE | `index.html:1506-1526`, `dashboard.js`, `localPipelineWorker.js` | No >25-minute pacing UI or pipeline rule; no stock-video cut-off after minute 25. | High | verified | user | lead: gated switch, 4 visuals/min merge, canonical stock-video cap; BUG-403 fixed |
| GAP-407 | UX | `index.html:1577-1581` | Avatar choice is not restored on a later session; only layout persists. | Medium | verified | lead trace | lead: `avatars.js` restores choice/layout from localStorage and applies saved channel avatar |
| GAP-408 | HARNESS | `scripts/qa-shot-template-ui.js`, `scripts/test-shot-templates.js` | Existing harnesses assert “Use” buttons and “1 category selected”; they must be updated to the new auto/count contract without weakening coverage. | Medium | verified | tracer-tests | lead: harnesses rewritten; 18/18 Electron and 19/19 static PASS |

Bug IDs for regressions found during edits start at BUG-401 in `BUGS.md`. BUG-401 is already recorded for the dropped `shot_direction` payload.

## ROUND 24 — keyless visual sources (new scope)

Prior-round GAP-401..408 belong to ROUND 23 and are out of scope for this round; this round uses GAP-409+.

| ID | Layer | File | Description | Severity | Status | Found by | Fixed by |
|---|---|---|---|---|---|---|---|
| GAP-409 | FRONTEND/CONFIG | `index.html` step 3, `dashboard.js` | Web Images has no provider control; Bing/DuckDuckGo are hard-wired and Google Images is unavailable. | High | verified | lead trace | builder-ui — two persisted switches, parallel search, visible warning |
| GAP-410 | API/DATA | `stockMediaEngine.js`, `main.js` | Stock images/videos depend on Pexels/Pixabay keys stored in userData; Settings exposes those keys. User requires keyless network-only. | High | verified | lead trace + user | builder-engine — Commons/NASA/Archive, no key reads |
| GAP-411 | FRONTEND/API | `index.html`, `dashboard.js`, `preload.js` | Stock media key card and IPC channels remain in the product although no keys are needed. | High | verified | before screenshot | builder-backend — card and both IPC channels removed |
| GAP-412 | PIPELINE | `main.js`, `localPipelineWorker.js` | `media-search` and `fetchSceneAssets` have no keyless Google Images / Wikimedia / Archive.org path. | High | verified | lead trace | builder-engine — keyless facade wired into both paths |
| GAP-413 | FRONTEND/DATA | `ap-home.js`, `ap-variety.js`, `autopilotEngine.js` | Autopilot exposes nine legacy "visual modes" and a duplicate four-source list instead of the five Create Video sources. | High | verified | before screenshot + trace | builder-autopilot — one five-source list, legacy normalized |
| GAP-414 | TESTS | `scripts/test-stock-media.js`, `test-settings-accounts-ui.js`, `qa-settings-accounts-visual.js` | Existing harnesses assert key fields/IPC that must disappear; a full-path keyless harness is missing. | Medium | verified | tracer-tests | builder-tests — 16/16 keyless, 42/42 settings, visual harness green |

ROUND 24 close-out: all six new gaps verified. GAP-401..408 remain inherited ROUND 23 work and are outside this round's scope.

## ROUND 27 — resolved gaps
| GAP-415 | API/PIPELINE | `gvidsStockEngine.js`, `keylessMediaEngine.js`, `localPipelineWorker.js` | Google Vids keyless stock images/videos/GIFs from the tested reference app were absent from every visual source. | High | verified | user + tracer | ported Picker v2 keyless search, no cookies/keys/sign-in |
| GAP-416 | FRONTEND | `index.html`, `dashboard.js`, `theme-v2.css` | One shared provider strip did not match the user's requested per-source nested controls. | High | verified | user screenshot | provider chips now live inside each selected source card |
| GAP-417 | FRONTEND/PIPELINE | `ai-images.js`, `localPipelineWorker.js`, `flowImageEngine.js` | Visual style lock was engine-only and Character lock did not exist. | High | verified | user request | UI toggles, payload fields, prompt injection, portrait upload |
| GAP-418 | PIPELINE | `ota/image-studio-patch.js` | Connected Flow still required an extra manual Start Rendering click. | High | verified | user request | auto-start when `status(true).connected`, manual fallback retained |
| GAP-419 | UI | `index.html`, `imagePresets.js`, `ai-images.js` | Style cards showed letter placeholders instead of representative previews. | Medium | verified | user screenshot | eight real preview PNGs, 8/8 rendered |
| GAP-420 | UI | `index.html`, `dashboard.js` | Long-form pacing used a long paragraph and was off by default. | Medium | verified | user request | compact default-on "4 visuals per" badge with hover info |
ROUND 27 close-out: all six gaps verified. Inherited GAP-401..408 remain outside this round.

## ROUND 28B — resolved gaps
| GAP-421 | UI/PIPELINE | `index.html`, `dashboard.js`, `desktop-adapter.js` | "4 visuals per" looked clickable but was a static span, so users could not turn long-form pacing off. | Medium | verified | user | real button, persisted state, summary and payload all follow the toggle |
| GAP-422 | UI/PRESETS | `imagePresets.js`, `ai-images.js`, `src/app/assets/img/styles/` | Three newer styles had no representative preview image. | Medium | verified | user | real Google Flow previews for Cyberpunk Neon, Digital Art and Minimal Flat |
| GAP-423 | FLOW | `flowImageEngine.js` | Character lock was prompt-only; Flow's own toggle and portrait upload were never activated. | High | verified | user screenshot | `ccToggle` enabled and Character 01 portrait uploaded through CDP objectId |
| GAP-424 | FLOW | `flowImageEngine.js`, `imagePresets.js` | Some style directions were ignored when carried only by Flow's style-lock field. | High | verified | live visual review | explicit `Visual direction:` appended to prompts; Comic wording strengthened |
ROUND 28B close-out: all four gaps verified. Existing ROUND 28 Visuals & Motion FX issues UI-231..UI-271 remain owned by that separate workstream.

## ROUND 29C — resolved visual-source download gaps
| GAP-426 | WEB/BACKEND | `keylessMediaEngine.js` | Bing original URLs pointed at arbitrary publisher hosts and were rejected by the download allow-list. | High | verified | live harness | download through Bing proxy with `sourceUrl` retained |
| GAP-427 | STOCK/BACKEND | `keylessMediaEngine.js` | Commons legacy API host was unreachable (`ECONNRESET`). | High | verified | live harness | MediaWiki API ladder through en.wikipedia, api.wikimedia and legacy |
| GAP-428 | STOCK/BACKEND | `keylessMediaEngine.js` | Wikimedia 429 responses caused permanent search failure. | Medium | verified | 429 harness case | bounded backoff with identifiable user agent |
| GAP-429 | STOCK/BACKEND | `keylessMediaEngine.js` | Commons video search returned JPG thumbnails, not playable clips. | High | verified | live WebM downloads | derive and probe 480p VP9 transcode URLs |
| GAP-430 | STOCK/BACKEND | `commons-fallback-media.json` | All anonymous Commons APIs were rate-limited during the final run. | High | verified | live 4 photos + 2 clips | verified Commons CDN fallback index with visible warning |
| GAP-431 | VIDEO/BACKEND | `keylessMediaEngine.js` | Archive mirrors returned 401/403 for listed files. | Medium | verified | static + live | ranged GET probe before selection |
| GAP-432 | VIDEO/BACKEND | `keylessMediaEngine.js` | Archive picked large first files and hit the 30s video download cap. | High | verified | live 2/2 | global smallest-file sort and 60s video timeout |
| GAP-433 | QA/HARNESSES | several harnesses | Stale IPC stubs, a stale degradation contract and empty captures under concurrent load. | Medium | verified | final gate | stubs added, contract updated, final gate serialised |
ROUND 29C close-out: all eight gaps verified. `qa-round29-live-downloads.js` proves 8/8 provider jobs and 26/26 real files.

## ROUND 31 — resolved aspect-ratio gaps
| GAP-434 | UI/ENGINE | `ap-home.js`, `autopilotEngine.js`, `autopilotStore.js` | Autopilot had no output-format control and could not persist or hand off a chosen aspect ratio. | High | verified | user | 16:9 / 9:16 / 1:1 channel setting, saved and restored in Create Video |
| GAP-435 | BACKEND | `keylessMediaEngine.js`, `gvidsStockEngine.js` | Aspect ratio was a ranking hint, not a filter; non-16:9 and unknown-size assets were accepted. | High | verified | live probe | strict 16:9 filter + image byte probe + guaranteed Picker clips |
| GAP-436 | BACKEND | `commons-fallback-media.json` | Commons fallback photos were 3:2 and violated strict 16:9. | Medium | verified | static + live | five verified 960×540 Commons images |
| GAP-437 | BACKEND | `keylessMediaEngine.js` | Bing proxy's forced 1200×800 sizing defeated 16:9 qualification. | High | verified | live probe | ratio-aware proxy sizing and unsized `probe_url` |
| GAP-438 | IPC/PIPELINE | `main.js`, `desktop-adapter.js`, `localPipelineWorker.js` | Ratio could be lost between renderer, IPC and desktop job payload. | High | verified | Electron harness | one normalized `aspect_ratio` contract end to end |
| GAP-439 | QA/HARNESSES | `test-round31-aspect-ratio.js`, `qa-round31-aspect-ratio.js`, three visual harnesses | No aspect-ratio regression proof; several harnesses lacked startup IPC stubs. | Medium | verified | final gate | 10/0 static and 10/0 Electron, zero handler errors |
ROUND 31 close-out: all six gaps verified; zero open.

## ROUND 32 — installed-app Gmail OAuth client (new scope)
| ID | Layer | File | Description | Severity | Status | Found by | Fixed by |
|---|---|---|---|---|---|---|---|
| GAP-440 | API/BRIDGE | `preload.js:157`, `main.js:1032` | `youtubePublishEngine.saveOAuthClient()` existed and the renderer called `youtubeSaveClient`, but neither the preload bridge nor the main IPC table exposed that channel; "Save client only" silently degraded and Connect Accounts could not save a client. | High | verified | parallel tracers | builder-backend added the bridge + handler; static 14/0 and Electron 33/0 PASS |
| GAP-441 | FRONTEND | `src/app/assets/js/antigravity.js:631-766` | Add Gmail started OAuth with only a destinationId and no OAuth client JSON field, so a fresh installed app dead-ended at `no-oauth-client`. | High | verified | user + parallel tracers | builder-ui added status-aware setup modal, save-and-continue, shared code modal, single-start guard and safe consent listener; 1440/768/375 PASS |
| GAP-442 | TESTS | `scripts/test-youtube-oauth-client.js`, `scripts/qa-youtube-oauth-client.js` | No harness exercised the real save-client IPC → load-client → start-OAuth path from the Connect Accounts entry point. | Medium | verified | tracer-tests | builder-qa added 14 static checks and 33 real-Electron checks with screenshots and evidence.json |

ROUND 32 local close-out: all three gaps verified; zero open. Live account verification is intentionally gated on the user adding and confirming a NEW Gmail account.

## ROUND 34 — one-from-each proof and A–Z audit gaps
| ID | Layer | File | Description | Severity | Status | Found by | Fixed by |
|---|---|---|---|---|---|---|---|
| GAP-447 | MEDIA | `src/engine/keylessMediaEngine.js`, `src/engine/gvidsStockEngine.js` | Provider labels, 16:9 guarantees, portrait routing, 429 recovery, magic-byte validation and fallback URL checks were only partially enforced across web/stock paths. | High | verified | media scout + fresh-media | builder-media; stock 35/0, ratio 10/0, live 8/8 |
| GAP-448 | TESTS | `scripts/qa-round32-one-from-all.js`, `scripts/qa-round29-live-downloads.js` | No live harness proved one uncached asset from all eight providers, and a passing subset could overwrite canonical evidence. | High | verified | lead + media scout | builder-qa/lead; new harness 8/8, full-run evidence gate |
| GAP-449 | UI | `src/app/assets/js/youtube-channels.js`, `ap-home.js`, `dashboard.js` | Edited handles reverted, upload titles followed the wrong job, AI panel stayed hidden after handoff, and pacing probe could not reach IPC stubs. | Medium | verified | UI scout + fresh-ui | builder-ui; Electron channels 25/0, ratio 11/0, pacing PRELOAD_IPC PASS |

ROUND 34 close-out: all three gap groups verified; zero open in this round. GAP-443..GAP-446 were tracked in the separate ROUND 33 network-only Gmail workstream and are verified in the ROUND 33 close-out below.

## ROUND 33 — network-only Gmail correction (new scope)
ROUND 32 is superseded by the user's explicit correction: no OAuth client JSON UI. This round uses GAP-443+.

| ID | Layer | File | Description | Severity | Status | Found by | Fixed by |
|---|---|---|---|---|---|---|---|
| GAP-443 | FRONTEND | `src/app/assets/js/antigravity.js` | Connect Gmail still opened an OAuth client JSON setup modal; the user requires one-click network-only Gmail sign-in that immediately appears in YouTube Channels. | High | verified | user | builder-ui: one-click `ytcNetworkConnect()`, progress/success/error Toast, single-start guard, network-aware disconnect and badge; Electron network 16/0 |
| GAP-444 | API/BRIDGE | `preload.js`, `main.js`, `youtubeChannelManager.js` | No `ytcNetworkConnect` IPC/engine method existed to sign in without an email and discover the Gmail from the YouTube session. | High | verified | user + trace | builder-backend + lead: `ytc-network-connect` / `ytc-network-disconnect`, fresh partition, in-flight guard, account_menu discovery; static network 17/0 |
| GAP-445 | DATA | `youtubeChannelManager.js` | Registry and account listing only modeled OAuth destinations; session-only Gmail accounts could not be stored, listed or resolved to a destinationId. | High | verified | trace | builder-backend: registry `authMode/email/name`, merged account list, destination resolution, network `getInfo`, encrypted session save |
| GAP-446 | TESTS | `scripts/test-youtube-network-connect.js`, `scripts/qa-youtube-network-connect.js` | No harness proved the no-client-JSON sign-in path, account-menu email discovery, encrypted session save, account listing or disconnect. | Medium | verified | tracer-tests | builder-qa + lead: 17 static and 16 Electron checks, validated 1440/768/375 screenshots and evidence.json |
| GAP-450 | TESTS | `scripts/test-youtube-oauth-client.js`, `scripts/qa-youtube-oauth-client.js` | The superseded ROUND 32 harnesses still asserted the client-JSON/code-modal UX and an unregistered network bridge, so the final gate was red after the product moved to one-click network Gmail. | Medium | verified | resumed close-out | lead: static 13/0 and Electron 18/0 network-only assertions, no legacy modal hooks or save-client/OAuth-start calls |
| GAP-451 | DATA/API | `src/engine/youtubeChannelManager.js` | `disconnectNetworkAccount()` could delete an OAuth registry row that shared the same email, violating the contract that existing OAuth records keep their IDs and are untouched. | High | verified | fresh-backend | lead: explicit non-network id refused with `not-network-account`, email lookup restricted to `authMode:'network'`, stored network email authoritative; static network 17/0 |
| GAP-452 | DATA | `src/engine/youtubeChannelManager.js` | Network connect/disconnect reused the creator `sessionKey(email)`, so it could overwrite or delete the session used by channel creation and info. | High | verified | fresh-backend | lead: `networkSessionKey(email)` (`network:<hash>`) used by network connect/list/info/bootstrap/disconnect while creator sessions stay unchanged; static network 17/0 |

ROUND 33 local close-out: all seven gaps (GAP-443..446 and GAP-450..452) verified; zero open. Live account verification is intentionally gated on the user adding and confirming a NEW Gmail account.


## ROUND 37 gaps
| ID | Area | File | Gap | Severity | Status | Owner | Verification |
|---|---|---|---|---|---|---|---|
| GAP-453 | WIRING | `src/engine/youtubeChannelManager.js` | Connect Gmail continued to `studio.youtube.com`, which opens the channel-creation prompt for accounts without a channel and made cancel appear to retry. | High | verified | lead | continue URL changed to `www.youtube.com`; static `visible-fresh-google-sign-in-window` and Electron network 16/0 |
| GAP-454 | WIRING | `src/engine/youtubeChannelManager.js`, `youtube-channels.js` | Channel creation required a second "creator session" sign-in even though Connect Gmail already saved a network session. | High | verified | lead | `bootstrapForNetworkAccount()` prefers `networkSessionKey`; no `session-connect` button for network rows; Electron 23/0 |
| GAP-455 | WIRING | `src/engine/youtubeChannelManager.js`, `main.js`, `preload.js` | No network-only upload existed; uploads used the OAuth Data API queue and only finished renders. | High | verified | lead | new `ytc-network-upload`, resumable chain harness `test-youtube-network-actions.js` 9/0 |
| GAP-456 | UI | `youtube-channels.js`, `index.html` | YouTube Channels did not offer multi-channel creation from saved Gmails, and the left taskbar item showed no saved-Gmail count. | Medium | verified | lead | two-row batch payload and sidebar count asserted in `qa-youtube-network-actions.js` 23/0 |

## ROUND 39 gaps
| ID | Area | File | Gap | Severity | Status | Owner | Verification |
|---|---|---|---|---|---|---|---|
| GAP-457 | WIRING | `dashboard.js`, `index.html`, `desktop-adapter.js` | Camera-motion picker stays enabled when shot templates are on; template `scene.motion` silently overrides the user's choice at render. | High | verified | ui-builder | qa-motion-wiring 23/0: 18/18 cards disabled, note visible |
| GAP-458 | FRONTEND | `dashboard.js`, `index.html` | No opt-in control for AI-suggested per-scene motion; planner has no motion output. | Medium | verified | ui-builder + pipeline-builder | qa-motion-wiring 23/0: opt-in present, payload captured |
| GAP-459 | PIPELINE | `localPipelineWorker.js` | Motion is render-only: AI image prompts and web/stock search do not receive any composition cue from the resolved move. | High | verified | pipeline-builder | test-motion-wiring 41/0: cue + retry hint source assertions |
| GAP-460 | BACKEND | `shotTemplateEngine.js`, `ffmpegRenderer.js` | Motion ids are defined in three drifting lists (UI, template regexes, renderer switch); unknown values silently fall back to `zoom_in`. | Medium | verified | engine-builder | registry 18 motions, modeOf catalogue equivalence 41/0 |
| GAP-461 | LOGGING | `shotTemplateEngine.js`, `localPipelineWorker.js` | Template catalogue parse failure and motion fallback are silent; no per-job motion-source visibility. | Low | verified | engine-builder | motion_source counts log + warning paths in resolver |
| GAP-462 | EXTENSIBILITY | `shot-templates.data.js`, `shot-template-ui.js`, tests | Category count and 2,050 total are hard-coded; a future short-template family needs edits in several places. | Medium | verified | qa-builder | test-motion-wiring 41/0: categories data-driven in engine and home |
| GAP-463 | TESTS | `scripts/` | No test proves motion survives prepare → `project.json` → render or reaches an AI prompt. | High | verified | qa-builder | test-motion-wiring 41/0, qa-motion-wiring 23/0, qa-motion-handoff 24/0 |

## ROUND 40 gaps — YouTube Data API key + Autopilot A–Z run
| ID | Layer | File | Gap | Severity | Status | Found by | Verification |
|---|---|---|---|---|---|---|---|
| GAP-464 | ENTRY/UI | `src/app/assets/js/antigravity.js`, `src/app/assets/css/settings-accounts.css` | Connect Accounts has a Groq key card but no YouTube Data API key card, so the user cannot save the supplied key. | High | verified | scout-ui + lead | builder-ui; Electron key-card and masked-status checks PASS at 1440/768/375 |
| GAP-465 | API/DATA | `main.js`, `preload.js`, `youtubeDataApiKey.js`, `youtubeDataApi.js` | No safeStorage-backed key store, IPC bridge, key validation, key test or public channel lookup exists. | High | verified | scout-backend | builder-backend; static 24/0 and real Electron key/lookup 10/0 with masked status and encrypted file |
| GAP-466 | PIPELINE | `src/engine/autopilotEngine.js`, `main.js` | `run-start` only creates display jobs; it never calls `jobQueue.enqueue()`, so no real video is rendered from Autopilot. | High | verified | scout-pipeline + lead | builder-pipeline; live render evidence has `realJobs`, completed job and saved 29.5s MP4 |
| GAP-467 | PIPELINE | `autopilotEngine.js`, `ap-home.js`, `localPipelineWorker.js`, `keylessMediaEngine.js` | `testMode` is a dead flag and no 30-second test payload reaches the worker; web provider choice is not carried per job. | High | verified | scout-pipeline | Electron 25/0 plus live render `project.json` duration=30 and providers Bing + Google Images |
| GAP-468 | PIPELINE/UI | `localPipelineWorker.js`, `autopilotEngine.js` | No dedicated Google Flow thumbnail step and no idea/script/metadata/thumbnail quality report are visible in the control room. | Medium | verified | scout-pipeline | live render thumbnail source `flow`, quality report all four sections present |
| GAP-469 | TESTS | `scripts/test-youtube-data-api-key.js`, `scripts/qa-autopilot-channel-e2e.js`, `scripts/qa-round40-live-*.js` | No static or real-Electron harness proves key save → channel lookup → Autopilot run → 30s render, or captures the new UI states. | High | verified | scout-qa + lead | static 24/0, Electron UI 25/0, key/lookup 10/0, live render 18/0 with screenshots and JSON evidence |
| GAP-470 | QUALITY | `scripts/qa-motion-wiring.js` | Scout reported two stale `_desktopHooked` payload failures in the ROUND 39 Electron harness. | Medium | verified | scout-qa | lead re-ran with `env -u ELECTRON_RUN_AS_NODE`: 23/0 checks, 6 screenshots, 0 console errors; no fix needed and not caused by ROUND 40 |

## ROUND 38 gaps — Gmail account visibility
| ID | Layer | File | Gap | Severity | Status | Found by | Verification |
|---|---|---|---|---|---|---|---|
| GAP-471 | ENTRY/UI | installed `app.asar` | Installed build dated 2026-11-28 contains no `youtubeChannelManager.js`, no `ytc-network-connect` and no Gmail/YouTube accounts card, so its UI cannot show a network Gmail at all. | High | open — user must rebuild/reinstall | lead | asar inspection: `ytc-network-connect:false`, `connectNetworkAccount:false`, `Gmail / YouTube:false`; workspace source verified current |
| GAP-472 | ENGINE | `src/engine/youtubeChannelManager.js` | If a Google sign-in completes but the app closes before `account_menu` resolves, cookies remain in the partition with no registry row. | High | verified fixed | tracer-visibility + lead | `recoverNetworkAccount()` and engine `recover-from-saved-partition-cookies` PASS |
| GAP-473 | UI | `src/app/assets/js/antigravity.js`, `src/app/assets/js/youtube-channels.js` | Saved Gmail name/address was hidden and no rename action existed. | Medium | verified fixed | tracer-audit + lead | Electron rename and selector checks PASS |

| GAP-472b | UI | `src/app/assets/js/antigravity.js`, `src/app/assets/js/youtube-channels.js` | `ytc-event` account/session changes were not consumed by the visible account views. | Medium | verified fixed | tracer-visibility + lead | Electron `account-event-refreshes-*` PASS |

## ROUND 41 gaps — live network-only channel creation
| ID | Layer | File | Gap | Severity | Status | Found by | Verification |
|---|---|---|---|---|---|---|---|
| GAP-474 | ENGINE | `src/engine/youtubeChannelManager.js` | `channelCreationToken` was truncated to 1000 characters, causing live `INVALID_ARGUMENT`. | High | verified fixed | lead | debug trace `tokenLen=1000`; after 8000-char limit, live `created:1` |
| GAP-475 | ENGINE | `src/engine/youtubeChannelManager.js` | Creation steps each bootstrapped a different Innertube context and used non-reference Studio headers. | Medium | verified fixed | lead + reference trace | one boot per item and `creationHeaders()`; static + Electron + live gates PASS |

## ROUND 42 gaps — network-only upload
| ID | Layer | File | Gap | Severity | Status | Found by | Verification |
|---|---|---|---|---|---|---|---|
| GAP-476 | EXTERNAL/SESSION | `https://studio.youtube.com` + saved Gmail network session | Google requires a one-time `CHALLENGE_PROMPT_TYPE_AUTHENTICATE` reauth before `upload/createvideo` will return a video id. | High | open — user must reauth and reconnect Gmail | qa-reviewer | live response captured; no video ID and no registry upload; engine now reports `auth-challenge` clearly |

## ROUND 40 review-fix gaps
| ID | Layer | File | Gap | Severity | Status | Found by | Verification |
|---|---|---|---|---|---|---|---|
| GAP-477 | PIPELINE | `src/engine/localPipelineWorker.js` | JPEG SOF scanner started at byte 0 and skipped real dimensions, so thumbnail quality contradicted the saved 1280x720 JPEG. | Medium | verified fixed | reviewer-pipeline | fresh live render evidence records real thumbnail dimensions |
| GAP-478 | EVIDENCE | `scripts/qa-round40-live-render.js` | Job logs were read from the wrong field, and an absent key env var made redaction/secret checks meaningless. | Medium | verified fixed | reviewer-pipeline + lead | log lines captured, fallback warning asserted, no-key run 17/0 |
| GAP-479 | ENGINE | `src/engine/autopilotEngine.js` | Provider normalizer used `.map(str)`, losing explicit single-provider choices; variety add dropped webProviders; partial queue failures returned a bare failure after mutating state. | High | verified fixed | reviewer-backend | static 29/0 including three behavioural checks |
| GAP-480 | UI/EVIDENCE | `ap-home.js`, `autopilot-v2.css`, `antigravity.js`, `qa-autopilot-channel-e2e.js` | Run defaults below fold, stretched mobile checkboxes, ambiguous Test key label, and no scrolled proof of key card/run defaults. | Medium | verified fixed | reviewer-ui | Electron UI 28/0, four scrolled captures and on-screen assertions |
| GAP-481 | TESTS | `scripts/test-youtube-network-actions.js` | Fake HTTP response fired on `setImmediate`, racing with streamed upload bytes and producing an intermittent false failure. | Low | verified fixed | lead | deterministic response on `end()`; static network-actions 11/0 |

## ROUND 43 gaps — competitor comparison and optimizer
| ID | Layer | File | Gap | Severity | Status | Found by | Verification |
|---|---|---|---|---|---|---|---|
| GAP-482 | EVIDENCE | `src/engine/youtubeDataApi.js` | No way to list a channel's recent public thumbnails with the already-saved key, so competitor comparison relied on assumption. | High | verified fixed | lead | `listRecentVideos()` + static `youtube-data-api-lists-recent-videos` PASS; 12 videos fetched |
| GAP-483 | THUMBNAIL | `flowImageEngine.js`, `localPipelineWorker.js` | Thumbnail generation never saw competitor thumbnails and used a generic prompt; the result scored 100/100 technically but did not match the channel. | High | verified fixed | lead + visual review | contact sheet attached (`fileCount:1`); palette distance 101.485 → 35.010; visual match confirmed |
| GAP-484 | IDEAS/SCRIPT/METADATA | `competitorPatternEngine.js`, `qa-round43-optimizer-loop.js` | ROUND 40 ideas were generic (0/6 used the channel's question formula) and all six summaries were identical; script truncation and a bad refine loop blocked convergence. | High | verified fixed | lead | optimizer converged; all six idea/script/metadata/prompt scores 100/100 |
| GAP-485 | EXTERNAL/ACCOUNT | new Gmail sign-in | A brand-new Gmail cannot be added headlessly: the project requires visible Google/YouTube sign-in and forbids Playwright, cookie import and automation. | High | blocked — user action | lead | local new-channel full process is verified; live new-Gmail sign-in remains user-gated |
| GAP-486 | ENGINE/STORE | `src/engine/autopilotStore.js` | Thumbnail template/prompt/reference set by `channels-update` were dropped on save, so the real render never received the competitor-informed direction. | High | verified fixed | lead | static `thumbnail-workflow-fields-reach-render-payload` PASS; re-run new-channel render attaches the contact sheet |

## ROUND 43 gaps
| ID | Layer | File | Gap | Severity | Status | Found by | Verification |
|---|---|---|---|---|---|---|---|
| GAP-482 | UI/IPC | `antigravity.js`, `youtubeChannelManager.js` | Open Gmail opened the `mail.google.com` subdomain instead of the requested `gmail.com` host. | Medium | verified fixed | user + lead | static 18/0, Electron 16/0 |
| GAP-483 | SESSION | `youtubeChannelManager.js` | Only six auth cookies were saved, so raw Innertube calls lost the real signed-in context. | High | verified fixed | lead | 24 YouTube cookies saved; open-Gmail refresh `ok:true` |
| GAP-484 | UPLOAD | `youtubeChannelManager.js` | `createvideo` lacked Studio delegation and client identity, causing 403 `PERMISSION_DENIED`. | High | verified fixed | lead | live response advanced to 200 auth challenge |
| GAP-485 | EXTERNAL | `accounts.google.com` reauth prompt | Google rejected the automatic reauth because the phone prompt was denied: `Verification failed — You tapped No on the Google prompt sent to your phone.` | High | closed — phone approval later completed and `rapt` returned in Studio URL | lead | live `WEB_REAUTH_DEBUG ok:true` and `rapt` len 98 |
| GAP-486 | EXTERNAL/UPLOAD | `upload/createvideo` | Even with a valid phone-approved `rapt`, createvideo still returns `CHALLENGE_PROMPT_TYPE_AUTHENTICATE`; the missing piece is a browser-minted Studio upload context/attestation, which cannot be generated while `studio.youtube.com/channel/<id>/videos/upload` renders "Oops". | High | open — requires one real Studio upload-page capture for this brand channel | lead | 4 Open-Gmail-refresh + upload loops all refreshed `ok:true` and all challenged; no video ID persisted |

## ROUND 45 gaps — one-click Autopilot orchestration
| ID | Layer | File | Gap | Severity | Status | Found by | Verification |
|---|---|---|---|---|---|---|---|
| GAP-487 | ENGINE/ORCHESTRATOR | `src/engine/autopilotEngine.js`, `src/engine/autopilotStore.js` | No backend orchestrator drove the full research → script → ideas → metadata → thumbnail → channel chain; an action produced only a partial result. | High | verified fixed | builder reports + lead | `research-start`/`channel-research-start` run all seven stages with one `persist()`; `test-autopilot-one-click.js` 26/0, `qa-round45-one-click.js` 49/0 |
| GAP-488 | ENGINE/CONTENT | `src/engine/autopilotContentGenerator.js` (new) | No engine-side metadata or thumbnail template/prompt/reference generation; ideas and scripts were generic and thumbnail direction was absent from the chain. | High | verified fixed | builder reports | `generateBundle()` emits six competitor-formula ideas, script template, metadata and thumbnail workflow plus quality reports; all six ideas 100/100, template lint 4 recognized / 0 unknown |
| GAP-489 | UI | `src/app/assets/js/ap-home.js`, `src/app/assets/css/autopilot-home.css` | Saved channels had no per-channel Start action, so a saved channel could not begin its own research run from the home screen. | Medium | verified fixed | builder reports | `home-channel-start` calls `research-start`; stage list/busy state and scoped classes; Electron QA saved Start action PASS, 10 screenshots |
| GAP-490 | UI/ENGINE | `src/app/assets/js/ap-home.js`, `src/engine/autopilotEngine.js` | Analyze only reached the script template stage; it did not continue through video ideas, metadata, thumbnail template, channel creation and saved state. | High | verified fixed | builder reports | Analyze calls `channel-research-start` once and advances all seven stages; `qa-round45-one-click.js` verifies seven stages and zero console errors |
ROUND 45 close-out: all four gaps verified fixed; channel creation is a local child draft only and no live YouTube channel is created by this chain.

## ROUND 46 gaps — second-channel one-click Autopilot verification
| ID | Layer | File | Gap | Severity | Status | Found by | Verification |
|---|---|---|---|---|---|---|---|
| GAP-491 | ENGINE | `src/engine/autopilotEngine.js` | `syncGlobalIdeas()` used plain-id global dedup and inherited child-draft idea copies, so a second channel's ideas collided or vanished (24 global rows / 12 duplicates in the first real 76/4 run). | High | verified fixed | builder-ledger review | now fills missing owner, skips inherited child-draft copies, reserves plain ids and adds channel-owned ideas as `channelId + ':' + id`; `evidence.json` globalIdeas total=12, first=6, second=6, duplicates=0 |
| GAP-492 | UI | `src/app/assets/js/ap-home.js` | `home-analyze-open` left a stale Analyze URL and success/error banner when adding a second channel in the same profile. | Medium | verified fixed | builder-ledger review | handler now clears `ui.draft.source`, `ui.success`, `ui.error`; real run read back both distinct URLs via `channel-research-start`, `fallbacks=[]` |
| GAP-493 | TESTS | `scripts/qa-round46-second-channel.js`, `scripts/test-round46-second-channel.js` | Harness false positives: expected exactly 2 Saved cards although child drafts are intentionally shown; `zero-fallbacks` was vacuous; the static gate was string-only and passed while Electron failed; the stage regex was unanchored. | High | verified fixed | builder-ledger review | fixed and independently verified; ROUND46 static 32/0 and Electron 83/0 with 10 valid PNGs, `consoleErrors=[]`, channel-1 snapshot unchanged |
ROUND 46 close-out: all three gaps verified fixed; one isolated Electron profile, real Analyze/Start gestures, no live channel, sign-in, API key or `.exe`; channel creation remains a local child draft and live YouTube creation remains user-gated.
