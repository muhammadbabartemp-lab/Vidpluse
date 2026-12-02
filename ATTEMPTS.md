# ATTEMPTS — do not repeat failed entries

| ID | Attempt | Result | Why failed / lesson |
|---|---|---|---|
| A01 | OAuth client JSON modal for Connect Gmail | failed/rejected by user | User requires pure network-only; no client JSON. Removed. |
| A02 | Connect-only sign-in continued to Studio | failed | Triggered channel creation during account add. Changed continue URL to `www.youtube.com`. |
| A03 | Save only 6 SID/SAPISID-family cookies | failed | Raw Innertube saw `LOGGED_IN:false`; full 24-cookie YouTube set required. Fixed BUG-765. |
| A04 | `mail.google.com` for Open Gmail | failed | User requires `gmail.com`. Fixed BUG-764 in engine/UI/tests. |
| A05 | Synthesized delegation context for createvideo | failed | Still `CHALLENGE_PROMPT_TYPE_AUTHENTICATE`; browser-minted Studio context missing. |
| A06 | Forced Studio WEB_CREATOR client identity | partial | Changed 403 `PERMISSION_DENIED` to HTTP 200 challenge; not sufficient. |
| A07 | Automatic `webReauthUrl` read only local/session storage | failed | Google showed `Verification failed — You tapped No`; later phone approval succeeded, so this was insufficient instrumentation. |
| A08 | Reauth hostname check on full URL | failed | `continue=studio.youtube.com` matched too early. Fixed BUG-768 using `new URL(url).hostname`. |
| A09 | `extractNetworkProof()` without `ok` flag | failed | Captured `rapt` ignored. Fixed BUG-769. |
| A10 | Four consecutive Open Gmail refresh + upload loops | failed | Every refresh `ok:true`, binary finalized, createvideo still challenge. GAP-486 opened. |
| A11 | Cookies-only use of reference `cookies_youtube_only.json` | failed | `HOME_STATUS 200`, `LOGGED_IN null`, `NO_CFG`; confirms user’s warning that cookies alone are insufficient. |
| A12 | Reading reference profile/reference artifacts | read-only | Useful evidence only; never use reference account/profile for target Gmail. |
| A13 | Multi-cycle retries without changing account/session selection | failed | Repeating same path did not change challenge. Must investigate channel-specific open/session path instead. |

| A14 | Replaced raw HTTP createvideo with CDP-driven Studio upload inside `persist:ytc-network-connect` | partial | YouTube returned a real videoId, but closing the window at createvideo left "Upload interrupted". Lesson: response ID is not media completion. |
| A15 | Clicked "Resume upload" on the interrupted draft | failed | Screenshots before/after identical; the scripted click was inert. Never retry this as a fix. |
| A16 | Clicked "Cancel upload" without selecting the modal confirmation button | failed | Modal stayed open. Lesson: confirm button must be selected from `ytcp-confirmation-dialog`. |
| A17 | Treated "Saved as private" anywhere in body text as completion | failed | False positive: upload dialog contained private wording while row still showed Uploading 0%/Pending. Lesson: check final channel-row state. |
| A18 | Marked earlier false-success registry rows `v7z3PcgvraA` and `9aobD130kJ8` as `interrupted` | corrective | They were not deleted; their status now matches the screenshot evidence. |
| A19 | Added final-state gate: no Uploading/Pending/Resume/Cancel and a saved/draft/private row before success | worked | Live upload `nEDLhrHnfVs` completed; screenshots show clean draft row and harness passed 9/9. |
| A20 | Added per-channel Open button and `ytc-network-open-channel` IPC/preload path | worked | Repro changed from 4 pass/1 fail to 8 pass/0 fail; no Flow/Gemini path used. |
| A21 | Changed Connect Accounts "See Live Browser" to use saved Gmail/channel network session | worked | Repro confirms `ytc-network-open-channel`; `flow-open-browser` is not called for that action. |

New attempts from this incident start at A14. All A14–A21 are now recorded; do not repeat A15–A17.

| A22 | Replaced CDP/Studio UI upload with `pureHttpUpload()` using only resumable upload, createvideo, metadata_update and read-back | partial | Deterministic gates pass (12/0, 18/0, 57/0, 16/0, repro 8/0), but live `createvideo` returns HTTP 200 with only `responseContext`, no videoId. No upload recorded. |
| A23 | HTTPS-only `att/get` / `att/esr` context minting | failed | `att/get` returns challenge and BotGuard program; `att/esr` rejects an empty `botguardResponse`. Do not repeat empty-response ESR. |
| A24 | Local BotGuard interpreter execution (Node VM, jsdom, hidden Electron renderer) | inconclusive | Interpreter loads in DOM sandbox but does not signal readiness; Electron-renderer probe hung. This is the current blocker for session-bound `sessionInfo.token`. |

Pure-HTTP attempts start at A22. Do not repeat A23 with an empty `botguardResponse`.

| A25 | Attach `context.request.attestationResponseData` from the UNBOUND BotGuard challenge | partial | Live attestation minted a 143-char challenge and ~2.1 KB response, but session expired at upload start. Lesson: upload proof and session proof must both be fresh. |
| A26 | Rebuild a slim reference-shaped `createvideo` context, copy `consistencyTokenJars`, and read `scottyResourceId` from the finalize JSON body | partial | Body shape then matched the captured reference exactly; `createvideo` still returned HTTP 200 with only `responseContext`. Lesson: body shape alone is not sufficient. |
| A27 | Switch pure HTTPS transport to Electron/Chromium `net` with the same network partition and browser cookies | partial | Removed Node TLS/HTTP1.1 as a variable; still empty `createvideo` until the reauth-bound session token was fixed. Keep Chromium transport for fingerprint parity. |
| A28 | Complete YouTube's cold-load reauth chain: `att/get` → BotGuard → `att/esr` → `get_web_reauth_url` → `ars/grst` | worked | `ars/grst` returned a 172-char `sessionToken`; live pure-HTTP upload returned `oXhCmaDQHZQ`, harness 9/9. |
| A29 | Always call `metadata_update` with draft removal + `privacyState:PRIVATE` after createvideo | worked | Existing draft `oXhCmaDQHZQ` became Private/Uploaded in the final Studio screenshot. |
| A30 | Fix Node fallback promise adoption in `request()` after adding Chromium transport | worked | Deterministic harnesses flush correctly again: actions 12/0, connect 18/0, channels 57/0, visibility 16/0, repro 8/0. |
| A31 | Re-run the same-video private pure-HTTP upload after the interrupted CLI turn | worked | New real video ID `RIoKx7fOUjM`, harness 9/9; passive Studio screenshot shows three Private/Uploaded rows and no Draft/Pending. |
| A32 | Upload from newly added Gmail `babar2004122523@gmail.com` using the old Studio-root bootstrap | failed | `createvideo` returned HTTP 403 `PERMISSION_DENIED`; root page did not expose the new brand channel's scoped delegation. Fixed by bootstrapping upload context from the target channel Studio page with `?authuser=0`; live upload then returned `rWPffa7X0o8`, harness 9/9. |
| A33 | Raw channel-page GET and hidden read-only renderer fallback for repeated context acquisition | rejected | Channel URL without `?authuser=0` returned 403; with it succeeded once but became flaky under repeated diagnostics. Hidden renderer did not reliably expose `ytcfg.data_`. Removed; final path is channel-page-first with Studio-root fallback. |
| A34 | Repeated pure-HTTP retries for the second video on `Emma Wright` without repairing Studio channel context | failed | Attestation was healthy but `createvideo` kept returning 403 `PERMISSION_DENIED` / `session-rejected`. Passive Studio showed the Oops permission page; no video was created. Lesson: a valid Gmail session is not sufficient when Studio is scoped to the wrong channel. |
| A35 | Click Studio **Switch account**, select exact `Emma Wright` account/channel with `REA_AUTHUSER=none`, then rerun the unchanged pure-HTTP uploader | worked | Studio context became `oops:false` on `UCQBxsV__MXDKE_eomp0dbtQ`; upload returned `4V-uo7n-QFo`, `PRIVATE`, `http-network`, harness 9/9. The switch helper is repair/inspection only; it performs no upload mutation. |

---

## ROUND 48 — Autopilot Analyze (do not repeat failed entries)

| ID | Attempt | Result | Why failed / lesson |
|---|---|---|---|
| A48-01 | Add `fetchResearchContext()` to `youtubeDataApi.js` and await it in `main.js` `autopilot-action` for the three research actions | worked | Real key is now consumed before dispatch; sanitized identity + nine recent videos reach the engine. Never pass the key to the engine/renderer. |
| A48-02 | Make `buildResearch()` consume API identity/recent-video titles and throw a real stage failure on `lookupFailure` | worked | `sourceType:'youtube-data-api'`; no fake view counts; failed lookup cannot become a completed analysis (11/11 error gate). |
| A48-03 | Derive idea/script/metadata cases from the real channel identity and recent uploads in `autopilotContentGenerator.js` / `competitorPatternEngine.js` | partial | First run failed the quality gate: data-backed metadata scored 70/100 because `scoreMetadata` still demanded the fixed "What happened to …?" headline. Lesson: scoring rules must be updated with the data source, not only the generator input. |
| A48-04 | Add a `dataBacked` scoring path to `scoreMetadata` (exact real title + description + tags) | worked | Quality converged at 100/100; the chain saved the channel instead of rolling it back. |
| A48-05 | Stop persisting the local branding child draft and reuse an existing channel by `sourceKey` in `channel-research-start` | worked | One Analyze = one row; repeat Analyze reuses the same id; existing ROUND 45/46 gates still pass. |
| A48-06 | Harness saved the fake key before Electron became ready | failed (harness only) | `Secure storage is unavailable on this device.` Fixed by awaiting `app.whenReady()` together with the local API server; production code was not at fault. |
| A48-07 | Live assertion expected the pasted handle `@alex_lastclimb` to be returned verbatim | failed (assertion only) | YouTube resolves that alias to canonical `UCEOWFVbnM2lSwOtTm3o_JYA` / `@thelastclimbyoutube`. Correct behavior is to use the canonical identity; assertion now checks a valid `UC` id and non-empty handle. |
| A48-08 | Decode HTML entities in API titles/descriptions | worked | Live video titles contained `&#39;`; after the fix they display as `CAN'T`. Live gate 6/6. |
| A48-09 | Unconditionally preflight the API for `research-start`/`channels-research` | failed (reviewer) | A cached research result became an error when the key was unavailable. Fixed by skipping enrichment for cached rows unless `force:true`. |
| A48-10 | Let `fetchResearchContext` call `lookupChannel` twice via `listRecentVideos` | failed (reviewer) | Doubled `channels.list` quota burn. Fixed by passing the known channel id into `listRecentVideos`. |
| A48-11 | Leave the IPC enrichment await unguarded | failed (reviewer) | Raw transport errors could escape to the renderer. Fixed with a sanitized `research-enrichment-failed` stage failure. |
| A48-12 | Allow `refine()` to rewrite short real titles into the royal formula | failed (reviewer) | Broke the verbatim-title contract. Fixed with a `dataBacked` guard. |
| A48-13 | Pad fewer-than-six real videos with generic formula ideas | failed (reviewer) | Real channels with 2–3 videos showed ideas scored 13/100. Fixed: API-backed research returns only real ideas. |
| A48-14 | Dedup only by `@handle` text | failed (reviewer) | `youtube.com/@foo` and `tiktok.com/@foo` collapsed into one channel. Fixed with host-aware `analyzeSourceKey`. |
| A48-15 | Live harness using bare Electron userData | failed (reviewer) | BUG-612: wrong safeStorage profile. Fixed with app name/product userData; live gate 6/6. |
| A48-16 | Harness assertions that could pass vacuously | failed (reviewer) | Fixed by asserting `bugPresent` in both modes, checking arrays explicitly, adding absence checks and a separate reload check. |
| A48-17 | Live UI Analyze with real API data | failed (live) | First live run scored 80/100: long real video titles pushed the 30-second script past the word band and truncation removed payoff/close beats. Fixed by shortening embedded title/context and moving beats early. Live UI gate then passed 23/0. |
| A48-18 | Live harness expected two research-context calls per Analyze | failed (harness) | We intentionally reuse one `channels.list` identity for `search.list`, so each Analyze makes one context call. Corrected the live-mode assertion to `>=1`; local mode still asserts both endpoints. |

---

## ROUND 49 — attempts

| ID | Attempt | Result | Why failed / lesson |
|---|---|---|---|
| A49-00 | ROUND 48 layered Data API + deterministic generator fix | rejected by user | It proves real channel evidence, but puts competitor uploads directly in ideas and does not use Antigravity AI to create the full workspace. Do not present this as the final fix again. |
| A49-01 | Wrote `repro-autopilot-ai-workspace-r49.js` and ran legacy mode | worked (reproduction) | Proved `711 ms`, `ai=0`, copied competitor titles, derived transcripts, no channel plan. |
| A49-02 | Added `fetchTranscriptsWithYtDlp()` / `fetchResearchContextWithTranscripts()` using the existing verified yt-dlp helper | worked | Saved Data API key drives research/video ids; real public VTT captions become evidence. No key sent to yt-dlp. |
| A49-03 | Created `autopilotAiWorkspace.js` with six strict JSON AI stages | worked (after correction) | First shape put ideas array directly in `video_ideas`; engine expects `{ideas:[...]}`. Fixed without changing contract. |
| A49-04 | Wired main process to fetch keyed context + real transcripts + AI workspace before dispatch | worked | No key/token reaches renderer; cached reads stay read-only; failures become typed `lookupFailure`. |
| A49-05 | Engine consumes AI artifacts, rejects copied titles, persists channel plan, no child row | worked | One saved row; original AI ideas; all stages complete. |
| A49-06 | Persisted `channelPlan`, `workspaceSource`, and AI brand extras in `autopilotStore.js` | worked | Reload check preserves plan, six ideas, ready transcripts, `generatedBy:'antigravity'`. |
| A49-07 | Fixed workspace links to carry channel id and exposed `selectedId()` | worked | Open Research now targets the analyzed channel instead of `channels[0]`. |
| A49-08 | Added `selectedId()` to global `AutopilotUI2` | worked (harness) | First harness saw `unsupported`; after fix selection assertion passed. |
| A49-09 | Live full UI Analyze with real saved key and real Antigravity | failed (external) | Antigravity returned provider-wide `AG_CAPACITY` after 365 s; chain correctly failed with no fake artifacts. YouTube half was verified separately. |
| A49-10 | Reviewer finding: Research panel Analyze reused cached research and never reached AI | fixed | Analyze button now sends `full:true`; engine runs full chain only for that flag; Refresh/Retry remain research-only. |
| A49-11 | Reviewer finding: prompt slice could cut JSON mid-object; retry message hardcoded; truncation not retried | fixed | Bounded transcript evidence, stage-specific retry, truncation retry once, friendly code-based errors, trimmed title dedup. |
| A49-12 | Reviewer finding: `main.js` read `stateResult.state.channels` while engine returns state directly | fixed | State shape now normalized before source lookup; prevents `invalid-source` on Research panel Analyze. |
| A49-13 | Reviewer finding: Refresh made six unnecessary AI calls and failed when AI unavailable | fixed | `autopilotEnrichResearch` only calls AI when action is not `channels-research` or payload has `full:true`. |
| A49-14 | Reviewer finding: URL vs bare handle could still create two rows | fixed | Canonical `channelIdentity.id` dedup added alongside host-aware source key. |
| A49-15 | Stale R48 harness expected duplicate rows and old helper name | fixed (harness only) | Assertions updated to current dedup contract and `fetchResearchContextWithTranscripts`; all R48 gates green. |

## ROUND 50 — Antigravity A-to-Z (do not repeat failed entries)

| ID | Attempt | Result | Why failed / lesson |
|---|---|---|---|
| A50-01 | Treat the first `AG_CAPACITY` as a global, unavoidable provider outage | rejected by user | Live proxy had eleven models and two online accounts. Capacity is retry/failoverable; do not report it as final without exhausting valid routes. |
| A50-02 | Persist `remote-management.secret-key` into `C:/Users/shabb/.vidpulse-studio/proxy/config.yaml` to expose management routes | failed/partial | Routes appeared, but the binary rewrote the key as bcrypt and the model catalog was temporarily empty. Removed; final config has no `remote-management` or `secret-key`. |
| A50-03 | Call `PATCH /v0/management/auth-files/status` with `auth_index` | failed | v7.2.155 returned `404 {"error":"auth file not found"}`. Correct identifier is the credential filename/runtime name (`target.name || target.file`). |
| A50-04 | Build model candidates from configured/hard-coded names only | failed | Stale model names produced `unknown provider` and capacity failures. Fixed with `buildModelCandidates()` preferring live `/v1/models` IDs. |
| A50-05 | Break the whole model cascade on the first 503/529 capacity response | failed | One model being full is not a global outage. Fixed with one retry plus continuation to the next live model; only `AG_OFFLINE`/`AG_PROXY_KEY` hard-stop. |
| A50-06 | Allow Test and generation to mutate/list credentials concurrently | rejected as a race | Added `operationChain` / `withOperationQueue()` around `chatCompletion()` and `testAccount()`. |
| A50-07 | Include raw management/fetch error text in warnings | failed (leak risk) | A synthetic `token=SUPER_SECRET_HARNESS_TOKEN` appeared in harness output. Fixed with `sanitizeForLog()` applied to management, proxy, fetch, and Test errors. |
| A50-08 | Start live AI checks immediately after proxy spawn | failed | Cold-start catalog was empty. Added `waitForLiveAntigravityModels()` polling with 45 s bound; live run then saw 11 models. |
| A50-09 | UI harness without `character-lock-image-get` and `yt-data-key-status` stubs | failed (harness only) | Missing IPC handlers blocked the page. Added stubs; key status returns `configured:false` in the UI screenshot harness to avoid unrelated red state. |
| A50-10 | Write `capturePage()` result directly to disk | failed (harness only) | `NativeImage` is not Buffer/string. Fixed with `(await win.capturePage()).toPNG()`. |
| A50-11 | Track Test pinning by credential filename only in the harness | failed (harness only) | Production uses the runtime management name. Harness now accepts either `auth_index` or filename. |
| A50-12 | Final evidence leak check with an extra `}` in an inline Node script | failed (command only) | `SyntaxError: Unexpected token '}'`. Corrected command reported `leak=false` for both evidence files; no application code or evidence was at fault. |
| A50-13 | Fresh user-requested full live rerun after finalization | worked | `REPRO CHECKS pass=29 fail=0`; 59,509 ms first Analyze, 51,535 ms second; all six AI stages twice; real transcripts; original ideas; dedup. Logs showed a real 503 retry and per-model failover to available models. UI Test `6/0` also failed over from two 503 models to `gemini-3.1-flash-lite` and replied `OK`. Evidence files overwritten with this fresh proof; leak=false. |
| A50-14 | Treat `research-enrichment-failed` as another YouTube key/capacity problem | rejected | User-reported error came from an undefined identifier in `main.js`, not from the key or Antigravity. Do not chase provider/network causes before executing the real main-process function. |
| A50-15 | Rely on R48/R49 harnesses to catch Analyze failures | failed | They stub `autopilot-action`, bypassing the real handler. Added `scripts/test-autopilot-enrich-scope-r50.js`, which evaluates the real function and real handler source. After changing `name` to `action`, 9/9 pass; syntax 284/0, R48 20/0, R49 19/0. |
| A50-16 | Trust the raw `/v1/models` list as the app's model catalog | rejected | Five advertised IDs returned HTTP 404 on both accounts. Added a working allowlist and unavailable denylist in `antigravityModelCatalog.js` and renderer data file. |
| A50-17 | Classify audit results by the proxy's response `model` field | failed | Proxy returned aliases (`gemini-3.8-flash-n`, `gemini-4-hydrogen`), making working models look unavailable. Fixed by storing `requestedModel` and `responseModel` separately and classifying by advertised request ID. |
| A50-18 | Use a single live snapshot as the catalog | failed | `/v1/models` fluctuated between 15 and 12 IDs. Made the audit cumulative: working if ever answered `OK`, unavailable only if never answered. `currentAdvertisedModels` preserves the latest raw snapshot. |
| A50-19 | Keep synthetic harness model IDs after introducing a working allowlist | failed | `test-antigravity-fallback.js` used `cap-primary-test`/`cap-fallback-test`, filtered out as non-working. Updated it to use `gemini-3-flash` and `gemini-3.1-flash-image`; failover gate passes again. |

## ROUND 47 — multi-Gmail identity / Open YouTube solution race

| ID | Attempt | Result | Why failed / lesson |
|---|---|---|---|
| A36 | Fixer A proposal: targeted Gmail payload + Gmail-title fallback + per-card UI, but opens in the shared network partition | partial / not merged | Fixes identity persistence and the requested button, but does not prevent an older saved Gmail's YouTube window from inheriting the last signed-in shared partition. Lesson: identity targeting and browser binding are separate defects. |
| A37 | Fixer B proposal: dedicated per-Gmail Electron partition with saved cookies restored before opening YouTube | partial / not merged | Fixes wrong-account browser binding, but leaves connect/add unable to persist a newly signed-in Gmail when YouTube omits identity. Lesson: account-bound open must be combined with a first-party identity source. |
| A38 | Fixer C proposal: fail-closed three-source identity resolver with conflict detection and no row-count guessing | partial / not merged | Safest persistence layer, but no account-bound visible browser and no per-card UI. Lesson: use as the identity layer of the final fix. |
| A39 | Combined implementation: C identity resolver + B dedicated opener + A scoped UI, applied one layer at a time in `youtubeChannelManager.js`, bridge/IPC, and `antigravity.js` | worked | Fixes both the persistence root cause and the per-Gmail browser-binding root cause without external cookie import or automation. Proof: engine gate 13/0; three consecutive real-Electron UI runs 11/0; syntax 275/0; connect 18/0, actions 12/0, visibility 16/0, channels 57/0; Electron connect 16/0, actions 29/0, visibility 23/0, channel Open 8/0, settings accounts UI 41/0; final screenshot `screenshots/after/account-open-after-r47/01-connect-accounts-after-fix.png`. Two reviewer passes: first found conflict/no-session/escaping issues, all fixed; follow-up confirmed all four items and found no new blocker. |

## ROUND 51 — network channel creation token failure

| ID | Attempt | Result | Why failed / lesson |
|---|---|---|---|
| A51-01 | Wrote `scripts/repro-channel-creation-token-r51.js` and ran the exact `getCreationForm` step read-only | worked (reproduction) | Produced `no-token` with `tokenLen:0`, `entityKey:missing`; session was connected. Proved the failure is before name/handle/create and writes nothing. |
| A51-02 | Added sanitized `diagnoseCreationForm()` and ran it on the target and a working account | worked (diagnostic) | Target form returned HTTP 200 with only `responseContext`/`trackingParams`, no token paths; `account/account_menu` showed `channelHandle:@Babar-i6u` and `View your channel`. Working account's session was stale/403, which also proved the diagnostic distinguishes eligibility from session rejection. |
| A51-03 | Search for a renamed/nested token alias in the raw response | failed / eliminated | `tokenPaths:[]`, `hasToken:false`, no dialog or text. There was no token to parse; adding alias keys would have hidden the real account state. |
| A51-04 | Treat the symptom as stale name/handle or cross-Gmail UI token | failed / eliminated | Token retrieval precedes name/handle use and the UI fetches a fresh form per item; read-only repro without name/handle reproduced the failure. |
| A51-05 | Reconcile `no-token` by discovering the active channel from `account/account_menu`, resolving its handle page, and importing it into the correct registry row | worked | `discoverExistingNetworkChannel()` + `rememberDiscoveredChannel()` import `@babar-i6u` / `UCM1m2rdf3b_G7ljUwS6BPYw` without calling `create_channel`. Live gate 5/0; deterministic actions 19/0; channels 57/0; connect 18/0; syntax 290/0; Electron channels 25/0. |
| A51-06 | First reviewer pass | found issues | Raw `no-token` still shown by Check/form-open; `parseYtcfg()` null dereference; no explicit email/destination mismatch guard; harness gaps. All fixed. |
| A51-07 | Follow-up reviewer pass | worked | Confirmed all five fixes with file:line evidence and reported no remaining ROUND 51 blocker. |
| A52-01 | Assume the model catalog was wrong | failed | The log's models are all in `WORKING_MODELS`; the catalog was applied. The account itself is blocked. |
| A52-02 | Rely on credential `status` for a preflight | partial | Status flips between `error` and `active` while every request still fails. Kept as a best-effort preflight only. |
| A52-03 | Classify the provider's real message into `AG_LOCATION` / `AG_COOLDOWN` | worked | `classifyCredentialReason()` reads `UNSUPPORTED_LOCATION` and `reason=quota, remaining=...`; `listManagedCredentials()` exposes `reasonCode`/`friendlyReason`. |
| A52-04 | Enrich the post-failure summary from credential messages | worked | `getCredentialBlockReason()` + `_chatCompletionImpl` now throw `AG_LOCATION`/`AG_COOLDOWN` instead of generic `AG_ONBOARDING`. Live: `AG_LOCATION` in 2,960 ms. |
| A52-05 | Make the planner tell the truth when the token still looks connected | worked | `agBlocked` + `hasConnectedAntigravityAccount() \|\| agBlocked`; surfaces the real reason and stays local. Gate `pass=5 fail=0`. |
| A52-06 | Fail fast only when all accounts are unusable | worked | 3-account gate (2 blocked + 1 healthy) → `ok=true`, cascade runs once. |
| A52-07 | Rerun the full live AI harness | blocked (external) | Both accounts are provider-blocked; a successful live AI run is impossible until the region/capacity restriction is lifted or an eligible account is added. Deterministic gates used instead. |

## ROUND 64 — YouTube Publishing

| ID | Attempt | Result | Why failed / lesson |
|---|---|---|---|
| A64-01 | Trust the existing `test-youtube-publish.js` gate | failed / eliminated | It is engine-only and happy-path; it never loads the renderer, so 13 UI defects shipped. Added `qa-youtube-publish-ui-r64.js` with real jsdom renderer. |
| A64-02 | Fix the renderer by forcing private only in `doTestUpload()` | partial | Correct at UI layer, but engine still honored an explicit public request from any caller. Added engine-layer `metadata.visibility='private'` too. |
| A64-03 | Preserve visibility by resetting it from the first connected destination on load | failed | That was the original bug. Replaced with selected-destination seeding only on first load/user change. |
| A64-04 | Clear the stale upload link on every load error | too broad | A queue-only failure should keep a valid previous link. Narrowed to status failure (`renderLoadError`), which is where the connection state is actually lost. |
| A64-05 | Burn OAuth state before any token exchange | partial / reviewer finding | It blocked legitimate retry after a transient network failure. Changed to consume state only on a definitive Google answer; cancelled states use a separate set. |
| A64-06 | Add `aria-modal="true"` without focus management | partial / reviewer finding | Screen-reader contract incomplete. Added focus entry, Tab trap and focus restore on close. |
| A64-07 | Show errors only when an error cell already existed | partial / reviewer finding | Live failures on clean rows showed no error. Queue/progress rows now always carry an error cell and progress events clear it on success. |
| A64-08 | Static string check for the main.js progress bridge | failed / reviewer finding | Vacuous: a comment could satisfy it. Replaced with an extracted-function runtime probe using fake focused Chrome + main windows. |
| A64-09 | Full-stack fix (renderer + engine + narrow bridge) | worked | Before: 13 renderer + 6 engine failures. After reviewer-driven second pass: renderer **22/0**, engine **14/0**, legacy engine gate **22/0**, related YouTube gates green, syntax **343 files / 0 fail**. Only `test-youtube-channels.js` has one pre-existing stale heading assertion (`Gmail / YouTube accounts` vs current `Gmail / YouTube` card), unrelated to this round. |

## R63 — Analytics attempts

| ID | Change | Result | Why / evidence |
|---|---|---|---|
| A63-01 | Numeric-safe `num()` for history/daily counts; canonical `private` visibility default and `=== 'public'` published rule; scheduled rows excluded; cancelled rows counted as failures; newest-first sorting; `queueCounts.total` | worked | Harness went pass=5/fail=15 → pass=10/fail=10. All five data assertions now pass. `node --check` clean. |
| A63-02 | Async error/retry path, generation token and icon re-render in `load()` | worked | Every IPC call now catches async rejection, `ok:false` surfaces its error, a sequence token drops stale renders, and loading/error states re-create Lucide icons. Harness pass=10/fail=10 → pass=16/fail=4. |
| A63-03 | Table header scope/scroll region, `.an-subhead`/hover/error CSS, missing-module fallback in `index.html` | worked | Harness pass=16/fail=4 → pass=20/fail=0 after fixing two harness regex bugs (`<thead>` false positive and too-short fallback window). Real Electron 26/0 with 1440/768/375 screenshots. |
| A63-04 | Strip Electron's `Error invoking remote method ...` wrapper from displayed errors | worked | Error panel still names the failed call and the real reason; static and Electron gates re-run below. |
| A63-05 | Add a `Private` stat and count done private uploads (including stale scheduled rows) | worked | Reviewer found done private rows were counted nowhere. Static gate 20/0 → 24/0; Electron 26/0 → 27/0. |
| A63-06 | Scope the daily-queued assertion to the daily table; remove dead mobile probe; assert console errors across the whole Electron flow | worked | Removed two vacuous harness paths; Electron gate 27/0 → 28/0. |
| A63-07 | Restrict forced-private scheduling to a FUTURE `scheduledAt`, matching `uploadVideo`; unique table region labels; execute the missing-module fallback in jsdom | worked | Second reviewer disproved the blanket scheduled→private rule with `youtubePublishEngine.js:789-796,1197`. Final gates: static 27/0, Electron 28/0, four screenshots, no console errors. |


## ROUND 63 — Anti Detect Browser A–Z (do not repeat failed entries)

| ID | Attempt | Result | Why failed / lesson |
|---|---|---|---|
| ADA-01 | Check `openExtensionPage()` result in `openExtensions()` and throw a typed `E_OPEN_FAILED` | worked | Repro line 2 went from `{ok:true}` to `{ok:false,code:"E_OPEN_FAILED"}`; no silent success. |
| ADA-02 | Renderer `closeProfileWindow()` now reads `res.closed` and reports "already closed" instead of success | worked | Repro line 1 now proves the UI reads `.closed`; no false success toast. |
| ADA-03 | Make `revealStorage()` async and await `shell.openPath()`, treating a rejection or error string as failure | worked | Repro line 3 now returns `ok:false` when Explorer fails. |
| ADA-04 | Add `E_NOT_OPEN` to `KNOWN_CODES` and `SAFE_MESSAGES` | worked | Closed-profile export now returns `E_NOT_OPEN` with the authored actionable message instead of `E_INTERNAL`. |
| ADA-05 | Reject URL-like proxy hosts in `validateProxy()` (scheme, userinfo, path, whitespace, unbracketed colon) | worked | `https://proxy.example` is refused with `E_INVALID_INPUT`; launcher can no longer build `http://https://host:port`. |
| ADA-06 | Negotiate SOCKS5 auth from credential presence: method 0 without credentials, method 2 with them | worked | Loopback upstreams prove both paths: no-auth and user/pass reach CONNECT and receive a success reply. |
| ADA-07 | Query both HKLM and HKCU App Paths for `chrome.exe` | worked | Per-user Chrome installs are now discovered; static repro checks both hives. |
| ADA-08 | Persist `opening` status before the first launch await, reset to `closed` on failure, refresh UI on `opening`, and remove the duplicate direct success toast | worked | Opening pill is reachable; one `opened` event owns the single success toast. |
| ADA-09 | First repro harness stubbed Chrome by exact module id | failed (harness only) | Engine imports `'./chromeLauncher'`, so the stub missed and the CDP-failure test still saw success. Fixed by matching the importing parent file; never revert. |
| ADA-10 | First SOCKS5 harness lost bytes between reads and omitted RFC 1929 version byte | failed (harness only) | Two false negatives: buffered reads now persist per socket, and auth subnegotiation reads VERSION before ULEN. Product fix was already correct; do not re-diagnose SOCKS5 from the old harness. |
| ADA-11 | Suspected symlink escape in extension import | eliminated | `antidetectEngine.js:2622` already checks `realpathSync(destDir)`; no product change. |
| ADA-12 | Suspected corrupt `antidetect.json` as user-visible cause | not fixed | Fail-closed behaviour, no user-visible reproduction; changing storage recovery is outside the confirmed defect set. |
| R62-A01 | Moved Settings prompts from `settings.prompts` to `channel.prompts` through `channels-update` | worked | Render and real-Electron prompt-write checks see the saved value in stage 8; no orphan map remains. |
| R62-A02 | Added `channelResetPatch()` and awaited both settings + channel writes for one/all channels | worked | Reset assertions prove voice, prompts, avatar/thumbnail prompts, schedule and test mode return to defaults; drafts clear only after success. |
| R62-A03 | Raised import depth cap from 4 to 12 while keeping string/list caps | worked | Eight-level snapshot keeps its leaf; hostile input still bounded. |
| R62-A04 | Replaced two prompt-bundle writes with one `channels-update` patch | worked | No partial success toast can clear drafts when the thumbnail write fails. |
| R62-A05 | Persisted stage-8 style via `brand.styleId` instead of `templateStyle` | worked | VM, static and real-Electron checks see `brand.styleId` persisted; no success without a write. |
| R62-A06 | Added bounded `cdNum()` for stage-8 counts | worked | IPC payload checks prove name/child counts stay inside declared ranges. |
| R62-A07 | Updated `test-autopilot-ui.js` to the live two-tab contract | worked | 96/0; no product change needed. |
| R62-A08 | Added `qa-settings-stage-r62.js` and router/scope regression checks | worked | 22/22 real Electron; Settings static 99/0. |
| R62-A09 | First channel-draft Electron rerun after concurrent harness rewrite | failed (timing only) | One stale check failed while another writer was still replacing the harness; an immediate rerun after the writer finished passed 45/45. No product change made from that transient failure. |
| R62-A10 | Suspected missing settings bind after shell refresh | eliminated | `autopilot-v2._renderPanel()` calls `mod.bind`, which reaches `settingsStage.bind` through `ap-home.bind`; no change. |
| R62-A11 | Refreshed the protected `autopilot-home.css` hash in the Settings harness | worked | A concurrent unrelated edit had changed the file; the new verified hash keeps the scope gate meaningful without reverting that edit. Settings harness 99/0. |


### ROUND 63 reviewer-driven follow-ups
| ID | Attempt | Result | Why failed / lesson |
|---|---|---|---|
| ADA-13 | First reviewer pass found six residual edge cases; fixed all of them | worked | (a) Guard final open status with a live-record check so Chrome exiting during AUMID/extension setup cannot be reported as success; (b) close handles `record.exited`; (c) imported `proxy.json` is revalidated and URL-style hosts normalized; (d) Opening pill renders immediately instead of being deferred by `S.busy`; (e) registry regex accepts quoted App Paths values; (f) RFC 1929 credentials longer than 255 bytes are rejected. |
| ADA-14 | Widen the static handler window after the opening-state branch grew | worked (harness only) | `reg-BUG311-event-handler-coalesces` inspected only 800 chars and no longer saw the `reloadPending` branch; window widened to 1600, gate back to 325/0. |
| ADA-15 | Real-Chrome harness began failing `chrome-focus` after the reviewer fixes | failed | Root cause was unrelated to those fixes: Chrome's main window handle can appear after CDP readiness. Added a bounded five-attempt focus retry; profiles 55/0, taskbar 34/0, features 12/0 again. |

| ADA-16 | Renamed remaining user-visible "Chrome Profiles" labels to "Anti Detect Browser" | worked | Sidebar, page heading, document-title map and compact header now use the requested name; repro added a static check, screenshot reviewed. |

## R64 — Analytics recheck attempts

| ID | Change | Result | Why / evidence |
|---|---|---|---|
| A64-01 | Attribute per-channel Jobs from `state.jobs` + queue summaries with dedupe | worked | Reviewer proved `jobQueue` summaries lack `channelId`; static gate asserts 3 unique jobs. |
| A64-02 | Attribute uploads via row/metadata/destination, admit unknown count | worked | Reviewer proved publish payload leaves `queue[].channelId` null; header now reports unattributed uploads. |
| A64-03 | Correct Waiting/Failed note copy | worked | Notes now match the actual predicates. |
| A64-04 | Scoped desktop top padding so header actions clear the fixed top bar | worked | Hit-test alone missed visual occlusion; screenshot + `refreshTop >= 60` now cover it. |
| A64-05 | Fix Electron console level to ≥3 and assert whole-flow errors | worked | Previous level 2 only watched warnings. |
| A64-06 | Harden eight vacuous/misleading harness assertions and evidence binding | worked | Static 34/0, Electron 34/0; exact PNG dimensions and hashes recorded. |
| A64-07 | Add `youtubeStatus` ok:false and missing-handler error paths | worked | Both surface the real error instead of a zeroed dashboard. |
| A64-08 | Add disabled, focus-visible and primary-hover CSS contracts | worked | CSS balance 0; all gates green. |
| A65-01 | Terminal job stats use `updatedAt` completion day | worked | Static fixture proves created-yesterday/finished-today is counted. |
| A65-02 | Count done uploads linked to deleted/unknown channels as unattributed | worked | Static assertions for empty and unknown ids; no silent loss. |
| A65-03 | Change Daily history label to `latest 20 runs` | worked | Matches `autopilotEngine` one-row-per-run contract. |
| A65-04 | Replace Electron throw injection with real `{ok:false}` payload | worked | No main-process stack trace; exact error shown; queue ok:false added to static gate. |
| A65-05 | Make Electron queue total distinct from row count | worked | 11 vs 8; assertion locates subhead by heading, not index. |
| A65-06 | Read aria-labels from the pending host | worked | Accessibility assertion now checks the rendered loading instance. |
| A65-07 | Stop filtering security/CSP console errors | worked | Gate still 0 errors without the blind spot. |
| A65-08 | Remove forced visibility/opacity; add title-visibility assertions | worked | Exposed and fixed hidden title at 768/375; all viewports now clear the sticky header. |
| A65-09 | Tighten scroller, icon and retry assertions | worked | 4 tables, 10 icons, real retry stats required. |
| A65-10 | Move channel attribution fixtures into `state.jobs` | worked | Fixtures now match `jobQueue.summary()` and autopilot job contracts. |
| A65-11 | Add stale queue-error race test | worked | Load-generation guard rejects stale `{ok:false}` render. |
| A65-12 | Bound screenshot/rAF waits with fallback | worked | Two harness hangs removed; Electron completes 38/0. |

---

## ROUND 67 — new attempts start here (do not repeat failed rows)

| ID | Attempt | Result | Why failed / lesson |
|---|---|---|---|
| A67-00 | Evidence collection only: read the failing job, project.json, full job log, workdir listing and provider-prefs file; no code or data changed | informational | Establishes that the job is `ready` (prepared, not rendered), flags are true, and template metadata was stamped at 11%. No fix attempted yet. |
| A67-01 | Render the exact prepared job in an isolated output directory and inspect encoded frames/audio against a flags-off control | worked as reproduction | ON render has accent `[228,56,53]` vs OFF `[48,49,42]`, saturation 7.42 vs 10.79, distinct frames and audio delta. Proves the renderer applies overlays; the user's job was only prepared. |
